'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { splitTeams, validateConfig, validCombinations } = require('./config');

test('splitTeams: podział na grupy', () => {
  assert.deepEqual(splitTeams(12, 2), [6, 6]);
  assert.deepEqual(splitTeams(13, 2), [7, 6]);
  assert.deepEqual(splitTeams(12, 4), [3, 3, 3, 3]);
  assert.deepEqual(splitTeams(14, 4), [4, 4, 3, 3]);
});

test('splitTeams: zła liczba grup rzuca Error', () => {
  assert.throws(() => splitTeams(12, 0), Error);
  assert.throws(() => splitTeams(12, -1), Error);
  assert.throws(() => splitTeams(3, 4), Error);
});

test('validateConfig: poprawne konfiguracje', () => {
  const ok12 = validateConfig({ teamsCount: 12, groupsCount: 2, advancePerGroup: 4, koSize: 8 });
  assert.equal(ok12.ok, true);
  assert.deepEqual(ok12.errors, []);
  assert.deepEqual(ok12.groupSizes, [6, 6]);
  assert.equal(ok12.koSize, 8);

  assert.equal(validateConfig({ teamsCount: 12, groupsCount: 2, advancePerGroup: 2, koSize: 4 }).ok, true);
  assert.equal(validateConfig({ teamsCount: 16, groupsCount: 4, advancePerGroup: 2, koSize: 8 }).ok, true);
});

test('validateConfig: błąd dla złej liczby awansujących do KO', () => {
  const r3 = validateConfig({ teamsCount: 12, groupsCount: 3, advancePerGroup: 2, koSize: 4 });
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.length > 0);
  const r8 = validateConfig({ teamsCount: 12, groupsCount: 3, advancePerGroup: 2, koSize: 8 });
  assert.equal(r8.ok, false);
  assert.ok(r8.errors.some((e) => e.includes('6') && e.includes('8')));
});

test('validateConfig: błędy podstawowych ograniczeń', () => {
  assert.equal(validateConfig({ teamsCount: 1, groupsCount: 1, advancePerGroup: 1, koSize: 2 }).ok, false);
  assert.equal(validateConfig({ teamsCount: 12, groupsCount: 0, advancePerGroup: 1, koSize: 2 }).ok, false);
  // najmniejsza grupa 1 drużyna (7 drużyn w 6 grupach: 2,1,1,1,1,1)
  const small = validateConfig({ teamsCount: 7, groupsCount: 6, advancePerGroup: 1, koSize: 6 });
  assert.equal(small.ok, false);
  assert.ok(small.errors.some((e) => e.includes("Najmniejsza grupa")));
  // awansujących więcej niż najmniejsza grupa (6 drużyn w 2 grupach po 3, awans 4, koSize 8)
  const adv = validateConfig({ teamsCount: 6, groupsCount: 2, advancePerGroup: 4, koSize: 8 });
  assert.equal(adv.ok, false);
  assert.ok(adv.errors.some((e) => e.includes("nie może być większa")));
  assert.equal(validateConfig({ teamsCount: 12, groupsCount: 2, advancePerGroup: 0, koSize: 0 }).ok, false);
  // koSize spoza {2,4,8,16}
  assert.equal(validateConfig({ teamsCount: 12, groupsCount: 2, advancePerGroup: 3, koSize: 6 }).ok, false);
});

test('validateConfig: komunikaty są po polsku', () => {
  const r = validateConfig({ teamsCount: 12, groupsCount: 3, advancePerGroup: 2, koSize: 4 });
  assert.ok(r.errors.every((e) => /[ąćęłńóśźż]|nie|musi|grup|drużyn/i.test(e)));
});

test('validCombinations(12): zawiera wymagane kombinacje, bez G=3', () => {
  const list = validCombinations(12);
  const has = (g, sizes, k, ko) => list.some((c) =>
    c.groupsCount === g && c.advancePerGroup === k && c.koSize === ko &&
    JSON.stringify(c.groupSizes) === JSON.stringify(sizes));
  assert.ok(has(2, [6, 6], 4, 8));
  assert.ok(has(2, [6, 6], 2, 4));
  assert.ok(has(4, [3, 3, 3, 3], 2, 8));
  assert.equal(list.some((c) => c.groupsCount === 3), false);
});

test('validCombinations: kolejność rosnąco po groupsCount, potem advancePerGroup', () => {
  const list = validCombinations(12);
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1];
    const b = list[i];
    assert.ok(a.groupsCount < b.groupsCount || (a.groupsCount === b.groupsCount && a.advancePerGroup <= b.advancePerGroup));
  }
});

test('validCombinations: każdy wpis spełnia reguły kontraktu', () => {
  for (const c of validCombinations(16)) {
    assert.ok(c.groupsCount >= 1 && c.groupsCount <= 8);
    assert.ok(Math.min(...c.groupSizes) >= 2);
    assert.ok(c.advancePerGroup >= 1 && c.advancePerGroup <= Math.min(...c.groupSizes));
    assert.ok([2, 4, 8, 16].includes(c.koSize));
    assert.equal(c.koSize, c.groupsCount * c.advancePerGroup);
  }
});

test('validCombinations: zła liczba drużyn rzuca Error', () => {
  assert.throws(() => validCombinations('12'), Error);
});
