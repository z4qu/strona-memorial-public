# 🤖 AI Context — I Memoriał im. Bolesława Groszkowskiego

> **Przeczytaj ten plik jako pierwszy.** Zawiera wszystko co musisz wiedzieć o projekcie
> bez konieczności analizowania każdego pliku od zera.

---

## 📁 Struktura projektu

```
/mnt/c/wsl-a813824/strona/          ← lokalne WSL (dev) — tu edytujesz
/var/www/html/memorial/             ← serwer nginx (prod) — tu trafia po deploy
/opt/memorial/docs/scripts/         ← skrypty operacyjne na serwerze
/opt/memorial/push-server/          ← Node.js push server (PM2)
```

### Pliki strony

| Plik | Opis | Rozmiar |
|------|------|---------|
| `index.html` | Strona główna, cała logika JS wewnątrz | ~1650 linii |
| `nav.js` | Nawigacja, PDF, push UI, PWA, modals | ~1250 linii |
| `styles.css` | Wszystkie style, dark theme, responsive | ~1870 linii |
| `sw.js` | Service Worker — push handling + cache statycznych assetów (`memorial-v12.12.28.06.26`) | ~160 linii |
| `manifest.json` | PWA manifest | — |
| `o-memoriale.html` | Podstrona o historii i patronie | ~136 linii |

### Katalog assets/

Struktura od v10.09 — pliki podzielone na podkatalogi:

```
assets/
  raport-memorial-2026.html          ← HTML w katalogu głównym
  pdf/
    Regulamin-Turnieju-I-Memorialu-im-Boleslawa-Groszkowskiego.pdf
    Zgoda-Rodzica-Opiekuna-I-Memorialu-im-Boleslawa-Groszkowskiego.pdf
    Formularz-Zgloszeniowy-I-Memorial-2026.pdf
  icons/
    icon-192.png
    icon-512.png
  vendor/pdfjs/
    pdf.min.js
    pdf.worker.min.js
  logos/
    logo-gmina-bratian.webp/.png
    logo-wicher.webp/.png
    logo-solectwo-gwizdziny.webp/.png
    logo-Klik-nml.webp/.png
    logo-og-image.jpg/.png
```

---

## 🔢 Wersjonowanie

Format: `[major].[minor].[dd].[mm].[rr]`
Aktualna wersja: **12.12.28.06.26**

Wersja jest w **4 miejscach** — zawsze bumpuj wszystkie:
```
index.html:    <link rel="stylesheet" href="styles.css?v=X.XX.dd.mm.rr" />
index.html:    <script src="nav.js?v=X.XX.dd.mm.rr"></script>
o-memoriale.html: <link rel="stylesheet" href="styles.css?v=X.XX.dd.mm.rr" />
o-memoriale.html: <script src="nav.js?v=X.XX.dd.mm.rr"></script>
```

---

## 📊 Google Sheets — arkusze danych

**Spreadsheet ID:** `YOUR_PUBLIC_SHEET_ID`

| Typ | GID | Opis | Dostęp przez |
|-----|-----|------|--------------|
| `results` | `1026544356` | Wyniki meczów, tabele grup, KO, lista drużyn, klas. generalna | `CSV_URL` |
| `scorers` | `1093520244` | Klasyfikacja strzelców | `SCORERS_CSV_URL` |
| `teams` | `210143333` | Zapisy drużyn (lp, data, nazwa) — kolejność zgłoszenia | `TEAMS_CSV_URL` |
| `lineups` | `341223089` | Składy meczowe (drużyna + zawodnicy) | `LINEUPS_CSV_URL` |

**Bezpośrednie URL CSV:**
```
https://docs.google.com/spreadsheets/d/e/[ID]/pub?gid=1026544356&single=true&output=csv
https://docs.google.com/spreadsheets/d/e/[ID]/pub?gid=1093520244&single=true&output=csv
https://docs.google.com/spreadsheets/d/e/[ID]/pub?gid=210143333&single=true&output=csv
https://docs.google.com/spreadsheets/d/e/[ID]/pub?gid=341223089&single=true&output=csv
```

**Przez push-server proxy (używane na stronie):**
```
https://memorial.z4quuu.com/push-api/csv?type=results
https://memorial.z4quuu.com/push-api/csv?type=scorers
https://memorial.z4quuu.com/push-api/csv?type=teams
https://memorial.z4quuu.com/push-api/csv?type=lineups
```

**Podgląd HTML arkusza results:**
```
https://docs.google.com/spreadsheets/d/e/[ID]/pubhtml?gid=1026544356&single=true
```

---

## 🗂️ Mapowanie kolumn CSV

### type=results (gid=1026544356)

| Kolumna | Indeks | Zawartość |
|---------|--------|-----------|
| A | `r[0]` | Godzina meczu grupowego |
| B | `r[1]` | ID meczu (`A1`–`A15`, `B1`–`B15`) |
| C | `r[2]` | Drużyna 1 (Grupa A/B) |
| D | `r[3]` | Gole drużyny 1 |
| E | `r[4]` | Gole drużyny 2 |
| F | `r[5]` | Drużyna 2 (Grupa A/B) |
| G | `r[6]` | Punkty drużyny 1 |
| H | `r[7]` | Punkty drużyny 2 |
| J | `r[9]` | Godzina KO **lub** LP drużyny (lista J36:K48) |
| K | `r[10]` | Etykieta KO **lub** Nazwa drużyny (lista J36:K48) |
| L | `r[11]` | Drużyna 1 KO |
| M | `r[12]` | Gole drużyny 1 KO |
| N | `r[13]` | Gole drużyny 2 KO |
| O | `r[14]` | Drużyna 2 KO |
| P | `r[15]` | Karne info |
| Q | `r[16]` | Miejsce w tabeli **lub** wynik karny 1 |
| R | `r[17]` | Drużyna w tabeli **lub** wynik karny 2 **lub** marker `TABELA GRUPY A/B` |
| S | `r[18]` | Mecze rozegrane **lub** zwycięzca KO |
| T | `r[19]` | Punkty tabeli |
| U | `r[20]` | Bilans bramkowy |
| V | `r[21]` | Gole+ |
| X | `r[23]` | LP klasyfikacja generalna |
| Y | `r[24]` | Drużyna klasyfikacja generalna |

**Lista drużyn (wiersze 36–48):**
- `r[9]` = lp (cyfra 1–12), `r[10]` = nazwa drużyny
- Filtr: `r[9].isdigit()` AND `r[10]` niepuste AND nie `"TBA"` AND nie `"nazwa druzyny"`

**Markery tabel:**
- `r[17] == "TABELA GRUPY A"` — następne wiersze to tabela Grupy A
- `r[17] == "TABELA GRUPY B"` — następne wiersze to tabela Grupy B

### type=scorers (gid=1093520244)

| Kolumna | Indeks | Zawartość |
|---------|--------|-----------|
| P | `r[15]` | LP strzelca |
| Q | `r[16]` | Imię |
| R | `r[17]` | Nazwisko |
| S | `r[18]` | Drużyna |
| Y | `r[24]` | Gole grupowe |
| AC | `r[28]` | Gole razem |

### type=lineups (gid=341223089)

| Pole nagłówka | Zakres | Zawartość |
|---------------|--------|-----------|
| LP | `r[0]` | Numer zawodnika |
| IMIĘ | `r[1]` | Imię zawodnika |
| NAZWISKO | `r[2]` | Nazwisko zawodnika |
| GOLE | `r[3]` | Źródłowa kolumna celowo nieużywana w UI; wyświetlane gole pobieramy z `scorers` |
| FAULE | `r[4]` | Pole pomocnicze |

Blok składu:
- Wiersz z nazwą drużyny znajduje się nad nagłówkiem i jest parsowany razem z blokiem (obsługa wielu bloków obok siebie).
- Blok zaczyna się od nagłówka `LP | IMIĘ | NAZWISKO | GOLE | FAULE` i kończy przy pustym wierszu lub następnym nagłówku.
- Gracze są filtrowani po cyfrze w `LP` i obecności `IMIĘ` oraz `NAZWISKO` (brakujące wpisy są pomijane).
- Wyświetlane gole to `ΣK` (kolumna `AC`) dla danego zawodnika z `type=scorers`.
- Gdy zawodnik nie ma goli (`0`), na liście pokazujemy `-`.

---

## 🏗️ Architektura index.html

```
<head>        — meta, CSS, manifest, OG tags
<header>      — tytuł, licznik, przyciski desktop
<nav>         — generowana przez nav.js init()
<main>
  #team-count-section          — zgłoszone drużyny (lista 12)
  #ogloszenia-harmonogram-row  — 2 kolumny: ogłoszenia + harmonogram
    #ogloszenia-section        — karty ogłoszeń + PWA + push
    #harmonogram-section       — terminarz dnia (5 pozycji)
  [sekcje renderowane przez loadData():]
  #group-a-results             — wyniki Grupy A
  #group-a-table               — tabela Grupy A
  #group-b-results             — wyniki Grupy B
  #group-b-table               — tabela Grupy B
  #knockout-section            — faza pucharowa
  #podium-section              — podium (złoto/srebro/brąz)
  #general-section             — klasyfikacja generalna
  #krol-strzelcow-section      — TOP 3 strzelców
  #stats-section               — przycisk statystyk
  #photos-section              — przycisk zdjęć
  #push-section                — panel powiadomień push
  #lokalizacja                 — mapa Google
<modals>
  #help-modal                  — przewodnik po stronie
  #scorer-modal                — pełna tabela strzelców
  #teams-modal                 — lista drużyn
  #lineups-modal               — składy meczowe (lista drużyn + zawodnicy)
  #stats-modal                 — statystyki
  #photos-modal                — galeria albumów
  #pwa-modal                   — PWA install + PDF handling
<buttons>
  #help-fab                    — ❓ lewy dolny róg (fixed, zawsze)
  #back-to-top                 — ↑ prawy dolny róg (fixed, po scrollu)
<footer>      — © 2026 Jan Gawiński · z4quuu
<script>      — cała logika JS inline
```

---

## ⚙️ Kluczowe stałe i funkcje JS (index.html)

```js
const REFRESH_MS = 60_000;          // odświeżanie co 60s
const CSV_URL = '...?type=results';
const SCORERS_CSV_URL = '...?type=scorers';
const TEAMS_CSV_URL = '...?type=teams';
const LINEUPS_CSV_URL = '...?type=lineups';
```

| Funkcja | Opis |
|---------|------|
| `loadData()` | Pobiera CSV results, renderuje wszystkie sekcje wynikowe |
| `loadTeamCount()` | Lista drużyn z CSV J36:K48 |
| `loadScorers()` | Klasyfikacja strzelców |
| `openLineupsModal()` / `closeLineupsModal()` | Otwiera modal z listą drużyn, przyciski do wejścia w skład |
| `lineupsModalShowList()` | Renderuje siatkę przycisków drużyn do wyboru składu |
| `lineupsModalShowTeam()` | Pokazuje skład wybranej drużyny (`LP`, `IMIĘ`, `NAZWISKO`, `ΣK`) |
| `getLineupsData()` | Pobiera i parsuje CSV składy (blokami po drużynie) |
| `getLineupPlayerGoals()` | Pobiera gole zawodnika z danych `scorers` |
| `ensureScorerDataForLineups()` | Ładuje scorers, jeżeli jeszcze nie zostały pobrane |
| `invalidateLineupsCache()` | Czyści cache składu po heartbeat/update |
| `fetchTimeout(url, ms=7000)` | fetch z AbortController — timeout 7s |
| `openHelpModal()` / `closeHelpModal()` | Modal pomocy |
| `openScorerModal()` / `closeScorerModal()` | Modal strzelców |
| `openTeamsModal()` / `closeTeamsModal()` | Modal drużyn |
| `openStatsModal()` / `closeStatsModal()` | Modal statystyk |
| `openPhotosModal()` / `closePhotosModal()` | Modal galerii |
| `updateLiveBadge()` | Aktualizuje licznik czasu |

---

## ⚙️ Kluczowe funkcje JS (nav.js)

| Funkcja | Opis |
|---------|------|
| `openPdf(href)` | Waliduje `/assets/pdf/*.pdf`; desktop Mac/Windows pokazuje modal akcji (otwórz/pobierz/drukuj), mobile/PWA otwiera viewer z pływającymi przyciskami, renderuje PDF.js do canvasów, a pobieranie i drukowanie otwierają systemowy share sheet z plikiem PDF |
| `openNotifPanel()` / `closeNotifPanel()` | Panel powiadomień (menu) — stan push, subskrypcje drużyn |
| `_renderNotifPanel()` | Renderuje zawartość panelu push. Używa `serviceWorker.ready` gdy `_swReg` niegotowy |
| `_notifPanelAction(action)` | Centralny handler: `enable-global`, `enable-teams-only`, `disable-ask-all`, `disable-confirm-all`, `disable-ask-global`, `disable-confirm-global`, `disable-all-teams`, `cancel-disable` |
| `installPWA()` | Instalacja PWA (beforeinstallprompt lub instrukcje) |
| `shareSite()` | Web Share API lub kopiowanie linku do schowka |
| `addToCalendar()` | Apple Calendar (iOS) / Google Calendar / plik ICS |
| `toggleNavFolder(id)` | Zwijany folder Dokumenty w menu |
| `showPwaModal(html, title?)` | Wyświetla modal PWA/install. `title` opcjonalnie zmienia nagłówek modala. `closePwaModal()` resetuje nagłówek do domyślnego |
| `showToast(msg)` | Toast notification (2.8s) |
| `_tryShowInstallModal()` | Auto-modal PWA po **2s** od załadowania |
| `_tryShowPushModal()` | Auto-modal Push po **1.5s** od załadowania |
| `openHelpModal()` / `closeHelpModal()` | Przewodnik po stronie |

---

## 🎨 CSS — kluczowe klasy i zmienne

### Zmienne kolorów (dark theme)
```css
--bg: #0f172a        /* tło strony */
--card: #1e293b      /* tło kart */
--text: #f1f5f9      /* tekst główny */
--muted: #94a3b8     /* tekst wyciszony */
--accent: #3b82f6    /* niebieski akcent */
--accent2: #f59e0b   /* żółty akcent */
--border: #334155    /* obramowania */
```

### Ważne klasy

| Klasa | Opis |
|-------|------|
| `.fb-post-card` | Karta ogłoszenia (niebieski, flex, 100% szerokości) |
| `.fb-post-card--notif` | Karta push żółta |
| `.fb-post-card--notif-on` | Karta push zielona (włączona) |
| `.fb-post-card--pwa` | Karta PWA (niebieski, tytuł + opis) |
| `.harm-time` | Czas w harmonogramie |
| `.harm-desc` | Opis w harmonogramie + `em` badge |
| `.standings` | Tabela wyników/punktacji |
| `.scorer-top3` | Kontener TOP 3 strzelców |
| `.team-count-names-grid` | Siatka 2-kolumnowa dla drużyn |
| `.team-count-name-text` | Nazwa drużyny (zawija się, flex:1, text-align:left) |
| `.nav-folder` / `.nav-folder-sub` | Folder Dokumenty w menu |
| `.modal-overlay` / `.modal-box` | System modali (scorer, teams, stats, photos, help) |
| `.pwa-modal-overlay` / `.pwa-modal-box` | Modal PWA/install |
| `.pdf-viewer-overlay` / `.pdf-floating-toolbar` / `.pdf-action-btn` | Pełnoekranowy viewer PDF i pływające przyciski akcji |
| `.calendar-option-btn` | Przycisk akcji w modalu |
| `.help-section` / `.help-icon` / `.help-title` / `.help-desc` | Sekcje modala pomocy |
| `#help-fab` | Floating ❓ (lewy dół, fixed, zawsze widoczny) |
| `#back-to-top` | Floating ↑ (prawy dół, fixed, widoczny po 300px scrollu) |

**Breakpoint mobile:** `@media (max-width: 600px)`

---

## 🖥️ Serwer i infrastruktura

| Element | Wartość |
|---------|---------|
| URL produkcja | `https://memorial.z4quuu.com` |
| nginx config | `/etc/nginx/sites-available/memorial` (symlink: `sites-enabled/memorial`) |
| Push server | Node.js, PM2, `push-server` |
| Push server port | `3001` (proxy przez nginx) |
| Push server path | `/opt/memorial/push-server/` |
| Assets prod | `/var/www/html/memorial/assets/` |
| Skrypty | `/opt/memorial/docs/scripts/` |
| IP lokalne | `YOUR_SERVER_IP` |

### nginx — kluczowe reguły

```nginx
root /var/www/html/memorial;
index index.html;

# Czyste URL: /o-memoriale → /o-memoriale.html
try_files $uri $uri.html $uri/ =404;

# Push API → Node.js :3001
location /push-api/ { proxy_pass http://127.0.0.1:3001/; }

# Cache: PNG/WEBP/JPG → 1 rok | CSS/JS → 7 dni | PDF → no-cache
# /index.html → redirect 301 na /
```

**Ważne:** `try_files $uri $uri.html` — dlatego `href="/o-memoriale"` działa bez `.html`.
Zmiana nginx: `nginx -t && systemctl reload nginx`

### Push server pliki
```
server.js         — Express API, endpointy
worker.js         — cron co 60s, sprawdza CSV, wysyła push
state.json        — ostatni znany stan CSV (nie commitować)
subscriptions.json — lista subskrybentów push (nie commitować)
.env              — klucze VAPID, API key, URL CSV
```

### Push server .env (kluczowe zmienne)

| Zmienna | Opis |
|---------|------|
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Klucze VAPID do Web Push |
| `VAPID_EMAIL` | Email kontaktowy VAPID |
| `PORT` | Port serwera (domyślnie `3001`) |
| `SITE_URL` | `https://memorial.z4quuu.com` |
| `CSV_URL` | Google Sheets results (gid=1026544356) |
| `SCORERS_CSV_URL` | Google Sheets scorers (gid=1093520244) |
| `TEAMS_CSV_URL` | Google Sheets teams (gid=210143333) |
| `LINEUPS_CSV_URL` | Google Sheets składy meczowe (gid=341223089) |
| `POLL_INTERVAL_MS` | Interwał odpytywania Sheets (ms) — domyślnie `30000` |
| `FEEDBACK_SCRIPT_URL` | Google Apps Script do formularza zgłoszeń |
| `FEEDBACK_TOKEN` | Token autoryzacji formularza (`CHANGE_ME_RANDOM_TOKEN`) |
| `CF_TURNSTILE_SECRET` | Cloudflare Turnstile (captcha) secret |
| `STATS_API_KEY` | Klucz do endpointu `GET /stats` |
| `PHOTOS_URL_1`, `PHOTOS_URL_2`, ... | URL albumów ze zdjęciami — każdy nowy URL wysyła push |

### Endpointy push-server

| Endpoint | Metoda | Opis |
|----------|--------|------|
| `/push-api/csv?type=results\|scorers\|teams\|lineups` | GET | Proxy CSV Google Sheets |
| `/push-api/vapid-public-key` | GET | Klucz VAPID publiczny |
| `/push-api/check-subscription?endpoint=...` | GET | Czy endpoint istnieje na serwerze (`{exists: bool}`) — używane przy starcie strony do wykrycia resetu subskrypcji |
| `/push-api/subscribers-count` | GET | Liczba subskrybentów |
| `/push-api/subscribe` | POST | Zapis subskrypcji |
| `/push-api/unsubscribe` | POST | Wypisanie |
| `/push-api/test-push` | POST | Test push (wymaga `X-Api-Key`) |
| `/push-api/log-install` | POST | Logowanie instalacji PWA |
| `/push-api/teams-list` | GET | JSON lista drużyn (alfabetycznie) |
| `/push-api/photos-list` | GET | JSON lista albumów ze zdjęciami |

---

## 📐 Konwencje i zasady

- **Nie testuj skryptów raportowych lokalnie (WSL)** — tylko na serwerze
- **Bump wersji** przy każdej zmianie CSS/JS — wszystkie 4 miejsca naraz
- **Cache-busting** przez query string `?v=X.XX.dd.mm.rr`
- **JS inline** w `index.html` — nie ma osobnego pliku JS dla logiki strony
- **Ciemny motyw** — nie używaj jasnych kolorów bez zmiennych CSS
- **Responsive** — breakpoint `600px`, nie dodawaj nowych breakpointów bez potrzeby
- **state.json** i **subscriptions.json** — nie commitować, nie edytować ręcznie
- **Raport turnieju** — format HTML (nie PDF), plik `assets/raport-memorial-2026.html`
- `fetchTimeout(url, 7000)` — używaj zamiast zwykłego `fetch()` dla CSV; automatycznie wysyła `If-None-Match` z `_csvEtags[url]` jeśli znany; obsługuje 304 → `{ status304: true }`
- **SW cache** (`sw.js`): `CACHE_NAME = 'memorial-v12.12.28.06.26'`. Strategia: HTML (`/, /index.html, /o-memoriale.html`) → **network-first** (zawsze świeże, fallback na cache przy braku sieci); ikony (`assets/icons/`) → **cache-first**; JS/CSS z `?v=` query string → brak przechwytu (sieć). Przy dodaniu nowych stron HTML — dodaj do `NETWORK_FIRST_ASSETS` i **bumpuj `CACHE_NAME`**. Activate czyści stare cache automatycznie. SW rejestrowany z `{ updateViaCache: 'none' }` — przeglądarka zawsze sprawdza sw.js bez HTTP cache.
- **ETag / 304** — server.js oblicza MD5 każdego CSV i odsyła `ETag: "hash"`. Klient przechowuje ETag w `_csvEtags{}` i przy kolejnym żądaniu wysyła `If-None-Match`; 304 = skip re-render (0 B transfer). Dotyczy: `loadData`, `loadScorers`, `loadTeamCount`, `getLineupsData`.

---

## 🆕 Nowe funkcje (v11.06)

### SSE — Server-Sent Events
Zastąpienie `setInterval` pollingu. Serwer pushuje dane do przeglądarek.

**Serwer (`server.js`):**
- `GET /stream` — SSE endpoint; `sseClients` Set; przy połączeniu wysyła `init` z aktualnymi danymi
- Co 60s: `fetchCSV` dla `results`, `scorers`, `teams`, `lineups`, porównanie etag → `update` (zmiana) lub `heartbeat` (brak zmian), oba z `ts` = `toLocaleTimeString('pl-PL')`
- `sseBroadcast(payload)` — wysyła do wszystkich klientów

**Klient (`index.html`):**
- `startSSE()` → `EventSource(SSE_URL)`, `applySSEPayload(msg)` obsługuje `init/update/heartbeat`
- `_sseScorersText` / `_sseTeamsText` / `_sseLineupsText` — bufor danych CSV z SSE
- Przy `update`: dane zapisują się do cache i renderują odpowiednie sekcje (`results`, `scorers`, `teams`, `lineups`).
- Przy `heartbeat`: cache składu jest invalidowany, aby od razu wykryć ewentualną zmianę przy następnym otwarciu modalu.
- Fallback: `startPolling()` gdy EventSource niedostępny lub błąd przy pierwszym połączeniu
- `Aktualizacja: HH:MM:SS` pochodzi z serwera — wszyscy użytkownicy widzą ten sam timestamp

**nginx:** `location /push-api/stream` z `proxy_buffering off; proxy_read_timeout 3600s;` — **przed** `location /push-api/`

---

## 🆕 Nowe funkcje (v11.05)

### Pasek stanu turnieju (live-badge)
`updateLiveBadge()` w `index.html` wylicza fazy z czasów meczów w CSV:
- przed pierwszym meczem grupowym → countdown
- od pierwszego meczu grupowego → ⚽ Faza grupowa
- od pierwszego meczu pucharowego → 🥊 Faza pucharowa
- w czasie finału → 🏆 FINAŁ
- po ostatnim meczu → 🏆 Turniej zakończony · Zwycięzca: [z CSV]

### Widget ostatnie + nadchodzące mecze
`renderRecentUpcoming()` — widoczny: dzień turnieju LUB gdy są wyniki LUB gdy `?testtime=` jest ustawiony. Sekcja `#ostatnie-nadchodzace-mecze-row` — 4 ostatnie wyniki + 4 kolejne mecze; po wpisaniu wyniku ostatniego meczu pokazuje przyciski do raportu i klasyfikacji generalnej.

### Statystyki turnieju (modal)
`openTournamentStatsModal()` / `renderTournamentStatsModal()` — liczba meczy, goli, śr. gole/mecz, najskuteczniejsza drużyna, zwycięzca. Dostępne w menu `📈 Statystyki turnieju`.

### Liczba subskrybentów push
`_updateSubCountDisplay(realCount)` — wyświetla `realCount + 20`; próg widoczności: ≥ 30. Widoczne w: stopce (`#sub-count-footer`), ogłoszeniu push, panelu powiadomień.

### Widget pogody
`fetchWeather()` — API: `open-meteo.com`, coords 53.3951/19.6445 (Gwiździny), data 28.06.2026. WMO weathercode → emoji + opis. Widoczny w harmonogramie (przed 08:30) i prawej kolumnie sekcji Lokalizacja.

### Ogłoszenie: Zaplecze i wyżywienie
Karta `fb-post-card--info` z 3 sekcjami (`info-card-row` + `info-card-divider`): szatnie KS Wicher, poczęstunek/woda, MDP Gwiździny bufet.

### Lista drużyn z rezerwą
`loadTeamCount()` czyta `TEAMS_CSV_URL` (A1:C17). Wykrywa wiersz "z rezerwa" → C = łączna liczba. Gdy ≥ 13: `🔴 Lista rezerwowa zamknięta`, lista rezerwy bez numerów LP, licznik = "12 / 12 + lista rezerwowa".

### Parametry testowe URL
- `?testtime=HH:MM` — symulacja godziny (live-badge, widget mecze, phasowe warunki)
- `?testsubs=N` — symulacja liczby subskrybentów push
