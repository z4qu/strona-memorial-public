'use strict';
/**
 * routes/admin-setup.js — trasy administracyjne: turnieje, ustawienia, drużyny, zawodnicy i sztab.
 * Kontrakt: routes/contract.md (sekcja routes/admin-setup.js). Auth (originGuard, requireAuth) montuje app/tournament-app.js.
 */
const express = require('express');
const engine = require('../tournament');
const { handle, intId, bodyOf, DomainError } = require('./http');

function createAdminSetupRouter(ctx) {
  const { repos, service } = ctx;
  const router = express.Router();

  function mustTournament(tid) {
    const t = repos.tournaments.get(tid);
    if (!t) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
    return t;
  }

  /** Turniej z parametru :tid; brak → NOT_FOUND. */
  function tournamentOf(req) {
    return mustTournament(intId(req.params.tid, 'turniej'));
  }

  function mustTeam(id) {
    const team = repos.teams.getTeam(id);
    if (!team) throw new DomainError('NOT_FOUND', 'Nie ma takiej drużyny');
    return team;
  }

  /** Drużyna z :id; limit zawodników bierze się z turnieju, do którego drużyna należy. */
  function teamOf(req) {
    return mustTeam(intId(req.params.id, 'drużyna'));
  }

  function requireArray(value, field) {
    if (!Array.isArray(value)) throw new DomainError('INVALID', `Pole ${field} musi być tablicą`);
    return value;
  }

  // ── turnieje ──────────────────────────────────────────────────────────
  router.get('/tournaments', handle(() => repos.tournaments.list()));

  router.post('/tournaments', handle((req, res) => {
    const t = service.createFromWizard(bodyOf(req), req.user.id);
    res.status(201).json(t);
  }));

  router.get('/tournaments/:tid', handle((req) => {
    const t = tournamentOf(req);
    return { tournament: t, checklist: service.checklist(t.id) };
  }));

  router.put('/tournaments/:tid/info', handle((req) => {
    const t = tournamentOf(req);
    return repos.tournaments.updateInfo(t.id, bodyOf(req));
  }));

  router.put('/tournaments/:tid/settings', handle((req) => {
    const t = tournamentOf(req);
    return service.updateSettings(t.id, bodyOf(req), req.user.id);
  }));

  router.post('/tournaments/:tid/activate', handle((req) => {
    const t = tournamentOf(req);
    return repos.tournaments.activate(t.id);
  }));

  router.delete('/tournaments/:tid', handle((req) => {
    const t = tournamentOf(req);
    repos.tournaments.remove(t.id);
    return { ok: true };
  }));

  /** Sprawdzenie ustawień przed utworzeniem turnieju (kreator). */
  router.post('/setup/validate', handle((req) => {
    const cfg = bodyOf(req);
    const validation = engine.validateConfig(cfg);
    const combinations = Number.isInteger(cfg.teamsCount) ? engine.validCombinations(cfg.teamsCount) : [];
    return { validation, combinations };
  }));

  // ── drużyny turnieju ──────────────────────────────────────────────────
  router.get('/tournaments/:tid/teams', handle((req) => {
    const t = tournamentOf(req);
    const teams = repos.teams.listTeams(t.id, t.settings.teamLimit);
    const out = req.query.roster === '1'
      ? teams.map((team) => ({ ...team, players: repos.teams.listPlayers(team.id), staff: repos.teams.listStaff(team.id) }))
      : teams;
    return { teams: out, teamLimit: t.settings.teamLimit };
  }));

  router.post('/tournaments/:tid/teams', handle((req, res) => {
    const t = tournamentOf(req);
    const team = repos.teams.createTeam(t.id, bodyOf(req));
    res.status(201).json(team);
  }));

  // ── drużyna po id ─────────────────────────────────────────────────────
  router.get('/teams/:id', handle((req) => {
    const team = teamOf(req);
    return {
      team,
      players: repos.teams.listPlayers(team.id),
      staff: repos.teams.listStaff(team.id),
      maxPlayers: mustTournament(team.tournamentId).settings.maxPlayers,
    };
  }));

  router.put('/teams/:id', handle((req) => {
    const team = teamOf(req);
    const { expectedVersion, ...patch } = bodyOf(req);
    return repos.teams.updateTeam(team.id, patch, expectedVersion);
  }));

  router.delete('/teams/:id', handle((req) => {
    const team = teamOf(req);
    repos.teams.deleteTeam(team.id);
    return { ok: true };
  }));

  router.put('/teams/:id/players', handle((req) => {
    const team = teamOf(req);
    const body = bodyOf(req);
    requireArray(body.players, 'players');
    const t = mustTournament(team.tournamentId);
    const players = repos.teams.savePlayers(team.id, body.players, t.settings.maxPlayers);
    return { players };
  }));

  router.put('/teams/:id/staff', handle((req) => {
    const team = teamOf(req);
    const body = bodyOf(req);
    requireArray(body.staff, 'staff');
    const staff = repos.teams.saveStaff(team.id, body.staff);
    return { staff };
  }));

  return router;
}

module.exports = { createAdminSetupRouter };
