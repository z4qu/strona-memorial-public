/**
 * admin/views/result-modal.js — okno wpisywania wyniku i strzelców: Admin.openResultModal(matchId, onDone).
 * Reguła zgodności: wynik drużyny = bramki jej zawodników + samobójcze przeciwnika.
 * Układ: podsumowanie „Wynik: X : Y” u góry, pola goli ze stepperami −/+ (przyciski 44 px), strzelcy w wierszach,
 * karne przy remisie w meczu pucharowym, komunikaty niezgodności nad przyciskami (stopka = Admin.modal actions).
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

  // style wspólne dla pól i wierszy
  const BIG = 'flex:0 0 3.4rem;width:3.4rem;min-width:0;min-height:36px;padding:0 4px;text-align:center;font-size:1.1rem;font-weight:800';
  const COMPACT = 'flex:0 0 3rem;width:3rem;min-width:0;min-height:34px;padding:0 4px;text-align:center;font-weight:700';
  const PLAYER_ROW = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px solid var(--border)';
  const LINE = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:6px 0';

  /** Stepper: [−] [pole liczby] [+]. Przyciski 44 px obok pola; zmiana wysyła 'input' (przelicza zgodność). */
  function stepRow(input, label, archived) {
    const bump = (d) => {
      input.value = String(Math.max(0, num(input.value) + d));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const btn = (d) => Admin.el('button', {
      type: 'button', class: 'btn', disabled: archived,
      'aria-label': (d > 0 ? 'Więcej: ' : 'Mniej: ') + label,
      style: 'flex:0 0 34px;width:34px;min-height:34px;padding:0;font-size:1.15rem;font-weight:800;line-height:1',
      onclick: () => bump(d),
    }, d > 0 ? '+' : '−');
    return Admin.el('div', { style: 'display:flex;align-items:center;gap:6px;min-width:0;flex:0 0 auto' },
      btn(-1), input, btn(1));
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

    const numInput = (value, label, style) => Admin.el('input', {
      type: 'number', min: '0', step: '1', inputmode: 'numeric',
      value: String(value), disabled: archived, 'aria-label': label, style: style || null,
    });

    const sidePanel = (n) => {
      const t = team[n];
      const tname = t.name || `drużyna ${n}`;
      const goalsIn = numInput(approved ? (m['goals' + n] ?? '') : '0', `Wynik: ${t.name || ''}`, BIG);
      const ownIn = numInput(num(own['team' + n]), `Samobójcze: ${t.name || ''}`, COMPACT);
      const status = Admin.el('span', { class: 'badge' }, '');
      const players = (t.players || []).map((p) => ({
        id: p.id, name: p.name, input: numInput(num(p.goals), `Bramki: ${p.name}`, COMPACT),
      }));
      const playerRows = players.length
        ? players.map((pl) => Admin.el('div', { style: PLAYER_ROW },
          Admin.el('span', { style: 'flex:1 1 8rem;min-width:0;overflow-wrap:anywhere;font-weight:600' }, pl.name),
          stepRow(pl.input, pl.name, archived)))
        : Admin.el('p', { class: 'muted' }, 'Brak zawodników w składzie');
      const node = Admin.el('section', { class: 'card' },
        Admin.el('h3', null, t.name || ''),
        Admin.el('div', { style: 'padding:0 var(--space-3) var(--space-3)' },
          Admin.el('div', { style: LINE },
            Admin.el('strong', null, 'Gole'),
            Admin.el('span', { style: 'display:flex;align-items:center;gap:8px' }, status, stepRow(goalsIn, `wynik ${tname}`, archived))),
          Admin.el('div', { class: 'muted', style: 'font-size:.78rem;font-weight:600;margin:8px 0 2px' }, 'Strzelcy'),
          playerRows,
          Admin.el('div', { style: LINE },
            Admin.el('span', { class: 'muted', style: 'font-size:.85rem' }, 'Samobójcze (na korzyść przeciwnika)'),
            stepRow(ownIn, `samobójcze ${tname}`, archived))));
      return { node, goalsIn, ownIn, status, players };
    };

    const p1 = sidePanel(1);
    const p2 = sidePanel(2);

    const penIn1 = numInput(approved && m.pen1 != null ? m.pen1 : '', `Karne: ${team[1].name || 'drużyna 1'}`, BIG);
    const penIn2 = numInput(approved && m.pen2 != null ? m.pen2 : '', `Karne: ${team[2].name || 'drużyna 2'}`, BIG);
    const penBox = Admin.el('div', { class: 'card', hidden: true, style: 'border-color:var(--accent2)' },
      Admin.el('h3', null, 'Rzuty karne (remis w meczu pucharowym)'),
      Admin.el('div', { style: 'padding:0 var(--space-3) var(--space-3)' },
        Admin.el('div', { style: LINE },
          Admin.el('span', null, team[1].name || 'Drużyna 1'),
          stepRow(penIn1, `karne ${team[1].name || 'drużyna 1'}`, archived)),
        Admin.el('div', { style: LINE },
          Admin.el('span', null, team[2].name || 'Drużyna 2'),
          stepRow(penIn2, `karne ${team[2].name || 'drużyna 2'}`, archived))));

    // podsumowanie zawsze widoczne u góry (przyklejone; top ustawiamy po otwarciu, pod nagłówkiem okna)
    const scoreEl = Admin.el('div', { style: 'font-size:1.35rem;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums;white-space:nowrap' }, '');
    const hint = Admin.el('div', { style: 'font-size:.78rem;color:var(--accent2);margin-top:2px;line-height:1.2', hidden: true });
    const summary = Admin.el('div', {
      class: 'card',
      style: 'position:sticky;top:0;z-index:3;text-align:center;padding:6px 16px;margin:calc(-1 * var(--space-4)) calc(-1 * var(--gutter)) 10px;border-radius:0;border-width:0 0 1px 0;background:var(--card);box-shadow:0 6px 10px -8px rgba(0,0,0,.6)',
    },
    Admin.el('div', { style: 'display:flex;align-items:center;justify-content:center;gap:12px' },
      Admin.el('span', { style: 'flex:1 1 0;text-align:right;font-weight:600;font-size:.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, team[1].name || ''),
      scoreEl,
      Admin.el('span', { style: 'flex:1 1 0;text-align:left;font-weight:600;font-size:.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, team[2].name || '')),
    hint);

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

      scoreEl.textContent = `${v.goals1} : ${v.goals2}`;
      const reasons = [];
      if (!(c.ok1 && c.ok2)) reasons.push('Bramki zawodników muszą zgadzać się z wynikiem.');
      if (draw && !penProvided) reasons.push('Podaj rzuty karne.');
      else if (draw && !penOk) reasons.push('Rzuty karne nie mogą być remisem.');
      hint.textContent = reasons.join(' ');
      hint.hidden = !reasons.length;

      if (acceptBtn) acceptBtn.disabled = !(c.ok1 && c.ok2 && penOk);
    };

    // komunikaty niezgodności z API (400 → details[]) — lista nad przyciskami
    const errList = Admin.el('ul', { class: 'error', style: 'margin:0;padding-left:1.2rem;line-height:1.5' });
    const errBox = Admin.el('div', { role: 'alert', hidden: true, style: 'margin-top:12px' }, errList);
    const showErrors = (items) => {
      Admin.clear(errList);
      for (const t of items) errList.appendChild(Admin.el('li', null, t));
      errBox.hidden = !items.length;
    };

    const submit = async () => {
      if (approved) {
        const ok = await Admin.confirm('Poprawiasz już zatwierdzony wynik. Kontynuować?');
        if (!ok) return false;
      }
      showErrors([]);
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
        const details = (Array.isArray(e.details) ? e.details : [])
          .map((d) => (typeof d === 'string' ? d : String((d && d.message) || '')))
          .filter(Boolean);
        showErrors(details.length ? details : [e.message || 'Nie udało się zapisać wyniku']);
        return false;                                                       // 400 (niezgodność): zostaw okno
      }
      Admin.toast('Wynik zatwierdzony', 'ok');
      if (onDone) onDone();
      return undefined;
    };

    const subtitle = [m.code, Admin.stageLabel(m.stage), Admin.fmtTime(m.start), m.pitchName].filter(Boolean).join(' · ');
    const body = Admin.el('div', null,
      Admin.el('p', { class: 'muted' }, subtitle),
      summary,
      Admin.el('div', { class: 'grid two' }, p1.node, p2.node),
      knockout ? penBox : null,
      errBox);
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
    const head = modal.el.querySelector('.modal-head');
    // Gdy przewija się sama zawartość okna (laptop), pasek przykleja się do jej górnej krawędzi;
    // gdy przewija się całe okno (telefon), musi się przykleić pod nagłówkiem okna.
    const mbody = modal.el.querySelector('.modal-body');
    const bodyScrolls = mbody && /(auto|scroll)/.test(getComputedStyle(mbody).overflowY);
    summary.style.top = bodyScrolls ? 'calc(-1 * var(--space-4))' : (head ? head.offsetHeight : 0) + 'px';
    if (!archived) acceptBtn = modal.el.querySelector('.modal-actions .btn.primary');
    update();
  };
})();
