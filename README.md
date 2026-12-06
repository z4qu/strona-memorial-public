# Memoriał — public project version

Public, sanitized showcase version of the website and live tournament platform for the I Memoriał im. Bolesława Groszkowskiego.

The repository contains the frontend, Node.js/Express push server, PWA Service Worker, Docker Compose setup, nginx configuration and operational documentation (see [docs/](docs/README.md)).

## Privacy and repository scope

This public copy intentionally does not contain:

- registration spreadsheets or feedback exports;
- phone numbers, payment records or contact lists;
- raw player rosters and production subscription data;
- production `.env` files or runtime JSON state;
- production PDFs and generated reports containing personal names or contact details;
- the original repository history.

The archive page uses anonymized example data. Production data sources must be configured privately and should expose only the fields required by the public website.

## Local run

1. Copy `push-server/.env.example` to `push-server/.env`.
2. Generate VAPID keys with `docker compose run --rm push-server node scripts/generate-keys.js`.
3. Set `SITE_URL=http://localhost:8082` and `COOKIE_SECURE=0` in `push-server/.env` for local HTTP testing.
4. Start the stack:

```bash
docker compose up --build -d
```

The website will be available at `http://localhost:8082`. Create an admin account with `docker compose exec -it push-server node scripts/create-admin.js`; the panel is at `/admin/`.

Do not commit `push-server/.env`, runtime JSON files, spreadsheets or exports containing personal data.

## Data repository

Real tournament data lives in a separate private repository. See [docs/edycje-i-dane.md](docs/edycje-i-dane.md) for the layout and how editions are archived.

## Production project

The original production website is separate from this sanitized source copy. Production credentials, registrations, feedback and operational data must remain outside the public repository.
