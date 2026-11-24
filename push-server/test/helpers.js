'use strict';
/** Pomocnik testów integracyjnych: pełna aplikacja turnieju na bazie w pamięci, serwer HTTP na losowym porcie. */
const http = require('node:http');
const express = require('express');
const { openDb } = require('../db/db');
const { createTournamentApp } = require('../app/tournament-app');

const ORIGIN = 'https://memorial.example.test';
const PASSWORD = 'dlugie-haslo-testowe-1';

async function startTestApp({ now } = {}) {
  const db = openDb(':memory:');
  const app = express();
  app.use(express.json({ limit: '64kb' }));
  const t = createTournamentApp({ db, allowedOrigins: [ORIGIN], cookieSecure: true, cookiePath: '/', now });
  app.use('/', t.router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.auth.createUser('admin', PASSWORD);

  let cookie = '';
  const call = async (path, { method = 'GET', body, auth = true, origin = ORIGIN, headers = {} } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(auth && cookie ? { Cookie: cookie } : {}),
        ...(method !== 'GET' && origin ? { Origin: origin } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let json = null;
    const text = await res.text();
    try { json = text ? JSON.parse(text) : null; } catch (_) { /* nie JSON (np. HTML wydruku) */ }
    return { status: res.status, json, text, headers: res.headers };
  };
  const login = async (user = 'admin', pass = PASSWORD) => {
    const r = await fetch(base + '/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ login: user, password: pass }) });
    cookie = (r.headers.get('set-cookie') || '').split(';')[0];
    return r.status;
  };
  await login();
  return { ...t, db, base, call, login, ORIGIN, close: () => server.close() };
}

/** Szybki szkic turnieju: 4 drużyny, 2 grupy po 2, awans 1 z grupy → półfinały. Zwraca id turnieju. */
module.exports = { startTestApp, ORIGIN, PASSWORD };
