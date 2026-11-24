'use strict';
/**
 * notify/events.js — powiadomienia push turnieju. Źródło danych: baza (repos), nie arkusz.
 * Teksty zachowane z edycji 2026 (worker.js). Wszystko dotyczy tylko AKTYWNEGO turnieju.
 * Każde powiadomienie wysyłane najwyżej raz: klucz zapisywany (markSent) przed wysyłką.
 */
const { addMinutes } = require('../tournament/schedule');
const { nowLocal } = require('../service/tournament');

const KO_LABELS = { R16: '1/8 Finału', QF: '1/4 Finału', SF: 'Półfinał', THIRD: 'Mecz o 3. miejsce', FINAL: 'FINAŁ' };

/** Odmiana 'gol' dla liczby bramek: 1 → gol, 2–4 → gole, inaczej goli. */
function golePl(n) {
  if (n === 1) return 'gol';
  if (n >= 2 && n <= 4) return 'gole';
  return 'goli';
}

/** 'YYYY-MM-DDTHH:MM' → 'HH:MM'. */
function hhmm(ts) {
  return typeof ts === 'string' ? ts.slice(11, 16) : '';
}

function createNotifier({ repos, sendPush, sendPushToTeams, now = () => nowLocal(), env = process.env, log = console }) {
  /** Zapisuje klucz; gdy nowy — wykonuje wywołania. Wyjątek jednego wywołania jest logowany, reszta idzie dalej. */
  async function once(tid, key, ...calls) {
    if (!repos.tournaments.markSent(tid, key)) return;
    for (const call of calls) {
      try {
        await call();
      } catch (err) {
        log.error(`[powiadomienia] ${key}: ${err && err.message}`);
      }
    }
  }

  function active() {
    return repos.tournaments.getActive() || null;
  }

  async function groupResult(tid, m) {
    const title = `⚽ ${m.team1Name} ${m.goals1}:${m.goals2} ${m.team2Name}`;
    const body = `Wynik meczu grupowego · godz. ${hhmm(m.start)}`;
    await once(tid, `grp:${m.code}`, () => sendPushToTeams([m.team1Name, m.team2Name], title, body, '/', true));
  }

  async function knockoutResult(tid, m) {
    const label = KO_LABELS[m.stage] || m.stage;
    const title = `⚽ ${label}: ${m.team1Name} ${m.goals1}:${m.goals2} ${m.team2Name}`;
    const winner = m.winnerId != null && m.winnerId === m.team1Id ? m.team1Name
      : m.winnerId != null && m.winnerId === m.team2Id ? m.team2Name : null;
    const karne = m.pen1 != null && m.pen2 != null ? `Po karnych (${m.pen1}:${m.pen2}). ` : '';
    const body = `${karne}Wygrywa: ${winner ?? '?'}`;
    await once(tid, `ko:${m.code}`,
      () => sendPush(title, body),
      () => sendPushToTeams([m.team1Name, m.team2Name], title, body));
  }

  async function groupProgress(tid) {
    const c = repos.matches.counts(tid);
    if (!(c.groupTotal > 0)) return;
    if (c.groupApproved >= Math.ceil(c.groupTotal / 2)) {
      await once(tid, 'groupHalf', () => sendPush('⚽ Połowa fazy grupowej za nami!',
        `Rozegrano ${c.groupApproved} z ${c.groupTotal} meczy grupowych. Sprawdź wyniki!`));
    }
    if (c.groupApproved === c.groupTotal) {
      await once(tid, 'groupDone', () => sendPush('✅ Faza grupowa zakończona!',
        'Wszystkie mecze grupowe rozegrane. Zaczyna się faza pucharowa!'));
    }
  }

  async function finalEvents(tid) {
    const scorers = repos.matches.topScorers(tid);
    if (scorers.length > 0) {
      const max = Math.max(...scorers.map((s) => s.total));
      const leaders = scorers.filter((s) => s.total === max);
      let title;
      let body;
      if (leaders.length === 1) {
        title = `👑 Król Strzelców: ${leaders[0].name}`;
        body = `${max} ${golePl(max)} · ${leaders[0].teamName}`;
      } else {
        title = `👑 Królowie Strzelców: ${leaders.map((l) => l.name).join(', ')}`;
        const teams = [...new Set(leaders.map((l) => l.teamName))];
        body = `${max} ${golePl(max)} · ${teams.join(', ')}`;
      }
      await once(tid, 'topScorer', () => sendPush(title, body));
    }
    await once(tid, 'tournamentEnd', () => sendPush('🏁 Turniej zakończony!',
      'Sprawdź wszystkie wyniki, klasyfikację końcową i Króla Strzelców 🏆', '/'));
  }

  /** Wołane po zatwierdzeniu (lub korekcie) wyniku. Korekta nie wysyła ponownie — klucze to blokują. */
  async function onApproved({ tournamentId, match } = {}) {
    try {
      const a = active();
      if (!a || !match || a.id !== tournamentId) return;
      const tid = a.id;
      if (match.stage === 'GROUP') await groupResult(tid, match);
      else await knockoutResult(tid, match);
      await groupProgress(tid);
      if (match.stage === 'FINAL') await finalEvents(tid);
    } catch (err) {
      log.error(`[powiadomienia] onApproved: ${err && err.message}`);
    }
  }

  /** Zdarzenia czasowe; wołane co minutę. Bez meczów nic nie robi. */
  async function tick() {
    try {
      const a = active();
      if (!a) return;
      const tid = a.id;
      const matches = repos.matches.listMatches(tid).filter((m) => m.start);
      if (matches.length === 0) return;
      const t = now();
      const first = matches.reduce((min, m) => (m.start < min ? m.start : min), matches[0].start);

      if (t >= addMinutes(first, -60) && t < first) {
        await once(tid, 'pre1h', () => sendPush('⚽ Turniej za godzinę!', `${a.name} – start meczów o ${hhmm(first)}!`));
      }
      if (t >= addMinutes(first, 5)) {
        await once(tid, 'started', () => sendPush('🏁 Turniej się rozpoczął!', `${a.name} – wyniki na bieżąco!`));
      }
      const fin = matches.find((m) => m.stage === 'FINAL');
      if (fin && t >= addMinutes(fin.start, -30) && t < fin.start) {
        await once(tid, 'final30', () => sendPush('🏆 Finał za 30 minut!', `${a.name} – finał planowany o ${hhmm(fin.start)}!`));
      }
      const teamLimit = Number(a.settings && a.settings.teamLimit) || 0;
      if (teamLimit > 0 && repos.teams.listTeams(tid).length >= teamLimit) {
        await once(tid, 'teamsFull', () => sendPush('🎽 Wszystkie miejsca zajęte!',
          'Lista rezerwowa otwarta — kontakt na stronie.', '/'));
      }
      for (let i = 1; i <= 20; i++) {
        const url = env[`PHOTOS_URL_${i}`];
        if (!url) break;
        if (!String(url).startsWith('https://')) continue;
        const title = '📸 Zdjęcia z turnieju dostępne!' + (i > 1 ? ` (album ${i})` : '');
        await once(tid, `photos_${i}`, () => sendPush(title, `Sprawdź zdjęcia z ${a.name}`, url));
      }
    } catch (err) {
      log.error(`[powiadomienia] tick: ${err && err.message}`);
    }
  }

  /** Uruchamia tick co intervalMs; zwraca stop(). */
  function start(intervalMs = 60000) {
    const timer = setInterval(() => { tick(); }, intervalMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return () => clearInterval(timer);
  }

  return { onApproved, tick, start };
}

module.exports = { createNotifier };
