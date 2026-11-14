# Dane historyczne — jak dodać zakończoną edycję

Kod aplikacji jest tylko w tym repozytorium. Prawdziwe dane turniejowe (wyniki ze składami
i nazwiskami, raporty, PDF-y, subskrypcje push) są w **osobnym, prywatnym repozytorium danych**.
To repo zawiera wyłącznie zanonimizowany przykład (`assets/data/editions/2026.json`).

## Układ repozytorium danych

```text
strona-memorial-data/
├── editions/
│   ├── 2026.json                 # dane edycji (schemaVersion 1)
│   └── 2026/
│       └── raport-i-memorial-2026-final.html
├── pdf/                          # regulamin, zgoda, formularz
├── push-server/                  # kopie state.json / subscriptions.json (backup)
└── sheets/                       # arkusze źródłowe (xlsx)
```

## Dodanie edycji (np. 2027)

1. **Wyeksportuj dane** z arkuszy Google do JSON — prosto do repo danych:

   ```bash
   cat > /tmp/meta-2027.json <<'JSON'
   { "edition": { "name": "II Memoriał ...", "date": "2027-06-27", "location": "..." },
     "summary": { "teamCount": 12, "matchCount": 38, "goalCount": 64,
                  "champion": "...", "runnerUp": "...", "thirdPlace": "...",
                  "topScorer": { "name": "...", "team": "...", "goals": 0 } } }
   JSON
   node docs/scripts/export-edition-json.mjs --year 2027 \
        --env push-server/.env --meta /tmp/meta-2027.json \
        --out ../strona-memorial-data/editions/2027.json
   ```

2. **Raport** (opcjonalnie) zapisz jako `strona-memorial-data/editions/2027/raport-ii-memorial-2027-final.html`.
3. **Zacommituj dane w repo danych.** Nic z tego nie trafia do tego repo.
4. **Zarejestruj edycję w kodzie** (to repo, publiczny commit):
   - dopisz wpis do `EDITIONS` w `historia-edycji.js` (`year`, `label`, `url: '/assets/data/editions/2027.json'`),
   - ustaw adres raportu (`REPORT_URL`), jeśli edycja ma raport,
   - trasy i `CACHE_NAME` w `docker/nginx.conf` i `sw.js` — patrz [15-archiwum-edycji.md](15-archiwum-edycji.md).
5. **Podłącz dane lokalnie lub na serwerze:**

   ```bash
   docs/scripts/sync-private-data.sh ../strona-memorial-data
   ```

   Skrypt kopiuje dane do drzewa roboczego, a `git status` zostaje czysty (pliki są w `.gitignore`
   lub oznaczone `--skip-worktree`). Powrót do danych przykładowych: `docs/scripts/sync-private-data.sh --reset`.

## Schemat `ROK.json` (skrót)

| Pole | Opis |
|------|------|
| `schemaVersion` | obecnie `1` |
| `edition` | `year`, `name`, `date`, `location` |
| `summary` | liczby, miejsca 1–3, `topScorer` |
| `parsed.results` | `groupA/B`, `standingsA/B`, `quarterFinals`, `semiFinals`, `thirdPlaceMatch`, `final`, `generalRanking` |
| `parsed.scorers`, `parsed.teams`, `parsed.lineups` | strzelcy, drużyny, składy |
| `sources` | skróty SHA-256 i liczba wierszy źródłowych CSV (bez treści) |

Wzorzec do skopiowania: `assets/data/editions/2026.json`.

## Zasady

- Nigdy nie commituj do tego repo prawdziwych nazwisk, telefonów, PDF-ów ani plików `.env`.
- Zakończona edycja jest zamrożona i nie czyta danych bieżących (patrz archiwum edycji).
