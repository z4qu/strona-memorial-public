/**
 * bracket-ascii.js — rysuje drabinkę pucharową jako drzewo ASCII (jak w docs/19-drabinka-2027.md).
 * bracketAscii(pairs, { thirdPlace }) → tekst; pairs = [['A1','B4'], ...] (1, 2, 4 lub 8 par).
 * Dostępne jako window.BracketAscii (przeglądarka) i module.exports (testy w Node).
 */
(function (root) {
  'use strict';
  const STAGES = { 8: ['R16', 'QF', 'SF', 'FINAL'], 4: ['QF', 'SF', 'FINAL'], 2: ['SF', 'FINAL'], 1: ['FINAL'] };
  const SHORT = { R16: '1/8', QF: 'ĆF', SF: 'PF' };

  function bracketAscii(pairs, { thirdPlace = false } = {}) {
    const p = Array.isArray(pairs) ? pairs.length : 0;
    if (!STAGES[p]) return '';
    const stages = STAGES[p];
    const rounds = stages.length;
    const w = Math.max(...pairs.flat().map((s) => String(s).length));
    const label = (r, k) => (r === rounds - 1 ? 'MISTRZ' : r === 0 ? `zw. ${k + 1}#` : `zw. ${SHORT[stages[r]]}${k + 1}`);
    const count = (r) => p / 2 ** r;
    const maxLen = (r) => Math.max(...Array.from({ length: count(r) }, (_, k) => label(r, k).length));

    const xj = [w + 7];                                        // kolumna węzła (znaki ┐ ├ ┘) w rundzie r
    for (let r = 0; r < rounds - 1; r++) xj.push(xj[r] + 1 + 3 + maxLen(r) + 3);
    const height = 4 * p - 1;
    const width = xj[rounds - 1] + 4 + 6 + 2;
    const grid = Array.from({ length: height }, () => Array(width).fill(' '));
    const put = (y, x, text) => { [...String(text)].forEach((ch, i) => { grid[y][x + i] = ch; }); };

    const yWin = [Array.from({ length: p }, (_, i) => 4 * i + 1)];
    for (let r = 1; r < rounds; r++) {
      yWin.push(Array.from({ length: count(r) }, (_, j) => (yWin[r - 1][2 * j] + yWin[r - 1][2 * j + 1]) / 2));
    }

    for (let r = 0; r < rounds; r++) {
      for (let k = 0; k < count(r); k++) {
        const c = yWin[r][k];
        const top = r === 0 ? c - 1 : yWin[r - 1][2 * k];
        const bottom = r === 0 ? c + 1 : yWin[r - 1][2 * k + 1];
        if (r === 0) {
          put(top, 0, `${String(k + 1)}#`.padEnd(4) + String(pairs[k][0]).padEnd(w) + ' ──');
          put(bottom, 0, ''.padEnd(4) + String(pairs[k][1]).padEnd(w) + ' ──');
        }
        put(top, xj[r], '┐');
        for (let y = top + 1; y < bottom; y++) put(y, xj[r], '│');
        put(bottom, xj[r], '┘');
        put(c, xj[r], '├');
        const text = r === rounds - 1 ? `── ${label(r, k)}` : `── ${label(r, k).padEnd(maxLen(r))} ──`;
        put(c, xj[r] + 1, text);
      }
    }
    let out = grid.map((row) => row.join('').replace(/\s+$/, '')).join('\n');
    if (thirdPlace && p >= 2) out += '\n\nMecz o 3. miejsce: przegr. PF1 – przegr. PF2';
    return out;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { bracketAscii };
  else root.BracketAscii = bracketAscii;
})(typeof window !== 'undefined' ? window : globalThis);
