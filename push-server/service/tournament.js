/**
 * service/tournament.js — logika biznesowa turnieju: łączy silnik (tournament/*) z repozytoriami (db/repo/*).
 * Funkcje synchroniczne. Błędy domenowe: DomainError (INVALID | NOT_FOUND | CONFLICT), z opcjonalnym `details` (lista komunikatów).
 */
const crypto = require('crypto');
const engine = require('../tournament');
const { DomainError, audit, tx, assertWritable } = require('../db/db');
const { mergeSettings } = require('../db/settings');

function invalid(messages) {
  const list = Array.isArray(messages) ? messages : [messages];
  const e = new DomainError('INVALID', list.join('; '));
  e.details = list;
  return e;
}

/** Aktualny czas lokalny turnieju jako 'YYYY-MM-DDTHH:MM' (strefa TOURNAMENT_TZ, domyślnie Europe/Warsaw). */
function nowLocal(tz = process.env.TOURNAMENT_TZ || 'Europe/Warsaw', date = new Date()) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).reduce((a, p) => { a[p.type] = p.value; return a; }, {});
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

const KO_FIRST_STAGES = ['R16', 'QF', 'SF', 'FINAL'];

function createTournamentService({ db, repos, now = () => nowLocal(), hooks = {} }) {
  const { teams, groups, tournaments, matches } = repos;

  // ── pomocnicze ────────────────────────────────────────────────────────
  function mustTournament(id) {
    const t = tournaments.get(id);
    if (!t) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
    return t;
  }

  function toEngine(m) {
    return { id: m.code, stage: m.stage, groupId: m.groupId, pitchId: m.pitchId, start: m.start,
      durationMin: m.durationMin, team1Id: m.team1Id, team2Id: m.team2Id };
  }

  function groupTeamIds(g) {
    return g.slots.map((s) => s.teamId).filter((x) => x != null);
  }

  function teamNameMap(tournamentId) {
    return new Map(teams.listTeams(tournamentId).map((t) => [t.id, t.name]));
  }

  // ── kreator i ustawienia ──────────────────────────────────────────────
  /** Walidacja struktury turnieju silnikiem; zwraca { groupSizes } albo rzuca INVALID. */
  function assertStructure(settings) {
    const v = engine.validateConfig(settings);
    if (!v.ok) throw invalid(v.errors);
    return v;
  }

  /** Kreator: tworzy turniej (szkic) z grupami i boiskami wg ustawień. */
  function createFromWizard(payload, userId) {
    const t0 = tournaments.create({ year: payload.year, name: payload.name, eventDate: payload.eventDate || null, settings: payload.settings || {} });
    try {
      const v = assertStructure(t0.settings);
      tx(db, () => {
        groups.createGroups(t0.id, v.groupSizes);
        const names = Array.from({ length: t0.settings.pitchCount }, (_, i) => `Boisko ${i + 1}`);
        const pitches = groups.setPitches(t0.id, names);
        groups.getGroups(t0.id).forEach((g, i) => groups.setGroupPitch(g.id, pitches[i % pitches.length].id));
      });
    } catch (e) {
      tournaments.remove(t0.id); // szkic z błędnymi ustawieniami nie zostaje w bazie
      throw e;
    }
    audit(db, { userId, action: 'TOURNAMENT_CREATE', entity: 'tournament', entityId: t0.id, newValue: { year: t0.year, name: t0.name } });
    return tournaments.get(t0.id);
  }

  /** Zmiana ustawień; walidacja PRZED zapisem; zmiana struktury (grupy/awans/boiska) tylko przed wygenerowaniem terminarza. */
  function updateSettings(tournamentId, patch, userId) {
    const before = mustTournament(tournamentId);
    assertWritable(db, tournamentId);
    const merged = mergeSettings(before.settings, patch || {});
    if (!merged.ok) throw invalid(merged.errors);
    const v = assertStructure(merged.value);
    const structural = ['teamsCount', 'groupsCount', 'advancePerGroup', 'koSize', 'pitchCount']
      .some((k) => merged.value[k] !== before.settings[k]);
    if (structural && matches.hasMatches(tournamentId)) {
      throw new DomainError('CONFLICT', 'Terminarz już wygenerowany — nie można zmienić struktury turnieju');
    }
    tx(db, () => {
      tournaments.updateSettings(tournamentId, patch);
      if (structural) {
        groups.createGroups(tournamentId, v.groupSizes);
        const names = Array.from({ length: merged.value.pitchCount }, (_, i) => `Boisko ${i + 1}`);
        const pitches = groups.setPitches(tournamentId, names);
        groups.getGroups(tournamentId).forEach((g, i) => groups.setGroupPitch(g.id, pitches[i % pitches.length].id));
      }
    });
    audit(db, { userId, action: 'SETTINGS_UPDATE', entity: 'tournament', entityId: tournamentId, oldValue: patch, newValue: patch });
    return tournaments.get(tournamentId);
  }

  /** Lista kontrolna przygotowań (ekran Start). */
  function checklist(tournamentId) {
    const t = mustTournament(tournamentId);
    const allTeams = teams.listTeams(tournamentId, t.settings.teamLimit);
    const gs = groups.getGroups(tournamentId);
    const slotsTotal = gs.reduce((a, g) => a + g.size, 0);
    const slotsFilled = gs.reduce((a, g) => a + groupTeamIds(g).length, 0);
    const c = matches.counts(tournamentId);
    return {
      teams: { done: allTeams.filter((x) => !x.isReserve).length >= t.settings.teamsCount, have: allTeams.filter((x) => !x.isReserve).length, need: t.settings.teamsCount },
      groups: { done: slotsTotal > 0 && slotsFilled === slotsTotal, filled: slotsFilled, total: slotsTotal },
      pitches: { done: gs.length > 0 && gs.every((g) => g.pitchId != null) },
      schedule: { done: c.groupTotal > 0, matches: c.groupTotal },
      knockout: { done: c.koTotal > 0, matches: c.koTotal },
      progress: { groupApproved: c.groupApproved, groupTotal: c.groupTotal, koApproved: c.koApproved, koTotal: c.koTotal },
    };
  }

  // ── terminarz ─────────────────────────────────────────────────────────
  function generateSchedule(tournamentId, userId) {
    const t = mustTournament(tournamentId);
    assertWritable(db, tournamentId);
    if (!t.eventDate) throw invalid('Ustaw datę turnieju przed wygenerowaniem terminarza');
    const gs = groups.getGroups(tournamentId);
    if (gs.length === 0) throw invalid('Brak grup');
    const engineGroups = gs.map((g) => {
      const ids = groupTeamIds(g);
      if (ids.length !== g.size) throw invalid(`Grupa ${g.name}: uzupełnij wszystkie miejsca (${ids.length}/${g.size})`);
      if (g.pitchId == null) throw invalid(`Grupa ${g.name}: przypisz boisko`);
      return { id: g.name, pitchId: g.pitchId, teamIds: ids };
    });
    const sched = engine.generateGroupSchedule({
      date: t.eventDate, startTime: t.settings.startTime, matchMinutes: t.settings.matchMinutes,
      breakMinutes: t.settings.breakMinutes, groups: engineGroups,
    });
    const idByName = new Map(gs.map((g) => [g.name, g.id]));
    const rows = sched.map((m) => ({ code: m.id, groupId: idByName.get(m.groupId), pitchId: m.pitchId, round: m.round,
      slot: m.slot, team1Id: m.team1Id, team2Id: m.team2Id, start: m.start, durationMin: m.durationMin }));
    const out = matches.replaceGroupMatches(tournamentId, rows);
    audit(db, { userId, action: 'SCHEDULE_GENERATE', entity: 'tournament', entityId: tournamentId, newValue: { matches: out.length } });
    return out;
  }

  /** Przesunięcie meczu i następnych w grupie (patrz schedule.shift). */
  function shiftSchedule(tournamentId, { fromCode, minutes, includePitchMates = false }, userId) {
    mustTournament(tournamentId);
    assertWritable(db, tournamentId);
    if (!Number.isInteger(minutes) || Math.abs(minutes) > 600) throw invalid('Przesunięcie musi być liczbą całkowitą minut (do 600)');
    const all = matches.listMatches(tournamentId);
    const from = all.find((m) => m.code === fromCode);
    if (!from) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
    if (from.stage !== 'GROUP') throw invalid('Przesuwanie dotyczy meczów grupowych (mecze pucharowe — zmień godzinę ręcznie)');
    const res = engine.shift(all.map(toEngine), { groupId: from.groupId, fromMatchId: fromCode, minutes, includePitchMates });
    if (!res.ok) throw invalid(res.errors);
    matches.setSchedule(tournamentId, res.changed.map((c) => ({ code: c.id, start: c.to })));
    audit(db, { userId, action: 'SCHEDULE_SHIFT', entity: 'tournament', entityId: tournamentId,
      newValue: { fromCode, minutes, includePitchMates, changed: res.changed.length } });
    if (hooks.onScheduleShifted) hooks.onScheduleShifted({ tournamentId, fromCode, minutes, changed: res.changed });
    return { changed: res.changed, warnings: res.warnings, matches: matches.listMatches(tournamentId) };
  }

  // ── faza pucharowa ────────────────────────────────────────────────────
  function qualified(tournamentId) {
    const t = mustTournament(tournamentId);
    const gs = groups.getGroups(tournamentId);
    return engine.qualifiedPlaces(gs.map((g) => g.name), t.settings.advancePerGroup);
  }

  /** Pary pierwszej rundy odtworzone z meczów w bazie ([['A1','B4'],...]) albo []. */
  function knockoutPairs(tournamentId) {
    const ko = matches.listMatches(tournamentId).filter((m) => m.stage !== 'GROUP' && m.stage !== 'THIRD');
    const first = KO_FIRST_STAGES.find((s) => ko.some((m) => m.stage === s));
    if (!first) return [];
    return ko.filter((m) => m.stage === first).sort((a, b) => a.pairNo - b.pairNo).map((m) => [m.src1, m.src2]);
  }

  function knockoutPreview(tournamentId, pairs) {
    const t = mustTournament(tournamentId);
    const q = qualified(tournamentId);
    const v = engine.validateFirstRound(pairs, q);
    if (!v.ok) return { ok: false, errors: v.errors, warnings: v.warnings, qualified: q };
    return { ok: true, errors: [], warnings: v.warnings, qualified: q,
      bracket: engine.buildBracket(pairs, { thirdPlace: t.settings.thirdPlaceMatch }),
      sameGroup: engine.earliestSameGroupMeeting(pairs) };
  }

  /** Zatwierdza pary i tworzy wszystkie mecze fazy pucharowej z godzinami; opcjonalnie startAt 'YYYY-MM-DDTHH:MM'. */
  function confirmKnockout(tournamentId, pairs, { startAt } = {}, userId) {
    const t = mustTournament(tournamentId);
    assertWritable(db, tournamentId);
    const all = matches.listMatches(tournamentId);
    const groupMatches = all.filter((m) => m.stage === 'GROUP');
    if (groupMatches.length === 0) throw invalid('Najpierw wygeneruj terminarz fazy grupowej');
    const prev = knockoutPairs(tournamentId);
    if (all.some((m) => m.stage !== 'GROUP' && m.approved)) throw new DomainError('CONFLICT', 'Faza pucharowa już się rozpoczęła — nie można zmienić par');
    const q = qualified(tournamentId);
    const v = engine.validateFirstRound(pairs, q);
    if (!v.ok) throw invalid(v.errors);
    const bracket = engine.buildBracket(pairs, { thirdPlace: t.settings.thirdPlaceMatch });
    const pitches = groups.getPitches(tournamentId);
    const start = startAt || engine.defaultKoStart(groupMatches.map(toEngine), t.settings.breakMinutes);
    const sched = engine.generateKnockoutSchedule({ bracket, pitchIds: pitches.map((p) => p.id), startAt: start,
      koMatchMinutes: t.settings.koMatchMinutes, finalMinutes: t.settings.finalMinutes, breakMinutes: t.settings.breakMinutes });
    const byId = new Map(bracket.map((b) => [b.id, b]));
    const rows = sched.map((s) => ({ code: s.id, stage: s.stage, pairNo: byId.get(s.id).pairNo, src1: byId.get(s.id).src1,
      src2: byId.get(s.id).src2, pitchId: s.pitchId, round: s.round, slot: s.slot, team1Id: null, team2Id: null,
      start: s.start, durationMin: s.durationMin }));
    matches.replaceKnockoutMatches(tournamentId, rows);
    refreshKnockout(tournamentId);
    audit(db, { userId, action: 'KNOCKOUT_CONFIRM', entity: 'tournament', entityId: tournamentId, oldValue: prev, newValue: pairs });
    return { warnings: v.warnings, matches: matches.listMatches(tournamentId).filter((m) => m.stage !== 'GROUP') };
  }

  // ── tabele ────────────────────────────────────────────────────────────
  function groupStandings(tournamentId, g, nameOf, cfg) {
    const ids = groupTeamIds(g);
    const played = matches.approvedGroupMatches(tournamentId, g.id);
    const res = engine.standings(ids, played, cfg, tournaments.getOverrides(g.id));
    return {
      groupId: g.id, name: g.name,
      rows: res.rows.map((r) => ({ ...r, teamName: nameOf.get(r.teamId) || '' })),
      needsDecision: res.needsDecision.map((set) => set.map((id) => ({ teamId: id, teamName: nameOf.get(id) || '' }))),
    };
  }

  function standings(tournamentId) {
    const t = mustTournament(tournamentId);
    const nameOf = teamNameMap(tournamentId);
    return groups.getGroups(tournamentId).map((g) => groupStandings(tournamentId, g, nameOf, t.settings));
  }

  /** Miejsca z grup rozstrzygnięte tylko gdy wszystkie mecze grupy są zatwierdzone i miejsce nie jest w nierozstrzygniętym remisie. */
  function placeMap(tournamentId, t, hypotheticalGroupId, hypotheticalPlayed) {
    const out = {};
    const all = matches.listMatches(tournamentId);
    for (const g of groups.getGroups(tournamentId)) {
      const gm = all.filter((m) => m.stage === 'GROUP' && m.groupId === g.id);
      if (gm.length === 0 || !gm.every((m) => m.approved)) continue;
      const ids = groupTeamIds(g);
      const played = g.id === hypotheticalGroupId ? hypotheticalPlayed : matches.approvedGroupMatches(tournamentId, g.id);
      const res = engine.standings(ids, played, t.settings, tournaments.getOverrides(g.id));
      res.rows.forEach((r) => { if (!r.tied) out[`${g.name}${r.position}`] = r.teamId; });
    }
    return out;
  }

  /** Podstawia drużyny w meczach pucharowych z tabel i wyników. */
  function refreshKnockout(tournamentId) {
    const t = mustTournament(tournamentId);
    const ko = matches.listMatches(tournamentId).filter((m) => m.stage !== 'GROUP');
    if (ko.length === 0) return;
    const bracket = ko.map((m) => ({ id: m.code, stage: m.stage, src1: m.src1, src2: m.src2 }));
    const resolved = engine.resolve(bracket, placeMap(tournamentId, t), matches.knockoutResults(tournamentId));
    matches.setKnockoutTeams(tournamentId, resolved.map((r) => ({ code: r.id, team1Id: r.team1Id, team2Id: r.team2Id })));
  }

  function setStandingsOverride(tournamentId, groupId, orders, reason, userId) {
    const t = mustTournament(tournamentId);
    assertWritable(db, tournamentId);
    const g = groups.getGroups(tournamentId).find((x) => x.id === groupId);
    if (!g) throw new DomainError('NOT_FOUND', 'Nie ma takiej grupy');
    const nameOf = teamNameMap(tournamentId);
    tournaments.clearOverrides(groupId);
    const current = groupStandings(tournamentId, g, nameOf, t.settings);
    const sets = current.needsDecision.map((s) => s.map((x) => x.teamId).sort((a, b) => a - b));
    for (const o of orders) {
      const key = [...o].sort((a, b) => a - b).join(',');
      if (!sets.some((s) => s.join(',') === key)) throw invalid('Kolejność nie odpowiada żadnemu nierozstrzygniętemu remisowi');
    }
    tournaments.setOverrides(groupId, orders, reason || '', userId);
    refreshKnockout(tournamentId);
    audit(db, { userId, action: 'STANDINGS_OVERRIDE', entity: 'group', entityId: groupId, newValue: { orders, reason } });
    return groupStandings(tournamentId, g, nameOf, t.settings);
  }

  // ── wynik meczu ───────────────────────────────────────────────────────
  /**
   * Zatwierdza wynik (albo poprawia już zatwierdzony). payload:
   * { goals1, goals2, pen1?, pen2?, players1:[{playerId,goals}], players2:[...], own1, own2, expectedVersion? }
   */
  function approveResult(tournamentId, matchId, payload, userId) {
    const t = mustTournament(tournamentId);
    assertWritable(db, tournamentId);
    const m = matches.getMatch(matchId);
    if (!m || m.tournamentId !== tournamentId) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
    if (m.team1Id == null || m.team2Id == null) throw invalid('Obie drużyny meczu nie są jeszcze znane');
    const knockout = m.stage !== 'GROUP';
    const val = engine.validateResult({
      goals1: payload.goals1, goals2: payload.goals2, players1: payload.players1 || [], players2: payload.players2 || [],
      own1: payload.own1 ?? 0, own2: payload.own2 ?? 0, knockout, pen1: payload.pen1, pen2: payload.pen2,
    });
    if (!val.ok) throw invalid(val.errors);
    const winnerId = val.winner === 1 ? m.team1Id : val.winner === 2 ? m.team2Id : null;

    if (m.approved) checkCorrectionSafe(tournamentId, t, m, winnerId, payload);

    const out = matches.approve(matchId, {
      goals1: payload.goals1, goals2: payload.goals2,
      pen1: knockout && payload.goals1 === payload.goals2 ? payload.pen1 : null,
      pen2: knockout && payload.goals1 === payload.goals2 ? payload.pen2 : null,
      winnerId,
      players: [...(payload.players1 || []), ...(payload.players2 || [])],
      ownGoals: { team1: payload.own1 ?? 0, team2: payload.own2 ?? 0 },
      expectedVersion: payload.expectedVersion,
    }, userId);
    refreshKnockout(tournamentId);
    audit(db, { userId, action: m.approved ? 'RESULT_CORRECT' : 'RESULT_APPROVE', entity: 'match', entityId: matchId,
      oldValue: m.approved ? { goals1: m.goals1, goals2: m.goals2, pen1: m.pen1, pen2: m.pen2 } : null,
      newValue: { goals1: payload.goals1, goals2: payload.goals2, pen1: out.pen1, pen2: out.pen2 } });
    if (hooks.onApproved) hooks.onApproved({ tournamentId, match: matches.getMatch(matchId), correction: m.approved });
    return matches.getMatch(matchId);
  }

  /** Reguły zależności przy korekcie zatwierdzonego meczu (plan 5.7). */
  function checkCorrectionSafe(tournamentId, t, m, newWinnerId, payload) {
    const all = matches.listMatches(tournamentId);
    if (m.stage !== 'GROUP') {
      if (m.winnerId !== newWinnerId) {
        const dep = all.find((x) => x.approved && (x.src1 === `W:${m.code}` || x.src2 === `W:${m.code}` ||
          x.src1 === `L:${m.code}` || x.src2 === `L:${m.code}`));
        if (dep) throw new DomainError('CONFLICT', `Najpierw popraw późniejszy mecz (${dep.code}) — zależy od tego wyniku`);
      }
      return;
    }
    // mecz grupowy: jeśli rozpoczęła się faza pucharowa, korekta nie może zmienić miejsc w grupie
    if (!all.some((x) => x.stage !== 'GROUP' && x.approved)) return;
    const before = placeMap(tournamentId, t);
    const played = matches.approvedGroupMatches(tournamentId, m.groupId).filter((p) => !(p.team1 === m.team1Id && p.team2 === m.team2Id));
    played.push({ team1: m.team1Id, team2: m.team2Id, goals1: payload.goals1, goals2: payload.goals2 });
    const after = placeMap(tournamentId, t, m.groupId, played);
    const changed = Object.keys(before).some((k) => after[k] !== before[k]);
    if (changed) throw new DomainError('CONFLICT', 'Korekta zmienia miejsca w grupie, a faza pucharowa już się rozpoczęła');
  }

  // ── stan publiczny (bez danych osobowych) ─────────────────────────────
  function matchState(m, nowTs) {
    if (m.approved) return 'approved';
    if (nowTs < m.start) return 'scheduled';
    return nowTs < engine.addMinutes(m.start, m.durationMin) ? 'in_progress' : 'awaiting_result';
  }

  function publicState(tournamentId) {
    const t = mustTournament(tournamentId);
    const nowTs = now();
    const nameOf = teamNameMap(tournamentId);
    const all = matches.listMatches(tournamentId);
    const state = {
      tournament: { id: t.id, year: t.year, name: t.name, eventDate: t.eventDate, status: t.status },
      location: t.settings.location || '',
      announcements: (t.settings.announcements || []).map((x) => (x.url ? { text: x.text, url: x.url } : { text: x.text, url: '' })),
      settings: { pointsWin: t.settings.pointsWin, pointsDraw: t.settings.pointsDraw, pointsLoss: t.settings.pointsLoss,
        thirdPlaceMatch: t.settings.thirdPlaceMatch, advancePerGroup: t.settings.advancePerGroup, koSize: t.settings.koSize },
      groups: groups.getGroups(tournamentId).map((g) => {
        const st = groupStandings(tournamentId, g, nameOf, t.settings);
        return { name: g.name, pitchId: g.pitchId, standings: st.rows.map((r) => ({ position: r.position, teamId: r.teamId, team: r.teamName,
          played: r.played, wins: r.wins, draws: r.draws, losses: r.losses, gf: r.gf, ga: r.ga, gd: r.gd, points: r.points, tied: r.tied })) };
      }),
      matches: all.map((m) => ({
        code: m.code, stage: m.stage, group: m.groupName, pitch: m.pitchName, start: m.start, durationMin: m.durationMin,
        team1: m.team1Name, team2: m.team2Name, src1: m.src1, src2: m.src2,
        goals1: m.approved ? m.goals1 : null, goals2: m.approved ? m.goals2 : null,
        pen1: m.approved ? m.pen1 : null, pen2: m.approved ? m.pen2 : null,
        winner: m.approved && m.winnerId ? nameOf.get(m.winnerId) || null : null, state: matchState(m, nowTs),
      })),
      scorers: matches.topScorers(tournamentId).map((s) => ({ name: s.name, team: s.teamName, total: s.total, byStage: s.byStage })),
      // składy meczowe (tylko imiona i nazwiska zawodników — bez kontaktów), jak w edycji 2026
      lineups: teams.listTeams(tournamentId, t.settings.teamLimit).filter((x) => !x.isReserve)
        .map((x) => ({ name: x.name, players: teams.listPlayers(x.id).map((p) => p.name) })),
    };
    const etag = `"${crypto.createHash('sha1').update(JSON.stringify(state)).digest('hex')}"`;
    return { state, etag };
  }

  // ── archiwizacja ──────────────────────────────────────────────────────
  /** Archiwizuje aktywny turniej po zatwierdzeniu finału: buduje archiwum (bez danych osobowych) i blokuje edycję. */
  function archiveTournament(tournamentId, userId) {
    const t = mustTournament(tournamentId);
    if (t.status !== 'ACTIVE') throw new DomainError('CONFLICT', 'Archiwizować można tylko aktywny turniej');
    const all = matches.listMatches(tournamentId);
    const fin = all.find((m) => m.stage === 'FINAL');
    if (!fin || !fin.approved) throw invalid('Najpierw zatwierdź wynik finału');
    const { buildArchive } = require('../export/archive');
    const nameOf = teamNameMap(tournamentId);
    const mainTeams = teams.listTeams(tournamentId, t.settings.teamLimit).filter((x) => !x.isReserve);
    const results = {};
    for (const m of all.filter((x) => x.approved)) results[m.code] = { players: matches.getResult(m.id).players.map((p) => ({ playerId: p.playerId, goals: p.goals })) };
    const input = {
      generatedAt: new Date().toISOString(),
      tournament: { year: t.year, name: t.name, eventDate: t.eventDate, location: t.settings.location || '' },
      groups: groups.getGroups(tournamentId).map((g) => {
        const st = groupStandings(tournamentId, g, nameOf, t.settings);
        return { name: g.name, standings: st.rows.map((r) => ({ position: r.position, teamId: r.teamId, teamName: r.teamName, played: r.played,
          wins: r.wins, draws: r.draws, losses: r.losses, gf: r.gf, ga: r.ga, gd: r.gd, points: r.points })) };
      }),
      teams: mainTeams.map((x) => ({ id: x.id, name: x.name })),
      players: mainTeams.flatMap((x) => teams.listPlayers(x.id).map((p) => ({ id: p.id, teamId: x.id, name: p.name }))),
      matches: all.map((m) => ({ code: m.code, stage: m.stage, groupName: m.groupName, start: m.start, durationMin: m.durationMin,
        team1Id: m.team1Id, team2Id: m.team2Id, team1Name: m.team1Name, team2Name: m.team2Name, goals1: m.goals1, goals2: m.goals2,
        pen1: m.pen1, pen2: m.pen2, winnerId: m.winnerId, approved: m.approved })),
      results,
      scorers: matches.topScorers(tournamentId),
    };
    const archive = buildArchive(input);
    tournaments.archive(tournamentId, archive);
    audit(db, { userId, action: 'TOURNAMENT_ARCHIVE', entity: 'tournament', entityId: tournamentId, newValue: archive.summary });
    return archive;
  }

  return {
    createFromWizard, updateSettings, checklist, generateSchedule, shiftSchedule,
    qualified, knockoutPairs, knockoutPreview, confirmKnockout, refreshKnockout,
    standings, setStandingsOverride, approveResult, archiveTournament, publicState, matchState, nowLocal,
  };
}

module.exports = { createTournamentService, nowLocal };
