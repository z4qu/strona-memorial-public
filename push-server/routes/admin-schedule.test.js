'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../test/helpers');
const { addMinutes } = require('../tournament');

const SETTINGS4 = {
  teamsCount: 4, groupsCount: 2, advancePerGroup: 1, koSize: 2, teamLimit: 4,
  pitchCount: 2, startTime: '09:00', matchMinutes: 8, breakMinutes: 3, thirdPlaceMatch: false,
};
const SETTINGS6 = {
  teamsCount: 6, groupsCount: 2, advancePerGroup: 2, koSize: 4, teamLimit: 6,
  pitchCount: 2, startTime: '09:00', matchMinutes: 8, breakMinutes: 3, thirdPlaceMatch: false,
};

/** Tworzy turniej (szkic) przez service — trasa POST /admin/tournaments nie jest jeszcze dostępna. */
function makeTournament(t, settings) {
  const userId = t.auth.listUsers()[0].id;
  const tour = t.service.createFromWizard({ year: 2027, name: 'T', eventDate: '2027-06-27', settings }, userId);
  return tour.id;
}

/** Wypełnia wszystkie miejsca grup nowymi drużynami (kolejno). */
function fillGroups(t, tid) {
  const groups = t.repos.groups.getGroups(tid);
  const slots = groups.flatMap((g) => Array.from({ length: g.size }, (_, i) => ({ groupId: g.id, slotNo: i + 1 })));
  slots.forEach((s, i) => {
    const team = t.repos.teams.createTeam(tid, { name: `Drużyna ${i + 1}` });
    t.repos.groups.assignSlot(s.groupId, s.slotNo, team.id);
  });
}

async function listMatches(t, tid) {
  const r = await t.call(`/admin/tournaments/${tid}/matches`);
  assert.equal(r.status, 200);
  return r.json.matches;
}

test('generowanie terminarza: 400 przy pustych grupach, potem 2 mecze i stan w liście', async () => {
  const t = await startTestApp();
  try {
    const tid = makeTournament(t, SETTINGS4);
    const early = await t.call(`/admin/tournaments/${tid}/schedule/generate`, { method: 'POST', body: {} });
    assert.equal(early.status, 400);

    fillGroups(t, tid);
    const gen = await t.call(`/admin/tournaments/${tid}/schedule/generate`, { method: 'POST', body: {} });
    assert.equal(gen.status, 200);
    assert.equal(gen.json.matches.length, 2);

    const list = await t.call(`/admin/tournaments/${tid}/matches`);
    assert.equal(list.status, 200);
    assert.match(list.json.now, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    assert.equal(list.json.matches.length, 2);
    const states = ['scheduled', 'in_progress', 'awaiting_result', 'approved'];
    for (const m of list.json.matches) assert.ok(states.includes(m.state), `zły state: ${m.state}`);
    const earliest = list.json.matches.map((m) => m.start).sort()[0];
    assert.equal(earliest, '2027-06-27T09:00');
  } finally {
    t.close();
  }
});

test('przesunięcie: od drugiego meczu grupy A o +10 przesuwa 2 mecze grupy A, grupa B bez zmian', async () => {
  const t = await startTestApp();
  try {
    const tid = makeTournament(t, SETTINGS6);
    fillGroups(t, tid);
    const gen = await t.call(`/admin/tournaments/${tid}/schedule/generate`, { method: 'POST', body: {} });
    assert.equal(gen.status, 200);

    const before = await listMatches(t, tid);
    const groupA = before.filter((m) => m.stage === 'GROUP' && m.groupName === 'A');
    const groupB = before.filter((m) => m.stage === 'GROUP' && m.groupName === 'B');
    assert.equal(groupA.length, 3);
    assert.equal(groupB.length, 3);

    const shift = await t.call(`/admin/tournaments/${tid}/schedule/shift`, {
      method: 'POST', body: { fromCode: groupA[1].code, minutes: 10 },
    });
    assert.equal(shift.status, 200);
    assert.equal(shift.json.changed.length, 2);
    assert.deepEqual(shift.json.changed.map((c) => c.id).sort(), [groupA[1].code, groupA[2].code].sort());

    const after = await listMatches(t, tid);
    const startOf = (list, code) => list.find((m) => m.code === code).start;
    assert.equal(startOf(after, groupA[0].code), groupA[0].start);
    assert.equal(startOf(after, groupA[1].code), addMinutes(groupA[1].start, 10));
    assert.equal(startOf(after, groupA[2].code), addMinutes(groupA[2].start, 10));
    for (const m of groupB) assert.equal(startOf(after, m.code), m.start);

    const badShift = await t.call(`/admin/tournaments/${tid}/schedule/shift`, {
      method: 'POST', body: { fromCode: groupA[1].code, minutes: '10' },
    });
    assert.equal(badShift.status, 400);
  } finally {
    t.close();
  }
});

test('ręczna zmiana godziny: zmiana startu, zły format 400, brak meczu 404', async () => {
  const t = await startTestApp();
  try {
    const tid = makeTournament(t, SETTINGS4);
    fillGroups(t, tid);
    await t.call(`/admin/tournaments/${tid}/schedule/generate`, { method: 'POST', body: {} });
    const [m] = await listMatches(t, tid);

    const ok = await t.call(`/admin/matches/${m.id}/schedule`, { method: 'PUT', body: { start: '2027-06-27T12:00' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.match.start, '2027-06-27T12:00');

    const bad = await t.call(`/admin/matches/${m.id}/schedule`, { method: 'PUT', body: { start: '27.06.2027 12:00' } });
    assert.equal(bad.status, 400);

    const missing = await t.call('/admin/matches/999999/schedule', { method: 'PUT', body: { start: '2027-06-27T12:00' } });
    assert.equal(missing.status, 404);
  } finally {
    t.close();
  }
});

test('drabinka: kwalifikacje, podgląd, błąd duplikatu, zatwierdzenie par', async () => {
  const t = await startTestApp();
  try {
    const tid = makeTournament(t, SETTINGS6);
    fillGroups(t, tid);
    await t.call(`/admin/tournaments/${tid}/schedule/generate`, { method: 'POST', body: {} });

    const ko = await t.call(`/admin/tournaments/${tid}/knockout`);
    assert.equal(ko.status, 200);
    assert.deepEqual(ko.json.qualified, ['A1', 'A2', 'B1', 'B2']);
    assert.deepEqual(ko.json.pairs, []);

    const pairs = [['A1', 'B2'], ['B1', 'A2']];
    const preview = await t.call(`/admin/tournaments/${tid}/knockout/preview`, { method: 'POST', body: { pairs } });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.ok, true);
    assert.deepEqual(preview.json.bracket.map((b) => b.id).sort(), ['FINAL', 'SF1', 'SF2']);
    assert.deepEqual(preview.json.warnings, []);

    const dup = await t.call(`/admin/tournaments/${tid}/knockout/preview`, {
      method: 'POST', body: { pairs: [['A1', 'B2'], ['A1', 'B2']] },
    });
    assert.equal(dup.status, 200);
    assert.equal(dup.json.ok, false);
    assert.ok(Array.isArray(dup.json.errors) && dup.json.errors.length > 0);

    const badShape = await t.call(`/admin/tournaments/${tid}/knockout/preview`, {
      method: 'POST', body: { pairs: ['A1', 'B2'] },
    });
    assert.equal(badShape.status, 400);

    const confirm = await t.call(`/admin/tournaments/${tid}/knockout/confirm`, { method: 'POST', body: { pairs } });
    assert.equal(confirm.status, 200);

    const after = await t.call(`/admin/tournaments/${tid}/knockout`);
    assert.deepEqual(after.json.pairs, pairs);
    assert.deepEqual(after.json.matches.map((m) => m.code).sort(), ['FINAL', 'SF1', 'SF2']);
  } finally {
    t.close();
  }
});

test('autoryzacja: brak sesji → 401, zły Origin → 403', async () => {
  const t = await startTestApp();
  try {
    const tid = makeTournament(t, SETTINGS4);
    const noAuth = await t.call(`/admin/tournaments/${tid}/matches`, { auth: false });
    assert.equal(noAuth.status, 401);

    const badOrigin = await t.call(`/admin/tournaments/${tid}/schedule/generate`, {
      method: 'POST', body: {}, origin: 'https://evil.example.test',
    });
    assert.equal(badOrigin.status, 403);
  } finally {
    t.close();
  }
});
