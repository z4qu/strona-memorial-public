'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../test/helpers');

const SETTINGS = {
  teamsCount: 4, groupsCount: 2, advancePerGroup: 1, koSize: 2, teamLimit: 4, pitchCount: 2,
  startTime: '09:00', matchMinutes: 8, breakMinutes: 3, thirdPlaceMatch: false,
};

/** Turniej 2027: 4 drużyny w 2 grupach, wygenerowany terminarz. Zwraca kontekst testu. */
async function setup() {
  const app = await startTestApp();
  const { repos, service, call, auth } = app;
  const r = await call('/admin/tournaments', {
    method: 'POST',
    body: { year: 2027, name: 'T', eventDate: '2027-06-27', settings: SETTINGS },
  });
  assert.equal(r.status, 201);
  const tid = r.json.id;
  const names = ['Orły & Co', 'Sokoły', 'Wilki', '<script>alert("x")</script>'];
  const teamIds = names.map((name) => repos.teams.createTeam(tid, { name }).id);
  for (const id of teamIds) repos.teams.savePlayers(id, [{ name: 'Jan Kowalski' }, { name: 'Adam Nowak' }], 12);
  const gs = repos.groups.getGroups(tid);
  const A = gs.find((g) => g.name === 'A');
  const B = gs.find((g) => g.name === 'B');
  repos.groups.assignSlot(A.id, 1, teamIds[0]);
  repos.groups.assignSlot(A.id, 2, teamIds[1]);
  repos.groups.assignSlot(B.id, 1, teamIds[2]);
  repos.groups.assignSlot(B.id, 2, teamIds[3]);
  const uid = auth.listUsers().find((u) => u.login === 'admin').id;
  service.generateSchedule(tid, uid);
  return { app, tid, teamIds, A, B };
}

test('okno wyniku: wszyscy zawodnicy obu drużyn z zerowymi bramkami', async () => {
  const { app, tid } = await setup();
  try {
    const m = app.repos.matches.listMatches(tid).find((x) => x.groupName === 'A');
    const r = await app.call(`/admin/matches/${m.id}/result`);
    assert.equal(r.status, 200);
    assert.equal(r.json.team1.id, m.team1Id);
    assert.equal(r.json.team1.players.length, 2);
    assert.equal(r.json.team2.players.length, 2);
    assert.ok(r.json.team1.players.every((p) => p.goals === 0));
    assert.deepEqual(r.json.ownGoals, { team1: 0, team2: 0 });
    const missing = await app.call('/admin/matches/999999/result');
    assert.equal(missing.status, 404);
  } finally {
    app.close();
  }
});

test('zatwierdzenie wyniku, niezgodność, tabele, strzelcy i korekta', async () => {
  const { app, tid } = await setup();
  try {
    const m = app.repos.matches.listMatches(tid).find((x) => x.groupName === 'A');
    const sheet = (await app.call(`/admin/matches/${m.id}/result`)).json;
    const [a1] = sheet.team1.players;
    const [b1] = sheet.team2.players;

    // niezgodny wynik: 3:1, a zawodnicy dają tylko 2 bramki
    const bad = await app.call(`/admin/matches/${m.id}/result`, {
      method: 'POST',
      body: { goals1: 3, goals2: 1, players1: [{ playerId: a1.id, goals: 2 }], players2: [{ playerId: b1.id, goals: 1 }], own1: 0, own2: 0 },
    });
    assert.equal(bad.status, 400);
    assert.ok(Array.isArray(bad.json.details) && bad.json.details.length > 0);

    // poprawny wynik: drużyna 1 = 2 + samobój drużyny 2 (1) = 3; drużyna 2 = 1
    const ok = await app.call(`/admin/matches/${m.id}/result`, {
      method: 'POST',
      body: { goals1: 3, goals2: 1, players1: [{ playerId: a1.id, goals: 2 }], players2: [{ playerId: b1.id, goals: 1 }], own1: 0, own2: 1 },
    });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.json.match.approved, true);

    const st = await app.call(`/admin/tournaments/${tid}/standings`);
    assert.equal(st.status, 200);
    const groupA = st.json.groups.find((g) => g.name === 'A');
    assert.equal(groupA.rows.find((r) => r.teamId === m.team1Id).points, 3);
    assert.equal(groupA.rows.find((r) => r.teamId === m.team2Id).points, 0);

    const sc = await app.call(`/admin/tournaments/${tid}/scorers`);
    assert.equal(sc.status, 200);
    const total = sc.json.scorers.reduce((s, x) => s + x.total, 0);
    assert.equal(total, 3, 'samobój nie może być liczony jako bramka strzelca');

    // korekta z poprawnym expectedVersion
    const version = app.repos.matches.getMatch(m.id).version;
    const fix = await app.call(`/admin/matches/${m.id}/result`, {
      method: 'POST',
      body: { goals1: 2, goals2: 0, players1: [{ playerId: a1.id, goals: 2 }], players2: [], own1: 0, own2: 0, expectedVersion: version },
    });
    assert.equal(fix.status, 200, fix.text);
    assert.equal(fix.json.match.goals2, 0);

    // zły expectedVersion
    const stale = await app.call(`/admin/matches/${m.id}/result`, {
      method: 'POST',
      body: { goals1: 2, goals2: 0, players1: [{ playerId: a1.id, goals: 2 }], players2: [], own1: 0, own2: 0, expectedVersion: version + 50 },
    });
    assert.equal(stale.status, 409);
  } finally {
    app.close();
  }
});

test('nadpisanie remisu: kolejność niepasująca do remisu → 400, poprawna → 200', async () => {
  const { app, teamIds, B } = await setup();
  try {
    const wrong = await app.call(`/admin/groups/${B.id}/override`, {
      method: 'PUT',
      body: { orders: [[teamIds[0], teamIds[1]]], reason: 'test' },
    });
    assert.equal(wrong.status, 400);

    const right = await app.call(`/admin/groups/${B.id}/override`, {
      method: 'PUT',
      body: { orders: [[teamIds[3], teamIds[2]]], reason: 'test' },
    });
    assert.equal(right.status, 200, right.text);
  } finally {
    app.close();
  }
});

test('wydruk: HTML, escape nazwy, zakres grupy i meczu, błędy jako JSON', async () => {
  const { app, tid } = await setup();
  try {
    const all = await app.call(`/admin/tournaments/${tid}/print`);
    assert.equal(all.status, 200);
    assert.match(all.headers.get('content-type'), /^text\/html; charset=utf-8/);
    assert.equal(all.headers.get('cache-control'), 'no-store');
    assert.match(all.headers.get('content-security-policy'), /default-src 'none'/);
    assert.ok(all.text.includes('PROTOKÓŁ MECZOWY'));
    assert.ok(all.text.includes('Orły &amp; Co'));
    assert.ok(all.text.includes('&lt;script&gt;'));
    assert.ok(!all.text.includes('<script>alert'), 'nazwa drużyny nie może wstrzyknąć skryptu');
    assert.equal((all.text.match(/class="protocol"/g) || []).length, 2);

    const grp = await app.call(`/admin/tournaments/${tid}/print?scope=group:A`);
    assert.equal(grp.status, 200);
    assert.equal((grp.text.match(/class="protocol"/g) || []).length, 1);

    const one = await app.call(`/admin/tournaments/${tid}/print?scope=match:A-1`);
    assert.equal(one.status, 200);
    assert.equal((one.text.match(/class="protocol"/g) || []).length, 1);

    const badScope = await app.call(`/admin/tournaments/${tid}/print?scope=xyz`);
    assert.equal(badScope.status, 400);
    assert.equal(badScope.headers.get('content-type').includes('application/json'), true);
  } finally {
    app.close();
  }
});

test('bezpieczeństwo: brak sesji → 401, zły Origin przy POST → 403', async () => {
  const { app, tid } = await setup();
  try {
    const noAuth = await app.call(`/admin/tournaments/${tid}/print`, { auth: false });
    assert.equal(noAuth.status, 401);

    const badOrigin = await app.call(`/admin/matches/1/result`, {
      method: 'POST', body: { goals1: 0, goals2: 0 }, origin: 'https://evil.example.test',
    });
    assert.equal(badOrigin.status, 403);
  } finally {
    app.close();
  }
});
