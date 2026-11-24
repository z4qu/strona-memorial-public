-- Schemat bazy turnieju Memoriał (SQLite, node:sqlite). Wersja 1.
-- Wszystkie dane turnieju mają tournament_id. Daty/czasy jako tekst ISO.

CREATE TABLE IF NOT EXISTS tournaments (
  id            INTEGER PRIMARY KEY,
  year          INTEGER NOT NULL,
  name          TEXT    NOT NULL,
  event_date    TEXT,
  status        TEXT    NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','ARCHIVED')),
  settings      TEXT    NOT NULL DEFAULT '{}',   -- JSON: patrz db/settings.js
  created_at    TEXT    NOT NULL,
  archived_at   TEXT,
  archive_json  TEXT
);
-- aktywny jest najwyżej jeden turniej naraz
CREATE UNIQUE INDEX IF NOT EXISTS one_active_tournament ON tournaments(status) WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS teams (
  id              INTEGER PRIMARY KEY,
  tournament_id   INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name            TEXT    NOT NULL,
  registered_at   TEXT    NOT NULL,              -- kolejność zgłoszeń => lista główna / rezerwowa
  contact_person  TEXT    NOT NULL DEFAULT '',
  phone           TEXT    NOT NULL DEFAULT '',
  people_count    INTEGER,
  fee_amount      INTEGER NOT NULL DEFAULT 200,
  paid            INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0,1)),
  pay_method      TEXT    NOT NULL DEFAULT '',
  protocol_status TEXT    NOT NULL DEFAULT 'BRAK' CHECK (protocol_status IN ('BRAK','PRZYPOMNIANO','JEST','WPISANY')),
  note            TEXT    NOT NULL DEFAULT '',
  version         INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tournament_id, name)
);

CREATE TABLE IF NOT EXISTS players (
  id        INTEGER PRIMARY KEY,
  team_id   INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name      TEXT    NOT NULL,                    -- imię i nazwisko
  position  INTEGER NOT NULL DEFAULT 0           -- kolejność na liście
);

CREATE TABLE IF NOT EXISTS team_staff (
  id          INTEGER PRIMARY KEY,
  team_id     INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  role        TEXT    NOT NULL CHECK (role IN ('COACH','MANAGER')),
  first_name  TEXT    NOT NULL DEFAULT '',
  last_name   TEXT    NOT NULL DEFAULT '',
  phone       TEXT    NOT NULL DEFAULT '',
  UNIQUE (team_id, role)
);

CREATE TABLE IF NOT EXISTS groups (
  id             INTEGER PRIMARY KEY,
  tournament_id  INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name           TEXT    NOT NULL,               -- A, B, C...
  size           INTEGER NOT NULL,
  UNIQUE (tournament_id, name)
);

CREATE TABLE IF NOT EXISTS group_slots (
  group_id  INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  slot_no   INTEGER NOT NULL,                    -- 1..size
  team_id   INTEGER UNIQUE REFERENCES teams(id) ON DELETE SET NULL,   -- drużyna najwyżej w jednym miejscu
  PRIMARY KEY (group_id, slot_no)
);

CREATE TABLE IF NOT EXISTS pitches (
  id             INTEGER PRIMARY KEY,
  tournament_id  INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  name           TEXT    NOT NULL,
  position       INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tournament_id, name)
);

CREATE TABLE IF NOT EXISTS group_pitch (
  group_id  INTEGER PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  pitch_id  INTEGER NOT NULL REFERENCES pitches(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS matches (
  id             INTEGER PRIMARY KEY,
  tournament_id  INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  code           TEXT    NOT NULL,               -- 'A-1', 'QF1', 'SF2', 'FINAL', 'THIRD'
  stage          TEXT    NOT NULL CHECK (stage IN ('GROUP','R16','QF','SF','THIRD','FINAL')),
  group_id       INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  pitch_id       INTEGER REFERENCES pitches(id) ON DELETE SET NULL,
  round          INTEGER NOT NULL DEFAULT 1,
  slot           INTEGER NOT NULL DEFAULT 0,     -- kolejność na boisku
  pair_no        INTEGER,                        -- numer pary w rundzie KO (1#, 2#...)
  team1_id       INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  team2_id       INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  src1           TEXT,                           -- 'A1', 'W:QF1', 'L:SF1' (źródło drużyny w KO)
  src2           TEXT,
  scheduled_at   TEXT    NOT NULL,               -- 'YYYY-MM-DDTHH:MM' (czas lokalny)
  duration_min   INTEGER NOT NULL,
  goals1         INTEGER,
  goals2         INTEGER,
  pen1           INTEGER,
  pen2           INTEGER,
  winner_id      INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  approved_at    TEXT,                           -- jedyny zapisany stan: zatwierdzony lub nie
  approved_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  version        INTEGER NOT NULL DEFAULT 1,
  updated_at     TEXT    NOT NULL,
  UNIQUE (tournament_id, code)
);
CREATE INDEX IF NOT EXISTS matches_tournament ON matches(tournament_id, scheduled_at);

CREATE TABLE IF NOT EXISTS match_player_goals (
  match_id   INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id  INTEGER NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  goals      INTEGER NOT NULL CHECK (goals >= 0),
  PRIMARY KEY (match_id, player_id)
);

CREATE TABLE IF NOT EXISTS match_own_goals (
  match_id   INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  team_id    INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,   -- drużyna, której zawodnicy strzelili samobója
  own_goals  INTEGER NOT NULL CHECK (own_goals >= 0),
  PRIMARY KEY (match_id, team_id)
);

CREATE TABLE IF NOT EXISTS standings_override (
  group_id    INTEGER PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  orders_json TEXT NOT NULL,                     -- [[teamId,...], ...] ręczna kolejność zbiorów nierozstrzygniętych
  reason      TEXT NOT NULL DEFAULT '',
  created_by  INTEGER,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY,
  login          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,
  active         INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at     TEXT NOT NULL,
  last_login     TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,                  -- sha256 identyfikatora sesji (sam identyfikator tylko w ciasteczku)
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  ip          TEXT,
  ua_hash     TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER,
  action      TEXT NOT NULL,
  entity      TEXT,
  entity_id   INTEGER,
  old_value   TEXT,
  new_value   TEXT,
  ip          TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications_sent (
  tournament_id  INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  key            TEXT    NOT NULL,
  sent_at        TEXT    NOT NULL,
  PRIMARY KEY (tournament_id, key)
);
