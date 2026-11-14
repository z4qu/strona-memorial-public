# 🧠 KICKOFF ENGINE — ARCHITEKTURA SYSTEMU

> **Dokument:** plan techniczny v2.0 — 17.06.2026
> **Baza:** doświadczenia z I Memoriału im. Bolesława Groszkowskiego

---

## 📋 SPIS TREŚCI

1. [Ogólna idea i zasady](#1-ogólna-idea)
2. [Typy rozgrywek](#2-typy-rozgrywek)
3. [Stos technologiczny](#3-stos-technologiczny)
4. [Wizard inicjalizacji](#4-wizard-inicjalizacji)
5. [Baza danych](#5-baza-danych)
6. [Backend — moduły](#6-backend--moduły)
7. [Realtime SSE](#7-realtime-sse)
8. [System ról i uprawnień](#8-system-ról-i-uprawnień)
9. [Admin Panel](#9-admin-panel)
10. [Tryb boiskowy admina](#10-tryb-boiskowy-admina)
11. [Głosowanie MVP](#11-głosowanie-mvp)
12. [Statystyki zawodników](#12-statystyki-zawodników)
13. [Powiadomienia](#13-powiadomienia)
14. [Backupy](#14-backupy)
15. [Bezpieczeństwo](#15-bezpieczeństwo)
16. [Frontend i PWA](#16-frontend-i-pwa)
17. [Deploy i DevOps](#17-deploy-i-devops)
18. [Wieloedycyjność i archiwum](#18-wieloedycyjność-i-archiwum)
19. [Flow systemu](#19-flow-systemu)
20. [Checklist implementacji](#20-checklist-implementacji)
21. [Lekcje z I Memoriału](#21-lekcje-z-i-memoriału)
22. [Tournament State Machine](#22-tournament-state-machine)

---

## 1. OGÓLNA IDEA

| Element | Rola |
|---------|------|
| Google Sheets | dane wejściowe: drużyny + zawodnicy |
| SQLite | cała logika turnieju, wyniki, statystyki |
| Backend | generuje turniej, liczy wszystko automatycznie |
| Admin | jedyna rola z logowaniem: wpisuje wyniki i statystyki meczu (także w ultraszybkim widoku mobilnym na boisku), zarządza turniejem |
| Frontend | live turniej + MVP + głosowanie dla kibiców |
| SSE | dane w czasie rzeczywistym, zero pollingu |

### Kluczowe zasady
- **Sheets = tylko dane wejściowe** — wyniki są w DB, nie w Sheets
- **Config = definicja turnieju** — jeden JSON generuje cały turniej
- **Backend generuje wszystko** — zero ręcznego tworzenia meczów
- **Losowanie = offline + przypisanie** — uczciwe, transparentne, z PDF dowodem
- **Offline-first w trybie boiskowym admina** — działa bez sieci, sync po powrocie
- **Traktujesz to jak Mistrzostwa Świata** — 100/100 Lighthouse, WCAG AA, zero downtime

---

## 2. TYPY ROZGRYWEK

System obsługuje trzy tryby poprzez pole `competition.type`:

| Tryb | Opis | Generator meczów |
|------|------|-----------------|
| `TOURNAMENT` | grupy → KO → finał | round-robin w grupach + bracket |
| `LEAGUE` | każdy z każdym | round-robin pełny (home/away lub 1 mecz) |
| `HYBRID` | liga → tabela → play-off | round-robin + TOP N → bracket |

**Zmienia się tylko generator meczów** — standings engine, statystyki i SSE identyczne dla wszystkich trybów.

### Uniwersalny model meczu

```json
{
  "teamA": "A1", "teamB": "B2",
  "scoreA": 2,   "scoreB": 1,
  "type": "GROUP | LEAGUE | PLAYOFF",
  "round": 5,
  "scheduledTime": "10:30",
  "status": "PENDING | LIVE | FINISHED | ABANDONED",
  "pitch_id": 1
}
```

---

## 3. STOS TECHNOLOGICZNY

| Warstwa | Technologia | Uzasadnienie |
|---------|-------------|-------------|
| Dane wejściowe | Google Sheets CSV | sprawdzony, zero konfiguracji dla organizatora |
| Baza | SQLite + WAL mode | jeden plik, backup trivial, wystarczy na 1-2 dni, 0 konfiguracji |
| Backend | Node.js + Express | kontynuacja z I Memoriału, sprawdzony |
| Realtime | SSE | lżejszy niż WebSocket, sprawdzony w v11.06 |
| Frontend | Vanilla JS + PWA | zero dependencji, szybkie na mobile |
| Deploy | Docker | izolacja, łatwy backup (SQLite jako volume) |
| Proxy | nginx | sprawdzony config, SSE wymaga dedykowanego bloku |
| SMS | SMSAPI.pl | ~0.08 PLN/SMS, prostym API, polski provider |
| Powiadomienia alt. | Telegram Bot | darmowy, działa offline (kolejkuje wiadomości) |

> **SQLite vs PostgreSQL:** SQLite idealny dla 1-dniowego turnieju (backup = 1 plik). PostgreSQL dopiero przy multi-serwer lub sezonowej lidze.

---

## 4. WIZARD INICJALIZACJI

Użytkownik przechodzi przez wizard **raz przed turniejem**. Wynikiem jest `tournament.config.json` + inicjalizacja DB.

### Kroki wizarda

**Krok 1 — Podstawowe dane**
```
Nazwa turnieju, data, miejsce, organizator
```

**Krok 2 — Typ rozgrywek**
```
○ TOURNAMENT   (grupy + KO)
○ LEAGUE       (każdy z każdym)
○ HYBRID       (liga → play-off)

Wariant KO:  ○ SINGLE_ELIMINATION  ○ DOUBLE_ELIMINATION
Remisy KO:   ○ Dogrywka → karne   ○ Od razu karne
```

**Krok 3 — Format grup** *(tylko TOURNAMENT/HYBRID)*
```
Liczba grup:       [4]
Drużyn w grupie:   [4]   →  ✅ Łącznie: 16 drużyn
Awansuje z grupy:  [2]   →  ✅ Do KO: 8 drużyn

⚠️ WALIDACJA: awansujących musi być 2^n (2,4,8,16...)
Poprawne kombinacje:
  4 grupy × 4 → awansuje 2 → 8 drużyn (1/4 finału) ✅
  4 grupy × 4 → awansuje 1 → 4 drużyny (1/2 finału) ✅
  3 grupy × 4 → awansuje 2 → 6 drużyn              ❌
```

**Krok 4 — Format KO**
```
Start fazy KO:  ○ 1/2 (4)  ○ 1/4 (8)  ○ 1/8 (16)  ○ 1/16 (32)
⚠️ Opcje niezgodne z konfiguracją grup są automatycznie blokowane

Mecze dodatkowe:
  ○ Mecz o 3. miejsce
  ○ Mecze o 5–8 miejsce  (wymaga min. 1/4 finału)
  ○ Pełna klasyfikacja generalna
```

**Krok 4b — Reguły sportowe**
```
Punktacja:    ○ 3/1/0 (standard)  ○ 2/1/0  ○ niestandardowe [W:__ R:__ L:__]
Tiebreakery:  [drag to order]
  1. Punkty
  2. Bezpośredni mecz
  3. Różnica bramek
  4. Bramki zdobyte
  5. Kartki (mniej = lepiej)
Walkower:     ○ 3:0 ○ 2:0 ○ dyskwalifikacja z turnieju
Remisy KO:    ○ dogrywka (5 min) → karne  ○ od razu karne
```

**Krok 4c — Parametry harmonogramu**
```
Liczba boisk:        [2]
Czas meczu:          [15] min  (+ [5] min rozgrzewki/bufor)
Przerwa między mecz: [5] min
Bufor faza grupowa → KO: [30] min
Bloki specjalne:
  ☑ Otwarcie turnieju:  [09:00] czas [15] min
  ☑ Przerwa obiadowa:   [12:30] czas [30] min
  ☑ Ceremonia zamknięcia: auto po finale, czas [30] min
```

**Krok 5 — Konto admina**
```
Login, hasło (min. 12 znaków), potwierdź hasło
API Key: [GENERUJ UUID]
⚠️ Hasło hashowane bcrypt:12. API Key do .env.
   Kolejne konta ADMIN (opcjonalnie) dodasz w panelu admina → Użytkownicy
```

**Krok 6 — Google Sheets — dane wejściowe**
```
Dwa linki (mogą wskazywać na RÓŻNE zakładki tego samego pliku):

  Arkusz drużyn:     [https://docs.google.com/spreadsheets/d/.../gid=0]
  Arkusz zawodników: [https://docs.google.com/spreadsheets/d/.../gid=1234567890]
  [ WERYFIKUJ OBA ] → ✅ Połączono — 12 drużyn | 84 zawodników

  💡 Jeden plik Google Sheets, dwie zakładki — wystarczy zmienić gid= w URL.
     Arkusz musi być udostępniony jako "Każdy z linkiem może wyświetlać".
```

**Szablon arkusza — wyświetlany INLINE w kreatorze (krok 6), zawsze widoczny**

```
┌─────────────────────────────────────────────────────────────────────┐
│ 📋 Jak powinien wyglądać Twój arkusz?          [ 📥 Pobierz szablon ]│
├─────────────────────────────────────────────────────────────────────┤
│  ZAKŁADKA "Drużyny"                                                  │
│  ┌──────┬──────────────────┬──────────────────┬────────────────┐    │
│  │ Lp.  │ Data zgłoszenia  │ Nazwa drużyny    │ Kontakt (opt.) │    │
│  ├──────┼──────────────────┼──────────────────┼────────────────┤    │
│  │  1   │ 2027-05-10       │ Wicher Gwiździny │ 500 100 200    │    │
│  │  2   │ 2027-05-11       │ Orkan Warszawa   │                │    │
│  └──────┴──────────────────┴──────────────────┴────────────────┘    │
│                                                                      │
│  ZAKŁADKA "Zawodnicy"                                                │
│  ┌─────┬──────────────────┬──────────────────┬───────┬──────┬──────┬───────────┐ │
│  │ Lp. │ Imię i nazwisko  │ Drużyna          │ Numer │ Poz. │ Kap. │ Funkcja*  │ │
│  ├─────┼──────────────────┼──────────────────┼───────┼──────┼──────┼───────────┤ │
│  │  1  │ Jan Kowalski     │ Wicher Gwiździny │  9    │ FWD  │      │           │ │
│  │  2  │ Marek Zając      │ Wicher Gwiździny │  1    │ GK   │ TAK  │           │ │
│  │  3  │ Piotr Trener     │ Orkan Warszawa   │       │      │      │ TRENER    │ │
│  └─────┴──────────────────┴──────────────────┴───────┴──────┴──────┴───────────┘ │
│                                                                      │
│  Poz.: GK | DEF | MID | FWD  • Kap.: TAK lub puste                 │
│  *Funkcja (tylko LIGA): TRENER | ASYSTENT | SZTAB                   │
└─────────────────────────────────────────────────────────────────────┘

  ⚠️ Kolumna C musi DOKŁADNIE odpowiadać nazwie z zakładki Drużyny
  ⚠️ Bez GK w drużynie — kategoria "Najlepszy Bramkarz" będzie niedostępna
  ⚠️ Brak kapitana w drużynie — ostrzeżenie (nie blokuje generowania)
  ⚠️ Więcej niż 1 kapitan w drużynie — ostrzeżenie, system bierze pierwszego

```

```
📋 ARKUSZ 1 — "Drużyny"

  A: Lp. │ B: Data zgłoszenia │ C: Nazwa drużyny  │ D: Kontakt (opcjonalne)
  ────────┼────────────────────┼───────────────────┼────────────────────────
  1       │ 2027-05-10         │ Wicher Gwiździny  │ 500 100 200
  2       │ 2027-05-11         │ Orkan Warszawa    │
  ...

  ⚠️ Wiersz 1 = nagłówek (pomijany przy imporcie)
  ⚠️ Kolumna C (Nazwa drużyny) — źródło prawdy, musi zgadzać się z arkuszem zawodników

📋 ARKUSZ 2 — "Zawodnicy"  (tryb TURNIEJ / LIGA)

  A     │ B                  │ C                 │ D      │ E        │ F        │ G
  Lp.   │ Imię i nazwisko    │ Drużyna           │ Numer  │ Pozycja  │ Kapitan  │ Funkcja*
  ──────┼────────────────────┼───────────────────┼────────┼──────────┼──────────┼──────────
  1     │ Jan Kowalski       │ Wicher Gwiździny  │ 9      │ FWD      │          │
  2     │ Marek Zając        │ Wicher Gwiździny  │ 1      │ GK       │ TAK      │
  3     │ Adam Nowak         │ Orkan Warszawa    │ 10     │ MID      │ TAK      │
  4     │ Piotr Trener       │ Orkan Warszawa    │        │          │          │ TRENER
  5     │ Karol Asystent     │ Orkan Warszawa    │        │          │          │ ASYSTENT
  ...

  Kolumna E — Pozycja:  GK | DEF | MID | FWD   (puste = UNK)
  Kolumna F — Kapitan:  TAK lub puste  (1 na drużynę — system ostrzega jeśli brak lub >1)
  Kolumna G — Funkcja*: tylko tryb LIGA — TRENER | ASYSTENT | SZTAB
                         puste = zawodnik grający
                         trenerzy i sztab: brak numeru, brak pozycji, nie liczą się do statystyk

  Kombinacje (system rozpoznaje automatycznie):
  ┌──────────────────────────┬──────────┬──────────────┐
  │ Typ osoby                │ Pozycja  │ Kapitan      │
  ├──────────────────────────┼──────────┼──────────────┤
  │ Zawodnik z pola          │ DEF/MID/FWD│            │
  │ Bramkarz                 │ GK       │              │
  │ Kapitan (z pola)         │ DEF/MID/FWD│ TAK        │
  │ Kapitan bramkarz         │ GK       │ TAK          │
  │ Trener (tylko LIGA)      │ (puste)  │              │ + G: TRENER
  └──────────────────────────┴──────────┴──────────────┘

  ⚠️ Kolumna C musi DOKŁADNIE odpowiadać nazwie z arkusza Drużyny
  ⚠️ Bez zawodnika GK w drużynie — kategoria "Najlepszy Bramkarz" będzie niedostępna
  ⚠️ Brak kapitana w drużynie — system generuje ostrzeżenie (nie blokuje)
```

**W kreatorze dostępny przycisk:**
```
[ 📥 Pobierz gotowy szablon Google Sheets (.xlsx) ]
→ plik z dwoma zakładkami, poprawnymi nagłówkami, przykładowymi danymi do usunięcia
→ dla trybu LIGA: dodatkowa zakładka "Sztab" (lub kolumna G w zawodnikach)
```

**Krok 7 — Elementy strony**
```
Sekcje (toggle):  Ogłoszenia | Harmonogram | Mapa | Pogoda | Zdjęcia | Dokumenty | Push | Statystyki
Mapa embed URL:   [link Google Maps]
Sponsorzy:        [+ dodaj: nazwa | logo | link | pozycja header/footer]
PDFy:             [Regulamin | Zgoda rodzica | Formularz]
```

**Krok 8 — Podstrona "O turnieju"** *(opcjonalna)*
```
Typ:  ○ MEMORIAL (sekcja patrona)  ○ TURNIEJ  ○ LIGA
URL slug: [o-turnieju]  Tytuł menu: [📖 O Turnieju]
```

**Krok 9 — Podsumowanie + GENERUJ**
```
[ ← Wróć ] [ 🚀 GENERUJ TURNIEJ ]

Co dzieje się po kliknięciu:
1. Zapis tournament.config.json
2. Inicjalizacja SQLite (schema + WAL mode)
3. Import drużyn + zawodników z Sheets
4. Generowanie grup + slotów (puste)
5. Generowanie meczów grupowych
6. Generowanie harmonogramu czasowego
7. Budowanie struktury strony
8. Zapis .env (API Key, hasło hash)
```

### Output — tournament.config.json (skrót)
```json
{
  "meta": { "name": "II Memoriał", "date": "2027-06-28", "location": "Gwiździny" },
  "competition": {
    "type": "TOURNAMENT",
    "format": { "groups": 4, "teamsPerGroup": 4, "advanceFromGroup": 2, "koStartRound": "QUARTER" },
    "extraMatches": { "thirdPlace": true, "fifthToEighth": false }
  },
  "schedule": { "startTime": "10:00", "matchDurationMin": 15, "breakMin": 5 },
  "sheets": {
    "teamsUrl":   "https://docs.google.com/spreadsheets/d/.../gid=0",
    "playersUrl": "https://docs.google.com/spreadsheets/d/.../gid=1234567890"
  },
  "site": { "sections": { "announcements": true, "schedule": true, "location": true } },
  "subpage": { "enabled": true, "slug": "o-turnieju", "type": "MEMORIAL" }
}
```

---

## 5. BAZA DANYCH

### Konfiguracja (KRYTYCZNE)

```js
// db.js — pierwsze linie po connect()
db.pragma('journal_mode = WAL');    // concurrent reads + writes bez lockingu
db.pragma('synchronous = NORMAL'); // szybszy zapis, bezpieczny
db.pragma('busy_timeout = 5000');  // 5s zamiast SQLITE_BUSY błędu
db.pragma('foreign_keys = ON');    // enforce integralność
```

### Pełny schemat

```sql
CREATE TABLE tournaments (
  id           INTEGER PRIMARY KEY,
  slug         TEXT UNIQUE,           -- 'turniej-2026', 'turniej-2027'
  name         TEXT NOT NULL,
  edition      INTEGER,
  date_start   DATE,
  location     TEXT,
  champion_id  INTEGER REFERENCES teams(id),
  status       TEXT DEFAULT 'upcoming' CHECK(status IN ('upcoming','live','finished','archived'))
);

CREATE TABLE teams (
  id            INTEGER PRIMARY KEY,
  tournament_id INTEGER REFERENCES tournaments(id),
  name          TEXT NOT NULL,
  short_name    TEXT,
  logo_url      TEXT,
  lp            INTEGER              -- LP z CSV (kolejność zgłoszenia)
);

CREATE TABLE pitches (
  id       INTEGER PRIMARY KEY,
  name     TEXT,                     -- 'Boisko A', 'Boisko B'
  is_active BOOLEAN DEFAULT 1
);

CREATE TABLE groups (
  id            INTEGER PRIMARY KEY,
  tournament_id INTEGER REFERENCES tournaments(id),
  name          TEXT,                -- 'A', 'B', 'C', 'D'
  display_order INTEGER
);

CREATE TABLE matches (
  id             INTEGER PRIMARY KEY,
  tournament_id  INTEGER REFERENCES tournaments(id),
  group_id       INTEGER REFERENCES groups(id),  -- NULL dla KO
  team_home_id   INTEGER REFERENCES teams(id),
  team_away_id   INTEGER REFERENCES teams(id),
  score_home     INTEGER DEFAULT 0,
  score_away     INTEGER DEFAULT 0,
  penalty_home   INTEGER,
  penalty_away   INTEGER,
  scheduled_time TEXT,
  pitch_id       INTEGER REFERENCES pitches(id),
  status         TEXT DEFAULT 'PENDING' CHECK(status IN
    ('PENDING','WARMUP','LIVE','HALFTIME','FINISHED','ABANDONED')),
  round          TEXT,               -- 'GROUP','QUARTER','SEMI','THIRD','FINAL'
  version        INTEGER DEFAULT 0,  -- optimistic locking
  result_status TEXT DEFAULT 'PENDING'  -- flow: PENDING→CONFIRMED→DISPUTED→CORRECTED
    CHECK(result_status IN ('PENDING','CONFIRMED','DISPUTED','CORRECTED')),
  confirmed_by  INTEGER REFERENCES users(id),
  confirmed_at  DATETIME,
  actual_start_time DATETIME,          -- rzeczywisty czas startu (dla injury time)
  actual_end_time   DATETIME
);

CREATE TABLE standings (
  tournament_id INTEGER REFERENCES tournaments(id),
  group_id      INTEGER REFERENCES groups(id),
  team_id       INTEGER REFERENCES teams(id),
  played INTEGER DEFAULT 0, won INTEGER DEFAULT 0,
  drawn  INTEGER DEFAULT 0, lost INTEGER DEFAULT 0,
  gf     INTEGER DEFAULT 0, ga INTEGER DEFAULT 0,
  pts    INTEGER DEFAULT 0,
  PRIMARY KEY (group_id, team_id)
);

CREATE TABLE players (
  id            INTEGER PRIMARY KEY,
  tournament_id INTEGER REFERENCES tournaments(id),
  team_id       INTEGER REFERENCES teams(id),
  name          TEXT NOT NULL,
  jersey_number INTEGER,
  position      TEXT DEFAULT 'UNK' CHECK(position IN ('GK','DEF','MID','FWD','UNK')),
  is_goalkeeper BOOLEAN GENERATED ALWAYS AS (position = 'GK') STORED,
  is_captain    BOOLEAN DEFAULT 0,       -- kapitan drużyny (bramkarz też może być kapitanem)
  person_role   TEXT DEFAULT 'PLAYER'    -- PLAYER | COACH | ASSISTANT_COACH | STAFF
                CHECK(person_role IN ('PLAYER','COACH','ASSISTANT_COACH','STAFF'))
  -- COACH/ASSISTANT_COACH/STAFF: tylko tryb LIGA, brak jersey_number, nie liczą się do statystyk
);

-- Wszystkie zdarzenia meczowe (JEDEN tabela, nie dwie)
CREATE TABLE match_events (
  id          TEXT PRIMARY KEY,      -- UUID v4 (idempotency key od klienta)
  match_id    INTEGER REFERENCES matches(id) NOT NULL,
  player_id   INTEGER REFERENCES players(id),
  event_type  TEXT NOT NULL CHECK(event_type IN
    ('GOAL','OWN_GOAL','YELLOW','RED','YELLOW_RED','SAVE','ASSIST','SUB_ON','SUB_OFF','MVP')),
  minute      INTEGER DEFAULT 0,
  is_revoked  BOOLEAN DEFAULT 0,    -- VAR / cofnięcie błędnego wpisu
  created_by  INTEGER REFERENCES users(id),
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  client_uuid TEXT UNIQUE,             -- UUID generowany przez klienta (idempotency offline)
  device_timestamp DATETIME            -- czas zdarzenia wg urządzenia admina
) STRICT;

-- Statystyki per mecz per zawodnik (auto-aktualizowane przez triggery)
CREATE TABLE match_stats (
  match_id     INTEGER REFERENCES matches(id),
  player_id    INTEGER REFERENCES players(id),
  goals        INTEGER DEFAULT 0,
  assists      INTEGER DEFAULT 0,
  yellow_cards INTEGER DEFAULT 0,
  red_cards    INTEGER DEFAULT 0,
  saves        INTEGER DEFAULT 0,
  shots_faced  INTEGER DEFAULT 0,
  is_mvp       BOOLEAN DEFAULT 0,
  PRIMARY KEY (match_id, player_id)
);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  login         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,       -- bcrypt rounds:12
  role          TEXT NOT NULL DEFAULT 'ADMIN' CHECK(role IN ('ADMIN')),  -- jedyna rola
  -- ⚠️ VIEWER usunięty — publiczny dostęp nie wymaga logowania
  display_name  TEXT,
  last_login    DATETIME,
  is_active     BOOLEAN DEFAULT 1,
  credentials_changed_at DATETIME  -- aktualizuj przy zmianie roli/hasła/deaktywacji
);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id),
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   INTEGER,
  old_value   TEXT,                  -- JSON
  new_value   TEXT,                  -- JSON
  ip          TEXT,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE push_subscriptions (
  id          INTEGER PRIMARY KEY,
  endpoint    TEXT UNIQUE NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  team_id     INTEGER REFERENCES teams(id),  -- NULL = global
  notif_types TEXT DEFAULT 'ALL',            -- 'GOAL,MATCH_END,ANNOUNCEMENT'
  device_info TEXT,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  last_push_at DATETIME,
  fail_count  INTEGER DEFAULT 0      -- auto-cleanup po fail_count >= 3
);

CREATE TABLE mvp_votes (
  id           INTEGER PRIMARY KEY,
  phone_hash   TEXT NOT NULL,        -- SHA-256(phone + PHONE_HASH_SALT)
  vote_player  INTEGER REFERENCES players(id),
  vote_keeper  INTEGER REFERENCES players(id),
  voted_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
  changed_at   DATETIME,
  ip_hash      TEXT                  -- SHA-256(IP) dla audytu
);

CREATE TABLE sms_codes (
  phone_hash TEXT PRIMARY KEY,
  code       TEXT NOT NULL,
  attempts   INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL
);

CREATE TABLE sponsors (
  id            INTEGER PRIMARY KEY,
  tournament_id INTEGER REFERENCES tournaments(id),
  name          TEXT NOT NULL,
  logo_url      TEXT,
  link_url      TEXT,
  display_order INTEGER,
  position      TEXT CHECK(position IN ('header','footer','scoreboard'))
);

CREATE TABLE galleries (
  id            INTEGER PRIMARY KEY,
  tournament_id INTEGER REFERENCES tournaments(id),
  title         TEXT,
  folder_path   TEXT,
  cover_image   TEXT,
  published     BOOLEAN DEFAULT 0,
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE refresh_tokens (
  id         TEXT PRIMARY KEY,  -- UUID
  user_id    INTEGER REFERENCES users(id),
  family     TEXT NOT NULL,     -- detect token rotation theft
  ua_hash    TEXT,              -- SHA-256(User-Agent) slice[:16]
  revoked    BOOLEAN DEFAULT 0,
  expires_at DATETIME NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE incident_log (
  id            INTEGER PRIMARY KEY,
  tournament_id INTEGER REFERENCES tournaments(id),
  match_id      INTEGER REFERENCES matches(id),
  team_id       INTEGER REFERENCES teams(id),
  type          TEXT CHECK(type IN ('PROTEST','INJURY','DISCIPLINARY','TECHNICAL','OTHER')),
  description   TEXT NOT NULL,
  created_by    INTEGER REFERENCES users(id),
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### Triggery (atomowa aktualizacja statystyk)

```sql
-- Gol → update match_stats automatycznie, bez race condition
CREATE TRIGGER trg_goal_add AFTER INSERT ON match_events
WHEN NEW.event_type = 'GOAL' AND NEW.is_revoked = 0
BEGIN
  INSERT OR IGNORE INTO match_stats(match_id, player_id) VALUES(NEW.match_id, NEW.player_id);
  UPDATE match_stats SET goals = goals + 1
  WHERE match_id = NEW.match_id AND player_id = NEW.player_id;
END;

-- Cofnięcie gola (VAR)
CREATE TRIGGER trg_goal_revoke AFTER UPDATE ON match_events
WHEN NEW.is_revoked = 1 AND OLD.is_revoked = 0 AND NEW.event_type = 'GOAL'
BEGIN
  UPDATE match_stats SET goals = goals - 1
  WHERE match_id = NEW.match_id AND player_id = NEW.player_id;
END;

-- Niemodyfikowalność audit logu
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'Audit log entries cannot be deleted'); END;

CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'Audit log entries cannot be modified'); END;
```

```sql
-- Indeksy (wydajność przy 100+ jednoczesnych połączeniach SSE)
CREATE INDEX idx_match_events_match ON match_events(match_id);
CREATE INDEX idx_matches_group     ON matches(group_id);
CREATE INDEX idx_matches_status    ON matches(status);
CREATE INDEX idx_matches_tournament ON matches(tournament_id, status);
CREATE INDEX idx_standings_group   ON standings(group_id, pts DESC);
CREATE INDEX idx_push_subs_team    ON push_subscriptions(team_id);
CREATE INDEX idx_players_team      ON players(team_id);
```

---

## 6. BACKEND — MODUŁY

```
kickoff-engine/backend/src/
├── setup/
│   └── wizard.js              ← inicjalizacja turnieju (jednorazowy)
├── tournament/
│   ├── config-validator.js    ← sprawdza spójność JSON
│   ├── group-builder.js       ← tworzy grupy i sloty
│   ├── match-generator.js     ← round-robin + KO bracket
│   ├── schedule-builder.js    ← harmonogram z przerwami per boisko
│   ├── standings-engine.js    ← punkty, sortowanie, remisy
│   └── bracket-engine.js      ← KO bracket generator + tiebreaker resolver
├── admin/
│   ├── auth.js                ← login, JWT refresh rotation, role
│   ├── results.js             ← wpisywanie wyników + idempotency
│   ├── match-events.js        ← zdarzenia meczu + VAR (is_revoked)
│   ├── sync.js                ← batch sync offline queue trybu boiskowego (idempotent)
│   ├── actions.js             ← dedykowane akcje (zamiast run-script!)
│   ├── teams.js               ← zarządzanie drużynami/zawodnikami + reimport
│   ├── backup.js              ← backup/restore + cron
│   └── announcements.js
├── public/
│   ├── tournament.js          ← wyniki, tabele, bracket (z ETag)
│   ├── players.js             ← statystyki, tabela strzelców, GK ranking
│   └── mvp.js                 ← głosowanie (publiczne)
├── voting/
│   ├── sms.js                 ← SMSAPI.pl: wysyłka + weryfikacja kodu
│   └── votes.js               ← zapis głosów, walidacja
├── realtime/
│   └── sse.js                 ← SSE stream z Last-Event-ID + delta payloads
├── worker/
│   ├── sheets-import.js       ← import CSV co 60s (przed turniejem)
│   ├── backup-cron.js         ← cron backup
│   ├── notifications.js       ← push + Telegram przy zdarzeniach
│   └── image-processor.js     ← sharp: WebP/AVIF, thumbnail 150px, full 1200px
├── db/
│   ├── schema.sql
│   ├── migrations/
│   └── db.js                  ← WAL + busy_timeout + foreign_keys
└── utils/
    ├── crypto.js              ← JWT, bcrypt, SHA-256+salt
    ├── idempotency.js         ← cache idempotency keys (5 min TTL)
    └── logger.js              ← Winston, JSON structured logs
```

### Idempotency — zapobiega podwójnemu zapisowi

```js
// Klient: generuje UUID przed każdym POST
const key = crypto.randomUUID();
fetch('/api/admin/matches/5/events', {
  method: 'POST',
  headers: { 'Idempotency-Key': key },
  body: JSON.stringify({ type: 'GOAL', player_id: 3, minute: 34 })
});

// Serwer: cache klucza 5 min, drugie żądanie → poprzedni wynik
```

---

## 7. REALTIME SSE

### Konfiguracja nginx (KRYTYCZNE — kolejność bloków!)

```nginx
# Blok SSE MUSI być przed ogólnym /push-api/
location /push-api/stream {
  proxy_pass         http://localhost:3001/stream;
  proxy_buffering    off;
  proxy_cache        off;
  proxy_read_timeout 3600s;
  proxy_set_header   Connection '';
  proxy_http_version 1.1;
  chunked_transfer_encoding on;
}
```

### Eventy SSE (kompletna lista)

```js
// Zdarzenia meczowe
match_started    → { match_id, teams, time }
match_event      → { match_id, type, player, minute }  // GOAL/CARD/SAVE
match_finished   → { match_id, score, scorers }
match_delayed    → { match_id, new_time, reason }

// Turniej
standings_patch  → { group, team_id, pts, gf, ga }  // DELTA, nie cała tabela
phase_change     → { from, to }                      // GROUP→QUARTER→SEMI→FINAL
ko_updated       → { round, slot, team }

// Ogłoszenia
announcement     → { title, body, type }

// Głosowanie
vote_opened      → {}
vote_closing     → { minutesLeft: 15 }
vote_results     → { player_mvp, keeper_mvp }        // po zamknięciu

// System
heartbeat        → { timestamp, subscribersCount }
```

### Last-Event-ID — catchup po reconnect

```js
let eventSeq = 0;
const eventBuffer = [];   // ring buffer ostatnich 100 eventów

function sseBroadcast(type, data) {
  eventSeq++;
  const msg = `id: ${eventSeq}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  eventBuffer.push({ seq: eventSeq, raw: msg });
  if (eventBuffer.length > 100) eventBuffer.shift();
  for (const client of sseClients) client.res.write(msg);
}

// Klient przy reconnect wysyła Last-Event-ID → serwer odtwarza pominięte
app.get('/stream', (req, res) => {
  const lastId = parseInt(req.headers['last-event-id'] || '0');
  const missed = eventBuffer.filter(e => e.seq > lastId);
  missed.forEach(e => res.write(e.raw));
  sseClients.add({ res, id: Date.now() });
  req.on('close', () => sseClients.delete(client));
});
```

---

## 8. SYSTEM RÓL I UPRAWNIEŃ

### Zasady dostępu — kluczowe decyzje

```
🚫 VIEWER / kibic  — NIE wymaga logowania. Strona publiczna, zero barier.
✅ ADMIN           — jedyna rola. Konta tworzone WYŁĄCZNIE w kreatorze lub przez istniejącego admina.
                     Użytkownik NIE może sam założyć konta.
🔒 Hasło minimum   — 12 znaków (wymuszane przez bcrypt + walidacja frontu).
🛡️ Panel logowania — dostępny TYLKO dla osób whitelistowanych w Cloudflare Access.
                     Osoba spoza whitelisty nie może nawet otworzyć /admin/login.
```

### Role i dostępy

Jedna rola: **ADMIN**. Kibice nie logują się. Nie ma osobnej roli sędziego — wyniki i zdarzenia
meczu wpisuje admin (na boisku w trybie boiskowym, patrz sekcja 10).

| Endpoint/Akcja | ADMIN | Publiczny (bez logowania) |
|----------------|:---:|:---:|
| Setup wizard | ✅ | ❌ |
| Zarządzanie kontami | ✅ | ❌ |
| Wyniki i zdarzenia meczów | ✅ | ❌ |
| VAR (cofnięcie zdarzenia) | ✅ | ❌ |
| Ogłoszenia | ✅ | ❌ |
| Backup | ✅ | ❌ |
| Akcje systemowe | ✅ | ❌ |
| Audit log | ✅ | ❌ |
| Dashboard stats | ✅ | ❌ |
| Eksport danych | ✅ | ❌ |
| Publiczny widok turnieju | ✅ | ✅ |

Operacje destrukcyjne (restore backupu, wipe DB, odblokowanie składów, ręczna korekta tabeli)
wymagają dodatkowo re-auth (sudo-token, poniżej).

### ADMIN — dodatkowe zabezpieczenia

```js
// IP whitelist (opcjonalnie, w .env: ADMIN_IPS=1.2.3.4,5.6.7.8)
if (allowedIPs.length && !allowedIPs.includes(req.ip)) {
  await audit('ADMIN_IP_BLOCK', { ip: req.ip });
  return res.status(403).json({ error: 'IP not whitelisted' });
}

// Re-auth dla destrukcyjnych operacji (backup restore, DB wipe)
// POST /admin/elevate { password } → sudo-token ważny 5 min
```

### Tworzenie kont — wyłącznie przez kreator

```
Konta tworzy kreator (krok 5) lub zalogowany ADMIN.
Brak rejestracji publicznej — zero endpointów /register.
Wizard wymusza: hasło min. 12 znaków, bcrypt rounds:12.

Przykład walidacji:
if (password.length < 12) return { error: 'Hasło musi mieć minimum 12 znaków' };
await bcrypt.hash(password, 12);
```

### Cloudflare Access — ochrona panelu logowania

```
Panel /admin/* zabezpieczony przez Cloudflare Zero Trust / Access.
Osoba spoza whitelisty Cloudflare nie może nawet ZOBACZYĆ strony logowania.
→ Cloudflare zwraca 403 przed dotarciem do serwera.

Konfiguracja:
  1. Cloudflare Zero Trust → Access → Applications
  2. Application: https://turniej.twojadomena.com/admin/*
  3. Policy: Email whitelist (np. admin1@example.com, admin2@example.com)
  4. lub: One-time PIN na whitelistowanym mailu

Zaleta: brute-force na /admin/login jest fizycznie niemożliwy
        dla osób spoza listy. Fail2ban pozostaje jako dodatkowa linia.
```

### JWT — token refresh rotation

```
ACCESS_TOKEN_TTL  = '15min'  → HttpOnly cookie, krótki
REFRESH_TOKEN_TTL = '8h'     → osobny HttpOnly cookie, rotowany przy użyciu

Przy każdym request:
1. Weryfikuj access token
2. Jeśli wygasł → sprawdź refresh token → nowy access + nowy refresh (stary → blacklist)
3. Skradziony cookie po upływie 15min = bezużyteczny
```

### Auth — rate limiting i lockout

```
Login: max 5 prób / 10 min per IP → blokada 30 min
SMS kody: max 3 próby / kod → blokada 30 min
SMS wysyłka: max 5 requestów / IP / godzinę
```

### JWT — invalidacja tokena przy zmianie konta

```javascript
// middleware/auth.js — sprawdzenie przy KAŻDYM requeście
const verifyToken = async (req, res, next) => {
  const user = await db.get(
    'SELECT is_active, role, credentials_changed_at FROM users WHERE id = ?', [req.user.id]
  );
  if (!user?.is_active) return res.status(401).json({ error: 'ACCOUNT_DISABLED' });
  if (user.credentials_changed_at > new Date(req.user.iat * 1000))
    return res.status(401).json({ error: 'TOKEN_REVOKED' });
  req.user.role = user.role;  // enforce role from DB, not token
  next();
};
```

### Refresh token — token family (theft detection)

```javascript
// Przy rotacji: jeśli ua_hash się nie zgadza → unieważnij całą rodzinę
if (storedToken.ua_hash !== currentUaHash) {
  await db.run('UPDATE refresh_tokens SET revoked=1 WHERE family=?', [tokenFamily]);
  return res.status(401).json({ error: 'TOKEN_FAMILY_REVOKED' });
}
```

---

## 9. ADMIN PANEL

### Operacje dnia turniejowego — checklist

```
☐ Check-in drużyn (obecni / spóźnieni / nieobecni)
☐ Test scoreboardów i projektorów
☐ Test push notifications (wyślij testowy)
☐ Publikuj finalny harmonogram → SSE + push "harmonogram dostępny"
☐ Aktywuj głosowanie MVP (toggle)
☐ Ostatni reimport z Sheets (zamrożenie składów)
[🚀 Zainauguruj turniej] → zmiana statusu na LIVE
```

### Dashboard — Command Center

```
╔══════════════════════════════════════════════════════════╗
║  📊 LIVE — aktualizacja co 30s (SSE)                     ║
╠══════════════╦══════════════╦═══════════════╦════════════╣
║ 📱 36 PWA    ║ 🔔 8 push    ║ 👥 12 online  ║ 📡 5 SSE   ║
╚══════════════╩══════════════╩═══════════════╩════════════╝

Mecze:
  🟡 LIVE:  A3 Wicher 2:1 Orkan (34')      [📝 Edytuj]
  ⏳ NEXT:  B1 FC Remis vs Błyskawica 11:30 [🔒 Za 12 min]
  ✅ DONE:  A1 Orzeł 3:0 Huragan           [✏️ Korekta]
```

### Lifecycle meczu — stany operacyjne

```
SCHEDULED      → mecz w harmonogramie, drużyny nie wezwane
TEAMS_CALLED   → drużyny wezwane na boisko
WARMUP         → rozgrzewka
LIVE           → mecz trwa (stoper aktywny)
HALFTIME       → przerwa
LIVE_2H        → druga połowa
INJURY_TIME    → doliczony czas
DELAYED        → opóźnienie (z podaniem powodu i nowego czasu)
PAUSED         → przerwa techniczna (pogoda, incydent)
ABANDONED      → mecz przerwany (→ admin decyduje o skutkach)
WALKOVER       → walkower (drużyna nie stawiła się)
UNDER_REVIEW   → wynik kwestionowany przez admina
FINISHED       → zatwierdzony wynik
REPLAYED       → mecz powtórzony (oryginalny void)
```

Zmiana statusu: 1 kliknięcie + obowiązkowy powód → audit_log.

### Wpisywanie wyników — tryby

**Tryb szybki (turniej w trakcie):**
```
[WICHER 🔼]  [2] : [1]  [🔼 ORKAN]
[✅ ZAPISZ — 3 sekundy na cofnięcie]
```

**Tryb szczegółowy (statystyki meczu):**
```
Gole:  [+ Dodaj] → zawodnik (dropdown) + minuta
Kartki: [+ Żółta] [+ Czerwona] → zawodnik
MVP:   [Wybierz zawodnika]
GK saves: [__]  Strzały: [__]
```

### Akcje systemowe (zamiast run-script — bezpieczne)

```
POST /admin/actions/recalculate-standings  → przelicz tabele
POST /admin/actions/reimport-sheets        → reimport z Sheets
POST /admin/actions/generate-report        → raport PDF/HTML
POST /admin/actions/send-push { type }     → push do wszystkich
POST /admin/actions/run-tests              → test.sh (wymaga re-auth)
POST /admin/actions/export-data            → CSV/Excel export
POST /admin/actions/create-qr-code         → QR kod do pobrania
POST /admin/actions/publish-schedule       → publikuj harmonogram (draft → public) + push
POST /admin/actions/lock-rosters           → zamroź składy (blokada edycji zawodników)
POST /admin/actions/unlock-rosters         → odblokuj składy (wymaga re-auth)
POST /admin/actions/close-group-stage      → zamknij grupy → preview awansów → zatwierdź
POST /admin/actions/generate-ko-draft      → wygeneruj drabinkę KO (draft, nie publikuj od razu)
POST /admin/actions/reschedule-day         → przesuń wszystkie mecze od czasu X o +N min + push + SSE
POST /admin/actions/open-mvp-voting        → otwórz głosowanie MVP
POST /admin/actions/close-mvp-voting       → zamknij głosowanie MVP
POST /admin/actions/publish-mvp-results    → opublikuj wyniki MVP
POST /admin/actions/archive-tournament     → zamroź wyniki, wygeneruj archiwum, zamknij turniej
POST /admin/actions/generate-certificates  → PDF: dyplomy drużyn, MVP, strzelec, bramkarz, fair play
POST /admin/actions/manual-standings-override → ręczna korekta pozycji (wymaga re-auth, z audit trail)
```

### Korekta wyniku (VAR)

```
Admin klika "Cofnij zdarzenie":
  → match_events: is_revoked = 1
  → trigger DB przelicza match_stats automatycznie
  → SSE broadcast delta update
  → audit_log: user, stary wynik, nowy wynik, timestamp
```

### Zarządzanie drużynami i zawodnikami (po kreatorze)

**Dostęp:** ADMIN — zakładka "Drużyny" w panelu

```
┌──────────────────────────────────────────────────────────────┐
│ 👥 Drużyny i zawodnicy             [ 🔄 Reimport z Sheets ]  │
├──────────────────────────────────────────────────────────────┤
│ Wicher Gwiździny  (8 zawodników, 1 GK, kapitan: M. Zając)   │
│  [✏️ Edytuj drużynę]  [+ Dodaj zawodnika]  [👁 Szczegóły]   │
│                                                              │
│ Orkan Warszawa    (9 zawodników, 1 GK, kapitan: A. Nowak)   │
│  [✏️ Edytuj drużynę]  [+ Dodaj zawodnika]  [👁 Szczegóły]   │
└──────────────────────────────────────────────────────────────┘

Edycja zawodnika (modal):
  Imię i nazwisko: [Jan Kowalski      ]
  Numer:           [9 ]
  Pozycja:         ○ GK  ○ DEF  ○ MID  ● FWD  ○ UNK
  Kapitan:         ☑ tak
  Funkcja*:        ○ ZAWODNIK  ○ TRENER  ○ ASYSTENT  ○ SZTAB
                   (*tylko tryb LIGA)
  [ 💾 Zapisz ]  [ 🗑 Usuń zawodnika ]
```

**Zasady edycji — ograniczenia bezpieczeństwa:**

```
✅ Można zawsze: dodać zawodnika, edytować dane personalne, zmienić numer/pozycję
✅ Można zawsze: zmienić kapitana (jedno TAK na drużynę — poprzedni odpinany auto)
⚠️ Ostrzeżenie:  usunięcie zawodnika który ma zdarzenia w match_events
                 → modal: "Zawodnik ma 3 gole. Usuń i wyczyść statystyki?"
❌ Zablokowane:  zmiana nazwy drużyny po starcie turnieju
                 (breakuje subskrypcje push) — override wymaga re-auth (sudo-token)
```

**Reimport z Sheets (przycisk "🔄 Reimport"):**

```
→ Pobiera aktualny arkusz
→ MERGE: nowi zawodnicy dodawani, istniejący aktualizowani (po nazwie)
→ NIE usuwa zawodników którzy mają zdarzenia meczowe
→ Raport po reimporcie: "dodano 3, zaktualizowano 5, pominięto 1 (ma statystyki)"
→ audit_log: kto, kiedy, co się zmieniło
```

### Zamknięcie turnieju — flow

```
[🏁 Zamknij turniej] (tylko po FINAL FINISHED):
1. Blokada edycji wyników (matches.locked = 1)
2. Wygenerowanie końcowej klasyfikacji
3. Nagrody: Zwycięzca / Wicemistrz / 3. miejsce / Król Strzelców / Najlepszy Bramkarz / MVP / Fair Play
4. Snapshot backup z etykietą 'final'
5. Eksport raportu PDF dla sponsorów
6. Generowanie archiwum statycznego HTML
7. Status turnieju → ARCHIVED
8. Publiczna strona: banner "Turniej zakończony — wyniki końcowe"
```

---

## 10. TRYB BOISKOWY ADMINA

> Najważniejszy widok dla bezawaryjnego turnieju. Admin przy boisku: brudne ręce, słaba sieć, stres.
> To ten sam panel admina (`/admin/`), w uproszczonym widoku mobilnym — bez osobnej roli i aplikacji.

### Zasady UI

- **Big buttons** — Gol drużyny A: 50% ekranu, zielony. Gol B: 50%, niebieski.
- **One-thumb operation** — żadne małe elementy
- **Offline-first** — działa bez sieci, sync po powrocie (IndexedDB queue)
- **Wbudowany stoper** — start przy kickoff, minuta auto-uzupełniana przy evencie
- **Sunlight mode** — ultra-kontrast, hit area min 80px, haptic/audio confirm, blokada double-tap
- **Picker zawodnika** — numer koszulki jako primary, ostatnio używani na górze
- **Event log** — lista ostatnich 5 zdarzeń z [edytuj/usuń] przy każdym (nie tylko "Undo last")
- **Zdarzenie "pod weryfikacją"** — flag `under_review`: publicznie "Gol 18' (weryfikacja)"

### Fazy meczu — sekwencja

```
[▶️ START] → [⏸ PRZERWA] → [▶️ II POŁOWA] → [+N DOLICZ] → [🏁 KONIEC (hold 3s)]
```
Każda zmiana fazy → SSE event → scoreboard aktualizuje wyświetlane info (HT / 2H / FT / +2').

### Rzuty karne (tryb penalty shootout)

```
Po remisie w KO admin włącza tryb:
┌────────────────────────────────┐
│  KARNE: WICHER vs ORKAN        │
│  Wicher: ✅ ✅ ❌ ✅ __         │
│  Orkan:  ✅ ❌ ✅ ✅ __         │
│  [✅ TRAFIONY] [❌ PUDŁO/OBRON.] │
│  Następny: Wicher #9           │
└────────────────────────────────┘
Nagła śmierć po 5×5 — automatyczne wykrycie zwycięzcy.
```

### Protokół przerwania meczu

```
[🛑 PRZERWIJ MECZ] (swipe-to-confirm):
Powód: ○ Kontuzja  ○ Pogoda  ○ Incydent  ○ Brak drużyny  ○ Inne
Notatka: [___________________]
→ status: ABANDONED → UNDER_REVIEW (admin decyduje o skutkach)
```

### Ekran meczu (tryb boiskowy)

```
┌─────────────────────────────────────┐
│  ⏱ 34'          MECZ A3            │
│  ─────────────────────────────────  │
│  WICHER          2 : 1        ORKAN │
│  ─────────────────────────────────  │
│                                     │
│  [  ⚽ GOL WICHER  ] [ ⚽ GOL ORKAN ]│
│  [      🟨 KARTKA     ]             │
│  [      🧤 OBRONIENIE ]             │
│                                     │
│  ─────────────────────────────────  │
│  [↩️ Cofnij ostatnie] [🏁 KONIEC — PRZYTRZYMAJ 3s]
└─────────────────────────────────────┘
```

### Offline queue (Service Worker)

```js
// sw.js — interceptuje zapisy trybu boiskowego
self.addEventListener('fetch', e => {
  if (e.request.url.includes('/admin/matches/') && e.request.method === 'POST') {
    e.respondWith(
      fetch(e.request.clone()).catch(() =>
        saveToSyncQueue(e.request).then(() =>
          new Response(JSON.stringify({ queued: true, offline: true }), { status: 202 })
        )
      )
    );
  }
});

// Sync po odzyskaniu sieci
self.addEventListener('sync', e => {
  if (e.tag === 'admin-sync') e.waitUntil(syncAdminQueue());
});
```

### Ograniczenia trybu boiskowego

```js
// Time-window: zapis spoza ±15 min od scheduled_time wymaga potwierdzenia
// (korekty po meczu są dozwolone, ale trafiają do audit_log z flagą late_entry)
if (Math.abs(match.scheduled_time - now) > 15 * 60 * 1000 && !req.body.confirmLate)
  return res.status(409).json({ error: 'Poza oknem czasowym meczu — potwierdź zapis' });
```

---

## 11. GŁOSOWANIE MVP

### Flow

```
1. Kibic klika [🗳️ Zagłosuj]
2. Wpisuje numer telefonu (+48 XXX XXX XXX)
3. [Wyślij kod SMS] → 6 cyfr, ważny 5 min
4. Wpisuje kod → weryfikacja
5. Wybiera:
   - 🌟 Najlepszy zawodnik (z pola) — lista z pozycją, nr, drużyną
   - 🧤 Najlepszy bramkarz — tylko zawodnicy position='GK'
6. [✅ Zagłosuj] → potwierdzenie
7. Zmiana możliwa 1 raz do końca turnieju
```

### Zabezpieczenia

```js
// KRYTYCZNE: sól na hash telefonu (bez soli polska pula ~30M = rainbow table)
const PHONE_SALT = process.env.PHONE_HASH_SALT;  // per-tournament, losowy
const phoneHash = SHA256(phone + PHONE_SALT);

// Antyfraud:
// ✅ 1 numer = 1 głos (hash w DB)
// ✅ Max 3 błędne kody → blokada 30 min
// ✅ Max 5 SMS / IP / godzinę
// ✅ Głosowanie aktywne tylko gdy admin włączy (toggle)
// ✅ Zmiana głosu 1 raz + audit_log
// ✅ Telefony kasowane 30 dni po turnieju (GDPR)
```

### UX głosowania

```
- Karty kandydatów: zdjęcie (jeśli jest) | imię | drużyna | pozycja | nr | gole/saves
- Tylko uprawnieni GK dla kategorii bramkarzy
- Wyniki głosowania: NIE pokazuj rankingu przed oddaniem głosu (anti-bias)
  → Pokaż tylko liczbę głosujących: "47 osób już zagłosowało"
  → Ranking widoczny po oddaniu głosu lub w ostatnich 30 min turnieju
- SMS provider: SMSAPI.pl (~0.08 PLN/SMS, ~15-20 PLN dla 200 kibiców)
```

---

## 12. STATYSTYKI ZAWODNIKÓW

### Pozycje i nagrody

```
Pozycje: GK (Bramkarz) | DEF (Obrońca) | MID (Pomocnik) | FWD (Napastnik) | UNK

Nagrody turnieju:
  🏆 Zwycięzca          → z wyników finału
  🥈 Wicemistrz         → z wyników finału
  🥉 3. miejsce         → z meczu o 3. miejsce
  ⚽ Król Strzelców      → MAX gole w match_stats
  🧤 Najlepszy Bramkarz  → MAX saves/skuteczność + głosowanie (50/50)
  🌟 MVP Turnieju       → głosowanie kibiców 50% + oceny admina 50%
  🎯 Fair Play          → MIN kartki w drużynie (sumowane)
```

### Tabela strzelców — per mecz

```
Mecz A3: Wicher 3:1 Orkan

  ⚽ 12' Jan Kowalski   (Wicher)
  ⚽ 23' Adam Nowak     (Wicher)
  ⚽ 34' Piotr W.       (Orkan — OG)
  ⚽ 41' Jan Kowalski   (Wicher)

  Brak danych → "3 gole — dane uzupełniane"
```

### Tabela bramkarzy

```
Lp.  Bramkarz        Drużyna    M  Obron.  Strzały  Skut.  Stracone
1    Marek Zając     Wicher     4  18      22       81.8%  4
2    Tomasz Kępa     Orlan      3  12      17       70.6%  5
```

---

## 13. POWIADOMIENIA

### Web Push (SQLite — nie plik JSON)

Subskrypcje w tabeli `push_subscriptions` (race condition fix vs pliki JSON).

```js
// Kategorie powiadomień (user może wybrać które chce)
GOAL          → "⚽ Wicher 2:1 Orkan — Kowalski 34'"
MATCH_END     → "🏁 FT: Wicher 3:2 Orkan — Wicher awansuje!"
MATCH_SOON    → "🔔 Wicher gra za 15 minut! (Boisko A)"
ANNOUNCEMENT  → "📢 Mecz A3 opóźniony o 20 minut"
PHASE_CHANGE  → "🥊 Faza pucharowa rozpoczęta!"
MVP_RESULTS   → "🏆 Wyniki głosowania MVP — sprawdź!"
```

### Telegram Bot (darmowy, bez SMS)

```js
// telegraf.js — ~50 linii
const bot = new Telegraf(process.env.TELEGRAM_TOKEN);

bot.command('tabela',   ctx => ctx.replyWithMarkdown(formatStandings()));
bot.command('nastepny', ctx => ctx.replyWithMarkdown(formatNextMatches()));
bot.command('strzelcy', ctx => ctx.replyWithMarkdown(formatScorers()));

// Worker wysyła przy golu:
await bot.telegram.sendMessage(CHANNEL_ID,
  `⚽ *Gol!* ${teamA} *${score}* ${teamB}\n_${player}, ${minute}'_`,
  { parse_mode: 'Markdown' }
);
```

> 💡 Telegram: darmowy, kolejkuje wiadomości gdy offline, komendy interaktywne. Lepsza opcja niż SMS dla real-time.
> Email: dla potwierdzeń przed turniejem (zgłoszenie drużyny, regulamin). Resend.com lub Nodemailer.

---

## 14. BACKUPY

### Automatyczny backup (cron)

```js
// Harmonogram:
// - Codziennie 23:00
// - W dniu turnieju: co godzinę (09:00–17:00)
// - Automatycznie po każdej fazie (trigger przez API)

function createBackup(label) {
  // WAL checkpoint PRZED backupem (spójność danych)
  db.pragma('wal_checkpoint(TRUNCATE)');
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `tournament-${ts}-${label}.db`;
  fs.copyFileSync(DB_PATH, path.join(BACKUP_DIR, name));
  pruneOldBackups(30);  // zachowaj max 30
  return name;
}
```

### Panel admina — zarządzanie backupami

```
[ 💾 Utwórz backup teraz ]  → pobiera .db do przeglądarki
[ 📋 Lista backupów ]       → data | rozmiar | [⬇️ Pobierz] | [🗑 Usuń]
[ ⬆️ Przywróć backup ]      → upload .db + modal potwierdzenia + re-auth (sudo-token)
```

### Backup zdalny (opcjonalny)

```bash
# .env: BACKUP_REMOTE_ENABLED=true, BACKUP_REMOTE_TARGET=user@host:/backups/
# Po każdym automatycznym backupie → rsync/S3
```

> ⚠️ **Testuj restore co tydzień.** Backup bez testu przywracania = fałszywe poczucie bezpieczeństwa.
> Dodaj do `backup.sh`: `sqlite3 $BACKUP_FILE "PRAGMA integrity_check;" || alert`

---

## 15. BEZPIECZEŃSTWO

### Frontend

```
✅ CSP (Content-Security-Policy) ze ścisłą polityką źródeł
   ⚠️ 'unsafe-inline' w script-src obniża ochronę przed XSS — docelowo zastąpić nonce-based CSP lub 'strict-dynamic'
✅ HSTS z preload
✅ SameSite=Strict cookies (sesje admina)
✅ HttpOnly cookies (JWT niedostępny z JS)
✅ X-Frame-Options: DENY
✅ Referrer-Policy: no-referrer
✅ Permissions-Policy (wyłącz kamerę, mikrofon)
```

### Backend

```
✅ Helmet.js — auto-nagłówki
✅ express-rate-limit — per endpoint, per IP
✅ Joi/Zod — walidacja każdego POST (scores >= 0, minute 0-90, itd.)
✅ bcrypt rounds:12 — hasła adminów
✅ SHA-256(phone + SALT) — dane osobowe z solą (!)
✅ SHA-256(IP) — logi z hashami IP
✅ Idempotency keys — cache 5 min per UUID
✅ Optimistic locking — pole version w matches
✅ Audit log — każda akcja admina zapisana
✅ Timeout requestów: 30s max
✅ Max body: 100KB
✅ CORS: tylko własna domena
✅ API versioning: /api/v1/
✅ JWT invalidacja przy deaktywacji konta (credentials_changed_at check)
✅ Refresh token family (theft detection — unieważnia całą rodzinę przy podejrzeniu)
✅ SSE rate limiting: limit_conn sse_conn 5 per IP; max 500 SSE clients total
✅ Audit log — append-only triggers (BEFORE DELETE/UPDATE → RAISE)
```

### Serwer

```
✅ Fail2ban — blokuj brute-force SSH i login
✅ UFW — tylko porty 80, 443, 22
✅ SSH — tylko klucz publiczny, root login disabled
✅ nginx — ukryj wersję, wyłącz autoindex
✅ certbot — auto-renewal SSL
✅ PM2 — auto-restart, logi z rotacją
✅ nginx rate limiting (przed Express jako pierwsza linia obrony):
    limit_req_zone $binary_remote_addr zone=login:10m rate=5r/m;
    limit_req_zone $binary_remote_addr zone=sms:10m   rate=3r/h;
✅ Docker: volume mapuje KATALOG danych (nie plik .db) — chroni pliki WAL/SHM
✅ Graceful shutdown: SIGTERM → server.close() + db.close() (WAL checkpoint)
✅ Docker log rotation: max-size 10m, max-file 3
```

### GDPR

```
✅ Numery telefonów → SHA-256(phone + SALT), nieodwracalne
✅ Adresy IP → SHA-256 w logach
✅ Tylko imię, nazwisko, pozycja zawodnika (brak PESEL, adresu)
✅ Polityka prywatności + consent przed głosowaniem
✅ Prawo do usunięcia: DELETE /votes/my (wymaga weryfikacji SMS)
✅ SMS kody kasowane po 24h
✅ Retencja: telefon-hashe kasowane 30 dni po turnieju
✅ Cookie consent banner (EU law)
```

### Phone hash — pepper

```javascript
// SHA-256 z solą PER turniej + pepper z serwera (nie w DB)
// Bez pepper: 10^9 polskich numerów = trywialne GPU bruteforce
const phoneHash = crypto.createHash('sha256')
  .update(phone + tournamentSalt + process.env.PHONE_PEPPER)
  .digest('hex');
// Docelowo: argon2id zamiast SHA-256 (celowo wolne, utrudnia bruteforce)
```

---

## 16. FRONTEND I PWA

### Architektura — trzy osobne shelle (public, admin, scoreboard)

```
/           → public app (kibice)
/admin/     → admin app (jedyna rola ADMIN; widok pełny + tryb boiskowy)
/scoreboard → scoreboard mode (TV/projektor)
```

### Public app — widoki

| Widok | Opis |
|-------|------|
| Live badge | Faza turnieju w headerze (SSE) |
| Wyniki na żywo | Mecze z timeline zdarzeń |
| Tabele grup | Aktualizowane co wynik |
| Bracket KO | SVG/CSS grid, animacja po awansie |
| Harmonogram | Z statusem ⏳/🟡/✅ i boiskiem |
| Strzelcy | Top 10 + tabela bramkarzy |
| Statystyki | Modal z pełnymi danymi |
| Głosowanie MVP | 4 kroki, SMS verified |
| Lokalizacja | Mapa embed + adres |
| Zdjęcia | Galeria albumów |
| Scoreboard | Tryb TV — duże cyfry, SSE, auto-rotate |
| Team page | Skład, kapitan, statystyki, mecze drużyny |
| Player profile | Numer, pozycja, gole, kartki, MVP |
| Day program | Timeline: 09:00 otwarcie → fazy → finał → dekoracja |
| Incident alerts | Sticky banner: opóźnienie/zmiana boiska |

### Personalizacja bez logowania

```javascript
// Kibic wybiera drużynę → localStorage → filtrowane powiadomienia
localStorage.setItem('favoriteTeams', JSON.stringify([teamId1, teamId2]));
// Subskrypcja push per drużyna (team_id w push_subscriptions)
// Brak konta — zero barier
```

### Share Score Card (virality)

```js
function generateScoreCard(match) {
  const canvas = document.createElement('canvas');
  canvas.width = 600; canvas.height = 315;
  const ctx = canvas.getContext('2d');
  // dark bg, wynik, strzelcy, branding turnieju
  canvas.toBlob(blob =>
    navigator.share({ files: [new File([blob], 'wynik.png', { type: 'image/png' })] })
  );
}
// Jeden tap → obrazek w WhatsApp/Facebook → reklama turnieju
```

### PWA — Service Worker strategia

```js
// Network-first dla HTML (zawsze świeże)
// Cache-first dla assetów z ?v= (immutable)
// Stale-while-revalidate dla danych turnieju
// IndexedDB: ostatnie wyniki, pending admin actions, prefs użytkownika
```

### Offline UX

```
"📶 Połączenie wolne — wyniki z 2 min temu"  // zamiast spinnera w nieskończoność
```

### Parametry testowe URL

| Parametr | Opis | Przykład |
|----------|------|---------|
| `?testtime=HH:MM` | Symuluje godzinę (live-badge, fazy) | `?testtime=13:35` |
| `?testsubs=N` | Symuluje liczbę subskrybentów | `?testsubs=15` |
| `?testphase=X` | Wymusza fazę (GROUP/QUARTER/SEMI/FINAL/DONE) | `?testphase=SEMI` |

---

## 17. DEPLOY I DEVOPS

### Struktura projektu

```
kickoff-engine/
├── backend/          (Node.js + Express)
├── frontend/         (Vanilla JS PWA)
├── data/
│   ├── tournament.db (SQLite — Docker volume)
│   ├── backups/
│   └── uploads/      (PDF, logo, zdjęcia)
├── docker-compose.yml
├── docker-compose.prod.yml
├── nginx.conf
└── tournament.config.json
```

### Docker

```yaml
services:
  backend:
    build: ./backend
    ports: ["3001:3001"]
    volumes:
      - ./data:/app/data  # KRYTYCZNE: cały katalog — SQLite WAL tworzy pliki .db-wal i .db-shm!
      - ./data/.env:/app/.env
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3001/health"]
      interval: 30s
    mem_limit: 512m
    restart: unless-stopped
    logging:
      driver: "json-file"
      options:
        max-size: "10m"
        max-file: "3"

  frontend:
    build: ./frontend
    ports: ["80:80"]
    depends_on: [backend]
```

### Health endpoint (wymagany!)

```js
app.get('/health', (req, res) => {
  const dbOk = db.prepare('SELECT 1').get();
  res.json({
    status: dbOk ? 'ok' : 'degraded',
    uptime: process.uptime(),
    sseClients: sseClients.size,
    backupAge: getLastBackupAgeSeconds()
  });
});
```

### Monitoring (bez tego nie wiesz że serwer padł)

```
UptimeRobot (free): HTTP check GET /health co 5 min → SMS/email alert
Synthetic probe: curl -f https://turniej.twojadomena.com/push-api/health || alert
```

### Static HTML fallback (gdy backend padnie → nie 502)

```nginx
location / {
  proxy_pass http://backend;
  error_page 502 503 504 /static-backup/index.html;
}
# Worker generuje /static-backup/index.html co 5 min (ostatnie wyniki, czysty HTML)
```

### Zero-downtime deploy

```bash
# Zamiast PM2 restart → reload (hot reload, 0 downtime)
pm2 reload push-server --update-env
nginx -s reload
```

### Graceful shutdown (SQLite WAL)

```javascript
// server.js — krytyczne dla spójności SQLite WAL
process.on('SIGTERM', async () => {
  await server.close();
  db.pragma('wal_checkpoint(TRUNCATE)');  // zrzuć WAL do main file
  db.close();
  process.exit(0);
});
```

### Backup — spójność transakcyjna

> ⚠️ Używaj `sqlite3 .backup` zamiast `fs.copyFileSync` — gwarancja spójności transakcyjnej

```bash
sqlite3 data/tournament.db ".backup data/backups/backup_$(date +%s).db"
```

### SSE — nginx headers (Cloudflare)

```nginx
# Krytyczne dla Cloudflare — bez tego eventy buforowane co minutę
add_header X-Accel-Buffering "no";
add_header Cache-Control "no-cache";
```

### Staging environment

```bash
# test.turniej.twojadomena.com — port 3002, osobna baza test.db
# Deploy: staging → smoke test → prod
```

---

## 18. WIELOEDYCYJNOŚĆ I ARCHIWUM

### Archiwum publiczne (static HTML po turnieju)

```
/archiwum                      → lista wszystkich edycji
/archiwum/turniej-2026        → pełne wyniki I Memoriału
/archiwum/turniej-2026/final  → szczegóły finału
/zawodnik/jan-kowalski         → profil zawodnika (all-time stats)
/druzyna/wicher-gwidziny       → historia drużyny

generate-archive.sh → static HTML z nginx, bez DB online
```

### All-Time Records

```
👑 Hall of Fame MVP       — każda edycja
⚽ Top Strzelcy All-Time  — przez wszystkie edycje
🏆 Wieczna tabela         — suma punktów ze wszystkich turniejów
📈 Progres drużyn         — pozycja rok do roku
```

### Liga Orlikowa — sezon

```json
{ "type": "LEAGUE", "matchdays": 10, "homeAway": false, "proRelegation": false }
```
Sezon przez kilka miesięcy → push co kolejkę → pełna historia.

---

## 19. FLOW SYSTEMU

```
CONFIG (type, groups, KO, date)
        ↓
IMPORT TEAMS (Sheets CSV → DB)
        ↓
GENERATE TOURNAMENT (backend → DB: grupy, mecze, harmonogram)
        ↓
OFFLINE DRAW → SLOTY A1–D4 (admin przypisuje, kibice widzą live)
        ↓
START → faza grupowa (SSE live)
        ↓
ADMIN wpisuje wyniki (offline-first, sync queue)
ADMIN koryguje (VAR)
        ↓
SYSTEM liczy tabele (triggery DB, atomowo)
SSE → LIVE UPDATE (delta payloads)
PUSH/TELEGRAM → przy golu, końcu meczu
        ↓
PO GRUPACH: SYSTEM generuje KO automatycznie
        ↓
ADMIN wyniki KO (+ karne jeśli remis)
        ↓
FINAŁ → zwycięzca → SYSTEM zamyka turniej
        ↓
PODIUM + NAGRODY + WYNIKI GŁOSOWANIA
        ↓
generate-archive.sh → statyczny HTML archiwum
generate-report.sh → PDF raport dla sponsorów
```

---

## 20. CHECKLIST IMPLEMENTACJI

### 🔴 Faza 1 — Core (musi działać przed turniejem)
- [ ] SQLite schema + WAL mode + busy_timeout
- [ ] Tournament generator (grupy, mecze, harmonogram)
- [ ] KO bracket engine + standings engine (triggery)
- [ ] Import z Sheets (drużyny, zawodnicy + walidacja)
- [ ] Wizard inicjalizacji (11 kroków)
- [ ] System ról (JWT refresh, bcrypt, audit_log)
- [ ] Tryb boiskowy admina (offline-first, big buttons)
- [ ] Admin panel — szybki wynik + VAR
- [ ] SSE z Last-Event-ID + delta payloads
- [ ] Health endpoint + UptimeRobot
- [ ] Tournament state machine (DRAFT→ARCHIVED)
- [ ] Match result flow: PENDING → CONFIRMED (→ DISPUTED → CORRECTED)
- [ ] Docker volume fix (katalog, nie plik .db) + graceful shutdown
- [ ] JWT invalidacja przy deaktywacji (credentials_changed_at)

### 🟡 Faza 2 — Pełny produkt
- [ ] Głosowanie MVP + SMS (z solą na hash telefonu)
- [ ] Push notifications z SQLite (nie plik JSON)
- [ ] Telegram Bot
- [ ] Statystyki zawodników (tabela strzelców, GK ranking)
- [ ] Backup panel (cron + ręczny download)
- [ ] Scoreboard mode (/scoreboard)
- [ ] Share Score Card (Canvas API)
- [ ] Archiwum statyczne po turnieju
- [ ] Penalty shootout mode (admin)
- [ ] Sunlight mode + jersey number picker (admin)
- [ ] Match lifecycle states (DELAYED/ABANDONED/WALKOVER)
- [ ] Schedule shift action (+N min, wszystkie mecze, push)
- [ ] Tournament close flow (zamknięcie, nagrody, archiwum)
- [ ] Sponsors + galleries tables

### 🟢 Faza 3 — Wartość długoterminowa
- [ ] Multi-tournament (tabela tournaments)
- [ ] Profile zawodników all-time
- [ ] Wieczna tabela + Hall of Fame
- [ ] Liga Orlikowa (type=LEAGUE)
- [ ] Staging environment
- [ ] Load testing (k6/Artillery — 1000 SSE + 50 writes/s)
- [ ] Certificates/awards PDF generator
- [ ] i18n-ready architecture (klucze tłumaczeń)
- [ ] Cloudflare R2 for media (images direct upload)
- [ ] Audit log integrity (append-only triggers)

---

## 21. LEKCJE Z I MEMORIAŁU (v11.xx)

1. **Google Sheets ~30s opóźnienie** — ok dla danych wejściowych, nie dla wyników. Wyniki muszą być w DB.
2. **SSE działa świetnie** — wyrównaj heartbeat do pełnej minuty (`setTimeout(60000 - Date.now() % 60000)`). nginx: `proxy_buffering off` PRZED ogólnym `/api/`.
3. **ETag/304 caching** — przy wielu userach na słabym hotspocie skuteczny (sprawdzony v11.05).
4. **PWA iOS** — Share → Add to Home Screen jest nieintuicyjne. Modal z instrukcją krok po kroku (zdjęcia).
5. **ID drużyny = stały klucz w DB** — zmiana nazwy drużyny nie może powodować problemów w subskrypcjach (bug v11.07 → naprawiony).
6. **90% ruchu mobile** — min 48px touch target wszędzie. Header czytelny na 320px.
7. **live-badge hybrydowa logika** — CSV dane mają priorytet nad zegarem. Fallback czasowy gdy brak danych.
8. **Numeracja LP z CSV** — nie sekwencyjna z DB. Zawsze bierz LP z arkusza Sheets (bug v11.07 → naprawiony).
9. **Subskrypcje w pliku JSON** — race condition przy jednoczesnych zapisach. Przenieść do SQLite.
10. **Zmiana nazwy drużyny** — stara nazwa zostawała w subskrypcjach. Fix: `teams_cache.json` tylko z CSV, nie z subskrypcji.

---

## 22. TOURNAMENT STATE MACHINE

```
DRAFT
  ↓ (wizard complete)
REGISTRATION_OPEN
  ↓ (deadline or admin action)
REGISTRATION_CLOSED
  ↓ (schedule generated + published)
SCHEDULE_PUBLISHED
  ↓ (admin "Zainauguruj turniej")
LIVE_GROUPS
  ↓ (admin "Zamknij grupy" + zatwierdź awanse)
GROUPS_LOCKED
  ↓ (admin "Zatwierdź drabinkę KO")
KO_READY
  ↓ (pierwsze mecze KO rozpoczęte)
LIVE_KO
  ↓ (mecz FINAL FINISHED)
PENDING_CLOSE
  ↓ (admin "Zamknij turniej" → nagrody, archiwum)
ARCHIVED
```

Każde przejście stanu:
- Zapisywane w `audit_log`
- Emituje SSE event `phase_change`
- Może wyzwalać akcje: auto-backup, unlock nowych funkcjonalności, publiczny banner

---

*Dokument v3.0 — 17.06.2026*
