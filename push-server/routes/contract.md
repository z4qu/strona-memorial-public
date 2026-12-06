# HTTP routes contract (phase 2, wave 2)

Routes are factories `createXRouter(ctx)`, where `ctx = { db, repos, auth, service }`:
`repos = { teams, groups, tournaments, matches }` (see `db/repo/contract.md`), `service` = `service/tournament.js` (functions: `createFromWizard, updateSettings, checklist, generateSchedule, shiftSchedule, qualified, knockoutPairs, knockoutPreview, confirmKnockout, refreshKnockout, standings, setStandingsOverride, approveResult, publicState, matchState`),
`auth` = `auth/auth.js` (among others `createUser, listUsers, setPassword, setActive`). They return an `express.Router()`; admin routers are mounted **after** `auth.originGuard` and `auth.requireAuth` (session in `req.user = { id, login }`); do not check this yourself.
All routes use helpers from `routes/http.js`: `handle(fn)` (returned value → JSON 200; a `DomainError` exception → status by code: INVALID 400, NOT_FOUND 404, CONFLICT 409), `intId(value, label)`, `bodyOf(req)`. Set a custom status (e.g. 201) in the handler: `res.status(201).json(obj)` (the handler then returns `undefined`).
Error responses: `{ error, code, details? }`. Polish messages. **Do not put anything into SQL or into a response beyond what is described.** Personal data (contact, phone, payments) is returned only in `/admin/...` routes.
Every route that takes a resource `:id` **checks that it belongs to the tournament** from the URL (e.g. a team from `/teams/:id` exists → its `tournamentId` is used for `assertWritable` in the repo; routes without `:tid` in the URL take the tournament from the resource).
Integration tests: `const { startTestApp } = require('../test/helpers');` — returns `{ call(path,{method,body,auth,origin}), db, repos, service, auth, close }` (logged in as `admin`; `call` returns `{status, json, text, headers}`). Close the server (`close()`) at the end of the test. Create test data via the API or via `repos.*` / SQL.
Example quick tournament setup in a test: `POST /admin/tournaments { year:2027, name:'Test', eventDate:'2027-06-27', settings:{ teamsCount:4, groupsCount:2, advancePerGroup:1, koSize:2, teamLimit:4, pitchCount:2 } }` (2 groups of 2 teams, 1 advancing per group → final).

## routes/admin-setup.js — `createAdminSetupRouter` (tournaments, teams, players, staff)

```text
GET    /tournaments                       → repos.tournaments.list()
POST   /tournaments                       body { year, name, eventDate?, settings? } → 201 service.createFromWizard(body, req.user.id)
GET    /tournaments/:tid                  → { tournament: repos.tournaments.get, checklist: service.checklist }
PUT    /tournaments/:tid/info             body { name?, year?, eventDate? } → repos.tournaments.updateInfo
PUT    /tournaments/:tid/settings         body = settings patch → service.updateSettings(tid, body, req.user.id)
POST   /tournaments/:tid/activate         → repos.tournaments.activate
DELETE /tournaments/:tid                  → repos.tournaments.remove → { ok:true }
POST   /setup/validate                    body = settings (teamsCount, groupsCount, advancePerGroup, koSize…) → { validation: engine.validateConfig(...), combinations: engine.validCombinations(teamsCount) }   // engine = require('../tournament')
GET    /tournaments/:tid/teams            → { teams: repos.teams.listTeams(tid, settings.teamLimit), teamLimit }   // ?roster=1 adds players and staff to each team
POST   /tournaments/:tid/teams            body = team data (createTeam) → 201 team
GET    /teams/:id                         → { team, players: listPlayers, staff: listStaff, maxPlayers }
PUT    /teams/:id                         body = patch (updateTeam) + optionally expectedVersion → team
DELETE /teams/:id                         → { ok:true }
PUT    /teams/:id/players                 body { players:[{id?,name}] } → savePlayers(id, players, maxPlayers from the tournament settings) → { players }
PUT    /teams/:id/staff                   body { staff:[{role,firstName,lastName,phone}] } → { staff }
```
Type validation in the route: body must be an object (`bodyOf`); `players`/`staff` must be arrays (otherwise INVALID „Pole players musi być tablicą” (Field players must be an array)). **No archive route** (coming in phase 5).

## routes/admin-groups.js — `createAdminGroupsRouter` (groups, pitches, users)

```text
GET  /tournaments/:tid/groups             → { groups: repos.groups.getGroups, unassigned: repos.groups.unassignedTeams, pitches: repos.groups.getPitches, groupPitch: repos.groups.getGroupPitchMap }
POST /tournaments/:tid/groups/slots       body { groupId, slotNo, teamId|null } → assignSlot (group must belong to tournament :tid) → { ok:true }
PUT  /tournaments/:tid/pitches            body { names:[...] } → { pitches: repos.groups.setPitches }
PUT  /groups/:gid/pitch                   body { pitchId } → repos.groups.setGroupPitch → { ok:true }

GET  /users                               → { users: auth.listUsers() }
POST /users                               body { login, password } → 201 { user } (auth.createUser; the password is NEVER in the response or in logs)
PUT  /users/:id/password                  body { password } → auth.setPassword → { ok:true }
PUT  /users/:id/active                    body { active:boolean } → auth.setActive → { ok:true }
```
Writes to users go to `audit` (`const { audit } = require('../db/db')`): `USER_CREATE`, `USER_PASSWORD`, `USER_ACTIVE` with `entityId`, **without passwords** in `old/newValue`.

## routes/admin-schedule.js — `createAdminScheduleRouter` (schedule, knockout)

```text
GET  /tournaments/:tid/matches            → { now: service nowLocal (ctx.service.nowLocal()), matches: [ ...match, state: service.matchState(match, now) ] }
POST /tournaments/:tid/schedule/generate  → { matches: service.generateSchedule(tid, req.user.id) }
POST /tournaments/:tid/schedule/shift     body { fromCode, minutes, includePitchMates? } → service.shiftSchedule(...)  // { changed, warnings, matches }
PUT  /matches/:id/schedule                body { start?, pitchId?, expectedVersion? } → { match: repos.matches.updateMatchSchedule }   // start time/pitch set manually
GET  /tournaments/:tid/knockout           → { qualified: service.qualified(tid), pairs: service.knockoutPairs(tid), matches: non-GROUP matches }
POST /tournaments/:tid/knockout/preview   body { pairs:[[ 'A1','B4' ],...] } → service.knockoutPreview(tid, pairs)   // { ok, errors, warnings, bracket?, sameGroup? }
POST /tournaments/:tid/knockout/confirm   body { pairs, startAt? } → service.confirmKnockout(tid, pairs, { startAt }, req.user.id)
```
`pairs` must be an array of arrays of two strings (otherwise INVALID); `minutes` is an integer; `start` format `YYYY-MM-DDTHH:MM`.

## routes/admin-results.js — `createAdminResultsRouter` (results, standings, scorers, print)

```text
GET  /matches/:id/result                  → { match, team1:{ id, name, players:[{ id, name, goals }] }, team2:{ ... }, ownGoals:{ team1, team2 } }
                                            // players = ALL players of the team (repos.teams.listPlayers) with goals from repos.matches.getResult (0 if none) — data for the result window; a match without known teams → INVALID
POST /matches/:id/result                  body { goals1, goals2, pen1?, pen2?, players1:[{playerId,goals}], players2:[...], own1, own2, expectedVersion? }
                                            → service.approveResult(match.tournamentId, id, body, req.user.id) → { match }
GET  /tournaments/:tid/standings          → { groups: service.standings(tid) }
PUT  /groups/:gid/override                body { orders:[[teamId,...]], reason? } → service.setStandingsOverride(tournamentId of the group, gid, orders, reason, req.user.id)   // tournamentId from repos.groups.getGroups… (find the group by id)
GET  /tournaments/:tid/scorers            → { scorers: repos.matches.topScorers(tid) }
GET  /tournaments/:tid/print              → HTML (Content-Type: text/html; charset=utf-8) produced by renderProtocols (print/protocol.js); ?scope=all (default) | group:A | match:CODE
```
Printing: for each match with **both teams known**, collect `{ code, groupName, label (for KO: 'Ćwierćfinał' (Quarter-final) / 'Półfinał' (Semi-final) / 'Finał' (Final) / 'Mecz o 3. miejsce' (Third-place match) / '1/8 finału' (Round of 16)), date (from start), start, endTime ('HH:MM' = start + durationMin; use `addMinutes` from `require('../tournament')`), pitchName, team1:{name, players:[first names]}, team2:{...} }`; skip matches without known teams. Response headers: `Cache-Control: no-store`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'`.
For `POST /matches/:id/result` the numbers `goals*`, `own*` and `playerId`/`goals` inside the arrays are integers (detailed validation is done by the engine and the repo; the route only checks that the arrays are arrays and the body is an object).

## routes/public.js — `createPublicRouter` (public, GET only, no personal data)

```text
GET /state            → state of the active tournament: service.publicState(activeId).state; ETag header = ... .etag; when If-None-Match == etag → 304 (no body). Cache-Control: no-cache. No active tournament → 404 { error:'Brak aktywnego turnieju' }   // "No active tournament"
GET /teams            → { teams: repos.teams.listPublicTeams(activeId, teamLimit) }  (only listNo, registeredAt, name, isReserve); no active → 404
GET /archive          → { editions: repos.tournaments.listArchive() }
GET /archive/:year    → archive object (repos.tournaments.getArchive) of the most recently archived tournament from that year; none → 404
```
Limiter: `express-rate-limit` (60 requests/min/IP, `standardHeaders:true, legacyHeaders:false`) on the whole public router. All public routes never return phones, contacts, payments or team protocol data — test this (search the response for the phone text entered for a team).


## Public `/t/*` (supplement)
- `GET /t/state` — also includes `location` and `announcements` (`[{text,url}]`).
- `GET /t/teams` — `{ teamLimit, teams:[…] }`.
- `GET /t/archive`, `GET /t/archive/:year` — archived editions (schemaVersion 2).
- Edition page `/memorial-<year>` (except 2026) is the shared template `turniej.html`, which reads the routes above.
