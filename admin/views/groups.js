/**
 * admin/views/groups.js — widok „Grupy”: przypisanie drużyn do miejsc w grupach, boiska grup, lista boisk, drużyny bez grupy.
 * Kontrakt: admin/contract.md. DOM budowany wyłącznie przez Admin.el (bez innerHTML).
 */
(function () {
  'use strict';

  const MAX_PITCHES = 8;

  Admin.register('groups', {
    async render(container, ctx) {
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
          Admin.fail(e);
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
          Admin.fail(e);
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

      function groupCard(g) {
        const size = Number(g.size) || 0;
        const slotByNo = new Map((g.slots || []).map((s) => [s.slotNo, s]));
        const fields = [];
        for (let n = 1; n <= size; n++) {
          const slot = slotByNo.get(n);
          const current = slot && slot.teamId != null ? slot.teamId : null;
          const sel = Admin.el('select', { disabled: locked }, teamOptions(current));
          sel.value = current != null ? String(current) : '';
          sel.addEventListener('change', () => saveSlot(g, n, sel));
          fields.push(Admin.el('label', { class: 'field' }, Admin.el('span', null, `Miejsce ${n}`), sel));
        }

        const pitchId = g.pitchId != null ? g.pitchId : groupPitch[g.id];
        const pitchSel = Admin.el('select', { disabled: locked },
          [Admin.el('option', { value: '' }, '— wybierz boisko —')]
            .concat(pitches.map((p) => Admin.el('option', { value: String(p.id) }, p.name))));
        pitchSel.value = pitchId != null ? String(pitchId) : '';
        pitchSel.addEventListener('change', () => savePitch(g, pitchSel));

        return Admin.el('div', { class: 'card' },
          Admin.el('h3', null, `Grupa ${g.name}`),
          fields,
          Admin.el('label', { class: 'field' }, Admin.el('span', null, 'Boisko'), pitchSel));
      }

      // ── boiska ───────────────────────────────────────────────────────
      function pitchesCard() {
        const names = pitches.map((p) => p.name);
        const list = Admin.el('div');
        const addBtn = Admin.el('button', { type: 'button', class: 'btn' }, '+ boisko');
        const saveBtn = Admin.el('button', { type: 'button', class: 'btn primary' }, 'Zapisz boiska');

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
              onclick: () => { names.splice(i, 1); draw(); },
            }, '✕');
            list.appendChild(Admin.el('div', { class: 'inline' },
              Admin.el('label', { class: 'field' }, Admin.el('span', null, `Boisko ${i + 1}`), input),
              del));
          });
          addBtn.disabled = locked || names.length >= MAX_PITCHES;
          saveBtn.disabled = locked;
        };

        addBtn.addEventListener('click', () => {
          if (names.length >= MAX_PITCHES) { Admin.toast(`Maksymalnie ${MAX_PITCHES} boisk`, 'error'); return; }
          names.push(`Boisko ${names.length + 1}`);
          draw();
        });

        saveBtn.addEventListener('click', () => Admin.busy(saveBtn, async () => {
          const clean = names.map((s) => String(s).trim());
          if (clean.length === 0) { Admin.toast('Dodaj co najmniej jedno boisko', 'error'); return; }
          if (clean.some((s) => !s)) { Admin.toast('Każde boisko musi mieć nazwę', 'error'); return; }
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
          Admin.el('div', { class: 'row' }, addBtn, saveBtn));
      }

      // ── drużyny bez grupy ────────────────────────────────────────────
      function unassignedCard() {
        return Admin.el('div', { class: 'card' },
          Admin.el('h3', null, 'Bez grupy'),
          sortedUnassigned.length
            ? Admin.el('ul', null, sortedUnassigned.map((t) => Admin.el('li', null, t.name || nameOf(t.id))))
            : Admin.el('p', { class: 'muted' }, 'Wszystkie drużyny są przypisane do miejsc.'));
      }

      // ── układ ────────────────────────────────────────────────────────
      if (scheduleDone) {
        container.appendChild(Admin.el('div', { class: 'card' },
          Admin.el('p', null, 'Terminarz jest już wygenerowany — grupy i boiska są zablokowane.')));
      }
      if (ctx.readOnly) {
        container.appendChild(Admin.el('div', { class: 'card' },
          Admin.el('p', { class: 'muted' }, 'Turniej jest zarchiwizowany — tylko odczyt.')));
      }

      const grid = Admin.el('div', { class: 'grid two' });
      for (const g of groups) grid.appendChild(groupCard(g));
      grid.appendChild(pitchesCard());
      grid.appendChild(unassignedCard());
      if (groups.length === 0) container.appendChild(Admin.el('p', { class: 'muted' }, 'Brak grup w tym turnieju.'));
      container.appendChild(grid);
    },
  });
})();
