/**
 * db.js — otwarcie bazy SQLite (wbudowany node:sqlite), migracje, transakcje, audit.
 * Funkcje synchroniczne (node:sqlite jest synchroniczny).
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA_FILE = path.join(__dirname, 'schema.sql');

/** Otwiera bazę (plik albo ':memory:'), włącza klucze obce i migruje schemat. */
function openDb(file = ':memory:') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  if (file !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA busy_timeout = 5000');
  }
  migrate(db);
  return db;
}

/** Schemat jest idempotentny (CREATE ... IF NOT EXISTS); zapisujemy wersję. */
function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const has = db.prepare('SELECT 1 AS x FROM schema_migrations WHERE version = 1').get();
  if (has) return;
  db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)').run(nowIso());
}

const depthOf = new WeakMap();

/**
 * Transakcja: fn(db) w BEGIN IMMEDIATE ... COMMIT; wyjątek => ROLLBACK i ponowny rzut.
 * Zagnieżdżone wywołania dołączają do zewnętrznej transakcji (jeden wspólny COMMIT/ROLLBACK).
 */
function tx(db, fn) {
  const depth = depthOf.get(db) || 0;
  if (depth > 0) return fn(db);
  db.exec('BEGIN IMMEDIATE');
  depthOf.set(db, 1);
  try {
    const out = fn(db);
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* transakcja mogła zostać już zamknięta */ }
    throw err;
  } finally {
    depthOf.set(db, 0);
  }
}

function nowIso() {
  return new Date().toISOString();
}

/** Błąd domenowy z kodem (mapowany na HTTP w routerach): NOT_FOUND | CONFLICT | INVALID | FORBIDDEN. */
class DomainError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

/** Wpis do dziennika zmian. old/new mogą być obiektami (zapisywane jako JSON). */
function audit(db, { userId = null, action, entity = null, entityId = null, oldValue = null, newValue = null, ip = null }) {
  const j = (v) => (v == null ? null : JSON.stringify(v));
  db.prepare(
    'INSERT INTO audit_log (user_id, action, entity, entity_id, old_value, new_value, ip, created_at) VALUES (?,?,?,?,?,?,?,?)'
  ).run(userId, action, entity, entityId, j(oldValue), j(newValue), ip, nowIso());
}

/** Rzuca CONFLICT, gdy turniej jest zarchiwizowany (tylko do odczytu). */
function assertWritable(db, tournamentId) {
  const t = db.prepare('SELECT status FROM tournaments WHERE id = ?').get(tournamentId);
  if (!t) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
  if (t.status === 'ARCHIVED') throw new DomainError('CONFLICT', 'Turniej jest zarchiwizowany (tylko do odczytu)');
  return t;
}

module.exports = { openDb, migrate, tx, nowIso, audit, assertWritable, DomainError };
