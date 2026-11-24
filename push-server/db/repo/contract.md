# Kontrakt warstwy danych (faza 2, fala 1)

Każde repozytorium to fabryka `createXRepo(db)` zwracająca obiekt funkcji. **Synchronicznie** (node:sqlite), tylko zapytania **parametryzowane** (`?`), nigdy konkatenacja danych w SQL.
Importy z poziomu `db/repo/*.js`: `const { DomainError, tx, nowIso, assertWritable } = require('../db');` oraz `const { parseSettings, mergeSettings } = require('../settings');`.
Schemat: `db/schema.sql` (nie zmieniaj go; jeśli brakuje Ci kolumny — zgłoś w raporcie). Wyniki w **camelCase**, wartości logiczne jako `true/false`, brak wartości jako `null`.
Błędy domenowe: `throw new DomainError('INVALID'|'NOT_FOUND'|'CONFLICT', 'polski komunikat')`. Walidacja wejścia w repo jest obowiązkowa (długości, typy, zakresy).
Zapisy wielokrokowe w `tx(db, () => {...})`. Zapisy w turnieju ARCHIVED zabrania `assertWritable(db, tournamentId)` (CONFLICT) — wołaj ją w każdej funkcji zapisującej dane turnieju.
Test w node:test na bazie w pamięci: `const { openDb } = require('../db'); const db = openDb(':memory:');`; turniej do testów tworzony SQL-em `INSERT INTO tournaments (year,name,status,settings,created_at) VALUES (2027,'Test','DRAFT','{}','2027-01-01T00:00:00Z')`.

## teams.js — agent A  (`createTeamsRepo(db)`)

```text
listTeams(tournamentId, teamLimit?) → Team[]           // kolejność: registeredAt, id
getTeam(id) → Team | null                              // bez listNo/isReserve
createTeam(tournamentId, data) → Team
updateTeam(id, patch, expectedVersion?) → Team
deleteTeam(id) → void
listPublicTeams(tournamentId, teamLimit?) → [{ listNo, registeredAt, name, isReserve }]   // TYLKO te pola (bez kontaktu/płatności)
listPlayers(teamId) → [{ id, teamId, name, position }]
savePlayers(teamId, players, maxPlayers) → Player[]
listStaff(teamId) → [{ id, teamId, role, firstName, lastName, phone }]
saveStaff(teamId, staff) → Staff[]
```
- `Team` = `{ id, tournamentId, name, registeredAt, contactPerson, phone, peopleCount, feeAmount, paid, payMethod, protocolStatus, note, version }` plus w `listTeams`: `listNo` (1-based wg kolejności) i `isReserve` (`teamLimit && listNo > teamLimit`).
- `createTeam(tournamentId, { name, registeredAt?, contactPerson?, phone?, peopleCount?, feeAmount?, paid?, payMethod?, protocolStatus?, note? })`: `name` przycięty (trim), 1–80 znaków, unikalny w turnieju (duplikat → `CONFLICT` „Drużyna o tej nazwie już istnieje”);
  `registeredAt` domyślnie `nowIso()`; `feeAmount` domyślnie 200; limity pól: `contactPerson` ≤100, `phone` ≤30, `payMethod` ≤40, `note` ≤500; `protocolStatus ∈ BRAK|PRZYPOMNIANO|JEST|WPISANY`; `paid` boolean; `peopleCount` całkowita ≥0 lub `null`.
- `updateTeam(id, patch, expectedVersion?)`: te same walidacje; `version` rośnie o 1; przy podanym `expectedVersion` różnym od bieżącego → `CONFLICT` „Dane zmienił ktoś inny — odśwież”. `NOT_FOUND` gdy brak drużyny. Dozwolone pola łatki: wszystkie z `createTeam` (w tym `name`).
- `deleteTeam(id)`: `CONFLICT`, gdy drużyna występuje w którymkolwiek meczu (`matches.team1_id/team2_id`); inaczej usuwa (kaskadowo zawodnicy i sztab; miejsce w grupie zwalnia się samo — FK `ON DELETE SET NULL`).
- `savePlayers(teamId, players:[{ id?, name }], maxPlayers)`: wiersze z pustą nazwą (po trim) są **ignorowane** (UI wysyła puste wiersze); nazwa ≤80; liczba niepustych `> maxPlayers` → `INVALID`; `id` spoza drużyny → `INVALID`; istniejący zawodnicy nieobecni na liście są usuwani, **chyba że mają zapisane bramki** (`match_player_goals`) → `CONFLICT` „Zawodnik … ma zapisane bramki”; `position` = kolejność na liście od 1; zwraca zapisaną listę.
- `saveStaff(teamId, staff:[{ role, firstName, lastName, phone }])`: zastępuje sztab; `role ∈ COACH|MANAGER`, po jednym na rolę (duplikat roli → `INVALID`); wpisy całkowicie puste pomijane; `firstName/lastName` ≤60, `phone` ≤30.

## groups.js — agent B  (`createGroupsRepo(db)`)

```text
getGroups(tournamentId) → [{ id, tournamentId, name, size, pitchId, slots:[{ slotNo, teamId }] }]   // wg name
createGroups(tournamentId, sizes:number[]) → Group[]
assignSlot(groupId, slotNo, teamId|null) → void
unassignedTeams(tournamentId) → [{ id, name }]            // drużyny bez miejsca w grupie, wg registeredAt
getPitches(tournamentId) → [{ id, tournamentId, name, position }]
setPitches(tournamentId, names:string[]) → Pitch[]
setGroupPitch(groupId, pitchId) → void
getGroupPitchMap(tournamentId) → { [groupId]: pitchId }
hasGroupMatches(tournamentId) → boolean
```
- `createGroups`: nazwy `A, B, C…` (max 8 grup); każdy rozmiar całkowity 1–20; usuwa wcześniejsze grupy turnieju; `CONFLICT`, gdy istnieją mecze turnieju (`matches`); tworzy puste miejsca `slotNo` 1..size.
- `assignSlot`: `NOT_FOUND`, gdy brak grupy/miejsca; drużyna musi należeć do tego samego turnieju (`INVALID`); drużyna już w innym miejscu → `CONFLICT` „Drużyna jest już w grupie X”; `null` zwalnia miejsce; `CONFLICT`, gdy istnieją mecze grupowe turnieju (terminarz wygenerowany — grupy zablokowane).
- `setPitches(tournamentId, names)`: 1–8 nazw, unikalne, niepuste, ≤40 znaków; zastępuje boiska (usuwa `group_pitch`); `CONFLICT`, gdy istnieją mecze.
- `setGroupPitch`: boisko z tego samego turnieju (`INVALID`); `CONFLICT`, gdy istnieją mecze grupowe.

## tournaments.js — agent C  (`createTournamentsRepo(db)`)

```text
list() → [{ id, year, name, eventDate, status, createdAt, archivedAt }]            // id malejąco
get(id) → { id, year, name, eventDate, status, settings, createdAt, archivedAt } | null   // settings = parseSettings(...)
getActive() → j.w. | null
create({ year, name, eventDate?, settings? }) → Tournament                          // status DRAFT
updateInfo(id, { year?, name?, eventDate? }) → Tournament
updateSettings(id, patch) → Tournament
activate(id) → Tournament
archive(id, archiveObject) → Tournament
getArchive(id) → object | null
listArchive() → [{ id, year, name, eventDate, archivedAt }]                          // ARCHIVED, year malejąco, id malejąco
remove(id) → void
getOverrides(groupId) → number[][]            // [] gdy brak
setOverrides(groupId, orders, reason, userId) → void
clearOverrides(groupId) → void
wasSent(tournamentId, key) → boolean
markSent(tournamentId, key) → boolean         // true, jeśli wpis nowy; false, jeśli już istniał (INSERT OR IGNORE)
```
- `create`: `year` całkowita 2000–2100; `name` 1–100 znaków; `eventDate` `YYYY-MM-DD` albo `null`; `settings` scalane przez `mergeSettings(parseSettings('{}'), settings)`; `!ok` → `INVALID` z błędami połączonymi „; ”. Zapisuje pełne ustawienia (JSON).
- `updateSettings(id, patch)`: tylko gdy status ≠ `ARCHIVED` (`CONFLICT`); `mergeSettings(bieżące, patch)`; `!ok` → `INVALID`.
- `activate(id)`: tylko z `DRAFT` (inaczej `CONFLICT`); gdy istnieje inny `ACTIVE` → `CONFLICT` „Najpierw zarchiwizuj aktywny turniej”.
- `archive(id, obj)`: tylko z `ACTIVE`; zapisuje `JSON.stringify(obj)` w `archive_json`, `archived_at=nowIso()`, `status='ARCHIVED'`.
- `remove(id)`: tylko `DRAFT` (inaczej `CONFLICT`).
- `setOverrides(groupId, orders, reason, userId)`: `orders` = tablica tablic liczb całkowitych; zapis (zastępuje) w `standings_override`; `reason` ≤200.

## matches.js — agent D  (`createMatchesRepo(db)`)

```text
listMatches(tournamentId) → Match[]                       // wg start, id
getMatch(id) → Match | null
hasMatches(tournamentId, scope?) → boolean                // scope 'GROUP' | 'KO' | undefined (dowolne)
counts(tournamentId) → { groupTotal, groupApproved, koTotal, koApproved }
replaceGroupMatches(tournamentId, rows) → Match[]
replaceKnockoutMatches(tournamentId, rows) → Match[]
setSchedule(tournamentId, changes:[{ code, start }]) → void
updateMatchSchedule(id, { start?, pitchId? }, expectedVersion?) → Match
setKnockoutTeams(tournamentId, items:[{ code, team1Id, team2Id }]) → void
approve(matchId, data, userId) → Match
getResult(matchId) → { matchId, players:[{ playerId, teamId, name, goals }], ownGoals:{ team1, team2 } }
approvedGroupMatches(tournamentId, groupId) → [{ team1, team2, goals1, goals2 }]
knockoutResults(tournamentId) → { [code]: { winnerId, loserId } }       // tylko zatwierdzone mecze pucharowe
topScorers(tournamentId) → [{ playerId, name, teamId, teamName, total, byStage:{ GROUP, R16, QF, SF, THIRD, FINAL } }]
```
- `Match` = `{ id, tournamentId, code, stage, groupId, groupName, pitchId, pitchName, round, slot, pairNo, team1Id, team2Id, team1Name, team2Name, src1, src2, start, durationMin, goals1, goals2, pen1, pen2, winnerId, approved, approvedAt, version }` (`start` = kolumna `scheduled_at`; nazwy z JOIN).
- `replaceGroupMatches(tournamentId, rows)` — `rows` w formacie `{ code, groupId, pitchId, round, slot, team1Id, team2Id, start, durationMin }` (stage `'GROUP'`); najpierw usuwa istniejące mecze GROUP turnieju; `CONFLICT`, gdy któryś zatwierdzony. Zwraca listę nowych meczów.
- `replaceKnockoutMatches(tournamentId, rows)` — `rows`: `{ code, stage, pairNo, src1, src2, pitchId, round, slot, team1Id, team2Id, start, durationMin }`; usuwa istniejące mecze nie-GROUP; `CONFLICT`, gdy któryś zatwierdzony.
- `setSchedule`: zmienia `scheduled_at` meczów wg `code` (`version+1`, `updated_at`); nieznany `code` → `NOT_FOUND`; nie zmienia zatwierdzonych? **Zmienia** (przesunięcie dotyczy też rozegranych w razie korekty godziny) — bez ograniczeń.
- `updateMatchSchedule(id, { start?, pitchId? }, expectedVersion?)`: `start` format `YYYY-MM-DDTHH:MM`; `CONFLICT` przy złej wersji.
- `setKnockoutTeams`: ustawia `team1_id/team2_id` **tylko** meczów nie-GROUP, które nie są zatwierdzone; nieznane `code` ignoruje.
- `approve(matchId, data, userId)`, `data = { goals1, goals2, pen1?, pen2?, winnerId?, players:[{ playerId, goals }], ownGoals:{ team1, team2 }, expectedVersion? }`:
  mecz musi mieć `team1_id` i `team2_id` (inaczej `INVALID`); `playerId` musi należeć do jednej z dwóch drużyn meczu (inaczej `INVALID`); `goals*` i `ownGoals.*` całkowite ≥0; `expectedVersion` ≠ bieżąca → `CONFLICT`;
  w `tx`: zapisuje `goals1,goals2,pen1,pen2,winner_id`, `approved_at=nowIso()`, `approved_by=userId`, `version+1`, `updated_at`; **zastępuje** `match_player_goals` (zapisuj tylko wiersze z `goals>0`) i `match_own_goals` (`ownGoals.team1` = samobóje zawodników drużyny 1 → wiersz dla `team1Id`; analogicznie drużyna 2; tylko `>0`). Zwraca `Match`.
- `getResult`: tylko zawodnicy z `goals>0`; `ownGoals.team1` dotyczy drużyny 1 meczu.
- `knockoutResults`: dla zatwierdzonych meczów nie-GROUP z `winner_id`: `loserId` = druga drużyna.
- `topScorers`: z `match_player_goals` zatwierdzonych meczów turnieju; `total` = suma; `byStage` z zerami dla etapów bez bramek; sortowanie `total` malejąco, potem `name` rosnąco; tylko `total>0`. Samobóje **nie** wliczają się.
- `approvedGroupMatches(tournamentId, groupId)`: tylko zatwierdzone mecze grupy, z polami `team1`,`team2`,`goals1`,`goals2` (format wejścia silnika `standings`).

## print/protocol.js — agent E  (czysta funkcja, bez bazy)

`renderProtocols({ tournamentName, matches, extraRows? })` → **pełny dokument HTML** (string, `<!doctype html>`), gotowy do wydruku (`@media print`, każdy mecz na osobnej stronie A4: `page-break-after`).
`matches = [{ code, groupName?, label?, date:'YYYY-MM-DD', start:'YYYY-MM-DDTHH:MM', endTime?:'HH:MM', pitchName, team1:{ name, players:[string] }, team2:{ ... } }]`.
Na stronie meczu (układ jak w arkuszu 2026): nagłówek „PROTOKÓŁ MECZOWY”, nazwa turnieju, „Data: DD.MM.RRRR”, „GRUPA A” (lub `label`, np. „Ćwierćfinał”), „Mecz nr: A-1”, „Boisko: …”, „Godzina: HH:MM” (+ `–HH:MM` jeśli `endTime`),
dwie kolumny drużyn: nazwa i tabela `LP | Imię i nazwisko | Gole | Faule` z listą zawodników oraz `extraRows` (domyślnie 3) pustych wierszy; pod spodem „Wynik końcowy: ____ : ____”, „Karne (puchar): ____ : ____”, „Sędzia (czytelny podpis): ______”.
**Każda wartość tekstowa przechodzi przez `esc()`** (`& < > " '`). Brak wymaganych pól (`matches` nie tablica) → `Error`. Pusta lista meczów → dokument z komunikatem „Brak meczów do wydruku”.
Eksport: `module.exports = { renderProtocols, esc }`.
