/**
 * t27-knockout.js — sekcja „Faza pucharowa” w #t27-knockout: drabinka jako kolumny rund
 * (flexbox, bez bibliotek). Kolumny: R16 → QF → SF → FINAL; mecz o 3. miejsce pod drabinką.
 * Dane tylko przez T27.onState; budowanie DOM wyłącznie przez T27.el (textContent).
 */
(function () {
  'use strict';
  const T27 = window.T27;
  if (!T27) return;

  const STAGE_ORDER = ['R16', 'QF', 'SF', 'FINAL'];
  const STATE_TXT = {
    scheduled: 'Zaplanowany',
    in_progress: 'W trakcie',
    awaiting_result: 'Oczekuje na wynik',
    approved: 'Zatwierdzony',
  };

  T27.addStyle('t27-knockout', `
.t27-ko-title { font-size: 1.1rem; margin: 0 0 .75rem; color: var(--text, #f1f5f9); }
.t27-bracket {
  display: flex; align-items: stretch; gap: 1rem;
  overflow-x: auto; padding-bottom: .5rem; -webkit-overflow-scrolling: touch;
}
.t27-bracket:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
.t27-bcol { flex: 0 0 200px; display: flex; flex-direction: column; min-width: 0; }
.t27-bcol-title {
  font-size: .72rem; text-transform: uppercase; letter-spacing: .06em; font-weight: 600;
  color: var(--muted, #94a3b8); margin: 0 0 .5rem;
}
.t27-bcol-matches {
  flex: 1; display: flex; flex-direction: column; justify-content: space-around; gap: .6rem;
}
.t27-bm {
  background: var(--surface, #1e293b); border: 1px solid var(--border, #475569);
  border-radius: 10px; overflow: hidden;
}
.t27-bm--live { outline: 2px solid #f5c518; outline-offset: -1px; }
.t27-bm-head {
  display: flex; justify-content: space-between; align-items: center; gap: .5rem;
  background: var(--card, #334155); padding: .3rem .6rem;
  font-size: .7rem; color: var(--muted, #94a3b8);
}
.t27-bm-row {
  display: flex; justify-content: space-between; align-items: center; gap: .5rem;
  padding: .4rem .6rem; font-size: .85rem;
}
.t27-bm-row + .t27-bm-row { border-top: 1px solid var(--border, #475569); }
.t27-bm-team { min-width: 0; overflow-wrap: anywhere; }
.t27-bm-tbd { color: var(--muted, #94a3b8); font-style: italic; }
.t27-bm-score { white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 600; }
.t27-bm-pen { font-size: .7rem; font-weight: 400; color: var(--muted, #94a3b8); }
.t27-bm-win .t27-bm-team, .t27-bm-win .t27-bm-score { font-weight: 700; }
.t27-third { margin-top: 1.25rem; max-width: 200px; }
.t27-champion {
  margin-top: 1rem; padding: .6rem .9rem; border-radius: 10px; text-align: center;
  background: var(--win-bg, rgba(34,197,94,0.15)); border: 1px solid var(--green, #22c55e);
  color: var(--text, #f1f5f9); font-weight: 700;
}
`);

  const numOf = (code) => {
    const m = /(\d+)$/.exec(String(code || ''));
    return m ? Number(m[1]) : 0;
  };

  function codeLabel(m) {
    const code = String(m.code || '');
    if (code === 'FINAL') return 'Finał';
    if (code === 'THIRD') return '3. miejsce';
    if (/^QF\d+$/.test(code)) return 'ĆF ' + numOf(code);
    if (/^SF\d+$/.test(code)) return 'PF ' + numOf(code);
    if (/^R16-\d+$/.test(code)) return '1/8 · ' + numOf(code);
    return code;
  }

  const byNumber = (a, b) => numOf(a.code) - numOf(b.code) || String(a.code).localeCompare(String(b.code));

  function teamRow(name, src, goals, pen, approved, won) {
    const known = name != null && name !== '';
    const label = known ? String(name) : (T27.srcLabel(src) || 'do ustalenia');
    const score = approved && goals != null ? String(goals) : '–';
    return T27.el('div', { class: 't27-bm-row' + (won ? ' t27-bm-win' : '') },
      T27.el('span', { class: 't27-bm-team' + (known ? '' : ' t27-bm-tbd'), text: label }),
      T27.el('span', { class: 't27-bm-score' },
        score,
        approved && pen != null ? T27.el('span', { class: 't27-bm-pen', text: ' (' + pen + ')' }) : null
      )
    );
  }

  function tile(m) {
    const approved = m.state === 'approved';
    const stateTxt = STATE_TXT[m.state] || '';
    const meta = [m.start ? T27.fmtTime(m.start) : '', m.pitch || ''].filter(Boolean).join(' · ');
    const won = (name) => Boolean(m.winner) && name != null && name === m.winner;
    return T27.el('div', { class: 't27-bm' + (m.state === 'in_progress' ? ' t27-bm--live' : '') },
      T27.el('div', { class: 't27-bm-head' },
        T27.el('span', { text: codeLabel(m) }),
        T27.el('span', null,
          T27.el('span', { title: stateTxt, 'aria-label': stateTxt, text: T27.stateIcon(m.state) + ' ' }),
          meta
        )
      ),
      teamRow(m.team1, m.src1, m.goals1, m.pen1, approved, won(m.team1)),
      teamRow(m.team2, m.src2, m.goals2, m.pen2, approved, won(m.team2))
    );
  }

  function column(stage, list) {
    return T27.el('div', { class: 't27-bcol' },
      T27.el('h3', { class: 't27-bcol-title', text: T27.stageLabel(stage) }),
      T27.el('div', { class: 't27-bcol-matches' }, list.map(tile))
    );
  }

  function render(state) {
    const node = document.getElementById('t27-knockout');
    if (!node) return;
    T27.clear(node);

    const matches = state && Array.isArray(state.matches)
      ? state.matches.filter((m) => m && m.stage && m.stage !== 'GROUP')
      : [];
    if (!matches.length) return; // pusty kontener: sekcja ukryta przez :empty

    const columns = STAGE_ORDER
      .map((stage) => ({ stage, list: matches.filter((m) => m.stage === stage).sort(byNumber) }))
      .filter((c) => c.list.length);
    const third = matches.filter((m) => m.stage === 'THIRD').sort(byNumber);
    const champion = matches.find((m) => m.stage === 'FINAL' && m.state === 'approved' && m.winner);

    node.appendChild(T27.el('h2', { class: 't27-ko-title', text: '🏆 Faza pucharowa' }));
    node.appendChild(T27.el('div', {
      class: 't27-bracket', role: 'region', tabindex: '0', 'aria-label': 'Drabinka fazy pucharowej',
    }, columns.map((c) => column(c.stage, c.list))));

    if (third.length) {
      node.appendChild(T27.el('div', { class: 't27-third' },
        T27.el('h3', { class: 't27-bcol-title', text: 'Mecz o 3. miejsce' }),
        third.map(tile)
      ));
    }
    if (champion) {
      node.appendChild(T27.el('div', { class: 't27-champion', text: '🥇 Mistrz: ' + champion.winner }));
    }
  }

  T27.onState((state) => render(state));
})();
