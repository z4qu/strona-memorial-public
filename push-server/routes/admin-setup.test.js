'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../test/helpers');

const SETTINGS = { teamsCount: 4, groupsCount: 2, advancePerGroup: 1, koSize: 2, teamLimit: 4, pitchCount: 2 };

async function withTournament(fn) {
  const app = await startTestApp();
  try {
    const r = await app.call('/admin/tournaments', {
      method: 'POST',
      body: { year: 2027, name: 'Memoriał testowy', eventDate: '2027-06-27', settings: SETTINGS },
    });
    assert.equal(r.status, 201);
    await fn(app, r.json.id);
  } finally {
    app.close();
  }
}

async function withTeam(fn) {
  await withTournament(async (app, tid) => {
    const r = await app.call(`/admin/tournaments/${tid}/teams`, { method: 'POST', body: { name: 'Alfa' } });
    assert.equal(r.status, 201);
    await fn(app, tid, r.json.id);
  });
}

test('kreator: POST /tournaments zwraca 201, GET /tournaments/:tid zawiera checklist', async () => {
  await withTournament(async (app, tid) => {
    const r = await app.call(`/admin/tournaments/${tid}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.tournament.id, tid);
    assert.equal(r.json.tournament.eventDate, '2027-06-27');
    assert.equal(r.json.tournament.settings.koSize, 2);
    assert.equal(r.json.checklist.teams.need, 4);
    assert.equal(r.json.checklist.groups.total, 4);
  });
});

test('kreator: błędne ustawienia → 400 z details, brak śladu turnieju', async () => {
  const app = await startTestApp();
  try {
    const r = await app.call('/admin/tournaments', {
      method: 'POST',
      body: { year: 2027, name: 'Zły', eventDate: '2027-06-27', settings: { ...SETTINGS, groupsCount: 3 } },
    });
    assert.equal(r.status, 400);
    assert.ok(Array.isArray(r.json.details) && r.json.details.length > 0);
    const list = await app.call('/admin/tournaments');
    assert.equal(list.status, 200);
    assert.equal(list.json.length, 0);
  } finally {
    app.close();
  }
});

test('POST /setup/validate zwraca validation i combinations', async () => {
  const app = await startTestApp();
  try {
    const ok = await app.call('/admin/setup/validate', { method: 'POST', body: SETTINGS });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.validation.ok, true);
    assert.ok(ok.json.combinations.some((c) => c.groupsCount === 2 && c.advancePerGroup === 1 && c.koSize === 2));

    const bad = await app.call('/admin/setup/validate', { method: 'POST', body: { ...SETTINGS, groupsCount: 3 } });
    assert.equal(bad.status, 200);
    assert.equal(bad.json.validation.ok, false);
  } finally {
    app.close();
  }
});

test('PUT /tournaments/:tid/info i /settings zapisują zmiany', async () => {
  await withTournament(async (app, tid) => {
    const info = await app.call(`/admin/tournaments/${tid}/info`, { method: 'PUT', body: { name: 'Nowa nazwa' } });
    assert.equal(info.status, 200);
    assert.equal(info.json.name, 'Nowa nazwa');

    const st = await app.call(`/admin/tournaments/${tid}/settings`, { method: 'PUT', body: { teamLimit: 6 } });
    assert.equal(st.status, 200);
    assert.equal(st.json.settings.teamLimit, 6);
  });
});

test('drużyny: dodanie, duplikat nazwy → 409, lista z teamLimit', async () => {
  await withTournament(async (app, tid) => {
    const add = await app.call(`/admin/tournaments/${tid}/teams`, { method: 'POST', body: { name: 'Alfa' } });
    assert.equal(add.status, 201);
    assert.equal(add.json.name, 'Alfa');

    const dup = await app.call(`/admin/tournaments/${tid}/teams`, { method: 'POST', body: { name: 'Alfa' } });
    assert.equal(dup.status, 409);

    const list = await app.call(`/admin/tournaments/${tid}/teams`);
    assert.equal(list.status, 200);
    assert.equal(list.json.teams.length, 1);
    assert.equal(list.json.teamLimit, 4);
  });
});

test('PUT /teams/:id: zły expectedVersion → 409, poprawny → 200 i wzrost wersji', async () => {
  await withTeam(async (app, tid, id) => {
    const stale = await app.call(`/admin/teams/${id}`, { method: 'PUT', body: { name: 'Alfa 2', expectedVersion: 999 } });
    assert.equal(stale.status, 409);

    const ok = await app.call(`/admin/teams/${id}`, { method: 'PUT', body: { name: 'Alfa 2', expectedVersion: 1 } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.name, 'Alfa 2');
    assert.equal(ok.json.version, 2);
  });
});

test('PUT /teams/:id/players ignoruje puste wiersze i pilnuje maxPlayers', async () => {
  await withTeam(async (app, tid, id) => {
    const r = await app.call(`/admin/teams/${id}/players`, {
      method: 'PUT',
      body: { players: [{ name: 'Jan Kowalski' }, { name: '   ' }, { name: '' }, { name: 'Ola Nowak' }] },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.players.map((p) => p.name), ['Jan Kowalski', 'Ola Nowak']);

    const set = await app.call(`/admin/tournaments/${tid}/settings`, { method: 'PUT', body: { maxPlayers: 2 } });
    assert.equal(set.status, 200);
    const over = await app.call(`/admin/teams/${id}/players`, {
      method: 'PUT',
      body: { players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] },
    });
    assert.equal(over.status, 400);

    const notArray = await app.call(`/admin/teams/${id}/players`, { method: 'PUT', body: { players: 'Jan' } });
    assert.equal(notArray.status, 400);
  });
});

test('PUT /teams/:id/staff zastępuje sztab i pomija puste wpisy', async () => {
  await withTeam(async (app, _tid, id) => {
    const r = await app.call(`/admin/teams/${id}/staff`, {
      method: 'PUT',
      body: { staff: [
        { role: 'COACH', firstName: 'Anna', lastName: 'Nowak', phone: '500000000' },
        { role: 'MANAGER', firstName: '', lastName: '', phone: '' },
      ] },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.staff.length, 1);
    assert.equal(r.json.staff[0].role, 'COACH');

    const notArray = await app.call(`/admin/teams/${id}/staff`, { method: 'PUT', body: { staff: null } });
    assert.equal(notArray.status, 400);
  });
});

test('GET /teams/:id zwraca team, players, staff i maxPlayers', async () => {
  await withTeam(async (app, _tid, id) => {
    await app.call(`/admin/teams/${id}/players`, { method: 'PUT', body: { players: [{ name: 'Jan' }] } });
    await app.call(`/admin/teams/${id}/staff`, { method: 'PUT', body: { staff: [{ role: 'COACH', firstName: 'Anna', lastName: 'N', phone: '1' }] } });
    const r = await app.call(`/admin/teams/${id}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.team.id, id);
    assert.equal(r.json.team.name, 'Alfa');
    assert.equal(r.json.players.length, 1);
    assert.equal(r.json.staff.length, 1);
    assert.equal(r.json.maxPlayers, 12);
  });
});

test('GET /tournaments/:tid/teams?roster=1 dodaje zawodników i sztab', async () => {
  await withTeam(async (app, tid, id) => {
    await app.call(`/admin/teams/${id}/players`, { method: 'PUT', body: { players: [{ name: 'Jan' }] } });
    const r = await app.call(`/admin/tournaments/${tid}/teams?roster=1`);
    assert.equal(r.status, 200);
    assert.equal(r.json.teams[0].players.length, 1);
    assert.deepEqual(r.json.teams[0].staff, []);
  });
});

test('DELETE /teams/:id usuwa drużynę; kolejne GET → 404', async () => {
  await withTeam(async (app, _tid, id) => {
    const del = await app.call(`/admin/teams/${id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.deepEqual(del.json, { ok: true });
    const again = await app.call(`/admin/teams/${id}`);
    assert.equal(again.status, 404);
  });
});

test('brak sesji → 401', async () => {
  await withTournament(async (app, tid) => {
    const r = await app.call(`/admin/tournaments/${tid}`, { auth: false });
    assert.equal(r.status, 401);
  });
});

test('zły Origin → 403', async () => {
  await withTournament(async (app, tid) => {
    const r = await app.call(`/admin/tournaments/${tid}/info`, {
      method: 'PUT', body: { name: 'X' }, origin: 'https://evil.example',
    });
    assert.equal(r.status, 403);
  });
});

test('nieistniejące id → 404', async () => {
  await withTournament(async (app, tid) => {
    assert.equal((await app.call('/admin/tournaments/999999')).status, 404);
    assert.equal((await app.call('/admin/tournaments/999999/teams')).status, 404);
    assert.equal((await app.call('/admin/teams/999999')).status, 404);
    assert.equal((await app.call('/admin/teams/999999/players', { method: 'PUT', body: { players: [] } })).status, 404);
    assert.equal((await app.call('/admin/teams/999999/staff', { method: 'PUT', body: { staff: [] } })).status, 404);
    assert.equal((await app.call(`/admin/tournaments/${tid}/info`, { method: 'PUT', body: { name: 'OK' } })).status, 200);
  });
});
