/**
 * admin/views/home.js — widok „Start”: przygotowania (checklista), mecze do wpisania,
 * najbliższe mecze i postęp. Kontrakt: admin/contract.md.
 */
(function () {
  'use strict';
  const Admin = window.Admin;
  const REFRESH_MS = 30000;
  const STATUS = { DRAFT: ['szkic', null], ACTIVE: ['aktywny', 'ok'], ARCHIVED: ['archiwum', null] };
  const SRC_REPLACE = [[/^W:/, 'zw. '], [/^L:/, 'przegr. ']];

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

  function pendingCard(list, ctx) {
    const rows = list.length
      ? list.map((m) => matchRow(m, ctx.readOnly ? null : () => openMatch(m, ctx)))
      : [Admin.el('p', { class: 'muted' }, 'Brak meczów do wpisania')];
    return card('Do wpisania', rows);
  }

  function upcomingCard(list) {
    const rows = list.length
      ? list.map((m) => matchRow(m, null))
      : [Admin.el('p', { class: 'muted' }, 'Brak zaplanowanych meczów')];
    return card('Najbliższe mecze', rows);
  }

  function progressLine(label, approved, total) {
    const a = Number(approved) || 0;
    const t = Number(total) || 0;
    return Admin.el('div', { class: 'field' },
      Admin.el('span', null, `${label}: ${a} / ${t}`),
      Admin.el('progress', { value: a, max: t > 0 ? t : 1, style: 'width:100%' }));
  }

  function progressCard(p) {
    return card('Postęp',
      progressLine('Faza grupowa', p.groupApproved, p.groupTotal),
      progressLine('Faza pucharowa', p.koApproved, p.koTotal));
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
      if (!(cl.schedule && cl.schedule.done)) container.appendChild(checklistCard(cl));
      if (loadError) container.appendChild(Admin.el('p', { class: 'error', role: 'alert' }, Admin.errorText(loadError)));
      if (matches.length) {
        const pending = matches.filter((m) => m.state === 'awaiting_result' || m.state === 'in_progress').sort(byStart);
        const upcoming = matches.filter((m) => m.state === 'scheduled').sort(byStart).slice(0, 6);
        container.appendChild(pendingCard(pending, ctx));
        container.appendChild(upcomingCard(upcoming));
      }
      container.appendChild(progressCard(cl.progress || {}));
      startAutoRefresh(container, ctx);
    },
  });
})();
