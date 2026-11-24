/**
 * app/tournament-app.js — składa moduły turnieju w jeden router Express:
 *   /admin/login|logout|me          (publiczne logowanie)
 *   /admin/...                      (wymaga sesji i poprawnego Origin)
 *   /t/...                          (publiczne, tylko odczyt, bez danych osobowych)
 */
const express = require('express');
const { createAuth } = require('../auth/auth');
const { createTeamsRepo } = require('../db/repo/teams');
const { createGroupsRepo } = require('../db/repo/groups');
const { createTournamentsRepo } = require('../db/repo/tournaments');
const { createMatchesRepo } = require('../db/repo/matches');
const { createTournamentService } = require('../service/tournament');
const { errorMiddleware } = require('../routes/http');

function optional(path, factoryName) {
  try { return require(path)[factoryName]; } catch (e) { if (e.code === 'MODULE_NOT_FOUND') return null; throw e; }
}

/**
 * @param {{db:object, allowedOrigins:string[], cookieSecure?:boolean, cookiePath?:string, now?:Function, hooks?:object}} opts
 */
function createTournamentApp({ db, allowedOrigins, cookieSecure = true, cookiePath = '/push-api', now, hooks = {} }) {
  const repos = {
    teams: createTeamsRepo(db),
    groups: createGroupsRepo(db),
    tournaments: createTournamentsRepo(db),
    matches: createMatchesRepo(db),
  };
  const auth = createAuth({ db, allowedOrigins, cookieSecure, cookiePath });
  const service = createTournamentService({ db, repos, now, hooks });
  const ctx = { db, repos, auth, service };

  const router = express.Router();
  router.use('/admin', auth.router);

  const admin = express.Router();
  admin.use(auth.originGuard, auth.requireAuth);
  for (const [file, factory] of [
    ['../routes/admin-setup', 'createAdminSetupRouter'],
    ['../routes/admin-groups', 'createAdminGroupsRouter'],
    ['../routes/admin-schedule', 'createAdminScheduleRouter'],
    ['../routes/admin-results', 'createAdminResultsRouter'],
    ['../routes/admin-archive', 'createAdminArchiveRouter'],
  ]) {
    const create = optional(file, factory);
    if (create) admin.use(create(ctx));
  }
  router.use('/admin', admin);

  const createPublic = optional('../routes/public', 'createPublicRouter');
  if (createPublic) router.use('/t', createPublic(ctx));

  router.use(errorMiddleware);
  return { router, ...ctx };
}

module.exports = { createTournamentApp };
