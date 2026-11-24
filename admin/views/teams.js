/**
 * admin/views/teams.js — widok „Drużyny” panelu admina: lista drużyn, dodawanie,
 * edytor zgłoszenia (wpisowe, płatność, protokół), trener/kierownik i skład zawodników.
 * Kontrakt: admin/contract.md. Dane wstawiane wyłącznie przez Admin.el (bez innerHTML).
 */
(function () {
  'use strict';

  const PROTO = {
    BRAK: { label: 'Brak', cls: 'err' },
    PRZYPOMNIANO: { label: 'Przypomniano', cls: 'warn' },
    JEST: { label: 'Jest', cls: 'accent' },
    WPISANY: { label: 'Wpisany do panelu', cls: 'ok' },
  };
  const PAY_OPTIONS = [['', '— brak —'], ['BLIK', 'BLIK'], ['przelew', 'przelew'], ['gotówka', 'gotówka']];
  const PROTO_OPTIONS = Object.keys(PROTO).map((k) => [k, PROTO[k].label]);
  const STAFF_ROLES = [['COACH', 'Trener'], ['MANAGER', 'Kierownik']];
  const MIN_PLAYER_ROWS = 6;

  const toInt = (v) => Math.max(0, Math.round(Number(v) || 0));
  const maxPlayersOf = (v) => (Number(v) > 0 ? Number(v) : Infinity);
  const fmtMax = (m) => (Number.isFinite(m) ? String(m) : '?');

  function field(label, control) {
    return Admin.el('label', { class: 'field' }, Admin.el('span', null, label), control);
  }

  function input(type, value, opts) {
    const el = Admin.el('input', Object.assign({ type }, opts || {}));
    el.value = value == null ? '' : String(value);
    return el;
  }

  function select(options, current, disabled) {
    const sel = Admin.el('select', { disabled });
    for (const [val, lab] of options) sel.appendChild(Admin.el('option', { value: val }, lab));
    sel.value = current == null ? '' : current;
    return sel;
  }

  function protoBadge(status) {
    const p = PROTO[status] || { label: status || '—', cls: 'muted' };
    return Admin.el('span', { class: 'badge ' + p.cls }, p.label);
  }

  // ── lista drużyn ──────────────────────────────────────────────────────
  function teamRow(t, ctx, maxP) {
    const open = () => openEditor(t.id, ctx);
    return Admin.el('tr', {
      class: 'clickable' + (t.isReserve ? ' reserve' : ''),
      tabindex: 0,
      onclick: open,
      onkeydown: (e) => { if (e.key === 'Enter') open(); },
    },
      Admin.el('td', { class: 'num' }, t.listNo),
      Admin.el('td', null, t.name, ' ', t.isReserve ? Admin.el('span', { class: 'badge warn' }, 'rezerwowa') : null),
      Admin.el('td', null, t.contactPerson || '—'),
      Admin.el('td', { class: 'num' }, t.peopleCount),
      Admin.el('td', null,
        Admin.el('span', { class: 'badge ' + (t.paid ? 'ok' : 'warn') }, t.paid ? '✅ opłacone' : '⏳ nieopłacone'),
        ' ', `${t.feeAmount || 0} zł`),
      Admin.el('td', null, protoBadge(t.protocolStatus)),
      Admin.el('td', { class: 'num' }, `${(t.players || []).length} / ${fmtMax(maxP)}`),
    );
  }

  // ── dodawanie drużyny ─────────────────────────────────────────────────
  function openAddModal(ctx) {
    const name = input('text', '');
    const contact = input('text', '', { autocomplete: 'off' });
    const phone = input('tel', '', { autocomplete: 'off' });
    const people = input('number', '', { min: 0, step: 1, inputmode: 'numeric' });
    Admin.modal({
      title: 'Dodaj drużynę',
      body: Admin.el('div', null,
        field('Nazwa drużyny (wymagana)', name),
        field('Osoba kontaktowa', contact),
        field('Telefon', phone),
        field('Ilość osób', people)),
      actions: [
        { label: 'Anuluj' },
        {
          label: 'Dodaj', primary: true,
          onClick: async () => {
            const n = name.value.trim();
            if (!n) { Admin.toast('Podaj nazwę drużyny.', 'error'); name.focus(); return false; }
            await Admin.api('POST', `/admin/tournaments/${ctx.tid}/teams`, {
              name: n,
              contactPerson: contact.value.trim() || undefined,
              phone: phone.value.trim() || undefined,
              peopleCount: toInt(people.value),
            });
            Admin.toast('Dodano drużynę', 'ok');
            ctx.refresh();
          },
        },
      ],
    });
  }

  // ── edytor drużyny ────────────────────────────────────────────────────
  async function openEditor(teamId, ctx) {
    let data;
    try { data = await Admin.api('GET', `/admin/teams/${teamId}`); } catch (e) { Admin.fail(e); return; }

    const team = data.team;
    const orig = data.players || [];
    const staff = data.staff || [];
    const ro = !!ctx.readOnly;
    const max = maxPlayersOf(data.maxPlayers || (ctx.tournament && ctx.tournament.settings && ctx.tournament.settings.maxPlayers));

    // Zgłoszenie
    const f = {
      name: input('text', team.name, { disabled: ro, required: true }),
      regAt: input('datetime-local', team.registeredAt ? String(team.registeredAt).slice(0, 16) : '', { disabled: ro }),
      contact: input('text', team.contactPerson, { disabled: ro, autocomplete: 'off' }),
      phone: input('tel', team.phone, { disabled: ro, autocomplete: 'off' }),
      people: input('number', team.peopleCount, { min: 0, step: 1, disabled: ro }),
      fee: input('number', team.feeAmount, { min: 0, step: 1, disabled: ro }),
      paid: Admin.el('input', { type: 'checkbox', disabled: ro }),
      pay: select(PAY_OPTIONS, team.payMethod, ro),
      proto: select(PROTO_OPTIONS, team.protocolStatus || 'BRAK', ro),
      note: Admin.el('textarea', { rows: 3, disabled: ro }),
    };
    f.paid.checked = !!team.paid;
    f.note.value = team.note || '';

    // Trener i kierownik
    const staffIn = {};
    for (const [role] of STAFF_ROLES) {
      const s = staff.find((x) => x.role === role) || {};
      staffIn[role] = {
        first: input('text', s.firstName, { disabled: ro, autocomplete: 'off' }),
        last: input('text', s.lastName, { disabled: ro, autocomplete: 'off' }),
        phone: input('tel', s.phone, { disabled: ro, autocomplete: 'off' }),
      };
    }

    // Zawodnicy
    const playerRows = [];
    const countEl = Admin.el('p', { class: 'muted', 'aria-live': 'polite' });
    const playersBox = Admin.el('div', { oninput: onPlayersInput });

    function filledCount() { return playerRows.filter((r) => r.input.value.trim()).length; }
    function updateCount() { countEl.textContent = `Zawodnicy: ${filledCount()} / ${fmtMax(max)}`; }

    function addPlayerRow(value) {
      const idx = playerRows.length;
      const inp = input('text', value, { disabled: ro, autocomplete: 'off' });
      const clear = Admin.el('button', {
        type: 'button', class: 'btn small ghost', disabled: ro,
        'aria-label': `Wyczyść pole zawodnika ${idx + 1}`,
        onclick: () => { inp.value = ''; updateCount(); inp.focus(); },
      }, '✕');
      playerRows.push({ input: inp });
      playersBox.appendChild(Admin.el('div', { class: 'inline' },
        Admin.el('label', { class: 'field', style: 'flex:1' }, Admin.el('span', null, `Imię i nazwisko (${idx + 1})`), inp),
        clear));
    }

    function onPlayersInput() {
      if (!ro && playerRows.length < max && playerRows.every((r) => r.input.value.trim())) addPlayerRow('');
      updateCount();
    }

    const startRows = Math.max(orig.length, Math.min(max, Math.max(MIN_PLAYER_ROWS, orig.length + 1)));
    for (let i = 0; i < startRows; i++) addPlayerRow(orig[i] ? orig[i].name : '');
    updateCount();

    // Zapis: PUT zgłoszenia → PUT trenera/kierownika → PUT zawodników
    let modal = null;
    async function save() {
      const name = f.name.value.trim();
      if (!name) { Admin.toast('Podaj nazwę drużyny.', 'error'); f.name.focus(); return false; }

      const rows = playerRows.map((r, i) => {
        const p = { name: r.input.value.trim() };
        if (i < orig.length) p.id = orig[i].id;
        return p;
      });
      let protocolStatus = f.proto.value || 'BRAK';
      if (rows.some((r) => r.name) && protocolStatus === 'JEST') protocolStatus = 'WPISANY';

      const staffPayload = [];
      for (const [role] of STAFF_ROLES) {
        const s = staffIn[role];
        const firstName = s.first.value.trim();
        const lastName = s.last.value.trim();
        const phone = s.phone.value.trim();
        if (firstName || lastName || phone) staffPayload.push({ role, firstName, lastName, phone });
      }

      let saved = false;
      try {
        await Admin.api('PUT', `/admin/teams/${team.id}`, {
          name,
          registeredAt: f.regAt.value ? `${f.regAt.value}:00.000Z` : null,
          contactPerson: f.contact.value.trim() || null,
          phone: f.phone.value.trim() || null,
          peopleCount: toInt(f.people.value),
          feeAmount: toInt(f.fee.value),
          paid: f.paid.checked,
          payMethod: f.pay.value || null,
          protocolStatus,
          note: f.note.value.trim() || null,
          expectedVersion: team.version,
        });
        saved = true;
        await Admin.api('PUT', `/admin/teams/${team.id}/staff`, { staff: staffPayload });
        await Admin.api('PUT', `/admin/teams/${team.id}/players`, { players: rows });
      } catch (e) {
        Admin.fail(e);
        // 409 albo częściowo zapisane zgłoszenie: dane są nieaktualne → zamknij i odśwież
        if (saved || e.status === 409) { if (modal) modal.close(); ctx.refresh(); return undefined; }
        return false;
      }
      Admin.toast('Zapisano', 'ok');
      if (modal) modal.close();
      ctx.refresh();
      return undefined;
    }

    async function remove() {
      const ok = await Admin.confirm(`Usunąć drużynę „${team.name}”?`, { okLabel: 'Usuń', danger: true });
      if (!ok) return false;
      await Admin.api('DELETE', `/admin/teams/${team.id}`);
      Admin.toast('Usunięto drużynę', 'ok');
      if (modal) modal.close();
      ctx.refresh();
      return undefined;
    }

    const body = Admin.el('div', null,
      ro ? Admin.el('p', { class: 'muted' }, 'Turniej zarchiwizowany — dane są tylko do odczytu.') : null,
      Admin.el('section', { class: 'card' },
        Admin.el('h3', null, 'Zgłoszenie'),
        Admin.el('div', { class: 'form-grid' },
          field('Nazwa drużyny', f.name),
          field('Data zgłoszenia', f.regAt),
          field('Osoba do kontaktu', f.contact),
          field('Telefon', f.phone),
          field('Ilość osób', f.people),
          field('Wpisowe (zł)', f.fee),
          Admin.el('label', { class: 'inline' }, f.paid, Admin.el('span', null, 'Opłacone')),
          field('Forma płatności', f.pay),
          field('Protokół drużyny', f.proto),
          field('Notatka', f.note))),
      Admin.el('section', { class: 'card' },
        Admin.el('h3', null, 'Trener i kierownik'),
        Admin.el('div', { class: 'form-grid' },
          STAFF_ROLES.map(([role, lab]) => [
            field(`${lab} — imię`, staffIn[role].first),
            field(`${lab} — nazwisko`, staffIn[role].last),
            field(`${lab} — telefon`, staffIn[role].phone),
          ]))),
      Admin.el('section', { class: 'card' },
        Admin.el('h3', null, 'Zawodnicy'),
        countEl,
        playersBox));

    const actions = ro
      ? [{ label: 'Zamknij' }]
      : [
        { label: 'Usuń drużynę', danger: true, onClick: remove },
        { label: 'Anuluj' },
        { label: 'Zapisz', primary: true, onClick: save },
      ];

    modal = Admin.modal({ title: `Drużyna — ${team.name}`, body, actions, wide: true });
  }

  // ── widok ─────────────────────────────────────────────────────────────
  Admin.register('teams', {
    async render(container, ctx) {
      const data = await Admin.api('GET', `/admin/tournaments/${ctx.tid}/teams?roster=1`);
      const teams = data.teams || [];
      const maxP = maxPlayersOf(ctx.tournament && ctx.tournament.settings && ctx.tournament.settings.maxPlayers);
      const mainCount = teams.filter((t) => !t.isReserve).length;
      const reserveCount = teams.length - mainCount;

      container.appendChild(Admin.el('div', { class: 'row' },
        Admin.el('span', { class: 'spacer' },
          `Lista główna: ${mainCount} z limitu ${data.teamLimit == null ? '—' : data.teamLimit}; rezerwowa: ${reserveCount}`),
        Admin.el('button', {
          type: 'button', class: 'btn primary', disabled: !!ctx.readOnly,
          onclick: () => openAddModal(ctx),
        }, 'Dodaj drużynę')));

      if (!teams.length) {
        container.appendChild(Admin.el('p', { class: 'muted' }, 'Brak drużyn. Dodaj pierwszą drużynę przyciskiem powyżej.'));
        return;
      }

      const head = ['Lp', 'Nazwa', 'Osoba kontaktowa', 'Osób', 'Wpisowe / płatność', 'Protokół', 'Zawodnicy']
        .map((h) => Admin.el('th', null, h));
      container.appendChild(Admin.el('div', { class: 'table-wrap' },
        Admin.el('table', { class: 't' },
          Admin.el('thead', null, Admin.el('tr', null, head)),
          Admin.el('tbody', null, teams.map((t) => teamRow(t, ctx, maxP))))));
    },
  });
})();
