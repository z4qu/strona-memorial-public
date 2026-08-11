# ⚙️ PM2 — zarządzanie procesem i autostart

## Podstawowe komendy

```bash
# Status wszystkich procesów
pm2 list

# Uruchomienie
pm2 start server.js --name push-server

# Restart (bez wczytania .env)
pm2 restart push-server

# Restart z wczytaniem nowych zmiennych z .env
pm2 restart push-server --update-env

# Zatrzymanie
pm2 stop push-server

# Usunięcie z PM2
pm2 delete push-server

# Logi na żywo
pm2 logs push-server

# Ostatnie N linii logów (bez trybu live)
pm2 logs push-server --lines 50 --nostream

# Wyczyszczenie logów
pm2 flush push-server

# Monitoring CPU/RAM
pm2 monit
```

---

## Autostart po reboot

### Konfiguracja (jednorazowo)
```bash
pm2 save          # zapisz aktualną listę procesów
pm2 startup       # wygeneruj i zainstaluj systemd service
```

`pm2 startup` wypisze komendę do skopiowania i wykonania, np.:
```
sudo env PATH=$PATH:/usr/bin /usr/local/lib/node_modules/pm2/bin/pm2 startup systemd -u root --hp /root
```
Wykonaj ją.

### Sprawdzenie
```bash
systemctl is-enabled pm2-root    # → enabled
systemctl status pm2-root        # → active (running)
```

### Po dodaniu nowego procesu
```bash
pm2 save    # zawsze po zmianach w liście procesów!
```

---

## Plik dump (lista procesów)

PM2 zapisuje listę procesów w:
```
/root/.pm2/dump.pm2
```

Przy reboot PM2 odtwarza procesy z tego pliku.

---

## Logi PM2

| Plik | Zawartość |
|------|-----------|
| `/root/.pm2/logs/push-server-out.log` | stdout (console.log) |
| `/root/.pm2/logs/push-server-error.log` | stderr (console.error, błędy) |

---

## Aktualizacja kodu

```bash
# Skopiuj nowy plik na serwer (np. worker.js)
scp <katalog_roboczy>/strona/push-server/worker.js root@SERWER:/opt/memorial/push-server/

# Na serwerze — restart z wczytaniem .env
pm2 restart push-server --update-env

# Sprawdź logi
pm2 logs push-server --lines 20 --nostream
```

---

## Typowe problemy

### Process ciągle restartuje (↺ wysoka liczba)
```bash
pm2 logs push-server --lines 30 --nostream
# Poszukaj błędu w error.log
```

Najczęstsze przyczyny:
- Brak lub błędny `.env` (np. brak `VAPID_EMAIL`)
- `CSV_URL` nie ustawiony lub błędny
- Problem z importem modułu

### PM2 nie startuje po reboot
```bash
pm2 startup       # ponownie skonfiguruj
pm2 save          # zapisz listę procesów
```

### Zmiany .env nie są widoczne
```bash
pm2 restart push-server --update-env    # ZAWSZE z tą flagą po zmianach .env
```
