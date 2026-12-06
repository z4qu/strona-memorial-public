/**
 * admin/views/teams.js — widok „Drużyny” panelu admina: podsumowanie zgłoszeń, karty drużyn,
 * dodawanie, edytor zgłoszenia (dane, płatność, protokół, zawodnicy, sztab) w oknie modalnym.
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
  /** Pole liczby osób: puste = null (a nie 0). */
  const isBlank = (v) => String(v == null ? '' : v).trim() === '';
  const intOrNull = (v) => (isBlank(v) ? null : toInt(v));
  const maxPlayersOf = (v) => (Number(v) > 0 ? Number(v) : Infinity);
  const fmtMax = (m) => (Number.isFinite(m) ? String(m) : '?');

  function field(label, control) {
    return Admin.el('label', { class: 'field' }, Admin.el('span', null, label), control);
  }

  function section(title, ...children) {
    return Admin.el('section', { class: 'card' }, Admin.el('h3', null, title), ...children);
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

  function paidBadge(t) {
    return Admin.el('span', { class: 'badge ' + (t.paid ? 'ok' : 'warn') }, t.paid ? '✅ opłacone' : '⏳ nieopłacone');
  }

  // ── podsumowanie i lista kontrolna ────────────────────────────────────
  function checkRow(ok, label, badgeText, badgeCls) {
    return Admin.el('div', { class: 'check' },
      Admin.el('span', { class: 'dot', 'aria-hidden': 'true' }, ok ? '✅' : '⏳'),
      Admin.el('span', { style: 'flex:1' }, label),
      Admin.el('span', { class: 'badge ' + badgeCls }, badgeText));
  }

  function summaryCard(data, teams, mainCount, reserveCount) {
    const limit = data.teamLimit == null ? null : data.teamLimit;
    const paidCount = teams.filter((t) => t.paid).length;
    const protoCount = teams.filter((t) => t.protocolStatus === 'WPISANY').length;
    const full = limit != null && mainCount >= limit;
    const allPaid = teams.length > 0 && paidCount === teams.length;
    const allProto = teams.length > 0 && protoCount === teams.length;
    return Admin.el('section', { class: 'card' },
      Admin.el('h3', null, 'Zgłoszenia'),
      checkRow(full, 'Zgłoszone (lista główna)', `${mainCount} z ${limit == null ? '—' : limit}`, full ? 'ok' : 'accent'),
      checkRow(allPaid, 'Opłacone', `${paidCount} z ${teams.length}`, allPaid ? 'ok' : 'warn'),
      checkRow(allProto, 'Protokoły wpisane', `${protoCount} z ${teams.length}`, allProto ? 'ok' : 'warn'),
      Admin.el('div', { class: 'check' },
        Admin.el('span', { class: 'dot', 'aria-hidden': 'true' }, '•'),
        Admin.el('span', { style: 'flex:1' }, 'Rezerwa'),
        Admin.el('span', { class: 'badge ' + (reserveCount ? 'accent' : 'muted') }, String(reserveCount))));
  }

  // ── karta drużyny ─────────────────────────────────────────────────────
  function teamCard(t, ctx, maxP) {
    const playersN = (t.players || []).length;
    const contact = t.contactPerson || '—';
    return Admin.el('article', { class: 'card' },
      Admin.el('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:var(--space-2)' },
        Admin.el('span', { class: 'badge muted' }, `Nr ${t.listNo}`),
        t.isReserve ? Admin.el('span', { class: 'badge accent' }, 'Rezerwa') : null),
      Admin.el('div', { class: 'team', style: 'font-size:1.15rem;overflow-wrap:anywhere;margin-bottom:var(--space-3)' }, t.name),
      Admin.el('div', { class: 'row', style: 'margin-bottom:var(--space-3)' },
        paidBadge(t),
        protoBadge(t.protocolStatus),
        Admin.el('span', { class: 'badge ' + (playersN ? 'ok' : 'warn') }, `Zawodnicy ${playersN} / ${fmtMax(maxP)}`)),
      Admin.el('div', { class: 'summary' },
        Admin.el('div', null, `Kontakt: ${contact}${t.phone ? ' · ' + t.phone : ''}`),
        Admin.el('div', null, `Osób: ${t.peopleCount == null ? '—' : t.peopleCount} · Wpisowe: ${t.feeAmount || 0} zł`)),
      Admin.el('div', { class: 'row end', style: 'margin-top:var(--space-3);margin-bottom:0' },
        Admin.el('button', {
          type: 'button', class: 'btn small primary',
          'aria-label': `Edytuj drużynę ${t.name}`,
          onclick: () => openEditor(t.id, ctx),
        }, 'Edytuj')));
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
        field('Liczba osób (puste = nie podano)', people)),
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
              peopleCount: isBlank(people.value) ? undefined : toInt(people.value),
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

    // Dane zgłoszenia (pole liczby osób: null → puste pole, bez 0)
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
          peopleCount: intOrNull(f.people.value),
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
      section('Dane',
        Admin.el('div', { class: 'form-grid' },
          field('Nazwa drużyny', f.name),
          field('Data zgłoszenia', f.regAt),
          field('Osoba do kontaktu', f.contact),
          field('Telefon', f.phone),
          field('Liczba osób (puste = nie podano)', f.people),
          field('Notatka', f.note))),
      section('Płatność',
        Admin.el('div', { class: 'form-grid' },
          field('Wpisowe (zł)', f.fee),
          field('Forma płatności', f.pay),
          Admin.el('label', { class: 'inline', style: 'align-self:end;min-height:44px' }, f.paid, Admin.el('span', null, 'Opłacone')))),
      section('Protokół',
        Admin.el('div', { class: 'form-grid' },
          field('Protokół drużyny', f.proto))),
      section('Zawodnicy',
        countEl,
        playersBox),
      section('Sztab',
        STAFF_ROLES.map(([role, lab]) => [
          Admin.el('p', { class: 'summary', style: 'margin-bottom:var(--space-2)' }, Admin.el('strong', null, lab)),
          Admin.el('div', { class: 'form-grid', style: 'margin-bottom:var(--space-4)' },
            field('Imię', staffIn[role].first),
            field('Nazwisko', staffIn[role].last),
            field('Telefon', staffIn[role].phone)),
        ])));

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

      container.appendChild(summaryCard(data, teams, mainCount, reserveCount));
      container.appendChild(Admin.el('div', { class: 'row end' },
        Admin.el('button', {
          type: 'button', class: 'btn primary',
          style: 'min-height:52px;padding:var(--space-3) var(--space-5);font-size:1.05rem',
          disabled: !!ctx.readOnly,
          onclick: () => openAddModal(ctx),
        }, '+ Dodaj drużynę')));

      if (!teams.length) {
        container.appendChild(Admin.el('p', { class: 'muted' }, 'Brak drużyn. Dodaj pierwszą drużynę przyciskiem powyżej.'));
        return;
      }

      container.appendChild(Admin.el('div', { class: 'grid three' },
        teams.map((t) => teamCard(t, ctx, maxP))));
    },
  });
})();
