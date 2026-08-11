# 🏗️ Architektura systemu

## Schemat ogólny

```
Użytkownik (przeglądarka / PWA)
        │
        │ HTTPS
        ▼
Cloudflare (CDN + SSL termination)
        │
        │ HTTP port 80
        ▼
nginx (VPS: memorial.z4quuu.com)
        │
        ├── /              → /var/www/html/memorial/   (pliki statyczne)
        ├── /push-api/     → proxy → localhost:3001    (Node.js push server)
        │
        ▼
Node.js Push Server (/opt/memorial/push-server/)
        │
        ├── server.js      → Express API (subscribe, unsubscribe, test-push, feedback, stats, csv proxy, teams)
        ├── worker.js      → co 30s odpytuje Google Sheets CSV
        │                    → wykrywa 7 zdarzeń → wysyła push
        ├── subscriptions.json       → lista zapisanych urządzeń
        ├── state.json               → stan wysłanych powiadomień
        ├── subscriptions_teams.json → subskrypcje per drużyna
        ├── teams_cache.json         → cache nazw drużyn z Google Sheets
        └── stats.json               → statystyki instalacji PWA i push
        │
        │ Web Push (VAPID)
        ▼
Google / Mozilla / Apple Push Services
        │
        ▼
Urządzenie użytkownika (Service Worker → showNotification)
```

---

## Komponenty

### Pliki statyczne (nginx)
| Plik | Opis |
|------|------|
| `home.html` | Stała strona główna Memoriału: idea, zapisy, edycje, organizatorzy i lokalizacja |
| `memorial-2027.html` | Placeholder przygotowywanej edycji 2027 |
| `memorial-2026.html` | Zamrożona strona I Memoriału pod `/memorial-2026` |
| `index.html` | Techniczny plik awaryjny; `/index.html` przekierowuje na `/` |
| `nav.js` | Nawigacja, modals, PWA, push subscribe, panel powiadomień, feedback modal |
| `styles.css` | Style |
| `sw.js` | Service Worker (odbiera push, pokazuje powiadomienie) |
| `manifest.json` | PWA manifest |

### Push Server (/opt/memorial/push-server/)
| Plik | Opis |
|------|------|
| `server.js` | Express API (subscribe, unsubscribe, test-push, feedback, stats, csv proxy, teams) |
| `worker.js` | Polling Google Sheets + wykrywanie zdarzeń |
| `.env` | Konfiguracja (klucze VAPID, URL-e, czasy) |
| `subscriptions.json` | Subskrypcje urządzeń (auto-zarządzany) |
| `state.json` | Stan wysłanych powiadomień (auto-zarządzany) |
| `subscriptions_teams.json` | Subskrypcje per drużyna (auto-zarządzany) |
| `teams_cache.json` | Cache nazw drużyn z Google Sheets (auto-zarządzany przez worker) |
| `stats.json` | Statystyki instalacji PWA i push (auto-zarządzany) |
| `package.json` | Zależności Node.js |

---

## Przepływ subskrypcji push

```
1. Użytkownik klika "🔔 Powiadomienia" w menu
2. Przeglądarka pyta o zgodę (Notification.requestPermission)
3. SW rejestruje subskrypcję (pushManager.subscribe z kluczem VAPID)
4. Subskrypcja wysyłana POST /push-api/subscribe → zapisana w subscriptions.json
5. Worker co 30s sprawdza warunki
6. Gdy warunek spełniony → webpush.sendNotification() do każdego subskrybenta
7. Serwis push (Google/Mozilla) dostarczy do urządzenia
8. Service Worker (sw.js) odbiera zdarzenie 'push' → showNotification()
```

---

## Technologie

| Technologia | Wersja | Rola |
|-------------|--------|------|
| Node.js | 20.x | Serwer push |
| Express | 4.x | API HTTP |
| web-push | 3.x | Wysyłanie VAPID push |
| node-fetch | 2.x | Pobieranie CSV z Sheets |
| PM2 | latest | Zarządzanie procesem |
| nginx | latest | Reverse proxy + static files |
| Cloudflare | - | CDN + SSL |
| Google Sheets | - | Źródło danych (CSV export) |
