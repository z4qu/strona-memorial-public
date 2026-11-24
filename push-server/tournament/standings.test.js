'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { standings } = require('./standings');

const cfg = { pointsWin: 3, pointsDraw: 1, pointsLoss: 0 };
const m = (team1, team2, goals1, goals2) => ({ team1, team2, goals1, goals2 });
const order = (r) => r.rows.map((x) => x.teamId);
const positions = (r) => r.rows.map((x) => x.position);
const tiedFlags = (r) => r.rows.map((x) => x.tied);

test('brak meczów: wszystkie drużyny równe, needsDecision = jeden zbiór', () => {
  const r = standings([1, 2, 3, 4], [], cfg);
  assert.deepEqual(order(r), [1, 2, 3, 4]);
  assert.deepEqual(positions(r), [1, 2, 3, 4]);
  assert.deepEqual(tiedFlags(r), [true, true, true, true]);
  assert.deepEqual(r.needsDecision, [[1, 2, 3, 4]]);
  for (const row of r.rows) {
    assert.deepEqual(
      [row.played, row.wins, row.draws, row.losses, row.gf, row.ga, row.gd, row.points],
      [0, 0, 0, 0, 0, 0, 0, 0],
    );
  }
});

test('overrides ustala kolejność remisu wszystkich i zeruje tied', () => {
  const r = standings([1, 2, 3, 4], [], cfg, [[3, 1, 4, 2]]);
  assert.deepEqual(order(r), [3, 1, 4, 2]);
  assert.deepEqual(tiedFlags(r), [false, false, false, false]);
  assert.deepEqual(r.needsDecision, []);
});

test('overrides o innym zbiorze jest ignorowany', () => {
  const r = standings([1, 2, 3, 4], [], cfg, [[1, 2]]);
  assert.deepEqual(r.needsDecision, [[1, 2, 3, 4]]);
  assert.deepEqual(tiedFlags(r), [true, true, true, true]);
});

test('jedna drużyna -> pozycja 1', () => {
  const r = standings([7], [], cfg);
  assert.deepEqual(r.rows, [{ teamId: 7, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, gd: 0, points: 0, position: 1, tied: false }]);
  assert.deepEqual(r.needsDecision, []);
});

test('zwykła tabela 4 drużyn (ręcznie policzona)', () => {
  // 1-2 2:0, 1-3 1:1, 1-4 3:0, 2-3 2:1, 2-4 0:1, 3-4 0:2
  // pkt: 1=7 (2W 1D), 4=6 (2W 1L), 2=3 (1W 2L), 3=1 (1D 2L)
  const played = [m(1, 2, 2, 0), m(1, 3, 1, 1), m(1, 4, 3, 0), m(2, 3, 2, 1), m(2, 4, 0, 1), m(3, 4, 0, 2)];
  const r = standings([1, 2, 3, 4], played, cfg);
  assert.deepEqual(order(r), [1, 4, 2, 3]);
  assert.deepEqual(positions(r), [1, 2, 3, 4]);
  assert.deepEqual(r.needsDecision, []);
  assert.deepEqual(r.rows[0], { teamId: 1, played: 3, wins: 2, draws: 1, losses: 0, gf: 6, ga: 1, gd: 5, points: 7, position: 1, tied: false });
  assert.deepEqual(r.rows[1], { teamId: 4, played: 3, wins: 2, draws: 0, losses: 1, gf: 3, ga: 3, gd: 0, points: 6, position: 2, tied: false });
  assert.deepEqual(r.rows[2], { teamId: 2, played: 3, wins: 1, draws: 0, losses: 2, gf: 2, ga: 4, gd: -2, points: 3, position: 3, tied: false });
  assert.deepEqual(r.rows[3], { teamId: 3, played: 3, wins: 0, draws: 1, losses: 2, gf: 2, ga: 5, gd: -3, points: 1, position: 4, tied: false });
});

test('remis 2 drużyn rozstrzygnięty meczem bezpośrednim (mimo lepszej różnicy ogółem u przegranej)', () => {
  // 1 i 2 mają po 4 pkt. Mecz 1-2 wygrał 1 (1:0), ale 2 ma lepszy bilans ogółem (+1 vs 0).
  const played = [
    m(1, 2, 1, 0),
    m(1, 3, 0, 0),
    m(1, 4, 0, 1),
    m(2, 3, 2, 0),
    m(2, 4, 0, 0),
    m(3, 4, 0, 2),
  ];
  const r = standings([1, 2, 3, 4], played, cfg);
  assert.deepEqual(order(r), [4, 1, 2, 3]);
  assert.deepEqual(tiedFlags(r), [false, false, false, false]);
  assert.deepEqual(r.needsDecision, []);
});

test('remis 3 rozstrzygnięty mini-tabelą (cykl 1>2>3>1, każda 3 pkt)', () => {
  // 1-2 2:0, 2-3 5:0, 3-1 1:0 (wygrywa 3)
  // mini gd: 2=+5, 1=+1 (2:0, 0:1), 3=-4 (0:5, 1:0)
  const played = [m(1, 2, 2, 0), m(2, 3, 5, 0), m(1, 3, 0, 1)];
  const r = standings([1, 2, 3], played, cfg);
  assert.deepEqual(r.rows.map((x) => x.points), [3, 3, 3]);
  assert.deepEqual(order(r), [2, 1, 3]);
  assert.deepEqual(tiedFlags(r), [false, false, false]);
  assert.deepEqual(r.needsDecision, []);
});

test('remis 3: mini-tabela wydziela jedną drużynę, dwie pozostałe liczone ponownie', () => {
  // Pkt: 1=6, 2=6, 3=6, 4=0. Mini (1,2,3): pkt 3 każda, gd 0 każda, gf: 1=1, 2=2, 3=2.
  // -> podgrupa {2,3} (gf 2) przed {1} (gf 1). Ponownie dla {2,3}: bezpośredni mecz 2:1 -> 2 przed 3.
  const played = [
    m(1, 2, 1, 0),
    m(2, 3, 2, 1),
    m(1, 3, 0, 1),
    m(1, 4, 1, 0),
    m(2, 4, 1, 0),
    m(3, 4, 1, 0),
  ];
  const r = standings([1, 2, 3, 4], played, cfg);
  assert.deepEqual(order(r), [2, 3, 1, 4]);
  assert.deepEqual(positions(r), [1, 2, 3, 4]);
  assert.deepEqual(tiedFlags(r), [false, false, false, false]);
  assert.deepEqual(r.needsDecision, []);
  assert.deepEqual(r.rows[0], { teamId: 2, played: 3, wins: 2, draws: 0, losses: 1, gf: 3, ga: 2, gd: 1, points: 6, position: 1, tied: false });
  assert.deepEqual(r.rows[3], { teamId: 4, played: 3, wins: 0, draws: 0, losses: 3, gf: 0, ga: 3, gd: -3, points: 0, position: 4, tied: false });
});

test('mini-tabela nic nie rozdziela -> różnica bramek ogółem decyduje', () => {
  // Pkt: 3=6, 1=4, 2=4, 4=3. Mini (1,2): remis 1:1 -> pkt 1/1, gd 0/0, gf 1/1.
  // Ogółem gd: 2=+3 (gf 5), 1=+1 (gf 3) -> 2 przed 1.
  const played = [
    m(1, 2, 1, 1),
    m(1, 3, 2, 0),
    m(1, 4, 0, 1),
    m(2, 3, 0, 1),
    m(2, 4, 4, 0),
    m(3, 4, 2, 1),
  ];
  const r = standings([1, 2, 3, 4], played, cfg);
  assert.deepEqual(order(r), [3, 2, 1, 4]);
  assert.deepEqual(tiedFlags(r), [false, false, false, false]);
  assert.deepEqual(r.needsDecision, []);
});

test('nierozstrzygnięty podzbiór: needsDecision, a pozostała drużyna wyżej', () => {
  // 3 wygrywa z 1 i 2 (1:0 każdy). 1 i 2 nie grały ze sobą: mini bez meczów, gd ogółem równe (-1).
  const played = [m(1, 3, 0, 1), m(2, 3, 0, 1)];
  const r = standings([1, 2, 3], played, cfg);
  assert.deepEqual(order(r), [3, 1, 2]);
  assert.deepEqual(positions(r), [1, 2, 3]);
  assert.deepEqual(tiedFlags(r), [false, true, true]);
  assert.deepEqual(r.needsDecision, [[1, 2]]);
});

test('overrides rozstrzyga nierozstrzygnięty podzbiór i zeruje tied', () => {
  const played = [m(1, 3, 0, 1), m(2, 3, 0, 1)];
  const r = standings([1, 2, 3], played, cfg, [[2, 1]]);
  assert.deepEqual(order(r), [3, 2, 1]);
  assert.deepEqual(tiedFlags(r), [false, false, false]);
  assert.deepEqual(r.needsDecision, []);
});

test('wynik nie zależy od kolejności meczów i nie mutuje wejścia', () => {
  const played = [m(1, 2, 2, 0), m(1, 3, 1, 1), m(2, 3, 2, 1)];
  const copy = JSON.parse(JSON.stringify(played));
  const a = standings([3, 2, 1], played, cfg);
  const b = standings([1, 2, 3], [...played].reverse(), cfg);
  assert.deepEqual(a, b);
  assert.deepEqual(played, copy);
});

test('błędy programisty rzucają Error', () => {
  assert.throws(() => standings('1,2', [], cfg), Error);
  assert.throws(() => standings([1, 2], [m(1, 9, 1, 0)], cfg), Error);
  assert.throws(() => standings([1, 2], [m(1, 1, 1, 0)], cfg), Error);
  assert.throws(() => standings([1, 2], [m(1, 2, -1, 0)], cfg), Error);
  assert.throws(() => standings([1, 2], [], { pointsWin: 3 }), Error);
});
