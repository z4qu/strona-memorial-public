'use strict';
/**
 * Repozytorium meczów (faza 2, agent D). Wszystkie zapytania parametryzowane.
 */
const { DomainError, tx, nowIso, assertWritable } = require('../db');

const KO_STAGES = ['R16', 'QF', 'SF', 'THIRD', 'FINAL'];
const START_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const MAX_ROWS = 500;
const MAX_PLAYER_ROWS = 200;
const STAGE_KEYS = ['GROUP', 'R16', 'QF', 'SF', 'THIRD', 'FINAL'];

const SELECT_MATCH = `SELECT m.id, m.tournament_id, m.code, m.stage, m.group_id, g.name AS group_name,
  m.pitch_id, pi.name AS pitch_name, m.round, m.slot, m.pair_no, m.team1_id, m.team2_id,
  t1.name AS team1_name, t2.name AS team2_name, m.src1, m.src2, m.scheduled_at, m.duration_min,
  m.goals1, m.goals2, m.pen1, m.pen2, m.winner_id, m.approved_at, m.version
  FROM matches m
  LEFT JOIN groups g ON g.id = m.group_id
  LEFT JOIN pitches pi ON pi.id = m.pitch_id
  LEFT JOIN teams t1 ON t1.id = m.team1_id
  LEFT JOIN teams t2 ON t2.id = m.team2_id`;

const INSERT_MATCH = `INSERT INTO matches (tournament_id, code, stage, group_id, pitch_id, round, slot, pair_no,
  team1_id, team2_id, src1, src2, scheduled_at, duration_min, version, updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`;

const OWNED_SQL = {
  team: 'SELECT 1 AS x FROM teams WHERE id = ? AND tournament_id = ?',
  group: 'SELECT 1 AS x FROM groups WHERE id = ? AND tournament_id = ?',
  pitch: 'SELECT 1 AS x FROM pitches WHERE id = ? AND tournament_id = ?',
};

function invalid(msg) {
  return new DomainError('INVALID', msg);
}

function conflict(msg) {
  return new DomainError('CONFLICT', msg);
}

const CONFLICT_VERSION = 'Dane zmienił ktoś inny — odśwież';

function isInt(v, min) {
  return Number.isInteger(v) && v >= min;
}

function requireInt(v, min, label) {
  if (!isInt(v, min)) throw invalid(`${label}: wymagana liczba całkowita nie mniejsza niż ${min}`);
  return v;
}

function optionalInt(v, min, label) {
  return v == null ? null : requireInt(v, min, label);
}

function checkStart(v) {
  const m = typeof v === 'string' ? START_RE.exec(v) : null;
  if (!m || Number(m[4]) > 23 || Number(m[5]) > 59) {
    throw invalid('Nieprawidłowy format daty i godziny (RRRR-MM-DDTGG:MM)');
  }
  return v;
}

function checkCode(v) {
  if (typeof v !== 'string') throw invalid('Nieprawidłowy kod meczu');
  const s = v.trim();
  if (!s || s.length > 20) throw invalid('Kod meczu musi mieć 1–20 znaków');
  return s;
}

function checkDuration(v) {
  requireInt(v, 1, 'Czas trwania');
  if (v > 600) throw invalid('Czas trwania nie może przekraczać 600 minut');
  return v;
}

function checkOptText(v, max, label) {
  if (v == null) return null;
  if (typeof v !== 'string' || v.length > max) throw invalid(`${label} może mieć co najwyżej ${max} znaków`);
  return v;
}

function checkList(v, max, label) {
  if (!Array.isArray(v) || v.length > max) throw invalid(`${label}: nieprawidłowa lista`);
  return v;
}

function toMatch(r) {
  return {
    id: r.id,
    tournamentId: r.tournament_id,
    code: r.code,
    stage: r.stage,
    groupId: r.group_id ?? null,
    groupName: r.group_name ?? null,
    pitchId: r.pitch_id ?? null,
    pitchName: r.pitch_name ?? null,
    round: r.round,
    slot: r.slot,
    pairNo: r.pair_no ?? null,
    team1Id: r.team1_id ?? null,
    team2Id: r.team2_id ?? null,
    team1Name: r.team1_name ?? null,
    team2Name: r.team2_name ?? null,
    src1: r.src1 ?? null,
    src2: r.src2 ?? null,
    start: r.scheduled_at,
    durationMin: r.duration_min,
    goals1: r.goals1 ?? null,
    goals2: r.goals2 ?? null,
    pen1: r.pen1 ?? null,
    pen2: r.pen2 ?? null,
    winnerId: r.winner_id ?? null,
    approved: r.approved_at != null,
    approvedAt: r.approved_at ?? null,
    version: r.version,
  };
}

function createMatchesRepo(db) {
  const one = (sql, ...params) => db.prepare(sql).get(...params);
  // node:sqlite zwraca obiekty bez prototypu; kopiujemy do zwykłych obiektów.
  const all = (sql, ...params) => db.prepare(sql).all(...params).map((r) => ({ ...r }));
  const exec = (sql, ...params) => db.prepare(sql).run(...params);

  function rowById(id) {
    return one('SELECT * FROM matches WHERE id = ?', id) ?? null;
  }

  function getMatch(id) {
    const r = one(`${SELECT_MATCH} WHERE m.id = ?`, id);
    return r ? toMatch(r) : null;
  }

  function assertOwned(kind, id, tournamentId, label) {
    if (!one(OWNED_SQL[kind], id, tournamentId)) throw invalid(`${label} nie należy do tego turnieju`);
  }

  /** Zwraca id (po sprawdzeniu przynależności do turnieju) albo null. */
  function ownedOrNull(kind, v, tournamentId, label) {
    if (v == null) return null;
    requireInt(v, 1, label);
    assertOwned(kind, v, tournamentId, label);
    return v;
  }

  function assertPlayersTeamsDiffer(team1Id, team2Id) {
    if (team1Id != null && team1Id === team2Id) throw invalid('Ta sama drużyna po obu stronach meczu');
  }

  /** Normalizacja wiersza meczu grupowego (isGroup) lub pucharowego. */
  function normalizeRow(r, tournamentId, isGroup) {
    if (!r || typeof r !== 'object') throw invalid('Nieprawidłowy wiersz meczu');
    const code = checkCode(r.code);
    const stage = isGroup ? 'GROUP' : r.stage;
    if (!isGroup && !KO_STAGES.includes(stage)) throw invalid('Nieznany etap meczu pucharowego');
    const groupId = isGroup ? requireInt(r.groupId, 1, 'Grupa') : null;
    if (isGroup) assertOwned('group', groupId, tournamentId, 'Grupa');
    const team1Id = ownedOrNull('team', r.team1Id, tournamentId, 'Drużyna 1');
    const team2Id = ownedOrNull('team', r.team2Id, tournamentId, 'Drużyna 2');
    assertPlayersTeamsDiffer(team1Id, team2Id);
    return {
      code,
      stage,
      groupId,
      pitchId: ownedOrNull('pitch', r.pitchId, tournamentId, 'Boisko'),
      round: requireInt(r.round ?? 1, 1, 'Runda'),
      slot: requireInt(r.slot ?? 0, 0, 'Kolejność na boisku'),
      pairNo: isGroup ? null : optionalInt(r.pairNo, 1, 'Numer pary'),
      team1Id,
      team2Id,
      src1: isGroup ? null : checkOptText(r.src1, 20, 'Źródło drużyny 1'),
      src2: isGroup ? null : checkOptText(r.src2, 20, 'Źródło drużyny 2'),
      start: checkStart(r.start),
      durationMin: checkDuration(r.durationMin),
    };
  }

  function assertUniqueCodes(list) {
    const seen = new Set();
    for (const n of list) {
      if (seen.has(n.code)) throw invalid(`Powtórzony kod meczu: ${n.code}`);
      seen.add(n.code);
    }
  }

  /** Wstawia mecze (po usunięciu starych); zwraca nowe mecze. Wywoływane w tx. */
  function insertAll(tournamentId, list) {
    const ids = [];
    for (const n of list) {
      if (one('SELECT 1 AS x FROM matches WHERE tournament_id = ? AND code = ?', tournamentId, n.code)) {
        throw invalid(`Kod meczu ${n.code} jest już zajęty`);
      }
      const res = exec(
        INSERT_MATCH,
        tournamentId, n.code, n.stage, n.groupId, n.pitchId, n.round, n.slot, n.pairNo,
        n.team1Id, n.team2Id, n.src1, n.src2, n.start, n.durationMin, nowIso()
      );
      ids.push(Number(res.lastInsertRowid));
    }
    return ids.map((id) => getMatch(id));
  }

  function listMatches(tournamentId) {
    return all(`${SELECT_MATCH} WHERE m.tournament_id = ? ORDER BY m.scheduled_at, m.id`, tournamentId).map(toMatch);
  }

  function hasMatches(tournamentId, scope) {
    if (scope === 'GROUP') {
      return one("SELECT 1 AS x FROM matches WHERE tournament_id = ? AND stage = 'GROUP' LIMIT 1", tournamentId) != null;
    }
    if (scope === 'KO') {
      return one("SELECT 1 AS x FROM matches WHERE tournament_id = ? AND stage <> 'GROUP' LIMIT 1", tournamentId) != null;
    }
    if (scope !== undefined && scope !== null) throw invalid('Nieznany zakres (GROUP lub KO)');
    return one('SELECT 1 AS x FROM matches WHERE tournament_id = ? LIMIT 1', tournamentId) != null;
  }

  function counts(tournamentId) {
    const r = one(
      `SELECT
         COALESCE(SUM(CASE WHEN stage = 'GROUP' THEN 1 ELSE 0 END), 0) AS group_total,
         COALESCE(SUM(CASE WHEN stage = 'GROUP' AND approved_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS group_approved,
         COALESCE(SUM(CASE WHEN stage <> 'GROUP' THEN 1 ELSE 0 END), 0) AS ko_total,
         COALESCE(SUM(CASE WHEN stage <> 'GROUP' AND approved_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS ko_approved
       FROM matches WHERE tournament_id = ?`,
      tournamentId
    );
    return {
      groupTotal: Number(r.group_total),
      groupApproved: Number(r.group_approved),
      koTotal: Number(r.ko_total),
      koApproved: Number(r.ko_approved),
    };
  }

  function replaceGroupMatches(tournamentId, rows) {
    assertWritable(db, tournamentId);
    const list = checkList(rows, MAX_ROWS, 'Mecze grupowe').map((r) => normalizeRow(r, tournamentId, true));
    assertUniqueCodes(list);
    return tx(db, () => {
      if (one("SELECT 1 AS x FROM matches WHERE tournament_id = ? AND stage = 'GROUP' AND approved_at IS NOT NULL", tournamentId)) {
        throw conflict('Nie można zastąpić terminarza — część meczów grupowych jest zatwierdzona');
      }
      exec("DELETE FROM matches WHERE tournament_id = ? AND stage = 'GROUP'", tournamentId);
      return insertAll(tournamentId, list);
    });
  }

  function replaceKnockoutMatches(tournamentId, rows) {
    assertWritable(db, tournamentId);
    const list = checkList(rows, MAX_ROWS, 'Mecze pucharowe').map((r) => normalizeRow(r, tournamentId, false));
    assertUniqueCodes(list);
    return tx(db, () => {
      if (one("SELECT 1 AS x FROM matches WHERE tournament_id = ? AND stage <> 'GROUP' AND approved_at IS NOT NULL", tournamentId)) {
        throw conflict('Nie można zastąpić drabinki — część meczów pucharowych jest zatwierdzona');
      }
      exec("DELETE FROM matches WHERE tournament_id = ? AND stage <> 'GROUP'", tournamentId);
      return insertAll(tournamentId, list);
    });
  }

  function setSchedule(tournamentId, changes) {
    assertWritable(db, tournamentId);
    const items = checkList(changes, MAX_ROWS, 'Zmiany terminarza').map((c) => ({
      code: checkCode(c?.code),
      start: checkStart(c?.start),
    }));
    tx(db, () => {
      for (const it of items) {
        const m = one('SELECT id FROM matches WHERE tournament_id = ? AND code = ?', tournamentId, it.code);
        if (!m) throw new DomainError('NOT_FOUND', `Nie ma meczu o kodzie ${it.code}`);
        exec('UPDATE matches SET scheduled_at = ?, version = version + 1, updated_at = ? WHERE id = ?', it.start, nowIso(), m.id);
      }
    });
  }

  function updateMatchSchedule(id, patch, expectedVersion) {
    return tx(db, () => {
      const row = rowById(id);
      if (!row) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
      assertWritable(db, row.tournament_id);
      const p = patch && typeof patch === 'object' ? patch : {};
      const start = p.start === undefined ? row.scheduled_at : checkStart(p.start);
      const pitchId = p.pitchId === undefined ? row.pitch_id : ownedOrNull('pitch', p.pitchId, row.tournament_id, 'Boisko');
      if (expectedVersion != null) {
        requireInt(expectedVersion, 0, 'Wersja');
        if (expectedVersion !== row.version) throw conflict(CONFLICT_VERSION);
      }
      exec(
        'UPDATE matches SET scheduled_at = ?, pitch_id = ?, version = version + 1, updated_at = ? WHERE id = ?',
        start, pitchId, nowIso(), id
      );
      return getMatch(id);
    });
  }

  function setKnockoutTeams(tournamentId, items) {
    assertWritable(db, tournamentId);
    const list = checkList(items, MAX_ROWS, 'Drużyny drabinki').map((it) => {
      const code = checkCode(it?.code);
      const team1Id = ownedOrNull('team', it.team1Id, tournamentId, 'Drużyna 1');
      const team2Id = ownedOrNull('team', it.team2Id, tournamentId, 'Drużyna 2');
      assertPlayersTeamsDiffer(team1Id, team2Id);
      return { code, team1Id, team2Id };
    });
    tx(db, () => {
      for (const it of list) {
        const m = one(
          "SELECT id FROM matches WHERE tournament_id = ? AND code = ? AND stage <> 'GROUP' AND approved_at IS NULL",
          tournamentId, it.code
        );
        if (!m) continue;
        exec(
          'UPDATE matches SET team1_id = ?, team2_id = ?, version = version + 1, updated_at = ? WHERE id = ?',
          it.team1Id, it.team2Id, nowIso(), m.id
        );
      }
    });
  }

  function approve(matchId, data, userId) {
    return tx(db, () => {
      const row = rowById(matchId);
      if (!row) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
      assertWritable(db, row.tournament_id);
      if (!data || typeof data !== 'object') throw invalid('Brak danych wyniku');

      const goals1 = requireInt(data.goals1, 0, 'Gole drużyny 1');
      const goals2 = requireInt(data.goals2, 0, 'Gole drużyny 2');
      const pen1 = optionalInt(data.pen1, 0, 'Karne drużyny 1');
      const pen2 = optionalInt(data.pen2, 0, 'Karne drużyny 2');
      if (data.expectedVersion != null) {
        requireInt(data.expectedVersion, 0, 'Wersja');
        if (data.expectedVersion !== row.version) throw conflict(CONFLICT_VERSION);
      }
      if (row.team1_id == null || row.team2_id == null) throw invalid('Mecz nie ma jeszcze obu drużyn');

      const winnerId = data.winnerId == null ? null : requireInt(data.winnerId, 1, 'Zwycięzca');
      if (winnerId !== null && winnerId !== row.team1_id && winnerId !== row.team2_id) {
        throw invalid('Zwycięzca musi być jedną z drużyn meczu');
      }

      const players = checkList(data.players ?? [], MAX_PLAYER_ROWS, 'Zawodnicy');
      const seen = new Set();
      const playerGoals = [];
      for (const p of players) {
        const playerId = requireInt(p?.playerId, 1, 'Zawodnik');
        const goals = requireInt(p.goals, 0, 'Bramki zawodnika');
        if (seen.has(playerId)) throw invalid('Zawodnik występuje na liście więcej niż raz');
        seen.add(playerId);
        const pl = one('SELECT team_id FROM players WHERE id = ?', playerId);
        if (!pl || (pl.team_id !== row.team1_id && pl.team_id !== row.team2_id)) {
          throw invalid('Zawodnik nie należy do drużyn tego meczu');
        }
        if (goals > 0) playerGoals.push({ playerId, goals });
      }

      const own = data.ownGoals ?? {};
      if (typeof own !== 'object') throw invalid('Nieprawidłowe samobóje');
      const own1 = requireInt(own.team1 ?? 0, 0, 'Samobóje drużyny 1');
      const own2 = requireInt(own.team2 ?? 0, 0, 'Samobóje drużyny 2');

      const now = nowIso();
      exec(
        `UPDATE matches SET goals1 = ?, goals2 = ?, pen1 = ?, pen2 = ?, winner_id = ?,
           approved_at = ?, approved_by = ?, version = version + 1, updated_at = ?
         WHERE id = ?`,
        goals1, goals2, pen1, pen2, winnerId, now, userId ?? null, now, matchId
      );
      exec('DELETE FROM match_player_goals WHERE match_id = ?', matchId);
      exec('DELETE FROM match_own_goals WHERE match_id = ?', matchId);
      for (const pg of playerGoals) {
        exec('INSERT INTO match_player_goals (match_id, player_id, goals) VALUES (?,?,?)', matchId, pg.playerId, pg.goals);
      }
      if (own1 > 0) exec('INSERT INTO match_own_goals (match_id, team_id, own_goals) VALUES (?,?,?)', matchId, row.team1_id, own1);
      if (own2 > 0) exec('INSERT INTO match_own_goals (match_id, team_id, own_goals) VALUES (?,?,?)', matchId, row.team2_id, own2);
      return getMatch(matchId);
    });
  }

  function getResult(matchId) {
    const row = rowById(matchId);
    if (!row) return null;
    const players = all(
      `SELECT mpg.player_id AS playerId, p.team_id AS teamId, p.name AS name, mpg.goals AS goals
       FROM match_player_goals mpg
       JOIN players p ON p.id = mpg.player_id
       WHERE mpg.match_id = ?
       ORDER BY CASE WHEN p.team_id = ? THEN 0 ELSE 1 END, p.position, p.id`,
      matchId, row.team1_id
    );
    const ownGoals = { team1: 0, team2: 0 };
    for (const o of all('SELECT team_id, own_goals FROM match_own_goals WHERE match_id = ?', matchId)) {
      if (o.team_id === row.team1_id) ownGoals.team1 += o.own_goals;
      else if (o.team_id === row.team2_id) ownGoals.team2 += o.own_goals;
    }
    return { matchId, players, ownGoals };
  }

  function approvedGroupMatches(tournamentId, groupId) {
    return all(
      `SELECT team1_id AS team1, team2_id AS team2, goals1, goals2
       FROM matches
       WHERE tournament_id = ? AND group_id = ? AND stage = 'GROUP' AND approved_at IS NOT NULL
       ORDER BY scheduled_at, id`,
      tournamentId, groupId
    );
  }

  function knockoutResults(tournamentId) {
    const out = {};
    const rows = all(
      `SELECT code, team1_id, team2_id, winner_id FROM matches
       WHERE tournament_id = ? AND stage <> 'GROUP' AND approved_at IS NOT NULL AND winner_id IS NOT NULL`,
      tournamentId
    );
    for (const r of rows) {
      out[r.code] = {
        winnerId: r.winner_id,
        loserId: r.winner_id === r.team1_id ? r.team2_id : r.team1_id,
      };
    }
    return out;
  }

  function topScorers(tournamentId) {
    const rows = all(
      `SELECT p.id AS playerId, p.name AS name, p.team_id AS teamId, t.name AS teamName,
              m.stage AS stage, mpg.goals AS goals
       FROM match_player_goals mpg
       JOIN matches m ON m.id = mpg.match_id
       JOIN players p ON p.id = mpg.player_id
       JOIN teams t ON t.id = p.team_id
       WHERE m.tournament_id = ? AND m.approved_at IS NOT NULL AND mpg.goals > 0`,
      tournamentId
    );
    const byPlayer = new Map();
    for (const r of rows) {
      let e = byPlayer.get(r.playerId);
      if (!e) {
        const byStage = {};
        for (const s of STAGE_KEYS) byStage[s] = 0;
        e = { playerId: r.playerId, name: r.name, teamId: r.teamId, teamName: r.teamName, total: 0, byStage };
        byPlayer.set(r.playerId, e);
      }
      e.total += r.goals;
      e.byStage[r.stage] += r.goals;
    }
    return [...byPlayer.values()].sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pl')
    );
  }

  return {
    listMatches,
    getMatch: (id) => getMatch(id),
    hasMatches,
    counts,
    replaceGroupMatches,
    replaceKnockoutMatches,
    setSchedule,
    updateMatchSchedule,
    setKnockoutTeams,
    approve,
    getResult,
    approvedGroupMatches,
    knockoutResults,
    topScorers,
  };
}

module.exports = { createMatchesRepo };
