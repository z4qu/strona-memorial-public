# 📝 Changelog

## v12.12 — 28.06.2026 — Cache busting + status PM2

### 🧭 Strona główna
- Widget ostatnich/nadchodzących meczów pokazuje 4 pozycje.
- Po wpisaniu wyniku ostatniego meczu widget przełącza się na przyciski: raport turnieju i klasyfikacja generalna.

### 🧪 Testy i deploy
- Podbity cache-busting CSS/JS i `CACHE_NAME` service workera do `12.12.28.06.26`.
- `test.sh` i `deploy.sh` wykrywają status PM2 przez `pm2 jlist`, z fallbackiem na starsze formaty tabeli.

---

## v12.11 — 24.06.2026 — Składy meczowe + heartbeat zgodny z resztą CSV

### 👥 Składy meczowe (menu „Składy meczowe”)
- Dodany osobny modal: lista drużyn → kliknięcie drużyny pokazuje skład (`LP`, `IMIĘ`, `NAZWISKO`, `ΣK`).
- Dane składu pobierane z arkusza `type=lineups` (`gid=341223089`) i mapowane w locie z `type=scorers` (`ΣK`) na podstawie nazwiska i drużyny.
- Dla zawodnika bez goli wyświetlany jest `-` zamiast `0`.

### 📡 Heartbeat i SSE
- Serwer SSE (`/push-api/stream`) od tej wersji wysyła payload co 60s dla 4 typów CSV: `results`, `scorers`, `teams`, `lineups`.
- Klient invaliduje cache składu przy `heartbeat` i `update`, żeby nowe wpisy w arkuszu składu nie zostały „zabite” przez stare dane.
- `test.sh` obejmuje sprawdzenie endpointu `type=lineups` analogicznie do pozostałych CSV.

### ⚙️ Serwer pracy background
- `worker.js` sprawdza i obsługuje `lineups` jak pozostałe CSV (same cykle, ten sam heartbeat).

---

## v12.03 — 17.06.2026 — Security headers fix + iOS Firefox PDF fix

### 🔒 Bezpieczeństwo — nginx
- Dodany `Content-Security-Policy` (CSP) do nginx — `frame-ancestors 'none'`, `form-action 'self'`, `object-src 'none'`
- Dodany `Strict-Transport-Security` (HSTS) `max-age=31536000` do nginx
- Naprawiony bug dziedziczenia `add_header` w nginx — location bloki teraz korzystają z `include /etc/nginx/snippets/security-headers.conf`
- `server.js` helmet: dodany `hsts: false` — eliminacja duplikatu HSTS z Node.js

### 🐛 Poprawka — iOS Firefox PDF (about:blank)
- iOS Chrome/Firefox: `window.open()` powodowało `about:blank` — zastąpiono anchor element click
- Przycisk zmieniony na „Otwórz PDF w nowej karcie"
- Instrukcja drukowania zaktualizowana: działa w każdej przeglądarce iOS, nie wymaga Safari

---

## v12.02 — 17.06.2026 — PDF modal per platform (Android, iOS Chrome/Firefox)

### 🔧 Poprawka — logika otwierania PDF per urządzenie
- **Android** (przeglądarka + PWA) — osobna ścieżka: przyciski `Otwórz PDF` + `Pobierz PDF` + instrukcja drukowania 3 kroki (Pobierz → Otwórz plik → ⋮ Drukuj)
- **iOS Chrome/Firefox** — zamiast toast "Otwórz w Safari": modal z przyciskiem `Otwórz PDF` + instrukcja 3 kroki
- **iOS Safari** (non-PWA) — poprawiona instrukcja: 2 kroki (Udostępnij → Drukuj) zamiast 3 przycisków
- **iOS PWA** — bez zmian
- **PC / Mac Desktop** — bez zmian

---

## v12.01 — 17.06.2026 — Wersja produkcyjna (podsumowanie wszystkich funkcji)

Wersja łącząca wszystkie funkcje zbudowane od podstaw. Poniżej kompletny przegląd stanu systemu.

---

### 🏗️ Architektura systemu

- **Frontend**: `index.html` (single-page), `nav.js` (nawigacja + panel push), `styles.css`, `o-memoriale.html`
- **Backend**: `push-server/server.js` (Node.js + Express), `push-server/worker.js` (worker CSV co 60s)
- **PWA**: `sw.js` (Service Worker, cache `memorial-v12.01.17.06.26`), `manifest.json`
- **Deploy**: `deploy.sh` (rsync + PM2 restart), nginx jako reverse proxy

---

### ⚡ SSE (Server-Sent Events) — dane w czasie rzeczywistym

- `GET /push-api/stream` — persistent connection, zastępuje polling co minutę
- Serwer wysyła `init` (przy połączeniu) + `update`/`heartbeat` co 60s, wyrównane do pełnej minuty (`HH:MM:00`)
- Każdy event zawiera: `results`, `scorers`, `teams` (CSV), `timestamp`, `subscribersCount`
- Klient: `startSSE()` / `applySSEPayload()` — fallback na `startPolling()` gdy SSE niedostępne
- nginx wymaga `proxy_buffering off; proxy_read_timeout 3600s` w bloku `/push-api/stream` (przed `/push-api/`)

---

### ⚡ ETag / 304 Not Modified

- `server.js` — MD5 hash CSV, nagłówek `ETag` w odpowiedzi, `If-None-Match` → `304`
- `index.html` — `_csvEtags{}` per URL; skip re-render przy 304
- Efekt: przy braku zmian — **0 bajtów transferu**

---

### 🔴 live-badge — logika hybrydowa (dane + czas)

`updateLiveBadge()` — priorytet CSV nad zegarem:
- Finalista z CSV → 🏆 Turniej zakończony · Zwycięzca
- Final ma wyniki LUB trwa zakres czasu finału z CSV → 🏆 FINAŁ
- Mecz pucharowy ma wyniki LUB czas ≥ pierwszego meczu pucharowego z CSV → 🥊 Faza pucharowa
- Wszystkie mecze grupowe rozegrane → 🥊 Faza pucharowa
- Czas ≥ pierwszego meczu grupowego z CSV → ⚽ Faza grupowa | wcześniej → odliczanie

---

### 🔔 Powiadomienia push

- **Subskrypcja globalna**: `POST /subscribe` / `DELETE /unsubscribe`
- **Subskrypcja drużynowa**: `POST /subscribe-team` / `DELETE /unsubscribe-team`; lista drużyn z CSV (`teams_cache.json`, format `[{lp, name}]`)
- **Licznik subskrybentów**: `realCount + 20`, pokazywany gdy ≥ 30; aktualizowany przez SSE co minutę
- **Fix**: `/teams-list` używa wyłącznie `teams_cache.json` (nie łączy ze starymi subskrypcjami — stare nazwy nie wracają)
- **Fix**: numeracja LP z CSV (kolumna K), nie sekwencyjna
- Worker: `worker.js` co 60s sprawdza CSV → push do subskrybentów przy nowych wynikach

---

### 🎨 UI / Styl

- **Karta informacyjna (zaplecze)**: dark bg `#1a2a3a`, 3 wiersze z kolorowymi lewymi pasami (niebieski/zielony/żółty), flex layout z emoji + tekstem
- **live-badge**: kolorowy pill w headerze, aktualizuje się co minutę przez SSE
- **Widget ostatnie + nadchodzące mecze**: pierwotnie 3 ostatnie wyniki + 3 kolejne mecze z harmonogramu; od v12.12 pokazuje 4+4.

---

### 📱 PWA

- Service Worker: `network-first` dla HTML, `cache-first` dla ikon, brak przechwytu dla JS/CSS z `?v=`
- Auto-update: `{ updateViaCache: 'none' }` — przeglądarka zawsze sprawdza sw.js
- iOS PDF: modal z instrukcją drukowania (Udostępnij → AirPrint)
- Logowanie instalacji: `POST /log-install`

---

### 🔒 Bezpieczeństwo

- nginx: `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Content-Security-Policy`
- Push server: walidacja body, `X-Api-Key` dla endpointów wysyłania
- `.env` nie nadpisywane przez `deploy.sh`

---

### ❓ Help modal — 16 sekcji

Kolejność: 📱 Aplikacja → 🔔 Powiadomienia → 📖 O Memoriale → chronologicznie jak na stronie:
📢 Ogłoszenia → 🔴 Status → 🕐 Harmonogram → 👥 Drużyny → ⚽ Wyniki → 🔄 Ostatnie/nadchodzące → 📊 Tabele → 🏆 Faza pucharowa → 🥇 Strzelcy → 📈 Statystyki → 📍 Lokalizacja → 📁 Dokumenty → 📸 Zdjęcia

---

### 🧪 Parametry testowe URL

- `?testtime=HH:MM` — symulacja godziny turnieju (live-badge, widget mecze, fazy)
- `?testsubs=N` — symulacja liczby subskrybentów push (panel + stopka + karta)
- Kombinacja: `?testtime=13:35&testsubs=15`

---

### 🔧 Skrypty i testy

- `test.sh` — 65 testów: PM2, nginx, pliki statyczne, CSV proxy, ETag 304, SSE, push, teams format `{lp,name}`, autostart
- `deploy.sh` — rsync + PM2 restart, chroni `.env` i pliki danych
- `generate-report.sh` — raport CSV → PDF/HTML
