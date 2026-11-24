'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('./schedule');

// Prosty porządek testowy: wszystkie pary i<j (nie zależy od roundrobin.js).
function simpleOrder(ids) {
  const pairs = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) pairs.push([ids[i], ids[j]]);
  }
  return pairs;
}

const teamsA = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
const teamsB = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'];

function twoGroupsSeparatePitches() {
  return S.generateGroupSchedule({
    date: '2027-05-15',
    startTime: '09:00',
    matchMinutes: 8,
    breakMinutes: 3,
    groups: [
      { id: 'A', pitchId: 'P1', teamIds: teamsA },
      { id: 'B', pitchId: 'P2', teamIds: teamsB },
    ],
    orderMatches: simpleOrder,
  });
}

function sharedPitch() {
  return S.generateGroupSchedule({
    date: '2027-05-15',
    startTime: '09:00',
    matchMinutes: 8,
    breakMinutes: 3,
    groups: [
      { id: 'A', pitchId: 'P1', teamIds: teamsA },
      { id: 'B', pitchId: 'P1', teamIds: teamsB },
    ],
    orderMatches: simpleOrder,
  });
}

const byId = (list, id) => list.find(m => m.id === id);

test('addMinutes, diffMinutes i endOf działają także przez północ', () => {
  assert.equal(S.addMinutes('2027-05-15T09:00', 11), '2027-05-15T09:11');
  assert.equal(S.addMinutes('2027-05-15T23:50', 20), '2027-05-16T00:10');
  assert.equal(S.diffMinutes('2027-05-15T09:00', '2027-05-15T11:34'), 154);
  assert.equal(S.endOf({ start: '2027-05-15T09:00', durationMin: 8 }), '2027-05-15T09:08');
});

test('dwie grupy na osobnych boiskach: start 09:00, 09:11, piętnasty 11:34, brak konfliktów', () => {
  const ms = twoGroupsSeparatePitches();
  assert.equal(ms.length, 30);
  assert.equal(byId(ms, 'A-1').start, '2027-05-15T09:00');
  assert.equal(byId(ms, 'B-1').start, '2027-05-15T09:00');
  assert.equal(byId(ms, 'A-2').start, '2027-05-15T09:11');
  assert.equal(byId(ms, 'B-2').start, '2027-05-15T09:11');
  assert.equal(byId(ms, 'A-15').start, '2027-05-15T11:34');
  assert.equal(byId(ms, 'A-15').slot, 14);
  assert.equal(byId(ms, 'A-15').stage, 'GROUP');
  assert.equal(byId(ms, 'A-15').groupId, 'A');
  assert.equal(byId(ms, 'A-15').durationMin, 8);
  assert.deepEqual(S.findConflicts(ms), []);
});

test('dwie grupy na jednym boisku: przeplatanie A1,B1,A2,B2 bez nakładania', () => {
  const ms = sharedPitch();
  const onPitch = ms.filter(m => m.pitchId === 'P1').sort((x, y) => x.slot - y.slot);
  assert.equal(onPitch.length, 30);
  assert.deepEqual(onPitch.slice(0, 4).map(m => m.id), ['A-1', 'B-1', 'A-2', 'B-2']);
  assert.equal(byId(ms, 'B-1').start, '2027-05-15T09:11');
  assert.equal(byId(ms, 'A-2').start, '2027-05-15T09:22');
  assert.deepEqual(S.findConflicts(ms), []);
});

test('shift mecz nr 4 grupy A o +10 bez flagi: 12 zmian, grupa B bez zmian, ostrzeżenie', () => {
  const ms = twoGroupsSeparatePitches();
  const r = S.shift(ms, { groupId: 'A', fromMatchId: 'A-4', minutes: 10 });
  assert.equal(r.ok, true);
  assert.equal(r.changed.length, 12);
  assert.deepEqual(r.changed.map(c => c.id).sort(),
    ['A-4', 'A-5', 'A-6', 'A-7', 'A-8', 'A-9', 'A-10', 'A-11', 'A-12', 'A-13', 'A-14', 'A-15'].sort());
  assert.equal(byId(r.matches, 'A-3').start, byId(ms, 'A-3').start);
  assert.equal(byId(r.matches, 'A-4').start, addTen(byId(ms, 'A-4').start));
  for (const m of ms.filter(x => x.groupId === 'B')) {
    assert.equal(byId(r.matches, m.id).start, m.start);
  }
  assert.equal(r.changed[0].from, '2027-05-15T09:33');
  assert.equal(r.changed[0].to, '2027-05-15T09:43');
  assert.deepEqual(r.warnings, []); // osobne boiska: brak nakładania z grupą B
});

test('shift z flagą includePitchMates: mecze grupy B od tej chwili też przesunięte, bez ostrzeżeń', () => {
  const ms = sharedPitch();
  const r = S.shift(ms, { groupId: 'A', fromMatchId: 'A-4', minutes: 10, includePitchMates: true });
  assert.equal(r.ok, true);
  // grupa A: mecze 4-15 (12) + grupa B od tej samej godziny: mecze 4-15 (12)
  assert.equal(r.changed.length, 24);
  assert.equal(byId(r.matches, 'B-3').start, byId(ms, 'B-3').start);
  assert.equal(byId(r.matches, 'B-4').start, addTen(byId(ms, 'B-4').start));
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(S.findConflicts(r.matches), []);
});

test('shift ujemne przesunięcie wywołuje ostrzeżenie o nakładaniu', () => {
  const ms = sharedPitch();
  const r = S.shift(ms, { groupId: 'A', fromMatchId: 'A-4', minutes: -10 });
  assert.equal(r.ok, true);
  assert.equal(r.changed[0].to, '2027-05-15T09:56');
  assert.equal(r.warnings.length > 0, true);
  assert.match(r.warnings[0], /A-4|B-3/);
});

test('shift nie mutuje wejścia', () => {
  const ms = sharedPitch();
  const before = JSON.stringify(ms);
  S.shift(ms, { groupId: 'A', fromMatchId: 'A-4', minutes: 10, includePitchMates: true });
  assert.equal(JSON.stringify(ms), before);
});

test('shift z nieznanym fromMatchId zwraca ok:false z błędem', () => {
  const ms = twoGroupsSeparatePitches();
  const r = S.shift(ms, { groupId: 'A', fromMatchId: 'A-99', minutes: 5 });
  assert.equal(r.ok, false);
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  assert.equal(typeof r.errors[0], 'string');
});

test('findConflicts wykrywa nakładanie na boisku i u drużyny', () => {
  const matches = [
    { id: 'm1', pitchId: 'P1', team1Id: 'x', team2Id: 'y', start: '2027-05-15T09:00', durationMin: 10 },
    { id: 'm2', pitchId: 'P1', team1Id: 'z', team2Id: 'w', start: '2027-05-15T09:05', durationMin: 10 },
    { id: 'm3', pitchId: 'P2', team1Id: 'x', team2Id: 'q', start: '2027-05-15T09:08', durationMin: 10 },
    { id: 'm4', pitchId: 'P2', team1Id: 'r', team2Id: 's', start: '2027-05-15T09:10', durationMin: 10 },
  ];
  const c = S.findConflicts(matches);
  assert.deepEqual(c.filter(x => x.type === 'PITCH'), [{ type: 'PITCH', matchIds: ['m1', 'm2'] }, { type: 'PITCH', matchIds: ['m3', 'm4'] }]);
  assert.deepEqual(c.filter(x => x.type === 'TEAM'), [{ type: 'TEAM', matchIds: ['m1', 'm3'] }]);
});

test('findConflicts dla mecz kończący się równo z początkiem następnego nie zgłasza konfliktu', () => {
  const matches = [
    { id: 'm1', pitchId: 'P1', team1Id: 'x', team2Id: 'y', start: '2027-05-15T09:00', durationMin: 10 },
    { id: 'm2', pitchId: 'P1', team1Id: 'z', team2Id: 'w', start: '2027-05-15T09:10', durationMin: 10 },
  ];
  assert.deepEqual(S.findConflicts(matches), []);
});

test('generateKnockoutSchedule: 4 pary + trzecie miejsce na 2 boiskach', () => {
  const bracket = [
    { id: 'QF1', stage: 'QF', pairNo: 1 },
    { id: 'QF2', stage: 'QF', pairNo: 2 },
    { id: 'QF3', stage: 'QF', pairNo: 3 },
    { id: 'QF4', stage: 'QF', pairNo: 4 },
    { id: 'SF1', stage: 'SF', pairNo: 1 },
    { id: 'SF2', stage: 'SF', pairNo: 2 },
    { id: 'FINAL', stage: 'FINAL', pairNo: 1 },
    { id: 'THIRD', stage: 'THIRD', pairNo: 1 },
  ];
  const ko = S.generateKnockoutSchedule({
    bracket,
    pitchIds: ['P1', 'P2'],
    startAt: '2027-06-12T10:00',
    koMatchMinutes: 10,
    finalMinutes: 20,
    breakMinutes: 5,
  });
  assert.equal(ko.length, 8);
  const t = id => byId(ko, id);
  // QF: po 2 na boisko, kolejno
  assert.equal(t('QF1').pitchId, 'P1');
  assert.equal(t('QF2').pitchId, 'P2');
  assert.equal(t('QF1').start, '2027-06-12T10:00');
  assert.equal(t('QF2').start, '2027-06-12T10:00');
  assert.equal(t('QF3').start, '2027-06-12T10:15');
  assert.equal(t('QF4').start, '2027-06-12T10:15');
  // SF po końcu QF + przerwa (10:25 + 5)
  assert.equal(t('SF1').start, '2027-06-12T10:30');
  assert.equal(t('SF2').start, '2027-06-12T10:30');
  // THIRD po końcu SF (10:40) + przerwa
  assert.equal(t('THIRD').start, '2027-06-12T10:45');
  assert.equal(t('THIRD').durationMin, 10);
  // FINAL po końcu THIRD (10:55) + przerwa
  assert.equal(t('FINAL').start, '2027-06-12T11:00');
  assert.equal(t('FINAL').durationMin, 20);
  assert.equal(t('QF1').team1Id, null);
  assert.equal(t('QF1').team2Id, null);
  assert.equal(t('QF1').stage, 'QF');
  assert.deepEqual(S.findConflicts(ko), []);
});

test('defaultKoStart: koniec ostatniego meczu + przerwa', () => {
  const ms = twoGroupsSeparatePitches();
  // najpóźniejszy mecz kończy się 11:42 (11:34 + 8 min)
  assert.equal(S.defaultKoStart(ms, 3), '2027-05-15T11:45');
});

test('błędy programisty: zły czas i brak boisk rzucają Error', () => {
  assert.throws(() => S.addMinutes('2027-05-15 09:00', 5), Error);
  assert.throws(() => S.generateKnockoutSchedule({
    bracket: [], pitchIds: [], startAt: '2027-06-12T10:00',
    koMatchMinutes: 10, finalMinutes: 20, breakMinutes: 5,
  }), Error);
});

// Domyślny porządek z roundrobin.js: test tylko gdy moduł istnieje.
let rr = null;
try {
  rr = require('./roundrobin');
} catch (e) {
  rr = null;
}

test('domyślny orderMatches (roundrobin) generuje wszystkie pary grupy',
  { skip: !(rr && typeof rr.roundRobin === 'function' && typeof rr.flatten === 'function') }, () => {
    const ms = S.generateGroupSchedule({
      date: '2027-05-15',
      startTime: '09:00',
      matchMinutes: 8,
      breakMinutes: 3,
      groups: [{ id: 'A', pitchId: 'P1', teamIds: ['t1', 't2', 't3', 't4'] }],
    });
    assert.equal(ms.length, 6);
    const pairs = ms.map(m => [m.team1Id, m.team2Id].sort().join('-')).sort();
    const expected = simpleOrder(['t1', 't2', 't3', 't4']).map(p => p.sort().join('-')).sort();
    assert.deepEqual(pairs, expected);
  });

function addTen(ts) {
  return S.addMinutes(ts, 10);
}
