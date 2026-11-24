/**
 * server.js — Express API dla Web Push
 * Obsługuje rejestrację i wyrejestrowanie subskrypcji push.
 * Uruchom razem z worker.js (worker.js importuje sendPush z tego pliku).
 */
require('dotenv').config();
const express      = require('express');
const cors         = require('cors');
const webpush      = require('web-push');
const fetch        = global.fetch ? global.fetch.bind(global) : require('node-fetch');
const fs           = require('fs');
const path         = require('path');
const rateLimit    = require('express-rate-limit');
const helmet       = require('helmet');
const crypto       = require('crypto');
const { startWorker } = require('./worker');

const app  = express();
let tournamentApp = null;   // ustawiane niżej (moduł turnieju 2027); używane też przez /teams-list
app.set('trust proxy', 1); // nginx reverse proxy — używa X-Forwarded-For do rate limiting per-IP
app.disable('x-powered-by');
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || __dirname;
fs.mkdirSync(DATA_DIR, { recursive: true });
const SUBS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const WEATHER_FILE = path.join(DATA_DIR, 'weather_2026-06-28.json');

// ── Rate limiting ─────────────────────────────────────────────────────
const limiterSubscribe = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Zbyt wiele żądań — spróbuj za chwilę' } });
const limiterFeedback  = rateLimit({ windowMs: 10 * 60_000, max: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Zbyt wiele zgłoszeń — spróbuj za 10 minut' } });
const limiterPublic    = rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Zbyt wiele żądań' } });

// ── CSV proxy cache ───────────────────────────────────────────────────
const CSV_CACHE_TTL = 60_000; // 60 sekund (Google Sheets cache ~5 min)
const csvCache = {
  results:  { data: null, ts: 0, etag: null },
  scorers:  { data: null, ts: 0, etag: null },
  teams:    { data: null, ts: 0, etag: null },
  lineups:  { data: null, ts: 0, etag: null },
};
const CSV_URLS = {
  results: process.env.CSV_URL,
  scorers: process.env.SCORERS_CSV_URL,
  teams:   process.env.TEAMS_CSV_URL,
  lineups: process.env.LINEUPS_CSV_URL,
};

function normalizedCacheText(rawText) {
  return String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n+$/g, '\n')
    .trim();
}

async function fetchCSV(type) {
  const url = CSV_URLS[type];
  if (!url) return null;
  const now = Date.now();
  const cache = csvCache[type];
  if (cache.data && (now - cache.ts) < CSV_CACHE_TTL) return cache.data;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'memorial-push-server/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const normalized = normalizedCacheText(text);
    // Walidacja: minimum 100 znaków i zawiera przecinki (prawdziwy CSV)
    if (normalized && normalized.length > 100 && normalized.includes(',')) {
      const newEtag = crypto.createHash('md5').update(normalized).digest('hex');
      if (cache.etag !== newEtag) {
        cache.data = text;
        cache.etag = newEtag;
        console.log(`[csv] Zaktualizowano cache: ${type} (${text.length} znaków)`);
      }
      cache.ts = now;
    } else {
      console.warn(`[csv] Podejrzana odpowiedź dla ${type} (${text.length} znaków) — używam cache`);
    }
  } catch (err) {
    console.warn(`[csv] Błąd pobierania ${type}: ${err.message} — używam cache`);
  }
  return cache.data;
}

const TEAM_SUBS_FILE = path.join(DATA_DIR, 'subscriptions_teams.json');

// ── VAPID ─────────────────────────────────────────────────────────────
webpush.setVapidDetails(
  process.env.VAPID_EMAIL,
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

// ── Pomocnicze: atomowy zapis JSON (write-temp + rename = atomowe na POSIX) ─
function writeJsonAtomic(filePath, data) {
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

// ── Pomocnicze: odczyt/zapis subskrypcji ─────────────────────────────
function loadSubs() {
  try { return JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8')); }
  catch { return []; }
}

function saveSubs(subs) {
  writeJsonAtomic(SUBS_FILE, subs);
}

// ── Pomocnicze: subskrypcje drużyn ───────────────────────────────────
function loadTeamSubs() {
  try { return JSON.parse(fs.readFileSync(TEAM_SUBS_FILE, 'utf8')); }
  catch { return []; }
}
function saveTeamSubs(subs) {
  writeJsonAtomic(TEAM_SUBS_FILE, subs);
}

// ── Pogoda turniejowa — serwerowy cache + finalny zapis ────────────────
const WEATHER_DATE = '2026-06-28';
const WEATHER_START = new Date(`${WEATHER_DATE}T08:00:00+02:00`);
const WEATHER_END = new Date(`${WEATHER_DATE}T15:00:00+02:00`);
const WEATHER_REFRESH_MS = 10 * 60_000;
const WEATHER_TICK_MS = 60_000;
const WEATHER_LOCATION = {
  name: 'Boisko KS Wicher Gwiździny',
  latitude: 53.3951,
  longitude: 19.6445,
};
const WEATHER_WMO = {
  0: '☀️ Bezchmurnie', 1: '🌤️ Przeważnie słonecznie', 2: '⛅ Częściowe zachmurzenie', 3: '☁️ Zachmurzenie',
  45: '🌫️ Mgła', 48: '🌫️ Mgła osadzająca', 51: '🌦️ Mżawka', 53: '🌦️ Mżawka', 55: '🌦️ Mżawka',
  61: '🌧️ Deszcz', 63: '🌧️ Deszcz', 65: '🌧️ Silny deszcz',
  71: '🌨️ Śnieg', 73: '🌨️ Śnieg', 75: '🌨️ Śnieg', 80: '🌦️ Przelotny deszcz', 81: '🌦️ Przelotny deszcz',
  82: '⛈️ Silne opady', 95: '⛈️ Burza', 96: '⛈️ Burza z gradem', 99: '⛈️ Burza z gradem',
};
let weatherUpdateInFlight = null;
let weatherTimer = null;

function loadWeatherSnapshot() {
  try { return JSON.parse(fs.readFileSync(WEATHER_FILE, 'utf8')); }
  catch { return null; }
}

function saveWeatherSnapshot(snapshot) {
  writeJsonAtomic(WEATHER_FILE, snapshot);
}

function getWarsawHour(now) {
  const hour = new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw',
    hour: '2-digit',
    hour12: false,
  }).format(now);
  return String(Math.max(8, Math.min(15, Number(hour)))).padStart(2, '0');
}

function getSelectedWeatherTime(now) {
  if (now <= WEATHER_START) return `${WEATHER_DATE}T08:00`;
  if (now >= WEATHER_END) return `${WEATHER_DATE}T15:00`;
  return `${WEATHER_DATE}T${getWarsawHour(now)}:00`;
}

function getWeatherMode(now) {
  if (now < WEATHER_START) return 'before';
  if (now >= WEATHER_END) return 'after';
  return 'live';
}

function isFreshWeatherSnapshot(snapshot, selectedTime, now) {
  if (!snapshot || snapshot.time !== selectedTime) return false;
  if (snapshot.finalized) return true;
  if (now >= WEATHER_START && snapshot.mode === 'before') return false;
  if (now >= WEATHER_END && !snapshot.finalized) return false;
  const updatedAt = Date.parse(snapshot.updatedAt || '');
  return Number.isFinite(updatedAt) && (now.getTime() - updatedAt) < WEATHER_REFRESH_MS;
}

async function updateWeatherSnapshot({ force = false } = {}) {
  if (weatherUpdateInFlight) return weatherUpdateInFlight;

  weatherUpdateInFlight = (async () => {
    const now = new Date();
    const saved = loadWeatherSnapshot();
    if (saved?.finalized && !force) return saved;

    const selectedTime = getSelectedWeatherTime(now);
    if (!force && isFreshWeatherSnapshot(saved, selectedTime, now)) return saved;

    try {
      const params = new URLSearchParams({
        latitude: String(WEATHER_LOCATION.latitude),
        longitude: String(WEATHER_LOCATION.longitude),
        hourly: 'weathercode,temperature_2m,precipitation,windspeed_10m',
        timezone: 'Europe/Warsaw',
        start_date: WEATHER_DATE,
        end_date: WEATHER_DATE,
      });
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
        headers: { 'User-Agent': 'memorial-push-server/1.0' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const hourly = data.hourly || {};
      const idx = Array.isArray(hourly.time) ? hourly.time.indexOf(selectedTime) : -1;
      if (idx < 0 || !hourly.weathercode) throw new Error('brak godziny w odpowiedzi API');

      const code = hourly.weathercode[idx];
      const snapshot = {
        date: WEATHER_DATE,
        location: WEATHER_LOCATION,
        time: selectedTime,
        hour: selectedTime.slice(11, 16),
        mode: getWeatherMode(now),
        finalized: now >= WEATHER_END,
        code,
        desc: WEATHER_WMO[code] || '🌡️ Dane dostępne',
        temp: Math.round(hourly.temperature_2m[idx]),
        rain: hourly.precipitation[idx],
        wind: Math.round(hourly.windspeed_10m[idx]),
        source: 'open-meteo.com',
        updatedAt: now.toISOString(),
      };

      saveWeatherSnapshot(snapshot);
      console.log(`[weather] Zapisano pogodę ${snapshot.hour}${snapshot.finalized ? ' (final)' : ''}`);
      return snapshot;
    } catch (err) {
      if (saved) {
        console.warn(`[weather] Błąd pobierania: ${err.message} — używam zapisu z ${saved.hour || saved.time}`);
        return { ...saved, stale: true };
      }
      throw err;
    }
  })();

  try { return await weatherUpdateInFlight; }
  finally { weatherUpdateInFlight = null; }
}

async function weatherTick() {
  const saved = loadWeatherSnapshot();
  if (saved?.finalized) {
    if (weatherTimer) clearInterval(weatherTimer);
    weatherTimer = null;
    return;
  }

  const now = new Date();
  if (now >= WEATHER_START) {
    try { await updateWeatherSnapshot(); }
    catch (err) { console.warn('[weather] Tick:', err.message); }
  }
}

// ── Eksport funkcji send (używany przez worker.js) ───────────────────
async function sendPush(title, body, url = '/') {
  const payload = JSON.stringify({ title, body, url });
  const subs    = loadSubs();
  const dead    = [];

  await Promise.allSettled(
    subs.map(async (sub, i) => {
      try {
        await webpush.sendNotification(sub, payload);
      } catch (err) {
        if (err.statusCode === 410 || err.statusCode === 404) {
          dead.push(i); // subskrypcja wygasła
        } else {
          console.error('Push error:', err.statusCode, err.message);
        }
      }
    })
  );

  // Usuń wygasłe subskrypcje — przeładuj plik przed zapisem (guard przed race condition)
  if (dead.length) {
    const deadEndpoints = new Set(dead.map(i => subs[i]?.endpoint));
    saveSubs(loadSubs().filter(s => !deadEndpoints.has(s.endpoint)));
    console.log(`Usunięto ${dead.length} wygasłych subskrypcji`);
  }

  console.log(`[push] "${title}" → wysłano do ${subs.length - dead.length} subskrybentów`);
}

// ── Send push tylko do subskrybentów danej drużyny (non-global) ──────
async function sendPushToTeams(teams, title, body, url = '/', includeGlobal = false) {
  const teamSubs   = loadTeamSubs();
  const globalSubs = loadSubs();
  const globalSet  = new Set(globalSubs.map(s => s.endpoint));

  // Subskrybenci drużynowi dla podanych drużyn
  const teamTargets = teamSubs.filter(s =>
    teams.some(t => s.teams && s.teams.includes(t))
  );
  const teamEndpoints = new Set(teamTargets.map(s => s.endpoint));

  let targets;
  if (includeGlobal) {
    // Mecze grupowe: wszyscy sub. drużyny + globalni którzy NIE są w teamTargets
    const globalOnly = globalSubs.filter(s => !teamEndpoints.has(s.endpoint));
    targets = [...teamTargets, ...globalOnly];
  } else {
    // Mecze KO: tylko sub. drużyny bez globalnej sub. (sendPush obsługuje resztę)
    targets = teamTargets.filter(s => !globalSet.has(s.endpoint));
  }
  if (targets.length === 0) return;

  const payload = JSON.stringify({ title, body, url });
  const dead    = [];

  await Promise.allSettled(
    targets.map(async sub => {
      try {
        await webpush.sendNotification(sub, payload);
      } catch (err) {
        if (err.statusCode === 410 || err.statusCode === 404) dead.push(sub.endpoint);
        else console.error('[push-team] error:', err.statusCode, err.message);
      }
    })
  );

  if (dead.length) {
    const deadSet = new Set(dead);
    saveTeamSubs(loadTeamSubs().filter(s => !deadSet.has(s.endpoint)));
    if (includeGlobal) {
      // Wyczyść martwe endpointy z globalSubs — mogły być zarówno w teamTargets jak i globalOnly
      saveSubs(loadSubs().filter(s => !deadSet.has(s.endpoint)));
    }
    console.log(`[push-team] Usunięto ${dead.length} wygasłych subskrypcji`);
  }

  console.log(`[push-team] "${title}" → wysłano do ${targets.length - dead.length} subskrybentów drużyn`);
}

module.exports = { sendPush, sendPushToTeams };

// ── Rate limitery admin push ──────────────────────────────────────────
const limiterAdminPush = rateLimit({ windowMs: 60_000, max: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Zbyt wiele żądań admin — spróbuj za chwilę' } });

// ── Middleware ────────────────────────────────────────────────────────
// Fail-fast gdy SITE_URL nie jest ustawiony
if (!process.env.SITE_URL) throw new Error('[server] SITE_URL jest wymagany w .env');

app.use(helmet({ contentSecurityPolicy: false, hsts: false })); // CSP i HSTS obsługuje nginx
app.use(cors({ origin: process.env.SITE_URL, methods: ['GET','POST','DELETE'] }));
app.use(express.json({ limit: '32kb', type: 'application/json' }));

// ── GET /vapid-public-key — zwraca klucz publiczny dla przeglądarki ──
app.get('/vapid-public-key', (req, res) => {
  res.json({ key: process.env.VAPID_PUBLIC_KEY });
});

// ── Walidacja push endpoint URL ───────────────────────────────────────
// Serwer wysyła żądania POST pod adres endpoint z subskrypcji, więc dopuszczamy tylko
// znane usługi push (ochrona przed SSRF). Dodatkowe hosty: PUSH_ENDPOINT_HOSTS="host1,.domena2"
const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com', 'android.googleapis.com',          // Chrome, Edge, Opera, Samsung, Android
  'updates.push.services.mozilla.com', '.push.services.mozilla.com', // Firefox
  '.push.apple.com',                                       // Safari / iOS
  '.notify.windows.com',                                   // Edge (WNS)
  ...String(process.env.PUSH_ENDPOINT_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean),
];
const MAX_ENDPOINT_LEN = 2048;
const MAX_KEY_LEN = 256;
const MAX_SUBSCRIPTIONS = Number(process.env.MAX_SUBSCRIPTIONS) || 20000;
const MAX_TEAMS_PER_SUB = 20;

function isValidPushEndpoint(endpoint) {
  try {
    if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT_LEN) return false;
    const u = new URL(endpoint);
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
    const host = u.hostname.toLowerCase();
    return PUSH_HOST_SUFFIXES.some(s => s.startsWith('.') ? host.endsWith(s) : host === s || host.endsWith('.' + s));
  } catch { return false; }
}

function validKey(k) {
  return typeof k === 'string' && k.length > 0 && k.length <= MAX_KEY_LEN && /^[A-Za-z0-9_\-+/=]+$/.test(k);
}

// Porównanie kluczy API w stałym czasie
function safeEqual(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// Bez znaków sterujących w logach (log forging)
const logSafe = v => String(v).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 120);

// ── POST /subscribe — zapisuje nową subskrypcję ───────────────────────
app.post('/subscribe', limiterSubscribe, (req, res) => {
  const { endpoint, expirationTime, keys } = req.body || {};
  if (!endpoint || !validKey(keys?.auth) || !validKey(keys?.p256dh)) {
    return res.status(400).json({ error: 'Nieprawidłowa subskrypcja' });
  }
  if (!isValidPushEndpoint(endpoint)) {
    return res.status(400).json({ error: 'Nieprawidłowy endpoint' });
  }
  const sub = { endpoint, expirationTime: Number.isFinite(expirationTime) ? expirationTime : null, keys: { auth: keys.auth, p256dh: keys.p256dh } };

  const subs = loadSubs();
  const exists = subs.some(s => s.endpoint === sub.endpoint);
  if (!exists) {
    if (subs.length >= MAX_SUBSCRIPTIONS) return res.status(503).json({ error: 'Limit subskrypcji osiągnięty' });
    subs.push(sub);
    saveSubs(subs);
    console.log(`[sub] Nowa subskrypcja. Łącznie: ${subs.length}`);
  }
  res.status(201).json({ ok: true });
});

// ── DELETE /unsubscribe — usuwa subskrypcję ───────────────────────────
app.delete('/unsubscribe', limiterSubscribe, (req, res) => {
  const { endpoint } = req.body || {};
  if (!endpoint || typeof endpoint !== 'string') return res.status(400).json({ error: 'Brak endpoint' });

  const subs = loadSubs();
  const filtered = subs.filter(s => s.endpoint !== endpoint);
  saveSubs(filtered);
  console.log(`[sub] Wyrejestrowano. Łącznie: ${filtered.length}`);
  res.json({ ok: true });
});

// ── GET /subscribers-count — liczba aktywnych subskrybentów ──────────
app.get('/subscribers-count', limiterPublic, (req, res) => {
  res.json({ count: loadSubs().length });
});

// ── GET /check-subscription?endpoint=... — czy endpoint istnieje na serwerze ──
app.get('/check-subscription', limiterPublic, (req, res) => {
  const endpoint = req.query.endpoint;
  if (!endpoint) return res.status(400).json({ exists: false });
  const subs = loadSubs();
  const exists = subs.some(s => s.endpoint === endpoint);
  res.json({ exists });
});

// ── GET /csv — proxy Google Sheets CSV z cachowaniem ─────────────────
app.get('/csv', limiterPublic, async (req, res) => {
  const type = req.query.type;
  if (!['results', 'scorers', 'teams', 'lineups'].includes(type)) {
    return res.status(400).json({ error: 'Nieznany typ CSV' });
  }
  const data = await fetchCSV(type);
  if (!data) return res.status(503).send('');
  const etag = `"${csvCache[type].etag || 'none'}"`;
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  res.set('ETag', etag);
  // Jeśli przeglądarka przysłała ten sam ETag — nic się nie zmieniło
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  res.send(data);
});

// ── GET /weather — pogoda turniejowa zapisywana po stronie serwera ─────
app.get('/weather', limiterPublic, async (req, res) => {
  try {
    const snapshot = await updateWeatherSnapshot();
    res.set('Cache-Control', 'no-store');
    res.json(snapshot);
  } catch (err) {
    console.error('[weather] Endpoint:', err.message);
    res.status(503).json({ error: 'Brak danych pogodowych' });
  }
});

// ── GET /stream — Server-Sent Events (SSE) ────────────────────────────
const sseClients = new Set();
let _lastEtags = { results: null, scorers: null, teams: null, lineups: null };

const MAX_SSE_CLIENTS = Number(process.env.MAX_SSE_CLIENTS) || 1000;
app.get('/stream', (req, res) => {
  if (sseClients.size >= MAX_SSE_CLIENTS) return res.status(503).end();
  res.set({
    'Content-Type':  'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection':    'keep-alive',
    'X-Accel-Buffering': 'no', // nginx: wyłącz buforowanie dla SSE
  });
  res.flushHeaders();

  // Wyślij aktualne dane zaraz po połączeniu (klient nie musi czekać 60s)
  const initialPayload = JSON.stringify({
    type:             'init',
    results:          csvCache.results.data,
    scorers:          csvCache.scorers.data,
    teams:            csvCache.teams.data,
    lineups:          csvCache.lineups.data,
    subscribersCount: loadSubs().length,
    ts:               new Date().toLocaleTimeString('pl-PL'),
  });
  res.write(`data: ${initialPayload}\n\n`);

  sseClients.add(res);
  console.log(`[sse] Klient połączony (łącznie: ${sseClients.size})`);

  req.on('close', () => {
    sseClients.delete(res);
    console.log(`[sse] Klient rozłączony (łącznie: ${sseClients.size})`);
  });
});

function sseBroadcast(payload) {
  const msg = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try { client.write(msg); } catch(e) { sseClients.delete(client); }
  }
}

// Co 60s: sprawdź zmiany CSV, wyślij update lub heartbeat
// Wyrównaj interwał do pełnej minuty (HH:MM:00)
async function ssetick() {
  const ts = new Date().toLocaleTimeString('pl-PL');
  const subscribersCount = loadSubs().length;
  const csvTypes = ['results', 'scorers', 'teams', 'lineups'];
  await Promise.all(csvTypes.map(t => fetchCSV(t)));
  const changed = csvTypes.some(t => csvCache[t].etag !== _lastEtags[t]);
  if (changed) {
    csvTypes.forEach(t => { _lastEtags[t] = csvCache[t].etag; });
    console.log(`[sse] Zmiana danych — broadcast update (${sseClients.size} klientów)`);
    sseBroadcast({
      type:             'update',
      results:          csvCache.results.data,
      scorers:          csvCache.scorers.data,
      teams:            csvCache.teams.data,
      lineups:          csvCache.lineups.data,
      subscribersCount,
      ts,
    });
  } else {
    sseBroadcast({ type: 'heartbeat', subscribersCount, ts });
  }
}

// Poczekaj do początku następnej pełnej minuty, potem bij co 60s
const msToNextMinute = 60_000 - (Date.now() % 60_000);
setTimeout(() => {
  ssetick();
  setInterval(ssetick, 60_000);
}, msToNextMinute);

// ── POST /test-push — ręczne powiadomienie testowe (wymaga STATS_API_KEY) ─
app.post('/test-push', limiterAdminPush, async (req, res) => {
  if (!safeEqual(req.headers['x-api-key'], process.env.STATS_API_KEY)) {
    return res.status(401).json({ error: 'Brak dostępu' });
  }
  const { title = '🔔 Test', body = 'Powiadomienie działa!' } = req.body;
  try { await sendPush(String(title).slice(0, 100), String(body).slice(0, 300), '/'); }
  catch (e) { console.error('[test-push]', e.message); return res.status(500).json({ error: 'Błąd wysyłki' }); }
  res.json({ ok: true });
});

// ── POST /test-push-team — testowe push do subskrybentów drużyny ──────────
app.post('/test-push-team', limiterAdminPush, async (req, res) => {
  if (!safeEqual(req.headers['x-api-key'], process.env.STATS_API_KEY)) {
    return res.status(401).json({ error: 'Brak dostępu' });
  }
  const { team, title = '⚽ Test drużyny', body = 'Testowy wynik meczu' } = req.body;
  if (!team || typeof team !== 'string') return res.status(400).json({ error: 'Brak pola team' });
  try { await sendPushToTeams([team], String(title).slice(0, 100), String(body).slice(0, 300), '/', true); }  // test: wyślij też do global subów
  catch (e) { console.error('[test-push-team]', e.message); return res.status(500).json({ error: 'Błąd wysyłki' }); }
  res.json({ ok: true, team });
});

// ── GET /teams-list — lista drużyn z CSV cache (publiczny) ───────────
app.get('/teams-list', (req, res) => {
  // Turniej 2027: lista główna aktywnego turnieju z bazy (subskrypcje drużynowe działają po nazwach drużyn)
  if (tournamentApp) {
    const active = tournamentApp.repos.tournaments.getActive();
    if (active) {
      const list = tournamentApp.repos.teams.listTeams(active.id, active.settings.teamLimit)
        .filter(t => !t.isReserve).map(t => ({ lp: t.listNo, name: t.name }));
      return res.json({ teams: list });
    }
  }
  const { loadTeamsCache } = require('./worker');
  // Używaj wyłącznie danych z CSV (teams_cache.json) — nie mieszaj ze starymi subskrypcjami
  const cached = loadTeamsCache();
  // cached może być [{lp, name}] (nowy format) lub ['name'] (stary format — migracja)
  const teams = cached.map(t =>
    typeof t === 'object' ? t : { lp: 0, name: t }
  ).filter(t => t.name).sort((a, b) => a.lp - b.lp);
  res.json({ teams });
});

// ── POST /feedback — proxy do Google Apps Script (URL schowany w .env) ─
app.post('/feedback', limiterFeedback, async (req, res) => {
  const SCRIPT_URL = process.env.FEEDBACK_SCRIPT_URL;
  if (!SCRIPT_URL) return res.status(503).json({ error: 'Feedback nie skonfigurowany' });

  const raw = req.body || {};
  if (typeof raw.desc !== 'string' || typeof raw.type !== 'string' || !raw.desc.trim() || !raw.type.trim()) {
    return res.status(400).json({ error: 'Brak wymaganych pól' });
  }
  // Limity długości + neutralizacja formuł arkusza (=, +, -, @ na początku komórki)
  const cell = (v, max) => {
    const t = String(v ?? '').slice(0, max);
    return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
  };
  const type = cell(raw.type, 40), desc = cell(raw.desc, 2000);
  const url = cell(raw.url, 300), ua = cell(raw.ua, 300), ts = cell(raw.ts, 40);

  // Weryfikacja Cloudflare Turnstile (pomijana dla localhost)
  const CF_SECRET  = process.env.CF_TURNSTILE_SECRET;
  const isLocalReq = req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1';
  if (CF_SECRET && !isLocalReq) {
    const cfToken = String(req.body.cfToken || '');
    if (!cfToken) return res.status(400).json({ error: 'Brak weryfikacji captcha' });
    try {
      const cfRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: CF_SECRET, response: cfToken, remoteip: req.ip })
      });
      const cfData = await cfRes.json();
      if (!cfData.success) return res.status(400).json({ error: 'Weryfikacja captcha nieudana' });
    } catch (e) {
      console.warn('[feedback] Błąd weryfikacji captcha:', e.message);
      return res.status(503).json({ error: 'Captcha chwilowo niedostępna — spróbuj ponownie' });
    }
  }

  try {
    const r = await fetch(SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: process.env.FEEDBACK_TOKEN || '',
        type, desc, url, ua, ts
      }),
      redirect: 'follow'
    });
    const text = await r.text();
    if (text === 'Forbidden') return res.status(403).json({ error: 'Zły token' });
    res.json({ ok: true });
  } catch (e) {
    console.error('[feedback] błąd:', e.message);
    res.status(500).json({ error: 'Błąd wysyłania' });
  }
});

// ── Team subscriptions ────────────────────────────────────────────────

// POST /subscribe-team — subskrybuj drużynę
app.post('/subscribe-team', limiterSubscribe, (req, res) => {
  const { subscription, team } = req.body || {};
  if (!subscription?.endpoint || !validKey(subscription?.keys?.auth) || !validKey(subscription?.keys?.p256dh)) {
    return res.status(400).json({ error: 'Nieprawidłowa subskrypcja' });
  }
  if (!isValidPushEndpoint(subscription.endpoint)) {
    return res.status(400).json({ error: 'Nieprawidłowy endpoint' });
  }
  if (!team || typeof team !== 'string' || team.length < 1 || team.length > 100) {
    return res.status(400).json({ error: 'Nieprawidłowa nazwa drużyny' });
  }
  // Whitelist pól subskrypcji
  const sub = { endpoint: subscription.endpoint, expirationTime: Number.isFinite(subscription.expirationTime) ? subscription.expirationTime : null,
                keys: { auth: subscription.keys.auth, p256dh: subscription.keys.p256dh } };

  const subs = loadTeamSubs();
  const idx  = subs.findIndex(s => s.endpoint === sub.endpoint);
  if (idx === -1) {
    if (subs.length >= MAX_SUBSCRIPTIONS) return res.status(503).json({ error: 'Limit subskrypcji osiągnięty' });
    subs.push({ ...sub, teams: [team] });
  } else {
    if (!subs[idx].teams.includes(team)) {
      if (subs[idx].teams.length >= MAX_TEAMS_PER_SUB) return res.status(400).json({ error: 'Za dużo drużyn' });
      subs[idx].teams.push(team);
    }
    subs[idx].keys = sub.keys; // odśwież klucze (już whitelisted)
  }
  saveTeamSubs(subs);
  console.log(`[team-sub] +${logSafe(team)}`);
  res.json({ ok: true });
});

// DELETE /unsubscribe-team — odsubskrybuj drużynę
app.delete('/unsubscribe-team', limiterSubscribe, (req, res) => {
  const { endpoint, team } = req.body || {};
  if (!endpoint || !team) return res.status(400).json({ error: 'Brak wymaganych pól' });

  const subs = loadTeamSubs();
  const idx  = subs.findIndex(s => s.endpoint === endpoint);
  if (idx !== -1) {
    subs[idx].teams = subs[idx].teams.filter(t => t !== team);
    if (subs[idx].teams.length === 0) subs.splice(idx, 1);
    saveTeamSubs(subs);
  }
  console.log(`[team-sub] -${logSafe(team)}`);
  res.json({ ok: true });
});

// GET /team-subs?endpoint=... — pobierz subskrybowane drużyny i status globalny
app.get('/team-subs', limiterPublic, (req, res) => {
  const { endpoint } = req.query;
  if (!endpoint) return res.status(400).json({ error: 'Brak endpoint' });
  const entry      = loadTeamSubs().find(s => s.endpoint === endpoint);
  const globalActive = loadSubs().some(s => s.endpoint === endpoint);
  res.json({ teams: entry ? entry.teams : [], globalActive });
});

// GET /photos-list — lista albumów ze zdjęciami (z PHOTOS_URL_1, PHOTOS_URL_2, ...)
app.get('/photos-list', (req, res) => {
  const albums = [];
  for (let i = 1; i <= 20; i++) {
    const url = process.env[`PHOTOS_URL_${i}`];
    if (url === undefined) break; // brak kolejnej zmiennej = koniec
    if (url) albums.push({ i, url }); // pomijaj puste, ale kontynuuj
  }
  res.json({ albums });
});

// ── Statystyki — instalacje PWA i subskrypcje ─────────────────────────
const STATS_FILE = path.join(DATA_DIR, 'stats.json');

function loadStats() {
  try { return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')); }
  catch { return { installs: 0, installLog: [] }; }
}
function saveStats(s) {
  writeJsonAtomic(STATS_FILE, s);
}

// POST /log-install — wywoływane przez przeglądarkę przy instalacji PWA
app.post('/log-install', limiterPublic, (req, res) => {
  const stats = loadStats();
  stats.installs = (stats.installs || 0) + 1;
  stats.installLog = stats.installLog || [];
  const ua = (req.body && req.body.ua) || req.headers['user-agent'] || '';
  const platform = /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
                 : /Android/i.test(ua)          ? 'Android'
                 : /Win/i.test(ua)              ? 'Windows'
                 : /Mac/i.test(ua)              ? 'macOS'
                 : 'Other';
  stats.installLog.push({
    ts: new Date().toISOString(),
    platform,
    ua: ua.slice(0, 200) // ogranicz długość UA
  });
  if (stats.installLog.length > 500) stats.installLog = stats.installLog.slice(-500);
  // Zlicz per platforma
  stats.byPlatform = stats.byPlatform || {};
  stats.byPlatform[platform] = (stats.byPlatform[platform] || 0) + 1;
  saveStats(stats);
  console.log(`[stats] Nowa instalacja PWA. Łącznie: ${stats.installs}`);
  res.json({ ok: true });
});

// GET /stats — podsumowanie (tylko z kluczem API w nagłówku)
app.get('/stats', limiterAdminPush, (req, res) => {
  // klucz wyłącznie w headerze (nie w query — logi), porównanie w stałym czasie
  if (!safeEqual(req.headers['x-api-key'], process.env.STATS_API_KEY)) {
    return res.status(401).json({ error: 'Brak dostępu' });
  }
  const stats = loadStats();
  const subs  = loadSubs();
  const teamSubs = loadTeamSubs();
  const recentInstalls = (stats.installLog || []).slice(-20).reverse(); // ostatnie 20
  res.json({
    pwa_installs:        stats.installs || 0,
    push_subscribers:    subs.length,
    team_subscribers:    teamSubs.length,
    by_platform:         stats.byPlatform || {},
    last_install:        recentInstalls[0]?.ts || null,
    recent_installs:     recentInstalls.map(e => ({ ts: e.ts, platform: e.platform }))
  });
});

// ── Turniej 2027: panel admina (/admin/*) i publiczne API (/t/*) ─────────
// Baza SQLite w DATA_DIR (wolumen). Origin panelu = SITE_URL (+ opcjonalnie ADMIN_ORIGINS, po przecinku).
{
  const { openDb } = require('./db/db');
  const { createTournamentApp } = require('./app/tournament-app');
  const tournamentDb = openDb(path.join(DATA_DIR, 'tournament.db'));
  const allowedOrigins = [process.env.SITE_URL, ...String(process.env.ADMIN_ORIGINS || '').split(',')]
    .map(o => o.trim()).filter(Boolean);
  const { createNotifier } = require('./notify/events');
  let notifier = null;   // powiadomienia push (jak w 2026, ale ze źródłem w bazie)
  const tournament = tournamentApp = createTournamentApp({
    db: tournamentDb,
    allowedOrigins,
    hooks: { onApproved: (info) => { if (notifier) notifier.onApproved(info); } },
    cookieSecure: process.env.COOKIE_SECURE !== '0',          // lokalnie po HTTP: COOKIE_SECURE=0
    cookiePath: process.env.COOKIE_PATH || '/push-api',       // nginx proxy'uje /push-api/ → ten serwer
  });
  app.use('/', tournament.router);
  notifier = createNotifier({ repos: tournament.repos, sendPush, sendPushToTeams });
  notifier.start(60_000);   // zdarzenia czasowe: godzina przed startem, start, finał za 30 min, zdjęcia…
}

// ── Start ─────────────────────────────────────────────────────────────
app.listen(PORT, HOST, () => {
  console.log(`Push server nasłuchuje na ${HOST}:${PORT}`);
  // Worker arkuszy Google (edycja 2026) — tylko gdy skonfigurowano adresy CSV; turniej 2027 działa z bazy
  if (process.env.CSV_URL) startWorker();
  else console.log('[worker] CSV_URL nie ustawiony — worker arkuszy wyłączony (turniej z bazy)');
  weatherTick();
  weatherTimer = setInterval(weatherTick, WEATHER_TICK_MS);
});
