# Data layer contract (phase 2, wave 1)

Each repository is a factory `createXRepo(db)` returning an object of functions. **Synchronous** (node:sqlite), only **parameterized** queries (`?`), never concatenation of data into SQL.
Imports from `db/repo/*.js`: `const { DomainError, tx, nowIso, assertWritable } = require('../db');` and `const { parseSettings, mergeSettings } = require('../settings');`.
Schema: `db/schema.sql` (do not change it; if a column is missing, report it). Results in **camelCase**, boolean values as `true/false`, missing values as `null`.
Domain errors: `throw new DomainError('INVALID'|'NOT_FOUND'|'CONFLICT', 'Polish message')`. Input validation in the repo is mandatory (lengths, types, ranges).
Multi-step writes in `tx(db, () => {...})`. Writes to an ARCHIVED tournament are forbidden by `assertWritable(db, tournamentId)` (CONFLICT) — call it in every function that writes a tournament's data.
Test with node:test on an in-memory database: `const { openDb } = require('../db'); const db = openDb(':memory:');`; a test tournament is created with SQL: `INSERT INTO tournaments (year,name,status,settings,created_at) VALUES (2027,'Test','DRAFT','{}','2027-01-01T00:00:00Z')`.

## teams.js — agent A  (`createTeamsRepo(db)`)

```text
listTeams(tournamentId, teamLimit?) → Team[]           // order: registeredAt, id
getTeam(id) → Team | null                              // without listNo/isReserve
createTeam(tournamentId, data) → Team
updateTeam(id, patch, expectedVersion?) → Team
deleteTeam(id) → void
listPublicTeams(tournamentId, teamLimit?) → [{ listNo, registeredAt, name, isReserve }]   // ONLY these fields (no contact/payment data)
listPlayers(teamId) → [{ id, teamId, name, position }]
savePlayers(teamId, players, maxPlayers) → Player[]
listStaff(teamId) → [{ id, teamId, role, firstName, lastName, phone }]
saveStaff(teamId, staff) → Staff[]
```
- `Team` = `{ id, tournamentId, name, registeredAt, contactPerson, phone, peopleCount, feeAmount, paid, payMethod, protocolStatus, note, version }` plus, in `listTeams`: `listNo` (1-based by order) and `isReserve` (`teamLimit && listNo > teamLimit`).
- `createTeam(tournamentId, { name, registeredAt?, contactPerson?, phone?, peopleCount?, feeAmount?, paid?, payMethod?, protocolStatus?, note? })`: `name` trimmed, 1–80 characters, unique within the tournament (duplicate → `CONFLICT` „Drużyna o tej nazwie już istnieje” (A team with this name already exists));
  `registeredAt` defaults to `nowIso()`; `feeAmount` defaults to 200; field limits: `contactPerson` ≤100, `phone` ≤30, `payMethod` ≤40, `note` ≤500; `protocolStatus ∈ BRAK|PRZYPOMNIANO|JEST|WPISANY`; `paid` boolean; `peopleCount` integer ≥0 or `null`.
- `updateTeam(id, patch, expectedVersion?)`: the same validations; `version` increases by 1; when a given `expectedVersion` differs from the current one → `CONFLICT` „Dane zmienił ktoś inny — odśwież” (Data was changed by someone else — refresh). `NOT_FOUND` when the team does not exist. Allowed patch fields: all those of `createTeam` (including `name`).
- `deleteTeam(id)`: `CONFLICT` when the team appears in any match (`matches.team1_id/team2_id`); otherwise deletes it (players and staff cascade; the group slot is freed automatically — FK `ON DELETE SET NULL`).
- `savePlayers(teamId, players:[{ id?, name }], maxPlayers)`: rows with an empty name (after trim) are **ignored** (the UI sends empty rows); name ≤80; number of non-empty rows `> maxPlayers` → `INVALID`; `id` from another team → `INVALID`; existing players missing from the list are deleted, **unless they have recorded goals** (`match_player_goals`) → `CONFLICT` „Zawodnik … ma zapisane bramki” (Player … has recorded goals); `position` = order in the list starting from 1; returns the saved list.
- `saveStaff(teamId, staff:[{ role, firstName, lastName, phone }])`: replaces the staff; `role ∈ COACH|MANAGER`, one per role (duplicate role → `INVALID`); completely empty rows are skipped; `firstName/lastName` ≤60, `phone` ≤30.

## groups.js — agent B  (`createGroupsRepo(db)`)

```text
getGroups(tournamentId) → [{ id, tournamentId, name, size, pitchId, slots:[{ slotNo, teamId }] }]   // by name
createGroups(tournamentId, sizes:number[]) → Group[]
assignSlot(groupId, slotNo, teamId|null) → void
unassignedTeams(tournamentId) → [{ id, name }]            // teams without a group slot, by registeredAt
getPitches(tournamentId) → [{ id, tournamentId, name, position }]
setPitches(tournamentId, names:string[]) → Pitch[]
setGroupPitch(groupId, pitchId) → void
getGroupPitchMap(tournamentId) → { [groupId]: pitchId }
hasGroupMatches(tournamentId) → boolean
```
- `createGroups`: names `A, B, C…` (max 8 groups); each size is an integer 1–20; deletes the tournament's earlier groups; `CONFLICT` when the tournament has matches (`matches`); creates empty slots `slotNo` 1..size.
- `assignSlot`: `NOT_FOUND` when the group or slot does not exist; the team must belong to the same tournament (`INVALID`); a team already in another slot → `CONFLICT` „Drużyna jest już w grupie X” (Team is already in group X); `null` frees the slot; `CONFLICT` when the tournament has group matches (schedule generated — groups are locked).
- `setPitches(tournamentId, names)`: 1–8 names, unique, non-empty, ≤40 characters; replaces the pitches (deletes `group_pitch`); `CONFLICT` when matches exist.
- `setGroupPitch`: pitch from the same tournament (`INVALID`); `CONFLICT` when group matches exist.

## tournaments.js — agent C  (`createTournamentsRepo(db)`)

```text
list() → [{ id, year, name, eventDate, status, createdAt, archivedAt }]            // id descending
get(id) → { id, year, name, eventDate, status, settings, createdAt, archivedAt } | null   // settings = parseSettings(...)
getActive() → same as above | null
create({ year, name, eventDate?, settings? }) → Tournament                          // status DRAFT
updateInfo(id, { year?, name?, eventDate? }) → Tournament
updateSettings(id, patch) → Tournament
activate(id) → Tournament
archive(id, archiveObject) → Tournament
getArchive(id) → object | null
listArchive() → [{ id, year, name, eventDate, archivedAt }]                          // ARCHIVED, year descending, id descending
remove(id) → void
getOverrides(groupId) → number[][]            // [] when none
setOverrides(groupId, orders, reason, userId) → void
clearOverrides(groupId) → void
wasSent(tournamentId, key) → boolean
markSent(tournamentId, key) → boolean         // true if the entry is new; false if it already existed (INSERT OR IGNORE)
```
- `create`: `year` integer 2000–2100; `name` 1–100 characters; `eventDate` `YYYY-MM-DD` or `null`; `settings` merged by `mergeSettings(parseSettings('{}'), settings)`; `!ok` → `INVALID` with errors joined by „; ”. Saves the full settings (JSON).
- `updateSettings(id, patch)`: only when status ≠ `ARCHIVED` (`CONFLICT`); `mergeSettings(current, patch)`; `!ok` → `INVALID`.
- `activate(id)`: only from `DRAFT` (otherwise `CONFLICT`); when another `ACTIVE` exists → `CONFLICT` „Najpierw zarchiwizuj aktywny turniej” (Archive the active tournament first).
- `archive(id, obj)`: only from `ACTIVE`; saves `JSON.stringify(obj)` in `archive_json`, `archived_at=nowIso()`, `status='ARCHIVED'`.
- `remove(id)`: only `DRAFT` (otherwise `CONFLICT`).
- `setOverrides(groupId, orders, reason, userId)`: `orders` = array of arrays of integers; writes (replaces) in `standings_override`; `reason` ≤200.

## matches.js — agent D  (`createMatchesRepo(db)`)

```text
listMatches(tournamentId) → Match[]                       // by start, id
getMatch(id) → Match | null
hasMatches(tournamentId, scope?) → boolean                // scope 'GROUP' | 'KO' | undefined (any)
counts(tournamentId) → { groupTotal, groupApproved, koTotal, koApproved }
replaceGroupMatches(tournamentId, rows) → Match[]
replaceKnockoutMatches(tournamentId, rows) → Match[]
setSchedule(tournamentId, changes:[{ code, start }]) → void
updateMatchSchedule(id, { start?, pitchId? }, expectedVersion?) → Match
setKnockoutTeams(tournamentId, items:[{ code, team1Id, team2Id }]) → void
approve(matchId, data, userId) → Match
getResult(matchId) → { matchId, players:[{ playerId, teamId, name, goals }], ownGoals:{ team1, team2 } }
approvedGroupMatches(tournamentId, groupId) → [{ team1, team2, goals1, goals2 }]
knockoutResults(tournamentId) → { [code]: { winnerId, loserId } }       // only approved knockout matches
topScorers(tournamentId) → [{ playerId, name, teamId, teamName, total, byStage:{ GROUP, R16, QF, SF, THIRD, FINAL } }]
```
- `Match` = `{ id, tournamentId, code, stage, groupId, groupName, pitchId, pitchName, round, slot, pairNo, team1Id, team2Id, team1Name, team2Name, src1, src2, start, durationMin, goals1, goals2, pen1, pen2, winnerId, approved, approvedAt, version }` (`start` = column `scheduled_at`; names from a JOIN).
- `replaceGroupMatches(tournamentId, rows)` — `rows` in the format `{ code, groupId, pitchId, round, slot, team1Id, team2Id, start, durationMin }` (stage `'GROUP'`); first deletes the tournament's existing GROUP matches; `CONFLICT` if any of them is approved. Returns the list of new matches.
- `replaceKnockoutMatches(tournamentId, rows)` — `rows`: `{ code, stage, pairNo, src1, src2, pitchId, round, slot, team1Id, team2Id, start, durationMin }`; deletes the existing non-GROUP matches; `CONFLICT` if any of them is approved.
- `setSchedule`: changes `scheduled_at` of matches by `code` (`version+1`, `updated_at`); unknown `code` → `NOT_FOUND`; does not skip approved matches? **It does change them** (a shift also applies to played matches when a time is corrected) — no restrictions.
- `updateMatchSchedule(id, { start?, pitchId? }, expectedVersion?)`: `start` format `YYYY-MM-DDTHH:MM`; `CONFLICT` on a wrong version.
- `setKnockoutTeams`: sets `team1_id/team2_id` **only** of non-GROUP matches that are not approved; unknown `code` is ignored.
- `approve(matchId, data, userId)`, `data = { goals1, goals2, pen1?, pen2?, winnerId?, players:[{ playerId, goals }], ownGoals:{ team1, team2 }, expectedVersion? }`:
  the match must have `team1_id` and `team2_id` (otherwise `INVALID`); `playerId` must belong to one of the match's two teams (otherwise `INVALID`); `goals*` and `ownGoals.*` are integers ≥0; `expectedVersion` ≠ current → `CONFLICT`;
  in `tx`: writes `goals1,goals2,pen1,pen2,winner_id`, `approved_at=nowIso()`, `approved_by=userId`, `version+1`, `updated_at`; **replaces** `match_player_goals` (writes only rows with `goals>0`) and `match_own_goals` (`ownGoals.team1` = own goals of team 1's players → a row for `team1Id`; likewise for team 2; only `>0`). Returns `Match`.
- `getResult`: only players with `goals>0`; `ownGoals.team1` refers to team 1 of the match.
- `knockoutResults`: for approved non-GROUP matches with `winner_id`: `loserId` = the other team.
- `topScorers`: from `match_player_goals` of the tournament's approved matches; `total` = sum; `byStage` with zeros for stages without goals; sorted by `total` descending, then `name` ascending; only `total>0`. Own goals **do not** count.
- `approvedGroupMatches(tournamentId, groupId)`: only approved matches of the group, with fields `team1`,`team2`,`goals1`,`goals2` (the input format of the `standings` engine).

## print/protocol.js — agent E  (pure function, no database)

`renderProtocols({ tournamentName, matches, extraRows? })` → **full HTML document** (string, `<!doctype html>`), ready for printing (`@media print`, each match on a separate A4 page: `page-break-after`).
`matches = [{ code, groupName?, label?, date:'YYYY-MM-DD', start:'YYYY-MM-DDTHH:MM', endTime?:'HH:MM', pitchName, team1:{ name, players:[string] }, team2:{ ... } }]`.
On the match page (layout as in the 2026 sheet): header „PROTOKÓŁ MECZOWY” (MATCH REPORT), tournament name, „Data: DD.MM.RRRR” (Date), „GRUPA A” (GROUP A) (or `label`, e.g. „Ćwierćfinał” (Quarter-final)), „Mecz nr: A-1” (Match no.), „Boisko: …” (Pitch), „Godzina: HH:MM” (Time) (+ `–HH:MM` if `endTime`),
two team columns: the name and a table `LP | Imię i nazwisko | Gole | Faule` (No. | Full name | Goals | Fouls) with the player list and `extraRows` (default 3) empty rows; below it „Wynik końcowy: ____ : ____” (Final score), „Karne (puchar): ____ : ____” (Penalties (cup)), „Sędzia (czytelny podpis): ______” (Referee (legible signature)).
**Every text value goes through `esc()`** (`& < > " '`). Missing required fields (`matches` not an array) → `Error`. An empty match list → a document with the message „Brak meczów do wydruku” (No matches to print).
Export: `module.exports = { renderProtocols, esc }`.
