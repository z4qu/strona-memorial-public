# Memoriał im. Bolesława Groszkowskiego

Strona turnieju piłkarskiego i platforma do prowadzenia go na żywo: panel admina, tabele i drabinka, wyniki, powiadomienia push i archiwum edycji.

*English: website and live tournament platform for the Bolesław Groszkowski Memorial football tournament — admin panel, standings and bracket, live results, web push notifications and an edition archive.*

[![CI](https://github.com/z4qu/strona-memorial-public/actions/workflows/ci.yml/badge.svg)](https://github.com/z4qu/strona-memorial-public/actions/workflows/ci.yml)
[![Licencja: MIT](https://img.shields.io/badge/licencja-MIT-blue.svg)](LICENSE)

## Co potrafi

- **Panel admina** (`/admin/`): kreator turnieju, drużyny i grupy, terminarz, wpisywanie wyników i strzelców, tabele, faza pucharowa, wydruk protokołów, archiwizacja.
- **Strona turnieju** (`/memorial-<rok>`): wyniki, tabele, drabinka, król strzelców, odświeżanie co 30 s. Każda edycja korzysta z tego samego szablonu.
- **Powiadomienia push** (PWA): start turnieju, mecze obserwowanych drużyn, finał, koniec turnieju.
- **Archiwum edycji**: zamrożone dane zakończonych turniejów, bez danych osobowych.

## Szybki start

Wymagane: Docker z Compose.

```bash
cp push-server/.env.example push-server/.env
docker compose run --rm push-server node scripts/generate-keys.js   # wpisz klucze VAPID do push-server/.env
# do testu po HTTP w push-server/.env: SITE_URL=http://localhost:8082 i COOKIE_SECURE=0
docker compose up --build -d
docker compose exec -it push-server node scripts/create-admin.js    # konto do panelu
```

Strona: <http://localhost:8082> · panel: <http://localhost:8082/admin/>

Dane próbne (osobna baza, nigdy produkcja): `docker compose exec -e ALLOW_SEED=1 push-server node scripts/seed-demo.js --no-play`.

## Testy

```bash
cd push-server && npm ci && node --test     # serwer, silnik turnieju, bezpieczeństwo tras
node --test admin/bracket-ascii.test.js     # drabinka w panelu
```

## Struktura

```text
admin/          panel admina (czysty JS, bez bibliotek)
push-server/    serwer Node.js: API turnieju, SQLite, powiadomienia push
  tournament/   silnik turnieju (czyste funkcje)
docker/         konfiguracja nginx
assets/         grafiki, dane przykładowe edycji
docs/           dokumentacja
turniej.html    szablon strony każdej edycji od 2027
```

## Dokumentacja

[docs/](docs/README.md): [architektura](docs/architektura.md) · [wdrożenie](docs/wdrozenie.md) · [obsługa turnieju](docs/obsluga-turnieju.md) · [edycje i dane](docs/edycje-i-dane.md) · [bezpieczeństwo](docs/bezpieczenstwo.md)

## Dane i prywatność

To jest publiczna, oczyszczona kopia kodu. Nie zawiera rejestracji, telefonów, płatności, składów, subskrypcji push, plików `.env` ani kopii bazy; archiwum używa danych anonimowych. Prawdziwe dane trzymaj w osobnym, prywatnym repozytorium (patrz [docs/edycje-i-dane.md](docs/edycje-i-dane.md)).

## Współpraca i bezpieczeństwo

Zasady zgłaszania zmian: [CONTRIBUTING.md](CONTRIBUTING.md) · kodeks postępowania: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · luki bezpieczeństwa: [SECURITY.md](SECURITY.md) · historia zmian: [CHANGELOG.md](CHANGELOG.md).

## Licencja

Kod: [MIT](LICENSE) © 2026 Jan Gawiński.

Licencja MIT **nie obejmuje** logotypów, herbów i zdjęć podmiotów trzecich w `assets/logos/` (Gmina Bratian, Sołectwo Gwiździny, KS Wicher Gwiździny, patron medialny) — pozostają własnością ich właścicieli i służą wyłącznie do identyfikacji turnieju.
