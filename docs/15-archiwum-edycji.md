# Archiwum edycji

## Adresy

- `/` — stała wizytówka Memoriału, informacje o zapisach i lista edycji.
- `/memorial-2027` — placeholder przygotowywanej edycji 2027.
- `/memorial-2026` — zamrożona strona I Memoriału.
- `/historia-edycji` — przekierowanie na stronę główną z otwartym modalem wyboru edycji.
- `/o-memoriale` — przekierowanie do nowej strony głównej.

## Zasada

Każda edycja ma własny plik HTML i własny zapis danych w
`assets/data/editions/ROK.json`. Strona archiwalna nie może pobierać wyników,
składów, strzelców, pogody ani powiadomień z bieżącego API.

Strona główna korzysta z `home.html` i nie jest przypisana do konkretnego roku.
Każda zakończona edycja pozostaje pod własnym adresem i nie pobiera danych
z bieżącej edycji.

## Następna edycja

1. Rozwiń istniejący placeholder `memorial-ROK.html` do pełnej strony edycji.
2. Informacje wspólne, w tym status zapisów i kontakt, aktualizuj wyłącznie w `home.html`.
3. Harmonogram, ogłoszenia, wyniki i dokumenty trzymaj na stronie konkretnej edycji.
4. Dodaj edycję do modala w `nav.js`.
5. Dodaj trasę edycji do `docker/nginx.conf` i `sw.js`, a następnie zmień `CACHE_NAME`.
6. Po zakończeniu dodaj zapis danych `assets/data/editions/ROK.json` i odłącz źródła bieżące.
7. Nie modyfikuj zakończonych plików `memorial-ROK.html`, poza poprawkami błędów.
