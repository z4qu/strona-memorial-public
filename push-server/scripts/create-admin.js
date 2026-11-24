#!/usr/bin/env node
/**
 * create-admin.js — tworzy konto do obsługi turnieju (bez ról; pełny dostęp).
 *
 * Użycie w kontenerze (hasło wpisujesz ukryte, nie trafia do historii poleceń):
 *   docker compose exec -it push-server node scripts/create-admin.js
 * Tryb nieinteraktywny (np. testy): LOGIN=jan ADMIN_PASSWORD=... node scripts/create-admin.js
 */
const path = require('path');
const readline = require('readline');
const { openDb } = require('../db/db');
const { createAuth } = require('../auth/auth');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..');

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = function (s) { if (s.includes(question)) rl.output.write(s); else rl.output.write('*'); };
    }
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

async function main() {
  let login = process.env.LOGIN;
  let password = process.env.ADMIN_PASSWORD;
  if (!login) login = (await ask('Login: ')).trim();
  if (!password) {
    password = await ask('Hasło (min. 12 znaków): ', { hidden: true });
    const again = await ask('Powtórz hasło: ', { hidden: true });
    if (password !== again) { console.error('Hasła się różnią.'); process.exit(1); }
  }
  const db = openDb(path.join(DATA_DIR, 'tournament.db'));
  const auth = createAuth({ db, allowedOrigins: [] });
  try {
    const u = auth.createUser(login, password);
    console.log(`Utworzono konto „${u.login}” (id ${u.id}).`);
  } catch (e) {
    console.error(`Błąd: ${e.message}`);
    process.exit(1);
  }
}

main();
