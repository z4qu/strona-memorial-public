'use strict';

// Moduł konfiguracji turnieju: podział na grupy, walidacja ustawień, poprawne kombinacje.
// Czyste funkcje: bez bazy, sieci, zegara systemowego i losowości.

const KO_SIZES = [2, 4, 8, 16];
const MAX_GROUPS = 8;

function isInt(v) {
  return typeof v === 'number' && Number.isInteger(v);
}

// Rozmiary grup: pierwsze N % G grup ma base+1 drużyn.
function splitTeams(teamsCount, groupsCount) {
  if (!isInt(teamsCount) || !isInt(groupsCount)) {
    throw new Error('splitTeams: liczba drużyn i grup musi być liczbą całkowitą');
  }
  if (groupsCount < 1) {
    throw new Error(`splitTeams: zła liczba grup (${groupsCount}), wymagane co najmniej 1`);
  }
  if (groupsCount > teamsCount) {
    throw new Error(`splitTeams: zła liczba grup (${groupsCount}) dla ${teamsCount} drużyn, grup nie może być więcej niż drużyn`);
  }
  const base = Math.floor(teamsCount / groupsCount);
  const extra = teamsCount % groupsCount;
  const sizes = [];
  for (let g = 0; g < groupsCount; g++) {
    sizes.push(g < extra ? base + 1 : base);
  }
  return sizes;
}

function validateConfig(cfg) {
  if (cfg === null || typeof cfg !== 'object') {
    throw new Error('validateConfig: argument musi być obiektem');
  }
  const { teamsCount, groupsCount, advancePerGroup, koSize } = cfg;
  const errors = [];
  const warnings = [];
  let groupSizes = [];

  if (!isInt(teamsCount) || teamsCount < 2) {
    errors.push('Liczba drużyn musi być liczbą całkowitą co najmniej 2.');
  }
  if (!isInt(groupsCount) || groupsCount < 1) {
    errors.push('Liczba grup musi być liczbą całkowitą co najmniej 1.');
  }

  const groupsOk = isInt(teamsCount) && teamsCount >= 2 && isInt(groupsCount) && groupsCount >= 1;
  if (groupsOk && groupsCount > teamsCount) {
    errors.push(`Liczba grup (${groupsCount}) nie może być większa niż liczba drużyn (${teamsCount}).`);
  } else if (groupsOk) {
    groupSizes = splitTeams(teamsCount, groupsCount);
    const smallest = Math.min(...groupSizes);
    if (smallest < 2) {
      errors.push(`Najmniejsza grupa ma ${smallest} drużynę, a musi mieć co najmniej 2.`);
    }
    if (isInt(advancePerGroup) && advancePerGroup >= 1 && advancePerGroup > smallest) {
      errors.push(`Liczba awansujących z grupy (${advancePerGroup}) nie może być większa niż najmniejsza grupa (${smallest} drużyn).`);
    }
  }

  if (!isInt(advancePerGroup) || advancePerGroup < 1) {
    errors.push('Liczba awansujących z grupy musi być liczbą całkowitą co najmniej 1.');
  }

  if (!KO_SIZES.includes(koSize)) {
    errors.push(`Rozmiar fazy pucharowej (${koSize}) musi wynosić 2, 4, 8 lub 16.`);
  }

  if (isInt(groupsCount) && isInt(advancePerGroup) && isInt(koSize) && groupsCount * advancePerGroup !== koSize) {
    errors.push(
      `Liczba awansujących (${groupsCount} grup × ${advancePerGroup} = ${groupsCount * advancePerGroup}) ` +
      `musi być równa rozmiarowi fazy pucharowej (${koSize}).`
    );
  }

  return { ok: errors.length === 0, errors, warnings, groupSizes, koSize };
}

// Lista poprawnych kombinacji: G = 1..8, K = 1..najmniejsza grupa, G*K w {2,4,8,16}, najmniejsza grupa >= 2.
function validCombinations(teamsCount) {
  if (!isInt(teamsCount)) {
    throw new Error('validCombinations: liczba drużyn musi być liczbą całkowitą');
  }
  const result = [];
  for (let G = 1; G <= MAX_GROUPS && G <= teamsCount; G++) {
    const groupSizes = splitTeams(teamsCount, G);
    const smallest = Math.min(...groupSizes);
    if (smallest < 2) continue;
    for (let K = 1; K <= smallest; K++) {
      const koSize = G * K;
      if (KO_SIZES.includes(koSize)) {
        result.push({ groupsCount: G, groupSizes, advancePerGroup: K, koSize });
      }
    }
  }
  result.sort((a, b) => a.groupsCount - b.groupsCount || a.advancePerGroup - b.advancePerGroup);
  return result;
}

module.exports = { splitTeams, validateConfig, validCombinations };
