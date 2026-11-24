'use strict';
/**
 * routes/public.js — publiczne, tylko-do-odczytu trasy turnieju (montowane pod /t).
 * Bez danych osobowych (telefony, kontakty, płatności) — tylko pola zwracane przez serwis i repo.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { handle, intId } = require('./http');

/** Czy nagłówek If-None-Match zawiera dokładnie bieżący ETag (obsługuje listę i prefiks W/). */
function ifNoneMatchHas(header, etag) {
  if (!header) return false;
  return String(header).split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag);
}

/** @param {{repos: object, service: object}} ctx */
function createPublicRouter(ctx) {
  const { repos, service } = ctx;
  const router = express.Router();

  router.use(rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'Zbyt wiele żądań' }),
  }));

  router.get('/state', handle((req, res) => {
    const active = repos.tournaments.getActive();
    if (!active) {
      res.status(404).json({ error: 'Brak aktywnego turnieju' });
      return undefined;
    }
    const { state, etag } = service.publicState(active.id);
    res.set('ETag', etag);
    res.set('Cache-Control', 'no-cache');
    if (ifNoneMatchHas(req.get('If-None-Match'), etag)) {
      res.status(304).end();
      return undefined;
    }
    return state;
  }));

  router.get('/teams', handle((req, res) => {
    const active = repos.tournaments.getActive();
    if (!active) {
      res.status(404).json({ error: 'Brak aktywnego turnieju' });
      return undefined;
    }
    return { teamLimit: active.settings.teamLimit, teams: repos.teams.listPublicTeams(active.id, active.settings.teamLimit) };
  }));

  router.get('/archive', handle(() => ({ editions: repos.tournaments.listArchive() })));

  router.get('/archive/:year', handle((req, res) => {
    const year = intId(req.params.year, 'year');
    const edition = repos.tournaments.listArchive().find((e) => e.year === year);
    const archive = edition ? repos.tournaments.getArchive(edition.id) : null;
    if (!archive) {
      res.status(404).json({ error: 'Brak archiwum dla tego roku' });
      return undefined;
    }
    return archive;
  }));

  return router;
}

module.exports = { createPublicRouter };
