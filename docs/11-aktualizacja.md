# 🔄 Aktualizacja strony i serwera push

## Aktualizacja plików strony

### 1. Wprowadź zmiany lokalnie (stacja robocza)
```
<katalog_roboczy>/strona/
```

### 2. Zwiększ wersję CSS/JS (jeśli zmieniano te pliki)
W `home.html` i aktywnych plikach `memorial-ROK.html`:
```html
<link rel="stylesheet" href="/styles.css?v=16.27.07.26">   ← zwiększ v=N
<script src="/nav.js?v=16.27.07.26"></script>              ← zwiększ v=N
```

### 3. Wyślij zmiany na GitHub

```bash
git status
git add .
git commit -m "Update memorial app"
git push
```

### 4. Zaktualizuj serwer

```bash
cd /opt/strona-memorial
git pull
docker compose up -d --build
```

### 5. Sprawdź kontenery
```bash
docker compose ps
docker compose logs --tail 80
```

---

## Aktualizacja push servera

### Zmiana kodu (server.js lub worker.js)
```bash
git pull
docker compose up -d --build push-server
docker compose logs --tail 80 push-server
```

### Zmiana konfiguracji (.env)
```bash
nano push-server/.env
docker compose restart push-server
```

### Dodanie nowych zależności npm
```bash
git pull
docker compose up -d --build push-server
```

---

## Zmiana kluczy VAPID

> ⚠️ Zmiana kluczy VAPID unieważnia wszystkie istniejące subskrypcje. Użytkownicy muszą się zapisać ponownie.

```bash
docker compose run --rm push-server npm run generate-keys
nano push-server/.env
docker compose down
docker volume rm strona-memorial_push-data
docker compose up -d --build
```

Następnie zaktualizuj `home.html` — przy następnej wizycie użytkownika przeglądarka wykryje nieważną subskrypcję i pokaże przycisk 🔔 do ponownego zapisu, gdy powiadomienia będą ponownie aktywne.

---

## Aktualizacja feedback (Apps Script)

Jeśli zmieniasz logikę zapisu zgłoszeń:
1. Edytuj skrypt w Google Apps Script
2. Wdróż nową wersję (nowy deployment URL)
3. Zmień `FEEDBACK_SCRIPT_URL` w `push-server/.env`
4. Uruchom `docker compose restart push-server`

---

## Reset powiadomień (przed turniejem)

**Nie musisz robić nic ręcznie** — worker.js automatycznie czyści wyniki w `state.json`, jeśli według harmonogramu z Google Sheets pierwszy mecz jeszcze się nie rozpoczął. Wystarczy że serwer jest uruchomiony.

Jeśli chcesz wymusić reset ręcznie (np. po testach w dniu turnieju):
```bash
docker compose exec push-server sh -lc 'printf "%s\n" "{\"sent\":{},\"koResults\":{},\"groupResults\":{}}" > /app/data/state.json'
docker compose restart push-server
```

---


## Ręczne skrypty powiadomień

```bash
# Grupy rozlosowane
bash /opt/memorial/docs/scripts/send-groups-ready.sh --dry   # podgląd
bash /opt/memorial/docs/scripts/send-groups-ready.sh         # wyślij

# Zapisy zakończone
bash /opt/memorial/docs/scripts/send-signup-closed.sh --dry  # podgląd
bash /opt/memorial/docs/scripts/send-signup-closed.sh        # wyślij
```

---

## Statystyki i monitoring

```bash
# Szybki podgląd statystyk (instalacje, subskrybenci, platformy)
bash /opt/memorial/docs/scripts/check-stats.sh
```

---

## Reset stanu workera

Użyj przed turniejem, gdy chcesz wyzerować zapisane stany wyników (state.json):

```bash
# Z potwierdzeniem
bash /opt/memorial/docs/scripts/reset-state.sh

# Bez potwierdzenia (np. w skrypcie)
bash /opt/memorial/docs/scripts/reset-state.sh --force
```

> ⚠️ Uruchamiaj tylko gdy arkusz jest pusty lub przed pierwszym wpisem wyników!

---

## Aktualizacja nginx

```bash
nano /etc/nginx/sites-available/memorial
nginx -t                    # sprawdź składnię
systemctl reload nginx      # zastosuj (bez downtime)
```

---

## Checklist przed turniejem (28 czerwca)

```
□ state.json — reset automatyczny przy starcie PM2 przed turniejem (worker.js)
  ↳ jeśli uruchamiasz PM2 przed pierwszym meczem z harmonogramu Google Sheets → reset nastąpi automatycznie
  ↳ jeśli chcesz ręcznie: echo '{"sent":{},"koResults":{},"groupResults":{}}' > /opt/memorial/push-server/state.json
□ pm2 list → push-server online
□ curl https://memorial.z4quuu.com/push-api/subscribers-count → liczba > 0
□ Przetestować test-push dzień przed
□ Sprawdzić endpoint testowy: https://memorial.z4quuu.com/push-api/csv?type=lineups (oraz results/scorers/teams)
□ Sprawdzić godziny w Google Sheets: pierwszy mecz grupowy i wiersz Finał
□ Przy zmianie składu meczowego: zaktualizować `LINEUPS_CSV_URL` i wykonać `pm2 restart push-server --update-env`
□ Wgrać aktualne pliki strony
□ teams_cache.json — tworzony automatycznie przez worker.js przy pierwszym cyklu
□ subscriptions_teams.json zostanie utworzony automatycznie przy pierwszej subskrypcji drużyny
□ PHOTOS_URL_1= oraz PHOTOS_URL_2= uzupełnić po turnieju gdy będą zdjęcia
□ pm2 restart push-server --update-env (po wyczyszczeniu state)
```
