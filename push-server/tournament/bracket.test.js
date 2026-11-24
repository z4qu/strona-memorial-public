'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  qualifiedPlaces,
  validateFirstRound,
  buildBracket,
  resolve,
  earliestSameGroupMeeting,
} = require('./bracket.js');

const PAIRS_4 = [['A1', 'B4'], ['A2', 'B3'], ['A3', 'B2'], ['A4', 'B1']];
const SAME_GROUP_4 = [['A1', 'A2'], ['A3', 'A4'], ['B1', 'B2'], ['B3', 'B4']];
const EXAMPLE_B = [['A1', 'B2'], ['C1', 'D2'], ['B1', 'A2'], ['D1', 'C2']];

test('qualifiedPlaces zwraca miejsca grupa po grupie', () => {
  const q = qualifiedPlaces(['A', 'B'], 4);
  assert.equal(q.length, 8);
  assert.deepEqual(q, ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4']);
});

test('validateFirstRound: poprawne pary bez błędów i ostrzeżeń', () => {
  const r = validateFirstRound(PAIRS_4, qualifiedPlaces(['A', 'B'], 4));
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

test('validateFirstRound: ostrzeżenie dla pary z jednej grupy (nie błąd)', () => {
  const r = validateFirstRound(SAME_GROUP_4, qualifiedPlaces(['A', 'B'], 4));
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.includes('Para 1: A1 i A2 są z tej samej grupy'));
  assert.equal(r.warnings.length, 4);
});

test('validateFirstRound: błąd dla zduplikowanego miejsca i brakującego', () => {
  const r = validateFirstRound(
    [['A1', 'B4'], ['A2', 'B3'], ['A3', 'B2'], ['A1', 'B1']],
    qualifiedPlaces(['A', 'B'], 4),
  );
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('A1') && e.includes('więcej niż raz')));
  assert.ok(r.errors.some((e) => e.includes('A4')));
});

test('validateFirstRound: błąd dla złej liczby par', () => {
  const r = validateFirstRound(PAIRS_4.slice(0, 3), qualifiedPlaces(['A', 'B'], 4));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('4')));
});

test('validateFirstRound: błąd dla miejsca spoza listy awansujących', () => {
  const r = validateFirstRound(
    [['A1', 'B4'], ['A2', 'B3'], ['A3', 'B2'], ['A4', 'X9']],
    qualifiedPlaces(['A', 'B'], 4),
  );
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('X9')));
});

test('validateFirstRound: błąd dla pary z tym samym miejscem', () => {
  const r = validateFirstRound(
    [['A1', 'A1'], ['A2', 'B3'], ['A3', 'B2'], ['A4', 'B1']],
    qualifiedPlaces(['A', 'B'], 4),
  );
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('Para 1') && e.includes('A1')));
});

test('buildBracket: 4 pary, bez i z trzecim miejscem', () => {
  const noThird = buildBracket(PAIRS_4);
  assert.deepEqual(noThird.map((m) => m.id), ['QF1', 'QF2', 'QF3', 'QF4', 'SF1', 'SF2', 'FINAL']);
  assert.equal(noThird.length, 7);
  assert.deepEqual(noThird[0], { id: 'QF1', stage: 'QF', pairNo: 1, src1: 'A1', src2: 'B4' });
  assert.deepEqual(noThird[4], { id: 'SF1', stage: 'SF', pairNo: 1, src1: 'W:QF1', src2: 'W:QF2' });
  assert.deepEqual(noThird[5], { id: 'SF2', stage: 'SF', pairNo: 2, src1: 'W:QF3', src2: 'W:QF4' });
  assert.deepEqual(noThird[6], { id: 'FINAL', stage: 'FINAL', pairNo: 1, src1: 'W:SF1', src2: 'W:SF2' });

  const withThird = buildBracket(PAIRS_4, { thirdPlace: true });
  assert.equal(withThird.length, 8);
  assert.deepEqual(withThird.map((m) => m.id), ['QF1', 'QF2', 'QF3', 'QF4', 'SF1', 'SF2', 'THIRD', 'FINAL']);
  assert.deepEqual(withThird[6], { id: 'THIRD', stage: 'THIRD', pairNo: 1, src1: 'L:SF1', src2: 'L:SF2' });
});

test('buildBracket: 2 pary daje SF1, SF2, FINAL, THIRD', () => {
  const m = buildBracket([['A1', 'B2'], ['B1', 'A2']], { thirdPlace: true });
  assert.deepEqual(m.map((x) => x.id), ['SF1', 'SF2', 'THIRD', 'FINAL']);
  assert.equal(m[0].src1, 'A1');
  assert.equal(m[2].src1, 'L:SF1');
  assert.equal(m[3].src2, 'W:SF2');
});

test('buildBracket: 1 para daje tylko FINAL (bez THIRD)', () => {
  const m = buildBracket([['A1', 'B1']], { thirdPlace: true });
  assert.deepEqual(m, [{ id: 'FINAL', stage: 'FINAL', pairNo: 1, src1: 'A1', src2: 'B1' }]);
});

test('buildBracket: 8 par daje R16 x8, QF x4, SF x2, FINAL (+THIRD)', () => {
  const pairs = Array.from({ length: 8 }, (_, i) => [`A${i + 1}`, `B${i + 1}`]);
  const m = buildBracket(pairs);
  assert.equal(m.length, 15);
  assert.equal(m.filter((x) => x.stage === 'R16').length, 8);
  assert.equal(m.filter((x) => x.stage === 'QF').length, 4);
  assert.equal(m.filter((x) => x.stage === 'SF').length, 2);
  assert.equal(m[0].id, 'R16-1');
  assert.equal(m[7].id, 'R16-8');
  assert.deepEqual(m[8], { id: 'QF1', stage: 'QF', pairNo: 1, src1: 'W:R16-1', src2: 'W:R16-2' });
  assert.deepEqual(m[11], { id: 'QF4', stage: 'QF', pairNo: 4, src1: 'W:R16-7', src2: 'W:R16-8' });
  assert.equal(m[14].id, 'FINAL');

  const withThird = buildBracket(pairs, { thirdPlace: true });
  assert.equal(withThird.length, 16);
  assert.equal(withThird[14].id, 'THIRD');
  assert.equal(withThird[15].id, 'FINAL');
});

test('resolve podstawia drużyny z miejsc i zwycięzców z wyników', () => {
  const bracket = buildBracket(PAIRS_4, { thirdPlace: true });
  const placeToTeam = { A1: 't1', B4: 't2', A2: 't3', B3: 't4', A3: 't5', B2: 't6', A4: 't7', B1: 't8' };
  const resolved = resolve(bracket, placeToTeam, {
    QF1: { winnerId: 't1', loserId: 't2' },
    QF2: { winnerId: 't3', loserId: 't4' },
  });
  assert.equal(resolved[0].team1Id, 't1');
  assert.equal(resolved[0].team2Id, 't2');
  assert.equal(resolved[3].team1Id, 't7');
  const sf1 = resolved.find((m) => m.id === 'SF1');
  assert.equal(sf1.team1Id, 't1');
  assert.equal(sf1.team2Id, 't3');
  const sf2 = resolved.find((m) => m.id === 'SF2');
  assert.equal(sf2.team1Id, null);
  assert.equal(sf2.team2Id, null);
  const third = resolved.find((m) => m.id === 'THIRD');
  assert.equal(third.team1Id, null);
  assert.equal(third.team2Id, null);
  const final = resolved.find((m) => m.id === 'FINAL');
  assert.equal(final.team1Id, null);
});

test('resolve zwraca null dla nieznanych miejsc i brakujących wyników', () => {
  const bracket = buildBracket(PAIRS_4);
  const resolved = resolve(bracket, { A1: 't1' }, {});
  assert.equal(resolved[0].team1Id, 't1');
  assert.equal(resolved[0].team2Id, null);
  assert.equal(resolved[1].team1Id, null);
  assert.equal(resolved[4].team1Id, null);
});

test('resolve: wynik bez winnerId daje null zamiast błędu', () => {
  const bracket = buildBracket(PAIRS_4);
  const resolved = resolve(bracket, { A1: 't1', B4: 't2' }, { QF1: {} });
  assert.equal(resolved[4].team1Id, null);
});

test('earliestSameGroupMeeting: układ B, A1 i A2 spotykają się w FINAL', () => {
  const r = earliestSameGroupMeeting(EXAMPLE_B);
  assert.equal(r.earliest, 'FINAL');
  assert.deepEqual(r.meetings.find((m) => m.a === 'A1' && m.b === 'A2'), { a: 'A1', b: 'A2', stage: 'FINAL' });
  assert.deepEqual(r.meetings.find((m) => m.a === 'B2' && m.b === 'B1'), { a: 'B2', b: 'B1', stage: 'FINAL' });
  assert.deepEqual(r.meetings.find((m) => m.a === 'C1' && m.b === 'C2'), { a: 'C1', b: 'C2', stage: 'FINAL' });
  assert.equal(r.meetings.length, 4);
});

test('earliestSameGroupMeeting: para z jednej grupy w pierwszej rundzie daje QF', () => {
  const r = earliestSameGroupMeeting(SAME_GROUP_4);
  assert.equal(r.earliest, 'QF');
  assert.deepEqual(r.meetings.find((m) => m.a === 'A1' && m.b === 'A2'), { a: 'A1', b: 'A2', stage: 'QF' });
});

test('earliestSameGroupMeeting: brak par z jednej grupy daje null', () => {
  const r = earliestSameGroupMeeting([['A1', 'B1'], ['C1', 'D1'], ['E1', 'F1'], ['G1', 'H1']]);
  assert.deepEqual(r.meetings, []);
  assert.equal(r.earliest, null);
});

test('earliestSameGroupMeeting: pusta lista daje brak spotkań', () => {
  assert.deepEqual(earliestSameGroupMeeting([]), { meetings: [], earliest: null });
});

test('earliestSameGroupMeeting: 8 par, A1 i A2 w sąsiednich meczach R16 spotykają się w QF', () => {
  const pairs = [['A1', 'B1'], ['A2', 'B2'], ['C1', 'D1'], ['C2', 'D2'],
    ['E1', 'F1'], ['G1', 'H1'], ['I1', 'J1'], ['K1', 'L1']];
  const r = earliestSameGroupMeeting(pairs);
  assert.deepEqual(r.meetings.find((m) => m.a === 'A1' && m.b === 'A2'), { a: 'A1', b: 'A2', stage: 'QF' });
  assert.equal(r.earliest, 'QF');
});

test('earliestSameGroupMeeting: 8 par, A1 i A3 (mecze 0 i 2) spotykają się w SF', () => {
  const pairs = [['A1', 'B1'], ['C1', 'D1'], ['A2', 'B2'], ['E1', 'F1'],
    ['G1', 'H1'], ['I1', 'J1'], ['K1', 'L1'], ['M1', 'N1']];
  const r = earliestSameGroupMeeting(pairs);
  assert.deepEqual(r.meetings.find((m) => m.a === 'A1' && m.b === 'A2'), { a: 'A1', b: 'A2', stage: 'SF' });
});
