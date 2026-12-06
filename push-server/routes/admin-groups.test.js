'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, ORIGIN, PASSWORD } = require('../test/helpers');

const SETTINGS = { teamsCount: 4, groupsCount: 2, advancePerGroup: 1, koSize: 2, teamLimit: 4, pitchCount: 2 };
const NEW_PASSWORD = 'nowe-dlugie-haslo-2027';

let yearSeq = 2030; // rok identyfikuje edycję — każdy turniej w teście dostaje inny
function setupTournament(repos, name = 'T') {
  const t = repos.tournaments.create({ year: yearSeq++, name, settings: SETTINGS });
  repos.groups.createGroups(t.id, [2, 2]);
  repos.groups.setPitches(t.id, ['Boisko 1', 'Boisko 2']);
  const teams = ['D1', 'D2', 'D3', 'D4'].map((n) => repos.teams.createTeam(t.id, { name: `${name} ${n}` }));
  return { tid: t.id, teams };
}

async function loginRaw(base, login, password) {
  const r = await fetch(base + '/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ login, password }),
  });
  return r.status;
}

test('GET groups zwraca grupy, nieprzypisane drużyny, boiska i mapę boisk', async () => {
  const app = await startTestApp();
  try {
    const { tid } = setupTournament(app.repos);
    const r = await app.call(`/admin/tournaments/${tid}/groups`);
    assert.equal(r.status, 200);
    assert.equal(r.json.groups.length, 2);
    assert.equal(r.json.unassigned.length, 4);
    assert.equal(r.json.pitches.length, 2);
    assert.equal(typeof r.json.groupPitch, 'object');
  } finally {
    app.close();
  }
});

test('przypisanie drużyny do miejsca usuwa ją z unassigned; druga pozycja tej drużyny → 409', async () => {
  const app = await startTestApp();
  try {
    const { tid, teams } = setupTournament(app.repos);
    const groups = app.repos.groups.getGroups(tid);
    const ok = await app.call(`/admin/tournaments/${tid}/groups/slots`, {
      method: 'POST', body: { groupId: groups[0].id, slotNo: 1, teamId: teams[0].id },
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json, { ok: true });

    const after = await app.call(`/admin/tournaments/${tid}/groups`);
    assert.ok(!after.json.unassigned.some((u) => u.id === teams[0].id));

    const dup = await app.call(`/admin/tournaments/${tid}/groups/slots`, {
      method: 'POST', body: { groupId: groups[1].id, slotNo: 1, teamId: teams[0].id },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.code, 'CONFLICT');
  } finally {
    app.close();
  }
});

test('grupa z innego turnieju → 404', async () => {
  const app = await startTestApp();
  try {
    const a = setupTournament(app.repos, 'A');
    const b = setupTournament(app.repos, 'B');
    const foreignGroup = app.repos.groups.getGroups(b.tid)[0];
    const r = await app.call(`/admin/tournaments/${a.tid}/groups/slots`, {
      method: 'POST', body: { groupId: foreignGroup.id, slotNo: 1, teamId: a.teams[0].id },
    });
    assert.equal(r.status, 404);
    assert.equal(r.json.code, 'NOT_FOUND');
  } finally {
    app.close();
  }
});

test('PUT pitches i PUT /groups/:gid/pitch', async () => {
  const app = await startTestApp();
  try {
    const { tid } = setupTournament(app.repos);
    const p = await app.call(`/admin/tournaments/${tid}/pitches`, {
      method: 'PUT', body: { names: ['Boisko A', 'Boisko B', 'Boisko C'] },
    });
    assert.equal(p.status, 200);
    assert.equal(p.json.pitches.length, 3);

    const pitchId = p.json.pitches[2].id;
    const gid = app.repos.groups.getGroups(tid)[0].id;
    const g = await app.call(`/admin/groups/${gid}/pitch`, { method: 'PUT', body: { pitchId } });
    assert.equal(g.status, 200);
    assert.deepEqual(g.json, { ok: true });

    const after = await app.call(`/admin/tournaments/${tid}/groups`);
    assert.equal(after.json.groupPitch[String(gid)], pitchId);
  } finally {
    app.close();
  }
});

test('użytkownicy: lista, dodanie (201), duplikat (409), krótkie hasło (400), logowanie nowym kontem', async () => {
  const app = await startTestApp();
  try {
    const list = await app.call('/admin/users');
    assert.equal(list.status, 200);
    assert.ok(list.json.users.some((u) => u.login === 'admin'));

    const created = await app.call('/admin/users', {
      method: 'POST', body: { login: 'redaktor', password: NEW_PASSWORD },
    });
    assert.equal(created.status, 201);
    assert.equal(created.json.user.login, 'redaktor');
    assert.equal(typeof created.json.user.id, 'number');
    assert.ok(!created.text.includes(NEW_PASSWORD));
    assert.ok(!created.text.includes('scrypt'));

    const dup = await app.call('/admin/users', { method: 'POST', body: { login: 'redaktor', password: NEW_PASSWORD } });
    assert.equal(dup.status, 409);

    const short = await app.call('/admin/users', { method: 'POST', body: { login: 'krotki', password: 'abc' } });
    assert.equal(short.status, 400);

    assert.equal(await loginRaw(app.base, 'redaktor', NEW_PASSWORD), 200);
  } finally {
    app.close();
  }
});

test('PUT active: nie da się dezaktywować jedynego aktywnego konta; reaktywacja działa', async () => {
  const app = await startTestApp();
  try {
    const created = await app.call('/admin/users', { method: 'POST', body: { login: 'drugi', password: NEW_PASSWORD } });
    const drugiId = created.json.user.id;
    const adminId = app.db.prepare("SELECT id FROM users WHERE login = 'admin'").get().id;

    const off = await app.call(`/admin/users/${drugiId}/active`, { method: 'PUT', body: { active: false } });
    assert.equal(off.status, 200);

    const last = await app.call(`/admin/users/${adminId}/active`, { method: 'PUT', body: { active: false } });
    assert.equal(last.status, 409);

    const on = await app.call(`/admin/users/${drugiId}/active`, { method: 'PUT', body: { active: true } });
    assert.equal(on.status, 200);

    const bad = await app.call(`/admin/users/${drugiId}/active`, { method: 'PUT', body: { active: 'nie' } });
    assert.equal(bad.status, 400);
  } finally {
    app.close();
  }
});

test('PUT password: nowe hasło działa, stare nie; odpowiedź i audyt bez haseł', async () => {
  const app = await startTestApp();
  try {
    const created = await app.call('/admin/users', { method: 'POST', body: { login: 'zmiana', password: NEW_PASSWORD } });
    const id = created.json.user.id;
    const newPw = 'inne-dlugie-haslo-2027';

    const r = await app.call(`/admin/users/${id}/password`, { method: 'PUT', body: { password: newPw } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true });
    assert.ok(!r.text.includes(newPw));
    assert.ok(!r.text.includes('scrypt'));

    assert.equal(await loginRaw(app.base, 'zmiana', NEW_PASSWORD), 401);
    assert.equal(await loginRaw(app.base, 'zmiana', newPw), 200);

    const audit = app.db.prepare(
      "SELECT action, old_value AS oldValue, new_value AS newValue FROM audit_log WHERE action LIKE 'USER_%'"
    ).all();
    const actions = audit.map((a) => a.action);
    assert.ok(actions.includes('USER_CREATE'));
    assert.ok(actions.includes('USER_PASSWORD'));
    const blob = JSON.stringify(audit);
    assert.ok(!blob.includes(NEW_PASSWORD));
    assert.ok(!blob.includes(newPw));
    assert.ok(!blob.includes('scrypt'));
  } finally {
    app.close();
  }
});

test('brak sesji → 401; zły Origin → 403', async () => {
  const app = await startTestApp();
  try {
    const { tid } = setupTournament(app.repos);
    const noSession = await app.call(`/admin/tournaments/${tid}/groups`, { auth: false });
    assert.equal(noSession.status, 401);
    const noSessionUsers = await app.call('/admin/users', { auth: false });
    assert.equal(noSessionUsers.status, 401);

    const badOrigin = await app.call('/admin/users', {
      method: 'POST', body: { login: 'intruz', password: NEW_PASSWORD }, origin: 'https://evil.example.test',
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS c FROM users WHERE login = 'intruz'").get().c, 0);
  } finally {
    app.close();
  }
});
