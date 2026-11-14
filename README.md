# Memoriał — public project version

Public, sanitized showcase version of the website and live tournament platform for the I Memoriał im. Bolesława Groszkowskiego.

The repository contains the frontend, Node.js/Express push server, PWA Service Worker, Docker Compose setup, nginx configuration and operational documentation.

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
2. Generate VAPID keys with `docker compose run --rm push-server npm run generate-keys`.
3. Add your own configuration and public, sanitized CSV sources to `push-server/.env`.
4. Start the stack:

```bash
docker compose up --build -d
```

The website will be available at `http://localhost:8082`.

Do not commit `push-server/.env`, runtime JSON files, spreadsheets or exports containing personal data.

## Data repository

Real tournament data lives in a separate private repository. See [docs/16-dane-historyczne.md](docs/16-dane-historyczne.md) for the layout, how to add historical editions and `docs/scripts/sync-private-data.sh` to attach the data locally.

## Production project

The original production website is separate from this sanitized source copy. Production credentials, registrations, feedback and operational data must remain outside the public repository.
