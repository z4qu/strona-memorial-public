# Obsługa turnieju

Panel: `/admin/`. Konta dodaje się w widoku **Użytkownicy** (wszystkie mają pełny dostęp, bez ról). Wybór turnieju — lista u góry. Ekran **Start** zawsze podpowiada następny krok.

## Przed turniejem

1. **Turnieje → Nowy turniej** (kreator, 5 kroków):
   - Turniej: nazwa, rok, data, godzina startu.
   - Drużyny i grupy: liczba drużyn, liczba grup, limity (zawodnicy na drużynę, miejsca na liście głównej).
   - Faza pucharowa: wybór fazy startowej (finał / półfinały / ćwierćfinały / 1/8) i mecz o 3. miejsce. Lista dopasowuje się do liczby drużyn i grup.
   - Boiska i czas: liczba boisk, długość meczów, przerwa.
   - Podsumowanie.
2. **Drużyny** — zgłoszenia, kontakt, wpisowe, protokół, zawodnicy i sztab. Drużyny ponad limit trafiają na listę rezerwową.
3. **Grupy** — przydział drużyn do miejsc w grupach i boisk.
4. **Terminarz** → *Generuj terminarz* (po tym struktura jest zablokowana). Godziny i boiska można poprawiać przy meczu, a późniejsze mecze przesunąć jednym poleceniem.
5. **Turnieje → Aktywuj** — strona `/memorial-<rok>` zaczyna pokazywać turniej, a kibice dostają powiadomienia.
6. **Ustawienia → Ogłoszenia** — krótkie komunikaty na stronie turnieju (jedna linia = jedno; link po ` | `, tylko `https://`).

## W dniu turnieju

- **Terminarz** — przy meczu *Wpisz wynik*: gole drużyny i gole zawodników (przyciski −/+), samobójcze osobno, w pucharach remis wymaga karnych. Panel pilnuje zgodności (gole drużyny = suma goli zawodników + samobójcze przeciwnika). *Zatwierdź* publikuje wynik; do tego czasu mecz jest „czeka na wynik”.
- **Poprawka** zatwierdzonego wyniku jest możliwa; panel ostrzega, gdy zmieniłaby awans lub pary.
- **Tabele i strzelcy** — tabele grup i król strzelców. Przy remisie punktowym panel prosi o decyzję o kolejności.
- **Faza pucharowa** — po zakończeniu grup panel proponuje pary (miejsca z grup, np. A1–B4); możesz je zmienić i zatwierdzić. Ostrzeże, jeśli pierwsza runda zestawia drużyny z jednej grupy.
- **Wydruk protokołów** (Terminarz → *Drukuj protokoły*) — faule wpisuje się tylko na papierze.
- Wszystkie zmiany trafiają do dziennika (kto, co, kiedy).

## Po turnieju

**Turnieje → Archiwizuj** (wymaga zatwierdzonego finału). Turniej staje się tylko do odczytu, a strona `/memorial-<rok>` czyta dane z archiwum. Plik archiwum bez danych osobowych można pobrać z panelu. Więcej: [edycje-i-dane.md](edycje-i-dane.md).
