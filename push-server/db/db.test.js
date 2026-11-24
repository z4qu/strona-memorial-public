'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb, tx, DomainError } = require('./db');

function count(db) { return db.prepare('SELECT COUNT(*) AS c FROM tournaments').get().c; }
const ins = (db, name) => db.prepare("INSERT INTO tournaments (year,name,status,settings,created_at) VALUES (2027,?,'DRAFT','{}','2027-01-01T00:00:00Z')").run(name);

test('tx: zatwierdza i wycofuje', () => {
  const db = openDb(':memory:');
  tx(db, () => ins(db, 'a'));
  assert.equal(count(db), 1);
  assert.throws(() => tx(db, () => { ins(db, 'b'); throw new Error('boom'); }), /boom/);
  assert.equal(count(db), 1);
});

test('tx: zagnieżdżone dołącza do zewnętrznej; błąd wewnętrzny wycofuje wszystko', () => {
  const db = openDb(':memory:');
  tx(db, () => { ins(db, 'a'); tx(db, () => ins(db, 'b')); });
  assert.equal(count(db), 2);
  assert.throws(() => tx(db, () => { ins(db, 'c'); tx(db, () => { ins(db, 'd'); throw new DomainError('INVALID', 'x'); }); }), /x/);
  assert.equal(count(db), 2);
  tx(db, () => ins(db, 'e'));   // po błędzie kolejna transakcja działa
  assert.equal(count(db), 3);
});

test('openDb: klucze obce włączone i schemat zmigrowany', () => {
  const db = openDb(':memory:');
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name='matches'").get());
});
