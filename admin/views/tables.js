/**
 * admin/views/tables.js — widok „Tabele i strzelcy”: tabele grup, rozstrzyganie remisów
 * (PUT /admin/groups/:gid/override) i król strzelców. Kontrakt: admin/contract.md.
 */
(function () {
  'use strict';
  const Admin = window.Admin;
  const STAGE_COLS = [
    ['GROUP', 'Grupa'], ['R16', '1/8'], ['QF', '1/4'], ['SF', '1/2'], ['THIRD', '3. miejsce'], ['FINAL', 'Finał'],
  ];

  function card(title, ...children) {
    return Admin.el('section', { class: 'card' }, Admin.el('h3', null, title), children);
  }

  function fmtGd(gd) {
    const n = Number(gd) || 0;
    return n > 0 ? `+${n}` : String(n);
  }

  function standingsTable(rows) {
    const head = ['Poz.', 'Drużyna', 'M', 'Z', 'R', 'P', 'Bramki', 'Bilans', 'Pkt'];
    return Admin.el('div', { class: 'table-wrap' }, Admin.el('table', { class: 't' },
      Admin.el('thead', null, Admin.el('tr', null, head.map((h, i) => Admin.el('th', { class: i === 0 || i >= 2 ? 'num' : null, scope: 'col' }, h)))),
      Admin.el('tbody', null, rows.map((r) => Admin.el('tr', null,
        Admin.el('td', { class: 'num' }, r.position),
        Admin.el('td', null, r.teamName, r.tied ? [' ', Admin.el('span', { class: 'badge warn' }, 'remis')] : null),
        Admin.el('td', { class: 'num' }, r.played),
        Admin.el('td', { class: 'num' }, r.wins),
        Admin.el('td', { class: 'num' }, r.draws),
        Admin.el('td', { class: 'num' }, r.losses),
        Admin.el('td', { class: 'num' }, `${r.gf}:${r.ga}`),
        Admin.el('td', { class: 'num' }, fmtGd(r.gd)),
        Admin.el('td', { class: 'num' }, r.points),
      )))));
  }

  /** Blok „Remis do rozstrzygnięcia”: lokalna kolejność zbiorów + powód + zapis. */
  function decisionBlock(g, ctx) {
    const orders = g.needsDecision.map((set) => set.map((t) => ({ teamId: t.teamId, teamName: t.teamName })));
    const reasonInput = Admin.el('input', { type: 'text', maxlength: 300, disabled: !!ctx.readOnly });
    const saveBtn = Admin.el('button', { type: 'button', class: 'btn primary', disabled: !!ctx.readOnly }, 'Zapisz kolejność');
    const listBox = Admin.el('div');

    function move(si, i, delta) {
      const order = orders[si];
      const j = i + delta;
      if (j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      draw();
    }

    function draw() {
      Admin.clear(listBox);
      orders.forEach((order, si) => {
        listBox.appendChild(Admin.el('p', { class: 'muted' }, `Zbiór ${si + 1}: drużyny o równym dorobku`));
        listBox.appendChild(Admin.el('ol', null, order.map((t, i) => Admin.el('li', { class: 'row' },
          Admin.el('span', { class: 'spacer' }, t.teamName),
          Admin.el('button', {
            type: 'button', class: 'btn small', 'aria-label': `Przesuń w górę: ${t.teamName}`,
            disabled: !!ctx.readOnly || i === 0, onclick: () => move(si, i, -1),
          }, '↑'),
          Admin.el('button', {
            type: 'button', class: 'btn small', 'aria-label': `Przesuń w dół: ${t.teamName}`,
            disabled: !!ctx.readOnly || i === order.length - 1, onclick: () => move(si, i, 1),
          }, '↓')))));
      });
    }

    saveBtn.addEventListener('click', () => Admin.busy(saveBtn, async () => {
      const body = { orders: orders.map((o) => o.map((t) => t.teamId)) };
      const reason = reasonInput.value.trim();
      if (reason) body.reason = reason;
      try {
        await Admin.api('PUT', `/admin/groups/${g.groupId}/override`, body);
        Admin.toast('Zapisano kolejność');
        ctx.refresh();
      } catch (e) {
        Admin.fail(e);
        if (e.status === 409) ctx.refresh();
      }
    }));

    draw();
    return Admin.el('div', { class: 'decision' },
      Admin.el('h4', null, 'Remis do rozstrzygnięcia'),
      listBox,
      Admin.el('label', { class: 'field' }, Admin.el('span', null, 'Powód'), reasonInput),
      Admin.el('div', { class: 'row end' }, saveBtn));
  }

  function groupCard(g, ctx) {
    const children = [standingsTable(g.rows || [])];
    if (Array.isArray(g.needsDecision) && g.needsDecision.length) children.push(decisionBlock(g, ctx));
    return card(`Grupa ${g.name}`, children);
  }

  function scorersCard(scorers) {
    const list = scorers
      .filter((s) => (Number(s.total) || 0) > 0)
      .sort((a, b) => (b.total - a.total) || String(a.name || '').localeCompare(String(b.name || '')));
    if (!list.length) return card('Król strzelców', Admin.el('p', { class: 'muted' }, 'Brak bramek zawodników'));

    const stageOf = (s, k) => Number(s.byStage && s.byStage[k]) || 0;
    const cols = STAGE_COLS.filter(([k]) => list.some((s) => stageOf(s, k) > 0));
    const head = [Admin.el('th', { class: 'num', scope: 'col' }, 'Lp.'), Admin.el('th', { scope: 'col' }, 'Imię i nazwisko'),
      Admin.el('th', { scope: 'col' }, 'Drużyna'),
      ...cols.map(([, label]) => Admin.el('th', { class: 'num', scope: 'col' }, label)),
      Admin.el('th', { class: 'num', scope: 'col' }, 'Σ')];
    const rows = list.map((s) => {
      const rank = list.filter((o) => o.total > s.total).length + 1;
      return Admin.el('tr', null,
        Admin.el('td', { class: 'num' }, rank),
        Admin.el('td', null, s.name || ''),
        Admin.el('td', null, s.teamName || ''),
        ...cols.map(([k]) => Admin.el('td', { class: 'num' }, stageOf(s, k))),
        Admin.el('td', { class: 'num' }, s.total));
    });
    return card('Król strzelców', Admin.el('div', { class: 'table-wrap' },
      Admin.el('table', { class: 't' }, Admin.el('thead', null, Admin.el('tr', null, head)), Admin.el('tbody', null, rows))));
  }

  Admin.register('tables', {
    async render(container, ctx) {
      let groups;
      let scorers;
      try {
        const [standings, scorersRes] = await Promise.all([
          Admin.api('GET', `/admin/tournaments/${ctx.tid}/standings`),
          Admin.api('GET', `/admin/tournaments/${ctx.tid}/scorers`),
        ]);
        groups = Array.isArray(standings.groups) ? standings.groups : [];
        scorers = Array.isArray(scorersRes.scorers) ? scorersRes.scorers : [];
      } catch (e) {
        if (e.status === 401) return;
        Admin.fail(e);
        container.appendChild(Admin.el('p', { class: 'error', role: 'alert' }, Admin.errorText(e)));
        return;
      }

      if (!groups.length) container.appendChild(Admin.el('p', { class: 'muted' }, 'Brak grup w turnieju.'));
      for (const g of groups) container.appendChild(groupCard(g, ctx));
      container.appendChild(scorersCard(scorers));
    },
  });
})();
