# Edycje i dane

## Jak działają edycje

- **2026** — zamrożona strona `memorial-2026.html` z anonimowym przykładem `assets/data/editions/2026.json` (schemat v1).
- **2027 i dalej** — jedna strona-szablon `turniej.html`. Adres `/memorial-<rok>` obsługuje nginx wzorcem, więc nowa edycja **nie wymaga zmian w kodzie**: wystarczy utworzyć i aktywować turniej w panelu.
- Link „Edycja <rok>”, przyciski na stronie głównej i lista „Wszystkie edycje” biorą rok z API (aktywny turniej albo najnowsza zarchiwizowana edycja).

## Archiwizacja

Panel: **Turnieje → Archiwizuj** (po zatwierdzeniu finału). Zapisuje do bazy zamrożone dane edycji w formacie `schemaVersion: 2`: grupy z meczami i punktami, drabinkę (etapy), ranking ogólny, strzelców, listę drużyn. **Bez danych osobowych** (kontakty, telefony, płatności). Po archiwizacji:

- turniej jest tylko do odczytu (panel i API),
- `/push-api/t/archive` i `/push-api/t/archive/<rok>` zwracają dane publicznie,
- plik `memorial-<rok>.json` można pobrać z panelu.

## Dane prywatne

Kod jest publiczny; prawdziwe dane (nazwiska, telefony, raporty, PDF-y, kopie bazy) trzymaj w **prywatnym repozytorium danych** — tam też leży `deploy.sh`. Układ:

```text
strona-memorial/            (prywatne)
├── deploy.sh
├── push-server/.env        # sekrety (w .gitignore)
├── editions/ROK.json       # dane zakończonych edycji
├── editions/ROK/           # raporty edycji
├── pdf/                    # regulamin, zgoda, formularze (+ index.json z listą linków)
└── overlay/                # pliki nadpisujące przykładowe w drzewie aplikacji
```

`docs/scripts/sync-private-data.sh <ścieżka>` kopiuje te dane do drzewa aplikacji (nie trafiają do gita kodu); `--reset` wraca do danych przykładowych. `deploy.sh` robi to automatycznie przed buildem.

## Zasady

- Do publicznego repozytorium nigdy nie commituj nazwisk, telefonów, plików `.env`, kopii bazy ani raportów z danymi osobowymi.
- Zakończona edycja jest zamrożona i nie czyta danych bieżących.
