'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../db/db');
const { createTournamentApp } = require('../app/tournament-app');
const { createNotifier } = require('./events');
const { addMinutes } = require('../tournament/schedule');

function setup({ activate = true, clock = '2027-06-27T08:00', failOn = null } = {}) {
  const db = openDb(':memory:');
  const state = { clock };
  const now = () => state.clock;
  const app = createTournamentApp({ db, allowedOrigins: ['https://x.test'], now });
  const { repos, service } = app;
  app.auth.createUser('admin', 'dlugie-haslo-testowe-1');   // id 1
  const t = service.createFromWizard({ year: 2027, name: 'Test Memoriał', eventDate: '2027-06-27',
    settings: { teamsCount: 4, groupsCount: 2, advancePerGroup: 1, koSize: 2, teamLimit: 4, pitchCount: 2, thirdPlaceMatch: false } }, 1);
  const teamIds = [];
  for (let i = 1; i <= 4; i++) {
    const team = repos.teams.createTeam(t.id, { name: `Drużyna ${i}`, phone: '600700800', registeredAt: `2027-01-0${i}T10:00:00.000Z` });
    repos.teams.savePlayers(team.id, Array.from({ length: 3 }, (_, k) => ({ name: `Gracz ${i}-${k + 1}` })), 12);
    teamIds.push(team.id);
  }
  const gs = repos.groups.getGroups(t.id);
  gs[0].slots.forEach((s, k) => repos.groups.assignSlot(gs[0].id, s.slotNo, teamIds[k]));
  gs[1].slots.forEach((s, k) => repos.groups.assignSlot(gs[1].id, s.slotNo, teamIds[2 + k]));
  service.generateSchedule(t.id, 1);
  if (activate) repos.tournaments.activate(t.id);

  const calls = [];
  const errors = [];
  const env = {};
  const sendPush = async (...args) => {
    calls.push({ fn: 'push', args });
    if (failOn && args[0].startsWith(failOn)) throw new Error('boom');
  };
  const sendPushToTeams = async (...args) => { calls.push({ fn: 'teams', args }); };
  const log = { error: (...a) => errors.push(a.join(' ')) };
  const notifier = createNotifier({ repos, sendPush, sendPushToTeams, now, env, log });

  const ctx = { db, app, repos, service, notifier, state, calls, errors, env, tid: t.id, teamName: t.name };
  return ctx;
}

const pushTitles = (ctx) => ctx.calls.filter((c) => c.fn === 'push').map((c) => c.args[0]);
const countTitle = (ctx, title) => pushTitles(ctx).filter((x) => x === title).length;
const byCode = (ctx, code) => ctx.repos.matches.listMatches(ctx.tid).find((m) => m.code === code);

/** Zatwierdza mecz (zdobywa bramki zawodnik nr 1 każdej drużyny) i wywołuje onApproved jak hook serwisu. */
async function play(ctx, code, g1, g2, extra = {}) {
  const m = byCode(ctx, code);
  const p1 = ctx.repos.teams.listPlayers(m.team1Id);
  const p2 = ctx.repos.teams.listPlayers(m.team2Id);
  ctx.service.approveResult(ctx.tid, m.id, {
    goals1: g1, goals2: g2,
    players1: g1 > 0 ? [{ playerId: p1[0].id, goals: g1 }] : [],
    players2: g2 > 0 ? [{ playerId: p2[0].id, goals: g2 }] : [],
    own1: 0, own2: 0, ...extra,
  }, 1);
  await ctx.notifier.onApproved({ tournamentId: ctx.tid, match: ctx.repos.matches.getMatch(m.id) });
}

/** Rozgrywa fazę grupową i zatwierdza drabinkę (1 mecz: zwycięzca A kontra zwycięzca B). */
async function playGroupsAndConfirm(ctx, a = [2, 0], b = [1, 0]) {
  await play(ctx, 'A-1', a[0], a[1]);
  await play(ctx, 'B-1', b[0], b[1]);
  ctx.service.confirmKnockout(ctx.tid, [['A1', 'B1']], {}, 1);
}

test('wynik meczu grupowego: raz; korekta nie wysyła ponownie', async () => {
  const ctx = setup();
  const m = byCode(ctx, 'A-1');
  await play(ctx, 'A-1', 2, 0);
  const teams = ctx.calls.filter((c) => c.fn === 'teams');
  assert.equal(teams.length, 1);
  assert.equal(teams[0].args[0][0], m.team1Name);
  assert.equal(teams[0].args[1], `⚽ ${m.team1Name} 2:0 ${m.team2Name}`);
  assert.equal(teams[0].args[2], `Wynik meczu grupowego · godz. ${m.start.slice(11, 16)}`);
  assert.equal(teams[0].args[3], '/');
  assert.equal(teams[0].args[4], true);

  const before = ctx.calls.length;
  await play(ctx, 'A-1', 3, 0);   // korekta
  assert.equal(ctx.calls.length, before);
});

test('połowa i koniec fazy grupowej: każde raz', async () => {
  const ctx = setup();
  await play(ctx, 'A-1', 2, 0);
  assert.equal(countTitle(ctx, '⚽ Połowa fazy grupowej za nami!'), 1);
  assert.equal(countTitle(ctx, '✅ Faza grupowa zakończona!'), 0);
  await play(ctx, 'B-1', 1, 0);
  assert.equal(countTitle(ctx, '⚽ Połowa fazy grupowej za nami!'), 1);
  assert.equal(countTitle(ctx, '✅ Faza grupowa zakończona!'), 1);
  await play(ctx, 'A-1', 3, 0);   // korekta nie powtarza
  await play(ctx, 'B-1', 2, 0);
  assert.equal(countTitle(ctx, '✅ Faza grupowa zakończona!'), 1);
});

test('finał z karnymi: tytuł FINAŁ, król strzelców, koniec turnieju — raz', async () => {
  const ctx = setup();
  await playGroupsAndConfirm(ctx);
  await play(ctx, 'FINAL', 1, 1, { pen1: 4, pen2: 3 });
  const f = byCode(ctx, 'FINAL');
  const winner = f.winnerId === f.team1Id ? f.team1Name : f.team2Name;
  const title = `⚽ FINAŁ: ${f.team1Name} 1:1 ${f.team2Name}`;
  assert.equal(countTitle(ctx, title), 1);
  const koCall = ctx.calls.find((c) => c.fn === 'push' && c.args[0] === title);
  assert.equal(koCall.args[1], `Po karnych (4:3). Wygrywa: ${winner}`);
  assert.equal(ctx.calls.filter((c) => c.fn === 'teams' && c.args[1] === title).length, 1);

  const leader = ctx.repos.matches.topScorers(ctx.tid)[0];
  assert.equal(leader.total, 3);
  assert.equal(countTitle(ctx, `👑 Król Strzelców: ${leader.name}`), 1);
  const kingCall = ctx.calls.find((c) => c.fn === 'push' && c.args[0] === `👑 Król Strzelców: ${leader.name}`);
  assert.equal(kingCall.args[1], `3 gole · ${leader.teamName}`);
  assert.equal(countTitle(ctx, '🏁 Turniej zakończony!'), 1);

  await play(ctx, 'FINAL', 1, 1, { pen1: 4, pen2: 3 });   // korekta — bez ponownych wysyłek
  assert.equal(countTitle(ctx, '🏁 Turniej zakończony!'), 1);
  assert.equal(countTitle(ctx, title), 1);
});

test('finał: dwóch królów strzelców przy remisie w bramkach', async () => {
  const ctx = setup();
  await playGroupsAndConfirm(ctx, [1, 0], [1, 0]);
  await play(ctx, 'FINAL', 1, 1, { pen1: 5, pen2: 4 });
  const leaders = ctx.repos.matches.topScorers(ctx.tid).filter((s) => s.total === 2);
  assert.equal(leaders.length, 2);
  assert.equal(countTitle(ctx, `👑 Królowie Strzelców: ${leaders.map((l) => l.name).join(', ')}`), 1);
});

test('tick: pre1h raz, started po 5 minutach raz, final30 raz, teamsFull raz', async () => {
  const ctx = setup({ clock: '2027-06-27T08:00' });
  const first = ctx.repos.matches.listMatches(ctx.tid).map((m) => m.start).sort()[0];
  assert.equal(first, '2027-06-27T09:00');

  await ctx.notifier.tick();
  assert.equal(countTitle(ctx, '⚽ Turniej za godzinę!'), 1);
  assert.equal(countTitle(ctx, '🎽 Wszystkie miejsca zajęte!'), 1);
  assert.equal(ctx.calls.find((c) => c.args[0] === '⚽ Turniej za godzinę!').args[1], 'Test Memoriał – start meczów o 09:00!');
  await ctx.notifier.tick();
  assert.equal(countTitle(ctx, '⚽ Turniej za godzinę!'), 1);
  assert.equal(countTitle(ctx, '🎽 Wszystkie miejsca zajęte!'), 1);

  ctx.state.clock = '2027-06-27T09:04';
  await ctx.notifier.tick();
  assert.equal(countTitle(ctx, '🏁 Turniej się rozpoczął!'), 0);
  ctx.state.clock = '2027-06-27T09:05';
  await ctx.notifier.tick();
  await ctx.notifier.tick();
  assert.equal(countTitle(ctx, '🏁 Turniej się rozpoczął!'), 1);

  await playGroupsAndConfirm(ctx);
  const finalStart = byCode(ctx, 'FINAL').start;
  ctx.state.clock = addMinutes(finalStart, -31);
  await ctx.notifier.tick();
  assert.equal(countTitle(ctx, '🏆 Finał za 30 minut!'), 0);
  ctx.state.clock = addMinutes(finalStart, -30);
  await ctx.notifier.tick();
  await ctx.notifier.tick();
  assert.equal(countTitle(ctx, '🏆 Finał za 30 minut!'), 1);
});

test('tick: zdjęcia — album 1 raz, brak kolejnych URL', async () => {
  const ctx = setup({ clock: '2027-06-27T10:00' });
  await playGroupsAndConfirm(ctx);
  ctx.env.PHOTOS_URL_1 = 'https://x.test/a';
  await ctx.notifier.tick();
  await ctx.notifier.tick();
  const photos = ctx.calls.filter((c) => c.fn === 'push' && c.args[0].startsWith('📸'));
  assert.equal(photos.length, 1);
  assert.deepEqual(photos[0].args, ['📸 Zdjęcia z turnieju dostępne!', 'Sprawdź zdjęcia z Test Memoriał', 'https://x.test/a']);
});

test('tick: zdjęcia — niebezpieczny URL jest pomijany', async () => {
  const ctx = setup({ clock: '2027-06-27T10:00' });
  await playGroupsAndConfirm(ctx);
  ctx.env.PHOTOS_URL_1 = 'http://x.test/a';
  await ctx.notifier.tick();
  assert.equal(pushTitles(ctx).filter((t) => t.startsWith('📸')).length, 0);
});

test('brak aktywnego turnieju: żadnych wywołań', async () => {
  const ctx = setup({ activate: false, clock: '2027-06-27T08:00' });
  await ctx.notifier.tick();
  await play(ctx, 'A-1', 2, 0);
  assert.equal(ctx.calls.length, 0);
});

test('wyjątek z sendPush nie przerywa pozostałych powiadomień', async () => {
  const ctx = setup({ failOn: '⚽ Połowa' });
  await play(ctx, 'A-1', 2, 0);     // połowa rzuca wyjątek, wynik meczu już poszedł
  assert.equal(ctx.calls.filter((c) => c.fn === 'teams').length, 1);
  assert.equal(ctx.errors.length, 1);
  await play(ctx, 'B-1', 1, 0);     // koniec fazy grupowej nadal wysyłany
  assert.equal(ctx.calls.filter((c) => c.fn === 'teams').length, 2);
  assert.equal(countTitle(ctx, '✅ Faza grupowa zakończona!'), 1);
});

test('start(ms) zwraca stop()', () => {
  const ctx = setup();
  const stop = ctx.notifier.start(1000000);
  assert.equal(typeof stop, 'function');
  stop();
});
