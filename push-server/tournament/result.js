'use strict';

// Walidacja wyniku meczu: bramki zawodników + samobójcze = wynik drużyny.
// Czysta funkcja. Dane użytkownika -> { ok:false, errors }, nie wyjątek.

function isNonNegInt(x) {
  return Number.isInteger(x) && x >= 0;
}

function fmt(x) {
  return x === undefined || x === null ? 'brak' : String(x);
}

function plural(n) {
  return n === 1 ? 'bramki' : 'bramek';
}

function sumPlayers(list, label, errors) {
  if (!Array.isArray(list)) {
    errors.push(`${label}: lista zawodników musi być tablicą`);
    return null;
  }
  let sum = 0;
  let ok = true;
  list.forEach((p, i) => {
    const g = p ? p.goals : undefined;
    if (!isNonNegInt(g)) {
      const who = p && p.playerId !== undefined && p.playerId !== null ? p.playerId : `nr ${i + 1}`;
      errors.push(`${label}: liczba bramek zawodnika ${who} musi być nieujemną liczbą całkowitą (podano: ${fmt(g)})`);
      ok = false;
    } else {
      sum += g;
    }
  });
  return ok ? sum : null;
}

function validateResult(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('validateResult: argument musi być obiektem');
  }

  const { goals1, goals2, players1, players2, own1, own2, knockout, pen1, pen2 } = input;
  const errors = [];

  const check = (v, label) => {
    if (!isNonNegInt(v)) {
      errors.push(`${label} musi być nieujemną liczbą całkowitą (podano: ${fmt(v)})`);
    }
  };
  check(goals1, 'Wynik drużyny 1');
  check(goals2, 'Wynik drużyny 2');
  check(own1, 'Samobójcze drużyny 1');
  check(own2, 'Samobójcze drużyny 2');

  const sum1 = sumPlayers(players1, 'Drużyna 1', errors);
  const sum2 = sumPlayers(players2, 'Drużyna 2', errors);

  let diff1 = null;
  let diff2 = null;

  // Drużyna 1 = bramki jej zawodników + samobójcze drużyny 2 (na korzyść drużyny 1).
  if (sum1 !== null && isNonNegInt(goals1) && isNonNegInt(own2)) {
    diff1 = goals1 - (sum1 + own2);
    if (diff1 > 0) {
      errors.push(
        `Drużyna 1: brakuje ${diff1} ${plural(diff1)} do wyniku ${goals1} (zawodnicy: ${sum1}, samobójcze drużyny 2: ${own2})`
      );
    } else if (diff1 < 0) {
      errors.push(
        `Drużyna 1: o ${-diff1} ${plural(-diff1)} za dużo względem wyniku ${goals1} (zawodnicy: ${sum1}, samobójcze drużyny 2: ${own2})`
      );
    }
  }

  // Drużyna 2 = bramki jej zawodników + samobójcze drużyny 1.
  if (sum2 !== null && isNonNegInt(goals2) && isNonNegInt(own1)) {
    diff2 = goals2 - (sum2 + own1);
    if (diff2 > 0) {
      errors.push(
        `Drużyna 2: brakuje ${diff2} ${plural(diff2)} do wyniku ${goals2} (zawodnicy: ${sum2}, samobójcze drużyny 1: ${own1})`
      );
    } else if (diff2 < 0) {
      errors.push(
        `Drużyna 2: o ${-diff2} ${plural(-diff2)} za dużo względem wyniku ${goals2} (zawodnicy: ${sum2}, samobójcze drużyny 1: ${own1})`
      );
    }
  }

  let winner = null;
  const bothGoals = isNonNegInt(goals1) && isNonNegInt(goals2);

  if (bothGoals) {
    if (goals1 !== goals2) {
      winner = goals1 > goals2 ? 1 : 2;
    }

    if (knockout) {
      if (goals1 === goals2) {
        // Remis w KO: wymagane karne, różne od siebie.
        check(pen1, 'Karne drużyny 1');
        check(pen2, 'Karne drużyny 2');
        if (isNonNegInt(pen1) && isNonNegInt(pen2)) {
          if (pen1 === pen2) {
            errors.push(`Rzuty karne nie mogą zakończyć się remisem (${pen1}:${pen2})`);
          } else {
            winner = pen1 > pen2 ? 1 : 2;
          }
        }
      } else if ((pen1 !== undefined && pen1 !== null) || (pen2 !== undefined && pen2 !== null)) {
        errors.push('Mecz pucharowy zakończony bez remisu nie może mieć rzutów karnych (pola karnych muszą być puste)');
      }
    }
    // Faza grupowa: pen1/pen2 są ignorowane.
  }

  if (errors.length > 0) winner = null;

  return {
    ok: errors.length === 0,
    errors,
    winner,
    diff1,
    diff2,
  };
}

module.exports = { validateResult };
