'use strict';

const { DomainError, tx, nowIso, assertWritable } = require('../db');

const PROTOCOL_STATUSES = ['BRAK', 'PRZYPOMNIANO', 'JEST', 'WPISANY'];
const STAFF_ROLES = ['COACH', 'MANAGER'];
const CONFLICT_VERSION_MSG = 'Dane zmienił ktoś inny — odśwież';
const CONFLICT_NAME_MSG = 'Drużyna o tej nazwie już istnieje';

const invalid = (msg) => new DomainError('INVALID', msg);
const conflict = (msg) => new DomainError('CONFLICT', msg);
const notFound = (msg) => new DomainError('NOT_FOUND', msg);

const textLen = (s) => Array.from(s).length;
const isUniqueViolation = (err) => Boolean(err) && /UNIQUE/.test(String(err.message));

function requireId(value, label) {
  if (!Number.isInteger(value) || value <= 0) throw invalid(`Nieprawidłowy identyfikator (${label})`);
  return value;
}

function checkLimit(value) {
  if (value == null) return 0;
  if (!Number.isInteger(value) || value < 0) throw invalid('Limit drużyn musi być liczbą całkowitą ≥ 0');
  return value;
}

function cleanText(value, label, max) {
  if (value == null) return '';
  if (typeof value !== 'string') throw invalid(`Pole „${label}” musi być tekstem`);
  const s = value.trim();
  if (textLen(s) > max) throw invalid(`Pole „${label}” może mieć najwyżej ${max} znaków`);
  return s;
}

function mapTeam(r) {
  return {
    id: Number(r.id),
    tournamentId: Number(r.tournament_id),
    name: r.name,
    registeredAt: r.registered_at,
    contactPerson: r.contact_person,
    phone: r.phone,
    peopleCount: r.people_count == null ? null : Number(r.people_count),
    feeAmount: Number(r.fee_amount),
    paid: Number(r.paid) === 1,
    payMethod: r.pay_method,
    protocolStatus: r.protocol_status,
    note: r.note,
    version: Number(r.version),
  };
}

function mapPlayer(r) {
  return { id: Number(r.id), teamId: Number(r.team_id), name: r.name, position: Number(r.position) };
}

function mapStaff(r) {
  return {
    id: Number(r.id),
    teamId: Number(r.team_id),
    role: r.role,
    firstName: r.first_name,
    lastName: r.last_name,
    phone: r.phone,
  };
}

/** Waliduje tylko podane pola (undefined = brak zmiany). Zwraca znormalizowane wartości. */
function parseTeamFields(data) {
  const out = {};
  const has = (k) => data[k] !== undefined;

  if (has('name')) {
    if (typeof data.name !== 'string' || data.name.trim() === '') throw invalid('Nazwa drużyny jest wymagana');
    const name = data.name.trim();
    if (textLen(name) > 80) throw invalid('Nazwa drużyny może mieć najwyżej 80 znaków');
    out.name = name;
  }
  if (has('registeredAt')) {
    const ms = typeof data.registeredAt === 'string' ? Date.parse(data.registeredAt) : NaN;
    if (Number.isNaN(ms)) throw invalid('Nieprawidłowa data zgłoszenia');
    out.registeredAt = new Date(ms).toISOString();
  }
  if (has('contactPerson')) out.contactPerson = cleanText(data.contactPerson, 'Osoba kontaktowa', 100);
  if (has('phone')) out.phone = cleanText(data.phone, 'Telefon', 30);
  if (has('payMethod')) out.payMethod = cleanText(data.payMethod, 'Sposób płatności', 40);
  if (has('note')) out.note = cleanText(data.note, 'Uwagi', 500);
  if (has('peopleCount')) {
    if (data.peopleCount === null) out.peopleCount = null;
    else if (Number.isInteger(data.peopleCount) && data.peopleCount >= 0) out.peopleCount = data.peopleCount;
    else throw invalid('Liczba osób musi być liczbą całkowitą ≥ 0 lub pusta');
  }
  if (has('feeAmount')) {
    if (!Number.isInteger(data.feeAmount) || data.feeAmount < 0) throw invalid('Opłata musi być liczbą całkowitą ≥ 0');
    out.feeAmount = data.feeAmount;
  }
  if (has('paid')) {
    if (typeof data.paid !== 'boolean') throw invalid('Pole „wpłacone” musi mieć wartość true lub false');
    out.paid = data.paid;
  }
  if (has('protocolStatus')) {
    if (!PROTOCOL_STATUSES.includes(data.protocolStatus)) throw invalid('Nieprawidłowy status protokołu');
    out.protocolStatus = data.protocolStatus;
  }
  return out;
}

function createTeamsRepo(db) {
  function getTeamRow(id) {
    return db.prepare('SELECT * FROM teams WHERE id = ?').get(id);
  }

  function requireTeam(teamId) {
    requireId(teamId, 'drużyna');
    const row = db.prepare('SELECT id, tournament_id FROM teams WHERE id = ?').get(teamId);
    if (!row) throw notFound('Nie ma takiej drużyny');
    return row;
  }

  function nameTaken(tournamentId, name, exceptId) {
    return Boolean(
      db.prepare('SELECT id FROM teams WHERE tournament_id = ? AND name = ? AND id <> ?').get(tournamentId, name, exceptId)
    );
  }

  function getTeam(id) {
    if (!Number.isInteger(id)) return null;
    const row = getTeamRow(id);
    return row ? mapTeam(row) : null;
  }

  function listRows(tournamentId, teamLimit) {
    requireId(tournamentId, 'turniej');
    const limit = checkLimit(teamLimit);
    return db
      .prepare('SELECT * FROM teams WHERE tournament_id = ? ORDER BY registered_at, id')
      .all(tournamentId)
      .map((r, i) => {
        const listNo = i + 1;
        return { ...mapTeam(r), listNo, isReserve: limit > 0 && listNo > limit };
      });
  }

  function listTeams(tournamentId, teamLimit) {
    return listRows(tournamentId, teamLimit);
  }

  function listPublicTeams(tournamentId, teamLimit) {
    return listRows(tournamentId, teamLimit).map((t) => ({
      listNo: t.listNo,
      registeredAt: t.registeredAt,
      name: t.name,
      isReserve: t.isReserve,
    }));
  }

  function createTeam(tournamentId, data) {
    requireId(tournamentId, 'turniej');
    if (!data || typeof data !== 'object') throw invalid('Brak danych drużyny');
    assertWritable(db, tournamentId);

    const f = parseTeamFields(data);
    if (f.name === undefined) throw invalid('Nazwa drużyny jest wymagana');
    if (nameTaken(tournamentId, f.name, 0)) throw conflict(CONFLICT_NAME_MSG);

    const t = {
      registeredAt: nowIso(),
      contactPerson: '',
      phone: '',
      peopleCount: null,
      feeAmount: 200,
      paid: false,
      payMethod: '',
      protocolStatus: 'BRAK',
      note: '',
      ...f,
    };
    try {
      const r = db
        .prepare(
          'INSERT INTO teams (tournament_id, name, registered_at, contact_person, phone, people_count, fee_amount, paid, pay_method, protocol_status, note, version) VALUES (?,?,?,?,?,?,?,?,?,?,?,1)'
        )
        .run(
          tournamentId, f.name, t.registeredAt, t.contactPerson, t.phone, t.peopleCount,
          t.feeAmount, t.paid ? 1 : 0, t.payMethod, t.protocolStatus, t.note
        );
      return getTeam(Number(r.lastInsertRowid));
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(CONFLICT_NAME_MSG);
      throw err;
    }
  }

  function updateTeam(id, patch, expectedVersion) {
    requireId(id, 'drużyna');
    if (!patch || typeof patch !== 'object') throw invalid('Brak danych do zmiany');

    return tx(db, () => {
      const row = getTeamRow(id);
      if (!row) throw notFound('Nie ma takiej drużyny');
      assertWritable(db, row.tournament_id);
      const cur = mapTeam(row);

      if (expectedVersion != null) {
        if (!Number.isInteger(expectedVersion)) throw invalid('Nieprawidłowa wersja danych');
        if (expectedVersion !== cur.version) throw conflict(CONFLICT_VERSION_MSG);
      }

      const f = parseTeamFields(patch);
      if (f.name !== undefined && f.name !== cur.name && nameTaken(cur.tournamentId, f.name, id)) {
        throw conflict(CONFLICT_NAME_MSG);
      }
      const t = { ...cur, ...f };

      try {
        db.prepare(
          'UPDATE teams SET name = ?, registered_at = ?, contact_person = ?, phone = ?, people_count = ?, fee_amount = ?, paid = ?, pay_method = ?, protocol_status = ?, note = ?, version = version + 1 WHERE id = ?'
        ).run(
          t.name, t.registeredAt, t.contactPerson, t.phone, t.peopleCount, t.feeAmount,
          t.paid ? 1 : 0, t.payMethod, t.protocolStatus, t.note, id
        );
      } catch (err) {
        if (isUniqueViolation(err)) throw conflict(CONFLICT_NAME_MSG);
        throw err;
      }
      return getTeam(id);
    });
  }

  function deleteTeam(id) {
    requireId(id, 'drużyna');
    tx(db, () => {
      const row = getTeamRow(id);
      if (!row) throw notFound('Nie ma takiej drużyny');
      assertWritable(db, row.tournament_id);
      const inMatch = db
        .prepare('SELECT 1 AS x FROM matches WHERE team1_id = ? OR team2_id = ? LIMIT 1')
        .get(id, id);
      if (inMatch) throw conflict('Drużyna występuje w meczach — nie można jej usunąć');
      db.prepare('DELETE FROM teams WHERE id = ?').run(id);
    });
  }

  function listPlayers(teamId) {
    requireId(teamId, 'drużyna');
    return db
      .prepare('SELECT id, team_id, name, position FROM players WHERE team_id = ? ORDER BY position, id')
      .all(teamId)
      .map(mapPlayer);
  }

  function savePlayers(teamId, players, maxPlayers) {
    const team = requireTeam(teamId);
    if (!Array.isArray(players)) throw invalid('Lista zawodników musi być tablicą');
    if (!Number.isInteger(maxPlayers) || maxPlayers < 1) {
      throw invalid('Limit zawodników musi być liczbą całkowitą ≥ 1');
    }

    const rows = [];
    const seenIds = new Set();
    for (const p of players) {
      if (p == null) continue;
      if (typeof p !== 'object') throw invalid('Nieprawidłowy wpis zawodnika');
      if (p.name != null && typeof p.name !== 'string') throw invalid('Imię i nazwisko musi być tekstem');
      const name = (p.name ?? '').trim();
      if (name === '') continue; // puste wiersze z formularza są ignorowane
      if (textLen(name) > 80) throw invalid('Imię i nazwisko może mieć najwyżej 80 znaków');

      let id = null;
      if (p.id != null) {
        if (!Number.isInteger(p.id) || p.id <= 0) throw invalid('Nieprawidłowy identyfikator zawodnika');
        if (seenIds.has(p.id)) throw invalid('Zawodnik występuje na liście więcej niż raz');
        seenIds.add(p.id);
        id = p.id;
      }
      rows.push({ id, name });
    }
    if (rows.length > maxPlayers) throw invalid(`Drużyna może mieć najwyżej ${maxPlayers} zawodników`);

    return tx(db, () => {
      assertWritable(db, team.tournament_id);

      const existing = db.prepare('SELECT id, name FROM players WHERE team_id = ?').all(teamId);
      const existingIds = new Set(existing.map((e) => Number(e.id)));
      for (const r of rows) {
        if (r.id !== null && !existingIds.has(r.id)) throw invalid('Zawodnik nie należy do tej drużyny');
      }

      const keep = new Set(rows.filter((r) => r.id !== null).map((r) => r.id));
      const toRemove = existing.filter((e) => !keep.has(Number(e.id)));
      const hasGoals = db.prepare('SELECT 1 AS x FROM match_player_goals WHERE player_id = ? LIMIT 1');
      for (const e of toRemove) {
        if (hasGoals.get(e.id)) throw conflict(`Zawodnik „${e.name}” ma zapisane bramki`);
      }

      const del = db.prepare('DELETE FROM players WHERE id = ?');
      for (const e of toRemove) del.run(e.id);

      const upd = db.prepare('UPDATE players SET name = ?, position = ? WHERE id = ?');
      const ins = db.prepare('INSERT INTO players (team_id, name, position) VALUES (?,?,?)');
      rows.forEach((r, i) => {
        if (r.id !== null) upd.run(r.name, i + 1, r.id);
        else ins.run(teamId, r.name, i + 1);
      });

      return listPlayers(teamId);
    });
  }

  function listStaff(teamId) {
    requireId(teamId, 'drużyna');
    return db
      .prepare('SELECT id, team_id, role, first_name, last_name, phone FROM team_staff WHERE team_id = ? ORDER BY role')
      .all(teamId)
      .map(mapStaff);
  }

  function saveStaff(teamId, staff) {
    const team = requireTeam(teamId);
    if (!Array.isArray(staff)) throw invalid('Lista sztabu musi być tablicą');

    const rows = [];
    for (const s of staff) {
      if (s == null) continue;
      if (typeof s !== 'object') throw invalid('Nieprawidłowy wpis sztabu');
      const firstName = cleanText(s.firstName, 'Imię', 60);
      const lastName = cleanText(s.lastName, 'Nazwisko', 60);
      const phone = cleanText(s.phone, 'Telefon', 30);
      if (!firstName && !lastName && !phone) continue; // całkowicie pusty wpis
      if (!STAFF_ROLES.includes(s.role)) throw invalid('Nieprawidłowa rola w sztabie');
      if (rows.some((r) => r.role === s.role)) throw invalid(`Rola ${s.role} może być obsadzona tylko raz`);
      rows.push({ role: s.role, firstName, lastName, phone });
    }

    return tx(db, () => {
      assertWritable(db, team.tournament_id);
      db.prepare('DELETE FROM team_staff WHERE team_id = ?').run(teamId);
      const ins = db.prepare(
        'INSERT INTO team_staff (team_id, role, first_name, last_name, phone) VALUES (?,?,?,?,?)'
      );
      for (const r of rows) ins.run(teamId, r.role, r.firstName, r.lastName, r.phone);
      return listStaff(teamId);
    });
  }

  return {
    listTeams,
    getTeam,
    createTeam,
    updateTeam,
    deleteTeam,
    listPublicTeams,
    listPlayers,
    savePlayers,
    listStaff,
    saveStaff,
  };
}

module.exports = { createTeamsRepo };
