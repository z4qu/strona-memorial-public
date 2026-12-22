# Memoriał na LXC 248: obrazy z Forgejo, ręczna aktualizacja

CI (`.forgejo/workflows/build.yml`) po każdym pushu na `main` uruchamia testy i Gitleaks (10 ostatnich commitów),
a potem buduje i wypycha dwa **czyste** obrazy do rejestru Forgejo. Wdrożenie na 248 robisz ręcznie.
CI nigdy nie łączy się z serwerem. Obrazy nie zawierają danych edycji ani sekretów.

## Obrazy i tagi

| Obraz | Zawartość | Port | Użytkownik |
|---|---|---|---|
| `git.z4quuu.com/z4quuu/strona-memorial-web` | nginx-unprivileged, strona, panel admina | 8080 | UID 101 (nginx) |
| `git.z4quuu.com/z4quuu/strona-memorial-push` | push-server (Node 24), baza turnieju SQLite | 3001 | UID/GID 1000:1000 (node) |

Tag: `<wersja>-<sha7>`, np. `2.0.0-96c4b08`. Wersja to najnowsze wydanie w `CHANGELOG.md`, `sha7` to początek commitu.
Build z `main` dodaje tagi `<wersja>` i `latest`, nadpisywane przy kolejnych buildach. Do wdrożenia używaj tagu `<wersja>-<sha7>` (jest niezmienny w praktyce).
Aktualny tag zobaczysz w logu ostatniego przebiegu workflow („Wypchnięto tag …”).

## Układ na serwerze

```
/opt/strona-memorial/                         docker-compose.yml, .env (sekrety, chmod 600)
/mnt/docker_backup/docker/248/strona-memorial/
  push-data/                                  baza tournament.db, subskrypcje push, backupy  (zapis: 1000:1000)
  data/editions-data/                         dane zakończonych edycji (editions/ROK.json)   (odczyt)
  data/editions/                              raporty edycji (editions/ROK/)                 (odczyt)
  data/pdf/                                   regulamin, formularze                          (odczyt)
  data/overlay/                               raport-memorial-2026.html                      (odczyt)
```

Katalogi na udziale tworzysz i nadajesz im właściciela Ty (skrypt `proxmox/scripts/przygotuj-katalogi-248.sh`).
Nic w tym repo ich nie tworzy, nie zmienia właściciela ani nie kasuje. `data/*` montowane są do kontenera `web` tylko do odczytu.
Compose używa pełnych ścieżek bind mount (bez `./` i wolumenów Dockera).

## Zmienne `.env` (tylko nazwy, wartości wpisujesz sam)

Plik `/opt/strona-memorial/.env` ładuje push-server oraz compose (`MEMORIAL_IMAGE_TAG`, `WEB_BIND_ADDRESS`, `APP_PORT`).
- Compose: `MEMORIAL_IMAGE_TAG` (wymagany), `WEB_BIND_ADDRESS` (domyślnie `0.0.0.0`), `APP_PORT` (domyślnie `8082`).
- Push-server: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_EMAIL`, `SITE_URL`, `ADMIN_ORIGINS` (opcjonalnie),
  `COOKIE_SECURE` (opcjonalnie, `0` tylko do testów po HTTP), `TOURNAMENT_TZ`, `STATS_API_KEY`,
  `CF_TURNSTILE_SECRET`, `FEEDBACK_SCRIPT_URL`, `FEEDBACK_TOKEN`, `PHOTOS_URL_1`, `PHOTOS_URL_2`,
  oraz (tylko stara edycja 2026) `CSV_URL`, `SCORERS_CSV_URL`, `TEAMS_CSV_URL`, `LINEUPS_CSV_URL`,
  `TOURNAMENT_START`, `FINAL_APPROX_START`, `POLL_INTERVAL_MS`. Szablon dla 248: `deploy/248/.env.example`, opis zmiennych: `push-server/.env.example`.

**Nie zmieniaj kluczy VAPID**, jeśli są subskrybenci powiadomień: po zmianie subskrypcje przestają działać.
Weź je z dotychczasowego `push-server/.env`.

## Pierwsze uruchomienie

1. Skopiuj `deploy/248/docker-compose.yml` do `/opt/strona-memorial/` i utwórz tam `.env` (nazwy wyżej).
2. Dane edycji 2026 (jednorazowo, z checkoutu repozytorium `strona-memorial`):
   `./apply-data.sh /sciezka/do/strona-memorial` (podgląd), potem z `--apply`.
3. `docker compose -f /opt/strona-memorial/docker-compose.yml pull`, potem `up -d`.
4. Sprawdź: `curl http://127.0.0.1:8082/push-api/vapid-public-key` oraz stronę `/memorial-2026`.
5. Konto admina (tylko pierwszy raz, na pustej bazie):
   `docker compose -f /opt/strona-memorial/docker-compose.yml exec -it push-server node scripts/create-admin.js`.

### Migracja z dotychczasowego wolumenu `strona-memorial_push-data`
Robisz ją Ty, przy zatrzymanym `push-server`. Najpierw kopia (`kopia-wolumenow-248.sh`), potem skopiuj zawartość wolumenu
do `push-data/`, nadaj `1000:1000` i uruchom nowy stack. Starego wolumenu nie usuwaj, dopóki nowy stack nie działa
i nie sprawdzisz kont admina oraz subskrypcji.

## Aktualizacja i powrót

- Aktualizacja: wpisz nowy `MEMORIAL_IMAGE_TAG` w `.env`, potem `docker compose pull && docker compose up -d`.
- Powrót: wpisz poprzedni tag i `docker compose up -d`. Dane w `push-data/` nie są zmieniane przez obraz.
- Kopia bazy: `docker compose exec -T push-server node scripts/backup-db.js` (zapisuje do `push-data/`). Kopia zawiera dane osobowe.

## Czego CI nie robi
Nie wdraża na 248, nie dotyka danych, nie czyta `.env`. Dane edycji (`strona-memorial`) nigdy nie trafiają do obrazów.

## Ograniczenia
- Baza SQLite (`tournament.db`) leży na udziale sieciowym. Gdyby sprawiała kłopoty (blokady, wolne zapisy),
  zmień tylko ścieżkę bind mounta `push-data` w `docker-compose.yml` na dysk lokalny LXC.
- Stary `deploy.sh` (budowanie na serwerze z GitHuba) zostaje w repo dla innych wdrożeń; na 248 go nie używaj.
