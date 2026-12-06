/**
 * admin/views/schedule.js — widok „Terminarz”: karta akcji (generuj, drukuj), filtry jako przyciski,
 * karty grup i fazy pucharowej z wierszami meczów. Dane: GET /admin/tournaments/:tid/matches.
 * Kontrakt: admin/contract.md. Dane wstawiane wyłącznie przez Admin.el (textContent).
 */
(function () {
  'use strict';

  const GROUP = 'GROUP';
  const KO_STAGES = ['R16', 'QF', 'SF', 'THIRD', 'FINAL'];
  const STATE_BADGE = {
    scheduled: ['zaplanowany', 'muted'],
    in_progress: ['trwa', 'accent'],
    awaiting_result: ['czeka na wynik', 'warn'],
    approved: ['zatwierdzony', 'ok'],
  };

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

  // ── wiersz meczu: czas/boisko (mały tekst) · stan · drużyny + wynik · duży przycisk ──
  function matchRow(m, env) {
    const { ctx } = env;
    const open = () => {
      if (m.team1Id && m.team2Id) Admin.openResultModal(m.id, ctx.refresh);
      else Admin.toast('Drużyny tego meczu nie są jeszcze znane');
    };
    const side = (name, src, right) => Admin.el('div', {
      style: 'overflow-wrap:anywhere;font-weight:600;line-height:1.25;min-width:0'
        + (right ? ';text-align:right' : '')
        + (name ? '' : ';color:var(--muted);font-weight:400'),
    }, name || srcLabel(src) || '–');

    const [stateText, stateCls] = STATE_BADGE[m.state] || [String(m.state || '–'), 'muted'];
    const pts = pointsText(m, (ctx.tournament && ctx.tournament.settings) || {});
    const btnLabel = ctx.readOnly ? 'Podgląd' : (m.approved ? 'Popraw' : 'Wpisz wynik');
    const menuBtn = Admin.el('button', {
      type: 'button', class: 'icon-btn', 'aria-label': 'Akcje meczu',
      onclick: (e) => { e.stopPropagation(); openMenu(m, env); },
    }, '⋮');

    return Admin.el('div', {
      class: 'match-item', 'data-state': m.state || '',
      style: 'display:flex;flex-direction:column;gap:10px;padding:12px 0;border-bottom:1px solid var(--border)',
    },
    Admin.el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap' },
      Admin.el('div', { class: 'muted', style: 'flex:1 1 8rem;min-width:0;font-size:.85rem;line-height:1.35' },
        Admin.el('div', null, `${Admin.fmtTime(m.start)} · ${m.pitchName || 'boisko –'}`),
        Admin.el('div', null, m.code || '')),
      Admin.el('span', { class: 'badge ' + stateCls }, stateText),
      menuBtn),
    Admin.el('div', { style: 'display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:8px' },
      side(m.team1Name, m.src1, false),
      Admin.el('div', { style: 'text-align:center;min-width:4.5rem' },
        Admin.el('div', { style: 'font-weight:800;font-size:1.3rem;font-variant-numeric:tabular-nums' }, scoreText(m)),
        pts ? Admin.el('div', { class: 'muted', style: 'font-size:.78rem' }, pts) : null),
      side(m.team2Name, m.src2, true)),
    Admin.el('button', {
      type: 'button', class: m.approved || ctx.readOnly ? 'btn' : 'btn primary',
      style: 'width:100%;min-height:48px',
      onclick: open,
    }, btnLabel));
  }

  function card(title, list, env) {
    return Admin.el('div', { class: 'card' }, Admin.el('h3', null, title), list.map((m) => matchRow(m, env)));
  }

  // ── karta akcji (na górze) ───────────────────────────────────────────
  function actionBar(env, now) {
    const { ctx } = env;
    const genBtn = Admin.el('button', {
      type: 'button', class: 'btn primary', style: 'min-height:48px', disabled: ctx.readOnly,
    }, 'Generuj terminarz');
    genBtn.addEventListener('click', async () => {
      if (env.matches.length && !(await Admin.confirm('Terminarz zostanie wygenerowany od nowa'))) return;
      await Admin.busy(genBtn, async () => {
        await Admin.api('POST', `/admin/tournaments/${ctx.tid}/schedule/generate`);
        Admin.toast('Terminarz wygenerowany');
        ctx.refresh();
      });
    });

    const sel = Admin.el('select', { 'aria-label': 'Zakres wydruku', style: 'width:auto;min-width:12rem' },
      Admin.el('option', { value: 'all' }, 'Wszystkie'),
      env.groupNames.map((g) => Admin.el('option', { value: 'group:' + g }, 'Grupa ' + g)));
    const printBtn = Admin.el('button', {
      type: 'button', class: 'btn', onclick: () => printScope(sel.value, ctx.tid),
    }, 'Drukuj protokoły');

    return Admin.el('div', { class: 'card' },
      Admin.el('h3', null, 'Akcje'),
      Admin.el('div', { class: 'row' },
        genBtn,
        now ? Admin.el('span', { class: 'muted' }, `Teraz: ${Admin.fmtTime(now)}`) : null),
      Admin.el('div', { class: 'row', style: 'margin-bottom:0' },
        Admin.el('label', { class: 'inline' }, Admin.el('span', { class: 'muted' }, 'Zakres wydruku:'), sel),
        printBtn));
  }

  // przycisk-chip filtra: aktywny = wypełniony (primary), nieaktywny = obrys
  const chip = (label, active, onPick) => Admin.el('button', {
    type: 'button', class: 'btn small ' + (active ? 'primary' : 'ghost'),
    'aria-pressed': active ? 'true' : 'false', onclick: onPick,
  }, label);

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

      // filtry: stan, grupa/faza, boisko (przyciski przełączane; wybory łączą się przez AND)
      const filter = { status: 'all', scope: 'all', pitch: 'all' };
      const filterBox = Admin.el('div', { class: 'card' });
      const listBox = Admin.el('div', null);

      const statusOpts = [
        { value: 'all', label: 'Wszystkie' },
        { value: 'todo', label: 'Do wpisania' },
        { value: 'done', label: 'Zatwierdzone' },
      ];
      const scopeOpts = [{ value: 'all', label: 'Wszystkie' }].concat(
        groupNames.map((g) => ({ value: 'group:' + g, label: 'Grupa ' + g })),
        KO_STAGES.filter((s) => matches.some((m) => m.stage === s))
          .map((s) => ({ value: 'stage:' + s, label: Admin.stageLabel(s) })));
      const pitchOpts = [{ value: 'all', label: 'Wszystkie' }]
        .concat(env.pitches.map((p) => ({ value: String(p.id), label: p.name })));

      const passes = (m) => {
        if (filter.status === 'todo' && m.approved) return false;
        if (filter.status === 'done' && !m.approved) return false;
        if (filter.scope !== 'all') {
          const cut = filter.scope.indexOf(':');
          const kind = filter.scope.slice(0, cut);
          const val = filter.scope.slice(cut + 1);
          if (kind === 'group' ? !(m.stage === GROUP && m.groupName === val) : m.stage !== val) return false;
        }
        if (filter.pitch !== 'all' && String(m.pitchId) !== filter.pitch) return false;
        return true;
      };

      const chipRow = (label, opts, key) => Admin.el('div', { class: 'row', style: 'margin-bottom:8px' },
        Admin.el('span', { class: 'muted', style: 'min-width:6.5rem;font-size:.9rem' }, label),
        opts.map((o) => chip(o.label, filter[key] === o.value, () => { filter[key] = o.value; redraw(); })));

      const redraw = () => {
        Admin.clear(filterBox);
        filterBox.appendChild(Admin.el('h3', null, 'Filtry'));
        filterBox.appendChild(chipRow('Stan', statusOpts, 'status'));
        filterBox.appendChild(chipRow('Grupa / faza', scopeOpts, 'scope'));
        if (env.pitches.length > 1) filterBox.appendChild(chipRow('Boisko', pitchOpts, 'pitch'));

        Admin.clear(listBox);
        const shown = matches.filter(passes);
        if (!shown.length) listBox.appendChild(Admin.el('p', { class: 'muted' }, 'Brak meczów dla wybranych filtrów.'));
        for (const name of groupNames) {
          const list = shown.filter((m) => m.stage === GROUP && m.groupName === name).sort(byStart);
          if (!list.length) continue;
          const pitch = (matches.find((m) => m.stage === GROUP && m.groupName === name && m.pitchName) || {}).pitchName;
          listBox.appendChild(card(`Grupa ${name}` + (pitch ? ` · ${pitch}` : ''), list, env));
        }
        for (const stage of KO_STAGES) {
          const list = shown.filter((m) => m.stage === stage).sort(byStart);
          if (list.length) listBox.appendChild(card(Admin.stageLabel(stage), list, env));
        }
      };

      container.appendChild(filterBox);
      container.appendChild(listBox);
      redraw();
    },
  });
})();
