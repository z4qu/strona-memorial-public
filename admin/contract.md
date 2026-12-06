# Kontrakt widoków panelu admina

Wygląd: ciemny motyw jak strona 2026 (katalog klas na górze `admin.css`); menu boczne >= 900 px, na telefonie dolny pasek z „Więcej”. Punkty w tabelach są na stałe 3/1/0 (brak pól w panelu). Kreator: krok 3 to tylko faza startowa pucharów i mecz o 3. miejsce; Ustawienia: lista „Faza pucharowa od” zamiast osobnych pól awansu i liczby drużyn. Ustawienie `announcements` (lista `{text,url?}`, do 10) trafia na stronę edycji.

Panel to statyczny HTML + czysty JS (bez bundlera, bez bibliotek zewnętrznych, bez frameworka). Powłoka i biblioteka: `admin/lib.js` (nie edytuj), style: `admin/admin.css` (nie edytuj; własne style widoku
tylko przez klasy dodane w pliku `admin/views/<widok>.css` **jeśli naprawdę potrzebne** — plik trzeba by dopisać do `index.html`, więc **preferuj klasy z admin.css**: `card, grid two|three, row, row end, btn primary|danger|ghost|small, badge ok|warn|err|accent|muted, field, form-grid, inline, table-wrap + table.t, match-row, bracket, muted, error`).

## Widok

Plik `admin/views/<nazwa>.js` to IIFE rejestrujące widok: `Admin.register('<id>', { async render(container, ctx) { ... } })`.
`container` — pusty `<div class="view">` (tytuł `<h2>` dodaje powłoka). `ctx = { tid, tournament, checklist, readOnly, refresh }`:
`tid` — id wybranego turnieju (dla widoków `tournaments` i `users` może być `null`), `tournament` — szczegóły z `GET /admin/tournaments/:tid` (`{ id, year, name, eventDate, status:'DRAFT|ACTIVE|ARCHIVED', settings, ... }`),
`checklist` — lista kontrolna (patrz niżej), `readOnly` — **turniej zarchiwizowany: wyłącz wszystkie kontrolki zapisu** (przyciski zapisu ukryj lub `disabled`), `refresh()` — przerysuj bieżący widok po zmianie danych.
Widok buduje DOM i zwraca (może być `async`). Błędy z `Admin.api` łap: `Admin.busy(btn, async () => {...})` (blokuje przycisk, pokazuje błąd jako toast) albo `try/catch` + `Admin.fail(e)`.
Po udanym zapisie: `Admin.toast('Zapisano')` i — gdy dane na ekranie się zmieniły — `ctx.refresh()`.

## `window.Admin` (lib.js)

```text
Admin.api(method, path, body?) → Promise<json>           // path BEZ prefiksu /push-api, np. '/admin/tournaments/1/teams'; błąd HTTP → Error(.status,.code,.details)
Admin.el(tag, attrs?, ...children) → HTMLElement          // attrs: class, text, dataset:{}, onclick/onchange/oninput… (funkcje), pozostałe jako atrybuty; dzieci: tekst/Node/tablice/null
Admin.esc(str) → string                                   // escape HTML (używaj tylko gdy musisz budować napis z HTML — preferuj Admin.el)
Admin.clear(node)
Admin.toast(msg, 'ok'|'error') · Admin.fail(err) · Admin.errorText(err) · Admin.busy(button, asyncFn)
Admin.modal({ title, body:Node, actions:[{ label, primary?, danger?, onClick? }], wide?, onClose? }) → { close, el }   // onClick zwraca false, by nie zamykać
Admin.confirm(message, { okLabel?, danger? }) → Promise<boolean>
Admin.fmtTime(ts) → 'HH:MM' · Admin.fmtDate(ts) → 'DD.MM.RRRR' · Admin.stageLabel(stage) · Admin.stateLabel(state)
Admin.navigate(viewId) · Admin.refresh() · Admin.tid() · Admin.select(tournamentId)   // select: wybiera turniej i przeładowuje listę turniejów oraz widok
Admin.openResultModal(matchId, onDone?)                    // definiuje views/result-modal.js; wołają je widoki Start i Terminarz
```

## Zasady (obowiązkowe)

- **Zero `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`/`eval` z danymi.** Dane (nazwy drużyn, zawodników, notatki) wstawiaj przez `Admin.el(..., tekst)`/`textContent`/`value`. Statyczny HTML bez danych wolno budować tylko z `Admin.el`.
- Dostępność i telefon: każde pole ma `<label class="field"><span>…</span>input</label>`, przyciski mają tekst (nie same ikony bez `aria-label`), układ działa od 360 px szerokości (klasy `grid`, `form-grid`, `table-wrap`).
- Wszystko po polsku. Liczby wpisywane jako `type="number"` z `min`; przy zapisie konwertuj na liczby całkowite (`Number`), puste → `0`/`null` wg endpointu.
- Wersje (optymistyczna blokada): drużyny i mecze mają `version`; przy PUT/POST podawaj `expectedVersion` z ostatnio pobranych danych. Odpowiedź `409` → pokaż komunikat i `ctx.refresh()`.
- Brak własnego `fetch` — zawsze `Admin.api`. Brak globalnych zmiennych poza `window.Admin` (IIFE).

## API (skrót odpowiedzi; pełny opis: `push-server/routes/contract.md`)

```text
GET  /admin/tournaments → [{ id, year, name, eventDate, status, createdAt, archivedAt }]
GET  /admin/tournaments/:tid → { tournament:{ id, year, name, eventDate, status, settings:{ teamsCount, groupsCount, advancePerGroup, koSize, thirdPlaceMatch, startTime, matchMinutes, koMatchMinutes, finalMinutes, breakMinutes, maxPlayers, teamLimit, pitchCount } },
                                  checklist:{ teams:{done,have,need}, groups:{done,filled,total}, pitches:{done}, schedule:{done,matches}, knockout:{done,matches}, progress:{ groupApproved, groupTotal, koApproved, koTotal } } }
POST /admin/tournaments { year, name, eventDate, settings } → 201 tournament        PUT /admin/tournaments/:tid/info { name, year, eventDate }        PUT /admin/tournaments/:tid/settings { łatka }
POST /admin/tournaments/:tid/activate · DELETE /admin/tournaments/:tid (tylko szkic)
POST /admin/setup/validate { teamsCount, groupsCount, advancePerGroup, koSize } → { validation:{ ok, errors[], groupSizes, koSize }, combinations:[{ groupsCount, groupSizes, advancePerGroup, koSize }] }

GET  /admin/tournaments/:tid/teams?roster=1 → { teamLimit, teams:[{ id, name, registeredAt, contactPerson, phone, peopleCount, feeAmount, paid, payMethod, protocolStatus('BRAK'|'PRZYPOMNIANO'|'JEST'|'WPISANY'), note, version, listNo, isReserve, players:[{id,name,position}], staff:[{id,role,firstName,lastName,phone}] }] }
POST /admin/tournaments/:tid/teams { name, contactPerson?, phone?, peopleCount?, feeAmount?, paid?, payMethod?, protocolStatus?, note?, registeredAt? } → 201 team
GET  /admin/teams/:id → { team, players, staff, maxPlayers }      PUT /admin/teams/:id { …pola…, expectedVersion } → team      DELETE /admin/teams/:id
PUT  /admin/teams/:id/players { players:[{ id?, name }] } → { players }      PUT /admin/teams/:id/staff { staff:[{ role:'COACH'|'MANAGER', firstName, lastName, phone }] } → { staff }

GET  /admin/tournaments/:tid/groups → { groups:[{ id, name, size, pitchId, slots:[{ slotNo, teamId|null }] }], unassigned:[{id,name}], pitches:[{id,name,position}], groupPitch:{ [groupId]: pitchId } }
POST /admin/tournaments/:tid/groups/slots { groupId, slotNo, teamId|null }        PUT /admin/tournaments/:tid/pitches { names:[…] } → { pitches }        PUT /admin/groups/:gid/pitch { pitchId }

GET  /admin/tournaments/:tid/matches → { now:'YYYY-MM-DDTHH:MM', matches:[{ id, code, stage, groupId, groupName, pitchId, pitchName, round, slot, pairNo, team1Id, team2Id, team1Name, team2Name, src1, src2, start, durationMin, goals1, goals2, pen1, pen2, winnerId, approved, approvedAt, version, state }] }   // state: scheduled|in_progress|awaiting_result|approved
POST /admin/tournaments/:tid/schedule/generate → { matches }        POST /admin/tournaments/:tid/schedule/shift { fromCode, minutes, includePitchMates? } → { changed, warnings, matches }        PUT /admin/matches/:id/schedule { start?, pitchId?, expectedVersion? } → { match }
GET  /admin/tournaments/:tid/knockout → { qualified:['A1',…], pairs:[['A1','B4'],…], matches:[…] }        POST …/knockout/preview { pairs } → { ok, errors, warnings, qualified, bracket?:[{id,stage,pairNo,src1,src2}], sameGroup?:{ meetings:[{a,b,stage}], earliest } }        POST …/knockout/confirm { pairs, startAt? } → { warnings, matches }
GET  /admin/matches/:id/result → { match, team1:{ id, name, players:[{id,name,goals}] }, team2:{…}, ownGoals:{ team1, team2 } }
POST /admin/matches/:id/result { goals1, goals2, pen1?, pen2?, players1:[{playerId,goals}], players2:[…], own1, own2, expectedVersion } → { match }     // 400 z details[] przy niezgodności; 409 przy złej wersji
GET  /admin/tournaments/:tid/standings → { groups:[{ groupId, name, rows:[{ teamId, teamName, played, wins, draws, losses, gf, ga, gd, points, position, tied }], needsDecision:[[{teamId,teamName}]] }] }
PUT  /admin/groups/:gid/override { orders:[[teamId,…]], reason? }        GET /admin/tournaments/:tid/scorers → { scorers:[{ playerId, name, teamId, teamName, total, byStage:{GROUP,R16,QF,SF,THIRD,FINAL} }] }
GET  /admin/tournaments/:tid/print?scope=all|group:A|match:KOD → HTML (otwieraj w nowej karcie: window.open(Admin.API + '/admin/tournaments/ID/print?scope=all', '_blank'))
GET  /admin/users → { users:[{ id, login, active, createdAt, lastLogin }] }      POST /admin/users { login, password } → 201 { user }      PUT /admin/users/:id/password { password }      PUT /admin/users/:id/active { active }
```

Czas turnieju to tekst `'YYYY-MM-DDTHH:MM'` (lokalny); do pola `datetime-local` wstawiasz go bez zmian, a odczytaną wartość wysyłasz tak samo (długość 16 znaków).

## Archiwum, kopia, ogłoszenia
```text
POST /admin/tournaments/:tid/archive → { ok, summary }      // wymaga zatwierdzonego finału; potem turniej tylko do odczytu
GET  /admin/tournaments/:tid/archive.json → plik memorial-<rok>.json (bez danych osobowych)
GET  /admin/backup → pełna kopia bazy SQLite (zawiera hashe haseł adminów — traktuj jak sekret)
PUT  /admin/tournaments/:tid/settings { announcements:[{ text, url? }] }   // url pusty albo https://
```
