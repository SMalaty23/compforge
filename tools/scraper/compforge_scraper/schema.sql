-- CompForge world database (CLAUDE.md section 9): data/world.db.
--
-- Who writes it: the scraper (tools/scraper) writes everything about the real world;
-- `compforge world match` and the app write the two fc_team_* tables, and the app marks a
-- crest Samer put into the kit library (club_assets.approved). The app reads it.
-- It can always be deleted and built again from the scraper's cache and bundle files,
-- except for the decisions in fc_team_map (status 'confirmed' and 'rejected'). Crests are
-- read again from the cache with `world.py crests <country> --offline`.
--
-- Ids are text. A country is its ISO 3166 code ('EG'; the four British associations are
-- 'GB-ENG', 'GB-SCT', 'GB-WLS', 'GB-NIR'). A competition or a club is
-- '<source>:<id at the source>', so two sources never collide.
--
-- Every statement is "IF NOT EXISTS": the file is run on every open.

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS countries (
  country_id    TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  -- ISO 3166-1 alpha-2, upper case. 'GB' for all four British associations.
  iso2          TEXT,
  -- As the source names it: 'CAF', 'UEFA', 'AFC', 'CONCACAF', 'CONMEBOL', 'OFC'.
  confederation TEXT,
  -- nations.txt `nationid` (Egypt: 111). NULL until `compforge world match` finds it.
  fc_nation_id  INTEGER,
  source        TEXT NOT NULL,
  source_url    TEXT
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS competitions (
  competition_id TEXT PRIMARY KEY,
  country_id     TEXT REFERENCES countries (country_id),
  name           TEXT NOT NULL,
  short_name     TEXT,
  kind           TEXT NOT NULL CHECK (kind IN ('league', 'cup', 'supercup', 'playoff', 'other')),
  -- 1 is the top flight. NULL for anything that is not a league.
  tier           INTEGER CHECK (tier IS NULL OR tier >= 1),
  women          INTEGER NOT NULL DEFAULT 0 CHECK (women IN (0, 1)),
  source         TEXT NOT NULL,
  source_id      TEXT NOT NULL,
  source_url     TEXT,
  UNIQUE (source, source_id)
) WITHOUT ROWID;

-- A season is named by the year it starts in: 2025 is 2025/26, or the calendar year 2025.
CREATE TABLE IF NOT EXISTS seasons (
  season_id  INTEGER PRIMARY KEY,
  label      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clubs (
  club_id          TEXT PRIMARY KEY,
  country_id       TEXT REFERENCES countries (country_id),
  -- The name people use: "Al Ahly".
  name             TEXT NOT NULL,
  official_name    TEXT,
  short_name       TEXT,
  city             TEXT,
  stadium          TEXT,
  stadium_capacity INTEGER,
  founded          INTEGER,
  -- Club colours as '#rrggbb', the main one first. They feed the kit maker (section 10).
  color1           TEXT,
  color2           TEXT,
  color3           TEXT,
  source           TEXT NOT NULL,
  source_id        TEXT NOT NULL,
  source_url       TEXT,
  -- Who makes the club's kit and whose name is on the front of its shirt, as the source has them now.
  -- NULL: the source does not say. '': it says there is nobody. They are the last two columns because
  -- a file of version 2 gets them added at its end (db.py).
  kit_maker        TEXT,
  sponsor          TEXT,
  UNIQUE (source, source_id)
) WITHOUT ROWID;

-- A club's first-team squad, in the order the source lists it (1 is the first player). Only what
-- the list says: a name, and where it gives them a shirt number, a position and a country.
-- Abilities are not in here: a made club's players get theirs from a club of the game.
CREATE TABLE IF NOT EXISTS squad_players (
  club_id   TEXT NOT NULL REFERENCES clubs (club_id),
  listed    INTEGER NOT NULL CHECK (listed >= 1),
  name      TEXT NOT NULL,
  number    INTEGER CHECK (number IS NULL OR number BETWEEN 1 AND 99),
  position  TEXT CHECK (position IS NULL OR position IN ('GK', 'DF', 'MF', 'FW')),
  -- The country as the source writes it. Wikipedia's lists give the three-letter code: 'EGY'.
  nation    TEXT,
  -- The player's id at the source, when it has one ('title:Mohamed El Shenawy').
  source_id TEXT,
  PRIMARY KEY (club_id, listed)
) WITHOUT ROWID;

-- Who played in a competition in a season, in the order the source lists them.
CREATE TABLE IF NOT EXISTS club_competition (
  competition_id TEXT NOT NULL REFERENCES competitions (competition_id),
  season_id      INTEGER NOT NULL REFERENCES seasons (season_id),
  club_id        TEXT NOT NULL REFERENCES clubs (club_id),
  listed         INTEGER NOT NULL,
  PRIMARY KEY (competition_id, season_id, club_id)
) WITHOUT ROWID;

-- How a competition was played in a season, as JSON. Keys the tools know (all optional):
--   teams, games (times each pair meets), rounds, champion (true/false),
--   promotion, promotionPlayoff, relegation, relegationPlayoff (counts of places),
--   entries (a cup: [{"round": 1, "tier": 3, "clubs": 24}]), notes (text).
-- Anything else in it is kept as it came.
CREATE TABLE IF NOT EXISTS formats (
  competition_id TEXT NOT NULL REFERENCES competitions (competition_id),
  season_id      INTEGER NOT NULL REFERENCES seasons (season_id),
  format         TEXT NOT NULL,
  PRIMARY KEY (competition_id, season_id)
) WITHOUT ROWID;

-- A table of a season, place by place. For a finished season it is the final table, which
-- feeds initteams.txt (section 4.7). `stage` is '' for a plain league table, and the
-- table's name where a season has more than one ("Championship group").
CREATE TABLE IF NOT EXISTS standings (
  competition_id TEXT NOT NULL REFERENCES competitions (competition_id),
  season_id      INTEGER NOT NULL REFERENCES seasons (season_id),
  stage          TEXT NOT NULL DEFAULT '',
  position       INTEGER NOT NULL CHECK (position >= 1),
  club_id        TEXT NOT NULL REFERENCES clubs (club_id),
  played         INTEGER,
  won            INTEGER,
  drawn          INTEGER,
  lost           INTEGER,
  goals_for      INTEGER,
  goals_against  INTEGER,
  points         INTEGER,
  -- What the source says about the place: "Champions", "Relegated".
  note           TEXT,
  PRIMARY KEY (competition_id, season_id, stage, position)
) WITHOUT ROWID;

-- Is the table of (competition, season) the final one? 1 = the season is over.
CREATE TABLE IF NOT EXISTS season_state (
  competition_id TEXT NOT NULL REFERENCES competitions (competition_id),
  season_id      INTEGER NOT NULL REFERENCES seasons (season_id),
  finished       INTEGER NOT NULL CHECK (finished IN (0, 1)),
  retrieved      TEXT,
  PRIMARY KEY (competition_id, season_id)
) WITHOUT ROWID;

-- Scraped club -> the club in the game (teams.txt `teamid`), or NULL: not in the game.
--   auto       matched by name, country and city; sure enough to use
--   review     a candidate was found, but somebody has to look (fc_team_id is the best one)
--   none       nothing in the game looks like it (fc_team_id is NULL)
--   confirmed  Samer said which club it is
--   rejected   Samer said it is not in the game (fc_team_id is NULL)
-- A matcher run never touches a confirmed or rejected row.
CREATE TABLE IF NOT EXISTS fc_team_map (
  club_id    TEXT PRIMARY KEY REFERENCES clubs (club_id),
  fc_team_id INTEGER,
  status     TEXT NOT NULL CHECK (status IN ('auto', 'review', 'none', 'confirmed', 'rejected')),
  score      REAL,
  why        TEXT,
  CHECK ((status IN ('none', 'rejected')) = (fc_team_id IS NULL))
) WITHOUT ROWID;

-- The clubs of the game a scraped club could be, best first: the review list.
CREATE TABLE IF NOT EXISTS fc_team_candidates (
  club_id    TEXT NOT NULL REFERENCES clubs (club_id),
  rank       INTEGER NOT NULL CHECK (rank >= 1),
  fc_team_id INTEGER NOT NULL,
  score      REAL NOT NULL,
  why        TEXT,
  PRIMARY KEY (club_id, rank)
) WITHOUT ROWID;

-- A club's crest, from the picture at the top of its page's infobox (CLAUDE.md section 10, KITS.md:
-- `club_assets(crest_png, source, approved)`). One row for every club whose crest was looked for,
-- with or without one: `note` says why there is none, or what is wrong with the one there is.
CREATE TABLE IF NOT EXISTS club_assets (
  club_id     TEXT PRIMARY KEY REFERENCES clubs (club_id),
  -- The picture, a PNG, as a path from the database's folder ('crests/wikipedia_Q223566-1a2b3c4d5e6f.png').
  -- NULL when there is none that can be had. A file there is never written over: another picture is another file.
  crest_png   TEXT,
  -- The address it was read from (a picture of upload.wikimedia.org), or the club's page when it has none.
  source      TEXT,
  -- 1 once Samer has put this very picture into the kit library ("Use it as its crest", the app's Kits screen).
  -- A new picture of the crest starts at 0 again. What he decided is not part of a snapshot.
  approved    INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0, 1)),
  -- The wiki's page of the file, which says who made it and under which licence.
  file_page   TEXT,
  width       INTEGER,
  height      INTEGER,
  -- 1 when some of it is see-through, which a crest texture needs (the kit maker refuses one that is not).
  see_through INTEGER CHECK (see_through IS NULL OR see_through IN (0, 1)),
  -- SHA-256 of the picture's bytes.
  sha256      TEXT,
  -- When the picture was read from the site, as UTC.
  fetched     TEXT,
  note        TEXT
) WITHOUT ROWID;

-- A men's national team, from its Wikipedia article (`world.py national`; Samer, 9 Dec 2026: every
-- nation can get one, with "the real squad, Wikipedia", men's only). A country has one.
CREATE TABLE IF NOT EXISTS national_teams (
  team_id       TEXT PRIMARY KEY,
  country_id    TEXT NOT NULL UNIQUE REFERENCES countries (country_id),
  name          TEXT NOT NULL,
  -- 'SEN', as the article's infobox gives it.
  fifa_code     TEXT,
  -- As the infobox names them before their brackets: 'CAF', and the regional union, 'WAFU'.
  confederation TEXT,
  zone          TEXT,
  source        TEXT NOT NULL,
  source_id     TEXT NOT NULL,
  source_url    TEXT,
  -- Its place in FIFA's ranking as the infobox gives it ("Current"), and the captain it names. Last, because
  -- a file made before them gets them added at the end of the table (db.py).
  fifa_rank     INTEGER,
  captain       TEXT,
  -- Up to three colours of its first kit as the article draws it, the shirt first ('#rrggbb'), as a club's.
  color1        TEXT,
  color2        TEXT,
  color3        TEXT,
  UNIQUE (source, source_id)
) WITHOUT ROWID;

-- The players a national team's article lists: `called` 'current' for the players called up last ("Current
-- squad"), 'recent' for the others called up in the last twelve months ("Recent call-ups"), in the article's
-- order. Only what the list says.
CREATE TABLE IF NOT EXISTS national_squads (
  team_id      TEXT NOT NULL REFERENCES national_teams (team_id),
  listed       INTEGER NOT NULL CHECK (listed >= 1),
  called       TEXT NOT NULL CHECK (called IN ('current', 'recent')),
  name         TEXT NOT NULL,
  number       INTEGER CHECK (number IS NULL OR number BETWEEN 1 AND 99),
  position     TEXT CHECK (position IS NULL OR position IN ('GK', 'DF', 'MF', 'FW')),
  -- 'YYYY-MM-DD'.
  born         TEXT,
  caps         INTEGER,
  goals        INTEGER,
  -- His club as the list writes it ('Al-Hilal'), and the article it links ('Al Hilal SFC').
  club         TEXT,
  club_article TEXT,
  -- The player's id at the source, when it has one ('title:Kalidou Koulibaly').
  source_id    TEXT,
  PRIMARY KEY (team_id, listed)
) WITHOUT ROWID;

-- A national team's badge, from the picture at the top of its article's infobox: as club_assets has a club's.
CREATE TABLE IF NOT EXISTS national_assets (
  team_id     TEXT PRIMARY KEY REFERENCES national_teams (team_id),
  crest_png   TEXT,
  source      TEXT,
  approved    INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0, 1)),
  file_page   TEXT,
  width       INTEGER,
  height      INTEGER,
  see_through INTEGER CHECK (see_through IS NULL OR see_through IN (0, 1)),
  sha256      TEXT,
  fetched     TEXT,
  note        TEXT
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS clubs_by_country ON clubs (country_id);
CREATE INDEX IF NOT EXISTS competitions_by_country ON competitions (country_id);
