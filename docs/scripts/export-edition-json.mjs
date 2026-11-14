#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

// Użycie: node export-edition-json.mjs [--year 2026] [--env plik.env] [--meta meta.json] [--out wynik.json]
// --env  : plik z CSV_URL, SCORERS_CSV_URL, TEAMS_CSV_URL, LINEUPS_CSV_URL (domyślnie push-server/.env)
// --meta : JSON z polami { edition: {...}, summary: {...} } nadpisującymi metadane edycji
// --out  : plik wynikowy (domyślnie assets/data/editions/ROK.json). Dla danych prawdziwych
//          wskazuj katalog prywatnego repo danych, nie to repozytorium.
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
  return acc;
}, []));
const YEAR = Number(args.year || 2026);
const ENV_PATH = path.resolve(args.env || path.join(ROOT, 'push-server/.env'));
const OUT_PATH = path.resolve(args.out || path.join(ROOT, `assets/data/editions/${YEAR}.json`));
const META = args.meta ? JSON.parse(fs.readFileSync(path.resolve(args.meta), 'utf8')) : {};

function readEnv(filePath) {
  const env = {};
  const text = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    env[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return env;
}

function parseCSV(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const trimmed = line.replace(/\r$/, '');
    if (!trimmed) continue;
    const row = [];
    let cell = '';
    let inQ = false;
    for (let i = 0; i < trimmed.length; i++) {
      const c = trimmed[i];
      if (c === '"') {
        if (inQ && trimmed[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQ = !inQ;
        }
      } else if (c === ',' && !inQ) {
        row.push(cell.trim());
        cell = '';
      } else {
        cell += c;
      }
    }
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

function get(rows, r, c) {
  return (rows[r] && rows[r][c] != null) ? rows[r][c] : '';
}

function asNumber(value) {
  const n = Number(String(value || '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function extractSchedule(rows, start, end) {
  const out = [];
  for (let r = start; r <= end; r++) {
    if (!get(rows, r, 2)) continue;
    out.push({
      row: r + 1,
      time: get(rows, r, 0),
      id: get(rows, r, 1),
      team1: get(rows, r, 2),
      goals1: get(rows, r, 3),
      goals2: get(rows, r, 4),
      team2: get(rows, r, 5),
      points1: get(rows, r, 6),
      points2: get(rows, r, 7),
    });
  }
  return out;
}

function extractStandings(rows, start, end) {
  const out = [];
  for (let r = start; r <= end; r++) {
    if (!get(rows, r, 17)) continue;
    out.push({
      row: r + 1,
      position: get(rows, r, 16),
      team: get(rows, r, 17),
      matches: get(rows, r, 18),
      points: get(rows, r, 19),
      balance: get(rows, r, 20),
      goalsFor: get(rows, r, 21),
    });
  }
  return out;
}

function extractKO(rows, start, end) {
  const out = [];
  for (let r = start; r <= end; r++) {
    if (!get(rows, r, 10) && !get(rows, r, 11)) continue;
    out.push({
      row: r + 1,
      id: `ko-${r}`,
      time: get(rows, r, 9),
      label: get(rows, r, 10),
      team1: get(rows, r, 11),
      goals1: get(rows, r, 12),
      goals2: get(rows, r, 13),
      team2: get(rows, r, 14),
      penalties: get(rows, r, 15),
      penalties1: get(rows, r, 16),
      penalties2: get(rows, r, 17),
      winner: get(rows, r, 18),
    });
  }
  return out;
}

function extractGeneralRanking(rows) {
  const out = [];
  for (let r = 1; r <= 12; r++) {
    const place = get(rows, r, 23);
    const team = get(rows, r, 24);
    if (team) out.push({ place, team });
  }
  return out;
}

function extractScorers(rows) {
  const out = [];
  for (let r = 1; r <= 120; r++) {
    const position = get(rows, r, 15);
    if (!position || Number.parseInt(position, 10) <= 0) continue;
    const firstName = get(rows, r, 16);
    const lastName = get(rows, r, 17);
    if (!firstName && !lastName) continue;
    out.push({
      position,
      firstName,
      lastName,
      name: `${firstName} ${lastName}`.trim(),
      team: get(rows, r, 18),
      groupMatches: [19, 20, 21, 22, 23].map(c => get(rows, r, c)),
      groupGoals: get(rows, r, 24),
      quarterFinalGoals: get(rows, r, 25),
      semiFinalGoals: get(rows, r, 26),
      finalOrThirdPlaceGoals: get(rows, r, 27),
      totalGoals: get(rows, r, 28),
    });
  }
  return out;
}

function extractTeams(rows) {
  return rows.slice(1)
    .map(row => ({
      position: row[0] || '',
      submittedAt: row[1] || '',
      name: row[2] || '',
    }))
    .filter(team => {
      const position = Number.parseInt(team.position, 10);
      return Number.isFinite(position) && position >= 1 && position <= 12 && team.name;
    });
}

const LINEUP_BLOCK_SIZE = 6;
function normalizeCell(v) {
  return String(v || '').trim();
}

function isLineupHeaderRow(row) {
  for (let base = 0; base < row.length; base += LINEUP_BLOCK_SIZE) {
    if (
      normalizeCell(row[base]).toLowerCase() === 'lp' &&
      normalizeCell(row[base + 1]).toLowerCase() === 'imię' &&
      normalizeCell(row[base + 2]).toLowerCase() === 'nazwisko' &&
      normalizeCell(row[base + 3]).toLowerCase() === 'gole' &&
      normalizeCell(row[base + 4]).toLowerCase() === 'faule'
    ) return true;
  }
  return false;
}

function getLineupHeaderBases(row) {
  const bases = [];
  for (let base = 0; base < row.length; base += LINEUP_BLOCK_SIZE) {
    if (
      normalizeCell(row[base]).toLowerCase() === 'lp' &&
      normalizeCell(row[base + 1]).toLowerCase() === 'imię' &&
      normalizeCell(row[base + 2]).toLowerCase() === 'nazwisko' &&
      normalizeCell(row[base + 3]).toLowerCase() === 'gole' &&
      normalizeCell(row[base + 4]).toLowerCase() === 'faule'
    ) bases.push(base);
  }
  return bases;
}

function isEmptyRow(row) {
  return !row || row.every(cell => !normalizeCell(cell));
}

function extractLineups(rows) {
  const teams = [];
  for (let r = 0; r < rows.length; r++) {
    if (!isLineupHeaderRow(rows[r])) continue;
    const bases = getLineupHeaderBases(rows[r]);
    const namesRow = rows[r - 1] || [];
    const currentTeams = bases.map(base => ({
      name: normalizeCell(namesRow[base]),
      players: [],
      base,
    }));

    let rr = r + 1;
    for (; rr < rows.length; rr++) {
      const row = rows[rr];
      if (isEmptyRow(row) || isLineupHeaderRow(row)) break;
      currentTeams.forEach(team => {
        const lp = normalizeCell(row[team.base]);
        const firstName = normalizeCell(row[team.base + 1]);
        const lastName = normalizeCell(row[team.base + 2]);
        if (!/^\d+$/.test(lp) || !firstName || !lastName || firstName === '-' || lastName === '-') return;
        team.players.push({
          lp,
          firstName,
          lastName,
          name: `${firstName} ${lastName}`.trim(),
        });
      });
    }

    teams.push(...currentTeams.map(({ base, ...team }) => team));
    r = rr - 1;
  }
  return teams.filter(team => team.name);
}

function playerKey(name, team) {
  return `${normalizeCell(name).toLowerCase()}|${normalizeCell(team).toLowerCase()}`;
}

function attachGoalsToLineups(lineups, scorers) {
  const goalsByPlayer = new Map();
  for (const scorer of scorers) {
    goalsByPlayer.set(playerKey(scorer.name, scorer.team), scorer.totalGoals || '0');
  }

  return lineups.map(team => ({
    ...team,
    players: team.players.map(player => ({
      ...player,
      goals: goalsByPlayer.get(playerKey(player.name, team.name)) || '0',
    })),
  }));
}

async function fetchCSV(name, url) {
  if (!url) throw new Error(`Brak URL dla ${name}`);
  const res = await fetch(url, { headers: { 'User-Agent': 'memorial-edition-export/1.0' } });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const text = await res.text();
  const rows = parseCSV(text);
  return {
    url,
    fetchedAt: new Date().toISOString(),
    sha256: crypto.createHash('sha256').update(text).digest('hex'),
    bytes: Buffer.byteLength(text),
    rowCount: rows.length,
    rows,
  };
}

const env = readEnv(ENV_PATH);
const sources = {
  results: await fetchCSV('results', env.CSV_URL),
  scorers: await fetchCSV('scorers', env.SCORERS_CSV_URL),
  teams: await fetchCSV('teams', env.TEAMS_CSV_URL),
  lineups: await fetchCSV('lineups', env.LINEUPS_CSV_URL),
};

const resultsRows = sources.results.rows;
const scorersRows = sources.scorers.rows;
const teamsRows = sources.teams.rows;
const lineupsRows = sources.lineups.rows;
const scorers = extractScorers(scorersRows);
const lineups = attachGoalsToLineups(extractLineups(lineupsRows), scorers);

const output = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  edition: {
    year: YEAR,
    name: 'I Memoriał im. Bolesława Groszkowskiego',
    date: '2026-06-28',
    location: 'Boisko KS Wicher Gwiździny',
    ...META.edition,
  },
  summary: {
    teamCount: 12,
    matchCount: 38,
    goalCount: 64,
    champion: 'Naprzód Huragan',
    runnerUp: 'Niespełnieni z Gwizdzin',
    thirdPlace: 'Laga na Łysego',
    topScorer: {
      name: 'REDACTED',
      team: 'REDACTED',
      goals: 0,
    },
    ...META.summary,
  },
  sources: Object.fromEntries(Object.entries(sources).map(([name, source]) => [name, {
    url: source.url,
    fetchedAt: source.fetchedAt,
    sha256: source.sha256,
    bytes: source.bytes,
    rowCount: source.rowCount,
  }])),
  parsed: {
    results: {
      groupA: extractSchedule(resultsRows, 1, 15),
      groupB: extractSchedule(resultsRows, 18, 32),
      standingsA: extractStandings(resultsRows, 1, 6),
      standingsB: extractStandings(resultsRows, 9, 14),
      quarterFinals: extractKO(resultsRows, 17, 20),
      semiFinals: extractKO(resultsRows, 24, 25),
      thirdPlaceMatch: extractKO(resultsRows, 28, 28),
      final: extractKO(resultsRows, 29, 29),
      generalRanking: extractGeneralRanking(resultsRows),
    },
    scorers,
    teams: extractTeams(teamsRows),
    lineups,
  },
};

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, `${JSON.stringify(output, null, 2)}\n`);

console.log(`Zapisano ${path.relative(ROOT, OUT_PATH)}`);
console.log(`results=${resultsRows.length} rows, scorers=${scorersRows.length} rows, teams=${teamsRows.length} rows, lineups=${lineupsRows.length} rows`);
