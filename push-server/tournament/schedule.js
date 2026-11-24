'use strict';

// Terminarz turnieju: mecze grupowe, drabinka pucharowa, wykrywanie konfliktów, przesuwanie.
// Czysto funkcyjnie: bez mutowania wejścia, bez Date.now(), bez zależności od strefy czasowej.

const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const KO_ORDER = ['R16', 'QF', 'SF', 'THIRD', 'FINAL'];

function parse(ts) {
  const m = typeof ts === 'string' ? TS_RE.exec(ts) : null;
  if (!m) throw new Error(`Zły format czasu: ${ts}`);
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  return Date.UTC(y, mo - 1, d, h, mi);
}

function format(ms) {
  const d = new Date(ms);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getUTCFullYear(), 4)}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

function addMinutes(ts, n) {
  if (!Number.isFinite(n)) throw new Error('Liczba minut musi być liczbą.');
  return format(parse(ts) + n * 60000);
}

function diffMinutes(a, b) {
  return (parse(b) - parse(a)) / 60000;
}

function endOf(match) {
  return addMinutes(match.start, match.durationMin);
}

function assertNonNegInt(v, name) {
  if (!Number.isInteger(v) || v < 0) {
    throw new Error(`${name} musi być nieujemną liczbą całkowitą.`);
  }
}

// Domyślny porządek gier w grupie. roundrobin.js ładowany leniwie (tylko gdy potrzebny).
function defaultOrder(teamIds) {
  const rr = require('./roundrobin');
  return rr.flatten(rr.roundRobin(teamIds));
}

// Przeplata kolejki meczów (po jednej z każdej grupy, w kolejności tablicy).
function interleave(queues) {
  const out = [];
  const idx = queues.map(() => 0);
  let progressed = true;
  while (progressed) {
    progressed = false;
    queues.forEach((q, i) => {
      if (idx[i] < q.length) {
        out.push(q[idx[i]++]);
        progressed = true;
      }
    });
  }
  return out;
}

function generateGroupSchedule({ date, startTime, matchMinutes, breakMinutes, groups, orderMatches } = {}) {
  assertNonNegInt(matchMinutes, 'matchMinutes');
  assertNonNegInt(breakMinutes, 'breakMinutes');
  if (!Array.isArray(groups)) throw new Error('groups musi być tablicą.');
  const baseTs = `${date}T${startTime}`;
  parse(baseTs);
  const step = matchMinutes + breakMinutes;

  // pitchId -> lista kolejek (po jednej na grupę), w kolejności grup
  const byPitch = new Map();
  for (const g of groups) {
    const teamIds = g.teamIds || [];
    const pairs = orderMatches ? orderMatches(teamIds) : defaultOrder(teamIds);
    const perRound = Math.max(1, Math.floor(teamIds.length / 2));
    const queue = pairs.map(([a, b], idx) => ({
      id: `${g.id}-${idx + 1}`,
      stage: 'GROUP',
      groupId: g.id,
      pitchId: g.pitchId,
      round: Math.floor(idx / perRound) + 1,
      team1Id: a,
      team2Id: b,
      durationMin: matchMinutes,
    }));
    if (!byPitch.has(g.pitchId)) byPitch.set(g.pitchId, []);
    byPitch.get(g.pitchId).push(queue);
  }

  const out = [];
  for (const queues of byPitch.values()) {
    interleave(queues).forEach((m, slot) => {
      out.push({ ...m, slot, start: addMinutes(baseTs, slot * step) });
    });
  }
  return out;
}

function defaultKoStart(matches, breakMinutes) {
  assertNonNegInt(breakMinutes, 'breakMinutes');
  if (!Array.isArray(matches) || matches.length === 0) throw new Error('Brak meczów grupowych.');
  let latest = null;
  for (const m of matches) {
    const e = endOf(m);
    if (latest === null || parse(e) > parse(latest)) latest = e;
  }
  return addMinutes(latest, breakMinutes);
}

function generateKnockoutSchedule({ bracket, pitchIds, startAt, koMatchMinutes, finalMinutes, breakMinutes } = {}) {
  if (!Array.isArray(pitchIds) || pitchIds.length === 0) {
    throw new Error('Potrzebne jest co najmniej jedno boisko.');
  }
  assertNonNegInt(koMatchMinutes, 'koMatchMinutes');
  assertNonNegInt(finalMinutes, 'finalMinutes');
  assertNonNegInt(breakMinutes, 'breakMinutes');
  parse(startAt);
  const items = Array.isArray(bracket) ? bracket : [];
  for (const b of items) {
    if (!KO_ORDER.includes(b.stage)) throw new Error(`Nieznany etap: ${b.stage}`);
  }

  const out = [];
  const pitchCount = new Map();
  let prevEnd = null;
  let roundNo = 0;
  for (const stage of KO_ORDER) {
    const stageItems = items.filter(b => b.stage === stage);
    if (stageItems.length === 0) continue;
    roundNo++;
    const stageStart = prevEnd === null ? startAt : addMinutes(prevEnd, breakMinutes);
    const dur = stage === 'FINAL' ? finalMinutes : koMatchMinutes;
    const cursor = new Map(); // pitchId -> najbliższy wolny moment na boisku w tym etapie
    let stageEnd = stageStart;
    stageItems.forEach((b, i) => {
      const pitchId = pitchIds[i % pitchIds.length];
      const start = cursor.get(pitchId) ?? stageStart;
      const end = addMinutes(start, dur);
      cursor.set(pitchId, addMinutes(end, breakMinutes));
      const slot = pitchCount.get(pitchId) ?? 0;
      pitchCount.set(pitchId, slot + 1);
      out.push({
        id: b.id,
        stage,
        pitchId,
        round: roundNo,
        slot,
        team1Id: null,
        team2Id: null,
        start,
        durationMin: dur,
      });
      if (parse(end) > parse(stageEnd)) stageEnd = end;
    });
    prevEnd = stageEnd;
  }
  return out;
}

function spanOf(m) {
  const s = parse(m.start);
  return [s, s + m.durationMin * 60000];
}

function overlaps(a, b) {
  const [as, ae] = spanOf(a);
  const [bs, be] = spanOf(b);
  return as < be && bs < ae;
}

function teamsOf(m) {
  return [m.team1Id, m.team2Id].filter(x => x != null);
}

function sharesTeam(a, b) {
  const tb = teamsOf(b);
  return teamsOf(a).some(t => tb.includes(t));
}

function findConflicts(matches) {
  const res = [];
  for (let i = 0; i < matches.length; i++) {
    for (let j = i + 1; j < matches.length; j++) {
      const a = matches[i];
      const b = matches[j];
      if (!overlaps(a, b)) continue;
      if (a.pitchId === b.pitchId) res.push({ type: 'PITCH', matchIds: [a.id, b.id] });
      if (sharesTeam(a, b)) res.push({ type: 'TEAM', matchIds: [a.id, b.id] });
    }
  }
  return res;
}

function conflictKey(c) {
  return `${c.type}|${c.matchIds.join('|')}`;
}

function shift(matches, opts = {}) {
  const { groupId, fromMatchId, minutes, includePitchMates = false } = opts;
  if (!Number.isFinite(minutes)) throw new Error('minutes musi być liczbą.');
  const from = matches.find(m => m.id === fromMatchId);
  if (!from) {
    return { ok: false, errors: [`Nie znaleziono meczu o id „${fromMatchId}”.`] };
  }
  const gid = groupId === undefined ? from.groupId : groupId;
  if (from.groupId !== gid) {
    return { ok: false, errors: [`Mecz „${fromMatchId}” nie należy do grupy „${gid}”.`] };
  }

  const t0 = parse(from.start);
  const moved = new Set();
  for (const m of matches) {
    if (parse(m.start) < t0) continue;
    const sameGroup = m.groupId === gid;
    const pitchMate = includePitchMates &&
      m.groupId !== undefined && m.groupId !== gid && m.pitchId === from.pitchId;
    if (sameGroup || pitchMate) moved.add(m.id);
  }

  const result = matches.map(m => ({
    ...m,
    start: moved.has(m.id) ? addMinutes(m.start, minutes) : m.start,
  }));
  const changed = matches
    .filter(m => moved.has(m.id))
    .map(m => ({ id: m.id, from: m.start, to: addMinutes(m.start, minutes) }));

  // Ostrzegamy tylko o nakładaniach, które powstały po przesunięciu i dotyczą przesuniętego meczu.
  const before = new Set(findConflicts(matches).map(conflictKey));
  const warnings = findConflicts(result)
    .filter(c => !before.has(conflictKey(c)) && c.matchIds.some(id => moved.has(id)))
    .map(c => `Po przesunięciu nakładanie (${c.type === 'PITCH' ? 'boisko' : 'drużyna'}) ` +
      `między meczami ${c.matchIds[0]} i ${c.matchIds[1]}.`);

  return { ok: true, matches: result, changed, warnings };
}

module.exports = {
  addMinutes,
  diffMinutes,
  endOf,
  generateGroupSchedule,
  defaultKoStart,
  generateKnockoutSchedule,
  findConflicts,
  shift,
};
