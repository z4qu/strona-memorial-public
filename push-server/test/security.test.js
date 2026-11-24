'use strict';
/**
 * test/security.test.js — automatyczny przegląd bezpieczeństwa API turnieju.
 * Trasy są wyliczane z routera Express (app.router.stack), więc trasy dodane w przyszłości są sprawdzane same.
 * Każdy test działa na własnej instancji aplikacji (osobny limiter logowania i publiczny).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp, ORIGIN, PASSWORD } = require('./helpers');

const PHONE = '600700800';
const CONTACT = 'Anna Tajna';
const NOTE = 'tajna-notatka';
const EVIL = 'https://evil.example';
const INJECTION = "x'); DROP TABLE teams; --";
const PUBLIC_FORBIDDEN = [PHONE, CONTACT, NOTE, 'phone', 'contactPerson', 'scrypt$', 'password'];
const ADMIN_FORBIDDEN = ['scrypt$', 'password_hash'];
const AUTH_EXCLUDED = new Set(['POST /admin/login', 'POST /admin/logout', 'GET /admin/me']);
const MUTATING = ['POST', 'PUT', 'DELETE'];
const PREFIXES = ['/admin', '/t'];

/** Wszystkie statusy zebrane we wszystkich testach (do przeglądu odpowiedzi 500). */
const statuses = [];

// ── wyliczanie tras z routera Express 4 ─────────────────────────────────
function walk(stack, prefix, out) {
  for (const layer of stack) {
    if (layer.route) {
      for (const [method, on] of Object.entries(layer.route.methods)) {
        if (on) out.push({ method: method.toUpperCase(), path: prefix + layer.route.path });
      }
    } else if (layer.name === 'router' && layer.handle && Array.isArray(layer.handle.stack)) {
      walk(layer.handle.stack, prefix, out);
    }
  }
}

function listRoutes(router) {
  const out = [];
  for (const layer of router.stack) {
    if (layer.name !== 'router' || !layer.handle || !Array.isArray(layer.handle.stack)) continue;
    const prefix = PREFIXES.find((p) => layer.regexp.test(`${p}/`));
    if (prefix) walk(layer.handle.stack, prefix, out);
  }
  const seen = new Set();
  return out.filter((r) => {
    const key = `${r.method} ${r.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const adminRoutes = (routes) => routes.filter((r) => r.path.startsWith('/admin/'));
const publicRoutes = (routes) => routes.filter((r) => r.path.startsWith('/t/'));
const adminProtected = (routes) => adminRoutes(routes).filter((r) => !AUTH_EXCLUDED.has(`${r.method} ${r.path}`));
const concrete = (path, value = '1') => path.replace(/:[A-Za-z]+/g, value);

// ── pomocniki ───────────────────────────────────────────────────────────
/** Dane testowe: turniej o id 1 (aktywny), 4 drużyny; pierwsza ma telefon, osobę kontaktową i notatkę. */
function seed(app) {
  const t = app.service.createFromWizard({ year: 2027, name: 'Test bezpieczeństwa', eventDate: '2027-06-27',
    settings: { teamsCount: 4, groupsCount: 2, advancePerGroup: 1, koSize: 2, teamLimit: 8, pitchCount: 2 } }, 1);
  if (t.id !== 1) throw new Error(`Oczekiwano turnieju o id 1, jest ${t.id}`);
  ['Drużyna 1', 'Drużyna 2', 'Drużyna 3', 'Drużyna 4'].forEach((name, i) => {
    app.repos.teams.createTeam(t.id, i === 0 ? { name, phone: PHONE, contactPerson: CONTACT, note: NOTE } : { name });
  });
  app.repos.tournaments.activate(t.id);
}

async function withApp(fn, { seeded = true } = {}) {
  const app = await startTestApp();
  try {
    if (seeded) seed(app);
    return await fn(app);
  } finally {
    app.close();
  }
}

/** Wywołanie przez helper (z sesją, chyba że auth:false) z zapisem statusu. */
async function rec(app, method, path, opts = {}) {
  const r = await app.call(path, { method, origin: ORIGIN, ...opts });
  statuses.push({ method, path, status: r.status });
  return r;
}

/** Surowe ciało (np. zepsuty JSON) — helper zawsze serializuje body, więc używamy fetch. */
async function rawCall(app, cookie, method, path, rawBody) {
  const r = await fetch(app.base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: ORIGIN },
    body: rawBody,
  });
  await r.text();
  statuses.push({ method, path, status: r.status });
  return r.status;
}

async function sessionCookie(app) {
  const r = await fetch(app.base + '/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ login: 'admin', password: PASSWORD }),
  });
  await r.text();
  return (r.headers.get('set-cookie') || '').split(';')[0];
}

// ── testy ───────────────────────────────────────────────────────────────
test('wyliczanie: trasy z routera Express (co najmniej 30)', async () => {
  const app = await startTestApp();
  try {
    const routes = listRoutes(app.router);
    console.log(`[security] wyliczono tras: ${routes.length} (admin: ${adminRoutes(routes).length}, publiczne: ${publicRoutes(routes).length})`);
    assert.ok(routes.length >= 30, `Wyliczono tylko ${routes.length} tras — wyliczanie jest zepsute`);
  } finally {
    app.close();
  }
});

test('(1) Autoryzacja: każda trasa admina bez sesji zwraca 401', () => withApp(async (app) => {
  const routes = adminProtected(listRoutes(app.router));
  assert.ok(routes.length > 0);
  const bad = [];
  for (const r of routes) {
    const res = await rec(app, r.method, concrete(r.path), { auth: false });
    if (res.status !== 401) bad.push(`${r.method} ${r.path} -> ${res.status}`);
  }
  assert.deepEqual(bad, [], 'Trasy admina dostępne bez sesji');
}));

test('(2) Origin: POST/PUT/DELETE admina z sesją i złym lub brakującym Origin zwraca 403', () => withApp(async (app) => {
  const routes = adminRoutes(listRoutes(app.router)).filter((r) => MUTATING.includes(r.method));
  assert.ok(routes.length > 0);
  const bad = [];
  for (const r of routes) {
    const evil = await rec(app, r.method, concrete(r.path), { origin: EVIL });
    if (evil.status !== 403) bad.push(`${r.method} ${r.path} (zły Origin) -> ${evil.status}`);
    const none = await rec(app, r.method, concrete(r.path), { origin: null });
    if (none.status !== 403) bad.push(`${r.method} ${r.path} (bez Origin) -> ${none.status}`);
  }
  assert.deepEqual(bad, [], 'Zapis z niedozwolonym Origin nie jest odrzucony');
}));

test('(3) Metody publiczne: trasy /t/* tylko GET; POST/PUT/DELETE → 404', () => withApp(async (app) => {
  const pub = publicRoutes(listRoutes(app.router));
  assert.ok(pub.length >= 4, 'Brak tras publicznych');
  const notGet = pub.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(notGet, [], 'Publiczna trasa obsługuje metodę inną niż GET');
  const bad = [];
  for (const path of [...new Set(pub.map((r) => r.path))]) {
    for (const m of MUTATING) {
      const res = await rec(app, m, concrete(path), { auth: false });
      if (res.status !== 404) bad.push(`${m} ${path} -> ${res.status}`);
    }
  }
  assert.deepEqual(bad, [], 'Publiczna trasa przyjmuje zapis');
}));

test('(4) Publiczne odpowiedzi GET /t/* nie zawierają danych osobowych', () => withApp(async (app) => {
  const pub = publicRoutes(listRoutes(app.router)).filter((r) => r.method === 'GET');
  const state = await rec(app, 'GET', '/t/state', { auth: false });
  const teams = await rec(app, 'GET', '/t/teams', { auth: false });
  assert.equal(state.status, 200, 'Kontrola: /t/state powinna działać przy aktywnym turnieju');
  assert.equal(teams.status, 200, 'Kontrola: /t/teams powinna działać przy aktywnym turnieju');
  const leaks = [];
  for (const r of pub) {
    const res = await rec(app, 'GET', concrete(r.path), { auth: false });
    if (res.status === 500) continue; // obsłuży test (10)
    for (const word of PUBLIC_FORBIDDEN) {
      if (res.text.includes(word)) leaks.push(`GET ${r.path} zawiera „${word}”`);
    }
  }
  assert.deepEqual(leaks, [], 'Publiczna odpowiedź zawiera dane osobowe lub hash');
}));

test('(5) Brak haseł i hashy w odpowiedziach GET admina', () => withApp(async (app) => {
  // /admin/backup to świadomie pełna kopia bazy (sekret, wymaga logowania) — wyjątek
  const gets = adminRoutes(listRoutes(app.router)).filter((r) => r.method === 'GET' && r.path !== '/admin/backup');
  assert.ok(gets.length > 0);
  const ok = await rec(app, 'GET', '/admin/tournaments');
  assert.equal(ok.status, 200, 'Kontrola: zalogowany GET /admin/tournaments powinien działać');
  const leaks = [];
  for (const r of gets) {
    const res = await rec(app, 'GET', concrete(r.path));
    for (const word of ADMIN_FORBIDDEN) {
      if (res.text.includes(word)) leaks.push(`GET ${r.path} zawiera „${word}”`);
    }
  }
  assert.deepEqual(leaks, [], 'Odpowiedź admina zawiera hash lub hasło');
}));

test('(6) Wstrzyknięcie SQL: nazwa drużyny i parametry zapytania są bezpieczne', () => withApp(async (app) => {
  const tableExists = () => app.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='teams'").get();
  const countTeams = () => app.db.prepare('SELECT COUNT(*) AS c FROM teams').get().c;
  const before = countTeams();

  const created = await rec(app, 'POST', '/admin/tournaments/1/teams', { body: { name: INJECTION } });
  assert.ok([201, 400].includes(created.status), `POST teams z wstrzyknięciem → ${created.status}`);
  assert.ok(tableExists(), 'Tabela teams została usunięta');
  if (created.status === 201) {
    assert.equal(created.json.name, INJECTION, 'Nazwa nie została zapisana dosłownie');
    assert.equal(countTeams(), before + 1);
    const list = await rec(app, 'GET', '/admin/tournaments/1/teams');
    assert.ok(list.json.teams.some((t) => t.name === INJECTION), 'Zapisana nazwa nie wraca dosłownie z listy');
  } else {
    assert.equal(countTeams(), before);
  }

  const enc = encodeURIComponent(INJECTION);
  const getRoutes = adminRoutes(listRoutes(app.router)).filter((r) => r.method === 'GET');
  const bad = [];
  for (const r of getRoutes) {
    const res = await rec(app, 'GET', `${concrete(r.path)}?scope=${enc}&roster=${enc}`);
    if (res.status === 500) bad.push(`GET ${r.path} -> 500`);
  }
  assert.deepEqual(bad, [], 'Parametry zapytania z wstrzyknięciem dają 500');
  assert.ok(tableExists(), 'Tabela teams została usunięta przez zapytanie GET');
  assert.ok(countTeams() >= before, 'Liczba drużyn spadła po zapytaniach GET');
}));

test('(7) Limit logowania: po wielu błędnych próbach pojawia się 429', () => withApp(async (app) => {
  const codes = [];
  for (let i = 0; i < 12; i++) {
    const res = await rec(app, 'POST', '/admin/login', {
      auth: false, body: { login: 'admin', password: 'zle-haslo-testowe-99' },
    });
    codes.push(res.status);
  }
  assert.ok(codes.includes(429), `Brak limitu logowania; statusy: ${codes.join(',')}`);
}, { seeded: false }));

test('(8) Błędny JSON na trasach admina zwraca 400 (nie 500)', () => withApp(async (app) => {
  const cookie = await sessionCookie(app);
  const routes = adminRoutes(listRoutes(app.router)).filter((r) => MUTATING.includes(r.method));
  const bad = [];
  for (const r of routes) {
    const status = await rawCall(app, cookie, r.method, concrete(r.path), '{zepsute');
    if (status !== 400) bad.push(`${r.method} ${r.path} -> ${status}`);
  }
  assert.deepEqual(bad, [], 'Zepsuty JSON nie daje 400');
}));

test('(9) Id nieliczbowe (abc) na trasach admina zwraca 400 lub 404', () => withApp(async (app) => {
  const routes = adminRoutes(listRoutes(app.router)).filter((r) => /:[A-Za-z]+/.test(r.path));
  assert.ok(routes.length > 0);
  const bad = [];
  for (const r of routes) {
    const res = await rec(app, r.method, concrete(r.path, 'abc'));
    if (res.status !== 400 && res.status !== 404) bad.push(`${r.method} ${r.path} -> ${res.status}`);
  }
  assert.deepEqual(bad, [], 'Nieliczbowy id nie daje 400/404');
}));

test('(10) Przegląd: żadna z zebranych odpowiedzi nie jest 500', () => {
  assert.ok(statuses.length > 100, `Zebrano tylko ${statuses.length} odpowiedzi — przegląd jest niepełny`);
  const fives = statuses.filter((s) => s.status === 500);
  assert.deepEqual(fives.map((s) => `${s.method} ${s.path}`), [], 'Odpowiedzi 500');
});
