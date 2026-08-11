# 📱 PWA — Progressive Web App

## Czym jest PWA w tym projekcie

Strona turnieju działa jako PWA — można ją zainstalować na ekranie głównym telefonu/komputera i działa jak natywna aplikacja (bez paska adresu, z ikoną, z powiadomieniami push).

---

## Obsługa powiadomień push wg platformy

| Platforma | Push w przeglądarce | Push jako PWA |
|-----------|--------------------|--------------------|
| Android Chrome | ✅ | ✅ |
| Android Firefox | ✅ | ✅ |
| iOS Safari (przeglądarka) | ❌ | — |
| **iOS PWA (iOS 16.4+)** | — | ✅ |
| Desktop Chrome/Edge/Firefox | ✅ | ✅ |
| macOS Safari | ✅ (13+) | ✅ |

---

## Manifest PWA (`manifest.json`)

```json
{
  "name": "I Memoriał Gwiździny 2026",
  "short_name": "Memoriał",
  "id": "/",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#0f172a",
  "theme_color": "#0f172a",
  "icons": [
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "maskable" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

---

## Service Worker (`sw.js`)

Service Worker obsługuje:
- **Zdarzenie `push`** — odbiera powiadomienie i wywołuje `showNotification()`
- **Zdarzenie `notificationclick`** — otwiera stronę po kliknięciu w powiadomienie
- **Zdarzenie `install`/`activate`** — lifecycle SW

Lokalizacja: `/var/www/html/memorial/sw.js`

### Rejestracja SW (w `index.html`)
SW rejestruje się automatycznie przy wejściu na stronę — kod w bloku `// Service Worker + Web Push` w `index.html`.

---

## Instalacja PWA przez użytkownika

### Android (Chrome/Edge/Samsung)
- Przeglądarka automatycznie zaproponuje instalację
- Lub: Menu ⋮ → „Dodaj do ekranu głównego"
- Lub: klik przycisku „📲 Dodaj do ekranu głównego" w menu hamburger

### iOS Safari (iOS 16.4+ dla push)
1. Otwórz stronę w **Safari**
2. Naciśnij Udostępnij ⬆️
3. Wybierz „Dodaj do ekranu głównego"
4. Po zainstalowaniu — otwórz z ikony
5. Kliknij 🔔 Powiadomienia → zaakceptuj zgodę

### Desktop (Chrome/Edge)
- Ikona instalacji w pasku adresu
- Lub: Menu → „Zainstaluj stronę jako aplikację"

---

## Zachowanie PWA przy navigacji

- PWA otwiera się zawsze na stronie głównej (`/`) — zdefiniowane w `start_url`
- `/` jest stałą wizytówką Memoriału, a strony edycji działają pod `/memorial-ROK`
- Stary adres `/o-memoriale` przekierowuje na `/`

---

## Push przy pierwszej instalacji

Po zainstalowaniu PWA (Android/Desktop) sekcja push na stronie automatycznie pokazuje przycisk włączenia powiadomień.

---

## Sekcja push na stronie (entrypoint)

Wbudowana w stronę sekcja — widoczna jak inne karty (nie popup blokujący). Działa niezależnie od AdBlock.

### 3 warianty zależnie od urządzenia

| Urządzenie | Wariant | Treść |
|-----------|---------|-------|
| **PC (desktop)** | Info | „📱 Zainstaluj aplikację na telefon — powiadomienia o wynikach" |
| **Telefon (przeglądarka)** | Instalacja | „📲 Zainstaluj aplikację aby włączyć powiadomienia push" + przycisk |
| **PWA (standalone)** | Push | „🔔 Włącz powiadomienia push" + przycisk |

> W wariancie PWA sekcja pokazuje **tylko przycisk Włącz** (nie toggle). Po kliknięciu i subskrypcji sekcja znika. Wyłączenie dostępne tylko w menu hamburger lub sekcji Ogłoszenia.

### Zamykanie sekcji
| Przycisk | Działanie | Kiedy pojawi się ponownie |
|----------|-----------|--------------------------|
| **Włącz / Zainstaluj** | Akcja | — |
| **✕** | Zamknij | Przy następnym otwarciu (sessionStorage) |
| *(bez ✕ na PC)* | Zamknij trwale | Nigdy (localStorage `never`) |

### Resetowanie (dla testów)
```js
// W konsoli przeglądarki:
localStorage.removeItem('push-section');
sessionStorage.removeItem('push-section-closed');
// Odśwież stronę
```

---

## Przycisk 🔔 w menu hamburger

Przycisk widoczny na **wszystkich urządzeniach**, zawsze na górze menu.

| Urządzenie | Kliknięcie |
|-----------|------------|
| **PC** | Otwiera instrukcję instalacji PWA |
| **Telefon (przeglądarka)** | Otwiera instrukcję instalacji PWA |
| **PWA — nie zapisany** | Włącza powiadomienia (subscribe) — przycisk zielony po włączeniu |
| **PWA — zapisany** | Wyłącza powiadomienia (unsubscribe) |

---

## Sekcja Ogłoszenia — karta powiadomień

W sekcji Ogłoszenia (`#ogloszenia-section`) karta powiadomień:
- Gdy niezapisany → amber „🔔 Powiadomienia push — włącz i bądź na bieżąco" (klikalny)
- Gdy zapisany → zielony „✅ Powiadomienia włączone" (nieaktywny)

---

## Panel ustawień powiadomień (menu hamburger)

Dostępny przez `⚙️ Ustawienia powiadomień` w menu (gdy aktywne) lub `🔔 Powiadomienia` (gdy nieaktywne).

Panel zawiera dwie sekcje:

### 🌍 Wszystkie powiadomienia
- **Włączone** → dwa przyciski wyłączania:
  - `🔕 Wyłącz wszystkie` → potwierdź → wyłącza global + unsubscribe przeglądarki (koniec wszystkich push)
  - `🔕 Wyłącz globalne (drużyny zostają)` → potwierdź → usuwa tylko z globalnej listy, subskrypcja drużynowa pozostaje aktywna
- **Wyłączone** → przycisk `🔔 Włącz wszystkie powiadomienia`

### 📋 Powiadomienia drużyn
- Gdy brak subskrypcji push → przycisk `🔔 Aktywuj powiadomienia drużyn` (tworzy subskrypcję push BEZ rejestracji globalnej)
- Gdy push aktywny → lista checkboxów drużyn (zaznacz = powiadomienie przy każdym meczu grupowym tej drużyny)

---

## Statystyki instalacji PWA i subskrypcji

Instalacje PWA są automatycznie logowane do `/opt/memorial/push-server/stats.json`.

### Podgląd statystyk
```bash
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env | cut -d= -f2)

# Z serwera (lokalnie, header X-Api-Key lub ?key=)
curl -s -H "X-Api-Key: $API_KEY" http://localhost:3001/stats | python3 -m json.tool

# Skrócony widok — tylko podział platform
curl -s -H "X-Api-Key: $API_KEY" http://localhost:3001/stats | python3 -c \
  "import sys,json; d=json.load(sys.stdin); print(f'Installe: {d[\"pwa_installs\"]}  Push: {d[\"push_subscribers\"]}  Drużyny: {d[\"team_subscribers\"]}'); [print(f'  {k}: {v}') for k,v in d['by_platform'].items()]"
```

Przykładowa odpowiedź:
```json
{
  "pwa_installs": 5,
  "push_subscribers": 12,
  "team_subscribers": 4,
  "by_platform": {
    "Android": 3,
    "iOS": 1,
    "Windows": 1
  },
  "last_install": "2026-06-15T17:00:00.000Z",
  "recent_installs": [
    { "ts": "2026-06-15T17:00:00.000Z", "platform": "Android" },
    { "ts": "2026-06-14T10:30:00.000Z", "platform": "iOS" }
  ]
}
```

> Endpoint `/stats` jest **chroniony kluczem API** (`X-Api-Key` header lub `?key=`) — bez klucza zwraca `401 Brak dostępu`.
> `stats.json` tworzy się automatycznie przy pierwszej instalacji PWA. W Dockerze jest przechowywany w volume `strona-memorial_push-data`.

### Jak liczone są instalacje

| Platforma | Metoda |
|-----------|--------|
| Android Chrome | `appinstalled` event (przy instalacji) |
| iOS Safari | Pierwsze otwarcie w trybie standalone (flaga `pwa-launched` w localStorage) |
| Desktop Chrome/Edge | `appinstalled` event (przy instalacji) |

> Na iOS odinstalowanie aplikacji czyści localStorage — przy ponownej instalacji zostanie naliczona nowa instalacja.

---

## Modal „Zgłoś problem / sugestię"

Link w menu hamburger na dole: **🐛 Zgłoś problem / sugestię**

Formularz pozwala wysłać zgłoszenie do Google Sheets przez Apps Script.

### Konfiguracja

1. Utwórz Google Sheet → Rozszerzenia → Apps Script → wklej:

```javascript
function doPost(e) {
  const data = JSON.parse(e.postData.contents);
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  sheet.appendRow([data.ts, data.type, data.desc, data.url, data.ua]);
  return ContentService.createTextOutput('OK');
}
```

2. Wdróż jako **Web App** (Wykonaj jako: Ja; Dostęp: Wszyscy)
3. Apps Script URL i token wpisz do `.env` na serwerze (patrz `03-konfiguracja-env.md`):

```
FEEDBACK_SCRIPT_URL=https://script.google.com/macros/s/.../exec
FEEDBACK_TOKEN=CHANGE_ME_RANDOM_TOKEN
```

Klient wysyła zgłoszenia na `/push-api/feedback` — serwer przekazuje do Apps Script. URL Apps Script nigdy nie trafia do przeglądarki.

---

## Diagnostyka PWA

```bash
# Sprawdź czy manifest jest dostępny
curl https://memorial.z4quuu.com/manifest.json

# Sprawdź czy Service Worker jest dostępny
curl -I https://memorial.z4quuu.com/sw.js

# W przeglądarce Chrome DevTools:
# Application → Service Workers (status, update)
# Application → Manifest (weryfikacja)
# Application → Push Messaging (test push)
```
