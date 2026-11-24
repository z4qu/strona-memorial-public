'use strict';
/**
 * routes/admin-archive.js — archiwizacja turnieju i kopia zapasowa bazy (tylko zalogowani administratorzy).
 *   POST /tournaments/:tid/archive        — archiwizuje aktywny turniej po zatwierdzeniu finału
 *   GET  /tournaments/:tid/archive.json   — pobranie archiwum (plik JSON, bez danych osobowych)
 *   GET  /backup                          — pobranie kopii całej bazy (zawiera dane osobowe — traktuj jak sekret)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { handle, intId, sendError, DomainError } = require('./http');
const { audit } = require('../db/db');

function createAdminArchiveRouter(ctx) {
  const { db, repos, service } = ctx;
  const router = express.Router();

  router.post('/tournaments/:tid/archive', handle((req) => {
    const tid = intId(req.params.tid, 'tid');
    const archive = service.archiveTournament(tid, req.user.id);
    return { ok: true, summary: archive.summary };
  }));

  router.get('/tournaments/:tid/archive.json', (req, res) => {
    try {
      const tid = intId(req.params.tid, 'tid');
      const t = repos.tournaments.get(tid);
      if (!t) throw new DomainError('NOT_FOUND', 'Nie ma takiego turnieju');
      const archive = repos.tournaments.getArchive(tid);
      if (!archive) throw new DomainError('NOT_FOUND', 'Turniej nie jest zarchiwizowany');
      res.set({ 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="memorial-${Number(t.year) || 'edycja'}.json"` });
      return res.json(archive);
    } catch (e) { return sendError(res, e); }
  });

  router.get('/backup', (req, res) => {
    const tmp = path.join(os.tmpdir(), `tournament-backup-${crypto.randomBytes(8).toString('hex')}.db`);
    try {
      db.prepare('VACUUM INTO ?').run(tmp);
      audit(db, { userId: req.user.id, action: 'BACKUP_DOWNLOAD', entity: 'database', ip: req.ip });
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="tournament-${stamp}.db"` });
      const stream = fs.createReadStream(tmp);
      const cleanup = () => fs.unlink(tmp, () => {});
      stream.on('error', (e) => { cleanup(); sendError(res, e); });
      res.on('close', cleanup);
      stream.pipe(res);
    } catch (e) {
      fs.unlink(tmp, () => {});
      sendError(res, e);
    }
  });

  return router;
}

module.exports = { createAdminArchiveRouter };
