/**
 * t27-matches.js — sekcja „Terminarz i wyniki” publicznej strony turnieju 2027 (#t27-matches).
 * Karty grup (wg boiska i godziny) oraz kart faz pucharowych, zwijane przyciskiem nagłówka;
 * filtr „wszystkie / do rozegrania”. Dane tylko z T27.onState — bez własnego fetch.
 * BEZPIECZEŃSTWO: wyłącznie T27.el (textContent) — bez innerHTML.
 */
(function () {
  'use strict';
  const host = document.getElementById('t27-matches');
  if (!host || !window.T27) return;

  const T27 = window.T27;
  const el = T27.el;
  const TITLE = '📅 Terminarz i wyniki';
  const EMPTY_NONE = 'Terminarz zostanie opublikowany wkrótce.';
  const EMPTY_TODO = 'Brak meczów do rozegrania.';
  const KO_ORDER = ['R16', 'QF', 'SF', 'THIRD', 'FINAL'];
  const STATE_TEXT = {
    scheduled: 'Zaplanowany',
    in_progress: 'Trwa',
    awaiting_result: 'Czeka na wynik',
    approved: 'Zakończony',
  };

  const userCollapsed = new Map(); // klucz karty -> true/false, wybór użytkownika (przetrwa odświeżenia)
  let filter = 'all';              // 'all' | 'todo'
  let lastState = null;

  T27.addStyle('t27-matches', `
.t27-filter { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: 0 0 .75rem; font-size: .85rem; color: var(--muted); }
.t27-filter-btn { font-family: inherit; font-size: .85rem; background: var(--card); color: var(--text); border: 1px solid var(--border); border-radius: 999px; padding: .3rem .8rem; cursor: pointer; }
.t27-filter-btn[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: #fff; }
.t27-filter-btn:hover { opacity: .85; }
.t27-filter-btn:focus-visible, .t27-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.t27-mcard { margin-bottom: 1rem; }
.t27-toggle { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: .5rem; border: 0; cursor: pointer; font-family: inherit; color: var(--text); text-align: left; }
.t27-arrow { color: var(--muted); font-size: .85rem; }
.t27-mcard .match-row { grid-template-columns: 76px minmax(0, 1fr) 80px minmax(0, 1fr) 44px; }
.t27-mrow .team { white-space: normal; overflow-wrap: anywhere; }
.t27-tbd { font-weight: 400; font-style: italic; color: var(--muted); }
.t27-winner { font-weight: 800; }
.t27-pen { font-size: .7rem; font-weight: 500; color: var(--muted); margin-left: .3rem; white-space: nowrap; }
.t27-live-row { outline: 1px solid rgba(245, 158, 11, .6); outline-offset: -3px; border-radius: 6px; }
@media (max-width: 480px) {
  .t27-mcard .match-row { grid-template-columns: 52px minmax(0, 1fr) 56px minmax(0, 1fr) 28px; gap: .3rem; padding: .5rem .6rem; }
  .t27-mcard .match-meta { font-size: .65rem; }
}
`);

  const byStart = (a, b) => String(a.start || '').localeCompare(String(b.start || ''));
  const isDone = (m) => m.state === 'approved';

  /** Buduje listę kart: grupy (alfabetycznie), potem fazy pucharowe w kolejności KO_ORDER. */
  function buildBlocks(matches) {
    const groups = new Map();
    const ko = new Map();
    for (const m of matches) {
      if (m.stage === 'GROUP') {
        const g = m.group || '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(m);
      } else if (KO_ORDER.includes(m.stage)) {
        if (!ko.has(m.stage)) ko.set(m.stage, []);
        ko.get(m.stage).push(m);
      }
    }
    const blocks = [];
    [...groups.keys()].sort((a, b) => a.localeCompare(b)).forEach((g) => {
      const all = groups.get(g).sort(byStart);
      const base = g ? 'Grupa ' + g : 'Faza grupowa';
      const pitch = all[0].pitch;
      blocks.push({ key: 'G:' + g, title: pitch ? base + ' · ' + pitch : base, all });
    });
    KO_ORDER.filter((s) => ko.has(s)).forEach((s) => {
      blocks.push({ key: 'S:' + s, title: T27.stageLabel(s), all: ko.get(s).sort(byStart) });
    });
    return blocks;
  }

  function renderRow(m) {
    const done = isDone(m);
    const knockout = m.stage !== 'GROUP';
    const hasScore = m.goals1 != null && m.goals2 != null;
    const hasPen = hasScore && m.pen1 != null && m.pen2 != null;

    const cell = (name, src, right, winner) => el('div', {
      class: 'team' + (right ? ' right' : '') + (!name ? ' t27-tbd' : '') + (winner ? ' t27-winner' : ''),
      text: name || T27.srcLabel(src) || 'do ustalenia',
    });

    const pen = hasPen ? el('span', { class: 't27-pen', text: `(${m.pen1}:${m.pen2})` }) : null;
    const scorebox = el('div', {
      class: 'scorebox',
      'aria-label': hasScore
        ? `Wynik ${m.goals1}:${m.goals2}` + (hasPen ? `, karne ${m.pen1}:${m.pen2}` : '')
        : 'Wynik niezatwierdzony',
    },
      el('div', { class: 'score', text: hasScore ? m.goals1 : '–' }),
      el('span', { class: 'sep', text: ':' }),
      el('div', { class: 'score', text: hasScore ? m.goals2 : '–' }),
      pen);

    const stateText = STATE_TEXT[m.state] || '';
    const status = el('div', {
      class: 'match-status ' + (done ? 'played' : 'not-played'),
      title: stateText,
      'aria-label': stateText,
      text: T27.stateIcon(m.state),
    });

    return el('div', { class: 'match-row t27-mrow' + (m.state === 'in_progress' ? ' t27-live-row' : '') },
      el('div', { class: 'match-meta' },
        el('div', { text: T27.fmtTime(m.start) }),
        el('div', { text: m.code || '' })),
      cell(m.team1, m.src1, false, knockout && !!m.winner && m.winner === m.team1),
      scorebox,
      cell(m.team2, m.src2, true, knockout && !!m.winner && m.winner === m.team2),
      status);
  }

  function renderCard(b, idx, rows, collapsed) {
    const bodyId = 't27-mc-' + idx;
    return el('section', { class: 'card t27-mcard', 'aria-label': b.title },
      el('button', {
        type: 'button',
        class: 'card-header t27-toggle',
        'aria-expanded': String(!collapsed),
        'aria-controls': bodyId,
        onclick: () => { userCollapsed.set(b.key, !collapsed); render(lastState); },
      },
        el('span', { text: b.title }),
        el('span', { class: 't27-arrow', 'aria-hidden': 'true', text: collapsed ? '▸' : '▾' })),
      el('div', { class: 't27-mbody', id: bodyId, hidden: collapsed }, rows));
  }

  function filterBar() {
    const btn = (val, label) => el('button', {
      type: 'button',
      class: 't27-filter-btn',
      'aria-pressed': String(filter === val),
      onclick: () => { filter = val; render(lastState); },
    }, label);
    return el('div', { class: 't27-filter', role: 'group', 'aria-label': 'Filtr meczów' },
      el('span', { text: 'Pokaż tylko:' }),
      btn('all', 'wszystkie'),
      btn('todo', 'do rozegrania'));
  }

  function render(state) {
    lastState = state;
    const matches = state && Array.isArray(state.matches) ? state.matches : [];
    T27.clear(host);
    host.appendChild(el('div', { class: 'section-title', text: TITLE }));
    if (!matches.length) {
      host.appendChild(el('p', { class: 't27-empty', text: EMPTY_NONE }));
      return;
    }
    host.appendChild(filterBar());

    let shown = 0;
    buildBlocks(matches).forEach((b, idx) => {
      const rows = filter === 'todo' ? b.all.filter((m) => !isDone(m)) : b.all;
      if (!rows.length) return;
      const fullyPlayed = b.all.every(isDone);
      const collapsed = userCollapsed.has(b.key) ? userCollapsed.get(b.key) : fullyPlayed;
      host.appendChild(renderCard(b, idx, rows.map(renderRow), collapsed));
      shown++;
    });
    if (!shown) host.appendChild(el('p', { class: 't27-empty', text: filter === 'todo' ? EMPTY_TODO : EMPTY_NONE }));
  }

  T27.onState((state) => render(state));
})();
