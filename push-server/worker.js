/**
 * worker.js — odpytuje Google Sheets co 30s i wysyła push w 10 przypadkach:
 *
 * 1. Na godzinę przed turniejem
 * 2. Turniej się rozpoczął
 * 3. Połowa meczy grupowych wpisana
 * 4. Zakończenie fazy grupowej
 * 5. Wynik każdego meczu pucharowego (1/4, 1/2, mecz o 3, finał)
 * 6. Finał za 30 minut (czas z harmonogramu w Google Sheets)
 * 7. Ogłoszenie króla strzelców po finale (lub po karnych)
 * 8. Turniej zakończony
 * 9. Sprawdzenie danych składu meczowego (LINEUPS_CSV_URL) pod kątem świeżości
 * 10. Zdjęcia z turnieju (PHOTOS_URL_1, PHOTOS_URL_2, ... w .env — każdy album osobno)
 * 11. Wszystkie miejsca zajęte — 12 drużyn w TEAMS_CSV (auto, gdy TEAMS_CSV_URL ustawiony)
 */
require('dotenv').config();
const fetch    = require('node-fetch');
const fs       = require('fs');
const path     = require('path');

const CSV_URL         = process.env.CSV_URL;
const SCORERS_CSV_URL = process.env.SCORERS_CSV_URL;
const TEAMS_CSV_URL   = process.env.TEAMS_CSV_URL;
const LINEUPS_CSV_URL = process.env.LINEUPS_CSV_URL;
const TEAMS_FULL_COUNT = 12; // turniej ma 12 drużyn
const POLL_MS         = parseInt(process.env.POLL_INTERVAL_MS) || 30_000;
const DATA_DIR        = process.env.DATA_DIR || __dirname;
fs.mkdirSync(DATA_DIR, { recursive: true });
const CONFIG_TOURNAMENT_START = parseEnvDate('TOURNAMENT_START');
const CONFIG_FINAL_START = parseEnvDate('FINAL_APPROX_START');

const STATE_FILE = path.join(DATA_DIR, 'state.json');
const TEAMS_CACHE_FILE = path.join(DATA_DIR, 'teams_cache.json');
let firstWorkerCycle = true;

// ── Stan wysłanych powiadomień ────────────────────────────────────────
function loadState() {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return {
      sent:         raw.sent         || {},
      koResults:    raw.koResults    || {},
      groupResults: raw.groupResults || {}
    };
  } catch {
    return { sent: {}, koResults: {}, groupResults: {} };
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

// ── Cache drużyn (aktualizowany co cykl workera) ──────────────────────
function saveTeamsCache(teams) {
  try {
    fs.writeFileSync(TEAMS_CACHE_FILE, JSON.stringify({ teams, updated: new Date().toISOString() }, null, 2));
  } catch(e) { console.error('[worker] Błąd zapisu teams_cache.json:', e.message); }
}
function loadTeamsCache() {
  try { return JSON.parse(fs.readFileSync(TEAMS_CACHE_FILE, 'utf8')).teams || []; }
  catch { return []; }
}

// ── Parser CSV (identyczny z logiką strony) ───────────────────────────
function parseCSV(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const trimmed = line.replace(/\r$/, '');
    if (!trimmed) continue;
    const cols = [];
    let cur = '', inQ = false;
    for (const ch of trimmed) {
      if (ch === '"') { inQ = !inQ; }
      else if (ch === ',' && !inQ) { cols.push(cur); cur = ''; }
      else { cur += ch; }
    }
    cols.push(cur);
    rows.push(cols);
  }
  return rows;
}

function get(rows, r, c) {
  return (rows[r] && rows[r][c] !== undefined) ? rows[r][c].trim() : '';
}

function extractSchedule(rows, start, end) {
  const ms = [];
  for (let r = start; r <= end; r++) {
    const g1 = get(rows, r, 3), g2 = get(rows, r, 4);
    const id = get(rows, r, 1);
    if (!id) continue;
    ms.push({
      id,
      legacyId: `group-${r}`,
      time:   get(rows, r, 0),
      team1:  get(rows, r, 2),
      team2:  get(rows, r, 5),
      goals1: g1,
      goals2: g2,
    });
  }
  return ms;
}

function extractKO(rows, start, end) {
  const ms = [];
  for (let r = start; r <= end; r++) {
    const label = get(rows, r, 10);
    if (!label) continue;
    ms.push({
      id:     `ko-${r}`,
      label,
      time:   get(rows, r, 9),
      team1:  get(rows, r, 11),
      team2:  get(rows, r, 14),
      goals1: get(rows, r, 12),
      goals2: get(rows, r, 13),
      karne:  get(rows, r, 15),
      karne1: get(rows, r, 16),
      karne2: get(rows, r, 17),
      winner: get(rows, r, 18),
    });
  }
  return ms;
}

function getWarsawDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const out = {};
  for (const p of parts) {
    if (p.type !== 'literal') out[p.type] = p.value;
  }
  return out;
}

function parseMatchStart(time) {
  const match = String(time || '').match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  return {
    hour,
    minute,
    label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutes: hour * 60 + minute,
  };
}

function sheetTimeToWarsawDate(time, now = new Date()) {
  const parsed = parseMatchStart(time);
  if (!parsed) return null;
  const { year, month, day } = getWarsawDateParts(now);
  // Turniej jest w czasie CEST, więc jawnie zapisujemy lokalny offset +02:00.
  return new Date(`${year}-${month}-${day}T${parsed.label}:00+02:00`);
}

function firstTimedMatch(matches) {
  return matches
    .map(m => ({ match: m, parsed: parseMatchStart(m.time) }))
    .filter(item => item.parsed)
    .sort((a, b) => a.parsed.minutes - b.parsed.minutes)[0] || null;
}

function getTimingFromSheet({ groupA, groupB, final }, now = new Date()) {
  const firstGroup = firstTimedMatch([...(groupA || []), ...(groupB || [])]);
  const finalMatch = firstTimedMatch((final || []).filter(m => /^Finał/i.test(m.label)))
    || firstTimedMatch(final || []);

  return {
    tournamentStart: firstGroup ? sheetTimeToWarsawDate(firstGroup.match.time, now) : null,
    tournamentStartLabel: firstGroup?.parsed?.label || '',
    finalStart: finalMatch ? sheetTimeToWarsawDate(finalMatch.match.time, now) : null,
    finalStartLabel: finalMatch?.parsed?.label || '',
  };
}

function parseEnvDate(name) {
  const value = process.env[name];
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    console.warn(`[worker] Nieprawidłowa wartość ${name}: ${value}`);
    return null;
  }
  return date;
}

function formatWarsawTime(date) {
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function getConfiguredTiming(sheetTiming) {
  return {
    tournamentStart: CONFIG_TOURNAMENT_START || sheetTiming.tournamentStart,
    tournamentStartLabel: CONFIG_TOURNAMENT_START
      ? formatWarsawTime(CONFIG_TOURNAMENT_START)
      : sheetTiming.tournamentStartLabel,
    finalStart: CONFIG_FINAL_START || sheetTiming.finalStart,
    finalStartLabel: CONFIG_FINAL_START
      ? formatWarsawTime(CONFIG_FINAL_START)
      : sheetTiming.finalStartLabel,
  };
}

function isPlayed(m) {
  return m.goals1 !== '' && m.goals2 !== '';
}

// Mecz KO zakończony = ma wynik I ma zwycięzcę (lub ma wynik w regulaminie bez karnych)
function isKOFinished(m) {
  if (!isPlayed(m)) return false;
  if (m.karne === 'TAK') return m.winner !== ''; // czeka na karne
  return true;
}

function koResultKey(m) {
  return `ko-${m.id}`;
}

function koResultString(m) {
  const karneStr = m.karne === 'TAK' ? ` (k. ${m.karne1}:${m.karne2})` : '';
  return `${m.goals1}:${m.goals2}${karneStr}`;
}

function primeStateFromCurrentSheet(state, ctx) {
  let primed = 0;
  state.sent = state.sent || {};
  state.groupResults = state.groupResults || {};
  state.koResults = state.koResults || {};

  for (const m of ctx.allGroup) {
    if (!isPlayed(m)) continue;
    const resultStr = `${m.goals1}:${m.goals2}`;
    if (state.groupResults[m.id] === undefined && state.groupResults[m.legacyId] !== undefined) {
      state.groupResults[m.id] = state.groupResults[m.legacyId];
      primed++;
    }
    if (state.groupResults[m.id] === undefined) {
      state.groupResults[m.id] = resultStr;
      primed++;
    }
  }

  for (const m of ctx.allKo) {
    if (!isKOFinished(m)) continue;
    const key = koResultKey(m);
    if (state.koResults[key] === undefined) {
      state.koResults[key] = koResultString(m);
      primed++;
    }
  }

  const fiveMinAfterStart = ctx.tournamentStart ? new Date(ctx.tournamentStart.getTime() + 5 * 60 * 1000) : null;
  const half = Math.ceil(ctx.totalGroup / 2);
  const markSent = (key, condition) => {
    if (condition && !state.sent[key]) {
      state.sent[key] = true;
      primed++;
    }
  };

  markSent('pre1h', ctx.tournamentStart && ctx.now >= ctx.tournamentStart);
  markSent('started', fiveMinAfterStart && ctx.now >= fiveMinAfterStart);
  markSent('groupHalf', ctx.totalGroup > 0 && ctx.playedGroup >= half);
  markSent('groupDone', ctx.totalGroup > 0 && ctx.playedGroup === ctx.totalGroup);
  markSent('final30', ctx.finalStart && ctx.now >= ctx.finalStart);
  markSent('topScorer', ctx.finalMatch && isKOFinished(ctx.finalMatch));
  markSent('tournamentEnd', ctx.finalMatch && isKOFinished(ctx.finalMatch));
  markSent('teamsFull', ctx.registeredTeams.length >= TEAMS_FULL_COUNT);

  return primed;
}

// ── Główna logika detekcji zdarzeń ────────────────────────────────────
async function checkAndNotify(sendPush, sendPushToTeams) {
  const state = loadState();
  const now   = new Date();
  let changed = false;
  // Fallback jeśli sendPushToTeams niedostępne
  if (!sendPushToTeams) sendPushToTeams = async () => {};

  // ── Pobierz dane z Sheets ─────────────────────────────────────────
  let csvText;
  try {
    const res = await fetch(CSV_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    csvText = await res.text();
  } catch (err) {
    console.error('[worker] Błąd pobierania CSV:', err.message);
    return;
  }

  const rows   = parseCSV(csvText);
  const groupA = extractSchedule(rows, 1,  15);
  const groupB = extractSchedule(rows, 18, 32);
  const qf     = extractKO(rows, 17, 20);
  const sf     = extractKO(rows, 24, 25);
  const medal3 = extractKO(rows, 28, 28);
  const final  = extractKO(rows, 29, 29);
  const sheetTiming = getTimingFromSheet({ groupA, groupB, final }, now);
  const allGroup = [...groupA, ...groupB];
  const allKo = [...qf, ...sf, ...medal3, ...final];
  const playedGroup = allGroup.filter(isPlayed).length;
  const totalGroup  = allGroup.length;
  const finalMatch = final[0];

  // ── Zapisz cache drużyn (J=lp., K=nazwa) ─────────────────────────────
  const registeredTeams = rows
    .filter(r => /^\d+$/.test((r[9] || '').trim()) && (r[10] || '').trim() && (r[10] || '').trim().toUpperCase() !== 'TBA')
    .map(r => ({ lp: parseInt(r[9].trim()), name: (r[10] || '').trim() }));
  if (registeredTeams.length > 0) saveTeamsCache(registeredTeams);

  const timing = getConfiguredTiming(sheetTiming);
  const tournamentStart = timing.tournamentStart;
  const finalStart = timing.finalStart;

  if (firstWorkerCycle) {
    firstWorkerCycle = false;
    const primed = primeStateFromCurrentSheet(state, {
      now,
      tournamentStart,
      finalStart,
      allGroup,
      allKo,
      playedGroup,
      totalGroup,
      finalMatch,
      registeredTeams,
    });
    if (primed > 0) {
      changed = true;
      console.log(`[worker] Pierwszy cykl po starcie: zsynchronizowano state.json z arkuszem (${primed} wpisów), bez wysyłania historii`);
    }
  }

  // ── 1. Na godzinę przed turniejem ────────────────────────────────
  const oneHourBefore = tournamentStart ? new Date(tournamentStart.getTime() - 60 * 60 * 1000) : null;
  if (tournamentStart && !state.sent['pre1h'] && now >= oneHourBefore && now < tournamentStart) {
    await sendPush(
      '⚽ Turniej za godzinę!',
      `I Memoriał im. Bolesława Groszkowskiego – start meczów o ${timing.tournamentStartLabel} w Gwiździnach!`
    );
    state.sent['pre1h'] = true;
    changed = true;
  }

  // ── 2. Turniej się rozpoczął ──────────────────────────────────────
  if (tournamentStart && !state.sent['started'] && now >= tournamentStart) {
    // Poczekaj aż Sheets faktycznie będą miały dane (sprawdź 5 min po starcie)
    const fiveMinAfter = new Date(tournamentStart.getTime() + 5 * 60 * 1000);
    if (now >= fiveMinAfter) {
      await sendPush(
        '🏁 Turniej się rozpoczął!',
        'I Memoriał im. Bolesława Groszkowskiego – wyniki na żywo!'
      );
      state.sent['started'] = true;
      changed = true;
    }
  }

  // ── 6. Finał za 30 minut (czas z harmonogramu w Google Sheets) ───
  const thirtyMinBefore = finalStart ? new Date(finalStart.getTime() - 30 * 60 * 1000) : null;
  if (finalStart && !state.sent['final30'] && now >= thirtyMinBefore && now < finalStart) {
    await sendPush(
      '🏆 Finał za 30 minut!',
      `I Memoriał im. Bolesława Groszkowskiego – finał planowany o ${timing.finalStartLabel}!`
    );
    state.sent['final30'] = true;
    changed = true;
  }

  // Auto-reset state przed pierwszym meczem — usuwa dane testowe bez ręcznej interwencji.
  // Resetuje TYLKO wyniki meczów (koResults, groupResults), nie flagi sent.
  if (tournamentStart && now < tournamentStart) {
    const hasMatchData = Object.keys(state.koResults).length > 0 ||
                         Object.keys(state.groupResults).length > 0;
    if (hasMatchData) {
      state.koResults = {};
      state.groupResults = {};
      changed = true;
      console.log('[worker] Wyniki meczów auto-zresetowane — pierwszy mecz jeszcze nie rozpoczął się');
    }
  }

  // ── 3. Połowa meczy grupowych ─────────────────────────────────────
  const half = Math.ceil(totalGroup / 2);
  if (!state.sent['groupHalf'] && playedGroup >= half && totalGroup > 0) {
    await sendPush(
      '⚽ Połowa fazy grupowej za nami!',
      `Rozegrano ${playedGroup} z ${totalGroup} meczy grupowych. Sprawdź wyniki!`
    );
    state.sent['groupHalf'] = true;
    changed = true;
  }

  // ── 4. Zakończenie fazy grupowej ──────────────────────────────────
  if (!state.sent['groupDone'] && totalGroup > 0 && playedGroup === totalGroup) {
    await sendPush(
      '✅ Faza grupowa zakończona!',
      'Wszystkie mecze grupowe rozegrane. Zaczyna się faza pucharowa!'
    );
    state.sent['groupDone'] = true;
    changed = true;
  }

  // ── 3.5. Wyniki meczy grupowych (dla subskrybentów drużyn) ──────────
  state.groupResults = state.groupResults || {};
  for (const m of allGroup) {
    if (!isPlayed(m)) continue;
    const key = m.id;
    const resultStr = `${m.goals1}:${m.goals2}`;
    if (state.groupResults[key] !== resultStr) {
      const t1 = m.team1 || '?', t2 = m.team2 || '?';
      await sendPushToTeams(
        [t1, t2],
        `⚽ ${t1} ${resultStr} ${t2}`,
        `Wynik meczu grupowego · godz. ${m.time || '?'}`,
        '/',
        true   // global subskrybenci też dostają — nie ma osobnego sendPush dla grupowych
      );
      state.groupResults[key] = resultStr;
      changed = true;
    }
  }

  // ── 5. Wynik każdego meczu pucharowego ────────────────────────────
  const koRounds = [
    { matches: qf,     label: '1/4 Finału' },
    { matches: sf,     label: 'Półfinał'   },
    { matches: medal3, label: 'Mecz o 3. miejsce' },
    { matches: final,  label: 'FINAŁ'      },
  ];

  for (const { matches, label } of koRounds) {
    for (const m of matches) {
      if (!isKOFinished(m)) continue;
      const resultKey = koResultKey(m);
      const resultStr = koResultString(m);

      if (state.koResults[resultKey] !== resultStr) {
        const team1   = m.team1 || '?', team2 = m.team2 || '?';
        const winner  = m.winner ? `Wygrywa: ${m.winner}` : '';
        const karneInfo = m.karne === 'TAK' ? `Po karnych (${m.karne1}:${m.karne2}). ` : '';
        const body    = `${karneInfo}${winner || `Wynik meczu ${label}`}`;
        await sendPush(
          `⚽ ${label}: ${team1} ${resultStr} ${team2}`,
          body
        );
        await sendPushToTeams(
          [team1, team2],
          `⚽ ${label}: ${team1} ${resultStr} ${team2}`,
          body
        );
        state.koResults[resultKey] = resultStr;
        changed = true;
      }
    }
  }

  // ── 7. Król Strzelców po finale (gdy finał zakończony) ────────────
  if (finalMatch && isKOFinished(finalMatch) && !state.sent['topScorer']) {
    // Pobierz dane strzelców
    try {
      const sRes  = await fetch(SCORERS_CSV_URL);
      const sText = await sRes.text();
      const sRows = parseCSV(sText);

      // CSV: lewa tabela (0-13) = niesortowane grupy, prawa (15-28) = posortowany ranking P1:AC121
      // 15=lp, 16=Imię, 17=Nazwisko, 18=Drużyna, 24=sumaGr, 28=sumaKońcowa
      let topName = '', topGoals = 0, topTeam = '';
      for (let r = 1; r < sRows.length; r++) {
        const pos   = get(sRows, r, 15);
        if (!pos || isNaN(parseInt(pos)) || parseInt(pos) <= 0) continue;
        const name    = (get(sRows, r, 16) + ' ' + get(sRows, r, 17)).trim();
        const goals   = parseInt(get(sRows, r, 28)) || 0;
        const team    = get(sRows, r, 18);
        if (name && goals > topGoals) {
          topGoals = goals; topName = name; topTeam = team;
        }
      }

      if (topName) {
        await sendPush(
          `👑 Król Strzelców: ${topName}`,
          `${topGoals} ${topGoals === 1 ? 'gol' : topGoals < 5 ? 'gole' : 'goli'} · ${topTeam}`
        );
        state.sent['topScorer'] = true;
        changed = true;
      }
    } catch (err) {
      console.error('[worker] Błąd pobierania strzelców:', err.message);
    }
  }

  // ── 8. Turniej zakończony (po finale) ────────────────────────────────
  const allKoFinished = final[0] && isKOFinished(final[0]);
  if (allKoFinished && !state.sent['tournamentEnd']) {
    await sendPush(
      '🏁 Turniej zakończony!',
      'Sprawdź wszystkie wyniki, klasyfikację końcową i Króla Strzelców 🏆',
      '/'
    );
    state.sent['tournamentEnd'] = true;
    changed = true;
  }

  // ── 9. Zdjęcia (PHOTOS_URL_1, PHOTOS_URL_2, ... — każdy album osobne powiadomienie) ──
  for (let i = 1; i <= 20; i++) {
    const url = process.env[`PHOTOS_URL_${i}`];
    if (!url) break; // brak kolejnego URL = koniec listy
    const key = `photos_${i}`;
    if (!state.sent[key]) {
      const albumLabel = i > 1 ? ` (album ${i})` : '';
      await sendPush(
        `📸 Zdjęcia z turnieju dostępne!${albumLabel}`,
        'Sprawdź zdjęcia z I Memoriału im. Bolesława Groszkowskiego',
        url
      );
      state.sent[key] = true;
      changed = true;
    }
  }

  // ── 10. Wszystkie miejsca zajęte — liczy drużyny z kolumn J:K (już sparsowane rows) ──
  if (!state.sent['teamsFull']) {
    try {
      const filled = registeredTeams.length;
      console.log(`[worker] Drużyny zarejestrowane: ${filled}/${TEAMS_FULL_COUNT}`);
      if (filled >= TEAMS_FULL_COUNT) {
        await sendPush(
          '🎽 Wszystkie miejsca zajęte!',
          'Lista rezerwowa otwarta — kontakt na stronie.',
          '/'
        );
        state.sent['teamsFull'] = true;
        changed = true;
      }
    } catch (err) {
      console.error('[worker] Błąd sprawdzania liczby drużyn:', err.message);
    }
  }

  if (changed) saveState(state);

  // ── 9. Odświeżenie danych składów meczowych (bez wpływu na stan powiadomień) ───────
  if (LINEUPS_CSV_URL) {
    try {
      const lineupRes = await fetch(LINEUPS_CSV_URL);
      if (!lineupRes.ok) throw new Error(`HTTP ${lineupRes.status}`);
      const lineupsText = await lineupRes.text();
      if (!lineupsText || !lineupsText.includes(',')) {
        console.warn('[worker] Podejrzana odpowiedź dla lineups — brak danych CSV');
      }
    } catch (err) {
      console.error('[worker] Błąd pobierania składu meczowego:', err.message);
    }
  }
}
function startWorker() {
  console.log('[worker] Start — odpytywanie Sheets co', POLL_MS / 1000, 's');

  // Pierwsze sprawdzenie po 5 sekundach (daj czas serwerowi wystartować)
  setTimeout(async () => {
    const { sendPush, sendPushToTeams } = require('./server');
    let running = false;
    const run = async () => {
      if (running) { console.warn('[worker] Poprzedni cykl jeszcze trwa — pomijam'); return; }
      running = true;
      try { await checkAndNotify(sendPush, sendPushToTeams); }
      catch (e) { console.error('[worker] Błąd:', e.message); }
      finally { running = false; }
    };
    await run();
    setInterval(run, POLL_MS);
  }, 5000);
}

module.exports = { startWorker, loadTeamsCache };
