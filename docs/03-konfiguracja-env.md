# ⚙️ Konfiguracja — plik .env

## Lokalizacja

```
/opt/memorial/push-server/.env
```

## Pełna zawartość pliku

```env
# ── Klucze VAPID (wygeneruj: npm run generate-keys) ──────────────────
VAPID_PUBLIC_KEY=BAxxx...         ← wygenerowany klucz publiczny
VAPID_PRIVATE_KEY=xxx...          ← wygenerowany klucz prywatny
VAPID_EMAIL=mailto:twoj@email.com ← dowolny działający email

# ── Konfiguracja serwera ──────────────────────────────────────────────
PORT=3001
SITE_URL=https://memorial.z4quuu.com

# ── Google Sheets CSV URLs ────────────────────────────────────────────
CSV_URL=https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=1026544356&single=true&output=csv
SCORERS_CSV_URL=https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=1093520244&single=true&output=csv
TEAMS_CSV_URL=https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=210143333&single=true&output=csv
LINEUPS_CSV_URL=https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=341223089&single=true&output=csv

# ── Interwał odpytywania Sheets (ms) ─────────────────────────────────
POLL_INTERVAL_MS=30000

# ── Feedback (formularz zgłoszeń) ────────────────────────────────────
FEEDBACK_SCRIPT_URL=https://script.google.com/macros/s/TWOJ_SCRIPT_ID/exec
FEEDBACK_TOKEN=CHANGE_ME_RANDOM_TOKEN

CF_TURNSTILE_SECRET=TWOJ_TAJNY_KLUCZ_CLOUDFLARE_TURNSTILE

# ── Klucz API do statystyk ────────────────────────────────────────────
STATS_API_KEY=CHANGE_ME_RANDOM_STATS_KEY

# ── Albumy ze zdjęciami (uzupełnij po turnieju, każdy URL = osobne powiadomienie) ──
PHOTOS_URL_1=
PHOTOS_URL_2=
# PHOTOS_URL_3= itd.
```

---

## Opis zmiennych

| Zmienna | Opis | Przykład |
|---------|------|---------|
| `VAPID_PUBLIC_KEY` | Klucz publiczny VAPID — wysyłany do przeglądarki | `BAxxx...` |
| `VAPID_PRIVATE_KEY` | Klucz prywatny VAPID — **tylko na serwerze** | `xxx...` |
| `VAPID_EMAIL` | Email kontaktowy dla serwisów push | `mailto:admin@example.com` |
| `PORT` | Port Node.js (nginx proxy do 3001) | `3001` |
| `SITE_URL` | URL strony (CORS) | `https://memorial.z4quuu.com` |
| `CSV_URL` | Google Sheets — wyniki meczów | URL z gid=1026544356 |
| `SCORERS_CSV_URL` | Google Sheets — strzelcy | URL z gid=1093520244 |
| `TEAMS_CSV_URL` | Google Sheets — lista drużyn (rejestracja) | URL z gid=210143333 |
| `LINEUPS_CSV_URL` | Google Sheets — składy meczowe | URL z gid=341223089; opcjonalnie — brak wartości ukrywa funkcję składu meczowego |
| `POLL_INTERVAL_MS` | Co ile ms odpytywać Sheets | `30000` (30 sekund) |
| `FEEDBACK_SCRIPT_URL` | URL Google Apps Script — formularz zgłoszeń | `https://script.google.com/...` |
| `FEEDBACK_TOKEN` | Token zabezpieczający endpoint feedback | `CHANGE_ME_RANDOM_TOKEN` |
| `CF_TURNSTILE_SECRET` | Tajny klucz Cloudflare Turnstile (captcha w formularzu) | `0x4AAAA...` |
| `STATS_API_KEY` | Klucz API do ochrony endpointu GET /stats | `dowolny-tajny-string` |
| `PHOTOS_URL_1` | URL albumu ze zdjęciami nr 1 | `https://photos.google.com/...` |
| `PHOTOS_URL_2` | URL albumu ze zdjęciami nr 2 (opcjonalny) | `https://photos.google.com/...` |

---

## Edycja .env

```bash
nano /opt/memorial/push-server/.env
```

## Zastosowanie zmian

Po każdej zmianie `.env` wymagany restart z flagą `--update-env`:
```bash
pm2 restart push-server --update-env
```

Bez tej flagi PM2 używa starych zmiennych środowiskowych z poprzedniego uruchomienia.

---

## Godziny harmonogramu

Godziny startu meczów i finału nie są ustawiane w `.env`. Worker pobiera je z Google Sheets (`CSV_URL`) z tego samego arkusza, z którego strona renderuje terminarz.

- `Turniej za godzinę` i `Turniej się rozpoczął`: pierwszy mecz grupowy z kolumny `godzina`.
- `Finał za 30 minut`: wiersz `Finał` w fazie pucharowej.
- Data dnia jest brana z bieżącej daty w strefie `Europe/Warsaw`; godziny są z arkusza.

---

## Regenerowanie kluczy VAPID

> ⚠️ Po zmianie kluczy VAPID **wszystkie istniejące subskrypcje przestają działać** — użytkownicy muszą się zapisać ponownie.

```bash
cd /opt/memorial/push-server
npm run generate-keys
# Zaktualizuj .env nowymi kluczami
pm2 restart push-server --update-env
```
