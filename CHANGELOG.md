# Historia zmian

Format wg [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/), wersjonowanie wg [SemVer](https://semver.org/lang/pl/).

## [Unreleased]

## [2.0.0] - 2026-12-06

Turniej prowadzony w całości z panelu admina, bez arkuszy Google.

### Dodano
- Panel admina `/admin/`: kreator turnieju, drużyny i grupy, terminarz, wyniki i strzelcy, tabele, faza pucharowa, wydruk protokołów, użytkownicy, archiwizacja.
- Baza SQLite i silnik turnieju (grupy, tabele, drabinka, terminarz) z testami.
- Wspólny szablon strony edycji `/memorial-<rok>` (układ strony 2026) i archiwum edycji w formacie v2.
- Powiadomienia push z bazy (start, mecze drużyn, finał, koniec turnieju).
- Ogłoszenia na stronie turnieju edytowane w panelu; kopia bazy (`deploy.sh backup`); dane demo.
- Dokumentacja, licencja MIT, zasady współpracy, polityka bezpieczeństwa, CI.

### Zmieniono
- Nowy wygląd panelu (ciemny motyw, menu boczne i dolny pasek na telefonie).
- Punkty 3/1/0 na stałe; faza pucharowa wybierana jednym polem „Faza pucharowa od”.
- Link „Edycja <rok>” i lista edycji pobierane z API.

### Bezpieczeństwo
- Logowanie (scrypt), sesje, kontrola `Origin`, limity prób; test bezpieczeństwa wszystkich tras.
- Obraz push-server bez npm, aktualizacje pakietów Alpine i nginx.

## [1.0.0] - 2026-06-28

I Memoriał im. Bolesława Groszkowskiego: strona na żywo zasilana arkuszem Google, powiadomienia push, PWA, archiwum edycji 2026.
