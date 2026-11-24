'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateResult } = require('./result');

const base = (over) => ({
  goals1: 0,
  goals2: 0,
  players1: [],
  players2: [],
  own1: 0,
  own2: 0,
  knockout: false,
  ...over,
});

test('przykład 4:2 z samobójem: zgodne, zwycięzca 1', () => {
  const r = validateResult(
    base({
      goals1: 4,
      goals2: 2,
      players1: [{ playerId: 'a', goals: 3 }],
      players2: [{ playerId: 'b', goals: 2 }],
      own1: 0,
      own2: 1,
    })
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.winner, 1);
  assert.equal(r.diff1, 0);
  assert.equal(r.diff2, 0);
});

test('niezgodność 3:1 przy dwóch bramkach zawodników: ok false, diff1 = 1', () => {
  const r = validateResult(
    base({
      goals1: 3,
      goals2: 1,
      players1: [{ playerId: 'a', goals: 2 }],
      players2: [{ playerId: 'b', goals: 1 }],
    })
  );
  assert.equal(r.ok, false);
  assert.equal(r.diff1, 1);
  assert.equal(r.diff2, 0);
  assert.equal(r.winner, null);
  assert.ok(r.errors.some((e) => e.includes('Drużyna 1') && e.includes('brakuje 1 bramki')));
});

test('za dużo bramek względem zawodników: diff ujemny, błąd po polsku', () => {
  const r = validateResult(
    base({
      goals1: 1,
      goals2: 0,
      players1: [{ playerId: 'a', goals: 2 }],
    })
  );
  assert.equal(r.ok, false);
  assert.equal(r.diff1, -1);
  assert.ok(r.errors.some((e) => e.includes('za dużo')));
});

test('samobójcze drużyny 2 liczą się na korzyść drużyny 1 (błąd, gdy pominięte)', () => {
  const r = validateResult(
    base({
      goals1: 2,
      goals2: 0,
      players1: [{ playerId: 'a', goals: 1 }],
      own2: 0,
    })
  );
  assert.equal(r.ok, false);
  assert.equal(r.diff1, 1);
});

test('remis w grupie 1:1: ok, winner null', () => {
  const r = validateResult(
    base({
      goals1: 1,
      goals2: 1,
      players1: [{ playerId: 'a', goals: 1 }],
      players2: [{ playerId: 'b', goals: 1 }],
    })
  );
  assert.equal(r.ok, true);
  assert.equal(r.winner, null);
});

test('faza grupowa: karne są ignorowane', () => {
  const r = validateResult(
    base({
      goals1: 1,
      goals2: 1,
      players1: [{ playerId: 'a', goals: 1 }],
      players2: [{ playerId: 'b', goals: 1 }],
      pen1: 5,
      pen2: 5,
    })
  );
  assert.equal(r.ok, true);
  assert.equal(r.winner, null);
});

test('KO 1:1 bez karnych: błąd', () => {
  const r = validateResult(
    base({
      knockout: true,
      goals1: 1,
      goals2: 1,
      players1: [{ playerId: 'a', goals: 1 }],
      players2: [{ playerId: 'b', goals: 1 }],
    })
  );
  assert.equal(r.ok, false);
  assert.equal(r.winner, null);
  assert.ok(r.errors.length > 0);
});

test('KO 1:1 karne 4:3: winner 1', () => {
  const r = validateResult(
    base({
      knockout: true,
      goals1: 1,
      goals2: 1,
      players1: [{ playerId: 'a', goals: 1 }],
      players2: [{ playerId: 'b', goals: 1 }],
      pen1: 4,
      pen2: 3,
    })
  );
  assert.equal(r.ok, true);
  assert.equal(r.winner, 1);
});

test('KO remis z karnami 2:4: winner 2', () => {
  const r = validateResult(
    base({
      knockout: true,
      goals1: 0,
      goals2: 0,
      pen1: 2,
      pen2: 4,
    })
  );
  assert.equal(r.ok, true);
  assert.equal(r.winner, 2);
});

test('KO remis z równymi karnymi: błąd', () => {
  const r = validateResult(
    base({ knockout: true, goals1: 0, goals2: 0, pen1: 3, pen2: 3 })
  );
  assert.equal(r.ok, false);
  assert.equal(r.winner, null);
});

test('KO 2:1 z karnymi: błąd', () => {
  const r = validateResult(
    base({
      knockout: true,
      goals1: 2,
      goals2: 1,
      players1: [{ playerId: 'a', goals: 2 }],
      players2: [{ playerId: 'b', goals: 1 }],
      pen1: 4,
      pen2: 3,
    })
  );
  assert.equal(r.ok, false);
  assert.equal(r.winner, null);
});

test('KO 2:1 bez karnych: winner 1', () => {
  const r = validateResult(
    base({
      knockout: true,
      goals1: 2,
      goals2: 1,
      players1: [{ playerId: 'a', goals: 2 }],
      players2: [{ playerId: 'b', goals: 1 }],
    })
  );
  assert.equal(r.ok, true);
  assert.equal(r.winner, 1);
});

test('ujemne liczby bramek: błąd', () => {
  const r = validateResult(base({ goals1: -1, goals2: 0 }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('Wynik drużyny 1')));
});

test('ułamkowa liczba bramek: błąd', () => {
  const r = validateResult(base({ goals1: 1.5, goals2: 0 }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('Wynik drużyny 1')));
});

test('ujemne i ułamkowe bramki zawodnika: błąd', () => {
  const neg = validateResult(
    base({ goals1: 0, goals2: 0, players1: [{ playerId: 'a', goals: -1 }] })
  );
  assert.equal(neg.ok, false);
  const frac = validateResult(
    base({ goals1: 0, goals2: 0, players2: [{ playerId: 'b', goals: 0.5 }] })
  );
  assert.equal(frac.ok, false);
});

test('ujemne lub ułamkowe karne w KO: błąd', () => {
  const r = validateResult(
    base({ knockout: true, goals1: 0, goals2: 0, pen1: -1, pen2: 2 })
  );
  assert.equal(r.ok, false);
  const r2 = validateResult(
    base({ knockout: true, goals1: 0, goals2: 0, pen1: 1.5, pen2: 2 })
  );
  assert.equal(r2.ok, false);
});

test('brak samobójczych (undefined): błąd', () => {
  const r = validateResult({ goals1: 0, goals2: 0, players1: [], players2: [], knockout: false });
  assert.equal(r.ok, false);
});

test('zły typ argumentu rzuca Error', () => {
  assert.throws(() => validateResult(null), Error);
  assert.throws(() => validateResult('4:2'), Error);
});
