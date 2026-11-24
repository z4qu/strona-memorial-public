/**
 * admin/views/schedule.js — widok „Terminarz”: akcje (generuj, drukuj), karty grup, karty fazy pucharowej.
 * Dane: GET /admin/tournaments/:tid/matches. Kontrakt: admin/contract.md. Dane wstawiane wyłącznie przez Admin.el.
 */
(function () {
  'use strict';

  const GROUP = 'GROUP';
  const KO_STAGES = ['R16', 'QF', 'SF', 'THIRD', 'FINAL'];
  const ICONS = { scheduled: '⏳', in_progress: '🟡', awaiting_result: '✏️', approved: '✅' };

  const srcLabel = (src) => String(src || '').replace(/^W:/, 'zw. ').replace(/^L:/, 'przegr. ');

  const matchWord = (n) => {
    const d = n % 10, dd = n % 100;
    if (n === 1) return 'mecz';
    if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return 'mecze';
    return 'meczów';
  };

  const byStart = (a, b) =>
    String(a.start || '').localeCompare(String(b.start || '')) ||
    (Number(a.slot) || 0) - (Number(b.slot) || 0) ||
    (Number(a.pairNo) || 0) - (Number(b.pairNo) || 0);

  function pointsText(m, settings) {
    if (!m.approved || m.stage !== GROUP) return '';
    const win = Number(settings.pointsWin ?? 3);
    const draw = Number(settings.pointsDraw ?? 1);
    const loss = Number(settings.pointsLoss ?? 0);
    if (m.goals1 > m.goals2) return `${win} / ${loss}`;
    if (m.goals1 < m.goals2) return `${loss} / ${win}`;
    return `${draw} / ${draw}`;
  }

  function scoreText(m) {
    if (!m.approved) return '–:–';
    const pens = m.stage !== GROUP && m.pen1 != null && m.pen2 != null ? ` (${m.pen1}:${m.pen2})` : '';
    return `${m.goals1}:${m.goals2}${pens}`;
  }

  function pitchList(matches) {
    const map = new Map();
    for (const m of matches) {
      if (m.pitchId != null && !map.has(m.pitchId)) map.set(m.pitchId, m.pitchName || `Boisko ${m.pitchId}`);
    }
    return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  }

  function printScope(scope, tid) {
    window.open(Admin.API + '/admin/tournaments/' + tid + '/print?scope=' + encodeURIComponent(scope), '_blank');
  }

  const field = (label, input) => Admin.el('label', { class: 'field' }, Admin.el('span', null, label), input);

  // ── akcje meczu (menu ⋮) ─────────────────────────────────────────────
  function openShift(m, env) {
    const minutes = Admin.el('input', { type: 'number', step: '1', value: '0', inputmode: 'numeric', required: true, 'aria-label': 'Minuty' });
    const mates = Admin.el('input', { type: 'checkbox' });
    Admin.modal({
      title: `Przesuń od meczu ${m.code}`,
      body: Admin.el('div', null,
        field('Minuty (ujemne = wcześniej)', minutes),
        Admin.el('label', { class: 'inline' }, mates, Admin.el('span', null, 'Przesuń też mecze innych grup na tym samym boisku'))),
      actions: [
        { label: 'Anuluj' },
        {
          label: 'Przesuń', primary: true,
          onClick: async () => {
            const raw = minutes.value.trim();
            const n = Number(raw);
            if (raw === '' || !Number.isInteger(n)) { Admin.toast('Podaj liczbę całkowitą minut', 'error'); return false; }
            const res = await Admin.api('POST', `/admin/tournaments/${env.ctx.tid}/schedule/shift`,
              { fromCode: m.code, minutes: n, includePitchMates: mates.checked });
            const changed = Array.isArray(res.changed) ? res.changed.length : (Number(res.changed) || 0);
            const warns = (res.warnings || []).map((w) => (typeof w === 'string' ? w : String((w && w.message) || ''))).filter(Boolean);
            Admin.toast(`Przesunięto ${changed} ${matchWord(changed)}` + (warns.length ? '. Ostrzeżenia: ' + warns.join('; ') : ''));
            env.ctx.refresh();
          },
        },
      ],
    });
  }

  function openReschedule(m, env) {
    const start = Admin.el('input', { type: 'datetime-local', value: m.start || '', required: true, 'aria-label': 'Start' });
    const pitch = Admin.el('select', { 'aria-label': 'Boisko' },
      env.pitches.map((p) => Admin.el('option', { value: String(p.id), selected: p.id === m.pitchId }, p.name)));
    Admin.modal({
      title: `Zmień godzinę / boisko: ${m.code}`,
      body: Admin.el('div', null, field('Start', start), field('Boisko', pitch)),
      actions: [
        { label: 'Anuluj' },
        {
          label: 'Zapisz', primary: true,
          onClick: async () => {
            if (!start.value || start.value.length !== 16 || !pitch.value) {
              Admin.toast('Podaj datę, godzinę i boisko', 'error');
              return false;
            }
            try {
              await Admin.api('PUT', `/admin/matches/${m.id}/schedule`,
                { start: start.value, pitchId: Number(pitch.value), expectedVersion: m.version });
            } catch (e) {
              Admin.fail(e);
              if (e.status === 409) { env.ctx.refresh(); return undefined; }   // zła wersja: zamknij i odśwież
              return false;
            }
            Admin.toast('Zapisano');
            env.ctx.refresh();
          },
        },
      ],
    });
  }

  function openMenu(m, env) {
    const { ctx } = env;
    const items = [];
    let menu = null;
    const item = (label, fn) => Admin.el('button', {
      type: 'button', class: 'btn',
      onclick: () => { menu.close(); fn(); },
    }, label);
    if (!ctx.readOnly) {
      if (m.stage === GROUP) items.push(item('Przesuń od tego meczu', () => openShift(m, env)));
      items.push(item('Zmień godzinę / boisko', () => openReschedule(m, env)));
    }
    items.push(item('Drukuj protokół', () => printScope('match:' + m.code, ctx.tid)));
    menu = Admin.modal({ title: `Mecz ${m.code}`, body: Admin.el('div', { class: 'grid' }, items) });
  }

  // ── wiersz meczu i karty ─────────────────────────────────────────────
  function matchRow(m, env) {
    const { ctx } = env;
    const open = () => {
      if (m.team1Id && m.team2Id) Admin.openResultModal(m.id, ctx.refresh);
      else Admin.toast('Drużyny tego meczu nie są jeszcze znane');
    };
    const side = (name, src, right) => Admin.el('div', {
      class: 'team' + (right ? ' right' : '') + (name ? '' : ' muted'),
    }, name || srcLabel(src) || '–');

    const stateText = Admin.stateLabel(m.state);
    const menuBtn = Admin.el('button', {
      type: 'button', class: 'icon-btn', 'aria-label': 'Akcje meczu',
      onclick: (e) => { e.stopPropagation(); openMenu(m, env); },
    }, '⋮');

    const row = Admin.el('div', {
      class: 'match-row', role: 'button', tabindex: '0',
      style: m.state === 'awaiting_result' ? 'font-weight:700' : null,
      onclick: open,
      onkeydown: (e) => {
        if (e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); }
      },
    },
    Admin.el('div', { class: 'meta' }, Admin.el('div', null, Admin.fmtTime(m.start)), Admin.el('div', null, m.code || '')),
    side(m.team1Name, m.src1, false),
    Admin.el('div', { class: 'score' }, scoreText(m)),
    side(m.team2Name, m.src2, true),
    Admin.el('div', { class: 'pts' }, pointsText(m, (ctx.tournament && ctx.tournament.settings) || {})),
    Admin.el('div', { style: 'display:flex;gap:.2rem;align-items:center;justify-content:flex-end' },
      Admin.el('span', { role: 'img', title: stateText, 'aria-label': stateText }, ICONS[m.state] || '•'),
      menuBtn));
    return row;
  }

  function card(title, list, env) {
    return Admin.el('div', { class: 'card' }, Admin.el('h3', null, title), list.map((m) => matchRow(m, env)));
  }

  function actionBar(env, now) {
    const { ctx } = env;
    const genBtn = Admin.el('button', { type: 'button', class: 'btn primary', disabled: ctx.readOnly }, 'Generuj terminarz');
    genBtn.addEventListener('click', async () => {
      if (env.matches.length && !(await Admin.confirm('Terminarz zostanie wygenerowany od nowa'))) return;
      await Admin.busy(genBtn, async () => {
        await Admin.api('POST', `/admin/tournaments/${ctx.tid}/schedule/generate`);
        Admin.toast('Terminarz wygenerowany');
        ctx.refresh();
      });
    });

    const sel = Admin.el('select', { 'aria-label': 'Zakres wydruku' },
      Admin.el('option', { value: 'all' }, 'Wszystkie'),
      env.groupNames.map((g) => Admin.el('option', { value: 'group:' + g }, 'Grupa ' + g)));
    const printBtn = Admin.el('button', {
      type: 'button', class: 'btn', onclick: () => printScope(sel.value, ctx.tid),
    }, 'Drukuj protokoły');

    return Admin.el('div', { class: 'card' },
      Admin.el('div', { class: 'row' },
        genBtn,
        Admin.el('span', { class: 'spacer' }),
        Admin.el('label', { class: 'inline' }, Admin.el('span', { class: 'muted' }, 'Zakres:'), sel),
        printBtn,
        now ? Admin.el('span', { class: 'muted' }, `Teraz: ${Admin.fmtTime(now)}`) : null));
  }

  Admin.register('schedule', {
    async render(container, ctx) {
      const res = await Admin.api('GET', `/admin/tournaments/${ctx.tid}/matches`);
      const matches = res.matches || [];
      const groupNames = [...new Set(matches.filter((m) => m.stage === GROUP).map((m) => m.groupName).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'pl'));
      const env = { ctx, matches, groupNames, pitches: pitchList(matches) };

      container.appendChild(actionBar(env, res.now));
      if (!matches.length) {
        container.appendChild(Admin.el('p', { class: 'muted' }, 'Terminarz nie został jeszcze wygenerowany.'));
        return;
      }

      for (const name of groupNames) {
        const list = matches.filter((m) => m.stage === GROUP && m.groupName === name).sort(byStart);
        const pitch = (list.find((m) => m.pitchName) || {}).pitchName;
        container.appendChild(card(`Grupa ${name}` + (pitch ? ` · ${pitch}` : ''), list, env));
      }
      for (const stage of KO_STAGES) {
        const list = matches.filter((m) => m.stage === stage).sort(byStart);
        if (list.length) container.appendChild(card(Admin.stageLabel(stage), list, env));
      }
    },
  });
})();
