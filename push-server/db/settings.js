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
  announcements: [],                        // ogłoszenia na stronie: [{ text, url? }], maks. 10
});

const MAX_ANNOUNCEMENTS = 10;

const INT_KEYS = ['pointsWin', 'pointsDraw', 'pointsLoss', 'teamsCount', 'groupsCount', 'advancePerGroup', 'koSize',
  'matchMinutes', 'koMatchMinutes', 'finalMinutes', 'breakMinutes', 'maxPlayers', 'teamLimit', 'pitchCount'];

/** Sprawdza listę ogłoszeń; zwraca { error } albo { value } (oczyszczone pola text/url). */
function validateAnnouncements(v) {
  if (!Array.isArray(v)) return { error: 'announcements musi być listą' };
  if (v.length > MAX_ANNOUNCEMENTS) return { error: `announcements: maksymalnie ${MAX_ANNOUNCEMENTS} ogłoszeń` };
  const value = [];
  for (let i = 0; i < v.length; i++) {
    const a = v[i];
    if (!a || typeof a !== 'object' || Array.isArray(a)) return { error: `Ogłoszenie ${i + 1}: nieprawidłowy format` };
    const text = typeof a.text === 'string' ? a.text.trim() : '';
    if (text.length < 1 || text.length > 200) return { error: `Ogłoszenie ${i + 1}: tekst musi mieć od 1 do 200 znaków` };
    const url = a.url === undefined || a.url === null ? '' : a.url;
    if (typeof url !== 'string') return { error: `Ogłoszenie ${i + 1}: link musi być tekstem` };
    if (url !== '') {
      if (url.length > 300) return { error: `Ogłoszenie ${i + 1}: link może mieć do 300 znaków` };
      let ok = false;
      if (url.startsWith('https://')) { try { ok = new URL(url).protocol === 'https:'; } catch (_) { ok = false; } }
      if (!ok) return { error: `Ogłoszenie ${i + 1}: link musi zaczynać się od https://` };
    }
    value.push(url ? { text, url } : { text });
  }
  return { value };
}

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
    } else if (k === 'announcements') {
      const r = validateAnnouncements(v);
      if (r.error) errors.push(r.error); else next[k] = r.value;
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

module.exports = { DEFAULTS, MAX_ANNOUNCEMENTS, parseSettings, mergeSettings };
