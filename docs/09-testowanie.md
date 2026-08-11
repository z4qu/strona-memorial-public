# 🧪 Testowanie

## 1. Test API push servera

### Sprawdź czy serwer odpowiada
```bash
# Lokalnie (z serwera)
curl http://localhost:3001/vapid-public-key

# Przez Cloudflare (z zewnątrz)
curl https://memorial.z4quuu.com/push-api/vapid-public-key
# → {"key":"BAxxx..."}
```

### Liczba subskrybentów
```bash
curl https://memorial.z4quuu.com/push-api/subscribers-count
# → {"count":2}
```

### Wyślij testowe powiadomienie

#### Interaktywny skrypt (z serwera) — zalecane
```bash
bash /opt/memorial/docs/scripts/test-push.sh
```

Menu:
1. **Popraw** — zmień tytuł lub treść powiadomienia
2. **Zgadzam się** — wyślij do wszystkich globalnych subskrybentów
3. **Test feedback** — wyślij testowe zgłoszenie do Google Sheet
4. **Wyjdź**

#### Curl (ręcznie)
```bash
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env | cut -d= -f2)
curl -X POST http://localhost:3001/test-push \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $API_KEY" \
  -d '{"title":"Test 🔔","body":"Powiadomienia działają!"}'
# → {"ok":true}
```

---

## 2. Test subskrypcji (strona)

1. Otwórz `https://memorial.z4quuu.com` w Chrome/Edge/Firefox
2. Kliknij Menu hamburger ☰
3. Kliknij **🔔 Powiadomienia**
4. Zaakceptuj zgodę w oknie przeglądarki
5. Sprawdź `subscribers-count` — liczba powinna wzrosnąć o 1

---

## 3. Test Service Workera

### W Chrome DevTools (F12)
1. Zakładka **Application**
2. Sekcja **Service Workers**
   - Status: `activated and running` ✅
   - Source: `sw.js`
3. Przycisk **Push** → wpisz JSON i wyślij:
   ```json
   {"title":"Test DevTools","body":"SW działa!"}
   ```

---

## 4. Test powiadomień push end-to-end

**Krok 1** — Zapisz się przez stronę (punkt 2 wyżej)

**Krok 2** — Wyślij test przez API:
```bash
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env | cut -d= -f2)
curl -X POST https://memorial.z4quuu.com/push-api/test-push \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $API_KEY" \
  -d '{"title":"⚽ Test meczu","body":"Polska 3:0 Niemcy (1/4 finału)"}'
```

**Krok 3** — Powiadomienie powinno wyskoczyć na urządzeniu nawet gdy strona jest zamknięta.

---

## 5. Test PWA na iOS

1. Otwórz `https://memorial.z4quuu.com` w Safari na iPhone/iPad
2. Dotknij ⬆️ Udostępnij → „Dodaj do ekranu głównego"
3. Otwórz aplikację z ikony (nie z Safari!)
4. W menu ☰ powinien pojawić się **🔔 Powiadomienia**
5. Kliknij → zaakceptuj → sprawdź `subscribers-count`

> Wymaga iOS 16.4+

---

## 6. Test mechanizmu wykrywania zdarzeń

### Sprawdź logi workera
```bash
pm2 logs push-server --lines 100 --nostream
```

Szukaj linii:
```
[push] "⚽ 1/4 Finału: ..." → wysłano do N subskrybentów
```

### Symulacja zdarzenia (reset state)
```bash
# Usuń flagę konkretnego zdarzenia
cat /opt/memorial/push-server/state.json
# Edytuj: usuń "groupHalf": true, żeby wysłać ponownie
nano /opt/memorial/push-server/state.json
pm2 restart push-server --update-env
```

---

## 7. Test nginx proxy

```bash
# Lokalny test (z serwera, bypass Cloudflare)
curl -H "Host: memorial.z4quuu.com" http://127.0.0.1/push-api/vapid-public-key

# Test cache headers
curl -I https://memorial.z4quuu.com/styles.css
# → Cache-Control: public, max-age=604800 (7 dni)

curl -I https://memorial.z4quuu.com/icon-192.png
# → Cache-Control: public, immutable, max-age=31536000 (1 rok)
```

---

## 8. Test autostartu po reboot

```bash
reboot
# Po restarcie serwera:
pm2 list                  # push-server powinien być online
systemctl status nginx    # nginx powinien działać
```

---

## 9. Test sekcji push i powiadomień

### Reset pamięci (wyczyść wybory użytkownika)
W konsoli przeglądarki (F12 → Console):
```js
localStorage.removeItem('push-section');
sessionStorage.removeItem('push-section-closed');
```
Następnie odśwież stronę — sekcja push pojawi się ponownie.

### Sprawdzenie aktualnego stanu
```js
console.log({
  pushSection:       localStorage.getItem('push-section'),
  pushSectionClosed: sessionStorage.getItem('push-section-closed'),
  notifPermission:   Notification.permission,
  isPwa:             window.matchMedia('(display-mode: standalone)').matches
});
```

### Oczekiwane wartości
| Stan | Wartość localStorage |
|------|---------------------|
| Nigdy nie zamknął | `null` |
| Zamknął ✕ (ta sesja) | `null` w localStorage, `'1'` w sessionStorage |
| Zamknął trwale | `'never'` |

### Symulacja PWA (wariant push)
W Chrome DevTools:
1. F12 → Application → Manifest → kliknij **"Add to home screen"**
2. Lub: F12 → Sensors → Override → `display-mode: standalone`

---

## 10. Test powiadomień drużynowych

### Interaktywny skrypt (z serwera)
```bash
bash /opt/memorial/docs/scripts/test-push-team.sh
```

Menu:
1. **Popraw** — zmień tytuł lub treść testowego powiadomienia
2. **Zgadzam się** — wybierz drużynę z listy i wyślij push
3. **Wyjdź**

> Skrypt pobiera listę drużyn z aktywnych subskrypcji (`/teams-list`). Jeśli lista jest pusta — najpierw subskrybuj drużynę przez panel powiadomień na stronie.

### Curl (ręcznie)
```bash
API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env | cut -d= -f2)

# Lista drużyn (endpoint publiczny — bez klucza)
curl -s http://localhost:3001/teams-list

# Wyślij testowe push do drużyny
curl -X POST http://localhost:3001/test-push-team \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: $API_KEY" \
  -d '{"team":"Wicher","title":"⚽ Test","body":"Wicher 2:1 Sparta"}'
```

---

## 11. Test feedback modalu

1. Kliknij Menu hamburger ☰ → przewiń na dół → **🐛 Zgłoś problem / sugestię**
2. Wybierz typ, wpisz opis, kliknij Wyślij
3. Sprawdź Google Sheet — powinien pojawić się nowy wiersz z kolumnami: `ts | type | desc | url | ua`

> Jeśli `FEEDBACK_SCRIPT_URL` nie jest skonfigurowany w `.env` na serwerze, modal pokaże błąd serwera. Skonfiguruj Apps Script zgodnie z `docs/07-pwa.md`.
