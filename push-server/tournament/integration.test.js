'use strict';
// Test integracyjny silnika: 12 drużyn, 2 grupy po 6, awans 4 z grupy, 38 meczów (30 grupowych + 8 pucharowych).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const T = require('./index');

const CFG = {
  pointsWin: 3, pointsDraw: 1, pointsLoss: 0, teamsCount: 12, groupsCount: 2, advancePerGroup: 4, koSize: 8,
  thirdPlaceMatch: true, startTime: '09:00', matchMinutes: 8, koMatchMinutes: 8, finalMinutes: 10, breakMinutes: 3,
};

test('pełny przebieg turnieju 12 drużyn / 2 grupy po 6 / 38 meczów', () => {
  const v = T.validateConfig(CFG);
  assert.equal(v.ok, true);
  assert.deepEqual(v.groupSizes, [6, 6]);

  const groups = [
    { id: 'A', pitchId: 1, teamIds: [1, 2, 3, 4, 5, 6] },
    { id: 'B', pitchId: 2, teamIds: [7, 8, 9, 10, 11, 12] },
  ];
  const sched = T.generateGroupSchedule({ date: '2027-06-27', startTime: CFG.startTime, matchMinutes: 8, breakMinutes: 3, groups });
  assert.equal(sched.length, 30);
  assert.equal(T.findConflicts(sched).length, 0);
  assert.equal(sched.find((m) => m.id === 'A-1').start, '2027-06-27T09:00');
  assert.equal(sched.find((m) => m.id === 'A-15').start, '2027-06-27T11:34');
  assert.equal(sched.find((m) => m.id === 'B-15').start, '2027-06-27T11:34');

  // wyniki: wygrywa drużyna o niższym id różnicą (id2-id1) bramek — deterministycznie, bez remisów
  const played = sched.map((m) => ({ id: m.id, group: m.groupId, team1: m.team1Id, team2: m.team2Id,
    goals1: m.team1Id < m.team2Id ? 2 + (m.team2Id - m.team1Id) % 3 : 0,
    goals2: m.team1Id < m.team2Id ? 0 : 2 + (m.team1Id - m.team2Id) % 3 }));
  const tables = {};
  for (const g of groups) {
    const t = T.standings(g.teamIds, played.filter((p) => p.group === g.id), CFG);
    assert.equal(t.needsDecision.length, 0);
    assert.equal(t.rows[0].teamId, g.teamIds[0]);            // najniższe id wygrywa wszystko
    assert.equal(t.rows[0].points, 15);
    tables[g.id] = t.rows;
  }

  // awansujące miejsca → drużyny
  const qualified = T.qualifiedPlaces(['A', 'B'], 4);
  assert.equal(qualified.length, 8);
  const placeToTeam = {};
  for (const [name, rows] of Object.entries(tables)) rows.slice(0, 4).forEach((r, i) => { placeToTeam[`${name}${i + 1}`] = r.teamId; });

  const pairs = [['A1', 'B4'], ['A2', 'B3'], ['A3', 'B2'], ['A4', 'B1']];
  const fr = T.validateFirstRound(pairs, qualified);
  assert.equal(fr.ok, true);
  assert.deepEqual(fr.warnings, []);

  const bracket = T.buildBracket(pairs, { thirdPlace: true });
  assert.equal(bracket.length, 8);
  const ko = T.generateKnockoutSchedule({
    bracket, pitchIds: [1, 2], startAt: T.defaultKoStart(sched, 3),
    koMatchMinutes: 8, finalMinutes: 10, breakMinutes: 3,
  });
  assert.equal(sched.length + ko.length, 38);
  assert.equal(T.findConflicts(ko).length, 0);
  assert.equal(ko[0].start, '2027-06-27T11:45');                     // ostatni mecz grupowy 11:34–11:42, + 3 min przerwy
});

test('rozstrzyganie drabinki z wyników', () => {
  const pairs = [['A1', 'B2'], ['C1', 'D2'], ['B1', 'A2'], ['D1', 'C2']];
  const bracket = T.buildBracket(pairs, { thirdPlace: true });
  const placeToTeam = { A1: 1, B2: 2, C1: 3, D2: 4, B1: 5, A2: 6, D1: 7, C2: 8 };
  let r = T.resolve(bracket, placeToTeam, {});
  assert.equal(r.find((m) => m.id === 'QF1').team1Id, 1);
  assert.equal(r.find((m) => m.id === 'SF1').team1Id, null);
  r = T.resolve(bracket, placeToTeam, {
    QF1: { winnerId: 1, loserId: 2 }, QF2: { winnerId: 3, loserId: 4 },
    QF3: { winnerId: 5, loserId: 6 }, QF4: { winnerId: 7, loserId: 8 },
    SF1: { winnerId: 3, loserId: 1 }, SF2: { winnerId: 7, loserId: 5 },
  });
  const f = r.find((m) => m.id === 'FINAL');
  assert.deepEqual([f.team1Id, f.team2Id], [3, 7]);
  const third = r.find((m) => m.id === 'THIRD');
  assert.deepEqual([third.team1Id, third.team2Id], [1, 5]);
  assert.equal(T.earliestSameGroupMeeting(pairs).earliest, 'FINAL');
});

test('wynik meczu: przykład 4:2 z samobójem', () => {
  const r = T.validateResult({ goals1: 4, goals2: 2, players1: [{ playerId: 1, goals: 2 }, { playerId: 2, goals: 1 }],
    players2: [{ playerId: 9, goals: 2 }], own1: 0, own2: 1, knockout: false });
  assert.equal(r.ok, true);
  assert.equal(r.winner, 1);
});
