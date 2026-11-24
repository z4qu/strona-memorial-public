/**
 * t27-status.js — karta statusu turnieju 2027 w kontenerze #t27-status:
 * nazwa, data, postęp faz, aktualny/oczekujący mecz, czas ostatniej aktualizacji i przycisk odświeżenia.
 * Dane tylko przez T27.el (textContent), bez innerHTML.
 */
(function () {
  'use strict';
  const T27 = window.T27;
  if (!T27) return;

  T27.addStyle('t27-status', `
.t27-status-card { padding: 1rem; }
.t27-status-name { font-size: 1.3rem; line-height: 1.25; margin: 0 0 .35rem; overflow-wrap: anywhere; }
.t27-status-meta { display: flex; flex-wrap: wrap; gap: .4rem .9rem; color: var(--muted, #94a3b8); font-size: .9rem; margin-bottom: .9rem; }
.t27-status-year { color: var(--accent2, #f59e0b); font-weight: 700; }
.t27-status-row { margin: .55rem 0; }
.t27-status-label { font-size: .85rem; margin-bottom: .25rem; }
.t27-progress { display: block; width: 100%; height: .7rem; accent-color: var(--accent, #3b82f6); }
.t27-status-live, .t27-status-wait { margin: .7rem 0 0; font-weight: 600; overflow-wrap: anywhere; }
.t27-status-live { color: var(--accent2, #f59e0b); }
.t27-status-wait { color: var(--text, #f1f5f9); }
.t27-status-actions { margin-top: .8rem; }
.t27-status-updated { margin: .6rem 0 0; color: var(--muted, #94a3b8); font-size: .82rem; }
.t27-status-hint { margin: .3rem 0 0; color: var(--muted, #94a3b8); font-size: .8rem; }
.t27-btn { background: var(--card, #334155); color: var(--text, #f1f5f9); border: 1px solid var(--border, #475569); border-radius: 8px; padding: .4rem .85rem; min-height: 2.2rem; font: inherit; font-size: .85rem; font-weight: 600; cursor: pointer; transition: background .15s, border-color .15s; }
.t27-btn:hover:not(:disabled) { background: var(--accent, #3b82f6); border-color: var(--accent, #3b82f6); }
.t27-btn:disabled { opacity: .6; cursor: wait; }
`);

  // Przycisk tworzony raz, żeby stan „wyłączony” przetrwał ponowne renderowanie karty.
  let refreshBtn = null;

  function onRefresh() {
    const btn = getRefreshBtn();
    btn.disabled = true;
    Promise.resolve(T27.refresh()).finally(() => { btn.disabled = false; });
  }

  function getRefreshBtn() {
    if (!refreshBtn) {
      refreshBtn = T27.el('button', { class: 't27-btn', type: 'button', text: '🔄 Odśwież teraz', onclick: onRefresh });
    }
    return refreshBtn;
  }

  function matchTeams(m) {
    const a = m.team1 || T27.srcLabel(m.src1) || '?';
    const b = m.team2 || T27.srcLabel(m.src2) || '?';
    return `${a} – ${b}`;
  }

  function progressRow(label, suffix, done, total) {
    if (!total) return null;
    return T27.el('div', { class: 't27-status-row' },
      T27.el('div', { class: 't27-status-label', text: `${label}: ${done} / ${total}${suffix}` }),
      T27.el('progress', {
        class: 't27-progress',
        value: done,
        max: total,
        'aria-label': `${label}: ${done} z ${total}${suffix}`,
      })
    );
  }

  function render(state, updatedAt) {
    const host = document.getElementById('t27-status');
    if (!host || !state) return;

    const t = state.tournament || {};
    const matches = Array.isArray(state.matches) ? state.matches : [];
    const group = matches.filter((m) => m.stage === 'GROUP');
    const knockout = matches.filter((m) => m.stage !== 'GROUP');
    const approved = (arr) => arr.filter((m) => m.state === 'approved').length;
    const live = matches.find((m) => m.state === 'in_progress');
    const waiting = matches.find((m) => m.state === 'awaiting_result');

    const children = [
      T27.el('h2', { class: 't27-status-name', text: t.name || 'Turniej' }),
      T27.el('div', { class: 't27-status-meta' },
        T27.el('span', { text: T27.fmtDate(t.eventDate) }),
        t.year ? T27.el('span', { class: 't27-status-year', text: `Rok ${t.year}` }) : null
      ),
      progressRow('Faza grupowa', ' meczów', approved(group), group.length),
      progressRow('Faza pucharowa', '', approved(knockout), knockout.length),
    ];

    if (live) {
      children.push(T27.el('p', {
        class: 't27-status-live',
        text: `🟡 Trwa: ${matchTeams(live)}${live.pitch ? ` (${live.pitch})` : ''}`,
      }));
    }
    if (waiting) {
      children.push(T27.el('p', {
        class: 't27-status-wait',
        text: `✏️ Czekamy na wynik: ${matchTeams(waiting)}`,
      }));
    }

    const time = updatedAt instanceof Date ? updatedAt.toLocaleTimeString('pl-PL') : '—';
    children.push(
      T27.el('p', { class: 't27-status-updated', text: `Ostatnia aktualizacja: ${time}` }),
      T27.el('div', { class: 't27-status-actions' }, getRefreshBtn()),
      T27.el('p', { class: 't27-status-hint', text: 'Dane odświeżają się automatycznie co ok. 30 sekund.' })
    );

    T27.clear(host);
    host.appendChild(T27.el('div', { class: 't27-card t27-status-card' }, children));
  }

  T27.onState(render);
})();
