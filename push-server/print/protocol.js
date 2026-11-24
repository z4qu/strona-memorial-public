'use strict';

// Generator papierowych protokołów meczowych (HTML do wydruku, A4).
// Czysta funkcja: bez bazy, sieci i zegara. Wszystkie wartości tekstowe
// przechodzą przez esc() zanim trafią do HTML.

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const DEFAULT_EXTRA_ROWS = 3;
const MAX_EXTRA_ROWS = 50;

function esc(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return s.replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
}

// 'YYYY-MM-DD' (lub 'YYYY-MM-DDTHH:MM') -> 'DD.MM.RRRR'
function formatDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

// start 'YYYY-MM-DDTHH:MM' + opcjonalne endTime 'HH:MM' -> 'HH:MM' lub 'HH:MM–HH:MM'
function formatTime(start, endTime) {
  const m = /T(\d{2}:\d{2})/.exec(String(start ?? ''));
  if (!m) return '';
  if (endTime !== undefined && endTime !== null && endTime !== '') {
    return `${m[1]}–${endTime}`;
  }
  return m[1];
}

function groupLabel(match) {
  if (match.label) return String(match.label);
  if (match.groupName) return `GRUPA ${match.groupName}`;
  return '';
}

function renderTeam(team, extraRows) {
  const players = team && Array.isArray(team.players) ? team.players : [];
  const total = players.length + extraRows;
  const rows = [];
  for (let i = 0; i < total; i++) {
    const name = i < players.length ? players[i] : '';
    rows.push(`<tr><td>${i + 1}</td><td>${esc(name)}</td><td></td><td></td></tr>`);
  }
  return (
    '<div class="team">' +
    `<h2>${esc(team && team.name)}</h2>` +
    '<table><thead><tr><th>LP</th><th>Imię i nazwisko</th><th>Gole</th><th>Faule</th></tr></thead>' +
    `<tbody>${rows.join('')}</tbody></table>` +
    '</div>'
  );
}

function renderMatch(match, tournamentName, extraRows) {
  const group = groupLabel(match);
  const date = formatDate(match.date !== undefined && match.date !== null && match.date !== ''
    ? match.date
    : match.start);
  const time = formatTime(match.start, match.endTime);

  return (
    '<section class="protocol">' +
    '<header>' +
    '<h1>PROTOKÓŁ MECZOWY</h1>' +
    `<p class="tournament">${esc(tournamentName)}</p>` +
    '<div class="meta">' +
    `<p>Data: ${esc(date)}</p>` +
    (group ? `<p>${esc(group)}</p>` : '') +
    `<p>Mecz nr: ${esc(match.code)}</p>` +
    `<p>Boisko: ${esc(match.pitchName)}</p>` +
    `<p>Godzina: ${esc(time)}</p>` +
    '</div>' +
    '</header>' +
    '<div class="teams">' +
    renderTeam(match.team1, extraRows) +
    renderTeam(match.team2, extraRows) +
    '</div>' +
    '<div class="result">' +
    '<p>Wynik końcowy: ____ : ____</p>' +
    '<p>Rzuty karne (jeśli dotyczy): ____ : ____</p>' +
    '<p>Sędzia (czytelny podpis): ______</p>' +
    '</div>' +
    '</section>'
  );
}

const STYLE = `
@page { size: A4; margin: 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #000; background: #fff; }
.no-print { padding: 8px 0; }
.no-print button { font: inherit; padding: 6px 14px; cursor: pointer; }
.protocol { page-break-after: always; break-after: page; }
.protocol:last-of-type { page-break-after: auto; break-after: auto; }
.protocol header { border-bottom: 2px solid #000; padding-bottom: 3mm; margin-bottom: 5mm; }
.protocol h1 { font-size: 18pt; margin: 0 0 2mm; text-align: center; letter-spacing: 0.05em; }
.protocol .tournament { text-align: center; font-size: 12pt; margin: 0 0 3mm; }
.protocol .meta { display: flex; flex-wrap: wrap; gap: 2mm 8mm; }
.protocol .meta p { margin: 0; }
.protocol .teams { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
.protocol .team h2 { font-size: 12pt; margin: 0 0 2mm; border-bottom: 1px solid #000; padding-bottom: 1mm; }
.protocol table { width: 100%; border-collapse: collapse; font-size: 10pt; }
.protocol th, .protocol td { border: 1px solid #000; padding: 2mm 1.5mm; text-align: left; height: 7mm; }
.protocol th { font-weight: bold; background: #eee; }
.protocol th:first-child, .protocol td:first-child { width: 10mm; text-align: center; }
.protocol th:nth-child(3), .protocol td:nth-child(3),
.protocol th:nth-child(4), .protocol td:nth-child(4) { width: 16mm; text-align: center; }
.protocol .result { margin-top: 8mm; font-size: 12pt; }
.protocol .result p { margin: 0 0 5mm; }
.empty { font-size: 13pt; text-align: center; margin-top: 30mm; }
@media print { .no-print { display: none !important; } }
`;

function renderProtocols(options) {
  if (!options || typeof options !== 'object') {
    throw new Error('Brak danych do wygenerowania protokołów');
  }
  const { tournamentName, matches } = options;
  if (!Array.isArray(matches)) {
    throw new Error('Pole matches musi być tablicą meczów');
  }
  const extraRows = options.extraRows === undefined ? DEFAULT_EXTRA_ROWS : options.extraRows;
  if (!Number.isInteger(extraRows) || extraRows < 0 || extraRows > MAX_EXTRA_ROWS) {
    throw new Error(`Pole extraRows musi być liczbą całkowitą od 0 do ${MAX_EXTRA_ROWS}`);
  }
  for (const match of matches) {
    if (!match || typeof match !== 'object') {
      throw new Error('Każdy mecz musi być obiektem');
    }
  }

  const title = tournamentName ? `Protokoły meczowe – ${esc(tournamentName)}` : 'Protokoły meczowe';
  const body = matches.length === 0
    ? '<p class="empty">Brak meczów do wydruku</p>'
    : matches.map((m) => renderMatch(m, tournamentName, extraRows)).join('\n');

  return (
    '<!doctype html>\n' +
    '<html lang="pl">\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    `<title>${title}</title>\n` +
    `<style>${STYLE}</style>\n` +
    '</head>\n' +
    '<body>\n' +
    '<div class="no-print"><button type="button" onclick="window.print()">Drukuj</button></div>\n' +
    body + '\n' +
    '</body>\n' +
    '</html>\n'
  );
}

module.exports = { renderProtocols, esc };
