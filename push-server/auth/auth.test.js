'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { openDb } = require('../db/db');
const { createAuth, verifyPassword, hashPassword } = require('./auth');

const ORIGIN = 'https://memorial.example.test';

async function startApp() {
  const db = openDb(':memory:');
  const auth = createAuth({ db, allowedOrigins: [ORIGIN], cookieSecure: true, cookiePath: '/push-api', loginLimit: 100 });
  const app = express();
  app.use(express.json());
  app.use('/admin', auth.router);
  app.get('/secret', auth.requireAuth, (req, res) => res.json({ user: req.user.login }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { method = 'GET', body, cookie, origin = ORIGIN } = {}) => fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(origin && method !== 'GET' ? { Origin: origin } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { db, auth, call, close: () => server.close() };
}

function cookieOf(res) {
  const raw = res.headers.get('set-cookie') || '';
  return raw.split(';')[0];
}

test('hasła: scrypt, poprawne i błędne', () => {
  const h = hashPassword('bardzo-dlugie-haslo-1');
  assert.ok(h.startsWith('scrypt$'));
  assert.equal(verifyPassword('bardzo-dlugie-haslo-1', h), true);
  assert.equal(verifyPassword('inne-haslo-123456', h), false);
  assert.equal(verifyPassword('x', 'smieci'), false);
});

test('createUser: walidacja loginu i hasła, duplikat', async () => {
  const { auth, close } = await startApp();
  assert.throws(() => auth.createUser('a', 'dlugie-haslo-123'), /Login/);
  assert.throws(() => auth.createUser('jan', 'krotkie'), /Hasło/);
  const u = auth.createUser('jan', 'dlugie-haslo-123');
  assert.ok(u.id);
  assert.throws(() => auth.createUser('JAN', 'dlugie-haslo-123'), /już istnieje/);   // login bez rozróżniania wielkości liter
  close();
});

test('logowanie, sesja, wylogowanie', async () => {
  const { auth, call, close } = await startApp();
  auth.createUser('jan', 'dlugie-haslo-123');
  assert.equal((await call('/secret')).status, 401);

  const bad = await call('/admin/login', { method: 'POST', body: { login: 'jan', password: 'zle-haslo-123456' } });
  assert.equal(bad.status, 401);

  const ok = await call('/admin/login', { method: 'POST', body: { login: 'jan', password: 'dlugie-haslo-123' } });
  assert.equal(ok.status, 200);
  const setCookie = ok.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /Path=\/push-api/);
  const cookie = cookieOf(ok);

  const me = await call('/admin/me', { cookie });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.login, 'jan');
  assert.equal((await (await call('/secret', { cookie })).json()).user, 'jan');

  const out = await call('/admin/logout', { method: 'POST', cookie });
  assert.equal(out.status, 200);
  assert.equal((await call('/secret', { cookie })).status, 401);
  close();
});

test('Origin: zapis bez dozwolonego Origin jest odrzucony', async () => {
  const { auth, call, close } = await startApp();
  auth.createUser('jan', 'dlugie-haslo-123');
  const evil = await call('/admin/login', { method: 'POST', body: { login: 'jan', password: 'dlugie-haslo-123' }, origin: 'https://evil.example' });
  assert.equal(evil.status, 403);
  const none = await call('/admin/login', { method: 'POST', body: { login: 'jan', password: 'dlugie-haslo-123' }, origin: null });
  assert.equal(none.status, 403);
  close();
});

test('konto nieaktywne nie loguje; nie można dezaktywować jedynego aktywnego', async () => {
  const { auth, call, close } = await startApp();
  const a = auth.createUser('jan', 'dlugie-haslo-123');
  assert.throws(() => auth.setActive(a.id, false), /jedynego/);
  const b = auth.createUser('ola', 'dlugie-haslo-456');
  auth.setActive(b.id, false);
  const r = await call('/admin/login', { method: 'POST', body: { login: 'ola', password: 'dlugie-haslo-456' } });
  assert.equal(r.status, 401);
  auth.setActive(b.id, true);
  const ok = await call('/admin/login', { method: 'POST', body: { login: 'ola', password: 'dlugie-haslo-456' } });
  assert.equal(ok.status, 200);
  close();
});

test('zmiana hasła wylogowuje istniejące sesje', async () => {
  const { auth, call, close } = await startApp();
  const u = auth.createUser('jan', 'dlugie-haslo-123');
  const cookie = cookieOf(await call('/admin/login', { method: 'POST', body: { login: 'jan', password: 'dlugie-haslo-123' } }));
  assert.equal((await call('/secret', { cookie })).status, 200);
  auth.setPassword(u.id, 'nowe-dlugie-haslo-1');
  assert.equal((await call('/secret', { cookie })).status, 401);
  const again = await call('/admin/login', { method: 'POST', body: { login: 'jan', password: 'nowe-dlugie-haslo-1' } });
  assert.equal(again.status, 200);
  close();
});
