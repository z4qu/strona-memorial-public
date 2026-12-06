# Kontrakt tras HTTP (faza 2, fala 2)

Trasy to fabryki `createXRouter(ctx)`, gdzie `ctx = { db, repos, auth, service }`:
`repos = { teams, groups, tournaments, matches }` (patrz `db/repo/contract.md`), `service` = `service/tournament.js` (funkcje: `createFromWizard, updateSettings, checklist, generateSchedule, shiftSchedule, qualified, knockoutPairs, knockoutPreview, confirmKnockout, refreshKnockout, standings, setStandingsOverride, approveResult, publicState, matchState`),
`auth` = `auth/auth.js` (m.in. `createUser, listUsers, setPassword, setActive`). Zwracają `express.Router()`; routery admina są montowane **po** `auth.originGuard` i `auth.requireAuth` (sesja w `req.user = { id, login }`), nie sprawdzaj tego sam.
Wszystkie trasy używają pomocników z `routes/http.js`: `handle(fn)` (zwrócona wartość → JSON 200; wyjątek `DomainError` → status wg kodu: INVALID 400, NOT_FOUND 404, CONFLICT 409), `intId(value, label)`, `bodyOf(req)`. Własny status (np. 201) ustaw w handlerze: `res.status(201).json(obj)` (handler zwraca wtedy `undefined`).
Odpowiedzi błędów: `{ error, code, details? }`. Polskie komunikaty. **Nie wstawiaj w SQL ani w odpowiedzi nic poza tym, co opisano.** Dane osobowe (kontakt, telefon, płatności) zwracaj tylko w trasach `/admin/...`.
Każda trasa przyjmująca `:id` zasobu **sprawdza przynależność do turnieju** z URL (np. drużyna z `/teams/:id` istnieje → jej `tournamentId` jest używany do `assertWritable` w repo; trasy bez `:tid` w URL biorą turniej z zasobu).
Testy integracyjne: `const { startTestApp } = require('../test/helpers');` — zwraca `{ call(path,{method,body,auth,origin}), db, repos, service, auth, close }` (zalogowany jako `admin`; `call` zwraca `{status, json, text, headers}`). Zamykaj serwer (`close()`) na końcu testu. Dane testowe twórz przez API albo przez `repos.*` / SQL.
Przykładowe szybkie ustawienie turnieju w teście: `POST /admin/tournaments { year:2027, name:'Test', eventDate:'2027-06-27', settings:{ teamsCount:4, groupsCount:2, advancePerGroup:1, koSize:2, teamLimit:4, pitchCount:2 } }` (2 grupy po 2 drużyny, awans po 1 → finał).

## routes/admin-setup.js — `createAdminSetupRouter` (turnieje, drużyny, zawodnicy, sztab)

```text
GET    /tournaments                       → repos.tournaments.list()
POST   /tournaments                       body { year, name, eventDate?, settings? } → 201 service.createFromWizard(body, req.user.id)
GET    /tournaments/:tid                  → { tournament: repos.tournaments.get, checklist: service.checklist }
PUT    /tournaments/:tid/info             body { name?, year?, eventDate? } → repos.tournaments.updateInfo
PUT    /tournaments/:tid/settings         body = łatka ustawień → service.updateSettings(tid, body, req.user.id)
POST   /tournaments/:tid/activate         → repos.tournaments.activate
DELETE /tournaments/:tid                  → repos.tournaments.remove → { ok:true }
POST   /setup/validate                    body = ustawienia (teamsCount, groupsCount, advancePerGroup, koSize…) → { validation: engine.validateConfig(...), combinations: engine.validCombinations(teamsCount) }   // engine = require('../tournament')
GET    /tournaments/:tid/teams            → { teams: repos.teams.listTeams(tid, settings.teamLimit), teamLimit }   // ?roster=1 dodaje do każdej drużyny players i staff
POST   /tournaments/:tid/teams            body = dane drużyny (createTeam) → 201 drużyna
GET    /teams/:id                         → { team, players: listPlayers, staff: listStaff, maxPlayers }
PUT    /teams/:id                         body = łatka (updateTeam) + opcjonalnie expectedVersion → team
DELETE /teams/:id                         → { ok:true }
PUT    /teams/:id/players                 body { players:[{id?,name}] } → savePlayers(id, players, maxPlayers z ustawień turnieju) → { players }
PUT    /teams/:id/staff                   body { staff:[{role,firstName,lastName,phone}] } → { staff }
```
Walidacja typów w trasie: body musi być obiektem (`bodyOf`), `players`/`staff` tablicą (inaczej INVALID „Pole players musi być tablicą”). **Brak trasy archiwizacji** (dojdzie w fazie 5).

## routes/admin-groups.js — `createAdminGroupsRouter` (grupy, boiska, użytkownicy)

```text
GET  /tournaments/:tid/groups             → { groups: repos.groups.getGroups, unassigned: repos.groups.unassignedTeams, pitches: repos.groups.getPitches, groupPitch: repos.groups.getGroupPitchMap }
POST /tournaments/:tid/groups/slots       body { groupId, slotNo, teamId|null } → assignSlot (grupa musi należeć do turnieju :tid) → { ok:true }
PUT  /tournaments/:tid/pitches            body { names:[...] } → { pitches: repos.groups.setPitches }
PUT  /groups/:gid/pitch                   body { pitchId } → repos.groups.setGroupPitch → { ok:true }

GET  /users                               → { users: auth.listUsers() }
POST /users                               body { login, password } → 201 { user } (auth.createUser; hasło NIGDY w odpowiedzi ani w logach)
PUT  /users/:id/password                  body { password } → auth.setPassword → { ok:true }
PUT  /users/:id/active                    body { active:boolean } → auth.setActive → { ok:true }
```
Zapisy użytkowników trafiają do `audit` (`const { audit } = require('../db/db')`): `USER_CREATE`, `USER_PASSWORD`, `USER_ACTIVE` z `entityId`, **bez haseł** w `old/newValue`.

## routes/admin-schedule.js — `createAdminScheduleRouter` (terminarz, drabinka)

```text
GET  /tournaments/:tid/matches            → { now: service nowLocal (ctx.service.nowLocal()), matches: [ ...match, state: service.matchState(match, now) ] }
POST /tournaments/:tid/schedule/generate  → { matches: service.generateSchedule(tid, req.user.id) }
POST /tournaments/:tid/schedule/shift     body { fromCode, minutes, includePitchMates? } → service.shiftSchedule(...)  // { changed, warnings, matches }
PUT  /matches/:id/schedule                body { start?, pitchId?, expectedVersion? } → { match: repos.matches.updateMatchSchedule }   // godzina/boisko ręcznie
GET  /tournaments/:tid/knockout           → { qualified: service.qualified(tid), pairs: service.knockoutPairs(tid), matches: mecze nie-GROUP }
POST /tournaments/:tid/knockout/preview   body { pairs:[[ 'A1','B4' ],...] } → service.knockoutPreview(tid, pairs)   // { ok, errors, warnings, bracket?, sameGroup? }
POST /tournaments/:tid/knockout/confirm   body { pairs, startAt? } → service.confirmKnockout(tid, pairs, { startAt }, req.user.id)
```
`pairs` musi być tablicą tablic dwóch tekstów (inaczej INVALID); `minutes` liczba całkowita; `start` format `YYYY-MM-DDTHH:MM`.

## routes/admin-results.js — `createAdminResultsRouter` (wynik, tabele, strzelcy, wydruk)

```text
GET  /matches/:id/result                  → { match, team1:{ id, name, players:[{ id, name, goals }] }, team2:{ ... }, ownGoals:{ team1, team2 } }
                                            // players = WSZYSCY zawodnicy drużyny (repos.teams.listPlayers) z bramkami z repos.matches.getResult (0, gdy brak) — dane do okna wyniku; mecz bez znanych drużyn → INVALID
POST /matches/:id/result                  body { goals1, goals2, pen1?, pen2?, players1:[{playerId,goals}], players2:[...], own1, own2, expectedVersion? }
                                            → service.approveResult(match.tournamentId, id, body, req.user.id) → { match }
GET  /tournaments/:tid/standings          → { groups: service.standings(tid) }
PUT  /groups/:gid/override                body { orders:[[teamId,...]], reason? } → service.setStandingsOverride(tournamentId grupy, gid, orders, reason, req.user.id)   // tournamentId z repos.groups.getGroups… (znajdź grupę po id)
GET  /tournaments/:tid/scorers            → { scorers: repos.matches.topScorers(tid) }
GET  /tournaments/:tid/print              → HTML (Content-Type: text/html; charset=utf-8) z `renderProtocols` (print/protocol.js); ?scope=all (domyślnie) | group:A | match:KOD
```
Wydruk: dla każdego meczu z **obiema znanymi drużynami** zbierz `{ code, groupName, label (dla KO: 'Ćwierćfinał'/'Półfinał'/'Finał'/'Mecz o 3. miejsce'/'1/8 finału'), date (z start), start, endTime ('HH:MM' = start + durationMin; użyj `addMinutes` z `require('../tournament')`), pitchName, team1:{name, players:[imiona]}, team2:{...} }`; mecze bez znanych drużyn pomijaj. Nagłówki odpowiedzi: `Cache-Control: no-store`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`.
Przy `POST /matches/:id/result` liczby `goals*`, `own*` i `playerId`/`goals` w tablicach to liczby całkowite (walidację szczegółową robi silnik i repo; trasa sprawdza tylko, że tablice są tablicami, a body obiektem).

## routes/public.js — `createPublicRouter` (publiczne, tylko GET, bez danych osobowych)

```text
GET /state            → stan aktywnego turnieju: service.publicState(activeId).state; nagłówek ETag = ... .etag; gdy If-None-Match == etag → 304 (bez ciała). Cache-Control: no-cache. Brak aktywnego turnieju → 404 { error:'Brak aktywnego turnieju' }
GET /teams            → { teams: repos.teams.listPublicTeams(activeId, teamLimit) }  (tylko listNo, registeredAt, name, isReserve); brak aktywnego → 404
GET /archive          → { editions: repos.tournaments.listArchive() }
GET /archive/:year    → obiekt archiwum (repos.tournaments.getArchive) najnowszego zarchiwizowanego turnieju z tego roku; brak → 404
```
Limiter: `express-rate-limit` (60 żądań/min/IP, `standardHeaders:true, legacyHeaders:false`) na całym routerze publicznym. Wszystkie trasy publiczne nigdy nie zwracają telefonów, kontaktów, płatności ani protokołów drużyn — przetestuj to (przeszukaj odpowiedź tekstem telefonu wpisanym w drużynie).


## Publiczne `/t/*` (uzupełnienie)
- `GET /t/state` — zawiera także `location` i `announcements` (`[{text,url}]`).
- `GET /t/teams` — `{ teamLimit, teams:[…] }`.
- `GET /t/archive`, `GET /t/archive/:year` — zarchiwizowane edycje (schemaVersion 2).
- Strona edycji `/memorial-<rok>` (poza 2026) to wspólny szablon `turniej.html`, który czyta powyższe trasy.
