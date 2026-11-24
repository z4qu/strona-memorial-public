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
  const sizesLabel = (sizes) => [...new Set(sizes || [])].join('/');

  /** Liczba całkowita nie mniejsza niż min; w razie błędu rzuca Error z komunikatem po polsku. */
  function readInt(label, raw, min) {
    const txt = String(raw == null ? '' : raw).trim();
    const n = Number(txt);
    if (txt === '' || !Number.isInteger(n) || n < min) {
      throw new Error(`${label}: podaj liczbę całkowitą, co najmniej ${min}`);
    }
    return n;
  }

  const field = (label, input) => Admin.el('label', { class: 'field' }, Admin.el('span', null, label), input);
  const card = (title, ...children) => Admin.el('section', { class: 'card' }, Admin.el('h3', null, title), ...children);
  const grid = (...children) => Admin.el('div', { class: 'form-grid' }, ...children);

  Admin.register('settings', {
    async render(container, ctx) {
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
      const intField = (key) => field(INT_FIELDS[key][0], num(key));

      const named = (key, attrs, value, disabled) => {
        const input = Admin.el('input', Object.assign({ name: key, disabled }, attrs));
        input.value = value == null ? '' : String(value);
        inputs[key] = input;
        return input;
      };

      // faza pucharowa: jedna lista dopasowana do liczby drużyn i grup (wypełnia ją loadPhases)
      const phaseSelect = Admin.el('select', { name: 'phase', disabled: offStruct });
      inputs.phase = phaseSelect;
      let combos = [];

      const third = Admin.el('input', { type: 'checkbox', name: 'thirdPlaceMatch', disabled: offAll });
      third.checked = !!s.thirdPlaceMatch;
      inputs.thirdPlaceMatch = third;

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
          field('Nazwa turnieju', named('name', { type: 'text', maxlength: 120 }, t.name, offAll)),
          field('Rok', named('year', { type: 'number', step: 1, min: 2000, inputmode: 'numeric' }, t.year, offAll)),
          field('Data turnieju', named('eventDate', { type: 'date' }, t.eventDate, offAll)),
          field('Miejsce turnieju', named('location', { type: 'text', maxlength: 120 }, s.location, offAll)),
        ));

      const structHint = structLocked ? Admin.el('p', { class: 'muted' }, LOCK_HINT) : null;
      const struktura = card('Struktura',
        structHint,
        grid(
          intField('teamsCount'),
          intField('groupsCount'),
          field('Faza pucharowa od', phaseSelect),
          intField('pitchCount'),
          Admin.el('label', { class: 'inline' }, third, Admin.el('span', null, 'Mecz o 3. miejsce')),
        ),
        valBox);

      const czas = card('Czas',
        grid(
          field('Godzina startu', startTime),
          intField('matchMinutes'),
          intField('koMatchMinutes'),
          intField('finalMinutes'),
          intField('breakMinutes'),
        ));

      const zapisy = card('Zapisy i składy',
        grid(intField('teamLimit'), intField('maxPlayers')));

      const form = Admin.el('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (!readOnly) save(); } },
        Admin.el('div', { class: 'grid two' }, turniej, struktura, czas, zapisy),
        readOnly ? null : Admin.el('div', { class: 'row end' }, saveBtn));

      Admin.clear(container);
      if (readOnly) container.appendChild(Admin.el('p', { class: 'muted' }, READONLY_NOTE));
      container.appendChild(form);
      checkStructure();
    },
  });
})();
