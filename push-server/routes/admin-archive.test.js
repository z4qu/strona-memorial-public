'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, ORIGIN } = require('../test/helpers');

/** Turniej: 4 drużyny, 2 grupy po 2, awans 1 → finał. Rozgrywa wszystko do finału (bez karnych). */
async function playTournament(t, { finish = true } = {}) {
  const { service, repos } = t;
  const tr = service.createFromWizard({ year: 2027, name: 'Turniej testowy', eventDate: '2027-06-27',
    settings: { teamsCount: 4, groupsCount: 2, advancePerGroup: 1, koSize: 2, teamLimit: 4, pitchCount: 2, thirdPlaceMatch: false } }, 1);
  const ids = [];
  for (const n of ['Alfa', 'Beta', 'Gamma', 'Delta']) {
    const team = repos.teams.createTeam(tr.id, { name: n, phone: '600700800', contactPerson: 'Anna Tajna' });
    repos.teams.savePlayers(team.id, [{ name: `${n} Jeden` }, { name: `${n} Dwa` }], 12);
    ids.push(team.id);
  }
  const gs = repos.groups.getGroups(tr.id);
  repos.groups.assignSlot(gs[0].id, 1, ids[0]); repos.groups.assignSlot(gs[0].id, 2, ids[1]);
  repos.groups.assignSlot(gs[1].id, 1, ids[2]); repos.groups.assignSlot(gs[1].id, 2, ids[3]);
  service.generateSchedule(tr.id, 1);
  repos.tournaments.activate(tr.id);
  const win = (m, g = 2) => {
    const p1 = repos.teams.listPlayers(m.team1Id)[0], p2 = repos.teams.listPlayers(m.team2Id)[0];
    return service.approveResult(tr.id, m.id, { goals1: g, goals2: 0, players1: [{ playerId: p1.id, goals: g }], players2: [], own1: 0, own2: 0 }, 1);
  };
  for (const m of repos.matches.listMatches(tr.id)) win(m);
  service.confirmKnockout(tr.id, [['A1', 'B1']], {}, 1);
  if (finish) win(repos.matches.listMatches(tr.id).find((m) => m.code === 'FINAL'), 3);
  return tr.id;
}

test('archiwizacja: wymaga zatwierdzonego finału; potem tylko do odczytu, bez danych osobowych', async () => {
  const t = await startTestApp();
  const tid = await playTournament(t, { finish: false });
  const early = await t.call(`/admin/tournaments/${tid}/archive`, { method: 'POST', body: {} });
  assert.equal(early.status, 400);                                   // finał niezatwierdzony

  const fin = t.repos.matches.listMatches(tid).find((m) => m.code === 'FINAL');
  const p = t.repos.teams.listPlayers(fin.team1Id)[0];
  t.service.approveResult(tid, fin.id, { goals1: 3, goals2: 0, players1: [{ playerId: p.id, goals: 3 }], players2: [], own1: 0, own2: 0 }, 1);

  const done = await t.call(`/admin/tournaments/${tid}/archive`, { method: 'POST', body: {} });
  assert.equal(done.status, 200);
  assert.equal(done.json.summary.champion !== null, true);
  assert.equal(t.repos.tournaments.get(tid).status, 'ARCHIVED');

  const file = await t.call(`/admin/tournaments/${tid}/archive.json`);
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-disposition'), /attachment; filename="memorial-2027\.json"/);
  assert.equal(file.json.schemaVersion, 2);
  assert.ok(!file.text.includes('600700800') && !file.text.includes('Anna Tajna'));

  // publiczne archiwum dostępne bez logowania, bez danych osobowych
  const pub = await t.call('/t/archive/2027', { auth: false });
  assert.equal(pub.status, 200);
  assert.ok(!pub.text.includes('600700800'));
  const list = await t.call('/t/archive', { auth: false });
  assert.equal(list.json.editions.length, 1);

  // po archiwizacji edycja zablokowana
  const m = t.repos.matches.listMatches(tid)[0];
  assert.throws(() => t.service.approveResult(tid, m.id, { goals1: 0, goals2: 0, players1: [], players2: [], own1: 0, own2: 0 }, 1), (e) => e.code === 'CONFLICT');
  const again = await t.call(`/admin/tournaments/${tid}/archive`, { method: 'POST', body: {} });
  assert.equal(again.status, 409);                                   // już zarchiwizowany
  t.close();
});

test('kopia zapasowa bazy: plik SQLite, wymaga logowania, zapisuje wpis w dzienniku', async () => {
  const t = await startTestApp();
  const anon = await t.call('/admin/backup', { auth: false });
  assert.equal(anon.status, 401);
  const res = await fetch(`${t.base}/admin/backup`, { headers: { Cookie: (await (async () => {
    const r = await fetch(`${t.base}/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ login: 'admin', password: 'dlugie-haslo-testowe-1' }) });
    return (r.headers.get('set-cookie') || '').split(';')[0];
  })()) } });
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 15).toString(), 'SQLite format 3');
  assert.match(res.headers.get('content-disposition'), /tournament-\d{12}\.db/);
  const row = t.db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'BACKUP_DOWNLOAD'").get();
  assert.equal(row.c, 1);
  t.close();
});
