/**
 * admin/views/result-modal.js — okno wpisywania wyniku i strzelców: Admin.openResultModal(matchId, onDone).
 * Reguła zgodności (docs/20-panel-admina-2027.md): wynik drużyny = bramki jej zawodników + samobójcze przeciwnika.
 * Dane z serwera wstawiane wyłącznie przez Admin.el (textContent). Kontrakt: admin/contract.md.
 */
(function () {
  'use strict';

  const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
  const sumOf = (list) => (list || []).reduce((s, x) => s + num(x), 0);
  const bramekWord = (n) => (n === 1 ? 'bramki' : 'bramek');

  /**
   * Czysta funkcja zgodności. Wejście: { goals1, goals2, players1:[liczby], players2:[liczby], own1, own2 }.
   * diff = wynik − (suma bramek zawodników + samobójcze przeciwnika). Zgodność = diff 0.
   */
  function computeCheck(input) {
    const diff1 = num(input.goals1) - (sumOf(input.players1) + num(input.own2));
    const diff2 = num(input.goals2) - (sumOf(input.players2) + num(input.own1));
    return { ok1: diff1 === 0, ok2: diff2 === 0, diff1, diff2 };
  }
  Admin._resultCheck = computeCheck;

  function setStatus(el, diff) {
    if (diff === 0) { el.className = 'badge ok'; el.textContent = '✓ zgadza się'; }
    else if (diff > 0) { el.className = 'badge err'; el.textContent = `Brakuje ${diff} ${bramekWord(diff)}`; }
    else { el.className = 'badge err'; el.textContent = `Za dużo: ${-diff}`; }
  }

  Admin.openResultModal = async function (matchId, onDone) {
    let data;
    try {
      data = await Admin.api('GET', `/admin/matches/${matchId}/result`);
    } catch (e) {
      Admin.fail(e);
      return;
    }

    const m = data.match || {};
    const team = { 1: data.team1 || {}, 2: data.team2 || {} };
    const own = data.ownGoals || {};
    const archived = (Admin.state.tournaments.find((t) => t.id === Admin.state.tid) || {}).status === 'ARCHIVED';
    const knockout = m.stage !== 'GROUP';
    const approved = !!m.approved;

    const numInput = (value, label) => Admin.el('input', {
      type: 'number', min: '0', step: '1', inputmode: 'numeric',
      value: String(value), disabled: archived, 'aria-label': label,
    });

    const sidePanel = (n) => {
      const t = team[n];
      const goalsIn = numInput(approved ? (m['goals' + n] ?? '') : '', `Wynik: ${t.name || ''}`);
      const ownIn = numInput(num(own['team' + n]), `Samobójcze: ${t.name || ''}`);
      const status = Admin.el('span', { class: 'badge' }, '');
      const players = (t.players || []).map((p) => ({
        id: p.id, name: p.name, input: numInput(num(p.goals), `Bramki: ${p.name}`),
      }));
      const playerFields = players.length
        ? players.map((pl) => Admin.el('label', { class: 'field' }, Admin.el('span', null, `${pl.name} — bramki`), pl.input))
        : Admin.el('p', { class: 'muted' }, 'Brak zawodników w składzie');
      const node = Admin.el('section', null,
        Admin.el('h3', null, t.name || ''),
        Admin.el('label', { class: 'field' }, Admin.el('span', null, 'Wynik'), goalsIn),
        Admin.el('p', null, status),
        playerFields,
        Admin.el('label', { class: 'field' },
          Admin.el('span', null, 'Samobójcze (bramki zawodników tej drużyny na korzyść przeciwnika)'), ownIn));
      return { node, goalsIn, ownIn, status, players };
    };

    const p1 = sidePanel(1);
    const p2 = sidePanel(2);

    const penIn1 = numInput(approved && m.pen1 != null ? m.pen1 : '', `Karne: ${team[1].name || 'drużyna 1'}`);
    const penIn2 = numInput(approved && m.pen2 != null ? m.pen2 : '', `Karne: ${team[2].name || 'drużyna 2'}`);
    const penBox = Admin.el('div', { class: 'grid two', hidden: true },
      Admin.el('label', { class: 'field' }, Admin.el('span', null, `Rzuty karne — ${team[1].name || 'drużyna 1'}`), penIn1),
      Admin.el('label', { class: 'field' }, Admin.el('span', null, `Rzuty karne — ${team[2].name || 'drużyna 2'}`), penIn2));

    const read = () => ({
      goals1: num(p1.goalsIn.value),
      goals2: num(p2.goalsIn.value),
      players1: p1.players.map((pl) => num(pl.input.value)),
      players2: p2.players.map((pl) => num(pl.input.value)),
      own1: num(p1.ownIn.value),
      own2: num(p2.ownIn.value),
    });

    let acceptBtn = null;
    const update = () => {
      const v = read();
      const c = computeCheck(v);
      setStatus(p1.status, c.diff1);
      setStatus(p2.status, c.diff2);
      const draw = knockout && v.goals1 === v.goals2;
      penBox.hidden = !draw;
      const penProvided = penIn1.value.trim() !== '' && penIn2.value.trim() !== '';
      const penOk = !draw || (penProvided && num(penIn1.value) !== num(penIn2.value));
      if (acceptBtn) acceptBtn.disabled = !(c.ok1 && c.ok2 && penOk);
    };

    const submit = async () => {
      if (approved) {
        const ok = await Admin.confirm('Poprawiasz już zatwierdzony wynik. Kontynuować?');
        if (!ok) return false;
      }
      const v = read();
      const draw = knockout && v.goals1 === v.goals2;
      const body = {
        goals1: v.goals1,
        goals2: v.goals2,
        players1: p1.players.map((pl, i) => ({ playerId: pl.id, goals: v.players1[i] })),
        players2: p2.players.map((pl, i) => ({ playerId: pl.id, goals: v.players2[i] })),
        own1: v.own1,
        own2: v.own2,
        expectedVersion: m.version,
      };
      if (draw) {
        body.pen1 = num(penIn1.value);
        body.pen2 = num(penIn2.value);
      }
      try {
        await Admin.api('POST', `/admin/matches/${matchId}/result`, body);
      } catch (e) {
        Admin.fail(e);
        if (e.status === 409) { if (onDone) onDone(); return undefined; }   // zła wersja: zamknij i odśwież
        return false;                                                       // 400 (niezgodność): zostaw okno
      }
      Admin.toast('Wynik zatwierdzony', 'ok');
      if (onDone) onDone();
      return undefined;
    };

    const subtitle = [m.code, Admin.stageLabel(m.stage), Admin.fmtTime(m.start), m.pitchName].filter(Boolean).join(' · ');
    const body = Admin.el('div', null,
      Admin.el('p', { class: 'muted' }, subtitle),
      Admin.el('div', { class: 'grid two' }, p1.node, p2.node),
      knockout ? penBox : null);
    body.addEventListener('input', update);

    const actions = archived
      ? [{ label: 'Zamknij' }]
      : [
        { label: 'Anuluj' },
        { label: approved ? 'Zapisz korektę' : 'Zatwierdź', primary: true, onClick: submit },
      ];

    const modal = Admin.modal({
      title: `${team[1].name || ''} – ${team[2].name || ''}`,
      body,
      actions,
      wide: true,
    });
    if (!archived) acceptBtn = modal.el.querySelector('.modal-actions .btn.primary');
    update();
  };
})();
