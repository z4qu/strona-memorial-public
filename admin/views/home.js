/**
 * admin/views/home.js — widok „Start”: następny krok przygotowań, postęp rozgrywek,
 * mecze w grze / za chwilę (wpis wyniku), lista kontrolna i skróty. Kontrakt: admin/contract.md.
 */
(function () {
  'use strict';
  const Admin = window.Admin;
  const REFRESH_MS = 30000;
  const STATUS = { DRAFT: ['szkic', null], ACTIVE: ['aktywny', 'ok'], ARCHIVED: ['archiwum', null] };
  const SRC_REPLACE = [[/^W:/, 'zw. '], [/^L:/, 'przegr. ']];
  const BIG_BTN_STYLE = 'width:100%;min-height:56px;font-size:1.1rem;';
  const SHORTCUTS = [
    { to: 'schedule', icon: '📅', label: 'Terminarz', hint: 'mecze, boiska i wpisywanie wyników' },
    { to: 'tables', icon: '📊', label: 'Wyniki', hint: 'tabele grup i strzelcy' },
    { to: 'teams', icon: '👥', label: 'Drużyny', hint: 'zgłoszenia i płatności' },
  ];

  function byStart(a, b) { return String(a.start || '').localeCompare(String(b.start || '')); }

  function srcLabel(src) {
    let s = String(src || '');
    for (const [re, rep] of SRC_REPLACE) s = s.replace(re, rep);
    return s;
  }

  function teamName(m, side) {
    const name = side === 1 ? m.team1Name : m.team2Name;
    return name || srcLabel(side === 1 ? m.src1 : m.src2) || 'do ustalenia';
  }

  function statusBadge(status) {
    const [label, kind] = STATUS[status] || [status || '', null];
    return Admin.el('span', { class: kind ? 'badge ' + kind : 'badge' }, label);
  }

  function card(title, ...children) {
    return Admin.el('section', { class: 'card' }, Admin.el('h3', null, title), children);
  }

  /** Wiersz meczu jak na stronie głównej; onOpen (opcjonalny) otwiera okno wyniku. */
  function matchRow(m, onOpen) {
    const label = Admin.stateLabel(m.state);
    const score = m.goals1 != null && m.goals2 != null ? `${m.goals1}:${m.goals2}` : '–:–';
    return Admin.el('div', {
      class: 'match-row',
      role: onOpen ? 'button' : null,
      tabindex: onOpen ? 0 : null,
      onclick: onOpen || null,
      onkeydown: onOpen ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } } : null,
    },
    Admin.el('div', { class: 'meta' }, Admin.fmtTime(m.start), Admin.el('br'), m.code || ''),
    Admin.el('div', { class: 'team' }, teamName(m, 1)),
    Admin.el('div', { class: 'score' }, score),
    Admin.el('div', { class: 'team right' }, teamName(m, 2)),
    Admin.el('div', { class: 'pts' }, m.pitchName || ''),
    Admin.el('span', { class: 'status', title: label, 'aria-label': label }, label.split(' ')[0]));
  }

  function openMatch(m, ctx) {
    if (!m.team1Id || !m.team2Id) {
      Admin.toast('Wynik można wpisać, gdy znane są obie drużyny.', 'error');
      return;
    }
    Admin.openResultModal(m.id, ctx.refresh);
  }

  function headerCard(t) {
    return Admin.el('section', { class: 'card' },
      Admin.el('h3', null, t.name || 'Turniej'),
      Admin.el('div', { class: 'row' }, Admin.el('span', { class: 'muted' }, Admin.fmtDate(t.eventDate)), statusBadge(t.status)));
  }

  /** Pierwszy nieukończony krok przygotowań (kolejność jak w liście kontrolnej) albo null. */
  function nextStep(cl, tournament) {
    const teams = cl.teams || {};
    const groups = cl.groups || {};
    const pitches = cl.pitches || {};
    const schedule = cl.schedule || {};
    const knockout = cl.knockout || {};
    const pr = cl.progress || {};
    // pary pucharowe ustala się dopiero po zakończeniu fazy grupowej
    const groupsUnfinished = (pr.groupTotal || 0) > 0 && (pr.groupApproved || 0) < pr.groupTotal;
    const steps = [
      { done: !!teams.done, title: 'Dodaj drużyny', hint: `Zgłoszone: ${teams.have || 0} z ${teams.need || 0}`, to: 'teams', action: 'Przejdź do drużyn' },
      { done: !!groups.done, title: 'Przydziel drużyny do grup', hint: `Wypełnione grupy: ${groups.filled || 0} z ${groups.total || 0}`, to: 'groups', action: 'Przejdź do grup' },
      { done: !!pitches.done, title: 'Ustaw boiska', hint: 'Przypisz boiska do grup.', to: 'groups', action: 'Przejdź do boisk' },
      { done: !!schedule.done, title: 'Ułóż terminarz', hint: 'Wygeneruj mecze i ustaw godziny.', to: 'schedule', action: 'Przejdź do terminarza' },
      { done: !tournament || tournament.status !== 'DRAFT', title: 'Aktywuj turniej', hint: 'Po aktywacji strona publiczna pokaże turniej, a kibice dostaną powiadomienia.', to: 'tournaments', action: 'Przejdź do turniejów' },
      { done: !!knockout.done || groupsUnfinished, title: 'Ustal fazę pucharową', hint: 'Wybierz pary do fazy pucharowej.', to: 'knockout', action: 'Przejdź do fazy pucharowej' },
    ];
    return steps.find((s) => !s.done) || null;
  }

  /** Duża karta „Co teraz zrobić”: następny krok, a gdy wszystko gotowe — „Turniej trwa”; zarchiwizowany — tylko podgląd. */
  function nextCard(cl, ctx) {
    if (ctx.readOnly) {
      return card('Turniej zarchiwizowany',
        Admin.el('p', { class: 'muted' }, 'Tylko podgląd: wyniki i tabele są zapisane.'),
        Admin.el('button', { type: 'button', class: 'btn', style: BIG_BTN_STYLE, onclick: () => Admin.navigate('tables') }, 'Przejdź do tabel i wyników'));
    }
    const step = nextStep(cl, ctx.tournament);
    if (!step) {
      return card('Turniej trwa',
        Admin.el('p', null, 'Wszystko przygotowane. Wpisuj wyniki meczów w terminarzu.'),
        Admin.el('button', { type: 'button', class: 'btn primary', style: BIG_BTN_STYLE, onclick: () => Admin.navigate('schedule') }, 'Otwórz terminarz'));
    }
    return card('Co teraz zrobić',
      Admin.el('p', { style: 'font-size:1.25rem;font-weight:800;margin:0 0 var(--space-1)' }, step.title),
      Admin.el('p', { class: 'muted' }, step.hint),
      Admin.el('button', { type: 'button', class: 'btn primary', style: BIG_BTN_STYLE, onclick: () => Admin.navigate(step.to) }, step.action));
  }

  function checklistCard(cl) {
    const teams = cl.teams || {};
    const groups = cl.groups || {};
    const pitches = cl.pitches || {};
    const schedule = cl.schedule || {};
    const knockout = cl.knockout || {};
    const items = [
      { name: 'Drużyny', done: !!teams.done, detail: `${teams.have || 0} / ${teams.need || 0}`, to: 'teams' },
      { name: 'Grupy', done: !!groups.done, detail: `${groups.filled || 0} / ${groups.total || 0}`, to: 'groups' },
      { name: 'Boiska', done: !!pitches.done, detail: '', to: 'groups' },
      { name: 'Terminarz', done: !!schedule.done, detail: '', to: 'schedule' },
      { name: 'Faza pucharowa', done: !!knockout.done, detail: '', to: 'knockout' },
    ];
    return card('Przygotowania', items.map((it) => Admin.el('div', { class: 'check' },
      Admin.el('span', { class: 'dot', 'aria-hidden': 'true' }, it.done ? '✅' : '⬜'),
      Admin.el('span', null, it.name + (it.detail ? ` — ${it.detail}` : '')),
      Admin.el('span', { class: 'spacer' }),
      Admin.el('button', { type: 'button', class: 'btn small', 'aria-label': `Przejdź do: ${it.name}`, onclick: () => Admin.navigate(it.to) }, 'Przejdź'))));
  }

  /** Wiersz meczu z przyciskiem „Wpisz wynik” (w trybie tylko do odczytu — bez przycisku). */
  function matchItem(m, ctx) {
    const open = () => openMatch(m, ctx);
    const row = matchRow(m, ctx.readOnly ? null : open);
    if (ctx.readOnly) return row;
    const ready = !!(m.team1Id && m.team2Id);
    return Admin.el('div', { class: 'match-item', style: 'padding-bottom:var(--space-2)' },
      row,
      Admin.el('div', { class: 'row end', style: 'margin:0' },
        Admin.el('button', {
          type: 'button', class: 'btn primary small',
          disabled: !ready || null,
          title: ready ? null : 'Drużyny jeszcze nieznane',
          onclick: open,
        }, 'Wpisz wynik')));
  }

  /** Karta „Teraz grają / za chwilę”: mecze w grze, czekające na wynik i najbliższe zaplanowane. */
  function liveCard(matches, ctx) {
    const live = matches.filter((m) => m.state === 'in_progress').sort(byStart);
    const waiting = matches.filter((m) => m.state === 'awaiting_result').sort(byStart);
    const upcoming = matches.filter((m) => m.state === 'scheduled').sort(byStart).slice(0, 6);
    const sections = [['Teraz grają', live], ['Czeka na wynik', waiting], ['Za chwilę', upcoming]];
    const children = [];
    for (const [title, list] of sections) {
      if (!list.length) continue;
      children.push(Admin.el('p', { class: 'muted', style: 'margin:var(--space-3) 0 0;font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em' }, title));
      for (const m of list) children.push(matchItem(m, ctx));
    }
    if (!children.length) children.push(Admin.el('p', { class: 'muted' }, 'Brak meczów w grze ani w kolejce'));
    return card('Teraz grają / za chwilę', children);
  }

  function progressLine(label, approved, total) {
    const a = Number(approved) || 0;
    const t = Number(total) || 0;
    const pct = t > 0 ? Math.min(100, Math.round((a / t) * 100)) : 0;
    return Admin.el('div', { style: 'margin-bottom:var(--space-3)' },
      Admin.el('div', { class: 'row', style: 'justify-content:space-between;margin:0 0 var(--space-1)' },
        Admin.el('strong', null, label),
        Admin.el('span', { class: 'muted' }, `${a} / ${t} meczów`)),
      Admin.el('div', {
        role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(t || 1), 'aria-valuenow': String(a),
        style: 'height:10px;background:var(--card);border-radius:999px;overflow:hidden',
      }, Admin.el('div', { style: `height:100%;width:${pct}%;background:${pct === 100 ? 'var(--green)' : 'var(--accent)'};border-radius:999px` })));
  }

  function progressCard(p) {
    return card('Postęp',
      progressLine('Faza grupowa', p.groupApproved, p.groupTotal),
      progressLine('Faza pucharowa', p.koApproved, p.koTotal));
  }

  function shortcutButton(s) {
    return Admin.el('button', {
      type: 'button', class: 'btn', 'aria-label': `${s.label} — ${s.hint}`,
      style: 'display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:64px;text-align:left;',
      onclick: () => Admin.navigate(s.to),
    },
    Admin.el('strong', null, `${s.icon} ${s.label}`),
    Admin.el('span', { class: 'muted', style: 'font-size:.85rem;font-weight:400' }, s.hint));
  }

  function shortcutsCard() {
    return card('Skróty', Admin.el('div', { class: 'grid three', style: 'margin:0;gap:var(--space-2)' }, SHORTCUTS.map(shortcutButton)));
  }

  /** Odświeżanie co 30 s; po usunięciu kontenera z dokumentu (zmiana widoku) timer się kończy. */
  function startAutoRefresh(container, ctx) {
    const timer = setInterval(() => {
      if (!container.isConnected) { clearInterval(timer); return; }
      ctx.refresh();
    }, REFRESH_MS);
  }

  Admin.register('home', {
    async render(container, ctx) {
      const cl = ctx.checklist || {};
      let matches = [];
      let loadError = null;
      try {
        const data = await Admin.api('GET', `/admin/tournaments/${ctx.tid}/matches`);
        matches = Array.isArray(data.matches) ? data.matches : [];
      } catch (e) {
        if (e.status === 401) return;
        loadError = e;
        Admin.fail(e);
      }

      container.appendChild(headerCard(ctx.tournament || {}));
      container.appendChild(nextCard(cl, ctx));
      if (!(cl.schedule && cl.schedule.done)) container.appendChild(checklistCard(cl));
      if (loadError) container.appendChild(Admin.el('p', { class: 'error', role: 'alert' }, Admin.errorText(loadError)));
      if (!loadError) container.appendChild(liveCard(matches, ctx));
      container.appendChild(Admin.el('div', { class: 'grid two' }, progressCard(cl.progress || {}), shortcutsCard()));
      startAutoRefresh(container, ctx);
    },
  });
})();
