# Memorial of Bolesław Groszkowski

Website and live-tournament platform for the Bolesław Groszkowski Memorial football tournament (Gwiździny, Poland): admin panel, standings and bracket, live results, web push notifications and an edition archive.

[![CI](https://github.com/z4qu/strona-memorial-public/actions/workflows/ci.yml/badge.svg)](https://github.com/z4qu/strona-memorial-public/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> The site UI and tournament content are in Polish; the documentation is in English.

## Features

- **Admin panel** (`/admin/`): tournament wizard, teams and groups, schedule, entering results and scorers, standings, knockout stage, printable protocols, archiving.
- **Tournament page** (`/memorial-<year>`): results, tables, bracket, top scorers, refreshed every 30 s. Every edition uses the same template.
- **Web push notifications** (PWA): tournament start, matches of followed teams, final, end of the tournament.
- **Edition archive**: frozen data of finished tournaments, without personal data.

## Quick start

Requires Docker with Compose.

```bash
cp push-server/.env.example push-server/.env
docker compose run --rm push-server node scripts/generate-keys.js   # put the VAPID keys into push-server/.env
# for testing over HTTP set in push-server/.env: SITE_URL=http://localhost:8082 and COOKIE_SECURE=0
docker compose up --build -d
docker compose exec -it push-server node scripts/create-admin.js    # admin panel account
```

Site: <http://localhost:8082> · admin panel: <http://localhost:8082/admin/>

Demo data (separate database, never production): `docker compose exec -e ALLOW_SEED=1 push-server node scripts/seed-demo.js --no-play`.

## Tests

```bash
cd push-server && npm ci && node --test     # server, tournament engine, route security
node --test admin/bracket-ascii.test.js     # bracket drawing in the panel
```

## Repository layout

```text
admin/          admin panel (plain JS, no libraries)
push-server/    Node.js server: tournament API, SQLite, push notifications
  tournament/   tournament engine (pure functions)
docker/         nginx configuration
assets/         images, sample edition data
docs/           documentation
turniej.html    page template for every edition from 2027 on
```

## Documentation

[docs/](docs/README.md): [architecture](docs/architecture.md) · [deployment](docs/deployment.md) · [running a tournament](docs/running-a-tournament.md) · [editions and data](docs/editions-and-data.md) · [security](docs/security.md)

## Data and privacy

This is the public, sanitised copy of the code. It contains no registrations, phone numbers, payments, rosters, push subscriptions, `.env` files or database backups; the archive uses anonymous data. Keep real data in a separate private repository (see [docs/editions-and-data.md](docs/editions-and-data.md)).

## Contributing and security

How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md) · code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · reporting vulnerabilities: [SECURITY.md](SECURITY.md) · changes: [CHANGELOG.md](CHANGELOG.md).

## License

Code: [MIT](LICENSE) © 2026 Jan Gawiński.

The MIT license **does not cover** third-party logos, coats of arms and images in `assets/logos/` (Gmina Bratian, Sołectwo Gwiździny, KS Wicher Gwiździny, the media patron) — they remain the property of their owners and are used only to identify the tournament.
