# Współpraca

Dziękuję za chęć pomocy! Poniżej to, co ułatwia szybkie przyjęcie zmiany.

## Zanim zaczniesz

- Błąd lub pomysł zgłoś jako **issue** (są szablony). Większe zmiany najpierw omów w issue.
- **Luki bezpieczeństwa nie zgłaszaj publicznie** — patrz [SECURITY.md](SECURITY.md).
- Obowiązuje [kodeks postępowania](CODE_OF_CONDUCT.md).

## Środowisko

```bash
cp push-server/.env.example push-server/.env
docker compose run --rm push-server node scripts/generate-keys.js
docker compose up --build -d
docker compose exec -it push-server node scripts/create-admin.js
```

Strona: <http://localhost:8082>, panel: <http://localhost:8082/admin/>. Do testu po HTTP ustaw w `push-server/.env`: `SITE_URL=http://localhost:8082` i `COOKIE_SECURE=0`. Dane próbne: `docs/wdrozenie.md`.

Testy (Node 24):

```bash
cd push-server && npm ci && node --test
node --test admin/bracket-ascii.test.js
```

## Zasady kodu

- **Serwer:** bez nowych zależności bez uzasadnienia (korzystamy z wbudowanych `node:sqlite`, `node:test`, `node:crypto`). Logika turnieju w czystych funkcjach (`push-server/tournament/`), zapytania w `db/repo/`, reguły w `service/`, trasy cienkie. Nowe zachowanie = test.
- **Panel i strony:** czysty JS bez bibliotek i bundlera. **Zero `innerHTML` z danymi** — dane wstawiaj przez `textContent` / `Admin.el`. Szczegóły: [admin/contract.md](admin/contract.md).
- **Bezpieczeństwo:** nie osłabiaj sprawdzania sesji, `Origin`, limitów ani nagłówków; zmiany w `auth/`, `docker/` i `Dockerfile` opisz w PR.
- **Język:** interfejs i dokumentacja po polsku; nazwy w kodzie angielskie lub polskie zgodnie z otoczeniem.
- Punkty w tabelach są na stałe 3/1/0.

## Czego nie commitować

Nigdy: plików `.env`, kluczy i tokenów, kopii bazy (`*.db`), nazwisk, telefonów, danych płatności, składów z nazwiskami, raportów z danymi osobowymi. Prawdziwe dane żyją w osobnym repozytorium prywatnym.

## Commity i Pull Requesty

- Małe, tematyczne PR-y. Komunikat commita po polsku, tryb rozkazujący, najlepiej `typ(zakres): opis` (np. `feat(admin): …`, `fix(turniej): …`, `docs: …`, `security: …`).
- Przed PR: testy przechodzą, opisz co i dlaczego, dołącz zrzut ekranu przy zmianach wyglądu (laptop i telefon 360 px).
- Aktualizuj dokumentację w `docs/` i [CHANGELOG.md](CHANGELOG.md), gdy zmiana jest widoczna dla użytkownika.
- Obrazy Docker: `docker build --no-cache` przed oceną podatności (workflow „Obrazy Docker” uruchamiasz ręcznie w zakładce Actions).

## Licencja

Wysyłając zmianę, zgadzasz się na jej licencjonowanie na zasadach [MIT](LICENSE).
