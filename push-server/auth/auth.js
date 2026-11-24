/**
 * auth.js — logowanie administratorów turnieju (bez ról: każde konto ma pełny dostęp).
 *  - hasła: scrypt (node:crypto), porównanie w stałym czasie,
 *  - sesje: losowy identyfikator w ciasteczku HttpOnly/SameSite=Strict; w bazie tylko sha256 identyfikatora,
 *  - zapisy wymagają poprawnego nagłówka Origin (ochrona przed CSRF),
 *  - limit prób logowania.
 */
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { nowIso, audit, DomainError } = require('../db/db');

const COOKIE_NAME = 'mid';
const MIN_PASSWORD = 12;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const [alg, N, r, p, saltHex, hashHex] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, { N: +N, r: +r, p: +p });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch (_) {
    return false;
  }
}

// Stały, nieistniejący hash — porównujemy z nim, gdy login nie istnieje (wyrównanie czasu odpowiedzi).
const DUMMY_HASH = hashPassword('dummy-password-for-timing');

function sha256(s) {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function clientIp(req) {
  return req.ip || (req.socket && req.socket.remoteAddress) || null;
}

/**
 * @param {{db:object, allowedOrigins:string[], cookieSecure?:boolean, cookiePath?:string, sessionHours?:number, loginLimit?:number}} opts
 */
function createAuth({ db, allowedOrigins = [], cookieSecure = true, cookiePath = '/push-api', sessionHours = 12, loginLimit = 10 }) {
  const origins = new Set(allowedOrigins.map((o) => String(o).replace(/\/+$/, '').toLowerCase()).filter(Boolean));

  // ── użytkownicy ───────────────────────────────────────────────────────
  function validateLogin(login) {
    return typeof login === 'string' && /^[A-Za-z0-9._-]{3,40}$/.test(login);
  }
  function validatePassword(password) {
    return typeof password === 'string' && password.length >= MIN_PASSWORD && password.length <= 200;
  }

  function createUser(login, password) {
    if (!validateLogin(login)) throw new DomainError('INVALID', 'Login: 3–40 znaków (litery, cyfry, . _ -)');
    if (!validatePassword(password)) throw new DomainError('INVALID', `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków`);
    try {
      const info = db.prepare('INSERT INTO users (login, password_hash, active, created_at) VALUES (?,?,1,?)')
        .run(login, hashPassword(password), nowIso());
      return { id: Number(info.lastInsertRowid), login };
    } catch (e) {
      if (/UNIQUE/i.test(String(e.message))) throw new DomainError('CONFLICT', 'Taki login już istnieje');
      throw e;
    }
  }

  function listUsers() {
    return db.prepare('SELECT id, login, active, created_at AS createdAt, last_login AS lastLogin FROM users ORDER BY id').all()
      .map((u) => ({ ...u, active: !!u.active }));
  }

  function setPassword(userId, password) {
    if (!validatePassword(password)) throw new DomainError('INVALID', `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków`);
    const info = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), userId);
    if (!info.changes) throw new DomainError('NOT_FOUND', 'Nie ma takiego użytkownika');
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId); // wylogowanie ze wszystkich urządzeń
  }

  function setActive(userId, active) {
    if (!active) {
      const left = db.prepare('SELECT COUNT(*) AS c FROM users WHERE active = 1 AND id != ?').get(userId).c;
      if (left === 0) throw new DomainError('CONFLICT', 'Nie można dezaktywować jedynego aktywnego konta');
    }
    const info = db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, userId);
    if (!info.changes) throw new DomainError('NOT_FOUND', 'Nie ma takiego użytkownika');
    if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  // ── sesje ─────────────────────────────────────────────────────────────
  function startSession(userId, req) {
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(nowIso());
    const sid = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + sessionHours * 3600 * 1000).toISOString();
    const ua = sha256(String(req.headers['user-agent'] || ''));
    db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at, created_at, ip, ua_hash) VALUES (?,?,?,?,?,?)')
      .run(sha256(sid), userId, expires, nowIso(), clientIp(req), ua);
    return { sid, maxAge: sessionHours * 3600 };
  }

  function cookieHeader(value, maxAge) {
    const parts = [`${COOKIE_NAME}=${value}`, 'HttpOnly', 'SameSite=Strict', `Path=${cookiePath}`, `Max-Age=${maxAge}`];
    if (cookieSecure) parts.push('Secure');
    return parts.join('; ');
  }

  function readSession(req) {
    const sid = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (!sid || !/^[0-9a-f]{64}$/.test(sid)) return null;
    const row = db.prepare(
      `SELECT s.user_id AS userId, s.expires_at AS expiresAt, u.login, u.active
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`
    ).get(sha256(sid));
    if (!row || !row.active || row.expiresAt < nowIso()) return null;
    return { userId: row.userId, login: row.login, sid };
  }

  // ── middleware ────────────────────────────────────────────────────────
  /** Zapisy (POST/PUT/PATCH/DELETE) tylko z dozwolonym Origin. */
  function originGuard(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = String(req.headers.origin || '').replace(/\/+$/, '').toLowerCase();
    if (!origin || !origins.has(origin)) return res.status(403).json({ error: 'Niedozwolone źródło żądania' });
    next();
  }

  function requireAuth(req, res, next) {
    const s = readSession(req);
    if (!s) return res.status(401).json({ error: 'Wymagane logowanie' });
    req.user = { id: s.userId, login: s.login };
    next();
  }

  // ── router: /login /logout /me ────────────────────────────────────────
  const router = express.Router();
  const loginLimiter = rateLimit({ windowMs: 15 * 60_000, max: loginLimit, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Zbyt wiele prób logowania — spróbuj za kilkanaście minut' } });

  router.post('/login', loginLimiter, originGuard, (req, res) => {
    const { login, password } = req.body || {};
    if (typeof login !== 'string' || typeof password !== 'string' || password.length > 200) {
      return res.status(400).json({ error: 'Podaj login i hasło' });
    }
    const user = db.prepare('SELECT id, login, password_hash AS hash, active FROM users WHERE login = ?').get(login);
    const ok = verifyPassword(password, user ? user.hash : DUMMY_HASH) && !!user && !!user.active;
    if (!ok) {
      audit(db, { action: 'LOGIN_FAIL', entity: 'user', newValue: { login: String(login).slice(0, 40) }, ip: clientIp(req) });
      return res.status(401).json({ error: 'Nieprawidłowy login lub hasło' });
    }
    const { sid, maxAge } = startSession(user.id, req);
    db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(nowIso(), user.id);
    audit(db, { userId: user.id, action: 'LOGIN', entity: 'user', entityId: user.id, ip: clientIp(req) });
    res.setHeader('Set-Cookie', cookieHeader(sid, maxAge));
    res.json({ ok: true, user: { id: user.id, login: user.login } });
  });

  router.post('/logout', originGuard, (req, res) => {
    const sid = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (sid) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha256(sid));
    res.setHeader('Set-Cookie', cookieHeader('', 0));
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    const s = readSession(req);
    if (!s) return res.status(401).json({ error: 'Wymagane logowanie' });
    res.json({ user: { id: s.userId, login: s.login } });
  });

  return { router, requireAuth, originGuard, createUser, listUsers, setPassword, setActive, hashPassword, verifyPassword };
}

module.exports = { createAuth, hashPassword, verifyPassword, parseCookies, MIN_PASSWORD };
