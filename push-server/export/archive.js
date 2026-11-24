'use strict';

// Czysta funkcja budujaca archiwum zakonczonego turnieju (schemaVersion 2).
// Bez bazy, sieci, czasu i losowosci. Do wyniku kopiowane sa wylacznie
// wymienione pola (bez danych kontaktowych i platniczych).

const SCHEMA_VERSION = 2;
const STAGE_ORDER = ['R16', 'QF', 'SF', 'THIRD', 'FINAL'];
const KO_LABELS = {
  R16: '1/8 finału',
  QF: '1/4 finału',
  SF: 'Półfinał',
  THIRD: 'Mecz o 3. miejsce',
  FINAL: 'Finał',
};
const SCORER_STAGES = ['GROUP', 'R16', 'QF', 'SF', 'THIRD', 'FINAL'];
const POINTS_WIN = 3;
const POINTS_DRAW = 1;
const POINTS_LOSS = 0;

function arr(value) {
  return Array.isArray(value) ? value : [];
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

// 'YYYY-MM-DDTHH:MM' -> 'HH:MM'
function hhmmOf(start) {
  return String(start).slice(11, 16);
}

// Dodaje minuty do 'HH:MM' (zawijanie w obrebie doby).
function addMinutesHHMM(hhmm, minutes) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + m + Number(minutes || 0);
  const t = ((total % 1440) + 1440) % 1440;
  return pad2(Math.floor(t / 60)) + ':' + pad2(t % 60);
}

function timeRange(start, durationMin) {
  const from = hhmmOf(start);
  return from + '–' + addMinutesHHMM(from, durationMin);
}

function pointsFor(goals1, goals2) {
  if (goals1 > goals2) return [POINTS_WIN, POINTS_LOSS];
  if (goals1 < goals2) return [POINTS_LOSS, POINTS_WIN];
  return [POINTS_DRAW, POINTS_DRAW];
}

// Strona wygrywajaca mecz: 1, 2 lub null (brak rozstrzygniecia).
function winnerSide(m) {
  if (m.winnerId != null) {
    if (m.winnerId === m.team1Id) return 1;
    if (m.winnerId === m.team2Id) return 2;
  }
  if (m.goals1 !== m.goals2) return m.goals1 > m.goals2 ? 1 : 2;
  if (Number.isInteger(m.pen1) && Number.isInteger(m.pen2) && m.pen1 !== m.pen2) {
    return m.pen1 > m.pen2 ? 1 : 2;
  }
  return null;
}

function nameOf(m, side) {
  return side === 1 ? m.team1Name : m.team2Name;
}

function byStartThenCode(a, b) {
  if (a.start !== b.start) return a.start < b.start ? -1 : 1;
  if (a.code === b.code) return 0;
  return a.code < b.code ? -1 : 1;
}

function groupMatchLine(m) {
  const [points1, points2] = pointsFor(m.goals1, m.goals2);
  return {
    time: timeRange(m.start, m.durationMin),
    id: m.code,
    team1: m.team1Name,
    goals1: m.goals1,
    goals2: m.goals2,
    team2: m.team2Name,
    points1,
    points2,
  };
}

function koMatchLine(m) {
  const side = winnerSide(m);
  return {
    time: timeRange(m.start, m.durationMin),
    id: m.code,
    team1: m.team1Name,
    goals1: m.goals1,
    goals2: m.goals2,
    team2: m.team2Name,
    penalties1: m.pen1 === undefined ? null : m.pen1,
    penalties2: m.pen2 === undefined ? null : m.pen2,
    winner: side ? nameOf(m, side) : null,
  };
}

function standingLine(row) {
  return {
    position: row.position,
    team: row.teamName,
    matches: row.played,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    goalsFor: row.gf,
    goalsAgainst: row.ga,
    balance: row.gd,
    points: row.points,
  };
}

function buildArchive(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('buildArchive: brak danych wejściowych');
  }
  const tournament = input.tournament || {};
  const teams = arr(input.teams);
  const players = arr(input.players);
  const groups = arr(input.groups);
  const matches = arr(input.matches);
  const results = input.results || {};
  const scorers = arr(input.scorers);

  const approved = matches.filter((m) => m.approved === true);
  const approvedByStage = (stage) =>
    approved.filter((m) => m.stage === stage).sort(byStartThenCode);

  // Sumy bramek zawodnikow ze zatwierdzonych meczow.
  const playerGoals = new Map();
  for (const m of approved) {
    const r = results[m.code];
    if (!r || !Array.isArray(r.players)) continue;
    for (const pl of r.players) {
      const prev = playerGoals.get(pl.playerId) || 0;
      playerGoals.set(pl.playerId, prev + Number(pl.goals || 0));
    }
  }

  // Podsumowanie.
  const finalMatch = approvedByStage('FINAL')[0] || null;
  const thirdMatch = approvedByStage('THIRD')[0] || null;
  const finalSide = finalMatch ? winnerSide(finalMatch) : null;
  const thirdSide = thirdMatch ? winnerSide(thirdMatch) : null;
  const champion = finalSide ? nameOf(finalMatch, finalSide) : null;
  const runnerUp = finalSide ? nameOf(finalMatch, 3 - finalSide) : null;
  const thirdPlace = thirdSide ? nameOf(thirdMatch, thirdSide) : null;

  // Korona strzelcow: sortowanie malejaco, remis = ta sama pozycja (1,1,3).
  const sortedScorers = scorers.slice().sort((a, b) => b.total - a.total);
  const scorersOut = [];
  let lastTotal = null;
  let lastPosition = 0;
  sortedScorers.forEach((s, i) => {
    if (s.total !== lastTotal) {
      lastPosition = i + 1;
      lastTotal = s.total;
    }
    const byStage = {};
    for (const st of SCORER_STAGES) {
      byStage[st] = (s.byStage && s.byStage[st]) || 0;
    }
    scorersOut.push({
      position: lastPosition,
      name: s.name,
      team: s.teamName,
      total: s.total,
      byStage,
    });
  });
  const topScorer = scorersOut.length
    ? { name: scorersOut[0].name, team: scorersOut[0].team, goals: scorersOut[0].total }
    : null;

  // Ranking koncowy.
  const generalRanking = [];
  if (finalMatch && finalSide) {
    generalRanking.push(
      { place: 1, team: champion, label: 'Mistrz' },
      { place: 2, team: runnerUp, label: 'Wicemistrz' }
    );
    if (thirdMatch && thirdSide) {
      generalRanking.push(
        { place: 3, team: thirdPlace, label: 'Trzecie miejsce' },
        { place: 4, team: nameOf(thirdMatch, 3 - thirdSide), label: 'Czwarte miejsce' }
      );
    } else {
      for (const sf of approvedByStage('SF')) {
        const side = winnerSide(sf);
        if (!side) continue;
        generalRanking.push({ place: 3, team: nameOf(sf, 3 - side), label: 'Półfinalista' });
      }
    }
  }

  const knockout = STAGE_ORDER.map((stage) => {
    const ms = approvedByStage(stage);
    return ms.length ? { stage, label: KO_LABELS[stage], matches: ms.map(koMatchLine) } : null;
  }).filter(Boolean);

  const groupsOut = groups.map((g) => ({
    name: g.name,
    matches: approved
      .filter((m) => m.stage === 'GROUP' && m.groupName === g.name)
      .sort(byStartThenCode)
      .map(groupMatchLine),
    standings: arr(g.standings)
      .slice()
      .sort((a, b) => a.position - b.position)
      .map(standingLine),
  }));

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: input.generatedAt,
    edition: {
      year: tournament.year,
      name: tournament.name,
      date: tournament.eventDate,
      location: tournament.location,
    },
    summary: {
      teamCount: teams.length,
      matchCount: approved.length,
      goalCount: approved.reduce((sum, m) => sum + m.goals1 + m.goals2, 0),
      champion,
      runnerUp,
      thirdPlace,
      topScorer,
    },
    parsed: {
      groups: groupsOut,
      knockout,
      generalRanking,
      scorers: scorersOut,
      teams: teams.map((t, i) => ({ position: i + 1, name: t.name })),
      lineups: teams.map((t) => ({
        name: t.name,
        players: players
          .filter((p) => p.teamId === t.id)
          .map((p) => ({ name: p.name, goals: playerGoals.get(p.id) || 0 })),
      })),
    },
  };
}

module.exports = { buildArchive };
