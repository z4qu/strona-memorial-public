# Docker

Ten wariant uruchamia stronę statyczną w nginx oraz `push-server` jako osobny kontener Node.js. Nginx proxy'uje API pod `/push-api/`, więc frontend działa lokalnie i na domenie produkcyjnej bez wpisywania adresu API na sztywno.

## Start lokalny

```bash
cp push-server/.env.example push-server/.env
docker compose run --rm push-server node scripts/generate-keys.js
```

Wklej wygenerowane wartości `VAPID_PUBLIC_KEY` i `VAPID_PRIVATE_KEY` do `push-server/.env`. Do lokalnego testu ustaw:

```env
SITE_URL=http://localhost:8082
```

Worker używa `TOURNAMENT_START` i `FINAL_APPROX_START` z `push-server/.env` do automatycznych powiadomień o starcie turnieju oraz finale. Gdy ich nie ustawisz, spróbuje wyciągnąć godziny z Google Sheets.

Potem uruchom całość:

```bash
docker compose up --build -d
```

Strona będzie dostępna pod adresem:

```text
http://localhost:8082
```

## Przydatne komendy

```bash
docker compose logs -f
docker compose logs -f push-server
docker compose restart push-server
docker compose down
```

Dane runtime serwera push są trzymane w volume `strona-memorial_push-data`, m.in. subskrypcje, statystyki, cache drużyn i stan wysłanych powiadomień.

## Produkcja

Na produkcji ustaw w `push-server/.env`:

```env
SITE_URL=https://twoja-domena.pl
```

Jeśli kontener nginx stoi bezpośrednio za Cloudflare albo innym reverse proxy, wystaw port `8080` kontenera `web` (nginx działa jako użytkownik nginx, bez roota, dlatego nie używa portu 80) na port oczekiwany przez proxy. Domyślnie lokalnie Compose mapuje go na `8082`.

## Deploy przez GitHub

Na serwerze sklonuj repozytorium raz:

```bash
mkdir -p /opt/stacks
cd /opt/stacks
git clone https://github.com/TWOJ_LOGIN/strona-memorial.git
cd /opt/stacks/strona-memorial
nano push-server/.env
docker compose up -d --build
```

Kolejne wdrożenia wykonuje skrypt `deploy.sh`. Najpierw porównuje lokalny commit z aktualną gałęzią na GitHubie. Jeśli GitHub ma nowszą wersję, pobiera ją metodą fast-forward; jeśli nie ma zmian, od razu przechodzi dalej. Następnie buduje obrazy, uruchamia stack, sprawdza stronę i Push API, a na końcu usuwa stare obrazy tego projektu oraz nieużywany cache buildów starszy niż 24 godziny:

```bash
cd /opt/stacks/strona-memorial
./deploy.sh
```

W razie potrzeby można ustawić inny okres przechowywania cache, np. 72 godziny:

```bash
BUILD_CACHE_MAX_AGE=72h ./deploy.sh
```

Skrypt nie wykonuje `docker compose down` i nie usuwa wolumenów, dlatego dane `push-server` pozostają zachowane. Nie uruchamiaj `docker system prune --volumes` na serwerze z wieloma aplikacjami.

`push-server/.env` zostaje tylko na serwerze i nie jest wysyłany do GitHuba.
