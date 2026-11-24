'use strict';

// Tabela grupy z tie-breakerami UEFA. Czysta funkcja, bez bazy/sieci/czasu/losowości.

const cmpAsc = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function isCount(x) {
  return Number.isInteger(x) && x >= 0;
}

// Dzieli posortowaną listę na kolejne przedziały równych elementów (wg cmp === 0).
function groupRuns(sorted, cmp) {
  const runs = [];
  for (const x of sorted) {
    const last = runs[runs.length - 1];
    if (last && cmp(last[0], x) === 0) last.push(x);
    else runs.push([x]);
  }
  return runs;
}

function standings(teamIds, played, config, overrides) {
  if (!Array.isArray(teamIds)) throw new Error('standings: teamIds musi być tablicą');
  if (!Array.isArray(played)) throw new Error('standings: played musi być tablicą');
  if (!config || typeof config !== 'object') throw new Error('standings: config musi być obiektem');
  for (const k of ['pointsWin', 'pointsDraw', 'pointsLoss']) {
    if (!Number.isFinite(config[k])) throw new Error(`standings: config.${k} musi być liczbą`);
  }
  if (overrides != null && !Array.isArray(overrides)) {
    throw new Error('standings: overrides musi być tablicą lub undefined');
  }
  const orders = overrides || [];

  const ids = new Set(teamIds);
  if (ids.size !== teamIds.length) throw new Error('standings: powtórzone teamId');

  const pointsOf = (f, a) => (f > a ? config.pointsWin : f < a ? config.pointsLoss : config.pointsDraw);

  // (1) pełna tabela
  const stats = new Map();
  for (const id of teamIds) {
    stats.set(id, { teamId: id, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, gd: 0, points: 0 });
  }
  for (const m of played) {
    if (!m || !ids.has(m.team1) || !ids.has(m.team2) || m.team1 === m.team2) {
      throw new Error('standings: mecz z drużyną spoza grupy lub z tą samą drużyną dwa razy');
    }
    if (!isCount(m.goals1) || !isCount(m.goals2)) {
      throw new Error('standings: bramki muszą być nieujemnymi liczbami całkowitymi');
    }
    const sides = [
      [m.team1, m.goals1, m.goals2],
      [m.team2, m.goals2, m.goals1],
    ];
    for (const [id, f, a] of sides) {
      const s = stats.get(id);
      s.played++;
      s.gf += f;
      s.ga += a;
      s.points += pointsOf(f, a);
      if (f > a) s.wins++;
      else if (f < a) s.losses++;
      else s.draws++;
    }
  }
  for (const s of stats.values()) s.gd = s.gf - s.ga;

  // mini-tabela tylko z meczów między drużynami z `members`
  function miniOf(members) {
    const set = new Set(members);
    const mini = new Map(members.map((id) => [id, { points: 0, gd: 0, gf: 0 }]));
    for (const m of played) {
      if (!set.has(m.team1) || !set.has(m.team2)) continue;
      const sides = [
        [m.team1, m.goals1, m.goals2],
        [m.team2, m.goals2, m.goals1],
      ];
      for (const [id, f, a] of sides) {
        const s = mini.get(id);
        s.points += pointsOf(f, a);
        s.gf += f;
        s.gd += f - a;
      }
    }
    return mini;
  }

  const byMini = (mini) => (x, y) => {
    const a = mini.get(x);
    const b = mini.get(y);
    return (b.points - a.points) || (b.gd - a.gd) || (b.gf - a.gf);
  };
  const byOverall = (x, y) => {
    const a = stats.get(x);
    const b = stats.get(y);
    return (b.gd - a.gd) || (b.gf - a.gf);
  };

  // (3) rekurencyjne rozstrzyganie remisu; zwraca segmenty (grupy kolejnych drużyn,
  // segment o długości >1 to nierozstrzygnięty remis)
  function rankTied(members) {
    const mini = miniOf(members);
    const sorted = [...members].sort(byMini(mini));
    const runs = groupRuns(sorted, byMini(mini));
    if (runs.length > 1) {
      return runs.flatMap((run) => (run.length > 1 ? rankTied(run) : [run]));
    }
    // mini-tabela nic nie rozdzieliła -> różnica bramek i bramki w całej tabeli
    const overall = [...members].sort(byOverall);
    return groupRuns(overall, byOverall);
  }

  // (1)-(2) grupy po punktach
  const base = [...teamIds].sort(cmpAsc);
  const byPoints = (x, y) => stats.get(y).points - stats.get(x).points;
  const pointRuns = groupRuns([...base].sort(byPoints), byPoints);
  const segments = pointRuns.flatMap((run) => (run.length > 1 ? rankTied(run) : [run]));

  // (4) overrides i nierozstrzygnięte remisy; (5) pozycje
  const needsDecision = [];
  const rows = [];
  for (const seg of segments) {
    let order = seg;
    let tied = false;
    if (seg.length > 1) {
      const hit = orders.find((o) => Array.isArray(o)
        && o.length === seg.length
        && new Set(o).size === seg.length
        && o.every((id) => seg.includes(id)));
      if (hit) {
        order = hit;
      } else {
        order = [...seg].sort(cmpAsc);
        needsDecision.push(order);
        tied = true;
      }
    }
    for (const id of order) {
      rows.push({ ...stats.get(id), position: rows.length + 1, tied });
    }
  }

  return { rows, needsDecision };
}

module.exports = { standings };
