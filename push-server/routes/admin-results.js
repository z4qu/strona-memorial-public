'use strict';
/**
 * routes/admin-results.js — trasy wyników: okno wyniku, zatwierdzanie/korekta, tabele, strzelcy, wydruk protokołów.
 * Montowane po auth.originGuard i auth.requireAuth (patrz app/tournament-app.js); bez własnej autoryzacji.
 */
const express = require('express');
const { handle, intId, bodyOf, sendError, DomainError } = require('./http');
const { audit } = require('../db/db');
const { addMinutes } = require('../tournament');
const { renderProtocols } = require('../print/protocol');

const KO_LABELS = {
  R16: '1/8 finału',
  QF: 'Ćwierćfinał',
  SF: 'Półfinał',
  THIRD: 'Mecz o 3. miejsce',
  FINAL: 'Finał',
};

const SCOPE_GROUP = /^group:([A-Z]{1,8})$/;
const SCOPE_MATCH = /^match:([A-Za-z0-9-]{1,20})$/;

function requireArray(value, label) {
  if (value !== undefined && !Array.isArray(value)) {
    throw new DomainError('INVALID', `Pole ${label} musi być tablicą`);
  }
}

function hasBothTeams(m) {
  return m.team1Id != null && m.team2Id != null;
}

function createAdminResultsRouter(ctx) {
  const { repos, service } = ctx;
  const { teams, groups, tournaments, matches } = repos;
  const router = express.Router();

  function playersOf(teamId) {
    return teams.listPlayers(teamId).map((p) => ({ id: p.id, name: p.name }));
  }

  // GET /matches/:id/result — dane do okna wyniku: wszyscy zawodnicy obu drużyn z bramkami (0 gdy brak).
  router.get('/matches/:id/result', handle((req) => {
    const id = intId(req.params.id, 'id');
    const m = matches.getMatch(id);
    if (!m) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
    if (!hasBothTeams(m)) throw new DomainError('INVALID', 'Obie drużyny meczu nie są jeszcze znane');
    const result = matches.getResult(id) || { players: [], ownGoals: { team1: 0, team2: 0 } };
    const goalsBy = new Map(result.players.map((p) => [p.playerId, p.goals]));
    const withGoals = (teamId, name) => ({
      id: teamId,
      name,
      players: playersOf(teamId).map((p) => ({ id: p.id, name: p.name, goals: goalsBy.get(p.id) || 0 })),
    });
    return {
      match: m,
      team1: withGoals(m.team1Id, m.team1Name),
      team2: withGoals(m.team2Id, m.team2Name),
      ownGoals: { team1: result.ownGoals.team1, team2: result.ownGoals.team2 },
    };
  }));

  // POST /matches/:id/result — zatwierdzenie albo korekta wyniku (walidacja i reguły w service/silniku).
  router.post('/matches/:id/result', handle((req) => {
    const id = intId(req.params.id, 'id');
    const body = bodyOf(req);
    requireArray(body.players1, 'players1');
    requireArray(body.players2, 'players2');
    const m = matches.getMatch(id);
    if (!m) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
    const match = service.approveResult(m.tournamentId, id, body, req.user.id);
    return { match };
  }));

  // GET /tournaments/:tid/standings — tabele grup.
  router.get('/tournaments/:tid/standings', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    return { groups: service.standings(tid) };
  }));

  // PUT /groups/:gid/override — ręczna kolejność nierozstrzygniętego remisu.
  router.put('/groups/:gid/override', handle((req) => {
    const gid = intId(req.params.gid, 'gid');
    const body = bodyOf(req);
    if (!Array.isArray(body.orders) || !body.orders.every((o) => Array.isArray(o) && o.every((x) => Number.isInteger(x)))) {
      throw new DomainError('INVALID', 'Pole orders musi być tablicą tablic identyfikatorów drużyn');
    }
    if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') {
      throw new DomainError('INVALID', 'Pole reason musi być tekstem');
    }
    const tournamentId = tournamentIdOfGroup(gid);
    return service.setStandingsOverride(tournamentId, gid, body.orders, body.reason, req.user.id);
  }));

  // GET /tournaments/:tid/scorers — klasyfikacja strzelców (bez samobójów).
  router.get('/tournaments/:tid/scorers', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    if (!tournaments.get(tid)) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
    return { scorers: matches.topScorers(tid) };
  }));

  // GET /tournaments/:tid/print — protokoły meczowe (HTML). Błędy jako JSON przez sendError.
  router.get('/tournaments/:tid/print', (req, res) => {
    try {
      const tid = intId(req.params.tid, 'tid');
      const t = tournaments.get(tid);
      if (!t) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
      const scope = req.query.scope === undefined ? 'all' : String(req.query.scope);
      const selected = selectForPrint(tid, scope);
      const protocols = selected.filter(hasBothTeams).map((m) => printEntry(m));
      const html = renderProtocols({ tournamentName: t.name, matches: protocols });
      res.set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
      });
      return res.status(200).send(html);
    } catch (err) {
      return sendError(res, err);
    }
  });

  // ── pomocnicze ────────────────────────────────────────────────────────

  function tournamentIdOfGroup(gid) {
    for (const t of tournaments.list()) {
      if (groups.getGroups(t.id).some((g) => g.id === gid)) return t.id;
    }
    throw new DomainError('NOT_FOUND', 'Nie ma takiej grupy');
  }

  function selectForPrint(tid, scope) {
    const all = matches.listMatches(tid);
    if (scope === 'all') return all;
    const g = SCOPE_GROUP.exec(scope);
    if (g) return all.filter((m) => m.stage === 'GROUP' && m.groupName === g[1]);
    const mm = SCOPE_MATCH.exec(scope);
    if (mm) {
      const found = all.filter((m) => m.code === mm[1]);
      if (found.length === 0) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
      return found;
    }
    throw new DomainError('INVALID', 'Nieprawidłowy zakres wydruku (all | group:X | match:KOD)');
  }

  function printEntry(m) {
    const isGroup = m.stage === 'GROUP';
    return {
      code: m.code,
      groupName: isGroup ? m.groupName : undefined,
      label: isGroup ? undefined : KO_LABELS[m.stage],
      date: String(m.start || '').slice(0, 10),
      start: m.start,
      endTime: addMinutes(m.start, m.durationMin).slice(11, 16),
      pitchName: m.pitchName,
      team1: { name: m.team1Name, players: playersOf(m.team1Id).map((p) => p.name) },
      team2: { name: m.team2Name, players: playersOf(m.team2Id).map((p) => p.name) },
    };
  }

  return router;
}

module.exports = { createAdminResultsRouter };
