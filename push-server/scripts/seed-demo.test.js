'use strict';
// Testy skryptu danych demonstracyjnych (baza :memory:, bez sieci).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const { openDb } = require('../db/db');
const { createTournamentApp } = require('../app/tournament-app');
const { seedDemo } = require('./seed-demo');

const SCRIPT = path.join(__dirname, 'seed-demo.js');

function withEnv(vars, fn) {
  const prev = {};
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k];
  }
  try { return fn(); } finally {
    for (const k of Object.keys(vars)) {
      if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k];
    }
  }
}

function inspect(db, tournamentId) {
  const app = createTournamentApp({ db, allowedOrigins: [] });
  const counts = app.repos.matches.counts(tournamentId);
  const all = app.repos.matches.listMatches(tournamentId);
  return { app, counts, all };
}

for (const teams of [12, 8, 16]) {
  test(`seedDemo({play:true}) dla ${teams} drużyn kończy się zatwierdzonym finałem`, () => {
    const db = openDb(':memory:');
    const res = withEnv({ ALLOW_SEED: undefined }, () => seedDemo({ db, teams }));
    const { counts, all } = inspect(db, res.tournamentId);
    assert.equal(counts.groupApproved, counts.groupTotal);
    assert.equal(counts.koApproved, counts.koTotal);
    assert.ok(counts.groupTotal > 0 && counts.koTotal > 0);
    assert.ok(all.every((m) => m.approved), 'wszystkie mecze zatwierdzone');
    const final = all.find((m) => m.stage === 'FINAL');
    assert.equal(final.approved, true);
    assert.equal(res.teamIds.length, teams);
    assert.ok(res.champion);
    db.close();
  });
}

test('seedDemo({play:false}) kończy po wygenerowaniu terminarza', () => {
  const db = openDb(':memory:');
  const res = seedDemo({ db, teams: 12, play: false });
  const { counts, all } = inspect(db, res.tournamentId);
  assert.equal(counts.groupTotal, 30);
  assert.equal(counts.groupApproved, 0);
  assert.equal(counts.koTotal, 0);
  assert.equal(all.some((m) => m.approved), false);
  assert.equal(res.champion, null);
  db.close();
});

test('zła liczba drużyn → błąd z listą obsługiwanych', () => {
  const db = openDb(':memory:');
  assert.throws(() => seedDemo({ db, teams: 10 }), (e) => /12, 8, 16/.test(e.message));
  db.close();
});

test('odmowa przy aktywnym turnieju bez ALLOW_SEED; ALLOW_SEED=1 pozwala', () => {
  const db = openDb(':memory:');
  const app = createTournamentApp({ db, allowedOrigins: [] });
  const t = app.service.createFromWizard({ year: 2027, name: 'Produkcja', eventDate: '2027-06-27',
    settings: { teamsCount: 12, groupsCount: 2, advancePerGroup: 4, koSize: 8, pitchCount: 2 } }, null);
  app.repos.tournaments.activate(t.id);
  withEnv({ ALLOW_SEED: undefined }, () => {
    assert.throws(() => seedDemo({ db, teams: 12, play: false }), (e) => /odmawia pracy/.test(e.message));
  });
  // odmowa nie zostawia śladu w bazie
  assert.equal(app.repos.tournaments.list().length, 1);
  withEnv({ ALLOW_SEED: '1' }, () => {
    const res = seedDemo({ db, teams: 12, play: false });
    assert.ok(res.tournamentId !== t.id);
  });
  db.close();
});

test('wynik jest deterministyczny: dwa wywołania dają ten sam finał', () => {
  const summary = () => {
    const db = openDb(':memory:');
    const res = seedDemo({ db, teams: 12 });
    const final = inspect(db, res.tournamentId).all.find((m) => m.stage === 'FINAL');
    db.close();
    return { t1: final.team1Name, t2: final.team2Name, g1: final.goals1, g2: final.goals2,
      p1: final.pen1, p2: final.pen2, champion: res.champion };
  };
  assert.deepEqual(summary(), summary());
});

test('CLI: zła liczba drużyn kończy się kodem 1 i komunikatem po polsku', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-demo-'));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, '--db', path.join(dir, 't.db'), '--teams', '7'], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Błąd: nieobsługiwana liczba drużyn/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: aktywny turniej w bazie → odmowa z kodem 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-demo-'));
  const file = path.join(dir, 't.db');
  try {
    const db = openDb(file);
    const app = createTournamentApp({ db, allowedOrigins: [] });
    const t = app.service.createFromWizard({ year: 2027, name: 'Produkcja', eventDate: '2027-06-27',
      settings: { teamsCount: 12, groupsCount: 2, advancePerGroup: 4, koSize: 8, pitchCount: 2 } }, null);
    app.repos.tournaments.activate(t.id);
    db.close();
    const env = { ...process.env };
    delete env.ALLOW_SEED;
    const r = spawnSync(process.execPath, [SCRIPT, '--db', file], { encoding: 'utf8', env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /odmawia pracy/);
    assert.match(r.stderr, /nie na produkcji/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
