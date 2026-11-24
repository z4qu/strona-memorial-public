/**
 * t27-teams.js — lista zgłoszonych drużyn turnieju 2027 w kontenerze #t27-teams:
 * lista główna (numerowana wg listNo), lista rezerwowa (gdy są takie drużyny) i liczniki.
 * Wyświetlane są wyłącznie pola listNo, name, registeredAt, isReserve. Dane tylko przez T27.el.
 */
(function () {
  'use strict';
  const T27 = window.T27;
  if (!T27) return;

  T27.addStyle('t27-teams', `
.t27-teams-card { padding: 1rem; }
.t27-teams-title { font-size: 1.15rem; margin: 0 0 .7rem; }
.t27-teams-count { margin: 0 0 .6rem; font-size: .9rem; color: var(--muted, #94a3b8); }
.t27-teams-sub { font-size: 1rem; margin: 1.1rem 0 .5rem; }
.t27-teams-list { list-style: decimal; padding-left: 2.2rem; margin: 0; }
.t27-team { display: flex; justify-content: space-between; align-items: baseline; gap: .75rem; padding: .4rem 0; border-bottom: 1px solid var(--border, #475569); }
.t27-team:last-child { border-bottom: 0; }
.t27-team-name { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
.t27-team-date { flex-shrink: 0; font-size: .78rem; color: var(--muted, #94a3b8); white-space: nowrap; }
.t27-empty { color: var(--muted, #94a3b8); padding: .5rem 0; }
`);

  const byListNo = (a, b) => Number(a.listNo) - Number(b.listNo);

  function teamRow(t) {
    return T27.el('li', { class: 't27-team', value: t.listNo },
      T27.el('span', { class: 't27-team-name', text: t.name }),
      T27.el('span', { class: 't27-team-date', text: T27.fmtDate(t.registeredAt) })
    );
  }

  function teamList(teams) {
    // Atrybut value na <li> utrzymuje numerację wg listNo (także na liście rezerwowej).
    return T27.el('ol', { class: 't27-teams-list' }, teams.map(teamRow));
  }

  function render(teams) {
    const host = document.getElementById('t27-teams');
    if (!host) return;

    const list = Array.isArray(teams) ? teams : [];
    const main = list.filter((t) => !t.isReserve).sort(byListNo);
    const reserve = list.filter((t) => t.isReserve).sort(byListNo);

    const children = [T27.el('h2', { class: 't27-teams-title', text: '👥 Drużyny' })];

    if (!list.length) {
      children.push(T27.el('p', { class: 't27-empty', text: 'Zapisy drużyn trwają — lista pojawi się wkrótce.' }));
    } else {
      children.push(T27.el('p', { class: 't27-teams-count', text: `Zgłoszone drużyny: ${main.length}` }));
      if (main.length) children.push(teamList(main));

      if (reserve.length) {
        children.push(
          T27.el('h3', { class: 't27-teams-sub', text: `Lista rezerwowa: ${reserve.length}` }),
          teamList(reserve)
        );
      }
    }

    T27.clear(host);
    host.appendChild(T27.el('div', { class: 't27-card t27-teams-card' }, children));
  }

  T27.onTeams(render);
})();
