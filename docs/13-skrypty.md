# 🛠️ Skrypty

Skrypty w repozytorium są uniwersalne — nie zakładają konkretnego serwera ani domeny.
Skrypty operacyjne konkretnego wdrożenia (wdrożenie na serwer, powiadomienia turniejowe,
raport końcowy) trzymaj we własnym, prywatnym repozytorium.

| Skrypt | Opis |
|--------|------|
| `deploy.sh` (korzeń repo) | Aktualizacja z GitHuba (`--ff-only`), build obrazów, `docker compose up`, test zdrowia strony i API |
| `docs/scripts/push-admin.sh` | Statystyki i testowe powiadomienia push przez kontener `push-server` |
| `docs/scripts/export-edition-json.mjs` | Eksport zakończonej edycji z arkuszy CSV do `ROK.json` (archiwum edycji) |
| `docs/scripts/sync-private-data.sh` | Podpięcie prywatnego repozytorium danych do drzewa aplikacji |

## deploy.sh

```bash
./deploy.sh                          # standardowy deploy
BUILD_CACHE_MAX_AGE=72h ./deploy.sh  # dłuższe trzymanie cache buildów
COMPOSE_PROJECT_NAME=moj-projekt ./deploy.sh
```

Skrypt przerywa pracę, gdy repozytorium ma lokalne zmiany lub rozbieżną historię, a nie
wykonuje `docker compose down` ani nie usuwa wolumenów.

## push-admin.sh

Wywołuj z katalogu z `docker-compose.yml`. Klucz `STATS_API_KEY` jest czytany z kontenera
(`push-server/.env`), a port 3001 nie musi być publikowany.

```bash
docs/scripts/push-admin.sh stats
docs/scripts/push-admin.sh test "Tytuł" "Treść"
docs/scripts/push-admin.sh test-team "Nazwa drużyny" "Tytuł" "Treść"
```

## export-edition-json.mjs

```bash
node docs/scripts/export-edition-json.mjs --year 2027 \
     --env push-server/.env --meta meta-2027.json --out ../repo-danych/editions/2027.json
```

Szczegóły i format: [16-dane-historyczne.md](16-dane-historyczne.md).

## sync-private-data.sh

```bash
docs/scripts/sync-private-data.sh /sciezka/do/repo-danych   # podłącz dane
docs/scripts/sync-private-data.sh --reset                   # wróć do danych przykładowych
```

Układ repozytorium danych (`editions/`, `pdf/`, `overlay/`) opisuje
[16-dane-historyczne.md](16-dane-historyczne.md).
