/**
 * settings.js — domyślne ustawienia turnieju i ich scalanie/walidacja (JSON w tournaments.settings).
 */
const DEFAULTS = Object.freeze({
  pointsWin: 3,
  pointsDraw: 1,
  pointsLoss: 0,
  teamsCount: 12,
  groupsCount: 2,
  advancePerGroup: 4,
  koSize: 8,
  thirdPlaceMatch: true,
  startTime: '09:00',
  matchMinutes: 8,
  koMatchMinutes: 8,
  finalMinutes: 10,
  breakMinutes: 3,
  maxPlayers: 12,
  teamLimit: 12,
  pitchCount: 2,
  location: 'Boisko KS Wicher Gwiździny',   // miejsce turnieju (archiwum, strona)
});

const INT_KEYS = ['pointsWin', 'pointsDraw', 'pointsLoss', 'teamsCount', 'groupsCount', 'advancePerGroup', 'koSize',
  'matchMinutes', 'koMatchMinutes', 'finalMinutes', 'breakMinutes', 'maxPlayers', 'teamLimit', 'pitchCount'];

/** Parsuje JSON z bazy i dopełnia domyślnymi wartościami. */
function parseSettings(json) {
  let stored = {};
  try { stored = JSON.parse(json || '{}') || {}; } catch (_) { stored = {}; }
  return { ...DEFAULTS, ...stored };
}

/** Sprawdza łatkę ustawień; zwraca { ok, errors, value } (value = scalone ustawienia). */
function mergeSettings(current, patch) {
  const errors = [];
  const next = { ...current };
  for (const [k, v] of Object.entries(patch || {})) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, k)) { errors.push(`Nieznane ustawienie: ${k}`); continue; }
    if (INT_KEYS.includes(k)) {
      if (!Number.isInteger(v) || v < 0 || v > 1000) errors.push(`Ustawienie ${k} musi być liczbą całkowitą od 0 do 1000`);
      else next[k] = v;
    } else if (k === 'location') {
      if (typeof v !== 'string' || v.length > 120) errors.push('location musi być tekstem do 120 znaków'); else next[k] = v.trim();
    } else if (k === 'thirdPlaceMatch') {
      if (typeof v !== 'boolean') errors.push('thirdPlaceMatch musi być true lub false'); else next[k] = v;
    } else if (k === 'startTime') {
      if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) errors.push('startTime musi mieć format GG:MM'); else next[k] = v;
    }
  }
  for (const k of ['matchMinutes', 'koMatchMinutes', 'finalMinutes']) {
    if (next[k] < 1) errors.push(`Ustawienie ${k} musi być co najmniej 1`);
  }
  if (next.pitchCount < 1) errors.push('Liczba boisk musi być co najmniej 1');
  return { ok: errors.length === 0, errors, value: next };
}

module.exports = { DEFAULTS, parseSettings, mergeSettings };
