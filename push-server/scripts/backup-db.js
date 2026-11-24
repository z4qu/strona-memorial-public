#!/usr/bin/env node
/**
 * backup-db.js — spójna kopia bazy turnieju (SQLite VACUUM INTO) do DATA_DIR/backups; zostawia ostatnie N kopii.
 * Użycie w kontenerze: docker compose exec -T push-server node scripts/backup-db.js [liczba_kopii=14]
 * Kopia zawiera dane osobowe (kontakty, płatności) — przechowuj poza repozytorium publicznym.
 */
const fs = require('fs');
const path = require('path');
const { openDb } = require('../db/db');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..');
const keep = Math.max(1, Number(process.argv[2]) || 14);
const dir = path.join(DATA_DIR, 'backups');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

const db = openDb(path.join(DATA_DIR, 'tournament.db'));
const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
const target = path.join(dir, `tournament-${stamp}.db`);
db.prepare('VACUUM INTO ?').run(target);
fs.chmodSync(target, 0o600);

const all = fs.readdirSync(dir).filter((f) => /^tournament-\d{14}\.db$/.test(f)).sort();
for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.unlinkSync(path.join(dir, old));
console.log(`Kopia zapisana: ${target} (przechowywane: ${Math.min(all.length, keep)})`);
