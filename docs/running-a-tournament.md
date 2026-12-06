# Running a tournament

Panel: `/admin/`. Accounts are added in **Użytkownicy** (Users); all accounts have full access, there are no roles. Pick the tournament from the list at the top. The **Start** screen always suggests the next step. (The panel UI is in Polish; Polish names are given in parentheses.)

## Before the tournament

1. **Turnieje → Nowy turniej** (wizard, 5 steps):
   - Tournament: name, year, date, start time.
   - Teams and groups: number of teams, number of groups, limits (players per team, places on the main list).
   - Knockout stage: pick the starting round (final / semi-finals / quarter-finals / round of 16) and whether to play a third-place match. The list adapts to the number of teams and groups.
   - Pitches and timing: number of pitches, match lengths, break.
   - Summary.
2. **Drużyny (Teams)** — sign-ups, contact, fee, protocol, players and staff. Teams over the limit go on the reserve list.
3. **Grupy (Groups)** — assign teams to group slots and groups to pitches.
4. **Terminarz (Schedule)** → *Generuj terminarz*. After this the structure is locked. Times and pitches can be edited per match, and later matches can be shifted with one command.
5. **Turnieje → Aktywuj (Activate)** — the page `/memorial-<year>` starts showing the tournament and subscribers get notifications.
6. **Ustawienia → Ogłoszenia (Settings → Announcements)** — short messages on the tournament page (one line = one announcement; a link goes after ` | `, `https://` only).

## On the day

- **Schedule** — *Wpisz wynik* (enter result) on a match: team goals and player goals (−/+ buttons), own goals separately, penalties for a knockout draw. The panel checks consistency (team goals = sum of player goals + opponent's own goals). *Zatwierdź* (approve) publishes the result; until then the match shows as "awaiting result".
- **Correcting** an approved result is possible; the panel warns if the change would alter qualification or pairings.
- **Tables and scorers** — group tables and top scorers. On a tie in points the panel asks for a decision on the order.
- **Knockout stage** — when groups are finished the panel proposes pairings (group places, e.g. A1–B4); you can change and confirm them. It warns if the first round pairs teams from the same group.
- **Printing protocols** (Schedule → *Drukuj protokoły*) — fouls are recorded on paper only.
- Every change is written to the audit log (who, what, when).

## After the tournament

**Turnieje → Archiwizuj (Archive)** (requires an approved final). The tournament becomes read-only and `/memorial-<year>` reads from the archive. The archive file without personal data can be downloaded from the panel. See [editions-and-data.md](editions-and-data.md).
