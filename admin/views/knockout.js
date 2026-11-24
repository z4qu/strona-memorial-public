/**
 * admin/views/knockout.js — widok „Faza pucharowa”: edytor par pierwszej rundy (1#, 2#, …),
 * podgląd drabinki z walidacją (preview), zatwierdzenie (confirm) i tabela meczów pucharowych.
 * Kontrakt: admin/contract.md. DOM budowany wyłącznie przez Admin.el (bez innerHTML).
 */
(function () {
  'use strict';

  /** Źródło meczu po polsku: W:QF1 → „zw. QF1”, L:SF1 → „przegr. SF1”, nazwa drużyny bez zmian. */
  function srcLabel(src) {
    if (src == null || src === '') return '—';
    const s = String(src);
    if (s.indexOf('W:') === 0) return 'zw. ' + s.slice(2);
    if (s.indexOf('L:') === 0) return 'przegr. ' + s.slice(2);
    return s;
  }

  /** Kod meczu w drabince: QF1, SF2, R16-1; mecz o 3. miejsce i finał — sam etap. */
  function bracketCode(b) {
    if (b.stage === 'THIRD' || b.stage === 'FINAL') return b.stage;
    const sep = /\d$/.test(b.stage) ? '-' : '';
    return b.stage + sep + b.pairNo;
  }

  Admin.register('knockout', {
    async render(container, ctx) {
      const base = `/admin/tournaments/${ctx.tid}/knockout`;
      const data = await Admin.api('GET', base);

      const settings = (ctx.tournament && ctx.tournament.settings) || {};
      const koSize = Math.floor(Number(settings.koSize)) || 0;
      const pairCount = Math.floor(koSize / 2);
      const qualified = data.qualified || [];
      const matches = data.matches || [];
      const schedule = ctx.checklist && ctx.checklist.schedule;
      const scheduleDone = !!(schedule && schedule.done);
      const readOnly = !!ctx.readOnly;

      if (pairCount < 1) {
        container.appendChild(Admin.el('div', { class: 'card' },
          Admin.el('p', { class: 'error' }, 'Brak ustawionego rozmiaru fazy pucharowej (koSize) w ustawieniach turnieju.')));
        return;
      }

      if (!scheduleDone) {
        container.appendChild(Admin.el('div', { class: 'card' },
          Admin.el('p', null, 'Najpierw wygeneruj terminarz fazy grupowej (zakładka Terminarz).')));
      }
      if (readOnly) {
        container.appendChild(Admin.el('div', { class: 'card' },
          Admin.el('p', { class: 'muted' }, 'Turniej jest zarchiwizowany — tylko odczyt.')));
      }

      // ── stan edytora ─────────────────────────────────────────────────
      const cur = [];
      for (let i = 0; i < pairCount; i++) {
        const p = (data.pairs && data.pairs[i]) || [];
        cur.push([p[0] || '', p[1] || '']);
      }
      const complete = () => cur.every((pair) => pair[0] && pair[1]);
      const pairsPayload = () => cur.map((pair) => [pair[0], pair[1]]);

      function buildOptions(value) {
        const codes = qualified.slice();
        if (value && codes.indexOf(value) < 0) codes.push(value);
        return [Admin.el('option', { value: '' }, '— wybierz miejsce —')]
          .concat(codes.map((c) => Admin.el('option', { value: c }, c)));
      }

      const startInput = Admin.el('input', { type: 'datetime-local', name: 'startAt', disabled: readOnly });
      const confirmBtn = Admin.el('button', { type: 'button', class: 'btn primary', disabled: true }, 'Zatwierdź drabinkę');

      const editorRows = cur.map((pair, i) => {
        const field = (k) => {
          const sel = Admin.el('select', { disabled: readOnly }, buildOptions(pair[k]));
          sel.value = pair[k];
          sel.addEventListener('change', () => { cur[i][k] = sel.value; runPreview(); });
          return Admin.el('label', { class: 'field' }, Admin.el('span', null, `Strona ${k + 1}`), sel);
        };
        return Admin.el('div', { class: 'row' },
          Admin.el('span', { class: 'badge accent' }, `${i + 1}#`),
          field(0),
          Admin.el('span', { class: 'muted' }, '–'),
          field(1));
      });

      // ── podgląd (preview) ────────────────────────────────────────────
      const previewBox = Admin.el('div');
      let seq = 0;
      let lastOk = false;
      const updateConfirm = () => { confirmBtn.disabled = !(lastOk && !readOnly && scheduleDone); };

      function renderPreview(p) {
        Admin.clear(previewBox);

        if (p.ok) previewBox.appendChild(Admin.el('p', null, Admin.el('span', { class: 'badge ok' }, 'Drabinka poprawna')));

        if (Array.isArray(p.errors) && p.errors.length) {
          previewBox.appendChild(Admin.el('div', { class: 'error', role: 'alert' },
            Admin.el('strong', null, 'Błędy:'),
            Admin.el('ul', null, p.errors.map((e) => Admin.el('li', null, String(e))))));
        }

        if (Array.isArray(p.warnings)) {
          for (const w of p.warnings) {
            previewBox.appendChild(Admin.el('p', null, Admin.el('span', { class: 'badge warn' }, 'Ostrzeżenie'), ' ', String(w)));
          }
        }

        const sg = p.sameGroup;
        if (sg && sg.earliest) {
          previewBox.appendChild(Admin.el('p', null,
            `Drużyny z jednej grupy mogą się spotkać najwcześniej w: ${Admin.stageLabel(sg.earliest)}`));
        }
        if (sg && Array.isArray(sg.meetings) && sg.meetings.length) {
          previewBox.appendChild(Admin.el('ul', null, sg.meetings.map((m) =>
            Admin.el('li', null, `${m.a} i ${m.b} → ${Admin.stageLabel(m.stage)}`))));
        }

        if (Array.isArray(p.bracket) && p.bracket.length) {
          // drzewo ASCII jak w docs/19-drabinka-2027.md (pary pierwszej rundy z podglądu serwera)
          const firstStage = p.bracket[0].stage;
          const firstRound = p.bracket.filter((b) => b.stage === firstStage).sort((x, y) => x.pairNo - y.pairNo);
          const tree = window.BracketAscii
            ? window.BracketAscii(firstRound.map((b) => [b.src1, b.src2]), { thirdPlace: p.bracket.some((b) => b.stage === 'THIRD') })
            : '';
          previewBox.appendChild(Admin.el('div', { class: 'bracket', text: tree || 'Podgląd drabinki niedostępny.' }));
        }
      }

      async function runPreview() {
        const my = ++seq;
        lastOk = false;
        updateConfirm();
        Admin.clear(previewBox);
        if (!complete()) {
          previewBox.appendChild(Admin.el('p', { class: 'muted' }, 'Uzupełnij wszystkie miejsca, aby zobaczyć podgląd.'));
          return;
        }
        try {
          const p = await Admin.api('POST', `${base}/preview`, { pairs: pairsPayload() });
          if (my !== seq) return; // odpowiedź starsza niż ostatnia zmiana
          renderPreview(p);
          lastOk = !!p.ok;
          updateConfirm();
        } catch (e) {
          if (my !== seq) return;
          Admin.fail(e);
        }
      }

      // ── zatwierdzenie ────────────────────────────────────────────────
      async function confirmBracket() {
        const body = { pairs: pairsPayload() };
        if (startInput.value) body.startAt = startInput.value;
        const r = await Admin.api('POST', `${base}/confirm`, body);
        const warnings = (r && Array.isArray(r.warnings)) ? r.warnings : [];
        Admin.toast(warnings.length
          ? `Drabinka zatwierdzona — ${warnings.map(String).join('; ')}`
          : 'Drabinka zatwierdzona', 'ok');
        Admin.navigate('schedule');
      }
      confirmBtn.addEventListener('click', () => Admin.busy(confirmBtn, confirmBracket));

      // ── układ ────────────────────────────────────────────────────────
      const editor = Admin.el('div', { class: 'card' },
        Admin.el('h3', null, 'Pary pierwszej rundy'),
        Admin.el('p', { class: 'muted' }, 'Wpisz miejsca z grup (np. A1, B4). Pary numerowane 1#, 2#, … łączą się w dalszą drabinkę.'),
        editorRows,
        Admin.el('label', { class: 'field' }, Admin.el('span', null, 'Początek fazy pucharowej'), startInput),
        Admin.el('p', { class: 'muted' }, 'Puste = automatycznie po fazie grupowej.'),
        Admin.el('div', { class: 'row end' }, confirmBtn));

      const preview = Admin.el('div', { class: 'card' },
        Admin.el('h3', null, 'Podgląd drabinki'),
        previewBox);

      const matchesCard = Admin.el('div', { class: 'card' },
        Admin.el('h3', null, 'Mecze fazy pucharowej'),
        matchesTable(matches));

      container.appendChild(editor);
      container.appendChild(preview);
      container.appendChild(matchesCard);

      await runPreview();
    },
  });

  function matchesTable(matches) {
    if (!matches.length) return Admin.el('p', { class: 'muted' }, 'Brak meczów fazy pucharowej.');
    const heads = ['Etap', 'Kod', 'Drużyna 1', 'Drużyna 2', 'Godzina', 'Zatwierdzenie'];
    return Admin.el('div', { class: 'table-wrap' },
      Admin.el('table', { class: 't' },
        Admin.el('thead', null, Admin.el('tr', null, heads.map((h) => Admin.el('th', null, h)))),
        Admin.el('tbody', null, matches.map((m) => Admin.el('tr', null,
          Admin.el('td', null, Admin.stageLabel(m.stage)),
          Admin.el('td', null, m.code || ''),
          Admin.el('td', null, m.team1Name || srcLabel(m.src1)),
          Admin.el('td', null, m.team2Name || srcLabel(m.src2)),
          Admin.el('td', null, Admin.fmtTime(m.start)),
          Admin.el('td', null, m.approved ? '✅' : '⏳'))))));
  }
})();
