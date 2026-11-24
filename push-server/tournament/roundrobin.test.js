'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { roundRobin, flatten } = require('./roundrobin');

const key = ([a, b]) => [a, b].sort().join('-');

function assertNoSharedTeamBetweenNeighbours(list) {
  for (let i = 1; i < list.length; i++) {
    const [a, b] = list[i - 1];
    const [c, d] = list[i];
    const shared = [a, b].some((t) => t === c || t === d);
    assert.equal(shared, false, `mecze ${i} i ${i + 1} dzielą drużynę: ${JSON.stringify(list[i - 1])} / ${JSON.stringify(list[i])}`);
  }
}

test('6 drużyn: 5 rund po 3 mecze, 15 unikalnych par', () => {
  const rounds = roundRobin([1, 2, 3, 4, 5, 6]);
  assert.equal(rounds.length, 5);
  for (const r of rounds) assert.equal(r.length, 3);
  const all = rounds.flat().map(key);
  assert.equal(all.length, 15);
  assert.equal(new Set(all).size, 15);
  // każda para dokładnie raz: 6*5/2 = 15 różnych kluczy z zestawu wszystkich par
  for (let a = 1; a <= 6; a++) {
    for (let b = a + 1; b <= 6; b++) assert.ok(all.includes(`${a}-${b}`));
  }
});

test('6 drużyn: w każdej rundzie każda drużyna gra dokładnie raz', () => {
  for (const r of roundRobin([1, 2, 3, 4, 5, 6])) {
    const teams = r.flat().sort();
    assert.deepEqual(teams, [1, 2, 3, 4, 5, 6]);
  }
});

test('6 drużyn: flatten nie ma dwóch kolejnych meczów z tą samą drużyną', () => {
  const list = flatten(roundRobin([1, 2, 3, 4, 5, 6]));
  assert.equal(list.length, 15);
  assertNoSharedTeamBetweenNeighbours(list);
});

test('flatten nie zmienia zestawu par', () => {
  const rounds = roundRobin([1, 2, 3, 4, 5, 6]);
  const before = rounds.flat().map(key).sort();
  const after = flatten(rounds).map(key).sort();
  assert.deepEqual(after, before);
});

test('5 drużyn: 5 rund po 2 mecze, 10 par, każda drużyna pauzuje raz', () => {
  const rounds = roundRobin([1, 2, 3, 4, 5]);
  assert.equal(rounds.length, 5);
  for (const r of rounds) {
    assert.equal(r.length, 2);
    const playing = r.flat();
    assert.equal(new Set(playing).size, 4);
  }
  const all = rounds.flat().map(key);
  assert.equal(new Set(all).size, 10);

  const pauses = new Map([1, 2, 3, 4, 5].map((t) => [t, 0]));
  for (const r of rounds) {
    const playing = new Set(r.flat());
    for (const t of pauses.keys()) if (!playing.has(t)) pauses.set(t, pauses.get(t) + 1);
  }
  for (const [t, count] of pauses) assert.equal(count, 1, `drużyna ${t} pauzuje ${count} razy`);
});

test('5 drużyn: null nie trafia do wyniku', () => {
  const rounds = roundRobin([1, 2, 3, 4, 5]);
  for (const r of rounds) for (const p of r) assert.ok(p.every((t) => t !== null));
});

test('4 drużyny: 3 rundy po 2 mecze', () => {
  const rounds = roundRobin([1, 2, 3, 4]);
  assert.equal(rounds.length, 3);
  for (const r of rounds) assert.equal(r.length, 2);
  assert.equal(new Set(rounds.flat().map(key)).size, 6);
});

test('2 drużyny: 1 mecz', () => {
  const rounds = roundRobin([1, 2]);
  assert.equal(rounds.flat().length, 1);
  assert.deepEqual(rounds.flat().map(key), ['1-2']);
});

test('1 drużyna: pusta lista', () => {
  assert.deepEqual(roundRobin([7]), []);
});

test('roundRobin jest deterministyczny', () => {
  assert.deepEqual(roundRobin([1, 2, 3, 4, 5, 6]), roundRobin([1, 2, 3, 4, 5, 6]));
});

test('zły typ argumentu rzuca Error', () => {
  assert.throws(() => roundRobin('abc'), Error);
  assert.throws(() => flatten(null), Error);
});
