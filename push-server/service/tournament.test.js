'use strict';
// Test integracyjny logiki turnieju (bez HTTP): 12 drużyn, 2 grupy po 6, awans 4, faza pucharowa do finału.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../db/db');
const { createTournamentApp } = require('../app/tournament-app');

const PHONE = '600700800';

function setup(nowTs = '2027-06-27T10:00') {
  const db = openDb(':memory:');
  const app = createTournamentApp({ db, allowedOrigins: ['https://x.test'], now: () => nowTs });
  const { repos, service } = app;
  app.auth.createUser('admin', 'dlugie-haslo-testowe-1');   // id 1 — do approved_by i audit
  const t = service.createFromWizard({ year: 2027, name: 'II Memoriał (test)', eventDate: '2027-06-27',
    settings: { teamsCount: 12, groupsCount: 2, advancePerGroup: 4, koSize: 8, teamLimit: 12, pitchCount: 2, thirdPlaceMatch: true } }, 1);
  const teamIds = [];
  for (let i = 1; i <= 12; i++) {
    const team = repos.teams.createTeam(t.id, { name: `Drużyna ${i}`, phone: PHONE, contactPerson: 'Anna Tajna', registeredAt: `2027-01-${String(i).padStart(2, '0')}T10:00:00.000Z` });
    repos.teams.savePlayers(team.id, Array.from({ length: 6 }, (_, k) => ({ name: `Gracz ${i}-${k + 1}` })), 12);
    teamIds.push(team.id);
  }
  const gs = repos.groups.getGroups(t.id);
  gs[0].slots.forEach((s, k) => repos.groups.assignSlot(gs[0].id, s.slotNo, teamIds[k]));
  gs[1].slots.forEach((s, k) => repos.groups.assignSlot(gs[1].id, s.slotNo, teamIds[6 + k]));
  return { db, app, repos, service, tid: t.id, teamIds, groups: repos.groups.getGroups(t.id) };
}

/** Zatwierdza mecz tak, by wygrała drużyna z niższym id (gole = pierwszy zawodnik zwycięzcy). */
function approveByLowerId(ctx, m, { goalsWinner = 2, userId = 1 } = {}) {
  const { repos, service, tid } = ctx;
  const p1 = repos.teams.listPlayers(m.team1Id);
  const p2 = repos.teams.listPlayers(m.team2Id);
  const t1wins = m.team1Id < m.team2Id;
  return service.approveResult(tid, m.id, {
    goals1: t1wins ? goalsWinner : 0, goals2: t1wins ? 0 : goalsWinner,
    players1: t1wins ? [{ playerId: p1[0].id, goals: goalsWinner }] : [],
    players2: t1wins ? [] : [{ playerId: p2[0].id, goals: goalsWinner }],
    own1: 0, own2: 0,
  }, userId);
}

test('kreator: struktura turnieju, grupy i boiska; błędna konfiguracja nie zostawia szkicu', () => {
  const db = openDb(':memory:');
  const { service, repos } = createTournamentApp({ db, allowedOrigins: ['https://x.test'] });
  const t = service.createFromWizard({ year: 2027, name: 'T', eventDate: '2027-06-27', settings: { teamsCount: 12, groupsCount: 2, advancePerGroup: 4, koSize: 8, pitchCount: 2 } }, 1);
  const gs = repos.groups.getGroups(t.id);
  assert.deepEqual(gs.map((g) => g.size), [6, 6]);
  assert.equal(repos.groups.getPitches(t.id).length, 2);
  assert.ok(gs.every((g) => g.pitchId != null));
  assert.throws(() => service.createFromWizard({ year: 2028, name: 'Zły', settings: { teamsCount: 12, groupsCount: 3, advancePerGroup: 2, koSize: 8 } }, 1), /awansujących/);
  assert.equal(repos.tournaments.list().length, 1);
});

test('przebieg: terminarz, wyniki grupowe, tabele, drabinka, finał', () => {
  const ctx = setup();
  const { repos, service, tid, teamIds } = ctx;

  const cl0 = service.checklist(tid);
  assert.equal(cl0.groups.done, true);
  assert.equal(cl0.schedule.done, false);

  const sched = service.generateSchedule(tid, 1);
  assert.equal(sched.length, 30);
  assert.equal(sched[0].start, '2027-06-27T09:00');
  assert.equal(service.checklist(tid).schedule.done, true);

  // mecz bez znanych drużyn / niezgodny wynik
  const g1 = sched.find((m) => m.code === 'A-1');
  assert.throws(() => service.approveResult(tid, g1.id, { goals1: 3, goals2: 0, players1: [], players2: [], own1: 0, own2: 0 }, 1), (e) => e.code === 'INVALID' && e.details.length > 0);

  // wszystkie mecze grupowe: niższe id wygrywa
  for (const m of repos.matches.listMatches(tid)) approveByLowerId(ctx, m);
  const st = service.standings(tid);
  assert.deepEqual(st[0].rows.map((r) => r.teamId), teamIds.slice(0, 6));
  assert.deepEqual(st[0].rows.map((r) => r.points), [15, 12, 9, 6, 3, 0]);
  assert.deepEqual(st[1].rows.map((r) => r.teamId), teamIds.slice(6));
  assert.equal(st[0].needsDecision.length, 0);

  // drabinka: ręczne pary pierwszej rundy
  const q = service.qualified(tid);
  assert.equal(q.length, 8);
  const pairs = [['A1', 'B4'], ['A2', 'B3'], ['A3', 'B2'], ['A4', 'B1']];
  const prev = service.knockoutPreview(tid, pairs);
  assert.equal(prev.ok, true);
  assert.equal(prev.bracket.length, 8);
  assert.equal(service.knockoutPreview(tid, [['A1', 'B4'], ['A1', 'B3'], ['A3', 'B2'], ['A4', 'B1']]).ok, false);
  service.confirmKnockout(tid, pairs, {}, 1);
  assert.deepEqual(service.knockoutPairs(tid), pairs);

  let ko = Object.fromEntries(repos.matches.listMatches(tid).filter((m) => m.stage !== 'GROUP').map((m) => [m.code, m]));
  assert.equal(Object.keys(ko).length, 8);
  assert.deepEqual([ko.QF1.team1Id, ko.QF1.team2Id], [teamIds[0], teamIds[9]]);   // A1 vs B4
  assert.deepEqual([ko.QF4.team1Id, ko.QF4.team2Id], [teamIds[3], teamIds[6]]);   // A4 vs B1
  assert.equal(ko.SF1.team1Id, null);
  assert.equal(ko.QF1.start, '2027-06-27T11:45');

  for (const c of ['QF1', 'QF2', 'QF3', 'QF4']) approveByLowerId(ctx, repos.matches.listMatches(tid).find((m) => m.code === c), { goalsWinner: 1 });
  ko = Object.fromEntries(repos.matches.listMatches(tid).filter((m) => m.stage !== 'GROUP').map((m) => [m.code, m]));
  assert.deepEqual([ko.SF1.team1Id, ko.SF1.team2Id], [teamIds[0], teamIds[1]]);   // zw. QF1 (1), zw. QF2 (2)
  assert.deepEqual([ko.SF2.team1Id, ko.SF2.team2Id], [teamIds[2], teamIds[3]]);

  // korekta ćwierćfinału zmieniająca zwycięzcę jest dozwolona, dopóki półfinał nie jest zatwierdzony
  const qf1 = repos.matches.listMatches(tid).find((m) => m.code === 'QF1');
  const p1 = repos.teams.listPlayers(qf1.team1Id), p2 = repos.teams.listPlayers(qf1.team2Id);
  service.approveResult(tid, qf1.id, { goals1: 0, goals2: 1, players1: [], players2: [{ playerId: p2[0].id, goals: 1 }], own1: 0, own2: 0 }, 1);
  assert.equal(repos.matches.listMatches(tid).find((m) => m.code === 'SF1').team1Id, teamIds[9]);
  // przywracamy
  service.approveResult(tid, qf1.id, { goals1: 1, goals2: 0, players1: [{ playerId: p1[0].id, goals: 1 }], players2: [], own1: 0, own2: 0 }, 1);

  for (const c of ['SF1', 'SF2']) approveByLowerId(ctx, repos.matches.listMatches(tid).find((m) => m.code === c), { goalsWinner: 1 });
  ko = Object.fromEntries(repos.matches.listMatches(tid).filter((m) => m.stage !== 'GROUP').map((m) => [m.code, m]));
  assert.deepEqual([ko.FINAL.team1Id, ko.FINAL.team2Id], [teamIds[0], teamIds[2]]);
  assert.deepEqual([ko.THIRD.team1Id, ko.THIRD.team2Id], [teamIds[1], teamIds[3]]);

  // teraz korekta QF1 zmieniająca zwycięzcę musi być zablokowana (SF1 zatwierdzony)
  const qf1b = repos.matches.listMatches(tid).find((m) => m.code === 'QF1');
  assert.throws(() => service.approveResult(tid, qf1b.id, { goals1: 0, goals2: 1, players1: [], players2: [{ playerId: p2[0].id, goals: 1 }], own1: 0, own2: 0 }, 1), (e) => e.code === 'CONFLICT');

  // korekta meczu grupowego zmieniająca miejsca po starcie fazy pucharowej jest zablokowana, a bez zmiany miejsc — dozwolona
  const a1 = repos.matches.listMatches(tid).find((m) => m.code === 'A-1');
  const pl1 = repos.teams.listPlayers(a1.team1Id), pl2 = repos.teams.listPlayers(a1.team2Id);
  const t1wins = a1.team1Id < a1.team2Id;
  const fix = (g1, g2, a, b) => ({ goals1: g1, goals2: g2, players1: a, players2: b, own1: 0, own2: 0 });
  const ok = t1wins ? fix(3, 0, [{ playerId: pl1[0].id, goals: 3 }], []) : fix(0, 3, [], [{ playerId: pl2[0].id, goals: 3 }]);
  service.approveResult(tid, a1.id, ok, 1);   // 3:0 zamiast 2:0 — miejsca bez zmian
  // mecz dwóch pierwszych drużyn grupy: odwrócenie wyniku zamienia miejsca 1 i 2 → blokada
  const top = repos.matches.listMatches(tid).find((m) => m.stage === 'GROUP' && [m.team1Id, m.team2Id].sort().join() === [teamIds[0], teamIds[1]].sort().join());
  const tp1 = repos.teams.listPlayers(top.team1Id), tp2 = repos.teams.listPlayers(top.team2Id);
  const firstIsTeam1 = top.team1Id === teamIds[0];           // drużyna o niższym id wygrała — odwracamy
  const flip = firstIsTeam1 ? fix(0, 1, [], [{ playerId: tp2[0].id, goals: 1 }]) : fix(1, 0, [{ playerId: tp1[0].id, goals: 1 }], []);
  assert.throws(() => service.approveResult(tid, top.id, flip, 1), (e) => e.code === 'CONFLICT');

  // finał: remis 1:1 wymaga karnych; z karnymi → zwycięzca
  const fin = repos.matches.listMatches(tid).find((m) => m.code === 'FINAL');
  const f1 = repos.teams.listPlayers(fin.team1Id), f2 = repos.teams.listPlayers(fin.team2Id);
  const draw = { goals1: 1, goals2: 1, players1: [{ playerId: f1[0].id, goals: 1 }], players2: [{ playerId: f2[0].id, goals: 1 }], own1: 0, own2: 0 };
  assert.throws(() => service.approveResult(tid, fin.id, draw, 1), (e) => e.code === 'INVALID');
  const done = service.approveResult(tid, fin.id, { ...draw, pen1: 4, pen2: 3 }, 1);
  assert.equal(done.winnerId, fin.team1Id);
  assert.equal(done.pen1, 4);
});

test('stan publiczny: bez danych osobowych, stany meczów z zegara, ETag stabilny', () => {
  const ctx = setup('2027-06-27T09:05');
  const { service, tid, repos } = ctx;
  service.generateSchedule(tid, 1);
  const { state, etag } = service.publicState(tid);
  const txt = JSON.stringify(state);
  assert.ok(!txt.includes(PHONE) && !txt.includes('Anna Tajna'));
  const a1 = state.matches.find((m) => m.code === 'A-1');
  assert.equal(a1.state, 'in_progress');                         // 09:00–09:08, teraz 09:05
  assert.equal(state.matches.find((m) => m.code === 'A-2').state, 'scheduled');
  assert.equal(a1.goals1, null);                                 // wynik niezatwierdzony nie jest publiczny
  assert.equal(service.publicState(tid).etag, etag);
  const later = createTournamentApp({ db: ctx.db, allowedOrigins: [], now: () => '2027-06-27T09:30' }).service.publicState(tid).state;
  assert.equal(later.matches.find((m) => m.code === 'A-1').state, 'awaiting_result');
  approveByLowerId(ctx, repos.matches.listMatches(tid).find((m) => m.code === 'A-1'));
  assert.notEqual(service.publicState(tid).etag, etag);
  assert.equal(service.publicState(tid).state.matches.find((m) => m.code === 'A-1').state, 'approved');
});

test('stan publiczny: ogłoszenia z ustawień trafiają do state.announcements', () => {
  const { service, tid, repos } = setup();
  assert.deepEqual(service.publicState(tid).state.announcements, []);
  repos.tournaments.updateSettings(tid, { announcements: [{ text: 'Zapisy otwarte' }, { text: 'Wyniki', url: 'https://example.pl/w' }] });
  assert.deepEqual(service.publicState(tid).state.announcements, [{ text: 'Zapisy otwarte', url: '' }, { text: 'Wyniki', url: 'https://example.pl/w' }]);
});

test('przesuwanie: tylko mecze grupy od wskazanego; zmiana struktury po terminarzu zablokowana', () => {
  const ctx = setup();
  const { service, repos, tid } = ctx;
  service.generateSchedule(tid, 1);
  const res = service.shiftSchedule(tid, { fromCode: 'A-4', minutes: 10 }, 1);
  assert.equal(res.changed.length, 12);                          // A-4 … A-15
  const after = repos.matches.listMatches(tid);
  assert.equal(after.find((m) => m.code === 'A-4').start, '2027-06-27T09:43');
  assert.equal(after.find((m) => m.code === 'B-4').start, '2027-06-27T09:33');
  assert.throws(() => service.updateSettings(tid, { groupsCount: 4, advancePerGroup: 2, koSize: 8 }, 1), (e) => e.code === 'CONFLICT');
  assert.equal(repos.tournaments.get(tid).settings.groupsCount, 2);   // ustawienia wycofane
  service.updateSettings(tid, { matchMinutes: 9 }, 1);                // zmiana niestrukturalna dozwolona
});

test('ustawienia: niepoprawna łatka nie zostaje zapisana; struktura przed terminarzem zmienia grupy', () => {
  const db = openDb(':memory:');
  const { service, repos } = createTournamentApp({ db, allowedOrigins: [] });
  const tr = service.createFromWizard({ year: 2027, name: 'T', eventDate: '2027-06-27', settings: { teamsCount: 12, groupsCount: 2, advancePerGroup: 4, koSize: 8, pitchCount: 2 } }, null);
  assert.throws(() => service.updateSettings(tr.id, { groupsCount: 3 }, null), (e) => e.code === 'INVALID');
  assert.equal(repos.tournaments.get(tr.id).settings.groupsCount, 2);            // nic nie zapisano
  assert.throws(() => service.updateSettings(tr.id, { nieznane: 1 }, null), (e) => e.code === 'INVALID');
  service.updateSettings(tr.id, { groupsCount: 4, advancePerGroup: 2, koSize: 8 }, null);   // 12 drużyn w 4 grupach po 3, awans 2 → 8
  assert.deepEqual(repos.groups.getGroups(tr.id).map((g) => g.size), [3, 3, 3, 3]);
  service.updateSettings(tr.id, { pitchCount: 3 }, null);
  assert.equal(repos.groups.getPitches(tr.id).length, 3);
});
