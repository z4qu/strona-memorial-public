# 🔍 Debugowanie — logi, błędy, diagnostyka

## Logi push servera

```bash
# Ostatnie 50 linii (bez trybu live)
pm2 logs push-server --lines 50 --nostream

# Tryb live (Ctrl+C aby wyjść)
pm2 logs push-server

# Tylko błędy
tail -f /root/.pm2/logs/push-server-error.log

# Tylko stdout
tail -f /root/.pm2/logs/push-server-out.log

# Wyczyść logi
pm2 flush push-server
```

---

## Logi nginx

```bash
tail -f /var/log/nginx/error.log
tail -f /var/log/nginx/access.log

# Filtruj push-api
tail -f /var/log/nginx/access.log | grep push-api
```

---

## Typowe błędy i rozwiązania

### `Error: No subject set in vapidDetails.subject`
**Przyczyna:** Brak lub błędny `VAPID_EMAIL` w `.env`
```bash
grep VAPID_EMAIL /opt/memorial/push-server/.env
# Musi być: VAPID_EMAIL=mailto:twoj@email.com
nano /opt/memorial/push-server/.env
pm2 restart push-server --update-env
```

---

### `[worker] Błąd: Cannot read properties of undefined (reading 'pre1h')`
**Przyczyna:** `state.json` zawiera `{}` bez kluczy `sent`/`koResults` — stara wersja `worker.js`
```bash
# Sprawdź wersję worker.js (musi mieć loadState z || {})
head -30 /opt/memorial/push-server/worker.js
# Zresetuj state.json
echo '{}' > /opt/memorial/push-server/state.json
pm2 restart push-server --update-env
```

---

### `[worker] Błąd pobierania CSV: Only absolute URLs are supported`
**Przyczyna:** `CSV_URL` nie jest ustawiony w `.env`
```bash
grep CSV_URL /opt/memorial/push-server/.env
# Musi być pełny URL https://docs.google.com/...
nano /opt/memorial/push-server/.env
pm2 restart push-server --update-env
```

---

### `404 Not Found` na `/push-api/`
**Przyczyna:** nginx nie przekierowuje do Node.js lub Node.js nie działa
```bash
# Sprawdź Node.js
curl http://localhost:3001/vapid-public-key

# Sprawdź nginx config
grep -A5 "push-api" /etc/nginx/sites-available/memorial

# Sprawdź lokalnie z Host header
curl -H "Host: memorial.z4quuu.com" http://127.0.0.1/push-api/vapid-public-key

# Przeładuj nginx
nginx -t && systemctl reload nginx
```

---

### Push server ciągle restartuje (↺ wysoka liczba w `pm2 list`)
```bash
pm2 logs push-server --lines 30 --nostream
# Sprawdź error.log — znajdź przyczynę crashu
```

---

### Powiadomienie push nie dociera na Android

**Sprawdź kolejno:**

1. Czy subskrypcja przeszła? (konsola przeglądarki F12)
   ```
   [push] subscribe error: ...
   ```
   Jeśli jest błąd — **wyłącz AdBlock** (blokuje wywołania push-api).

2. Czy masz zgodę na powiadomienia?
   - Chrome Android: Ustawienia → Powiadomienia → znajdź stronę
   - Lub: kłódka przy adresie URL → Uprawnienia

3. Wyślij testowe powiadomienie i sprawdź logi:
   ```bash
   API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env | cut -d= -f2)
   curl -X POST https://memorial.z4quuu.com/push-api/test-push \
     -H "Content-Type: application/json" \
     -H "X-Api-Key: $API_KEY" \
     -d '{"title":"Android test","body":"działa?"}'
   pm2 logs push-server --lines 10 --nostream
   ```

4. Subskrypcja wygasła — wyczyść i zapisz się ponownie:
   ```bash
   echo '[]' > /opt/memorial/push-server/subscriptions.json
   ```

---

### Powiadomienie nie dociera do urządzenia
**Sprawdź kolejno:**

1. Czy subskrybent jest zapisany?
   ```bash
   curl https://memorial.z4quuu.com/push-api/subscribers-count
   ```

2. Czy test-push zwraca `{"ok":true}`?
   ```bash
   API_KEY=$(grep STATS_API_KEY /opt/memorial/push-server/.env | cut -d= -f2)
   curl -X POST https://memorial.z4quuu.com/push-api/test-push \
     -H "Content-Type: application/json" \
     -H "X-Api-Key: $API_KEY" \
     -d '{"title":"Test","body":"Test"}'
   ```

3. Czy przeglądarka ma zgodę na powiadomienia?
   - Chrome: `chrome://settings/content/notifications`
   - Firefox: kłódka przy adresie → Uprawnienia → Powiadomienia

4. Czy Service Worker jest aktywny?
   - Chrome DevTools → Application → Service Workers

5. Czy subskrypcja nie wygasła?
   ```bash
   cat /opt/memorial/push-server/subscriptions.json
   # Wyczyść i zapisz się ponownie jeśli subskrypcja stara
   ```

---

### Service Worker nie aktualizuje się
```bash
# Sprawdź Cache-Control dla sw.js
curl -I https://memorial.z4quuu.com/sw.js
```

W Chrome DevTools → Application → Service Workers → kliknij **Update** lub **Unregister** i odśwież.

---

## Diagnostyka stanu systemu

```bash
# Wszystko naraz
echo "=== PM2 ===" && pm2 list
echo "=== PM2 autostart ===" && systemctl is-enabled pm2-root
echo "=== Nginx ===" && systemctl is-enabled nginx && systemctl status nginx --no-pager -l | head -5
echo "=== Port 3001 ===" && curl -s http://localhost:3001/vapid-public-key
echo "=== Subskrybenci ===" && curl -s https://memorial.z4quuu.com/push-api/subscribers-count
echo "=== State ===" && cat /opt/memorial/push-server/state.json
echo "=== Logi (ostatnie 10) ===" && pm2 logs push-server --lines 10 --nostream
```

---

## Sprawdzanie Google Sheets CSV

```bash
# Pobierz CSV i sprawdź pierwsze linie
curl -s "https://docs.google.com/spreadsheets/d/e/YOUR_PUBLIC_SHEET_ID/pub?gid=1026544356&single=true&output=csv" | head -5
```
