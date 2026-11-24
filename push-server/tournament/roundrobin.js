'use strict';

// Metoda kołowa (circle method). Czysta funkcja, deterministyczna, bez losowości.

function roundRobin(teamIds) {
  if (!Array.isArray(teamIds)) {
    throw new Error('roundRobin: argument musi być tablicą id drużyn');
  }
  if (teamIds.some((t) => t === null || t === undefined)) {
    throw new Error('roundRobin: id drużyny nie może być pusty');
  }
  const n = teamIds.length;
  if (n < 2) return [];

  // Nieparzysta liczba drużyn: dokładamy "pauzę" (null), która nie generuje meczu.
  const arr = n % 2 === 1 ? [...teamIds, null] : [...teamIds];
  const m = arr.length;
  const rounds = [];

  for (let r = 0; r < m - 1; r++) {
    const round = [];
    for (let i = 0; i < m / 2; i++) {
      const a = arr[i];
      const b = arr[m - 1 - i];
      if (a !== null && b !== null) round.push([a, b]);
    }
    rounds.push(round);
    // Pierwszy element stoi w miejscu, reszta obraca się o jedno miejsce.
    const last = arr.pop();
    arr.splice(1, 0, last);
  }

  return rounds;
}

// Spłaszcza rundy do kolejności grania. Pierwszy mecz każdej rundy (po pierwszej)
// jest wybierany jako pierwszy mecz rozłączny z ostatnim meczem poprzedniej rundy.
// Pozostałe mecze rundy zachowują kolejność. Zestaw par się nie zmienia.
function flatten(rounds) {
  if (!Array.isArray(rounds)) {
    throw new Error('flatten: argument musi być tablicą rund');
  }

  const out = [];
  let prevLast = null;

  for (const round of rounds) {
    const list = round.map((p) => [p[0], p[1]]);

    if (prevLast) {
      const idx = list.findIndex(
        ([a, b]) => a !== prevLast[0] && a !== prevLast[1] && b !== prevLast[0] && b !== prevLast[1]
      );
      if (idx > 0) {
        const [match] = list.splice(idx, 1);
        list.unshift(match);
      }
    }

    for (const match of list) out.push(match);
    if (list.length > 0) prevLast = list[list.length - 1];
  }

  return out;
}

module.exports = { roundRobin, flatten };
