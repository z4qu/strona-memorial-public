'use strict';

// Faza pucharowa (drabinka). Czyste funkcje: bez bazy, sieci, czasu i losowości.

const PLACE_RE = /^([A-Z]+)(\d+)$/;
const STAGE_ORDER = ['R16', 'QF', 'SF', 'FINAL'];

function parsePlace(code) {
  if (typeof code !== 'string') return null;
  const m = PLACE_RE.exec(code);
  if (!m) return null;
  return { group: m[1], num: Number(m[2]) };
}

// Etapy dla liczby par p w pierwszej rundzie: p=8→R16..FINAL, p=4→QF..FINAL, p=2→SF,FINAL, p=1→FINAL.
function stagesForPairs(p) {
  if (!Number.isInteger(p) || p < 1 || (p & (p - 1)) !== 0 || p > 8) {
    throw new Error(`Nieobsługiwana liczba par w pierwszej rundzie: ${p} (dozwolone: 1, 2, 4, 8).`);
  }
  const levels = Math.log2(p);
  return STAGE_ORDER.slice(STAGE_ORDER.length - 1 - levels);
}

function matchId(stage, k) {
  if (stage === 'FINAL') return 'FINAL';
  if (stage === 'R16') return `R16-${k}`;
  return `${stage}${k}`;
}

function hasOwn(obj, key) {
  return obj !== null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
}

function qualifiedPlaces(groupNames, advancePerGroup) {
  if (!Array.isArray(groupNames)) throw new Error('qualifiedPlaces: groupNames musi być tablicą');
  if (!Number.isInteger(advancePerGroup) || advancePerGroup < 1) {
    throw new Error('qualifiedPlaces: advancePerGroup musi być liczbą całkowitą >= 1');
  }
  const out = [];
  for (const g of groupNames) {
    if (typeof g !== 'string' || !/^[A-Z]+$/.test(g)) {
      throw new Error(`qualifiedPlaces: nieprawidłowa nazwa grupy: ${g}`);
    }
    for (let k = 1; k <= advancePerGroup; k++) out.push(`${g}${k}`);
  }
  return out;
}

function validateFirstRound(pairs, qualified) {
  if (!Array.isArray(qualified)) throw new Error('validateFirstRound: qualified musi być tablicą');
  if (!Array.isArray(pairs)) {
    return { ok: false, errors: ['Brak listy par pierwszej rundy.'], warnings: [] };
  }

  const errors = [];
  const warnings = [];
  const qset = new Set(qualified);
  const expected = qualified.length / 2;
  if (pairs.length !== expected) {
    errors.push(`Liczba par musi wynosić ${expected} (awansujących miejsc: ${qualified.length}), podano ${pairs.length}.`);
  }

  const counts = new Map();
  pairs.forEach((pair, idx) => {
    const n = idx + 1;
    if (!Array.isArray(pair) || pair.length !== 2) {
      errors.push(`Para ${n}: wymagane dokładnie dwa miejsca.`);
      return;
    }
    const [a, b] = pair;
    for (const place of [a, b]) {
      if (!qset.has(place)) {
        errors.push(`Para ${n}: miejsce „${place}” nie jest na liście awansujących.`);
      }
      counts.set(place, (counts.get(place) || 0) + 1);
    }
    if (a === b) {
      errors.push(`Para ${n}: to samo miejsce „${a}” po obu stronach.`);
      return;
    }
    const pa = parsePlace(a);
    const pb = parsePlace(b);
    if (pa && pb && pa.group === pb.group) {
      warnings.push(`Para ${n}: ${a} i ${b} są z tej samej grupy`);
    }
  });

  for (const [place, count] of counts) {
    if (count > 1 && qset.has(place)) {
      errors.push(`Miejsce „${place}” występuje więcej niż raz.`);
    }
  }

  const missing = qualified.filter((p) => !counts.has(p));
  if (missing.length > 0) {
    errors.push(`Brakuje miejsc w pierwszej rundzie: ${missing.join(', ')}.`);
  }

  return { ok: errors.length === 0, errors, warnings };
}

function buildBracket(pairs, { thirdPlace = false } = {}) {
  if (!Array.isArray(pairs)) throw new Error('buildBracket: pairs musi być tablicą');
  const stages = stagesForPairs(pairs.length);
  const matches = [];
  let prevIds = [];

  stages.forEach((stage, r) => {
    const count = pairs.length / 2 ** r;
    const ids = [];

    if (stage === 'FINAL' && thirdPlace && pairs.length >= 2) {
      matches.push({
        id: 'THIRD',
        stage: 'THIRD',
        pairNo: 1,
        src1: `L:${prevIds[0]}`,
        src2: `L:${prevIds[1]}`,
      });
    }

    for (let k = 1; k <= count; k++) {
      const id = matchId(stage, k);
      let src1;
      let src2;
      if (r === 0) {
        const pair = pairs[k - 1];
        if (!Array.isArray(pair) || pair.length !== 2) {
          throw new Error(`buildBracket: pair ${k} musi mieć dokładnie dwa miejsca`);
        }
        [src1, src2] = pair;
      } else {
        src1 = `W:${prevIds[2 * k - 2]}`;
        src2 = `W:${prevIds[2 * k - 1]}`;
      }
      ids.push(id);
      matches.push({ id, stage, pairNo: k, src1, src2 });
    }

    prevIds = ids;
  });

  return matches;
}

function resolve(bracket, placeToTeam = {}, results = {}) {
  if (!Array.isArray(bracket)) throw new Error('resolve: bracket musi być tablicą');

  const teamOf = (src) => {
    if (typeof src !== 'string') return null;
    if (src.startsWith('W:') || src.startsWith('L:')) {
      const matchKey = src.slice(2);
      const r = hasOwn(results, matchKey) ? results[matchKey] : null;
      if (!r) return null;
      const team = src[0] === 'W' ? r.winnerId : r.loserId;
      return team ?? null;
    }
    return hasOwn(placeToTeam, src) ? placeToTeam[src] ?? null : null;
  };

  return bracket.map((m) => ({
    ...m,
    team1Id: teamOf(m.src1),
    team2Id: teamOf(m.src2),
  }));
}

function earliestSameGroupMeeting(pairs) {
  if (!Array.isArray(pairs)) throw new Error('earliestSameGroupMeeting: pairs musi być tablicą');
  if (pairs.length === 0) return { meetings: [], earliest: null };

  const stages = stagesForPairs(pairs.length);

  // miejsce -> indeks meczu pierwszej rundy, w którym występuje
  const where = new Map();
  pairs.forEach((pair, i) => {
    if (!Array.isArray(pair)) return;
    for (const place of pair) {
      if (parsePlace(place) && !where.has(place)) where.set(place, i);
    }
  });

  const places = [...where.keys()];
  const meetings = [];
  let minLevel = Infinity;

  for (let x = 0; x < places.length; x++) {
    for (let y = x + 1; y < places.length; y++) {
      const a = places[x];
      const b = places[y];
      if (parsePlace(a).group !== parsePlace(b).group) continue;

      const i = where.get(a);
      const j = where.get(b);
      let k = 0;
      if (i !== j) {
        k = 1;
        while (Math.floor(i / 2 ** k) !== Math.floor(j / 2 ** k)) k++;
      }
      meetings.push({ a, b, stage: stages[k] });
      minLevel = Math.min(minLevel, k);
    }
  }

  return {
    meetings,
    earliest: minLevel === Infinity ? null : stages[minLevel],
  };
}

module.exports = {
  qualifiedPlaces,
  validateFirstRound,
  buildBracket,
  resolve,
  earliestSameGroupMeeting,
};
