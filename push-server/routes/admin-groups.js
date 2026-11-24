'use strict';
/**
 * routes/admin-groups.js — trasy admina: grupy (miejsca, boiska) i konta użytkowników.
 * Kontrakt: routes/contract.md (sekcja admin-groups.js). Auth (originGuard, requireAuth) montuje app/tournament-app.js.
 */
const express = require('express');
const { handle, intId, bodyOf, DomainError } = require('./http');
const { audit } = require('../db/db');

function requireArray(value, label) {
  if (!Array.isArray(value)) throw new DomainError('INVALID', `Pole ${label} musi być tablicą`);
  return value;
}

function createAdminGroupsRouter(ctx) {
  const { db, repos, auth } = ctx;
  const router = express.Router();

  // ── grupy, miejsca, boiska ────────────────────────────────────────────

  router.get('/tournaments/:tid/groups', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    return {
      groups: repos.groups.getGroups(tid),
      unassigned: repos.groups.unassignedTeams(tid),
      pitches: repos.groups.getPitches(tid),
      groupPitch: repos.groups.getGroupPitchMap(tid),
    };
  }));

  router.post('/tournaments/:tid/groups/slots', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    const body = bodyOf(req);
    const groupId = intId(body.groupId, 'groupId');
    const teamId = body.teamId == null ? null : intId(body.teamId, 'teamId');
    const slotNo = body.slotNo;
    // Grupa musi należeć do turnieju z URL; inaczej traktujemy ją jak nieistniejącą.
    const belongs = repos.groups.getGroups(tid).some((g) => g.id === groupId);
    if (!belongs) throw new DomainError('NOT_FOUND', 'Nie ma takiej grupy w tym turnieju');
    repos.groups.assignSlot(groupId, slotNo, teamId);
    return { ok: true };
  }));

  router.put('/tournaments/:tid/pitches', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    const names = requireArray(bodyOf(req).names, 'names');
    return { pitches: repos.groups.setPitches(tid, names) };
  }));

  router.put('/groups/:gid/pitch', handle((req) => {
    const gid = intId(req.params.gid, 'gid');
    const pitchId = intId(bodyOf(req).pitchId, 'pitchId');
    repos.groups.setGroupPitch(gid, pitchId);
    return { ok: true };
  }));

  // ── konta użytkowników ────────────────────────────────────────────────

  router.get('/users', handle(() => ({ users: auth.listUsers() })));

  router.post('/users', handle((req, res) => {
    const body = bodyOf(req);
    const user = auth.createUser(body.login, body.password); // hasło nie trafia do audytu ani do odpowiedzi
    audit(db, { userId: req.user.id, action: 'USER_CREATE', entity: 'user', entityId: user.id,
      newValue: { login: user.login }, ip: req.ip || null });
    res.status(201).json({ user: { id: user.id, login: user.login } });
  }));

  router.put('/users/:id/password', handle((req) => {
    const id = intId(req.params.id, 'id');
    const password = bodyOf(req).password;
    auth.setPassword(id, password);
    audit(db, { userId: req.user.id, action: 'USER_PASSWORD', entity: 'user', entityId: id, ip: req.ip || null });
    return { ok: true };
  }));

  router.put('/users/:id/active', handle((req) => {
    const id = intId(req.params.id, 'id');
    const active = bodyOf(req).active;
    if (typeof active !== 'boolean') throw new DomainError('INVALID', 'Pole active musi być wartością logiczną');
    const before = auth.listUsers().find((u) => u.id === id);
    auth.setActive(id, active);
    audit(db, { userId: req.user.id, action: 'USER_ACTIVE', entity: 'user', entityId: id,
      oldValue: before ? { active: before.active } : null, newValue: { active }, ip: req.ip || null });
    return { ok: true };
  }));

  return router;
}

module.exports = { createAdminGroupsRouter };
