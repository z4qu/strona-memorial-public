/**
 * t27-tables.js — widok publicznej strony turnieju 2027: tabele grup (#t27-tables)
 * oraz klasyfikacja strzelców (#t27-scorers). Moduł tylko rejestruje odbiorcę stanu w T27.onState.
 * BEZPIECZEŃSTWO: wszystkie dane wstawiane wyłącznie przez T27.el (textContent) — bez innerHTML.
 */
(function () {
  'use strict';
  const T27 = window.T27;
  if (!T27) return;

  const SCORER_LIMIT = 15;
  const STAGE_KEYS = ['GROUP', 'R16', 'QF', 'SF', 'THIRD', 'FINAL'];
  const STAGE_SHORT = { GROUP: 'Grupa', R16: '1/8', QF: '1/4', SF: '1/2', THIRD: '3. m.', FINAL: 'Finał' };
  const TABLE_HEAD = [
    ['Poz.', 'pozycja'], ['Drużyna', 'drużyna'], ['M', 'mecze'], ['Z', 'zwycięstwa'], ['R', 'remisy'],
    ['P', 'porażki'], ['Bramki', 'bramki strzelone:stracone'], ['Bilans', 'bilans bramek'], ['Pkt', 'punkty'],
  ];
  const TIED_TITLE = 'równa liczba punktów, kolejność do decyzji organizatora';

  const CSS = `
#t27-tables .sr-only, #t27-scorers .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
.t27-group-title { font-size: 1rem; margin: 0 0 .5rem; color: var(--accent2, #f59e0b); }
.t27-table { width: 100%; border-collapse: collapse; font-size: .9rem; }
.t27-table th { font-size: .72rem; text-transform: uppercase; letter-spacing: .03em; color: var(--muted, #94a3b8); background: var(--card, rgba(255,255,255,.06)); padding: .45rem .4rem; text-align: center; white-space: nowrap; border-bottom: 1px solid var(--border, rgba(255,255,255,.1)); }
.t27-table td { padding: .45rem .4rem; text-align: center; white-space: nowrap; border-bottom: 1px solid var(--border, rgba(255,255,255,.1)); }
.t27-table tr:last-child td { border-bottom: none; }
.t27-table .t27-left { text-align: left; }
.t27-table .t27-rank { font-weight: 700; color: var(--muted, #94a3b8); }
.t27-table .t27-pts { font-weight: 700; color: var(--text, #f1f5f9); }
.t27-table .t27-name { font-weight: 600; }
.t27-tied { margin-left: .2rem; font-size: .75rem; font-weight: 700; color: var(--muted, #94a3b8); cursor: help; }
.t27-advance td { background: rgba(34,197,94,.10); }
.t27-advance td:first-child { box-shadow: inset 3px 0 0 var(--green, #22c55e); }
.t27-gold td { background: rgba(245,158,11,.12); }
.t27-gold td:first-child { box-shadow: inset 3px 0 0 var(--accent2, #f59e0b); }
.t27-legend { margin: .6rem 0 0; font-size: .78rem; color: var(--muted, #94a3b8); }
.t27-more { margin-top: .75rem; background: var(--card, #334155); color: var(--text, #f1f5f9); border: 1px solid var(--border, #475569); border-radius: 8px; padding: .45rem .9rem; font: inherit; font-size: .85rem; cursor: pointer; }
.t27-more:hover, .t27-more:focus-visible { border-color: var(--accent, #3b82f6); }
`;

  let scorersExpanded = false;
  let lastState = null;

  const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  const signed = (x) => (x > 0 ? '+' + x : x < 0 ? '−' + Math.abs(x) : '0');
  const txt = (v) => (v == null || v === '' ? '–' : String(v));

  /** Grupa rozegrała wszystkie mecze fazy grupowej (i ma choć jeden mecz). */
  function groupComplete(state, name) {
    const ms = (state.matches || []).filter((m) => m && m.stage === 'GROUP' && m.group === name);
    return ms.length > 0 && ms.every((m) => m.state === 'approved');
  }

  function renderGroupCard(state, g, settings) {
    const card = T27.el('div', { class: 't27-card' }, T27.el('h3', { class: 't27-group-title', text: `Grupa ${txt(g.name)}` }));
    const rows = g.standings || [];
    if (!rows.length) {
      card.appendChild(T27.el('p', { class: 't27-empty', text: 'Brak danych tabeli.' }));
      return card;
    }
    const complete = groupComplete(state, g.name);
    const advanceN = n(settings.advancePerGroup);

    const head = T27.el('tr', null, TABLE_HEAD.map(([label, title], i) =>
      T27.el('th', { scope: 'col', title, class: i === 1 ? 't27-left' : null }, label)));

    const body = rows.map((s, i) => {
      const pos = s.position != null ? n(s.position) : i + 1;
      const advance = complete && pos <= advanceN;
      const gf = n(s.gf), ga = n(s.ga);
      const gd = s.gd != null ? n(s.gd) : gf - ga;
      const posCell = T27.el('td', { class: 't27-rank' }, String(pos),
        s.tied ? T27.el('span', { class: 't27-tied', title: TIED_TITLE, 'aria-label': TIED_TITLE }, '=') : null);
      return T27.el('tr', { class: advance ? 't27-advance' : null }, posCell,
        T27.el('td', { class: 't27-left t27-name', text: txt(s.team) }),
        T27.el('td', { text: String(n(s.played)) }),
        T27.el('td', { text: String(n(s.wins)) }),
        T27.el('td', { text: String(n(s.draws)) }),
        T27.el('td', { text: String(n(s.losses)) }),
        T27.el('td', { text: `${gf}:${ga}` }),
        T27.el('td', { text: signed(gd) }),
        T27.el('td', { class: 't27-pts', text: String(n(s.points)) }));
    });

    card.appendChild(T27.el('div', { class: 't27-scroll' },
      T27.el('table', { class: 't27-table' },
        T27.el('caption', { class: 'sr-only', text: `Tabela grupy ${txt(g.name)}` }),
        T27.el('thead', null, head),
        T27.el('tbody', null, body))));

    card.appendChild(T27.el('p', { class: 't27-legend', text:
      `Punktacja: zwycięstwo ${txt(settings.pointsWin)} · remis ${txt(settings.pointsDraw)} · porażka ${txt(settings.pointsLoss)}` }));
    return card;
  }

  function renderTables(state) {
    const box = document.getElementById('t27-tables');
    if (!box) return;
    const groups = (state && state.groups) || [];
    const settings = (state && state.settings) || {};
    T27.clear(box);
    box.appendChild(T27.el('h2', { class: 't27-title', text: '📊 Tabele grup' }));
    if (!groups.length) {
      box.appendChild(T27.el('p', { class: 't27-empty', text: 'Tabele pojawią się po ustaleniu grup.' }));
      return;
    }
    box.appendChild(T27.el('div', { class: 't27-grid' },
      groups.map((g) => renderGroupCard(state, g, settings))));
  }

  function renderScorers(state) {
    lastState = state;
    const box = document.getElementById('t27-scorers');
    if (!box) return;
    T27.clear(box);
    box.appendChild(T27.el('h2', { class: 't27-title', text: '👑 Król strzelców' }));

    const scorers = ((state && state.scorers) || []).filter(Boolean);
    if (!scorers.length) {
      box.appendChild(T27.el('p', { class: 't27-empty', text: 'Brak bramek zawodników.' }));
      return;
    }

    // Sortowanie malejąco po łącznej liczbie bramek; remis = ta sama pozycja (wzorzec 1,1,3).
    const sorted = scorers.slice().sort((a, b) => n(b.total) - n(a.total));
    let prev = null, pos = 0;
    const ranked = sorted.map((s, i) => {
      const t = n(s.total);
      if (prev === null || t !== prev) pos = i + 1;
      prev = t;
      return { s, pos, t };
    });

    // Pokazuj tylko etapy, w których ktokolwiek ma bramki.
    const stages = STAGE_KEYS.filter((k) => sorted.some((s) => n((s.byStage || {})[k]) > 0));

    const head = T27.el('tr', null,
      T27.el('th', { scope: 'col', title: 'pozycja' }, 'Poz.'),
      T27.el('th', { scope: 'col', class: 't27-left' }, 'Zawodnik'),
      T27.el('th', { scope: 'col', class: 't27-left' }, 'Drużyna'),
      stages.map((k) => T27.el('th', { scope: 'col', title: T27.stageLabel(k) }, STAGE_SHORT[k])),
      T27.el('th', { scope: 'col', title: 'razem' }, 'Σ'));

    const visible = scorersExpanded ? ranked : ranked.slice(0, SCORER_LIMIT);
    const body = visible.map((r) => {
      const bs = r.s.byStage || {};
      return T27.el('tr', { class: r.pos === 1 && r.t > 0 ? 't27-gold' : null },
        T27.el('td', { class: 't27-rank', text: String(r.pos) }),
        T27.el('td', { class: 't27-left t27-name', text: txt(r.s.name) }),
        T27.el('td', { class: 't27-left', text: txt(r.s.team) }),
        stages.map((k) => T27.el('td', { text: n(bs[k]) > 0 ? String(n(bs[k])) : '–' })),
        T27.el('td', { class: 't27-pts', text: String(r.t) }));
    });

    box.appendChild(T27.el('div', { class: 't27-scroll' },
      T27.el('table', { class: 't27-table' },
        T27.el('caption', { class: 'sr-only', text: 'Klasyfikacja strzelców' }),
        T27.el('thead', null, head),
        T27.el('tbody', null, body))));

    if (ranked.length > SCORER_LIMIT) {
      box.appendChild(T27.el('button', {
        type: 'button',
        class: 't27-more',
        'aria-expanded': String(scorersExpanded),
        onclick: () => { scorersExpanded = !scorersExpanded; renderScorers(lastState); },
      }, scorersExpanded ? 'Pokaż mniej' : `Pokaż wszystkich (${ranked.length})`));
    }
  }

  T27.addStyle('t27-tables', CSS);
  T27.onState((state) => {
    try { renderTables(state); } catch (e) { console.error('[t27-tables]', e); }
    try { renderScorers(state); } catch (e) { console.error('[t27-tables]', e); }
  });
})();
