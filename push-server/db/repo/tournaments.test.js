const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../db');
const { DEFAULTS } = require('../settings');
const { createTournamentsRepo } = require('./tournaments');

function setup() {
  const db = openDb(':memory:');
  return { db, repo: createTournamentsRepo(db) };
}

function expectCode(code, messagePart) {
  return (err) => {
    assert.equal(err.code, code, `zły kod błędu: ${err.code} (${err.message})`);
    assert.equal(err.name, 'DomainError');
    if (messagePart) assert.match(err.message, new RegExp(messagePart));
    return true;
  };
}

function makeActiveAndArchived(repo, year, name) {
  const t = repo.create({ year, name });
  repo.activate(t.id);
  return repo.archive(t.id, { year, name, results: [] });
}

describe('create', () => {
  test('tworzy szkic z domyślnymi ustawieniami i zapisuje pełny JSON', () => {
    const { db, repo } = setup();
    const t = repo.create({ year: 2027, name: '  Memoriał 2027  ', eventDate: '2027-06-12' });
    assert.equal(t.status, 'DRAFT');
    assert.equal(t.name, 'Memoriał 2027');
    assert.equal(t.year, 2027);
    assert.equal(t.eventDate, '2027-06-12');
    assert.equal(t.archivedAt, null);
    assert.equal(t.settings.matchMinutes, DEFAULTS.matchMinutes);
    assert.equal(t.settings.pitchCount, DEFAULTS.pitchCount);
    const raw = db.prepare('SELECT settings FROM tournaments WHERE id = ?').get(t.id);
    assert.deepEqual(Object.keys(JSON.parse(raw.settings)).sort(), Object.keys(DEFAULTS).sort());
  });

  test('dopełnia ustawienia podane przy tworzeniu', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X', settings: { matchMinutes: 10 } });
    assert.equal(t.settings.matchMinutes, 10);
    assert.equal(t.settings.finalMinutes, DEFAULTS.finalMinutes);
  });

  test('odrzuca zły rok', () => {
    const { repo } = setup();
    assert.throws(() => repo.create({ year: 1999, name: 'X' }), expectCode('INVALID'));
    assert.throws(() => repo.create({ year: 2101, name: 'X' }), expectCode('INVALID'));
    assert.throws(() => repo.create({ year: '2027', name: 'X' }), expectCode('INVALID'));
  });

  test('odrzuca pustą nazwę i za długą nazwę', () => {
    const { repo } = setup();
    assert.throws(() => repo.create({ year: 2027, name: '   ' }), expectCode('INVALID'));
    assert.throws(() => repo.create({ year: 2027, name: 'a'.repeat(101) }), expectCode('INVALID'));
  });

  test('odrzuca złą datę', () => {
    const { repo } = setup();
    assert.throws(() => repo.create({ year: 2027, name: 'X', eventDate: '2027-02-30' }), expectCode('INVALID'));
    assert.throws(() => repo.create({ year: 2027, name: 'X', eventDate: '27-06-12' }), expectCode('INVALID'));
    assert.throws(() => repo.create({ year: 2027, name: 'X', eventDate: 20270612 }), expectCode('INVALID'));
  });

  test('odrzuca nieznane ustawienie', () => {
    const { repo } = setup();
    assert.throws(() => repo.create({ year: 2027, name: 'X', settings: { foo: 1 } }), expectCode('INVALID', 'Nieznane ustawienie: foo'));
    assert.throws(() => repo.create({ year: 2027, name: 'X', settings: { toString: 1 } }), expectCode('INVALID'));
  });
});

describe('updateInfo', () => {
  test('zmienia dane i odrzuca zły rok', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'Stara' });
    const u = repo.updateInfo(t.id, { name: 'Nowa', eventDate: '2027-07-01' });
    assert.equal(u.name, 'Nowa');
    assert.equal(u.eventDate, '2027-07-01');
    assert.throws(() => repo.updateInfo(t.id, { year: 1000 }), expectCode('INVALID'));
  });
});

describe('updateSettings', () => {
  test('zmienia matchMinutes', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    const u = repo.updateSettings(t.id, { matchMinutes: 12 });
    assert.equal(u.settings.matchMinutes, 12);
    assert.equal(repo.get(t.id).settings.matchMinutes, 12);
  });

  test('zła wartość => INVALID', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    assert.throws(() => repo.updateSettings(t.id, { matchMinutes: 'dwanaście' }), expectCode('INVALID'));
    assert.throws(() => repo.updateSettings(t.id, { matchMinutes: -1 }), expectCode('INVALID'));
    assert.throws(() => repo.updateSettings(t.id, { thirdPlaceMatch: 'tak' }), expectCode('INVALID'));
    assert.throws(() => repo.updateSettings(t.id, { startTime: '25:00' }), expectCode('INVALID'));
    assert.throws(() => repo.updateSettings(t.id, { pitchCount: 0 }), expectCode('INVALID'));
    assert.throws(() => repo.updateSettings(t.id, { nieznane: 1 }), expectCode('INVALID'));
    assert.throws(() => repo.updateSettings(t.id, 'nie-obiekt'), expectCode('INVALID'));
    assert.equal(repo.get(t.id).settings.matchMinutes, DEFAULTS.matchMinutes);
  });

  test('ogłoszenia: poprawna lista zapisuje się jako JSON i wraca z odczytu', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    assert.deepEqual(t.settings.announcements, []);
    const list = [{ text: '  Zapisy otwarte  ' }, { text: 'Wyniki na żywo', url: 'https://example.pl/wyniki' }, { text: 'Puste url', url: '' }];
    const u = repo.updateSettings(t.id, { announcements: list });
    assert.deepEqual(u.settings.announcements, [{ text: 'Zapisy otwarte' }, { text: 'Wyniki na żywo', url: 'https://example.pl/wyniki' }, { text: 'Puste url' }]);
    assert.deepEqual(repo.get(t.id).settings.announcements, u.settings.announcements);
    const raw = repo.get(t.id);
    assert.deepEqual(JSON.parse(JSON.stringify(raw.settings)).announcements, u.settings.announcements);
  });

  test('ogłoszenia: błędy walidacji => INVALID', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    const bad = (announcements) => assert.throws(() => repo.updateSettings(t.id, { announcements }), expectCode('INVALID'));
    bad('nie-lista');
    bad([{ text: '' }]);
    bad([{ text: '   ' }]);
    bad([{ text: 'a'.repeat(201) }]);
    bad([{ text: 'Ok', url: 'http://example.pl' }]);
    bad([{ text: 'Ok', url: 'javascript:alert(1)' }]);
    bad([{ text: 'Ok', url: 'https://' + 'a'.repeat(300) }]);
    bad([{ text: 'Ok', url: 42 }]);
    bad([null]);
    bad(Array.from({ length: 11 }, (_, i) => ({ text: 'p' + i })));
    assert.deepEqual(repo.get(t.id).settings.announcements, []);
  });

  test('ogłoszenia: dokładnie 10 pozycji i 200 znaków przechodzi', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    const list = Array.from({ length: 10 }, (_, i) => ({ text: i === 0 ? 'a'.repeat(200) : 'p' + i }));
    assert.equal(repo.updateSettings(t.id, { announcements: list }).settings.announcements.length, 10);
  });

  test('zarchiwizowany turniej => CONFLICT', () => {
    const { repo } = setup();
    const t = makeActiveAndArchived(repo, 2026, 'Stary');
    assert.throws(() => repo.updateSettings(t.id, { matchMinutes: 9 }), expectCode('CONFLICT'));
  });

  test('nieistniejący turniej => NOT_FOUND', () => {
    const { repo } = setup();
    assert.throws(() => repo.updateSettings(999, { matchMinutes: 9 }), expectCode('NOT_FOUND'));
  });
});

describe('activate', () => {
  test('DRAFT -> ACTIVE', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    const a = repo.activate(t.id);
    assert.equal(a.status, 'ACTIVE');
    assert.equal(repo.getActive().id, t.id);
  });

  test('drugi turniej nie aktywuje się, dopóki pierwszy jest ACTIVE', () => {
    const { repo } = setup();
    const first = repo.create({ year: 2027, name: 'A' });
    const second = repo.create({ year: 2028, name: 'B' });
    repo.activate(first.id);
    assert.throws(() => repo.activate(second.id), expectCode('CONFLICT', 'Najpierw zarchiwizuj'));
    assert.equal(repo.get(second.id).status, 'DRAFT');
  });

  test('po archiwizacji pierwszego drugi da się aktywować', () => {
    const { repo } = setup();
    const first = repo.create({ year: 2027, name: 'A' });
    const second = repo.create({ year: 2028, name: 'B' });
    repo.activate(first.id);
    repo.archive(first.id, { ok: true });
    assert.equal(repo.activate(second.id).status, 'ACTIVE');
  });

  test('aktywować można tylko szkic', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    repo.activate(t.id);
    assert.throws(() => repo.activate(t.id), expectCode('CONFLICT'));
  });
});

describe('archive', () => {
  test('tylko z ACTIVE: szkic => CONFLICT', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    assert.throws(() => repo.archive(t.id, { a: 1 }), expectCode('CONFLICT'));
  });

  test('ACTIVE -> ARCHIVED, getArchive zwraca obiekt', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    repo.activate(t.id);
    const a = repo.archive(t.id, { standings: [[1, 2]] });
    assert.equal(a.status, 'ARCHIVED');
    assert.ok(a.archivedAt);
    assert.deepEqual(repo.getArchive(t.id), { standings: [[1, 2]] });
    assert.equal(repo.getActive(), null);
  });

  test('getArchive dla nie-zarchiwizowanego => null', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    assert.equal(repo.getArchive(t.id), null);
  });

  test('zarchiwizowany nie da się archiwizować ponownie', () => {
    const { repo } = setup();
    const t = makeActiveAndArchived(repo, 2026, 'X');
    assert.throws(() => repo.archive(t.id, {}), expectCode('CONFLICT'));
  });

  test('listArchive sortuje rok malejąco', () => {
    const { repo } = setup();
    makeActiveAndArchived(repo, 2025, 'Ca');
    makeActiveAndArchived(repo, 2027, 'Ce');
    makeActiveAndArchived(repo, 2026, 'Cb');
    const years = repo.listArchive().map((x) => x.year);
    assert.deepEqual(years, [2027, 2026, 2025]);
    assert.ok(!('settings' in repo.listArchive()[0]));
  });
});

describe('getActive / list / remove', () => {
  test('getActive zwraca null bez aktywnego turnieju', () => {
    const { repo } = setup();
    assert.equal(repo.getActive(), null);
    repo.create({ year: 2027, name: 'X' });
    assert.equal(repo.getActive(), null);
  });

  test('list zwraca wszystkie, id malejąco', () => {
    const { repo } = setup();
    const a = repo.create({ year: 2027, name: 'A' });
    const b = repo.create({ year: 2028, name: 'B' });
    const ids = repo.list().map((x) => x.id);
    assert.deepEqual(ids, [b.id, a.id]);
  });

  test('remove usuwa tylko szkic', () => {
    const { repo } = setup();
    const d = repo.create({ year: 2027, name: 'Szkic' });
    repo.remove(d.id);
    assert.equal(repo.get(d.id), null);

    const a = repo.create({ year: 2028, name: 'Aktywny' });
    repo.activate(a.id);
    assert.throws(() => repo.remove(a.id), expectCode('CONFLICT'));
    assert.notEqual(repo.get(a.id), null);
  });
});

describe('overrides', () => {
  function makeGroup(db, tournamentId, name = 'A') {
    const r = db.prepare('INSERT INTO groups (tournament_id, name, size) VALUES (?, ?, 4)').run(tournamentId, name);
    return Number(r.lastInsertRowid);
  }

  test('set / get / clear', () => {
    const { db, repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    const g = makeGroup(db, t.id);
    assert.deepEqual(repo.getOverrides(g), []);
    repo.setOverrides(g, [[1, 2], [3]], 'powód ręczny', 7);
    assert.deepEqual(repo.getOverrides(g), [[1, 2], [3]]);
    repo.setOverrides(g, [[4]], '', 7);
    assert.deepEqual(repo.getOverrides(g), [[4]]);
    repo.clearOverrides(g);
    assert.deepEqual(repo.getOverrides(g), []);
  });

  test('walidacja kolejności i powodu', () => {
    const { db, repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    const g = makeGroup(db, t.id);
    assert.throws(() => repo.setOverrides(g, 'x', '', 1), expectCode('INVALID'));
    assert.throws(() => repo.setOverrides(g, [1, 2], '', 1), expectCode('INVALID'));
    assert.throws(() => repo.setOverrides(g, [[1.5]], '', 1), expectCode('INVALID'));
    assert.throws(() => repo.setOverrides(g, [[1], [1]], '', 1), expectCode('INVALID'));
    assert.throws(() => repo.setOverrides(g, [[1]], 'a'.repeat(201), 1), expectCode('INVALID'));
  });

  test('nieistniejąca grupa => NOT_FOUND', () => {
    const { repo } = setup();
    assert.throws(() => repo.setOverrides(999, [[1]], '', 1), expectCode('NOT_FOUND'));
    assert.throws(() => repo.clearOverrides(999), expectCode('NOT_FOUND'));
  });

  test('zarchiwizowany turniej => CONFLICT', () => {
    const { db, repo } = setup();
    const t = makeActiveAndArchived(repo, 2026, 'X');
    const g = makeGroup(db, t.id);
    assert.throws(() => repo.setOverrides(g, [[1]], '', 1), expectCode('CONFLICT'));
    assert.throws(() => repo.clearOverrides(g), expectCode('CONFLICT'));
  });
});

describe('notifications', () => {
  test('markSent: true za pierwszym razem, false za drugim; wasSent', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    assert.equal(repo.wasSent(t.id, 'mecz-A-1'), false);
    assert.equal(repo.markSent(t.id, 'mecz-A-1'), true);
    assert.equal(repo.markSent(t.id, 'mecz-A-1'), false);
    assert.equal(repo.wasSent(t.id, 'mecz-A-1'), true);
    assert.equal(repo.wasSent(t.id, 'inny-klucz'), false);
  });

  test('markSent waliduje klucz i zarchiwizowany turniej', () => {
    const { repo } = setup();
    const t = repo.create({ year: 2027, name: 'X' });
    assert.throws(() => repo.markSent(t.id, ''), expectCode('INVALID'));
    const arch = makeActiveAndArchived(repo, 2026, 'Y');
    assert.throws(() => repo.markSent(arch.id, 'k'), expectCode('CONFLICT'));
  });
});

test('rok identyfikuje edycję: drugi turniej z tym samym rokiem jest odrzucany (też przy zmianie roku)', () => {
  const db = openDb(':memory:');
  const repo = createTournamentsRepo(db);
  const a = repo.create({ year: 2031, name: 'A' });
  assert.throws(() => repo.create({ year: 2031, name: 'B' }), (e) => e.code === 'CONFLICT' && /2031/.test(e.message));
  const b = repo.create({ year: 2032, name: 'B' });
  assert.throws(() => repo.updateInfo(b.id, { year: 2031 }), (e) => e.code === 'CONFLICT');
  assert.equal(repo.updateInfo(a.id, { year: 2031, name: 'A2' }).name, 'A2'); // ten sam rok własnego turnieju jest OK
});
