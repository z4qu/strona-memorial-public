'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildArchive } = require('./archive.js');

const NAME = {
  t1: 'Alpha', t2: 'Beta', t3: 'Gamma', t4: 'Delta',
  t5: 'Epsilon', t6: 'Zeta', t7: 'Eta', t8: 'Theta',
};

// Mecz z nazwami druzyn z NAME. Domyslnie zatwierdzony, 8 min.
function mt(code, stage, groupName, t1, t2, g1, g2, opts = {}) {
  return {
    code,
    stage,
    groupName,
    start: opts.start || '2027-06-26T09:00',
    durationMin: opts.durationMin || 8,
    team1Id: t1,
    team2Id: t2,
    team1Name: NAME[t1],
    team2Name: NAME[t2],
    goals1: g1,
    goals2: g2,
    pen1: opts.pen1 === undefined ? null : opts.pen1,
    pen2: opts.pen2 === undefined ? null : opts.pen2,
    winnerId: opts.winnerId === undefined ? null : opts.winnerId,
    approved: opts.approved === undefined ? true : opts.approved,
  };
}

function row(position, teamId, extra = {}) {
  return {
    position,
    teamId,
    teamName: NAME[teamId],
    played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, gd: 0, points: 0,
    ...extra,
  };
}

const TOURNAMENT = { year: 2027, name: 'I Memoriał testowy', eventDate: '2027-06-26', location: 'Boisko testowe' };
const TEAMS = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'].map((id) => ({ id, name: NAME[id] }));

// Turniej 4 druzyny: grupy A (t1,t2) i B (t3,t4), awans po 1, finał.
function fixture4() {
  return {
    generatedAt: '2027-06-26T12:00:00.000Z',
    tournament: TOURNAMENT,
    groups: [
      {
        name: 'A',
        standings: [
          row(1, 't1', { played: 1, wins: 1, gf: 2, ga: 1, gd: 1, points: 3 }),
          row(2, 't2', { played: 1, losses: 1, gf: 1, ga: 2, gd: -1, points: 0 }),
        ],
      },
      {
        name: 'B',
        standings: [
          row(1, 't3', { played: 1, draws: 1, gf: 1, ga: 1, points: 1 }),
          row(2, 't4', { played: 1, draws: 1, gf: 1, ga: 1, points: 1 }),
        ],
      },
    ],
    teams: [TEAMS[0], TEAMS[1], TEAMS[2], TEAMS[3]],
    players: [
      { id: 'p1', teamId: 't1', name: 'Player 1', phone: '600100200', contact: 'x@example.com' },
      { id: 'p2', teamId: 't2', name: 'Player 2', paid: true },
      { id: 'p3', teamId: 't3', name: 'Player 3' },
      { id: 'p4', teamId: 't4', name: 'Player 4' },
    ],
    matches: [
      mt('A1', 'GROUP', 'A', 't1', 't2', 2, 1, { winnerId: 't1', start: '2027-06-26T09:00' }),
      mt('B1', 'GROUP', 'B', 't3', 't4', 1, 1, { start: '2027-06-26T09:00' }),
      mt('FINAL', 'FINAL', null, 't1', 't3', 2, 1, { winnerId: 't1', start: '2027-06-26T11:00', durationMin: 10 }),
    ],
    results: {
      A1: { players: [{ playerId: 'p1', goals: 2 }, { playerId: 'p2', goals: 0 }] },
      B1: { players: [{ playerId: 'p3', goals: 1 }] },
      FINAL: { players: [{ playerId: 'p1', goals: 1 }] },
    },
    scorers: [
      { playerId: 'p1', name: 'Player 1', teamId: 't1', teamName: 'Alpha', total: 3, byStage: { GROUP: 2, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 1 } },
      { playerId: 'p3', name: 'Player 3', teamId: 't3', teamName: 'Gamma', total: 1, byStage: { GROUP: 1, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 0 } },
    ],
  };
}

// Turniej 8 druzyn: grupy po 4, awans 2, SF1, SF2, THIRD, FINAL.
function fixture8({ withThird = true } = {}) {
  const matches = [
    mt('SF1', 'SF', null, 't1', 't3', 2, 0, { winnerId: 't1', start: '2027-06-26T13:00' }),
    mt('SF2', 'SF', null, 't5', 't7', 1, 2, { winnerId: 't7', start: '2027-06-26T13:00' }),
    mt('FINAL', 'FINAL', null, 't1', 't7', 1, 0, { winnerId: 't1', start: '2027-06-26T15:00' }),
  ];
  if (withThird) {
    matches.push(mt('THIRD', 'THIRD', null, 't3', 't5', 0, 0, { pen1: 4, pen2: 3, winnerId: 't3', start: '2027-06-26T14:30' }));
  }
  return {
    generatedAt: '2027-06-26T18:00:00.000Z',
    tournament: TOURNAMENT,
    groups: [
      { name: 'A', standings: [row(1, 't1'), row(2, 't2'), row(3, 't3'), row(4, 't4')] },
      { name: 'B', standings: [row(1, 't5'), row(2, 't6'), row(3, 't7'), row(4, 't8')] },
    ],
    teams: TEAMS,
    players: [],
    matches,
    results: {},
    scorers: [],
  };
}

test('turniej 4 druzyny: pelne archiwum schemaVersion 2', () => {
  const out = buildArchive(fixture4());

  assert.deepEqual(Object.keys(out), ['schemaVersion', 'generatedAt', 'edition', 'summary', 'parsed']);
  assert.equal(out.schemaVersion, 2);
  assert.equal(out.generatedAt, '2027-06-26T12:00:00.000Z');
  assert.deepEqual(out.edition, {
    year: 2027,
    name: 'I Memoriał testowy',
    date: '2027-06-26',
    location: 'Boisko testowe',
  });

  assert.deepEqual(out.summary, {
    teamCount: 4,
    matchCount: 3,
    goalCount: 8,
    champion: 'Alpha',
    runnerUp: 'Gamma',
    thirdPlace: null,
    topScorer: { name: 'Player 1', team: 'Alpha', goals: 3 },
  });

  assert.deepEqual(out.parsed.groups[0], {
    name: 'A',
    matches: [{
      time: '09:00–09:08',
      id: 'A1',
      team1: 'Alpha',
      goals1: 2,
      goals2: 1,
      team2: 'Beta',
      points1: 3,
      points2: 0,
    }],
    standings: [
      { position: 1, team: 'Alpha', matches: 1, wins: 1, draws: 0, losses: 0, goalsFor: 2, goalsAgainst: 1, balance: 1, points: 3 },
      { position: 2, team: 'Beta', matches: 1, wins: 0, draws: 0, losses: 1, goalsFor: 1, goalsAgainst: 2, balance: -1, points: 0 },
    ],
  });
  assert.deepEqual(out.parsed.groups[1].matches, [{
    time: '09:00–09:08',
    id: 'B1',
    team1: 'Gamma',
    goals1: 1,
    goals2: 1,
    team2: 'Delta',
    points1: 1,
    points2: 1,
  }]);
  assert.equal(out.parsed.groups[1].standings.length, 2);

  assert.deepEqual(out.parsed.knockout, [{
    stage: 'FINAL',
    label: 'Finał',
    matches: [{
      time: '11:00–11:10',
      id: 'FINAL',
      team1: 'Alpha',
      goals1: 2,
      goals2: 1,
      team2: 'Gamma',
      penalties1: null,
      penalties2: null,
      winner: 'Alpha',
    }],
  }]);

  assert.deepEqual(out.parsed.generalRanking, [
    { place: 1, team: 'Alpha', label: 'Mistrz' },
    { place: 2, team: 'Gamma', label: 'Wicemistrz' },
  ]);

  assert.deepEqual(out.parsed.scorers, [
    { position: 1, name: 'Player 1', team: 'Alpha', total: 3, byStage: { GROUP: 2, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 1 } },
    { position: 2, name: 'Player 3', team: 'Gamma', total: 1, byStage: { GROUP: 1, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 0 } },
  ]);

  assert.deepEqual(out.parsed.teams, [
    { position: 1, name: 'Alpha' },
    { position: 2, name: 'Beta' },
    { position: 3, name: 'Gamma' },
    { position: 4, name: 'Delta' },
  ]);

  assert.deepEqual(out.parsed.lineups, [
    { name: 'Alpha', players: [{ name: 'Player 1', goals: 3 }] },
    { name: 'Beta', players: [{ name: 'Player 2', goals: 0 }] },
    { name: 'Gamma', players: [{ name: 'Player 3', goals: 1 }] },
    { name: 'Delta', players: [{ name: 'Player 4', goals: 0 }] },
  ]);
});

test('turniej z polfinalami i meczem o 3. miejsce: ranking miejsc 1-4', () => {
  const out = buildArchive(fixture8());

  assert.deepEqual(out.summary.champion, 'Alpha');
  assert.deepEqual(out.summary.runnerUp, 'Eta');
  assert.deepEqual(out.summary.thirdPlace, 'Gamma');
  assert.equal(out.summary.teamCount, 8);
  assert.equal(out.summary.matchCount, 4);
  assert.equal(out.summary.goalCount, 2 + 0 + 1 + 2 + 1 + 0 + 0 + 0);

  assert.deepEqual(out.parsed.knockout.map((k) => [k.stage, k.label, k.matches.length]), [
    ['SF', 'Półfinał', 2],
    ['THIRD', 'Mecz o 3. miejsce', 1],
    ['FINAL', 'Finał', 1],
  ]);
  assert.deepEqual(out.parsed.knockout[1].matches[0], {
    time: '14:30–14:38',
    id: 'THIRD',
    team1: 'Gamma',
    goals1: 0,
    goals2: 0,
    team2: 'Epsilon',
    penalties1: 4,
    penalties2: 3,
    winner: 'Gamma',
  });
  assert.deepEqual(out.parsed.knockout[2].matches[0].penalties1, null);

  assert.deepEqual(out.parsed.generalRanking, [
    { place: 1, team: 'Alpha', label: 'Mistrz' },
    { place: 2, team: 'Eta', label: 'Wicemistrz' },
    { place: 3, team: 'Gamma', label: 'Trzecie miejsce' },
    { place: 4, team: 'Epsilon', label: 'Czwarte miejsce' },
  ]);
  assert.equal(out.summary.topScorer, null);
});

test('turniej bez meczu o 3. miejsce: obaj przegrani polfinalistow na miejscu 3', () => {
  const out = buildArchive(fixture8({ withThird: false }));

  assert.equal(out.summary.thirdPlace, null);
  assert.deepEqual(out.parsed.generalRanking, [
    { place: 1, team: 'Alpha', label: 'Mistrz' },
    { place: 2, team: 'Eta', label: 'Wicemistrz' },
    { place: 3, team: 'Gamma', label: 'Półfinalista' },
    { place: 3, team: 'Epsilon', label: 'Półfinalista' },
  ]);
});

test('mecze niezatwierdzone sa pominiete i nie liczone', () => {
  const input = fixture4();
  input.matches.push(mt('C1', 'GROUP', 'A', 't1', 't2', 5, 5, { approved: false }));
  input.matches = input.matches.map((m) => (m.code === 'FINAL' ? { ...m, approved: false } : m));
  input.results.C1 = { players: [{ playerId: 'p1', goals: 5 }] };

  const out = buildArchive(input);

  assert.equal(out.summary.matchCount, 2);
  assert.equal(out.summary.goalCount, 3 + 2);
  assert.equal(out.summary.champion, null);
  assert.equal(out.summary.runnerUp, null);
  assert.deepEqual(out.parsed.generalRanking, []);
  assert.deepEqual(out.parsed.knockout, []);
  assert.deepEqual(out.parsed.groups[0].matches.map((m) => m.id), ['A1']);
  // Bramki z niezatwierdzonego meczu nie trafiaja do lineups.
  assert.deepEqual(out.parsed.lineups[0].players, [{ name: 'Player 1', goals: 2 }]);
});

test('karne w finale: penalties1/2 i zwyciezca', () => {
  const input = fixture4();
  input.matches = input.matches.map((m) => (m.code === 'FINAL'
    ? { ...m, goals1: 1, goals2: 1, pen1: 3, pen2: 4, winnerId: 't3' }
    : m));
  const out = buildArchive(input);

  assert.equal(out.summary.champion, 'Gamma');
  assert.equal(out.summary.runnerUp, 'Alpha');
  const final = out.parsed.knockout[0].matches[0];
  assert.equal(final.goals1, 1);
  assert.equal(final.goals2, 1);
  assert.equal(final.penalties1, 3);
  assert.equal(final.penalties2, 4);
  assert.equal(final.winner, 'Gamma');
});

test('remis na koronie strzelcow: pozycje 1,1,3', () => {
  const input = fixture4();
  input.scorers = [
    { playerId: 'p1', name: 'Player 1', teamId: 't1', teamName: 'Alpha', total: 4, byStage: { GROUP: 3, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 1 } },
    { playerId: 'p2', name: 'Player 2', teamId: 't2', teamName: 'Beta', total: 4, byStage: { GROUP: 4, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 0 } },
    { playerId: 'p3', name: 'Player 3', teamId: 't3', teamName: 'Gamma', total: 2, byStage: {} },
  ];
  const out = buildArchive(input);

  assert.deepEqual(out.parsed.scorers.map((s) => s.position), [1, 1, 3]);
  assert.deepEqual(out.parsed.scorers[2].byStage, { GROUP: 0, R16: 0, QF: 0, SF: 0, THIRD: 0, FINAL: 0 });
  assert.deepEqual(out.summary.topScorer, { name: 'Player 1', team: 'Alpha', goals: 4 });
});

test('wynik nie zawiera danych kontaktowych ani platniczych', () => {
  const input = fixture4();
  input.tournament.contact = 'kontakt@example.com';
  input.tournament.phone = '600100200';
  input.teams[0].phone = '600100200';
  input.teams[0].paid = true;
  input.matches[0].contact = 'kontakt@example.com';
  input.matches[0].paid = true;

  const json = JSON.stringify(buildArchive(input));

  for (const forbidden of ['phone', 'contact', 'paid', '600100200', 'example.com']) {
    assert.equal(json.includes(forbidden), false, `wynik zawiera: ${forbidden}`);
  }
});
