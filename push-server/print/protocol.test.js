'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderProtocols, esc } = require('./protocol');

function makeMatch(overrides = {}) {
  return {
    code: 'A-1',
    groupName: 'A',
    date: '2027-06-27',
    start: '2027-06-27T09:00',
    endTime: '09:08',
    pitchName: 'Boisko 1',
    team1: { name: 'Drużyna Alfa', players: ['Jan Kowalski', 'Adam Nowak'] },
    team2: { name: 'Drużyna Beta', players: ['Piotr Zieliński'] },
    ...overrides,
  };
}

function tbodyRowCounts(html) {
  const blocks = [...html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)];
  return blocks.map((b) => (b[1].match(/<tr>/g) || []).length);
}

test('dokument zaczyna się od doctype, ma lang="pl" i charset utf-8', () => {
  const html = renderProtocols({ tournamentName: 'Memoriał 2027', matches: [makeMatch()] });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.match(html, /<html lang="pl">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /@page \{ size: A4; margin: 12mm; \}/);
});

test('jedna sekcja protocol na mecz', () => {
  const html = renderProtocols({
    tournamentName: 'Memoriał 2027',
    matches: [makeMatch(), makeMatch({ code: 'A-2' }), makeMatch({ code: 'A-3' })],
  });
  assert.equal((html.match(/class="protocol"/g) || []).length, 3);
  assert.equal((html.match(/<section class="protocol">/g) || []).length, 3);
});

test('XSS: nazwa drużyny i nazwisko zawodnika są zescapowane', () => {
  const html = renderProtocols({
    tournamentName: '<img src=x onerror=alert(1)>',
    matches: [
      makeMatch({
        team1: { name: '<script>alert(1)</script>', players: ['"onmouseover=alert(1) x'] },
        team2: { name: 'Beta', players: [] },
      }),
    ],
  });
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('"onmouseover='));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&quot;onmouseover=alert(1) x'));
  assert.ok(!html.includes('<img src=x'));
});

test('esc escapuje & < > " \' i obsługuje null', () => {
  assert.equal(esc(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

test('format daty DD.MM.RRRR i godziny HH:MM–HH:MM', () => {
  const html = renderProtocols({ tournamentName: 'T', matches: [makeMatch()] });
  assert.match(html, /Data: 27\.06\.2027/);
  assert.match(html, /Godzina: 09:00–09:08/);
});

test('godzina bez endTime to sam start', () => {
  const html = renderProtocols({
    tournamentName: 'T',
    matches: [makeMatch({ endTime: undefined })],
  });
  assert.match(html, /Godzina: 09:00</);
  assert.ok(!html.includes('09:00–'));
});

test('etykieta grupy: label ma pierwszeństwo przed groupName', () => {
  const html = renderProtocols({
    tournamentName: 'T',
    matches: [makeMatch({ label: 'Ćwierćfinał', code: 'QF-1' })],
  });
  assert.match(html, /Ćwierćfinał/);
  assert.ok(!html.includes('GRUPA A'));
});

test('nagłówki i linie wyniku są obecne', () => {
  const html = renderProtocols({ tournamentName: 'T', matches: [makeMatch()] });
  assert.match(html, /PROTOKÓŁ MECZOWY/);
  assert.match(html, /GRUPA A/);
  assert.match(html, /Mecz nr: A-1/);
  assert.match(html, /Boisko: Boisko 1/);
  assert.match(html, /Wynik końcowy: ____ : ____/);
  assert.match(html, /Rzuty karne \(jeśli dotyczy\): ____ : ____/);
  assert.match(html, /Sędzia \(czytelny podpis\): ______/);
});

test('liczba wierszy tabeli = zawodnicy + extraRows (domyślnie 3)', () => {
  const html = renderProtocols({ tournamentName: 'T', matches: [makeMatch()] });
  // team1: 2 zawodników, team2: 1 zawodnik, każdy + 3 puste wiersze
  assert.deepEqual(tbodyRowCounts(html), [5, 4]);
});

test('extraRows nadpisuje liczbę pustych wierszy', () => {
  const html = renderProtocols({ tournamentName: 'T', matches: [makeMatch()], extraRows: 0 });
  assert.deepEqual(tbodyRowCounts(html), [2, 1]);
});

test('pusta lista meczów daje komunikat i zero sekcji', () => {
  const html = renderProtocols({ tournamentName: 'T', matches: [] });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.match(html, /Brak meczów do wydruku/);
  assert.equal((html.match(/class="protocol"/g) || []).length, 0);
});

test('przycisk Drukuj jest poza stronami i ukrywany w druku', () => {
  const html = renderProtocols({ tournamentName: 'T', matches: [makeMatch()] });
  assert.match(html, /<div class="no-print"><button type="button" onclick="window\.print\(\)">Drukuj<\/button><\/div>/);
  assert.match(html, /@media print \{ \.no-print \{ display: none !important; \} \}/);
});

test('brak zewnętrznych zasobów i skryptów', () => {
  const html = renderProtocols({ tournamentName: 'T', matches: [makeMatch()] });
  assert.ok(!/<script/i.test(html));
  assert.ok(!/<link/i.test(html));
  assert.ok(!/\bsrc=/i.test(html));
});

test('matches nie będące tablicą rzucają Error po polsku', () => {
  for (const bad of [undefined, null, 'x', {}, 5]) {
    assert.throws(
      () => renderProtocols({ tournamentName: 'T', matches: bad }),
      (err) => err instanceof Error && /tablic/.test(err.message)
    );
  }
});
