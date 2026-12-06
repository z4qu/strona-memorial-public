/**
 * admin/views/groups.js — widok „Grupy”: karty grup z miejscami (wybór drużyny), karta boisk
 * (nazwy boisk i przydział grup do boisk), karta drużyn nieprzypisanych.
 * Kontrakt: admin/contract.md. DOM budowany wyłącznie przez Admin.el (bez innerHTML).
 */
(function () {
  'use strict';

  const MAX_PITCHES = 8;

  // Błąd z ostatniego zapisu slotu/boiska: widok odświeża się po błędzie, więc komunikat
  // pokazujemy jako .error na początku widoku przy następnym renderze.
  let pendingError = '';

  Admin.register('groups', {
    async render(container, ctx) {
      const shownError = pendingError;
      pendingError = '';

      const base = `/admin/tournaments/${ctx.tid}`;
      const [data, teamsRes] = await Promise.all([
        Admin.api('GET', `${base}/groups`),
        Admin.api('GET', `${base}/teams?roster=1`),
      ]);

      const groups = data.groups || [];
      const unassigned = data.unassigned || [];
      const pitches = data.pitches || [];
      const groupPitch = data.groupPitch || {};

      // Nazwy drużyn: API grup nie zwraca nazwy drużyny przypisanej do miejsca, więc bierzemy je z listy drużyn.
      const teamNames = new Map();
      for (const t of (teamsRes && teamsRes.teams) || []) teamNames.set(t.id, t.name);
      for (const t of unassigned) if (!teamNames.has(t.id)) teamNames.set(t.id, t.name);
      const nameOf = (id) => teamNames.get(id) || `Drużyna #${id}`;

      const schedule = ctx.checklist && ctx.checklist.schedule;
      const scheduleDone = !!(schedule && schedule.done);
      const locked = scheduleDone || !!ctx.readOnly;
      const refresh = () => ctx.refresh();

      const sortedUnassigned = unassigned
        .slice()
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pl'));

      // ── zapis miejsca w grupie ───────────────────────────────────────
      async function saveSlot(g, slotNo, sel) {
        try {
          await Admin.api('POST', `${base}/groups/slots`, {
            groupId: g.id,
            slotNo,
            teamId: sel.value ? Number(sel.value) : null,
          });
          refresh();
        } catch (e) {
          console.error(e);
          pendingError = Admin.errorText(e);
          refresh();
        }
      }

      // ── zapis boiska grupy ───────────────────────────────────────────
      async function savePitch(g, sel) {
        if (!sel.value) return;
        try {
          await Admin.api('PUT', `/admin/groups/${g.id}/pitch`, { pitchId: Number(sel.value) });
          refresh();
        } catch (e) {
          console.error(e);
          pendingError = Admin.errorText(e);
          refresh();
        }
      }

      function teamOptions(current) {
        const opts = [Admin.el('option', { value: '' }, '— wybierz drużynę —')];
        const seen = new Set();
        const add = (id) => {
          if (id == null || seen.has(id)) return;
          seen.add(id);
          opts.push(Admin.el('option', { value: String(id) }, nameOf(id)));
        };
        add(current);
        for (const t of sortedUnassigned) add(t.id);
        return opts;
      }

      // ── karta grupy: miejsca A1, A2… ─────────────────────────────────
      function groupCard(g) {
        const size = Number(g.size) || 0;
        const slotByNo = new Map((g.slots || []).map((s) => [s.slotNo, s]));
        let filled = 0;
        const fields = [];
        for (let n = 1; n <= size; n++) {
          const slot = slotByNo.get(n);
          const current = slot && slot.teamId != null ? slot.teamId : null;
          if (current != null) filled++;
          const sel = Admin.el('select', { disabled: locked }, teamOptions(current));
          sel.value = current != null ? String(current) : '';
          sel.addEventListener('change', () => saveSlot(g, n, sel));
          fields.push(Admin.el('label', { class: 'field' },
            Admin.el('span', null, `Miejsce ${g.name}${n}`), sel));
        }

        return Admin.el('div', { class: 'card' },
          Admin.el('h3', null, `Grupa ${g.name}`),
          Admin.el('p', { class: 'summary' }, `Obsadzone miejsca: ${filled} z ${size}`),
          fields);
      }

      // ── przydział boisk do grup (na karcie boisk) ────────────────────
      function groupPitchField(g) {
        const pitchId = g.pitchId != null ? g.pitchId : groupPitch[g.id];
        const pitchSel = Admin.el('select', { disabled: locked },
          [Admin.el('option', { value: '' }, '— wybierz boisko —')]
            .concat(pitches.map((p) => Admin.el('option', { value: String(p.id) }, p.name))));
        pitchSel.value = pitchId != null ? String(pitchId) : '';
        pitchSel.addEventListener('change', () => savePitch(g, pitchSel));
        return Admin.el('label', { class: 'field' }, Admin.el('span', null, `Grupa ${g.name}`), pitchSel);
      }

      // ── boiska: nazwy + przydział grup ───────────────────────────────
      function pitchesCard() {
        const names = pitches.map((p) => p.name);
        const list = Admin.el('div');
        const err = Admin.el('p', { class: 'error', role: 'alert' });
        const addBtn = Admin.el('button', { type: 'button', class: 'btn' }, '+ boisko');
        const saveBtn = Admin.el('button', { type: 'button', class: 'btn primary' }, 'Zapisz boiska');
        const setErr = (msg) => { err.textContent = msg || ''; };

        const draw = () => {
          Admin.clear(list);
          names.forEach((name, i) => {
            const input = Admin.el('input', {
              type: 'text',
              maxlength: 40,
              value: name,
              disabled: locked,
              oninput: (e) => { names[i] = e.target.value; },
            });
            const del = Admin.el('button', {
              type: 'button',
              class: 'btn small ghost',
              'aria-label': `Usuń boisko ${i + 1}`,
              disabled: locked,
              onclick: () => { names.splice(i, 1); setErr(''); draw(); },
            }, '✕');
            list.appendChild(Admin.el('div', { class: 'inline' },
              Admin.el('label', { class: 'field', style: 'flex:1' }, Admin.el('span', null, `Boisko ${i + 1}`), input),
              del));
          });
          addBtn.disabled = locked || names.length >= MAX_PITCHES;
          saveBtn.disabled = locked;
        };

        addBtn.addEventListener('click', () => {
          if (names.length >= MAX_PITCHES) { setErr(`Maksymalnie ${MAX_PITCHES} boisk`); return; }
          setErr('');
          names.push(`Boisko ${names.length + 1}`);
          draw();
        });

        saveBtn.addEventListener('click', () => Admin.busy(saveBtn, async () => {
          const clean = names.map((s) => String(s).trim());
          if (clean.length === 0) { setErr('Dodaj co najmniej jedno boisko'); return; }
          if (clean.some((s) => !s)) { setErr('Każde boisko musi mieć nazwę'); return; }
          setErr('');
          const ok = await Admin.confirm(
            'Po zmianie boisk trzeba ponownie wybrać boiska dla grup. Zapisać zmiany?',
            { okLabel: 'Zapisz' });
          if (!ok) return;
          await Admin.api('PUT', `${base}/pitches`, { names: clean });
          Admin.toast('Zapisano boiska', 'ok');
          refresh();
        }));

        draw();
        return Admin.el('div', { class: 'card' },
          Admin.el('h3', null, 'Boiska'),
          list,
          err,
          Admin.el('div', { class: 'row' }, addBtn, saveBtn),
          Admin.el('p', { class: 'summary', style: 'margin:var(--space-3) 0 var(--space-2)' },
            Admin.el('strong', null, 'Przydział grup do boisk')),
          pitches.length ? null : Admin.el('p', { class: 'muted' }, 'Najpierw zapisz listę boisk.'),
          groups.map(groupPitchField));
      }

      // ── drużyny bez grupy ────────────────────────────────────────────
      function unassignedCard() {
        return Admin.el('div', { class: 'card' },
          Admin.el('h3', null, 'Nieprzypisane'),
          sortedUnassigned.length
            ? [
              Admin.el('p', { class: 'summary' }, `Drużyn bez miejsca w grupie: ${sortedUnassigned.length}`),
              Admin.el('div', { class: 'inline', style: 'flex-wrap:wrap' },
                sortedUnassigned.map((t) => Admin.el('span', { class: 'badge accent' }, t.name || nameOf(t.id)))),
            ]
            : Admin.el('p', { class: 'muted' }, 'Wszystkie drużyny są przypisane do miejsc.'));
      }

      // ── układ ────────────────────────────────────────────────────────
      if (shownError) {
        container.appendChild(Admin.el('p', { class: 'error', role: 'alert' }, shownError));
      }
      if (scheduleDone) {
        container.appendChild(Admin.el('div', { class: 'card' },
          Admin.el('p', null, 'Terminarz jest już wygenerowany — grupy i boiska są zablokowane.')));
      }
      if (ctx.readOnly) {
        container.appendChild(Admin.el('div', { class: 'card' },
          Admin.el('p', { class: 'muted' }, 'Turniej jest zarchiwizowany — tylko odczyt.')));
      }

      if (groups.length === 0) {
        container.appendChild(Admin.el('p', { class: 'muted' }, 'Brak grup w tym turnieju.'));
      } else {
        container.appendChild(Admin.el('div', { class: 'grid three' }, groups.map(groupCard)));
      }
      container.appendChild(Admin.el('div', { class: 'grid two' }, pitchesCard(), unassignedCard()));
    },
  });
})();
