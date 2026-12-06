# Admin panel view contract

Look: dark theme, like the 2026 site (class catalog at the top of `admin.css`); side menu at >= 900 px; on phones, a bottom bar with „Więcej” (More). Points in tables are fixed at 3/1/0 (there are no fields for them in the panel). Setup wizard (Kreator): step 3 covers only the starting phase of the knockout stage and the 3rd-place match. Settings (Ustawienia): the „Faza pucharowa od” (knockout phase from) list replaces the separate advancement and team-count fields. The `announcements` setting (list `{text,url?}`, up to 10) is shown on the edition page.

The panel is static HTML + plain JS (no bundler, no external libraries, no framework). Shell and library: `admin/lib.js` (do not edit); styles: `admin/admin.css` (do not edit; view-specific styles only via classes added in `admin/views/<view>.css` **if really needed** — that file would have to be added to `index.html`, so **prefer the classes from admin.css**: `card, grid two|three, row, row end, btn primary|danger|ghost|small, badge ok|warn|err|accent|muted, field, form-grid, inline, table-wrap + table.t, match-row, bracket, muted, error`).

## View

A file `admin/views/<name>.js` is an IIFE that registers the view: `Admin.register('<id>', { async render(container, ctx) { ... } })`.
`container` — an empty `<div class="view">` (the `<h2>` title is added by the shell). `ctx = { tid, tournament, checklist, readOnly, refresh }`:
`tid` — ID of the selected tournament (for the `tournaments` and `users` views it may be `null`), `tournament` — details from `GET /admin/tournaments/:tid` (`{ id, year, name, eventDate, status:'DRAFT|ACTIVE|ARCHIVED', settings, ... }`),
`checklist` — checklist (see below), `readOnly` — **tournament archived: disable all write controls** (hide write buttons or set them to `disabled`), `refresh()` — re-render the current view after a data change.
The view builds the DOM and returns (it may be `async`). Catch errors from `Admin.api` with `Admin.busy(btn, async () => {...})` (blocks the button and shows the error as a toast) or with `try/catch` + `Admin.fail(e)`.
After a successful save: `Admin.toast('Zapisano')` (Saved) and — if the data on screen changed — `ctx.refresh()`.

## `window.Admin` (lib.js)

```text
Admin.api(method, path, body?) → Promise<json>           // path WITHOUT the /push-api prefix, e.g. '/admin/tournaments/1/teams'; HTTP error → Error(.status,.code,.details)
Admin.el(tag, attrs?, ...children) → HTMLElement          // attrs: class, text, dataset:{}, onclick/onchange/oninput… (functions), the rest as attributes; children: text/Node/arrays/null
Admin.esc(str) → string                                   // escape HTML (use only when you must build a string with HTML — prefer Admin.el)
Admin.clear(node)
Admin.toast(msg, 'ok'|'error') · Admin.fail(err) · Admin.errorText(err) · Admin.busy(button, asyncFn)
Admin.modal({ title, body:Node, actions:[{ label, primary?, danger?, onClick? }], wide?, onClose? }) → { close, el }   // onClick returns false to prevent closing
Admin.confirm(message, { okLabel?, danger? }) → Promise<boolean>
Admin.fmtTime(ts) → 'HH:MM' · Admin.fmtDate(ts) → 'DD.MM.RRRR' · Admin.stageLabel(stage) · Admin.stateLabel(state)
Admin.navigate(viewId) · Admin.refresh() · Admin.tid() · Admin.select(tournamentId)   // select: selects the tournament and reloads the tournament list and the view
Admin.openResultModal(matchId, onDone?)                    // defined in views/result-modal.js; called by the Start and Terminarz (Schedule) views
```

## Rules (mandatory)

- **Zero `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`/`eval` with data.** Insert data (team names, player names, notes) via `Admin.el(..., text)`/`textContent`/`value`. Static HTML without data may be built only with `Admin.el`.
- Accessibility and phones: every field has `<label class="field"><span>…</span>input</label>`, buttons have text (not icon-only without an `aria-label`), the layout works from 360 px width (classes `grid`, `form-grid`, `table-wrap`).
- All UI text is in Polish. Numbers are entered as `type="number"` with `min`; on save convert them to integers (`Number`); empty → `0`/`null` depending on the endpoint.
- Versions (optimistic locking): teams and matches have `version`; on PUT/POST pass `expectedVersion` from the most recently fetched data. A `409` response → show the message and call `ctx.refresh()`.
- No own `fetch` — always `Admin.api`. No global variables beyond `window.Admin` (IIFE).

## API (summary of responses; full description: `push-server/routes/contract.md`)

```text
GET  /admin/tournaments → [{ id, year, name, eventDate, status, createdAt, archivedAt }]
GET  /admin/tournaments/:tid → { tournament:{ id, year, name, eventDate, status, settings:{ teamsCount, groupsCount, advancePerGroup, koSize, thirdPlaceMatch, startTime, matchMinutes, koMatchMinutes, finalMinutes, breakMinutes, maxPlayers, teamLimit, pitchCount } },
                                  checklist:{ teams:{done,have,need}, groups:{done,filled,total}, pitches:{done}, schedule:{done,matches}, knockout:{done,matches}, progress:{ groupApproved, groupTotal, koApproved, koTotal } } }
POST /admin/tournaments { year, name, eventDate, settings } → 201 tournament        PUT /admin/tournaments/:tid/info { name, year, eventDate }        PUT /admin/tournaments/:tid/settings { patch }
POST /admin/tournaments/:tid/activate · DELETE /admin/tournaments/:tid (draft only)
POST /admin/setup/validate { teamsCount, groupsCount, advancePerGroup, koSize } → { validation:{ ok, errors[], groupSizes, koSize }, combinations:[{ groupsCount, groupSizes, advancePerGroup, koSize }] }

GET  /admin/tournaments/:tid/teams?roster=1 → { teamLimit, teams:[{ id, name, registeredAt, contactPerson, phone, peopleCount, feeAmount, paid, payMethod, protocolStatus('BRAK'|'PRZYPOMNIANO'|'JEST'|'WPISANY'), note, version, listNo, isReserve, players:[{id,name,position}], staff:[{id,role,firstName,lastName,phone}] }] }
POST /admin/tournaments/:tid/teams { name, contactPerson?, phone?, peopleCount?, feeAmount?, paid?, payMethod?, protocolStatus?, note?, registeredAt? } → 201 team
GET  /admin/teams/:id → { team, players, staff, maxPlayers }      PUT /admin/teams/:id { …fields…, expectedVersion } → team      DELETE /admin/teams/:id
PUT  /admin/teams/:id/players { players:[{ id?, name }] } → { players }      PUT /admin/teams/:id/staff { staff:[{ role:'COACH'|'MANAGER', firstName, lastName, phone }] } → { staff }

GET  /admin/tournaments/:tid/groups → { groups:[{ id, name, size, pitchId, slots:[{ slotNo, teamId|null }] }], unassigned:[{id,name}], pitches:[{id,name,position}], groupPitch:{ [groupId]: pitchId } }
POST /admin/tournaments/:tid/groups/slots { groupId, slotNo, teamId|null }        PUT /admin/tournaments/:tid/pitches { names:[…] } → { pitches }        PUT /admin/groups/:gid/pitch { pitchId }

GET  /admin/tournaments/:tid/matches → { now:'YYYY-MM-DDTHH:MM', matches:[{ id, code, stage, groupId, groupName, pitchId, pitchName, round, slot, pairNo, team1Id, team2Id, team1Name, team2Name, src1, src2, start, durationMin, goals1, goals2, pen1, pen2, winnerId, approved, approvedAt, version, state }] }   // state: scheduled|in_progress|awaiting_result|approved
POST /admin/tournaments/:tid/schedule/generate → { matches }        POST /admin/tournaments/:tid/schedule/shift { fromCode, minutes, includePitchMates? } → { changed, warnings, matches }        PUT /admin/matches/:id/schedule { start?, pitchId?, expectedVersion? } → { match }
GET  /admin/tournaments/:tid/knockout → { qualified:['A1',…], pairs:[['A1','B4'],…], matches:[…] }        POST …/knockout/preview { pairs } → { ok, errors, warnings, qualified, bracket?:[{id,stage,pairNo,src1,src2}], sameGroup?:{ meetings:[{a,b,stage}], earliest } }        POST …/knockout/confirm { pairs, startAt? } → { warnings, matches }
GET  /admin/matches/:id/result → { match, team1:{ id, name, players:[{id,name,goals}] }, team2:{…}, ownGoals:{ team1, team2 } }
POST /admin/matches/:id/result { goals1, goals2, pen1?, pen2?, players1:[{playerId,goals}], players2:[…], own1, own2, expectedVersion } → { match }     // 400 with details[] on a mismatch; 409 on a wrong version
GET  /admin/tournaments/:tid/standings → { groups:[{ groupId, name, rows:[{ teamId, teamName, played, wins, draws, losses, gf, ga, gd, points, position, tied }], needsDecision:[[{teamId,teamName}]] }] }
PUT  /admin/groups/:gid/override { orders:[[teamId,…]], reason? }        GET /admin/tournaments/:tid/scorers → { scorers:[{ playerId, name, teamId, teamName, total, byStage:{GROUP,R16,QF,SF,THIRD,FINAL} }] }
GET  /admin/tournaments/:tid/print?scope=all|group:A|match:CODE → HTML (open in a new tab: window.open(Admin.API + '/admin/tournaments/ID/print?scope=all', '_blank'))
GET  /admin/users → { users:[{ id, login, active, createdAt, lastLogin }] }      POST /admin/users { login, password } → 201 { user }      PUT /admin/users/:id/password { password }      PUT /admin/users/:id/active { active }
```

Tournament time is the text `'YYYY-MM-DDTHH:MM'` (local); you insert it into a `datetime-local` field unchanged, and you send the value read back the same way (16 characters long).

## Archive, backup, announcements
```text
POST /admin/tournaments/:tid/archive → { ok, summary }      // requires an approved final; afterwards the tournament is read-only
GET  /admin/tournaments/:tid/archive.json → file memorial-<year>.json (without personal data)
GET  /admin/backup → full copy of the SQLite database (contains admin password hashes — treat as a secret)
PUT  /admin/tournaments/:tid/settings { announcements:[{ text, url? }] }   // url empty or https://
```
