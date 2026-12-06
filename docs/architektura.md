# Architektura

```text
Przeglądarka / PWA
      │ HTTPS (Cloudflare / reverse proxy)
      ▼
┌─────────────┐   /push-api/*   ┌──────────────────────┐
│ web (nginx) │ ───────────────▶│ push-server (Node 24)│
│ strony      │                 │ Express + SQLite     │
│ statyczne   │                 │ powiadomienia push   │
└─────────────┘                 └──────────┬───────────┘
                                           │ wolumen push-data
                                           ▼
                          tournament.db, subskrypcje, kopie bazy
```

Dwa kontenery (`docker-compose.yml`): **web** (nginx bez roota, port 8080 → 8082 na hoście) i **push-server**. Oba mają system plików tylko do odczytu, bez uprawnień (`cap_drop: ALL`) i `no-new-privileges`.

## Strony

| Adres | Co to |
|-------|-------|
| `/` | Stała strona główna (`home.html`) — zapisy, lista edycji |
| `/memorial-2026` | Zamrożona strona I Memoriału (dane z `assets/data/editions/2026.json`) |
| `/memorial-<rok>` | Każda następna edycja: ten sam szablon `turniej.html`, dane z API |
| `/admin/` | Panel do prowadzenia turnieju (statyczny JS, logowanie kontem) |

`turniej.html` ma układ strony 2026. Dane bierze z `/push-api/t/state` (turniej w toku), a po archiwizacji z `/push-api/t/archive/<rok>`. Odświeża się co 30 s.

## Serwer (push-server)

- **Baza:** SQLite (`node:sqlite`) w `DATA_DIR/tournament.db`: turnieje, drużyny, zawodnicy, grupy, mecze, wyniki, konta, sesje, dziennik zmian.
- **Silnik turnieju** (`tournament/`): czyste funkcje — rozlosowanie meczów w grupach, tabele, drabinka pucharowa, terminarz. Testowane bez bazy.
- **Warstwy:** `db/repo/*` (zapytania) → `service/tournament.js` (reguły) → `routes/*` (cienkie trasy HTTP). Zapis z blokadą optymistyczną (`version`, błąd 409 przy konflikcie).
- **Wynik meczu:** gole drużyny = suma goli zawodników + gole samobójcze przeciwnika; w pucharach remis wymaga różnych karnych. Status meczu (zaplanowany / trwa / czeka na wynik / zatwierdzony) wynika z czasu i zatwierdzenia.
- **Punkty:** 3 / 1 / 0, na stałe.
- **Powiadomienia:** `notify/events.js` — start, połowa i koniec fazy grupowej, mecze drużyn, finał, król strzelców, koniec turnieju. Każde wysyłane najwyżej raz. Subskrypcje drużynowe dopasowywane po nazwie drużyny.
- **API publiczne:** `/t/state`, `/t/teams`, `/t/archive`, `/t/archive/:rok`. **Admin:** `/admin/*` (wymaga sesji). Opis tras: `push-server/routes/contract.md`.
- **Starsze trasy** (subskrypcje push, `/teams-list`, pogoda, formularz uwag) działają jak w 2026; źródła Google Sheets (`CSV_URL…`) są opcjonalne i potrzebne tylko dla starej edycji.

## Panel admina

Czysty JS bez bibliotek i bez `innerHTML` z danymi. Widoki w `admin/views/`, wspólne funkcje (`Admin.api`, okna, powiadomienia) w `admin/lib.js`, wygląd w `admin/admin.css`. Kontrakt: `admin/contract.md`.
