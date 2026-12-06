/**
 * admin/views/tournaments.js — widok „Turnieje”: lista turniejów jako karty (wybierz, aktywuj, archiwizuj, usuń szkic)
 * oraz kreator nowego turnieju (5 kroków). Kontrakt: admin/contract.md.
 * Działa także przy tid === null (brak wybranego turnieju).
 */
(function () {
  'use strict';
  const Admin = window.Admin;
  const THIS_YEAR = new Date().getFullYear();
  const STATUS = { DRAFT: ['szkic', null], ACTIVE: ['aktywny', 'ok'], ARCHIVED: ['archiwum', null] };
  const WIZARD_STEPS = ['Turniej', 'Drużyny i grupy', 'Faza pucharowa', 'Boiska i czas', 'Podsumowanie'];
  const KO_LABEL = { 2: 'Finał', 4: 'Półfinały', 8: 'Ćwierćfinały', 16: '1/8 finału' };

  function statusBadge(status) {
    const [label, kind] = STATUS[status] || [status || '', null];
    return Admin.el('span', { class: kind ? 'badge ' + kind : 'badge' }, label);
  }

  // krótki opis pomocniczy pod polem (.muted)
  const help = (text) => Admin.el('small', { class: 'muted', style: 'font-size:.85rem;line-height:1.35' }, text);

  function groupsWord(n) {
    if (n === 1) return 'grupa';
    if (n >= 2 && n <= 4) return 'grupy';
    return 'grup';
  }

  function sizesText(c) {
    const sizes = Array.isArray(c.groupSizes) ? c.groupSizes.map(Number) : [];
    if (!sizes.length) return `${c.groupsCount} grup`;
    const allEqual = sizes.every((s) => s === sizes[0]);
    return allEqual
      ? `${sizes.length} ${groupsWord(sizes.length)} po ${sizes[0]}`
      : `${sizes.length} ${groupsWord(sizes.length)}: ${sizes.join(' + ')}`;
  }

  // ── akcje na liście ───────────────────────────────────────────────────
  async function selectTournament(t, btn) {
    await Admin.busy(btn, async () => {
      await Admin.select(t.id);
      Admin.navigate('home');
    });
  }

  async function activateTournament(t, btn) {
    const ok = await Admin.confirm(`Aktywować turniej „${t.name}”?`, { okLabel: 'Aktywuj' });
    if (!ok) return;
    await Admin.busy(btn, async () => {
      await Admin.api('POST', `/admin/tournaments/${t.id}/activate`);
      Admin.toast('Turniej aktywowany');
      await Admin.select(t.id);
    });
  }

  async function archiveTournament(t, btn) {
    const ok = await Admin.confirm(
      `Zarchiwizować turniej „${t.name}”? Po archiwizacji turniej będzie tylko do odczytu.`,
      { okLabel: 'Archiwizuj', danger: true });
    if (!ok) return;
    await Admin.busy(btn, async () => {
      await Admin.api('POST', `/admin/tournaments/${t.id}/archive`, {});
      Admin.toast('Turniej zarchiwizowany');
      await Admin.select(t.id);
    });
  }

  async function deleteTournament(t, btn, ctx) {
    const ok = await Admin.confirm(
      `Usunąć szkic turnieju „${t.name}”? Tej operacji nie można cofnąć.`,
      { okLabel: 'Usuń', danger: true });
    if (!ok) return;
    await Admin.busy(btn, async () => {
      await Admin.api('DELETE', `/admin/tournaments/${t.id}`);
      Admin.toast('Szkic usunięty');
      await Admin.loadTournaments();
      ctx.refresh();
    });
  }

  function actionButtons(t, ctx) {
    const btns = [];
    const btn = (label, onClick, extra) => {
      const b = Admin.el('button', { type: 'button', class: 'btn small' + (extra ? ' ' + extra : ''), onclick: (e) => onClick(t, e.currentTarget, ctx) }, label);
      btns.push(b);
    };
    btn('Wybierz', selectTournament, 'primary');
    if (t.status === 'DRAFT') btn('Aktywuj', activateTournament);
    if (t.status === 'ACTIVE') btn('Archiwizuj', archiveTournament);
    if (t.status === 'DRAFT') btn('Usuń', deleteTournament, 'danger');
    return Admin.el('div', { class: 'row' }, btns);
  }

  // karta turnieju: nazwa + status w nagłówku, rok i data, potem przyciski akcji
  function tournamentCard(t, ctx) {
    const selected = t.id === ctx.tid;
    return Admin.el('section', { class: 'card' },
      Admin.el('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:var(--space-2)' },
        Admin.el('strong', { style: 'font-size:1.1rem;overflow-wrap:anywhere' }, t.name || ''),
        statusBadge(t.status)),
      Admin.el('p', { class: 'muted', style: 'margin-bottom:var(--space-3)' },
        `Rok ${t.year} · ${Admin.fmtDate(t.eventDate)}`,
        selected ? Admin.el('span', { class: 'badge accent', style: 'margin-left:var(--space-2)' }, 'wybrany') : null),
      actionButtons(t, ctx));
  }

  function listCards(list, ctx) {
    return Admin.el('div', { class: 'grid two' }, list.map((t) => tournamentCard(t, ctx)));
  }

  // ── kreator ───────────────────────────────────────────────────────────
  const isInt = (v, min, max) => {
    const s = String(v == null ? '' : v).trim();
    if (!/^-?\d+$/.test(s)) return null;
    const n = Number(s);
    return n >= min && n <= max ? n : null;
  };

  function openWizard() {
    const draft = {
      name: '', year: Math.max(THIS_YEAR + 1, ...((Admin.state.tournaments || []).map((t) => Number(t.year) + 1))), eventDate: '', startTime: '09:00',
      teamsCount: 8, groupsCount: 2, maxPlayers: 12, teamLimit: 8,
      teamLimitTouched: false, thirdPlaceMatch: true,
      combinations: [], validationErrors: [], comboIndex: null,
      advancePerGroup: 0, koSize: 0,
      pitchCount: 2, matchMinutes: 8, koMatchMinutes: 8, finalMinutes: 10, breakMinutes: 3,
    };
    let step = 1;

    // pola są powiązane z `draft` na bieżąco (input), więc powrót do kroku nie gubi danych
    const textInput = (key, attrs) => {
      const input = Admin.el('input', Object.assign({ type: 'text', value: draft[key] }, attrs));
      input.addEventListener('input', () => { draft[key] = input.value; });
      return input;
    };
    const numInput = (key, min, max) => {
      const input = Admin.el('input', { type: 'number', inputmode: 'numeric', step: 1, min, max, value: draft[key] });
      input.addEventListener('input', () => { draft[key] = input.value; });
      return input;
    };
    // pole date/time powiązane z `draft` (zdarzenia input i change — przeglądarki różnie je zgłaszają)
    const boundInput = (type, key) => {
      const input = Admin.el('input', { type, required: true, value: draft[key] });
      const sync = () => { draft[key] = input.value; };
      input.addEventListener('input', sync);
      input.addEventListener('change', sync);
      return input;
    };
    const field = (label, input, hint) => Admin.el('label', { class: 'field' },
      Admin.el('span', null, label), input, hint ? help(hint) : null);

    // pasek kroków: numer + nazwa bieżącego kroku i pasek postępu
    const stepBadge = Admin.el('span', { class: 'badge accent' });
    const stepName = Admin.el('strong', { style: 'font-size:1.05rem' });
    const barFill = Admin.el('div', { style: 'height:100%;background:var(--accent);border-radius:999px;transition:width .2s' });
    const progressHead = Admin.el('div', { class: 'row', style: 'margin-bottom:var(--space-2)', 'aria-live': 'polite' }, stepBadge, stepName);
    const progressBar = Admin.el('div', {
      role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': WIZARD_STEPS.length,
      style: 'height:6px;background:var(--card);border-radius:999px;overflow:hidden;margin-bottom:var(--space-4)',
    }, barFill);
    const stepBox = Admin.el('div');
    const errBox = Admin.el('p', { class: 'error', role: 'alert', style: 'min-height:1.2rem' });
    const body = Admin.el('div', null, progressHead, progressBar, stepBox, errBox);

    const modal = Admin.modal({
      title: 'Nowy turniej',
      wide: true,
      body,
      actions: [
        { label: 'Anuluj' },
        { label: 'Wstecz', onClick: () => { goBack(); return false; } },
        { label: 'Dalej', primary: true, onClick: () => goNext() },
      ],
    });
    const footerBtns = modal.el.querySelectorAll('.modal-actions button');
    const backBtn = footerBtns[1];
    const nextBtn = footerBtns[2];

    function showError(msg) { errBox.textContent = msg; return false; }

    // ── kroki (budowa DOM) ────────────────────────────────────────────
    function buildStep1() {
      return Admin.el('div', { class: 'form-grid' },
        field('Nazwa turnieju', textInput('name', { required: true, maxlength: 120 }), 'Nazwa wyświetlana w panelu.'),
        field('Rok', numInput('year', 2000, 2100), 'Rok edycji, np. ' + (THIS_YEAR + 1) + '.'),
        field('Data turnieju', boundInput('date', 'eventDate'), 'Dzień, w którym odbywa się turniej.'),
        field('Godzina startu', boundInput('time', 'startTime'), 'Godzina pierwszego meczu; od niej liczy się terminarz.'));
    }

    function buildStep2() {
      const teamLimit = numInput('teamLimit', 1, 999);
      teamLimit.addEventListener('input', () => { draft.teamLimitTouched = true; });
      const teams = numInput('teamsCount', 2, 64);
      teams.addEventListener('input', () => {
        if (!draft.teamLimitTouched) { draft.teamLimit = teams.value; teamLimit.value = teams.value; }
      });
      return Admin.el('div', { class: 'form-grid' },
        field('Liczba drużyn', teams, 'Ile drużyn zakładasz w turnieju (2–64).'),
        field('Liczba grup', numInput('groupsCount', 1, 16), 'Na ile grup podzielone zostaną drużyny. Od tego zależy faza pucharowa w następnym kroku.'),
        field('Limit zawodników na drużynę', numInput('maxPlayers', 1, 50), 'Maksymalna liczba zawodników w składzie jednej drużyny.'),
        field('Limit miejsc (drużyny na liście głównej)', teamLimit, 'Ile drużyn trafia na listę główną. Zgłoszenia ponad limit są na liście rezerwowej.'));
    }

    function buildStep3() {
      const box = Admin.el('div');
      const combos = draft.combinations;
      const matching = combos.some((c) => Number(c.groupsCount) === draft.groupsCount);
      if (draft.validationErrors.length) box.appendChild(Admin.el('p', { class: 'error' }, draft.validationErrors.join('; ')));
      if (!combos.length) {
        box.appendChild(Admin.el('p', { class: 'error' },
          `Brak dopuszczalnych kombinacji dla ${draft.teamsCount} drużyn. Wróć do kroku 2 i zmień liczbę drużyn lub grup.`));
      } else if (!matching) {
        box.appendChild(Admin.el('p', { class: 'error' },
          `Brak kombinacji dla ${draft.groupsCount} grup przy ${draft.teamsCount} drużynach. Wybierz inną z listy albo wróć do kroku 2.`));
      }
      // liczba grup jest już wybrana w kroku 2 – tu tylko faza, od której zaczyna się drabinka
      if (matching) box.appendChild(Admin.el('p', { class: 'muted' },
        `Wybrane: ${draft.groupsCount} ${draft.groupsCount === 1 ? 'grupa' : 'grupy'}, ${draft.teamsCount} drużyn. Od której fazy ma się zaczynać faza pucharowa?`));
      combos.forEach((c, i) => {
        if (Number(c.groupsCount) !== draft.groupsCount) return;
        const radio = Admin.el('input', { type: 'radio', name: 'tour-combo', value: String(i), checked: draft.comboIndex === i });
        radio.addEventListener('change', () => { draft.comboIndex = i; });
        const koLabel = KO_LABEL[Number(c.koSize)] || `koSize ${c.koSize}`;
        const text = `${koLabel} — awansuje ${c.advancePerGroup} z grupy (${c.koSize} drużyn)`;
        box.appendChild(Admin.el('label', { class: 'row', style: 'padding:var(--space-2) 0' }, radio, Admin.el('span', null, text)));
      });
      const third = Admin.el('input', { type: 'checkbox', checked: draft.thirdPlaceMatch });
      third.addEventListener('change', () => { draft.thirdPlaceMatch = third.checked; });
      box.appendChild(Admin.el('div', { class: 'field', style: 'margin-top:var(--space-3)' },
        Admin.el('label', { class: 'inline' }, third, Admin.el('span', null, 'Mecz o 3. miejsce')),
        help('Dodatkowy mecz między przegranymi w półfinałach, jeśli faza ma półfinały.')));
      return box;
    }

    function buildStep4() {
      return Admin.el('div', { class: 'form-grid' },
        field('Liczba boisk', numInput('pitchCount', 1, 20), 'Ile boisk pracuje równolegle.'),
        field('Długość meczu grupowego (min)', numInput('matchMinutes', 1, 120), 'Czas jednego meczu w fazie grupowej.'),
        field('Długość meczu pucharowego (min)', numInput('koMatchMinutes', 1, 120), 'Czas meczu w fazie pucharowej, bez finału.'),
        field('Długość finału (min)', numInput('finalMinutes', 1, 180), 'Czas meczu finałowego.'),
        field('Przerwa między meczami (min)', numInput('breakMinutes', 0, 120), 'Odstęp między kolejnymi meczami na tym samym boisku.'));
    }

    function buildStep5() {
      const c = draft.combinations[draft.comboIndex];
      const rows = [
        ['Nazwa', draft.name.trim()],
        ['Rok', draft.year],
        ['Data turnieju', Admin.fmtDate(draft.eventDate)],
        ['Godzina startu', draft.startTime],
        ['Drużyny', draft.teamsCount],
        ['Grupy', c ? sizesText(c) : '—'],
        ['Limit zawodników na drużynę', draft.maxPlayers],
        ['Limit miejsc', draft.teamLimit],
        ['Awans z grupy', draft.advancePerGroup],
        ['Faza pucharowa od', KO_LABEL[draft.koSize] || draft.koSize],
        ['Mecz o 3. miejsce', draft.thirdPlaceMatch ? 'tak' : 'nie'],
        ['Boiska', draft.pitchCount],
        ['Mecz grupowy / pucharowy / finał (min)', `${draft.matchMinutes} / ${draft.koMatchMinutes} / ${draft.finalMinutes}`],
        ['Przerwa (min)', draft.breakMinutes],
      ];
      return Admin.el('div', { class: 'table-wrap' }, Admin.el('table', { class: 't' },
        Admin.el('tbody', null, rows.map(([k, v]) => Admin.el('tr', null,
          Admin.el('th', { scope: 'row', style: 'width:45%;color:var(--muted);font-weight:600' }, k),
          Admin.el('td', null, String(v)))))));
    }

    const BUILDERS = [null, buildStep1, buildStep2, buildStep3, buildStep4, buildStep5];

    function showStep(n) {
      step = n;
      errBox.textContent = '';
      stepBadge.textContent = `Krok ${n} z ${WIZARD_STEPS.length}`;
      stepName.textContent = WIZARD_STEPS[n - 1];
      barFill.style.width = `${(n / WIZARD_STEPS.length) * 100}%`;
      progressBar.setAttribute('aria-valuenow', String(n));
      Admin.clear(stepBox);
      stepBox.appendChild(BUILDERS[n]());
      backBtn.hidden = n === 1;
      nextBtn.textContent = n === WIZARD_STEPS.length ? 'Utwórz turniej' : 'Dalej';
      const first = stepBox.querySelector('input, select');
      if (first) first.focus();
    }

    // ── walidacja i przejścia ─────────────────────────────────────────
    function checkStep1() {
      draft.name = String(draft.name || '').trim();
      if (!draft.name) return 'Podaj nazwę turnieju.';
      const year = isInt(draft.year, 2000, 2100);
      if (year == null) return 'Rok musi być liczbą całkowitą z zakresu 2000–2100.';
      draft.year = year;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.eventDate)) return 'Podaj datę turnieju.';
      if (!/^\d{2}:\d{2}$/.test(draft.startTime)) return 'Podaj godzinę startu.';
      return null;
    }

    function checkStep2() {
      const teams = isInt(draft.teamsCount, 2, 64);
      if (teams == null) return 'Liczba drużyn: liczba całkowita 2–64.';
      const groups = isInt(draft.groupsCount, 1, 16);
      if (groups == null) return 'Liczba grup: liczba całkowita 1–16.';
      if (groups > teams) return 'Grup nie może być więcej niż drużyn.';
      const maxPlayers = isInt(draft.maxPlayers, 1, 50);
      if (maxPlayers == null) return 'Limit zawodników: liczba całkowita 1–50.';
      const teamLimit = isInt(draft.teamLimit, 1, 999);
      if (teamLimit == null) return 'Limit miejsc: liczba całkowita 1–999.';
      Object.assign(draft, { teamsCount: teams, groupsCount: groups, maxPlayers, teamLimit });
      return null;
    }

    function checkStep4() {
      const pitch = isInt(draft.pitchCount, 1, 20);
      const match = isInt(draft.matchMinutes, 1, 120);
      const ko = isInt(draft.koMatchMinutes, 1, 120);
      const fin = isInt(draft.finalMinutes, 1, 180);
      const brk = isInt(draft.breakMinutes, 0, 120);
      if ([pitch, match, ko, fin, brk].some((v) => v == null)) return 'Boiska i czasy: liczby całkowite w podanych zakresach.';
      Object.assign(draft, { pitchCount: pitch, matchMinutes: match, koMatchMinutes: ko, finalMinutes: fin, breakMinutes: brk });
      return null;
    }

    /** Krok 2 → 3: pobiera kombinacje dla liczby drużyn. Błąd serwera: Admin.fail, zostajemy w kroku 2. */
    async function loadCombinations() {
      let res;
      try {
        res = await Admin.api('POST', '/admin/setup/validate', {
          teamsCount: draft.teamsCount, groupsCount: draft.groupsCount, advancePerGroup: 1, koSize: 2,
        });
      } catch (e) {
        if (e.status !== 401) Admin.fail(e);
        return false;
      }
      draft.combinations = Array.isArray(res.combinations) ? res.combinations : [];
      draft.validationErrors = res.validation && Array.isArray(res.validation.errors) ? res.validation.errors : [];
      const own = draft.combinations.map((c, i) => [c, i]).filter(([c]) => Number(c.groupsCount) === draft.groupsCount);
      const pick = own.filter(([c]) => Number(c.koSize) <= 8).pop() || own[0];
      draft.comboIndex = pick ? pick[1] : null;
      showStep(3);
      return false;
    }

    async function createTournament() {
      if (!draft.combinations[draft.comboIndex]) return showError('Wybierz fazę pucharową w kroku 3.');
      const body = {
        year: draft.year,
        name: draft.name,
        eventDate: draft.eventDate,
        settings: {
          teamsCount: draft.teamsCount,
          groupsCount: draft.groupsCount,
          advancePerGroup: draft.advancePerGroup,
          koSize: draft.koSize,
          thirdPlaceMatch: !!draft.thirdPlaceMatch,
          startTime: draft.startTime,
          matchMinutes: draft.matchMinutes,
          koMatchMinutes: draft.koMatchMinutes,
          finalMinutes: draft.finalMinutes,
          breakMinutes: draft.breakMinutes,
          maxPlayers: draft.maxPlayers,
          teamLimit: draft.teamLimit,
          pitchCount: draft.pitchCount,
        },
      };
      try {
        const created = await Admin.api('POST', '/admin/tournaments', body);
        Admin.toast('Turniej utworzony');
        await Admin.select(created.id);
        Admin.navigate('home');
        return true;
      } catch (e) {
        Admin.fail(e);
        return false;
      }
    }

    async function goNext() {
      errBox.textContent = '';
      if (step === 1) {
        const err = checkStep1();
        if (err) return showError(err);
        showStep(2);
        return false;
      }
      if (step === 2) {
        const err = checkStep2();
        if (err) return showError(err);
        return loadCombinations();
      }
      if (step === 3) {
        const c = draft.combinations[draft.comboIndex];
        if (!c) return showError('Wybierz fazę pucharową albo wróć do kroku 2 i zmień liczbę grup.');
        draft.groupsCount = Number(c.groupsCount);
        draft.advancePerGroup = Number(c.advancePerGroup);
        draft.koSize = Number(c.koSize);
        showStep(4);
        return false;
      }
      if (step === 4) {
        const err = checkStep4();
        if (err) return showError(err);
        showStep(5);
        return false;
      }
      return createTournament();
    }

    function goBack() {
      if (step > 1) showStep(step - 1);
    }

    showStep(1);
  }

  Admin.register('tournaments', {
    async render(container, ctx) {
      container.appendChild(Admin.el('button', {
        type: 'button', class: 'btn primary',
        style: 'width:100%;max-width:420px;min-height:52px;font-size:1.05rem;margin-bottom:var(--space-4)',
        onclick: () => openWizard(),
      }, 'Nowy turniej'));

      let list;
      try {
        list = await Admin.api('GET', '/admin/tournaments');
      } catch (e) {
        if (e.status === 401) return;
        Admin.fail(e);
        container.appendChild(Admin.el('p', { class: 'error', role: 'alert' }, Admin.errorText(e)));
        return;
      }
      const items = Array.isArray(list) ? list : [];
      if (items.length) {
        container.appendChild(listCards(items, ctx));
      } else {
        container.appendChild(Admin.el('section', { class: 'card' },
          Admin.el('p', { class: 'muted', style: 'margin:0' }, 'Brak turniejów. Utwórz pierwszy przyciskiem „Nowy turniej”.')));
      }
    },
  });
})();
