/**
 * routes/http.js — wspólne pomocniki tras: mapowanie błędów domenowych na HTTP i parsowanie parametrów.
 */
const { DomainError } = require('../db/db');

const STATUS = { INVALID: 400, NOT_FOUND: 404, CONFLICT: 409, FORBIDDEN: 403 };

function sendError(res, err) {
  if (err instanceof DomainError) {
    const body = { error: err.message, code: err.code };
    if (Array.isArray(err.details)) body.details = err.details;
    return res.status(STATUS[err.code] || 400).json(body);
  }
  console.error('[routes] błąd serwera:', err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err);
  return res.status(500).json({ error: 'Błąd serwera' });
}

/** Opakowuje handler: zwrócona wartość → JSON (status 200), wyjątek → sendError. Handler może sam odpowiedzieć (res.status(201).json(...)). */
function handle(fn) {
  return (req, res) => {
    try {
      const out = fn(req, res);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (e) {
      sendError(res, e);
    }
  };
}

/** Liczba całkowita dodatnia z parametru ścieżki/zapytania; inaczej INVALID. */
function intId(value, label = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new DomainError('INVALID', `Nieprawidłowy parametr: ${label}`);
  return n;
}

/** Ciało żądania jako obiekt (nigdy undefined). */
function bodyOf(req) {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

/** Middleware błędów Express (np. zły JSON → 400). */
function errorMiddleware(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (res.headersSent) return next(err);
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    return res.status(err.type === 'entity.too.large' ? 413 : 400).json({ error: 'Nieprawidłowe dane żądania' });
  }
  return sendError(res, err);
}

module.exports = { sendError, handle, intId, bodyOf, errorMiddleware, DomainError };
