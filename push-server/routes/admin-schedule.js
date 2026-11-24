'use strict';
/**
 * routes/admin-schedule.js — terminarz (lista, generowanie, przesuwanie, ręczna godzina) i drabinka pucharowa.
 * Auth i Origin zapewnia app/tournament-app.js; tu: walidacja kształtu wejścia i delegacja do service/repo.
 */
const express = require('express');
const { handle, intId, bodyOf } = require('./http');
const { DomainError } = require('../db/db');

const START_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

function invalid(message) {
  return new DomainError('INVALID', message);
}

function assertTournament(ctx, tid) {
  if (!ctx.repos.tournaments.get(tid)) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
}

function parsePairs(pairs) {
  const ok = Array.isArray(pairs) && pairs.every((p) => Array.isArray(p) && p.length === 2
    && p.every((x) => typeof x === 'string'));
  if (!ok) throw invalid('Pole pairs musi być tablicą par tekstów, np. [["A1","B2"],["B1","A2"]]');
  return pairs;
}

function parseOptionalStart(value) {
  if (value == null) return undefined;
  if (typeof value !== 'string' || !START_RE.test(value)) {
    throw invalid('Godzina musi mieć format RRRR-MM-DDTGG:MM');
  }
  return value;
}

function createAdminScheduleRouter(ctx) {
  const router = express.Router();

  // Lista meczów turnieju ze stanem (scheduled / in_progress / awaiting_result / approved).
  router.get('/tournaments/:tid/matches', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    assertTournament(ctx, tid);
    const now = ctx.service.nowLocal();
    const matches = ctx.repos.matches.listMatches(tid)
      .map((m) => ({ ...m, state: ctx.service.matchState(m, now) }));
    return { now, matches };
  }));

  // Generowanie terminarza fazy grupowej (wymaga wypełnionych grup i boisk).
  router.post('/tournaments/:tid/schedule/generate', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    return { matches: ctx.service.generateSchedule(tid, req.user.id) };
  }));

  // Przesunięcie meczu i kolejnych w jego grupie o `minutes` minut.
  router.post('/tournaments/:tid/schedule/shift', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    const body = bodyOf(req);
    if (typeof body.fromCode !== 'string' || body.fromCode.trim() === '') {
      throw invalid('Pole fromCode musi być tekstem');
    }
    if (!Number.isInteger(body.minutes)) throw invalid('Pole minutes musi być liczbą całkowitą');
    if (body.includePitchMates !== undefined && typeof body.includePitchMates !== 'boolean') {
      throw invalid('Pole includePitchMates musi mieć wartość true albo false');
    }
    return ctx.service.shiftSchedule(tid, {
      fromCode: body.fromCode,
      minutes: body.minutes,
      includePitchMates: body.includePitchMates === true,
    }, req.user.id);
  }));

  // Ręczna zmiana godziny i/lub boiska pojedynczego meczu.
  router.put('/matches/:id/schedule', handle((req) => {
    const id = intId(req.params.id, 'id');
    const match = ctx.repos.matches.getMatch(id);
    if (!match) throw new DomainError('NOT_FOUND', 'Nie ma takiego meczu');
    const body = bodyOf(req);
    const patch = {};
    const start = parseOptionalStart(body.start);
    if (start !== undefined) patch.start = start;
    if (body.pitchId !== undefined) {
      if (!Number.isInteger(body.pitchId)) throw invalid('Pole pitchId musi być liczbą całkowitą');
      patch.pitchId = body.pitchId;
    }
    if (Object.keys(patch).length === 0) throw invalid('Podaj start (RRRR-MM-DDTGG:MM) lub pitchId');
    const updated = ctx.repos.matches.updateMatchSchedule(id, patch, body.expectedVersion);
    return { match: updated };
  }));

  // Stan drabinki: kwalifikacje, aktualne pary pierwszej rundy i mecze pucharowe.
  router.get('/tournaments/:tid/knockout', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    assertTournament(ctx, tid);
    return {
      qualified: ctx.service.qualified(tid),
      pairs: ctx.service.knockoutPairs(tid),
      matches: ctx.repos.matches.listMatches(tid).filter((m) => m.stage !== 'GROUP'),
    };
  }));

  // Podgląd drabinki dla par (bez zapisu).
  router.post('/tournaments/:tid/knockout/preview', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    const pairs = parsePairs(bodyOf(req).pairs);
    return ctx.service.knockoutPreview(tid, pairs);
  }));

  // Zatwierdzenie par i utworzenie meczów fazy pucharowej.
  router.post('/tournaments/:tid/knockout/confirm', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    const body = bodyOf(req);
    const pairs = parsePairs(body.pairs);
    const startAt = parseOptionalStart(body.startAt);
    return ctx.service.confirmKnockout(tid, pairs, { startAt }, req.user.id);
  }));

  return router;
}

module.exports = { createAdminScheduleRouter };
