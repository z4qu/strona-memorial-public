'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('../test/helpers');

const PHONE = '600700800';
const CONTACT = 'Anna Tajna';

function makeActive(t, settings = { teamLimit: 2 }) {
  const { id } = t.repos.tournaments.create({ year: 2027, name: 'T', eventDate: '2027-06-27', settings });
  t.repos.tournaments.activate(id);
  return id;
}

test('/state: ogłoszenia w odpowiedzi, bez pól spoza {text,url}', async () => {
  const t = await startTestApp();
  try {
    const tid = makeActive(t);
    t.repos.tournaments.updateSettings(tid, { announcements: [{ text: 'Ogłoszenie', url: 'https://example.pl' }, { text: 'Bez linku' }] });
    const r = await t.call('/t/state', { auth: false });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.announcements, [{ text: 'Ogłoszenie', url: 'https://example.pl' }, { text: 'Bez linku', url: '' }]);
  } finally { t.close(); }
});

test('/state: brak aktywnego turnieju → 404', async () => {
  const t = await startTestApp();
  try {
    const r = await t.call('/t/state', { auth: false });
    assert.equal(r.status, 404);
    assert.deepEqual(r.json, { error: 'Brak aktywnego turnieju' });
  } finally { t.close(); }
});

test('/state: 200 z ETag, If-None-Match → 304, brak danych osobowych', async () => {
  const t = await startTestApp();
  try {
    const tid = makeActive(t);
    t.repos.teams.createTeam(tid, { name: 'Alfa', phone: PHONE, contactPerson: CONTACT });
    const r = await t.call('/t/state', { auth: false });
    assert.equal(r.status, 200);
    const etag = r.headers.get('etag');
    assert.ok(etag, 'brak nagłówka ETag');
    assert.equal(r.headers.get('cache-control'), 'no-cache');
    assert.equal(r.json.tournament.id, tid);
    assert.ok(!r.text.includes(PHONE), 'telefon w /state');
    assert.ok(!r.text.includes(CONTACT), 'kontakt w /state');

    const r2 = await t.call('/t/state', { auth: false, headers: { 'If-None-Match': etag } });
    assert.equal(r2.status, 304);
    assert.equal(r2.text, '');
  } finally { t.close(); }
});

test('/teams: tylko dozwolone pola, rezerwa, brak danych osobowych', async () => {
  const t = await startTestApp();
  try {
    const r0 = await t.call('/t/teams', { auth: false });
    assert.equal(r0.status, 404);

    const tid = makeActive(t, { teamLimit: 2 });
    for (const name of ['Alfa', 'Beta', 'Gamma']) {
      t.repos.teams.createTeam(tid, { name, phone: PHONE, contactPerson: CONTACT });
    }
    const r = await t.call('/t/teams', { auth: false });
    assert.equal(r.status, 200);
    assert.equal(r.json.teams.length, 3);
    for (const team of r.json.teams) {
      assert.deepEqual(Object.keys(team).sort(), ['isReserve', 'listNo', 'name', 'registeredAt']);
    }
    assert.equal(r.json.teams[2].isReserve, true);
    assert.equal(r.json.teams[0].isReserve, false);
    assert.ok(!r.text.includes(PHONE), 'telefon w /teams');
    assert.ok(!r.text.includes(CONTACT), 'kontakt w /teams');
  } finally { t.close(); }
});

test('/archive: lista, edycja po roku, 404 i 400 dla złych lat', async () => {
  const t = await startTestApp();
  try {
    const tid = makeActive(t);
    const archiveObj = { schemaVersion: 1, edition: { year: 2027 } };
    t.repos.tournaments.archive(tid, archiveObj);

    const list = await t.call('/t/archive', { auth: false });
    assert.equal(list.status, 200);
    assert.equal(list.json.editions.length, 1);
    assert.equal(list.json.editions[0].year, 2027);

    const one = await t.call('/t/archive/2027', { auth: false });
    assert.equal(one.status, 200);
    assert.deepEqual(one.json, archiveObj);

    const missing = await t.call('/t/archive/1999', { auth: false });
    assert.equal(missing.status, 404);

    const bad = await t.call('/t/archive/abc', { auth: false });
    assert.equal(bad.status, 400);
  } finally { t.close(); }
});

test('metody inne niż GET nie istnieją → 404', async () => {
  const t = await startTestApp();
  try {
    const r = await t.call('/t/state', { auth: false, method: 'POST', body: {} });
    assert.equal(r.status, 404);
  } finally { t.close(); }
});
