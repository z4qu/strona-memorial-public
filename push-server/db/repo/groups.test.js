const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../db');
const { createGroupsRepo } = require('./groups');

function setup() {
  const db = openDb(':memory:');
  const repo = createGroupsRepo(db);
  const tid = insertTournament(db, 'Test', 'DRAFT');
  return { db, repo, tid };
}

function insertTournament(db, name, status) {
  const r = db
    .prepare("INSERT INTO tournaments (year, name, status, settings, created_at) VALUES (2027, ?, ?, '{}', '2027-01-01T00:00:00Z')")
    .run(name, status);
  return Number(r.lastInsertRowid);
}

function insertTeam(db, tid, name, registeredAt) {
  const r = db
    .prepare('INSERT INTO teams (tournament_id, name, registered_at) VALUES (?, ?, ?)')
    .run(tid, name, registeredAt);
  return Number(r.lastInsertRowid);
}

function insertGroupMatch(db, tid, groupId, team1, team2, code) {
  db.prepare(
    `INSERT INTO matches (tournament_id, code, stage, group_id, team1_id, team2_id, scheduled_at, duration_min, updated_at)
     VALUES (?, ?, 'GROUP', ?, ?, ?, '2027-06-01T10:00', 10, '2027-01-01T00:00:00Z')`
  ).run(tid, code, groupId, team1, team2);
}

function expectCode(fn, code) {
  assert.throws(fn, (err) => err.code === code && err.name === 'DomainError');
}

test('createGroups tworzy grupy A, B z pustymi miejscami', () => {
  const { repo, tid } = setup();
  const groups = repo.createGroups(tid, [6, 6]);
  assert.deepEqual(groups.map((g) => g.name), ['A', 'B']);
  for (const g of groups) {
    assert.equal(g.size, 6);
    assert.equal(g.pitchId, null);
    assert.equal(g.slots.length, 6);
    assert.deepEqual(g.slots.map((s) => s.slotNo), [1, 2, 3, 4, 5, 6]);
    assert.ok(g.slots.every((s) => s.teamId === null));
  }
  assert.equal(repo.getGroups(tid).length, 2);
});

test('createGroups ponownie zastępuje poprzednie grupy', () => {
  const { repo, tid } = setup();
  repo.createGroups(tid, [6, 6]);
  const groups = repo.createGroups(tid, [4]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'A');
  assert.equal(groups[0].slots.length, 4);
  assert.equal(repo.getGroups(tid).length, 1);
});

test('createGroups waliduje liczbę grup i rozmiary', () => {
  const { repo, tid } = setup();
  expectCode(() => repo.createGroups(tid, []), 'INVALID');
  expectCode(() => repo.createGroups(tid, new Array(9).fill(4)), 'INVALID');
  expectCode(() => repo.createGroups(tid, [0]), 'INVALID');
  expectCode(() => repo.createGroups(tid, [21]), 'INVALID');
  expectCode(() => repo.createGroups(tid, [4.5]), 'INVALID');
});

test('assignSlot przypisuje i zwalnia miejsce', () => {
  const { db, repo, tid } = setup();
  const [g] = repo.createGroups(tid, [4]);
  const t1 = insertTeam(db, tid, 'Alfa', '2027-01-01T10:00:00Z');
  repo.assignSlot(g.id, 2, t1);
  let got = repo.getGroups(tid)[0];
  assert.equal(got.slots.find((s) => s.slotNo === 2).teamId, t1);
  repo.assignSlot(g.id, 2, null);
  got = repo.getGroups(tid)[0];
  assert.equal(got.slots.find((s) => s.slotNo === 2).teamId, null);
});

test('assignSlot: drużyna już w innym miejscu -> CONFLICT', () => {
  const { db, repo, tid } = setup();
  const [ga, gb] = repo.createGroups(tid, [4, 4]);
  const t1 = insertTeam(db, tid, 'Alfa', '2027-01-01T10:00:00Z');
  repo.assignSlot(ga.id, 1, t1);
  expectCode(() => repo.assignSlot(gb.id, 1, t1), 'CONFLICT');
  expectCode(() => repo.assignSlot(ga.id, 2, t1), 'CONFLICT');
  // ponowne przypisanie do tego samego miejsca jest bez zmian
  repo.assignSlot(ga.id, 1, t1);
});

test('assignSlot: drużyna z innego turnieju -> INVALID; zajęte miejsce -> CONFLICT', () => {
  const { db, repo, tid } = setup();
  const other = insertTournament(db, 'Inny', 'DRAFT');
  const [g] = repo.createGroups(tid, [4]);
  const foreign = insertTeam(db, other, 'Obca', '2027-01-01T10:00:00Z');
  expectCode(() => repo.assignSlot(g.id, 1, foreign), 'INVALID');

  const t1 = insertTeam(db, tid, 'Alfa', '2027-01-01T10:00:00Z');
  const t2 = insertTeam(db, tid, 'Beta', '2027-01-02T10:00:00Z');
  repo.assignSlot(g.id, 1, t1);
  expectCode(() => repo.assignSlot(g.id, 1, t2), 'CONFLICT');
});

test('assignSlot: nieistniejące miejsce / grupa -> NOT_FOUND', () => {
  const { db, repo, tid } = setup();
  const [g] = repo.createGroups(tid, [4]);
  const t1 = insertTeam(db, tid, 'Alfa', '2027-01-01T10:00:00Z');
  expectCode(() => repo.assignSlot(g.id, 9, t1), 'NOT_FOUND');
  expectCode(() => repo.assignSlot(99999, 1, t1), 'NOT_FOUND');
});

test('unassignedTeams maleje po przypisaniu i jest wg registeredAt', () => {
  const { db, repo, tid } = setup();
  const [g] = repo.createGroups(tid, [4]);
  const late = insertTeam(db, tid, 'Późna', '2027-03-01T10:00:00Z');
  const early = insertTeam(db, tid, 'Wczesna', '2027-01-01T10:00:00Z');
  const mid = insertTeam(db, tid, 'Środkowa', '2027-02-01T10:00:00Z');

  assert.deepEqual(
    repo.unassignedTeams(tid).map((t) => t.name),
    ['Wczesna', 'Środkowa', 'Późna']
  );
  repo.assignSlot(g.id, 1, early);
  assert.deepEqual(repo.unassignedTeams(tid), [
    { id: mid, name: 'Środkowa' },
    { id: late, name: 'Późna' },
  ]);
});

test('setPitches waliduje nazwy i getPitches zwraca position', () => {
  const { repo, tid } = setup();
  expectCode(() => repo.setPitches(tid, []), 'INVALID');
  expectCode(() => repo.setPitches(tid, new Array(9).fill('x').map((x, i) => x + i)), 'INVALID');
  expectCode(() => repo.setPitches(tid, ['A', '  ']), 'INVALID');
  expectCode(() => repo.setPitches(tid, ['A', ' A ']), 'INVALID');
  expectCode(() => repo.setPitches(tid, ['x'.repeat(41)]), 'INVALID');

  const pitches = repo.setPitches(tid, ['Boisko 1', 'Boisko 2']);
  assert.deepEqual(
    pitches.map((p) => [p.name, p.position]),
    [
      ['Boisko 1', 1],
      ['Boisko 2', 2],
    ]
  );
  assert.deepEqual(repo.getPitches(tid).map((p) => p.name), ['Boisko 1', 'Boisko 2']);
  // zastępuje istniejące boiska
  repo.setPitches(tid, ['Główne']);
  assert.deepEqual(repo.getPitches(tid).map((p) => p.name), ['Główne']);
});

test('setGroupPitch i getGroupPitchMap; boisko z innego turnieju -> INVALID', () => {
  const { db, repo, tid } = setup();
  const other = insertTournament(db, 'Inny', 'DRAFT');
  const [ga, gb] = repo.createGroups(tid, [4, 4]);
  const [p1] = repo.setPitches(tid, ['Boisko 1']);
  const [foreign] = repo.setPitches(other, ['Obce']);

  repo.setGroupPitch(ga.id, p1.id);
  assert.deepEqual(repo.getGroupPitchMap(tid), { [ga.id]: p1.id });
  assert.equal(repo.getGroups(tid).find((g) => g.id === ga.id).pitchId, p1.id);
  assert.equal(repo.getGroups(tid).find((g) => g.id === gb.id).pitchId, null);

  expectCode(() => repo.setGroupPitch(gb.id, foreign.id), 'INVALID');
  assert.deepEqual(repo.getGroupPitchMap(other), {});
});

test('po wstawieniu meczu GROUP zapisy grup są zablokowane (CONFLICT)', () => {
  const { db, repo, tid } = setup();
  const [ga, gb] = repo.createGroups(tid, [2, 2]);
  const t1 = insertTeam(db, tid, 'Alfa', '2027-01-01T10:00:00Z');
  const t2 = insertTeam(db, tid, 'Beta', '2027-01-02T10:00:00Z');
  const t3 = insertTeam(db, tid, 'Gamma', '2027-01-03T10:00:00Z');
  repo.assignSlot(ga.id, 1, t1);
  const [p1] = repo.setPitches(tid, ['Boisko 1']);
  insertGroupMatch(db, tid, ga.id, t1, t2, 'A-1');

  assert.equal(repo.hasGroupMatches(tid), true);
  expectCode(() => repo.createGroups(tid, [4]), 'CONFLICT');
  expectCode(() => repo.assignSlot(ga.id, 2, t3), 'CONFLICT');
  expectCode(() => repo.assignSlot(ga.id, 1, null), 'CONFLICT');
  expectCode(() => repo.setPitches(tid, ['Inne']), 'CONFLICT');
  expectCode(() => repo.setGroupPitch(gb.id, p1.id), 'CONFLICT');
  // dane nie zmieniły się
  assert.equal(repo.getGroups(tid).find((g) => g.id === ga.id).slots[0].teamId, t1);
});

test('hasGroupMatches zwraca false bez meczów', () => {
  const { repo, tid } = setup();
  repo.createGroups(tid, [4]);
  assert.equal(repo.hasGroupMatches(tid), false);
});

test('turniej ARCHIVED blokuje zapis (CONFLICT)', () => {
  const { db, repo, tid } = setup();
  const [g] = repo.createGroups(tid, [4]);
  const t1 = insertTeam(db, tid, 'Alfa', '2027-01-01T10:00:00Z');
  db.prepare("UPDATE tournaments SET status = 'ARCHIVED' WHERE id = ?").run(tid);

  expectCode(() => repo.createGroups(tid, [4]), 'CONFLICT');
  expectCode(() => repo.assignSlot(g.id, 1, t1), 'CONFLICT');
  expectCode(() => repo.setPitches(tid, ['Boisko 1']), 'CONFLICT');
  expectCode(() => repo.setGroupPitch(g.id, null), 'CONFLICT');
  // odczyt nadal działa
  assert.equal(repo.getGroups(tid).length, 1);
});
