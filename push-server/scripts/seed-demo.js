#!/usr/bin/env node
/**
 * seed-demo.js — tworzy turniej DEMO („Turniej próbny") z fikcyjnymi drużynami i zawodnikami.
 * Opcjonalnie rozgrywa go do końca (deterministyczne wyniki). Bez powiadomień push i bez sieci.
 *
 * Użycie:
 *   node scripts/seed-demo.js [--db sciezka/tournament.db] [--teams 12] [--no-play] [--date YYYY-MM-DD]
 *
 * UWAGA: skrypt służy do prób na osobnej bazie, nie na produkcji. Odmawia pracy, gdy w bazie
 * istnieje turniej o statusie ACTIVE lub ARCHIVED, chyba że ustawiono ALLOW_SEED=1.
 */
const path = require('path');
const crypto = require('crypto');
const { openDb, tx } = require('../db/db');
const { createTournamentApp } = require('../app/tournament-app');

const SUPPORTED_TEAMS = [12, 8, 16];

/** Układ grup i drabinki dla obsługiwanej liczby drużyn. */
const LAYOUTS = {
  12: { groupsCount: 2, advancePerGroup: 4, koSize: 8 },
  8: { groupsCount: 2, advancePerGroup: 2, koSize: 4 },
  16: { groupsCount: 4, advancePerGroup: 2, koSize: 8 },
};

/** Fikcyjne nazwy drużyn (16 różnych). */
const TEAM_NAMES = [
  'Orły Wschód', 'Sokoły Zachód', 'Jastrzębie Północ', 'Wilki Południe', 'Rysie Centrum', 'Bobry Nadodrze',
  'FC Demo 3', 'Żubry Pomorze', 'Kormorany Bałtyk', 'Lwy Górnicze', 'Sowy Puszczy', 'Jelenie Borów',
  'Wiewiórki Parku', 'Bociany Łąk', 'Kruki Rzeki', 'Dzięcioły Lasu',
];

/** Fikcyjne imiona i nazwiska (kombinowane deterministycznie). */
const FIRST_NAMES = [
  'Adam', 'Bartosz', 'Cezary', 'Dawid', 'Emil', 'Filip', 'Grzegorz', 'Hubert', 'Igor', 'Jakub',
  'Kacper', 'Leon', 'Maciej', 'Norbert', 'Oskar', 'Patryk', 'Rafał', 'Szymon', 'Tomasz', 'Wojciech',
  'Zbigniew', 'Antoni', 'Borys', 'Czesław', 'Damian', 'Eryk', 'Fryderyk', 'Gabriel', 'Henryk', 'Ignacy',
  'Janusz', 'Krzysztof', 'Lucjan', 'Mateusz', 'Nikodem', 'Olaf', 'Ryszard', 'Stanisław', 'Witold', 'Julian',
];
const LAST_NAMES = [
  'Nowak', 'Kowalski', 'Wiśniewski', 'Wójcik', 'Kamiński', 'Lewandowski', 'Zieliński', 'Szymański', 'Woźniak', 'Dąbrowski',
  'Kozłowski', 'Jankowski', 'Mazur', 'Krawczyk', 'Piotrowski', 'Grabowski', 'Pawłowski', 'Michalski', 'Król', 'Wieczorek',
  'Jabłoński', 'Wróbel', 'Adamczyk', 'Dudek', 'Sikora', 'Baran', 'Ziółkowski', 'Rutkowski', 'Pietrzak', 'Sokołowski',
  'Olszewski', 'Lis', 'Wilk', 'Makowski', 'Kubiak', 'Sadowski', 'Duda', 'Nowicki', 'Jasiński', 'Kaczmarek',
];

const PLAYERS_PER_TEAM = 8;
const SEED = 2027;

/** Generator liniowy (ustalone ziarno => zawsze te same wyniki). Zwraca liczby z [0, 1). */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const pad3 = (n) => String(n).padStart(3, '0');
const pad2 = (n) => String(n).padStart(2, '0');

function playerName(globalIndex) {
  const first = FIRST_NAMES[globalIndex % FIRST_NAMES.length];
  const last = LAST_NAMES[(globalIndex * 7 + Math.floor(globalIndex / FIRST_NAMES.length)) % LAST_NAMES.length];
  return { first, last };
}

/** Pary pierwszej rundy dla danego układu (w kolejności drabinki). */
function knockoutPairs(groupsCount, advancePerGroup) {
  if (groupsCount === 4) return [['A1', 'B2'], ['C1', 'D2'], ['B1', 'A2'], ['D1', 'C2']];
  const pairs = [];
  for (let i = 1; i <= advancePerGroup; i++) pairs.push([`A${i}`, `B${advancePerGroup + 1 - i}`]);
  return pairs;
}

/** Rozdziela bramki drużyny na zawodników (deterministycznie). */
function scorersFor(players, goals, rng) {
  const counts = new Map();
  for (let i = 0; i < goals; i++) {
    const p = players[Math.floor(rng() * players.length)];
    counts.set(p.id, (counts.get(p.id) || 0) + 1);
  }
  return [...counts].map(([playerId, n]) => ({ playerId, goals: n }));
}

/** Blokuje uruchomienie na bazie z turniejem innym niż szkic (chyba że ALLOW_SEED=1). */
function assertSafeToSeed(db) {
  if (process.env.ALLOW_SEED === '1') return;
  const row = db.prepare("SELECT name, status FROM tournaments WHERE status <> 'DRAFT' LIMIT 1").get();
  if (row) {
    throw new Error(`w bazie jest turniej „${row.name}” o statusie ${row.status} — skrypt demo odmawia pracy ` +
      '(służy do prób na osobnej bazie, nie na produkcji). Aby wymusić, ustaw ALLOW_SEED=1.');
  }
}

/** Zwraca id pierwszego użytkownika; gdy nie ma żadnego, tworzy konto „demo” z losowym hasłem. */
function ensureUser(app, db) {
  const row = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get();
  if (row) return { id: Number(row.id), created: null };
  const login = 'demo';
  const password = crypto.randomBytes(18).toString('base64url');
  const u = app.auth.createUser(login, password);
  return { id: u.id, created: { login, password } };
}

/**
 * Tworzy turniej DEMO. Opcje: db (obiekt bazy), teams (8|12|16), play (rozegrać do końca), date (YYYY-MM-DD).
 * Zwraca { tournamentId, teamIds, matches, champion, adminCreated }.
 */
function seedDemo({ db, teams = 12, play = true, date = '2027-06-27' } = {}) {
  if (!SUPPORTED_TEAMS.includes(teams)) {
    throw new Error(`nieobsługiwana liczba drużyn: ${teams}. Obsługiwane: ${SUPPORTED_TEAMS.join(', ')}`);
  }
  const layout = LAYOUTS[teams];
  assertSafeToSeed(db);

  // Bez powiadomień push: brak hooks.
  const app = createTournamentApp({ db, allowedOrigins: [] });
  const { repos, service } = app;

  return tx(db, () => {
    const admin = ensureUser(app, db);
    const userId = admin.id;

    // rok identyfikuje edycję: z daty demo, a gdy zajęty — następny wolny
    let year = Number(String(date).slice(0, 4)) || 2027;
    while (db.prepare('SELECT 1 FROM tournaments WHERE year = ?').get(year)) year += 1;

    const t = service.createFromWizard({
      year,
      name: 'Turniej próbny (DEMO)',
      eventDate: date,
      settings: {
        teamsCount: teams, groupsCount: layout.groupsCount, advancePerGroup: layout.advancePerGroup,
        koSize: layout.koSize, teamLimit: teams, pitchCount: 2, thirdPlaceMatch: true,
      },
    }, userId);

    const teamIds = [];
    for (let i = 0; i < teams; i++) {
      const team = repos.teams.createTeam(t.id, {
        name: TEAM_NAMES[i],
        phone: `600000${pad3(i + 1)}`,
        contactPerson: `Kontakt demo ${i + 1}`,
        registeredAt: `2027-01-${pad2(i + 1)}T10:00:00.000Z`,
      });
      const players = Array.from({ length: PLAYERS_PER_TEAM }, (_, k) => {
        const { first, last } = playerName(i * PLAYERS_PER_TEAM + k);
        return { name: `${first} ${last}` };
      });
      repos.teams.savePlayers(team.id, players, 12);
      const coach = playerName(500 + i * 3);
      const manager = playerName(900 + i * 5);
      repos.teams.saveStaff(team.id, [
        { role: 'COACH', firstName: coach.first, lastName: coach.last, phone: `600000${pad3(100 + i + 1)}` },
        { role: 'MANAGER', firstName: manager.first, lastName: manager.last, phone: `600000${pad3(200 + i + 1)}` },
      ]);
      teamIds.push(team.id);
    }

    // Drużyny po kolei do grup (A: pierwsze n/g, B: kolejne, …).
    const size = teams / layout.groupsCount;
    repos.groups.getGroups(t.id).forEach((g, gi) => {
      g.slots.forEach((s, k) => repos.groups.assignSlot(g.id, s.slotNo, teamIds[gi * size + k]));
    });

    service.generateSchedule(t.id, userId);

    let champion = null;
    if (play) {
      const rng = makeRng(SEED);
      const playMatch = (m) => {
        const p1 = repos.teams.listPlayers(m.team1Id);
        const p2 = repos.teams.listPlayers(m.team2Id);
        const goals1 = Math.floor(rng() * 5);
        const goals2 = Math.floor(rng() * 5);
        const payload = {
          goals1, goals2,
          players1: scorersFor(p1, goals1, rng),
          players2: scorersFor(p2, goals2, rng),
          own1: 0, own2: 0,
        };
        if (m.stage !== 'GROUP' && goals1 === goals2) { payload.pen1 = 4; payload.pen2 = 3; }
        service.approveResult(t.id, m.id, payload, userId);
      };

      for (const m of repos.matches.listMatches(t.id).filter((x) => x.stage === 'GROUP')) playMatch(m);

      const pairs = knockoutPairs(layout.groupsCount, layout.advancePerGroup);
      const preview = service.knockoutPreview(t.id, pairs);
      if (!preview.ok) throw new Error(`nieprawidłowe pary fazy pucharowej: ${preview.errors.join('; ')}`);
      service.confirmKnockout(t.id, pairs, {}, userId);

      // Mecze pucharowe, których drużyny są już znane, po kolei (wyniki podstawiają kolejne rundy).
      for (;;) {
        const next = repos.matches.listMatches(t.id)
          .find((m) => m.stage !== 'GROUP' && !m.approved && m.team1Id != null && m.team2Id != null);
        if (!next) break;
        playMatch(next);
      }

      const all = repos.matches.listMatches(t.id);
      const left = all.filter((m) => !m.approved);
      if (left.length > 0) throw new Error(`nie rozegrano ${left.length} meczów (np. ${left[0].code})`);
      const final = all.find((m) => m.stage === 'FINAL');
      champion = final.winnerId === final.team1Id ? final.team1Name : final.team2Name;
    }

    return {
      tournamentId: t.id,
      teamIds,
      matches: repos.matches.listMatches(t.id),
      champion,
      adminCreated: admin.created,
    };
  });
}

function parseArgs(argv) {
  const out = { db: null, teams: 12, play: true, date: '2027-06-27' };
  const value = (i, name) => {
    if (argv[i + 1] === undefined) throw new Error(`brak wartości dla ${name}`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--db') { out.db = value(i, a); i++; }
    else if (a === '--teams') { out.teams = Number(value(i, a)); i++; }
    else if (a === '--date') { out.date = value(i, a); i++; }
    else if (a === '--no-play') out.play = false;
    else throw new Error(`nieznana opcja: ${a}`);
  }
  return out;
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`Błąd: ${e.message}`);
    return 1;
  }
  const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..');
  const file = opts.db || path.join(DATA_DIR, 'tournament.db');
  console.warn('UWAGA: skrypt tworzy turniej próbny (DEMO) z fikcyjnymi danymi. Służy do prób na osobnej bazie, nie na produkcji.');

  let db = null;
  try {
    db = openDb(file);
    const res = seedDemo({ db, teams: opts.teams, play: opts.play, date: opts.date });
    const groupMatches = res.matches.filter((m) => m.stage === 'GROUP');
    const koMatches = res.matches.filter((m) => m.stage !== 'GROUP');
    console.log(`Utworzono turniej DEMO (id ${res.tournamentId}, ${res.teamIds.length} drużyn), baza: ${file}`);
    console.log(`Mecze: ${res.matches.length} (grupowe: ${groupMatches.length}, pucharowe: ${koMatches.length}), ` +
      `zatwierdzone: ${res.matches.filter((m) => m.approved).length}`);
    if (res.champion) console.log(`Mistrz: ${res.champion}`);
    else console.log('Terminarz wygenerowany; wyniki nie zostały rozegrane (--no-play).');
    if (res.adminCreated) {
      console.log(`Utworzono konto admina „${res.adminCreated.login}”, hasło (wyświetlone tylko raz): ${res.adminCreated.password}`);
    }
    return 0;
  } catch (e) {
    console.error(`Błąd: ${e.message}`);
    return 1;
  } finally {
    if (db) db.close();
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { seedDemo, SUPPORTED_TEAMS, LAYOUTS };
