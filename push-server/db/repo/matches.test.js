'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../db');
const { createMatchesRepo } = require('./matches');

function setup() {
  const db = openDb(':memory:');
  const repo = createMatchesRepo(db);
  const q = (sql, ...p) => db.prepare(sql).run(...p);
  const T = '2027-01-01T00:00:00Z';

  q("INSERT INTO users (id, login, password_hash, created_at) VALUES (1, 'admin', 'x', ?)", T);
  q("INSERT INTO tournaments (id, year, name, status, settings, created_at) VALUES (1, 2027, 'Memoriał', 'DRAFT', '{}', ?)", T);
  q("INSERT INTO tournaments (id, year, name, status, settings, created_at) VALUES (2, 2027, 'Inny', 'DRAFT', '{}', ?)", T);

  const team = (id, tid, name) => q('INSERT INTO teams (id, tournament_id, name, registered_at) VALUES (?,?,?,?)', id, tid, name, T);
  team(1, 1, 'Alfa');
  team(2, 1, 'Beta');
  team(3, 1, 'Gamma');
  team(4, 1, 'Delta');
  team(5, 2, 'Obca');

  const player = (id, teamId, name, pos) =>
    q('INSERT INTO players (id, team_id, name, position) VALUES (?,?,?,?)', id, teamId, name, pos);
  player(1, 1, 'Jan Kowalski', 1);
  player(2, 1, 'Adam Nowak', 2);
  player(3, 2, 'Piotr Zieliński', 1);
  player(4, 2, 'Marek Lis', 2);
  player(5, 3, 'Obcy Zawodnik', 1);
  player(6, 3, 'Tomasz Gamma', 2);
  player(7, 4, 'Kamil Delta', 1);
  player(8, 4, 'Łukasz Delta', 2);

  q("INSERT INTO groups (id, tournament_id, name, size) VALUES (1, 1, 'A', 2)");
  q("INSERT INTO groups (id, tournament_id, name, size) VALUES (2, 1, 'B', 2)");
  q("INSERT INTO pitches (id, tournament_id, name, position) VALUES (1, 1, 'Boisko 1', 1)");

  return { db, repo, q };
}

const g = (code, groupId, team1Id, team2Id, start) => ({
  code, groupId, pitchId: 1, round: 1, slot: 1, team1Id, team2Id, start, durationMin: 20,
});

const ko = (code, stage, pairNo, src1, src2) => ({
  code, stage, pairNo, src1, src2, pitchId: 1, round: 1, slot: 0,
  team1Id: null, team2Id: null, start: '2027-06-12T14:00', durationMin: 25,
});

const byCode = (repo, tid, code) => repo.listMatches(tid).find((m) => m.code === code);

const DOMAIN = (code) => ({ name: 'DomainError', code });

test('replaceGroupMatches wstawia mecze i zastępuje poprzednie', () => {
  const { repo } = setup();
  const first = repo.replaceGroupMatches(1, [
    g('A-1', 1, 1, 2, '2027-06-12T10:00'),
    g('B-1', 2, 3, 4, '2027-06-12T10:30'),
  ]);
  assert.equal(first.length, 2);
  assert.equal(first[0].code, 'A-1');
  assert.equal(first[0].groupName, 'A');
  assert.equal(first[0].team1Name, 'Alfa');
  assert.equal(first[0].pitchName, 'Boisko 1');
  assert.equal(first[0].approved, false);
  assert.equal(first[0].start, '2027-06-12T10:00');

  const second = repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T11:00')]);
  assert.equal(second.length, 1);
  assert.deepEqual(repo.listMatches(1).map((m) => m.code), ['A-1']);
  assert.equal(repo.listMatches(1)[0].start, '2027-06-12T11:00');
});

test('replaceGroupMatches odrzuca powtórzony kod, drużynę z innego turnieju i tę samą drużynę po obu stronach', () => {
  const { repo } = setup();
  assert.throws(() => repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00'), g('A-1', 1, 1, 2, '2027-06-12T11:00')]), DOMAIN('INVALID'));
  assert.throws(() => repo.replaceGroupMatches(1, [g('A-1', 1, 1, 5, '2027-06-12T10:00')]), DOMAIN('INVALID'));
  assert.throws(() => repo.replaceGroupMatches(1, [g('A-1', 1, 1, 1, '2027-06-12T10:00')]), DOMAIN('INVALID'));
  assert.throws(() => repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-6-12 10:00')]), DOMAIN('INVALID'));
  assert.equal(repo.listMatches(1).length, 0);
});

test('replaceGroupMatches rzuca CONFLICT, gdy któryś mecz grupowy jest zatwierdzony', () => {
  const { repo } = setup();
  const [m] = repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  repo.approve(m.id, { goals1: 1, goals2: 0, players: [], ownGoals: { team1: 0, team2: 0 } }, 1);
  assert.throws(() => repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T12:00')]), DOMAIN('CONFLICT'));
  assert.equal(repo.listMatches(1)[0].approved, true);
});

test('replaceKnockoutMatches wstawia drabinkę i zastępuje poprzednią, nie ruszając grup', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  const ks = repo.replaceKnockoutMatches(1, [
    ko('QF1', 'QF', 1, 'A1', 'B1'),
    ko('QF2', 'QF', 2, 'A2', 'B2'),
    ko('SF1', 'SF', 1, 'W:QF1', 'W:QF2'),
    ko('FINAL', 'FINAL', 1, 'W:SF1', 'W:SF2'),
  ]);
  assert.equal(ks.length, 4);
  assert.equal(byCode(repo, 1, 'QF1').src1, 'A1');
  assert.equal(repo.hasMatches(1, 'KO'), true);
  assert.equal(repo.hasMatches(1, 'GROUP'), true);
  assert.equal(repo.counts(1).koTotal, 4);

  repo.replaceKnockoutMatches(1, [ko('FINAL', 'FINAL', 1, 'W:SF1', 'W:SF2')]);
  assert.deepEqual(repo.listMatches(1).filter((m) => m.stage !== 'GROUP').map((m) => m.code), ['FINAL']);
  repo.replaceGroupMatches(1, []);
  assert.equal(repo.hasMatches(1, 'GROUP'), false);
  assert.equal(repo.hasMatches(1, 'KO'), true);
  assert.equal(repo.hasMatches(1), true);
});

test('replaceKnockoutMatches odrzuca nieznany etap i CONFLICT przy zatwierdzonym meczu pucharowym', () => {
  const { repo } = setup();
  assert.throws(() => repo.replaceKnockoutMatches(1, [ko('X1', 'GROUP', 1, null, null)]), DOMAIN('INVALID'));
  const [qf] = repo.replaceKnockoutMatches(1, [ko('QF1', 'QF', 1, 'A1', 'B1')]);
  repo.setKnockoutTeams(1, [{ code: 'QF1', team1Id: 1, team2Id: 3 }]);
  repo.approve(qf.id, { goals1: 2, goals2: 1, winnerId: 1, players: [], ownGoals: {} }, 1);
  assert.throws(() => repo.replaceKnockoutMatches(1, []), DOMAIN('CONFLICT'));
});

test('setKnockoutTeams ustawia drużyny tylko niezatwierdzonym meczom pucharowym', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  repo.replaceKnockoutMatches(1, [ko('QF1', 'QF', 1, 'A1', 'B1'), ko('QF2', 'QF', 2, 'A2', 'B2')]);

  repo.setKnockoutTeams(1, [
    { code: 'QF1', team1Id: 1, team2Id: 3 },
    { code: 'A-1', team1Id: 3, team2Id: 4 },
    { code: 'NIEZNANY', team1Id: 1, team2Id: 2 },
  ]);
  const qf1 = byCode(repo, 1, 'QF1');
  assert.equal(qf1.team1Name, 'Alfa');
  assert.equal(qf1.team2Name, 'Gamma');
  assert.equal(byCode(repo, 1, 'A-1').team1Id, 1);

  repo.approve(qf1.id, { goals1: 1, goals2: 0, winnerId: 1, players: [], ownGoals: {} }, 1);
  repo.setKnockoutTeams(1, [{ code: 'QF1', team1Id: 2, team2Id: 4 }]);
  assert.equal(byCode(repo, 1, 'QF1').team1Id, 1);
  assert.equal(byCode(repo, 1, 'QF1').team2Id, 3);
});

test('setSchedule zmienia start wg kodu, nieznany kod daje NOT_FOUND', () => {
  const { repo } = setup();
  repo.replaceKnockoutMatches(1, [ko('QF1', 'QF', 1, 'A1', 'B1')]);
  repo.setSchedule(1, [{ code: 'QF1', start: '2027-06-12T15:00' }]);
  assert.equal(byCode(repo, 1, 'QF1').start, '2027-06-12T15:00');
  assert.equal(byCode(repo, 1, 'QF1').version, 2);
  assert.throws(() => repo.setSchedule(1, [{ code: 'NOPE', start: '2027-06-12T15:00' }]), DOMAIN('NOT_FOUND'));
});

test('updateMatchSchedule zmienia start i boisko, zły expectedVersion daje CONFLICT', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  const m = byCode(repo, 1, 'A-1');

  const u = repo.updateMatchSchedule(m.id, { start: '2027-06-12T12:00', pitchId: null }, 1);
  assert.equal(u.start, '2027-06-12T12:00');
  assert.equal(u.pitchId, null);
  assert.equal(u.version, 2);

  assert.throws(() => repo.updateMatchSchedule(m.id, { start: '2027-06-12T13:00' }, 1), DOMAIN('CONFLICT'));
  assert.throws(() => repo.updateMatchSchedule(m.id, { start: '2027-13-99' }, 2), DOMAIN('INVALID'));
  assert.throws(() => repo.updateMatchSchedule(9999, { start: '2027-06-12T13:00' }), DOMAIN('NOT_FOUND'));
  assert.equal(repo.updateMatchSchedule(m.id, { pitchId: 1 }, 2).pitchId, 1);
});

test('approve zapisuje wynik 3:1 z zawodnikami i samobójem, getResult to zwraca', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  const m = byCode(repo, 1, 'A-1');

  // Alfa: Jan Kowalski 2 bramki + samobój Beta (1) => 3; Beta: Piotr Zieliński 1 bramka => 1
  const a = repo.approve(m.id, {
    goals1: 3, goals2: 1,
    players: [{ playerId: 1, goals: 2 }, { playerId: 3, goals: 1 }],
    ownGoals: { team1: 0, team2: 1 },
  }, 1);
  assert.equal(a.approved, true);
  assert.equal(a.goals1, 3);
  assert.equal(a.goals2, 1);
  assert.equal(a.version, 2);
  assert.ok(a.approvedAt);

  const r = repo.getResult(m.id);
  assert.equal(r.matchId, m.id);
  assert.deepEqual(r.players, [
    { playerId: 1, teamId: 1, name: 'Jan Kowalski', goals: 2 },
    { playerId: 3, teamId: 2, name: 'Piotr Zieliński', goals: 1 },
  ]);
  assert.deepEqual(r.ownGoals, { team1: 0, team2: 1 });
  assert.equal(repo.getResult(9999), null);
});

test('ponowny approve (korekta) zastępuje stare wiersze i podbija version', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  const m = byCode(repo, 1, 'A-1');
  repo.approve(m.id, {
    goals1: 3, goals2: 1,
    players: [{ playerId: 1, goals: 2 }, { playerId: 3, goals: 1 }],
    ownGoals: { team1: 0, team2: 1 },
  }, 1);

  // Korekta: 1:1 — Adam Nowak 1 bramka, samobój Alfy (1) dla Bety
  const c = repo.approve(m.id, {
    goals1: 1, goals2: 1, expectedVersion: 2,
    players: [{ playerId: 2, goals: 1 }, { playerId: 4, goals: 0 }],
    ownGoals: { team1: 1, team2: 0 },
  }, 1);
  assert.equal(c.version, 3);
  assert.equal(c.goals1, 1);
  assert.equal(c.goals2, 1);

  const r = repo.getResult(m.id);
  assert.deepEqual(r.players, [{ playerId: 2, teamId: 1, name: 'Adam Nowak', goals: 1 }]);
  assert.deepEqual(r.ownGoals, { team1: 1, team2: 0 });

  assert.throws(() => repo.approve(m.id, { goals1: 0, goals2: 0, expectedVersion: 2, players: [], ownGoals: {} }, 1), DOMAIN('CONFLICT'));
});

test('approve odrzuca zawodnika spoza drużyn meczu, mecz bez drużyn i zwycięzcę spoza meczu', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  repo.replaceKnockoutMatches(1, [ko('QF1', 'QF', 1, 'A1', 'B1')]);
  const a1 = byCode(repo, 1, 'A-1');
  const qf = byCode(repo, 1, 'QF1');

  assert.throws(() => repo.approve(a1.id, { goals1: 1, goals2: 0, players: [{ playerId: 5, goals: 1 }], ownGoals: {} }, 1), DOMAIN('INVALID'));
  assert.throws(() => repo.approve(a1.id, { goals1: 1, goals2: 0, players: [{ playerId: 1, goals: 1 }, { playerId: 1, goals: 1 }], ownGoals: {} }, 1), DOMAIN('INVALID'));
  assert.throws(() => repo.approve(qf.id, { goals1: 1, goals2: 0, players: [], ownGoals: {} }, 1), DOMAIN('INVALID'));
  assert.throws(() => repo.approve(a1.id, { goals1: 1, goals2: 0, winnerId: 3, players: [], ownGoals: {} }, 1), DOMAIN('INVALID'));
  assert.throws(() => repo.approve(a1.id, { goals1: -1, goals2: 0, players: [], ownGoals: {} }, 1), DOMAIN('INVALID'));
  assert.throws(() => repo.approve(9999, { goals1: 0, goals2: 0, players: [], ownGoals: {} }, 1), DOMAIN('NOT_FOUND'));
  assert.equal(byCode(repo, 1, 'A-1').approved, false);
});

test('approve z brakującym expectedVersion przy pierwszym zatwierdzeniu i zły expectedVersion daje CONFLICT', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  const m = byCode(repo, 1, 'A-1');
  assert.throws(() => repo.approve(m.id, { goals1: 0, goals2: 0, expectedVersion: 5, players: [], ownGoals: {} }, 1), DOMAIN('CONFLICT'));
  assert.equal(repo.approve(m.id, { goals1: 0, goals2: 0, expectedVersion: 1, players: [], ownGoals: {} }, 1).approved, true);
});

test('counts i approvedGroupMatches', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00'), g('B-1', 2, 3, 4, '2027-06-12T10:30')]);
  repo.approve(byCode(repo, 1, 'A-1').id, {
    goals1: 3, goals2: 1, players: [{ playerId: 1, goals: 2 }, { playerId: 3, goals: 1 }], ownGoals: { team1: 0, team2: 1 },
  }, 1);

  assert.deepEqual(repo.counts(1), { groupTotal: 2, groupApproved: 1, koTotal: 0, koApproved: 0 });
  assert.deepEqual(repo.approvedGroupMatches(1, 1), [{ team1: 1, team2: 2, goals1: 3, goals2: 1 }]);
  assert.deepEqual(repo.approvedGroupMatches(1, 2), []);
});

test('knockoutResults zwraca zwycięzcę i przegranego tylko dla zatwierdzonych meczów z wynikiem', () => {
  const { repo } = setup();
  repo.replaceKnockoutMatches(1, [ko('QF1', 'QF', 1, 'A1', 'B1'), ko('QF2', 'QF', 2, 'A2', 'B2')]);
  repo.setKnockoutTeams(1, [{ code: 'QF1', team1Id: 1, team2Id: 3 }, { code: 'QF2', team1Id: 2, team2Id: 4 }]);
  repo.approve(byCode(repo, 1, 'QF1').id, { goals1: 2, goals2: 1, winnerId: 1, players: [], ownGoals: {} }, 1);
  repo.approve(byCode(repo, 1, 'QF2').id, { goals1: 0, goals2: 0, players: [], ownGoals: {} }, 1);
  assert.deepEqual(repo.knockoutResults(1), { QF1: { winnerId: 1, loserId: 3 } });
  assert.deepEqual(repo.counts(1), { groupTotal: 0, groupApproved: 0, koTotal: 2, koApproved: 2 });
});

test('topScorers pomija samobóje, sortuje po sumie i nazwisku, podaje byStage', () => {
  const { repo } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  repo.replaceKnockoutMatches(1, [ko('QF1', 'QF', 1, 'A1', 'B1')]);
  repo.setKnockoutTeams(1, [{ code: 'QF1', team1Id: 1, team2Id: 3 }]);
  repo.approve(byCode(repo, 1, 'A-1').id, {
    goals1: 3, goals2: 1, players: [{ playerId: 1, goals: 2 }, { playerId: 3, goals: 1 }], ownGoals: { team1: 0, team2: 1 },
  }, 1);
  // QF1: Alfa (1) - Gamma (3). Jan (1) 1 bramka, Obcy Zawodnik (5) 2 bramki,
  // samobój Alfy (ownGoals.team1 = 1) nie wlicza sie nikomu w topScorers.
  // Sumy: Jan 2+1=3, Obcy 2, Piotr 1 (tylko grupa).
  repo.approve(byCode(repo, 1, 'QF1').id, {
    goals1: 1, goals2: 3, winnerId: 3,
    players: [{ playerId: 1, goals: 1 }, { playerId: 5, goals: 2 }],
    ownGoals: { team1: 1, team2: 0 },
  }, 1);

  const top = repo.topScorers(1);
  assert.deepEqual(top.map((t) => [t.playerId, t.total]), [[1, 3], [5, 2], [3, 1]]);
  assert.equal(top[0].name, 'Jan Kowalski');
  assert.equal(top[0].teamName, 'Alfa');
  assert.deepEqual(top[0].byStage, { GROUP: 2, R16: 0, QF: 1, SF: 0, THIRD: 0, FINAL: 0 });
  assert.deepEqual(top[1].byStage, { GROUP: 0, R16: 0, QF: 2, SF: 0, THIRD: 0, FINAL: 0 });
  assert.deepEqual(top[2].byStage, { GROUP: 1, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 0 });
  assert.equal(top.some((t) => t.playerId === 2), false);
});

test('ARCHIVED blokuje wszystkie zapisy', () => {
  const { db, repo, q } = setup();
  repo.replaceGroupMatches(1, [g('A-1', 1, 1, 2, '2027-06-12T10:00')]);
  repo.replaceKnockoutMatches(1, [ko('QF1', 'QF', 1, 'A1', 'B1')]);
  const m = byCode(repo, 1, 'A-1');
  q("UPDATE tournaments SET status = 'ARCHIVED', archived_at = ? WHERE id = 1", '2027-07-01T00:00:00Z');
  assert.equal(db.prepare('SELECT status FROM tournaments WHERE id = 1').get().status, 'ARCHIVED');

  assert.throws(() => repo.replaceGroupMatches(1, []), DOMAIN('CONFLICT'));
  assert.throws(() => repo.replaceKnockoutMatches(1, []), DOMAIN('CONFLICT'));
  assert.throws(() => repo.setSchedule(1, [{ code: 'A-1', start: '2027-06-12T11:00' }]), DOMAIN('CONFLICT'));
  assert.throws(() => repo.setKnockoutTeams(1, [{ code: 'QF1', team1Id: 1, team2Id: 3 }]), DOMAIN('CONFLICT'));
  assert.throws(() => repo.updateMatchSchedule(m.id, { start: '2027-06-12T11:00' }), DOMAIN('CONFLICT'));
  assert.throws(() => repo.approve(m.id, { goals1: 0, goals2: 0, players: [], ownGoals: {} }, 1), DOMAIN('CONFLICT'));
  assert.equal(repo.getMatch(m.id).approved, false);
});
