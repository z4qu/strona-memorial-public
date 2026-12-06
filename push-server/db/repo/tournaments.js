/**
 * tournaments.js — repozytorium turniejów (cykl życia: DRAFT -> ACTIVE -> ARCHIVED),
 * ustawienia, ręczne kolejności w tabeli grupy i stan wysłanych powiadomień.
 * Funkcje synchroniczne (node:sqlite), tylko zapytania parametryzowane.
 */
const { DomainError, tx, nowIso, assertWritable } = require('../db');
const { DEFAULTS, parseSettings, mergeSettings } = require('../settings');

const YEAR_MIN = 2000;
const YEAR_MAX = 2100;
const NAME_MAX = 100;
const REASON_MAX = 200;
const KEY_MAX = 200;

function invalid(message) {
  return new DomainError('INVALID', message);
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function toId(v, label = 'Identyfikator') {
  if (!Number.isInteger(v) || v <= 0) throw invalid(`${label} jest nieprawidłowy`);
  return v;
}

function validateYear(year) {
  if (!Number.isInteger(year) || year < YEAR_MIN || year > YEAR_MAX) {
    throw invalid(`Rok musi być liczbą całkowitą od ${YEAR_MIN} do ${YEAR_MAX}`);
  }
  return year;
}

function validateName(name) {
  if (typeof name !== 'string') throw invalid('Nazwa turnieju jest wymagana');
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > NAME_MAX) {
    throw invalid(`Nazwa turnieju musi mieć 1–${NAME_MAX} znaków`);
  }
  return trimmed;
}

function validateEventDate(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw invalid('Data turnieju musi mieć format RRRR-MM-DD');
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw invalid('Data turnieju jest nieprawidłowa');
  }
  return value;
}

/** Sprawdza, czy łatka ustawień zawiera tylko znane klucze (własne, nie z prototypu). */
function checkSettingsPatch(patch) {
  if (!isPlainObject(patch)) throw invalid('Ustawienia muszą być obiektem');
  for (const key of Object.keys(patch)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) {
      throw invalid(`Nieznane ustawienie: ${key}`);
    }
  }
}

/** Scala łatkę z bieżącymi ustawieniami; błędy walidacji => INVALID. */
function applySettingsPatch(current, patch) {
  checkSettingsPatch(patch);
  const merged = mergeSettings(current, patch);
  if (!merged.ok) throw invalid(merged.errors.join('; '));
  return merged.value;
}

function validateOrders(orders) {
  if (!Array.isArray(orders)) throw invalid('Ręczna kolejność musi być tablicą');
  const seen = new Set();
  return orders.map((set) => {
    if (!Array.isArray(set)) throw invalid('Każdy zbiór kolejności musi być tablicą');
    return set.map((teamId) => {
      if (!Number.isInteger(teamId) || teamId <= 0) {
        throw invalid('Identyfikatory drużyn w kolejności muszą być liczbami całkowitymi');
      }
      if (seen.has(teamId)) throw invalid('Drużyna może wystąpić w kolejności tylko raz');
      seen.add(teamId);
      return teamId;
    });
  });
}

function toTournament(row) {
  return {
    id: Number(row.id),
    year: row.year,
    name: row.name,
    eventDate: row.event_date ?? null,
    status: row.status,
    settings: parseSettings(row.settings),
    createdAt: row.created_at,
    archivedAt: row.archived_at ?? null,
  };
}

function toSummary(row) {
  return {
    id: Number(row.id),
    year: row.year,
    name: row.name,
    eventDate: row.event_date ?? null,
    status: row.status,
    createdAt: row.created_at,
    archivedAt: row.archived_at ?? null,
  };
}

function createTournamentsRepo(db) {
  const findRow = (id) => db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id);

  function requireRow(id) {
    const row = findRow(toId(id));
    if (!row) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
    return row;
  }

  function groupTournamentId(groupId) {
    const row = db.prepare('SELECT tournament_id FROM groups WHERE id = ?').get(toId(groupId, 'Identyfikator grupy'));
    if (!row) throw new DomainError('NOT_FOUND', 'Nie ma takiej grupy');
    return row.tournament_id;
  }

  function get(id) {
    if (!Number.isInteger(id)) return null;
    const row = findRow(id);
    return row ? toTournament(row) : null;
  }

  function list() {
    return db.prepare('SELECT * FROM tournaments ORDER BY id DESC').all().map(toSummary);
  }

  function getActive() {
    const row = db.prepare("SELECT * FROM tournaments WHERE status = 'ACTIVE' LIMIT 1").get();
    return row ? toTournament(row) : null;
  }

  /** Rok identyfikuje edycję (adres /memorial-<rok>) — dwa turnieje nie mogą mieć tego samego roku. */
  function assertYearFree(year, exceptId = 0) {
    const row = db.prepare('SELECT id FROM tournaments WHERE year = ? AND id != ? LIMIT 1').get(year, exceptId);
    if (row) throw new DomainError('CONFLICT', `Edycja z rokiem ${year} już istnieje (rok identyfikuje edycję i jej adres)`);
  }

  function create({ year, name, eventDate = null, settings = {} } = {}) {
    const cleanYear = validateYear(year);
    assertYearFree(cleanYear);
    const cleanName = validateName(name);
    const cleanDate = validateEventDate(eventDate);
    const fullSettings = applySettingsPatch(parseSettings('{}'), settings ?? {});
    const createdAt = nowIso();
    const result = db.prepare(
      'INSERT INTO tournaments (year, name, event_date, status, settings, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(cleanYear, cleanName, cleanDate, 'DRAFT', JSON.stringify(fullSettings), createdAt);
    return get(Number(result.lastInsertRowid));
  }

  function updateInfo(id, patch = {}) {
    if (!isPlainObject(patch)) throw invalid('Dane turnieju muszą być obiektem');
    for (const key of Object.keys(patch)) {
      if (!['year', 'name', 'eventDate'].includes(key)) throw invalid(`Nieznane pole: ${key}`);
    }
    return tx(db, () => {
      const row = requireRow(id);
      assertWritable(db, row.id);
      const year = patch.year !== undefined ? validateYear(patch.year) : row.year;
      if (year !== row.year) assertYearFree(year, row.id);
      const name = patch.name !== undefined ? validateName(patch.name) : row.name;
      const eventDate = patch.eventDate !== undefined ? validateEventDate(patch.eventDate) : row.event_date;
      db.prepare('UPDATE tournaments SET year = ?, name = ?, event_date = ? WHERE id = ?')
        .run(year, name, eventDate ?? null, row.id);
      return get(row.id);
    });
  }

  function updateSettings(id, patch) {
    return tx(db, () => {
      const row = requireRow(id);
      assertWritable(db, row.id);
      const next = applySettingsPatch(parseSettings(row.settings), patch);
      db.prepare('UPDATE tournaments SET settings = ? WHERE id = ?').run(JSON.stringify(next), row.id);
      return get(row.id);
    });
  }

  function activate(id) {
    return tx(db, () => {
      const row = requireRow(id);
      assertWritable(db, row.id);
      if (row.status !== 'DRAFT') {
        throw new DomainError('CONFLICT', 'Aktywować można tylko szkic turnieju');
      }
      const other = db.prepare("SELECT id FROM tournaments WHERE status = 'ACTIVE' AND id <> ?").get(row.id);
      if (other) throw new DomainError('CONFLICT', 'Najpierw zarchiwizuj aktywny turniej');
      db.prepare("UPDATE tournaments SET status = 'ACTIVE' WHERE id = ?").run(row.id);
      return get(row.id);
    });
  }

  function archive(id, archiveObject) {
    if (!isPlainObject(archiveObject)) throw invalid('Dane archiwum muszą być obiektem');
    let archiveJson;
    try {
      archiveJson = JSON.stringify(archiveObject);
    } catch (_) {
      throw invalid('Dane archiwum nie dają się zapisać');
    }
    return tx(db, () => {
      const row = requireRow(id);
      assertWritable(db, row.id);
      if (row.status !== 'ACTIVE') {
        throw new DomainError('CONFLICT', 'Zarchiwizować można tylko aktywny turniej');
      }
      db.prepare(
        "UPDATE tournaments SET archive_json = ?, archived_at = ?, status = 'ARCHIVED' WHERE id = ?"
      ).run(archiveJson, nowIso(), row.id);
      return get(row.id);
    });
  }

  function getArchive(id) {
    if (!Number.isInteger(id)) return null;
    const row = db.prepare("SELECT archive_json FROM tournaments WHERE id = ? AND status = 'ARCHIVED'").get(id);
    if (!row || row.archive_json == null) return null;
    return JSON.parse(row.archive_json);
  }

  function listArchive() {
    return db.prepare(
      "SELECT id, year, name, event_date, archived_at FROM tournaments WHERE status = 'ARCHIVED' ORDER BY year DESC, id DESC"
    ).all().map((row) => ({
      id: Number(row.id),
      year: row.year,
      name: row.name,
      eventDate: row.event_date ?? null,
      archivedAt: row.archived_at ?? null,
    }));
  }

  function remove(id) {
    tx(db, () => {
      const row = requireRow(id);
      if (row.status !== 'DRAFT') {
        throw new DomainError('CONFLICT', 'Usunąć można tylko szkic turnieju');
      }
      db.prepare('DELETE FROM tournaments WHERE id = ?').run(row.id);
    });
  }

  function getOverrides(groupId) {
    const row = db.prepare('SELECT orders_json FROM standings_override WHERE group_id = ?').get(groupId);
    if (!row) return [];
    return JSON.parse(row.orders_json);
  }

  function setOverrides(groupId, orders, reason = '', userId = null) {
    const cleanOrders = validateOrders(orders);
    if (typeof reason !== 'string' && reason !== null && reason !== undefined) {
      throw invalid('Powód musi być tekstem');
    }
    const cleanReason = (reason ?? '');
    if (cleanReason.length > REASON_MAX) throw invalid(`Powód może mieć najwyżej ${REASON_MAX} znaków`);
    if (userId !== null && userId !== undefined) toId(userId, 'Identyfikator użytkownika');
    tx(db, () => {
      const tournamentId = groupTournamentId(groupId);
      assertWritable(db, tournamentId);
      db.prepare(
        `INSERT INTO standings_override (group_id, orders_json, reason, created_by, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(group_id) DO UPDATE SET
           orders_json = excluded.orders_json,
           reason = excluded.reason,
           created_by = excluded.created_by,
           created_at = excluded.created_at`
      ).run(Number(groupId), JSON.stringify(cleanOrders), cleanReason, userId ?? null, nowIso());
    });
  }

  function clearOverrides(groupId) {
    tx(db, () => {
      const tournamentId = groupTournamentId(groupId);
      assertWritable(db, tournamentId);
      db.prepare('DELETE FROM standings_override WHERE group_id = ?').run(Number(groupId));
    });
  }

  function validateKey(key) {
    if (typeof key !== 'string' || key.trim().length === 0 || key.length > KEY_MAX) {
      throw invalid(`Klucz powiadomienia musi mieć 1–${KEY_MAX} znaków`);
    }
    return key;
  }

  function wasSent(tournamentId, key) {
    const row = db.prepare('SELECT 1 AS x FROM notifications_sent WHERE tournament_id = ? AND key = ?')
      .get(toId(tournamentId), validateKey(key));
    return Boolean(row);
  }

  function markSent(tournamentId, key) {
    toId(tournamentId);
    validateKey(key);
    return tx(db, () => {
      assertWritable(db, tournamentId);
      const result = db.prepare(
        'INSERT OR IGNORE INTO notifications_sent (tournament_id, key, sent_at) VALUES (?, ?, ?)'
      ).run(tournamentId, key, nowIso());
      return Number(result.changes) > 0;
    });
  }

  return {
    list,
    get,
    getActive,
    create,
    updateInfo,
    updateSettings,
    activate,
    archive,
    getArchive,
    listArchive,
    remove,
    getOverrides,
    setOverrides,
    clearOverrides,
    wasSent,
    markSent,
  };
}

module.exports = { createTournamentsRepo };
