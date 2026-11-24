'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb, DomainError } = require('../db');
const { createTeamsRepo } = require('./teams');

function setup() {
  const db = openDb(':memory:');
  const r = db
    .prepare("INSERT INTO tournaments (year,name,status,settings,created_at) VALUES (2027,'Test','DRAFT','{}','2027-01-01T00:00:00Z')")
    .run();
  const tid = Number(r.lastInsertRowid);
  return { db, repo: createTeamsRepo(db), tid };
}

function addMatch(db, tid, team1Id, team2Id, code) {
  const r = db
    .prepare('INSERT INTO matches (tournament_id, code, stage, team1_id, team2_id, scheduled_at, duration_min, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(tid, code, 'GROUP', team1Id, team2Id, '2027-06-01T10:00', 10, '2027-01-01T00:00:00Z');
  return Number(r.lastInsertRowid);
}

function assertDomain(fn, code, message) {
  const expected = { name: 'DomainError', code };
  if (message) expected.message = message;
  assert.throws(fn, (err) => err instanceof DomainError && err.code === code && (!message || err.message === message));
}

test('createTeam: domyślne wartości', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: '  Orły  ' });
  assert.equal(t.name, 'Orły');
  assert.equal(t.tournamentId, tid);
  assert.equal(typeof t.id, 'number');
  assert.equal(typeof t.registeredAt, 'string');
  assert.equal(t.feeAmount, 200);
  assert.equal(t.protocolStatus, 'BRAK');
  assert.equal(t.paid, false);
  assert.equal(t.peopleCount, null);
  assert.equal(t.version, 1);
});

test('createTeam: duplikat nazwy -> CONFLICT', () => {
  const { repo, tid } = setup();
  repo.createTeam(tid, { name: 'Orły' });
  assert.throws(() => repo.createTeam(tid, { name: 'Orły' }), {
    name: 'DomainError',
    code: 'CONFLICT',
    message: 'Drużyna o tej nazwie już istnieje',
  });
});

test('createTeam: pusta nazwa -> INVALID', () => {
  const { repo, tid } = setup();
  assertDomain(() => repo.createTeam(tid, { name: '   ' }), 'INVALID');
  assertDomain(() => repo.createTeam(tid, {}), 'INVALID');
});

test('updateTeam: podbija version i wykrywa zły expectedVersion', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'A' });
  const u1 = repo.updateTeam(t.id, { contactPerson: 'Ala' });
  assert.equal(u1.version, 2);
  assert.equal(u1.contactPerson, 'Ala');
  assertDomain(() => repo.updateTeam(t.id, { note: 'x' }, 1), 'CONFLICT', 'Dane zmienił ktoś inny — odśwież');
  const u2 = repo.updateTeam(t.id, { note: 'x' }, 2);
  assert.equal(u2.version, 3);
  assert.equal(repo.getTeam(t.id).note, 'x');
});

test('updateTeam: brak drużyny -> NOT_FOUND, duplikat nazwy -> CONFLICT', () => {
  const { repo, tid } = setup();
  assertDomain(() => repo.updateTeam(9999, { note: 'x' }), 'NOT_FOUND');
  repo.createTeam(tid, { name: 'A' });
  const b = repo.createTeam(tid, { name: 'B' });
  assertDomain(() => repo.updateTeam(b.id, { name: 'A' }), 'CONFLICT');
});

test('getTeam: brak drużyny -> null, bez listNo/isReserve', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'A' });
  assert.equal(repo.getTeam(9999), null);
  assert.equal('listNo' in repo.getTeam(t.id), false);
  assert.equal('isReserve' in repo.getTeam(t.id), false);
});

test('listTeams: kolejność po registeredAt i rezerwa przy teamLimit=2', () => {
  const { repo, tid } = setup();
  repo.createTeam(tid, { name: 'C', registeredAt: '2027-01-01T12:00:00.000Z' });
  repo.createTeam(tid, { name: 'A', registeredAt: '2027-01-01T10:00:00.000Z' });
  repo.createTeam(tid, { name: 'B', registeredAt: '2027-01-01T11:00:00.000Z' });

  const list = repo.listTeams(tid, 2);
  assert.deepEqual(list.map((t) => t.name), ['A', 'B', 'C']);
  assert.deepEqual(list.map((t) => t.listNo), [1, 2, 3]);
  assert.deepEqual(list.map((t) => t.isReserve), [false, false, true]);

  const noLimit = repo.listTeams(tid);
  assert.deepEqual(noLimit.map((t) => t.isReserve), [false, false, false]);
});

test('listPublicTeams: tylko listNo, registeredAt, name, isReserve', () => {
  const { repo, tid } = setup();
  repo.createTeam(tid, { name: 'A', contactPerson: 'Ala', phone: '123', paid: true, note: 'tajne' });
  repo.createTeam(tid, { name: 'B' });
  const pub = repo.listPublicTeams(tid, 1);
  assert.equal(pub.length, 2);
  for (const row of pub) {
    assert.deepEqual(Object.keys(row).sort(), ['isReserve', 'listNo', 'name', 'registeredAt']);
  }
  assert.equal(pub[1].isReserve, true);
});

test('savePlayers: ignoruje puste wiersze i ustawia pozycje', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'X' });
  const list = repo.savePlayers(t.id, [{ name: 'Jan Kowalski' }, { name: '   ' }, { name: '' }, { name: 'Anna' }], 5);
  assert.deepEqual(list.map((p) => p.name), ['Jan Kowalski', 'Anna']);
  assert.deepEqual(list.map((p) => p.position), [1, 2]);
  assert.equal(list[0].teamId, t.id);
});

test('savePlayers: pilnuje maxPlayers', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'X' });
  assertDomain(() => repo.savePlayers(t.id, [{ name: 'a' }, { name: 'b' }, { name: 'c' }], 2), 'INVALID');
  assert.equal(repo.listPlayers(t.id).length, 0);
});

test('savePlayers: usuwa nieobecnych zawodników', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'X' });
  const first = repo.savePlayers(t.id, [{ name: 'A' }, { name: 'B' }], 5);
  const keep = repo.savePlayers(t.id, [{ id: first[0].id, name: 'A2' }], 5);
  assert.equal(keep.length, 1);
  assert.equal(keep[0].id, first[0].id);
  assert.equal(keep[0].name, 'A2');
});

test('savePlayers: id spoza drużyny -> INVALID', () => {
  const { repo, tid } = setup();
  const t1 = repo.createTeam(tid, { name: 'X' });
  const t2 = repo.createTeam(tid, { name: 'Y' });
  const other = repo.savePlayers(t2.id, [{ name: 'Obcy' }], 5);
  assertDomain(() => repo.savePlayers(t1.id, [{ id: other[0].id, name: 'Obcy' }], 5), 'INVALID');
});

test('savePlayers: blokuje usunięcie zawodnika z bramkami', () => {
  const { db, repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'X' });
  const opp = repo.createTeam(tid, { name: 'Y' });
  const players = repo.savePlayers(t.id, [{ name: 'A' }, { name: 'B' }], 5);
  const b = players[1];
  const matchId = addMatch(db, tid, t.id, opp.id, 'A-1');
  db.prepare('INSERT INTO match_player_goals (match_id, player_id, goals) VALUES (?,?,?)').run(matchId, b.id, 2);

  assertDomain(() => repo.savePlayers(t.id, [{ id: players[0].id, name: 'A' }], 5), 'CONFLICT');
  assert.throws(() => repo.savePlayers(t.id, [{ id: players[0].id, name: 'A' }], 5), /ma zapisane bramki/);
  assert.equal(repo.listPlayers(t.id).length, 2);
});

test('saveStaff: rola unikalna, puste pomijane, zastępuje sztab', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'X' });

  assertDomain(
    () => repo.saveStaff(t.id, [
      { role: 'COACH', firstName: 'A', lastName: 'B', phone: '' },
      { role: 'COACH', firstName: 'C', lastName: 'D', phone: '' },
    ]),
    'INVALID'
  );
  assert.equal(repo.listStaff(t.id).length, 0);

  const s1 = repo.saveStaff(t.id, [
    { role: 'COACH', firstName: 'Jan', lastName: 'Nowak', phone: '123' },
    { role: 'MANAGER', firstName: '', lastName: '', phone: '' },
    { role: 'MANAGER', firstName: 'Ewa', lastName: '', phone: '' },
  ]);
  assert.equal(s1.length, 2);
  assert.deepEqual(s1.map((s) => s.role), ['COACH', 'MANAGER']);
  assert.equal(s1[0].firstName, 'Jan');

  const s2 = repo.saveStaff(t.id, [{ role: 'COACH', firstName: 'Piotr', lastName: '', phone: '' }]);
  assert.equal(s2.length, 1);
  assert.equal(s2[0].firstName, 'Piotr');
});

test('saveStaff: nieprawidłowa rola -> INVALID', () => {
  const { repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'X' });
  assertDomain(() => repo.saveStaff(t.id, [{ role: 'KIEROWCA', firstName: 'A', lastName: '', phone: '' }]), 'INVALID');
});

test('deleteTeam: drużyna w meczu -> CONFLICT; bez meczu usuwa', () => {
  const { db, repo, tid } = setup();
  const a = repo.createTeam(tid, { name: 'A' });
  const b = repo.createTeam(tid, { name: 'B' });
  const c = repo.createTeam(tid, { name: 'C' });
  addMatch(db, tid, a.id, b.id, 'A-1');

  assertDomain(() => repo.deleteTeam(a.id), 'CONFLICT');
  assert.notEqual(repo.getTeam(a.id), null);

  repo.deleteTeam(c.id);
  assert.equal(repo.getTeam(c.id), null);
});

test('zarchiwizowany turniej blokuje zapis (CONFLICT), odczyt działa', () => {
  const { db, repo, tid } = setup();
  const t = repo.createTeam(tid, { name: 'Arch' });
  db.prepare("UPDATE tournaments SET status = 'ARCHIVED', archived_at = ? WHERE id = ?").run('2027-02-01T00:00:00Z', tid);

  assertDomain(() => repo.createTeam(tid, { name: 'Nowa' }), 'CONFLICT');
  assertDomain(() => repo.updateTeam(t.id, { note: 'x' }), 'CONFLICT');
  assertDomain(() => repo.savePlayers(t.id, [{ name: 'X' }], 5), 'CONFLICT');
  assertDomain(() => repo.saveStaff(t.id, [{ role: 'COACH', firstName: 'A', lastName: '', phone: '' }]), 'CONFLICT');
  assertDomain(() => repo.deleteTeam(t.id), 'CONFLICT');

  assert.equal(repo.listTeams(tid).length, 1);
});
