'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bracketAscii } = require('./bracket-ascii');

// wzorzec ze szkicu docs/19-drabinka-2027.md (2 grupy po 6, awans 4)
const EXPECTED_4 = `1#  A1 ──┐
         ├── zw. 1# ──┐
    B4 ──┘            │
                      ├── zw. PF1 ──┐
2#  A2 ──┐            │             │
         ├── zw. 2# ──┘             │
    B3 ──┘                          │
                                    ├── MISTRZ
3#  A3 ──┐                          │
         ├── zw. 3# ──┐             │
    B2 ──┘            │             │
                      ├── zw. PF2 ──┘
4#  A4 ──┐            │
         ├── zw. 4# ──┘
    B1 ──┘`;

test('4 pary: dokładnie szkic z dokumentacji', () => {
  assert.equal(bracketAscii([['A1', 'B4'], ['A2', 'B3'], ['A3', 'B2'], ['A4', 'B1']]), EXPECTED_4);
});

test('4 pary z meczem o 3. miejsce: dopisek pod drzewem', () => {
  const out = bracketAscii([['A1', 'B2'], ['C1', 'D2'], ['B1', 'A2'], ['D1', 'C2']], { thirdPlace: true });
  assert.ok(out.startsWith('1#  A1 ──┐'));
  assert.ok(out.endsWith('Mecz o 3. miejsce: przegr. PF1 – przegr. PF2'));
  assert.match(out, /D1 ──┐[\s\S]*C2 ──┘/);
});

test('1 para (sam finał), 2 pary i 8 par', () => {
  assert.equal(bracketAscii([['A1', 'B1']]), '1#  A1 ──┐\n         ├── MISTRZ\n    B1 ──┘');
  const two = bracketAscii([['A1', 'B2'], ['B1', 'A2']]);
  assert.equal(two.split('\n').length, 7);
  assert.equal((two.match(/MISTRZ/g) || []).length, 1);
  const pairs8 = Array.from({ length: 8 }, (_, i) => [`A${i + 1}`, `B${i + 1}`]);
  const eight = bracketAscii(pairs8);
  assert.equal(eight.split('\n').length, 31);
  assert.equal((eight.match(/MISTRZ/g) || []).length, 1);
  assert.match(eight, /zw\. ĆF1/);
});

test('niepoprawna liczba par → pusty napis', () => {
  assert.equal(bracketAscii([]), '');
  assert.equal(bracketAscii([['A1', 'B1'], ['A2', 'B2'], ['A3', 'B3']]), '');
  assert.equal(bracketAscii(null), '');
});
