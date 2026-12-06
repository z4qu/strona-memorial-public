# Wdrożenie

## Lokalnie

```bash
cp push-server/.env.example push-server/.env
docker compose run --rm push-server node scripts/generate-keys.js
```

Wpisz wygenerowane `VAPID_PUBLIC_KEY` i `VAPID_PRIVATE_KEY` do `push-server/.env`. Do testu po HTTP ustaw:

```env
SITE_URL=http://localhost:8082
COOKIE_SECURE=0
```

```bash
docker compose up --build -d
docker compose exec -it push-server node scripts/create-admin.js   # konto do panelu (hasło min. 12 znaków)
```

Strona: http://localhost:8082, panel: http://localhost:8082/admin/.

## Zmienne `push-server/.env`

| Zmienna | Znaczenie |
|---------|-----------|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_EMAIL` | Klucze powiadomień push — **nie zmieniaj ich** po starcie, bo subskrypcje przestaną działać |
| `SITE_URL` | Adres strony (z niego wynika dozwolony `Origin` panelu) |
| `ADMIN_ORIGINS` | Dodatkowe dozwolone adresy panelu, po przecinku (opcjonalnie) |
| `COOKIE_SECURE` | `0` tylko do testów po HTTP; domyślnie ciasteczko sesji jest `Secure` |
| `STATS_API_KEY` | Klucz do statystyk i testowych powiadomień (`docs/scripts/push-admin.sh`) |
| `TOURNAMENT_TZ` | Strefa czasu turnieju (domyślnie `Europe/Warsaw`) |
| `CF_TURNSTILE_SECRET`, `FEEDBACK_*` | Formularz uwag ze strony (opcjonalnie) |
| `CSV_URL` i pokrewne | Tylko dla starej edycji z Google Sheets (opcjonalnie) |

`push-server/.env` jest tylko na serwerze — nie trafia do gita.

## Produkcja

Wdrożenie robi `deploy.sh` z prywatnego repozytorium danych (leży obok repozytorium kodu):

```bash
./deploy.sh            # pobranie zmian, build, start, test zdrowia strony i API
./deploy.sh status     # stan kontenerów
./deploy.sh logs push-server
./deploy.sh restart
./deploy.sh backup     # kopia bazy turnieju do ../backups
```

`deploy.sh` nie robi `docker compose down` i nie usuwa wolumenów. Nie uruchamiaj `docker system prune --volumes` na serwerze z innymi aplikacjami.

Pierwsze uruchomienie po zmianie wersji: założenie konta admina poleceniem `docker compose exec -it push-server node scripts/create-admin.js` (z katalogu repozytorium kodu, projekt Compose `strona-memorial`).

## Kopie zapasowe

`./deploy.sh backup` zapisuje spójną kopię bazy (SQLite `VACUUM INTO`), zachowuje 14 ostatnich. **Kopia zawiera dane osobowe i hashe haseł adminów** — trzymaj ją poza repozytoriami. Panel pozwala też pobrać kopię (`/admin/backup`) i archiwum edycji bez danych osobowych.

## Próby i dane demo

```bash
docker compose exec -e ALLOW_SEED=1 push-server node scripts/seed-demo.js --no-play
```

Tworzy turniej DEMO (12 drużyn, fikcyjne dane). **Tylko na osobnej bazie, nigdy na produkcji.** Aktywacja turnieju wysyła powiadomienia do prawdziwych subskrybentów.

## Diagnostyka

- Logi: `./deploy.sh logs push-server`.
- Zdrowie: `curl http://localhost:8082/push-api/vapid-public-key`.
- Panel odpowiada 401 po zalogowaniu: sprawdź `SITE_URL` (musi zgadzać się z adresem w przeglądarce) i `COOKIE_SECURE`.
- Testy serwera: `cd push-server && npm ci && node --test`.
