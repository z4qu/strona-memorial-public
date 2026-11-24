/**
 * groups.js — repozytorium grup: miejsca w grupach, przypisanie drużyn, boiska, grupa -> boisko.
 * Kontrakt: db/repo/contract.md (groups.js — agent B).
 */
const { DomainError, tx, assertWritable } = require('../db');

const MAX_GROUPS = 8;
const MIN_GROUP_SIZE = 1;
const MAX_GROUP_SIZE = 20;
const MAX_PITCHES = 8;
const MAX_PITCH_NAME = 40;

function isPosInt(v) {
  return Number.isInteger(v) && v > 0;
}

function requireId(v, what) {
  if (!isPosInt(v)) throw new DomainError('INVALID', `Nieprawidłowy identyfikator (${what})`);
  return v;
}

function loadGroup(db, groupId) {
  requireId(groupId, 'grupa');
  const g = db.prepare('SELECT id, tournament_id AS tournamentId FROM groups WHERE id = ?').get(groupId);
  if (!g) throw new DomainError('NOT_FOUND', 'Nie ma takiej grupy');
  return g;
}

/** Czy turniej ma jakiekolwiek mecze (stage undefined) albo mecze danego etapu. */
function hasMatches(db, tournamentId, stage) {
  const row = stage
    ? db.prepare('SELECT 1 AS x FROM matches WHERE tournament_id = ? AND stage = ? LIMIT 1').get(tournamentId, stage)
    : db.prepare('SELECT 1 AS x FROM matches WHERE tournament_id = ? LIMIT 1').get(tournamentId);
  return row !== undefined;
}

function createGroupsRepo(db) {
  function getPitches(tournamentId) {
    requireId(tournamentId, 'turniej');
    return db
      .prepare(
        'SELECT id, tournament_id AS tournamentId, name, position FROM pitches WHERE tournament_id = ? ORDER BY position, id'
      )
      .all(tournamentId)
      .map((r) => ({ id: Number(r.id), tournamentId: Number(r.tournamentId), name: r.name, position: Number(r.position) }));
  }

  function getGroups(tournamentId) {
    requireId(tournamentId, 'turniej');
    const groups = db
      .prepare(
        `SELECT g.id, g.tournament_id AS tournamentId, g.name, g.size, gp.pitch_id AS pitchId
           FROM groups g
           LEFT JOIN group_pitch gp ON gp.group_id = g.id
          WHERE g.tournament_id = ?
          ORDER BY g.name`
      )
      .all(tournamentId);
    const slotRows = db
      .prepare(
        `SELECT gs.group_id AS groupId, gs.slot_no AS slotNo, gs.team_id AS teamId
           FROM group_slots gs
           JOIN groups g ON g.id = gs.group_id
          WHERE g.tournament_id = ?
          ORDER BY gs.group_id, gs.slot_no`
      )
      .all(tournamentId);

    const slotsByGroup = new Map();
    for (const s of slotRows) {
      const gid = Number(s.groupId);
      if (!slotsByGroup.has(gid)) slotsByGroup.set(gid, []);
      slotsByGroup.get(gid).push({ slotNo: Number(s.slotNo), teamId: s.teamId == null ? null : Number(s.teamId) });
    }

    return groups.map((g) => ({
      id: Number(g.id),
      tournamentId: Number(g.tournamentId),
      name: g.name,
      size: Number(g.size),
      pitchId: g.pitchId == null ? null : Number(g.pitchId),
      slots: slotsByGroup.get(Number(g.id)) || [],
    }));
  }

  /** Zastępuje wszystkie grupy turnieju nowymi, pustymi grupami o podanych rozmiarach. */
  function createGroups(tournamentId, sizes) {
    requireId(tournamentId, 'turniej');
    if (!Array.isArray(sizes) || sizes.length < 1 || sizes.length > MAX_GROUPS) {
      throw new DomainError('INVALID', `Liczba grup musi być od 1 do ${MAX_GROUPS}`);
    }
    for (const size of sizes) {
      if (!Number.isInteger(size) || size < MIN_GROUP_SIZE || size > MAX_GROUP_SIZE) {
        throw new DomainError('INVALID', `Rozmiar grupy musi być liczbą całkowitą od ${MIN_GROUP_SIZE} do ${MAX_GROUP_SIZE}`);
      }
    }

    tx(db, () => {
      assertWritable(db, tournamentId);
      if (hasMatches(db, tournamentId)) {
        throw new DomainError('CONFLICT', 'Terminarz jest wygenerowany — nie można zmienić grup');
      }
      db.prepare('DELETE FROM groups WHERE tournament_id = ?').run(tournamentId);
      const insGroup = db.prepare('INSERT INTO groups (tournament_id, name, size) VALUES (?, ?, ?)');
      const insSlot = db.prepare('INSERT INTO group_slots (group_id, slot_no, team_id) VALUES (?, ?, NULL)');
      sizes.forEach((size, i) => {
        const name = String.fromCharCode(65 + i);
        const groupId = Number(insGroup.run(tournamentId, name, size).lastInsertRowid);
        for (let slotNo = 1; slotNo <= size; slotNo++) insSlot.run(groupId, slotNo);
      });
    });
    return getGroups(tournamentId);
  }

  /** Przypisuje drużynę do miejsca (teamId = null zwalnia miejsce). */
  function assignSlot(groupId, slotNo, teamId = null) {
    const g = loadGroup(db, groupId);
    if (!Number.isInteger(slotNo)) throw new DomainError('INVALID', 'Nieprawidłowy numer miejsca');
    if (teamId !== null) requireId(teamId, 'drużyna');

    tx(db, () => {
      assertWritable(db, g.tournamentId);
      if (hasMatches(db, g.tournamentId, 'GROUP')) {
        throw new DomainError('CONFLICT', 'Terminarz grup jest wygenerowany — skład grup jest zablokowany');
      }
      const slot = db
        .prepare('SELECT team_id AS teamId FROM group_slots WHERE group_id = ? AND slot_no = ?')
        .get(groupId, slotNo);
      if (!slot) throw new DomainError('NOT_FOUND', 'Nie ma takiego miejsca w grupie');

      if (teamId === null) {
        db.prepare('UPDATE group_slots SET team_id = NULL WHERE group_id = ? AND slot_no = ?').run(groupId, slotNo);
        return;
      }

      const team = db.prepare('SELECT tournament_id AS tournamentId FROM teams WHERE id = ?').get(teamId);
      if (!team) throw new DomainError('NOT_FOUND', 'Nie ma takiej drużyny');
      if (Number(team.tournamentId) !== g.tournamentId) {
        throw new DomainError('INVALID', 'Drużyna należy do innego turnieju');
      }

      const other = db
        .prepare(
          `SELECT gs.group_id AS groupId, gs.slot_no AS slotNo, g.name AS groupName
             FROM group_slots gs JOIN groups g ON g.id = gs.group_id
            WHERE gs.team_id = ?`
        )
        .get(teamId);
      if (other && !(Number(other.groupId) === groupId && Number(other.slotNo) === slotNo)) {
        throw new DomainError('CONFLICT', `Drużyna jest już w grupie ${other.groupName}`);
      }
      if (slot.teamId != null && Number(slot.teamId) !== teamId) {
        throw new DomainError('CONFLICT', 'Miejsce jest już zajęte — najpierw je zwolnij');
      }

      db.prepare('UPDATE group_slots SET team_id = ? WHERE group_id = ? AND slot_no = ?').run(teamId, groupId, slotNo);
    });
  }

  /** Drużyny turnieju bez miejsca w grupie, wg kolejności zgłoszeń. */
  function unassignedTeams(tournamentId) {
    requireId(tournamentId, 'turniej');
    return db
      .prepare(
        `SELECT t.id, t.name FROM teams t
          WHERE t.tournament_id = ?
            AND NOT EXISTS (SELECT 1 FROM group_slots gs WHERE gs.team_id = t.id)
          ORDER BY t.registered_at, t.id`
      )
      .all(tournamentId)
      .map((r) => ({ id: Number(r.id), name: r.name }));
  }

  function setPitches(tournamentId, names) {
    requireId(tournamentId, 'turniej');
    if (!Array.isArray(names) || names.length < 1 || names.length > MAX_PITCHES) {
      throw new DomainError('INVALID', `Liczba boisk musi być od 1 do ${MAX_PITCHES}`);
    }
    const clean = names.map((n) => {
      if (typeof n !== 'string') throw new DomainError('INVALID', 'Nazwa boiska musi być tekstem');
      const t = n.trim();
      if (!t) throw new DomainError('INVALID', 'Nazwa boiska nie może być pusta');
      if (t.length > MAX_PITCH_NAME) {
        throw new DomainError('INVALID', `Nazwa boiska może mieć najwyżej ${MAX_PITCH_NAME} znaków`);
      }
      return t;
    });
    if (new Set(clean).size !== clean.length) throw new DomainError('INVALID', 'Nazwy boisk muszą być unikalne');

    tx(db, () => {
      assertWritable(db, tournamentId);
      if (hasMatches(db, tournamentId)) {
        throw new DomainError('CONFLICT', 'Terminarz jest wygenerowany — nie można zmienić boisk');
      }
      db.prepare(
        'DELETE FROM group_pitch WHERE group_id IN (SELECT id FROM groups WHERE tournament_id = ?)'
      ).run(tournamentId);
      db.prepare('DELETE FROM pitches WHERE tournament_id = ?').run(tournamentId);
      const ins = db.prepare('INSERT INTO pitches (tournament_id, name, position) VALUES (?, ?, ?)');
      clean.forEach((name, i) => ins.run(tournamentId, name, i + 1));
    });
    return getPitches(tournamentId);
  }

  /** Przypisuje boisko do grupy (pitchId = null usuwa przypisanie). */
  function setGroupPitch(groupId, pitchId = null) {
    const g = loadGroup(db, groupId);
    if (pitchId !== null) requireId(pitchId, 'boisko');

    tx(db, () => {
      assertWritable(db, g.tournamentId);
      if (hasMatches(db, g.tournamentId, 'GROUP')) {
        throw new DomainError('CONFLICT', 'Terminarz grup jest wygenerowany — nie można zmienić boisk grup');
      }
      if (pitchId === null) {
        db.prepare('DELETE FROM group_pitch WHERE group_id = ?').run(groupId);
        return;
      }
      const pitch = db.prepare('SELECT tournament_id AS tournamentId FROM pitches WHERE id = ?').get(pitchId);
      if (!pitch) throw new DomainError('NOT_FOUND', 'Nie ma takiego boiska');
      if (Number(pitch.tournamentId) !== g.tournamentId) {
        throw new DomainError('INVALID', 'Boisko należy do innego turnieju');
      }
      db.prepare(
        `INSERT INTO group_pitch (group_id, pitch_id) VALUES (?, ?)
         ON CONFLICT(group_id) DO UPDATE SET pitch_id = excluded.pitch_id`
      ).run(groupId, pitchId);
    });
  }

  /** Mapa { [groupId]: pitchId } dla grup turnieju z przypisanym boiskiem. */
  function getGroupPitchMap(tournamentId) {
    requireId(tournamentId, 'turniej');
    const map = {};
    const rows = db
      .prepare(
        `SELECT gp.group_id AS groupId, gp.pitch_id AS pitchId
           FROM group_pitch gp JOIN groups g ON g.id = gp.group_id
          WHERE g.tournament_id = ?`
      )
      .all(tournamentId);
    for (const r of rows) map[Number(r.groupId)] = Number(r.pitchId);
    return map;
  }

  function hasGroupMatches(tournamentId) {
    requireId(tournamentId, 'turniej');
    return hasMatches(db, tournamentId, 'GROUP');
  }

  return {
    getGroups,
    createGroups,
    assignSlot,
    unassignedTeams,
    getPitches,
    setPitches,
    setGroupPitch,
    getGroupPitchMap,
    hasGroupMatches,
  };
}

module.exports = { createGroupsRepo };
