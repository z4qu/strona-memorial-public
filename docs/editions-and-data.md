# Editions and data

## How editions work

- **2026** — the frozen page `memorial-2026.html` with an anonymous sample in `assets/data/editions/2026.json` (schema v1).
- **2027 onwards** — one template page, `turniej.html`. nginx serves `/memorial-<year>` with a pattern, so a new edition **needs no code changes**: create and activate a tournament in the panel.
- The "Edycja <year>" link, the buttons on the landing page and the "all editions" list take the year from the API (the active tournament or the newest archived edition). The **year is the edition's identity**; the server refuses a second tournament with the same year.
- On the landing page editions are shown as compact cards: 3 first, a button reveals up to 10, then more load as you scroll.

## Archiving

Panel: **Turnieje → Archiwizuj** (after the final is approved). It stores the frozen edition in the database in `schemaVersion: 2` format: groups with matches and points, the bracket (rounds), general ranking, scorers, list of teams and line-ups (player names only). **No personal data** (contacts, phones, payments). Afterwards:

- the tournament is read-only (panel and API),
- `/push-api/t/archive` and `/push-api/t/archive/<year>` return the data publicly,
- the file `memorial-<year>.json` can be downloaded from the panel.

## Private data

The code is public; real data (names, phones, reports, PDFs, database backups) lives in a **private data repository**, which also holds `deploy.sh`. Layout:

```text
strona-memorial/            (private)
├── deploy.sh
├── push-server/.env        # secrets (gitignored)
├── editions/YEAR.json      # data of finished editions
├── editions/YEAR/          # edition reports
├── pdf/                    # rules, consent, forms (+ index.json with the link list)
└── overlay/                # files overriding the sample ones in the app tree
```

`docs/scripts/sync-private-data.sh <path>` copies that data into the app tree (it stays out of the code repository's git); `--reset` returns to the sample data. `deploy.sh` does this automatically before building.

## Rules

- Never commit real names, phones, `.env` files, database backups or reports with personal data to the public repository.
- A finished edition is frozen and never reads current data.
