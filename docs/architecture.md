# Architecture

```text
Browser / PWA
      │ HTTPS (Cloudflare / reverse proxy)
      ▼
┌─────────────┐   /push-api/*   ┌──────────────────────┐
│ web (nginx) │ ───────────────▶│ push-server (Node 24)│
│ static      │                 │ Express + SQLite     │
│ pages       │                 │ web push             │
└─────────────┘                 └──────────┬───────────┘
                                           │ push-data volume
                                           ▼
                          tournament.db, subscriptions, DB backups
```

Two containers (`docker-compose.yml`): **web** (unprivileged nginx, container port 8080 → host 8082) and **push-server**. Both run with a read-only filesystem, `cap_drop: ALL` and `no-new-privileges`.

## Pages

| URL | What it is |
|-----|-----------|
| `/` | Permanent landing page (`home.html`) — sign-ups, list of editions |
| `/memorial-2026` | Frozen page of the first edition (data from `assets/data/editions/2026.json`) |
| `/memorial-<year>` | Every later edition: the same template `turniej.html`, data from the API |
| `/admin/` | Tournament admin panel (static JS, account login) |

`turniej.html` uses the layout of the 2026 page. It reads `/push-api/t/state` while the tournament is running and `/push-api/t/archive/<year>` after archiving, and refreshes every 30 s. The **year identifies an edition** (its URL), so two tournaments cannot share a year.

## Server (`push-server`)

- **Database:** SQLite (`node:sqlite`) in `DATA_DIR/tournament.db`: tournaments, teams, players, groups, matches, results, accounts, sessions, audit log.
- **Tournament engine** (`tournament/`): pure functions — group fixtures, standings, knockout bracket, schedule. Tested without a database.
- **Layers:** `db/repo/*` (queries) → `service/tournament.js` (rules) → `routes/*` (thin HTTP routes). Writes use optimistic locking (`version`, HTTP 409 on conflict).
- **Match result:** a team's goals = sum of its players' goals + the opponent's own goals; a knockout draw needs different penalty scores. Match state (scheduled / in progress / awaiting result / approved) is derived from time and approval.
- **Points:** 3 / 1 / 0, hard-coded.
- **Notifications:** `notify/events.js` — tournament start, half and end of the group stage, matches of subscribed teams, final, top scorer, end of tournament. Each is sent at most once. Team subscriptions are matched by team name.
- **Public API:** `/t/state`, `/t/teams`, `/t/archive`, `/t/archive/:year`. **Admin API:** `/admin/*` (session required). Route reference: `push-server/routes/contract.md`.
- **Legacy routes** (push subscriptions, `/teams-list`, weather, feedback form) work as in 2026; the Google Sheets sources (`CSV_URL…`) are optional and only needed for the old edition.

## Admin panel

Plain JS, no libraries, no `innerHTML` with data. Views live in `admin/views/`, shared helpers (`Admin.api`, dialogs, toasts) in `admin/lib.js`, styling in `admin/admin.css`. Contract: `admin/contract.md`.
