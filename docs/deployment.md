# Deployment

## Local

```bash
cp push-server/.env.example push-server/.env
docker compose run --rm push-server node scripts/generate-keys.js
```

Put the generated `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` into `push-server/.env`. For testing over plain HTTP also set:

```env
SITE_URL=http://localhost:8082
COOKIE_SECURE=0
```

```bash
docker compose up --build -d
docker compose exec -it push-server node scripts/create-admin.js   # admin panel account (password: at least 12 characters)
```

Site: <http://localhost:8082>, admin panel: <http://localhost:8082/admin/>.

## Environment variables (`push-server/.env`)

| Variable | Meaning |
|----------|---------|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_EMAIL` | Web push keys — **do not change** them once subscribers exist, or subscriptions stop working |
| `SITE_URL` | Site address (the allowed `Origin` of the panel is derived from it) |
| `ADMIN_ORIGINS` | Extra allowed panel origins, comma separated (optional) |
| `COOKIE_SECURE` | `0` only for testing over HTTP; by default the session cookie is `Secure` |
| `STATS_API_KEY` | Key for statistics and test notifications (`docs/scripts/push-admin.sh`) |
| `TOURNAMENT_TZ` | Tournament time zone (default `Europe/Warsaw`) |
| `CF_TURNSTILE_SECRET`, `FEEDBACK_*` | Site feedback form (optional) |
| `CSV_URL` and related | Only for the old Google Sheets edition (optional) |

`push-server/.env` stays on the server and is never committed.

## Production

There are two variants of `deploy.sh`:

- **Code repository only** (`./deploy.sh` in this repository): pulls from GitHub (`--ff-only`), builds the images, starts the stack, checks the site and the API, prunes old images.
- **Private data repository** (next to the code repository; used in production): the same plus syncing data and secrets, and a `backup` command.

```bash
./deploy.sh            # pull, build, start, health-check site and API
./deploy.sh status     # container status
./deploy.sh logs push-server
./deploy.sh restart
./deploy.sh backup     # (private variant) copy the tournament DB to ../backups
```

Neither script runs `docker compose down` or removes volumes. Do not run `docker system prune --volumes` on a server hosting other apps.

First run: create an admin account — `docker compose exec -it push-server node scripts/create-admin.js` (from the code repository directory, Compose project `strona-memorial`).

## Backups

`./deploy.sh backup` (private variant) or `docker compose exec -T push-server node scripts/backup-db.js` writes a consistent copy of the database (SQLite `VACUUM INTO`) and keeps the 14 most recent. **A backup contains personal data and admin password hashes** — keep it outside any repository. The panel can also download a backup (`/admin/backup`) and an edition archive without personal data.

## Trial runs and demo data

```bash
docker compose exec -e ALLOW_SEED=1 push-server node scripts/seed-demo.js --no-play
```

Creates a DEMO tournament (12 teams, fictional data), using the first free year. **Use a separate database only, never production.** Activating a tournament sends notifications to real subscribers.

## Troubleshooting

- Logs: `./deploy.sh logs push-server`.
- Health: `curl http://localhost:8082/push-api/vapid-public-key`.
- Panel returns 401 after login: check `SITE_URL` (it must match the address in the browser) and `COOKIE_SECURE`.
- Server tests: `cd push-server && npm ci && node --test`.

## Forgejo and LXC 248 (images from a registry)

On the homelab server the stack runs from prebuilt, clean images built by Forgejo Actions
(`.forgejo/workflows/build.yml`); see `deploy/248/README.md`. The edition data (private data repository)
is mounted read-only and never baked into an image. `deploy.sh` is not used there.
