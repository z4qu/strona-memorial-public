/**
 * admin/views/settings.js — widok „Ustawienia” turnieju.
 * Karty: Turniej, Struktura, Czas, Zapisy i składy.
 * Zapis: PUT /admin/tournaments/:tid/settings (tylko zmienione pola) i/lub PUT …/info.
 */
(function () {
  'use strict';

  const LOCK_HINT = 'Terminarz jest już wygenerowany — struktury nie można zmienić';
  const STRUCT_KEYS = ['teamsCount', 'groupsCount'];
  const KO_LABEL = { 2: 'Finał', 4: 'Półfinały', 8: 'Ćwierćfinały', 16: '1/8 finału' };
  const READONLY_NOTE = 'Turniej zarchiwizowany — ustawienia są tylko do odczytu.';
  const STYLE_ID = 'settings-view-style';

  // style tylko dla tego widoku: zapis przyklejony na dole (nad dolnym paskiem na telefonie) i ostrzeżenia
  const VIEW_CSS = `
.set-save{position:sticky;bottom:calc(var(--nav-h) + env(safe-area-inset-bottom) + var(--space-2));z-index:5;display:flex;justify-content:flex-end;padding:var(--space-3) 0;margin-top:var(--space-2);background:linear-gradient(to bottom,transparent,var(--bg) 35%)}
.set-save .btn{min-width:min(100%,240px)}
@media (min-width:900px){.set-save{bottom:var(--space-3)}}
.set-callout{border:1px solid var(--accent2);border-left-width:4px;border-radius:var(--radius-sm);background:rgba(245,158,11,.12);padding:var(--space-3) var(--space-4);margin-bottom:var(--space-4)}
.set-callout strong{display:block;margin-bottom:var(--space-1)}
.set-callout.info{border-color:var(--accent);background:rgba(59,130,246,.12)}
`;

  // pola liczbowe: etykieta i minimalna wartość (zgodnie z push-server/db/settings.js)
  const INT_FIELDS = {
    teamsCount: ['Liczba drużyn', 1],
    groupsCount: ['Liczba grup', 1],
    pitchCount: ['Liczba boisk', 1],
    matchMinutes: ['Czas meczu grupowego (min)', 1],
    koMatchMinutes: ['Czas meczu pucharowego (min)', 1],
    finalMinutes: ['Czas finału (min)', 1],
    breakMinutes: ['Przerwa między meczami (min)', 0],
    teamLimit: ['Liczba miejsc na liście głównej', 0],
    maxPlayers: ['Limit zawodników na drużynę', 0],
  };

  // krótkie opisy pomocnicze pod polami (.muted)
  const HINTS = {
    name: 'Nazwa wyświetlana w panelu.',
    year: 'Rok edycji.',
    eventDate: 'Dzień, w którym odbywa się turniej.',
    location: 'Obiekt lub miejscowość, w której odbywa się turniej.',
    teamsCount: 'Ile drużyn bierze udział w turnieju.',
    groupsCount: 'Na ile grup podzielone zostaną drużyny. Zmiana wpływa na listę faz pucharowych.',
    phaseSelect: 'Od której fazy zaczyna się drabinka. Lista zależy od liczby drużyn i grup.',
    pitchCount: 'Ile boisk pracuje równolegle.',
    thirdPlaceMatch: 'Dodatkowy mecz między przegranymi w półfinałach.',
    startTime: 'Godzina pierwszego meczu; od niej liczy się terminarz.',
    matchMinutes: 'Czas jednego meczu w fazie grupowej.',
    koMatchMinutes: 'Czas meczu w fazie pucharowej, bez finału.',
    finalMinutes: 'Czas meczu finałowego.',
    breakMinutes: 'Odstęp między kolejnymi meczami na tym samym boisku.',
    teamLimit: 'Ile drużyn trafia na listę główną. Pozostałe zgłoszenia są na liście rezerwowej.',
    maxPlayers: 'Ile zawodników może być w składzie jednej drużyny.',
  };

  // ── pomocniki ─────────────────────────────────────────────────────────
  const plural = (n, one, few, many) => {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a === 1) return one;
    if (b >= 2 && b <= 4 && (a < 12 || a > 14)) return few;
    return many;
  };
  const groupWord = (n) => `${n} ${plural(n, 'grupa', 'grupy', 'grup')}`;
  const teamsWord = (n) => `${n} ${plural(n, 'drużyna', 'drużyny', 'drużyn')}`;

  /** Liczba całkowita nie mniejsza niż min; w razie błędu rzuca Error z komunikatem po polsku. */
  function readInt(label, raw, min) {
    const txt = String(raw == null ? '' : raw).trim();
    const n = Number(txt);
    if (txt === '' || !Number.isInteger(n) || n < min) {
      throw new Error(`${label}: podaj liczbę całkowitą, co najmniej ${min}`);
    }
    return n;
  }

  const help = (text) => Admin.el('small', { class: 'muted', style: 'font-size:.85rem;line-height:1.35' }, text);
  // Ogłoszenia: jedna linia = jedno ogłoszenie, opcjonalnie „tekst | https://link”
  const announcementsToText = (list) => (Array.isArray(list) ? list : []).map((a) => (a.url ? `${a.text} | ${a.url}` : a.text)).join('\n');
  function parseAnnouncements(text) {
    return String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
      const i = line.lastIndexOf(' | ');
      if (i > 0) return { text: line.slice(0, i).trim(), url: line.slice(i + 3).trim() };
      return { text: line, url: '' };
    });
  }

  const field = (label, input, hint) => Admin.el('label', { class: 'field' },
    Admin.el('span', null, label), input, hint ? help(hint) : null);
  const card = (title, ...children) => Admin.el('section', { class: 'card' }, Admin.el('h3', null, title), ...children);
  const grid = (...children) => Admin.el('div', { class: 'form-grid' }, ...children);

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    document.head.appendChild(Admin.el('style', { id: STYLE_ID }, VIEW_CSS));
  }

  Admin.register('settings', {
    async render(container, ctx) {
      ensureStyle();
      const t = ctx.tournament || {};
      const s = t.settings || {};
      const readOnly = !!ctx.readOnly;
      const structLocked = !!(ctx.checklist && ctx.checklist.schedule && ctx.checklist.schedule.done);
      const base = `/admin/tournaments/${ctx.tid}`;
      const inputs = {};

      // wyłączone: wszystko przy archiwum; pola struktury (i boiska) dodatkowo po wygenerowaniu terminarza
      const offAll = readOnly;
      const offStruct = readOnly || structLocked;
      const isStructKey = (key) => STRUCT_KEYS.includes(key) || key === 'pitchCount' || key === 'phase';
      const disabledFor = (key) => (isStructKey(key) ? offStruct : offAll);

      const valBox = Admin.el('div', { 'aria-live': 'polite' });

      const num = (key) => {
        const input = Admin.el('input', { type: 'number', step: 1, min: INT_FIELDS[key][1], name: key, inputmode: 'numeric', disabled: disabledFor(key) });
        input.value = s[key] == null ? '' : String(s[key]);
        if (STRUCT_KEYS.includes(key)) input.addEventListener('input', () => checkStructure());
        inputs[key] = input;
        return input;
      };
      const intField = (key) => field(INT_FIELDS[key][0], num(key), HINTS[key]);

      const named = (key, attrs, value, disabled) => {
        const input = Admin.el('input', Object.assign({ name: key, disabled }, attrs));
        input.value = value == null ? '' : String(value);
        inputs[key] = input;
        return input;
      };

      // faza pucharowa: jedna lista dopasowana do liczby drużyn i grup (wypełnia ją checkStructure)
      const phaseSelect = Admin.el('select', { name: 'phase', disabled: offStruct });
      inputs.phase = phaseSelect;
      let combos = [];

      const third = Admin.el('input', { type: 'checkbox', name: 'thirdPlaceMatch', disabled: offAll });
      third.checked = !!s.thirdPlaceMatch;
      inputs.thirdPlaceMatch = third;

      const announcements = Admin.el('textarea', { name: 'announcements', rows: 5, maxlength: 2500, disabled: offAll,
        placeholder: 'Np. Losowanie drużyn o 8:30\nRegulamin | https://example.com/regulamin' });
      announcements.value = announcementsToText(s.announcements);
      inputs.announcements = announcements;

      const startTime = named('startTime', { type: 'time' }, s.startTime, offAll);

      // ── fazy pucharowe dla bieżącej liczby drużyn i grup (POST /admin/setup/validate) ──
      let seq = 0;

      async function checkStructure() {
        const teams = Number(inputs.teamsCount.value);
        const groups = Number(inputs.groupsCount.value);
        const mine = ++seq;
        Admin.clear(valBox);
        Admin.clear(phaseSelect);
        combos = [];
        if (!Number.isInteger(teams) || !Number.isInteger(groups) || teams < 1 || groups < 1) return;
        try {
          const res = await Admin.api('POST', '/admin/setup/validate', { teamsCount: teams, groupsCount: groups, advancePerGroup: 1, koSize: 2 });
          if (mine !== seq) return;
          combos = (res.combinations || []).filter((c) => Number(c.groupsCount) === groups);
          if (!combos.length) {
            const errs = (res.validation && res.validation.errors) || [];
            valBox.appendChild(Admin.el('p', { class: 'error' },
              errs.length ? errs.join('; ') : `Dla ${teamsWord(teams)} w ${groupWord(groups)} nie da się ułożyć fazy pucharowej — zmień liczbę grup.`));
            return;
          }
          combos.forEach((c, i) => phaseSelect.appendChild(Admin.el('option', { value: String(i) },
            `${KO_LABEL[Number(c.koSize)] || c.koSize} — awansuje ${c.advancePerGroup} z grupy (${c.koSize} drużyn)`)));
          let idx = combos.findIndex((c) => Number(c.koSize) === Number(s.koSize) && Number(c.advancePerGroup) === Number(s.advancePerGroup));
          if (idx < 0) idx = Math.max(0, combos.map((c) => Number(c.koSize)).lastIndexOf(Math.max(...combos.map((c) => Number(c.koSize)).filter((n) => n <= 8))));
          phaseSelect.value = String(idx);
        } catch (e) {
          if (mine === seq) valBox.appendChild(Admin.el('p', { class: 'error' }, Admin.errorText(e)));
        }
      }

      // ── zapis ─────────────────────────────────────────────────────────
      const saveBtn = Admin.el('button', { type: 'submit', class: 'btn primary' }, 'Zapisz ustawienia');

      async function save() {
        let info;
        const patch = {};
        try {
          const name = inputs.name.value.trim();
          if (!name) throw new Error('Nazwa turnieju nie może być pusta');
          const eventDate = inputs.eventDate.value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) throw new Error('Podaj datę turnieju');
          info = { name, year: readInt('Rok', inputs.year.value, 2000), eventDate };

          for (const key of Object.keys(INT_FIELDS)) {
            const v = readInt(INT_FIELDS[key][0], inputs[key].value, INT_FIELDS[key][1]);
            if (v !== s[key]) patch[key] = v;
          }
          const loc = inputs.location.value.trim();
          if (loc !== (s.location || '')) patch.location = loc;
          const st = inputs.startTime.value;
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(st)) throw new Error('Podaj godzinę startu w formacie GG:MM');
          if (st !== s.startTime) patch.startTime = st;
          const combo = combos[Number(phaseSelect.value)];
          if (!structLocked && !readOnly) {
            if (!combo) throw new Error('Wybierz fazę pucharową (zmień liczbę grup, jeśli lista jest pusta)');
            if (Number(combo.advancePerGroup) !== Number(s.advancePerGroup)) patch.advancePerGroup = Number(combo.advancePerGroup);
            if (Number(combo.koSize) !== Number(s.koSize)) patch.koSize = Number(combo.koSize);
          }
          const ann = parseAnnouncements(inputs.announcements.value);
          if (JSON.stringify(ann) !== JSON.stringify((s.announcements || []).map((a) => ({ text: a.text, url: a.url || '' })))) patch.announcements = ann;
          const tp = inputs.thirdPlaceMatch.checked;
          if (tp !== !!s.thirdPlaceMatch) patch.thirdPlaceMatch = tp;
        } catch (e) {
          Admin.toast(e.message, 'error');
          return;
        }

        const infoChanged = info.name !== t.name || info.year !== Number(t.year) || info.eventDate !== t.eventDate;
        const hasPatch = Object.keys(patch).length > 0;
        if (!hasPatch && !infoChanged) { Admin.toast('Brak zmian', 'ok'); return; }

        saveBtn.disabled = true;
        try {
          if (hasPatch) await Admin.api('PUT', `${base}/settings`, patch);
          if (infoChanged) await Admin.api('PUT', `${base}/info`, info);
          Admin.toast('Zapisano', 'ok');
          if (infoChanged) await Admin.loadTournaments();
          ctx.refresh();
        } catch (e) {
          Admin.fail(e);
        } finally {
          saveBtn.disabled = false;
        }
      }

      // ── układ ─────────────────────────────────────────────────────────
      const turniej = card('Turniej',
        grid(
          field('Nazwa turnieju', named('name', { type: 'text', maxlength: 120 }, t.name, offAll), HINTS.name),
          field('Rok', named('year', { type: 'number', step: 1, min: 2000, inputmode: 'numeric' }, t.year, offAll), HINTS.year),
          field('Data turnieju', named('eventDate', { type: 'date' }, t.eventDate, offAll), HINTS.eventDate),
          field('Miejsce turnieju', named('location', { type: 'text', maxlength: 120 }, s.location, offAll), HINTS.location),
        ));

      const lockBox = structLocked
        ? Admin.el('div', { class: 'set-callout', role: 'note' },
          Admin.el('strong', null, 'Struktura zablokowana'),
          `${LOCK_HINT}. Pola struktury są tylko do odczytu.`)
        : null;
      const struktura = card('Struktura',
        lockBox,
        grid(
          intField('teamsCount'),
          intField('groupsCount'),
          field('Faza pucharowa od', phaseSelect, HINTS.phaseSelect),
          intField('pitchCount'),
        ),
        Admin.el('div', { class: 'field' },
          Admin.el('label', { class: 'inline' }, third, Admin.el('span', null, 'Mecz o 3. miejsce')),
          help(HINTS.thirdPlaceMatch)),
        valBox);

      const czas = card('Czas',
        grid(
          field('Godzina startu', startTime, HINTS.startTime),
          intField('matchMinutes'),
          intField('koMatchMinutes'),
          intField('finalMinutes'),
          intField('breakMinutes'),
        ));

      const zapisy = card('Zapisy i składy',
        grid(intField('teamLimit'), intField('maxPlayers')));

      const readOnlyBox = readOnly
        ? Admin.el('div', { class: 'set-callout info', role: 'note' },
          Admin.el('strong', null, 'Tylko do odczytu'),
          READONLY_NOTE)
        : null;

      const ogloszenia = card('Ogłoszenia na stronie turnieju',
        Admin.el('p', { class: 'muted' }, 'Jedna linia = jedno ogłoszenie (do 10, po 200 znaków). Link dodaj po znaku „ | ”, tylko https://.'),
        field('Ogłoszenia', announcements));

      const form = Admin.el('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (!readOnly) save(); } },
        Admin.el('div', { class: 'grid two' }, turniej, struktura, czas, zapisy, ogloszenia),
        readOnly ? null : Admin.el('div', { class: 'set-save' }, saveBtn));

      Admin.clear(container);
      if (readOnlyBox) container.appendChild(readOnlyBox);
      container.appendChild(form);
      checkStructure();
    },
  });
})();
