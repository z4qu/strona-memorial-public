# 🚀 Instalacja serwera push

## Wymagania

- VPS z Ubuntu/Debian
- Node.js 18+ (zalecane 20.x)
- nginx (już skonfigurowany)
- PM2 (menedżer procesów)

---

## Krok 1 — Sprawdź Node.js

```bash
node --version    # powinno być v18+ lub v20+
npm --version
```

Jeśli Node.js nie jest zainstalowany lub jest stary:
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs
```

---

## Krok 2 — Skopiuj pliki na serwer

```bash
# Z lokalnej stacji roboczej:
scp -r <katalog_roboczy>/strona/push-server/* root@TWOJ_SERWER:/opt/memorial/push-server/
scp <katalog_roboczy>/strona/push-server/.env.example root@TWOJ_SERWER:/opt/memorial/push-server/
```

Lub jeśli katalog jeszcze nie istnieje:
```bash
ssh root@TWOJ_SERWER "mkdir -p /opt/memorial/push-server"
scp -r <katalog_roboczy>/strona/push-server/* root@TWOJ_SERWER:/opt/memorial/push-server/
```

---

## Krok 3 — Zainstaluj zależności

```bash
cd /opt/memorial/push-server
npm install
```

Spodziewany wynik: `added 89 packages`
Ostrzeżenia `fchown` lub `tar TAR_ENTRY_ERROR` są normalne na niektórych VPS — ignoruj je.

Sprawdź czy paczki działają:
```bash
node -e "require('express'); require('web-push'); require('node-fetch'); console.log('OK')"
```

---

## Krok 4 — Wygeneruj klucze VAPID

```bash
npm run generate-keys
```

Wypisze dwie linie — **zachowaj je**, będą potrzebne w `.env`:
```
VAPID_PUBLIC_KEY=BAxxx...
VAPID_PRIVATE_KEY=xxx...
```

> ⚠️ **Nigdy nie udostępniaj VAPID_PRIVATE_KEY** — to sekret, tylko na serwerze.

---

## Krok 5 — Utwórz plik .env

```bash
cp /opt/memorial/push-server/.env.example /opt/memorial/push-server/.env
nano /opt/memorial/push-server/.env
```

Uzupełnij wygenerowanymi kluczami i swoim emailem.
Szczegóły → [03-konfiguracja-env.md](03-konfiguracja-env.md)

---

## Krok 6 — Zainstaluj PM2

```bash
npm install -g pm2
```

---

## Krok 7 — Uruchom serwer

```bash
cd /opt/memorial/push-server
pm2 start server.js --name push-server
pm2 save
pm2 startup
# Skopiuj i wykonaj wypisaną komendę (sudo env PATH=...)
```

---

## Krok 8 — Sprawdź czy działa

```bash
pm2 list                                    # status: online
pm2 logs push-server --lines 10 --nostream # logi startowe
curl http://localhost:3001/vapid-public-key # lokalny test
```

---

## Krok 9 — Skonfiguruj nginx

Dodaj do `/etc/nginx/sites-available/memorial` — szczegóły → [04-konfiguracja-nginx.md](04-konfiguracja-nginx.md)

```bash
nginx -t && systemctl reload nginx
curl https://memorial.z4quuu.com/push-api/vapid-public-key
# → {"key":"BAxxx..."}
```

---

## Struktura katalogów po instalacji

```
/opt/memorial/push-server/
├── .env                  ← konfiguracja (klucze, URL-e)
├── .env.example          ← szablon
├── package.json
├── node_modules/         ← po npm install
├── server.js             ← Express API
├── worker.js             ← polling Sheets
├── subscriptions.json    ← auto-zarządzany
├── state.json            ← auto-zarządzany
├── subscriptions_teams.json  ← auto-zarządzany (subskrypcje drużyn)
├── teams_cache.json          ← auto-zarządzany (cache nazw drużyn)
└── stats.json                ← auto-zarządzany (statystyki instalacji PWA)
```
