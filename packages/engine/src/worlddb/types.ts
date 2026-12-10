/**
 * What `data/world.db` holds, as plain data (CLAUDE.md section 9): the real world as a
 * scraper or a hand-written bundle brought it in, and for every club which club of the
 * game it is.
 *
 * The tables themselves are defined once, in `tools/scraper/compforge_scraper/schema.sql`.
 * Everything here can be sent as JSON, so the app gets the same shape the command line reads.
 */

export type WorldKind = 'league' | 'cup' | 'supercup' | 'playoff' | 'other';

export interface WorldCountry {
  /** ISO 3166 code: `EG`; the four British associations are `GB-ENG`, `GB-SCT`, `GB-WLS`, `GB-NIR`. */
  id: string;
  name: string;
  iso2: string | null;
  confederation: string | null;
  /** `nationid` of nations.txt, when the game has the country. */
  fcNationId: number | null;
  source: string;
}

/** How a competition is played, as far as the source says. Every key is optional; unknown keys are kept. */
export interface WorldFormat {
  teams?: number;
  /** Times each pair of clubs meets. */
  games?: number;
  rounds?: number;
  champion?: boolean;
  promotion?: number;
  promotionPlayoff?: number;
  relegation?: number;
  relegationPlayoff?: number;
  entries?: { round: number; tier?: number; clubs?: number }[];
  notes?: string;
  [key: string]: unknown;
}

export interface WorldTableRow {
  /** 1 is first. */
  position: number;
  clubId: string;
  played: number | null;
  won: number | null;
  drawn: number | null;
  lost: number | null;
  goalsFor: number | null;
  goalsAgainst: number | null;
  points: number | null;
  /** What the source says about the place: "Champions", "Relegated". */
  note: string | null;
}

export interface WorldTable {
  /** `''` for a plain league table, the table's name where a season has several. */
  stage: string;
  rows: WorldTableRow[];
}

export interface WorldSeason {
  /** The year the season starts in: 2025 is 2025/26. */
  season: number;
  label: string;
  /** True when the tables are final. */
  finished: boolean;
  retrieved: string | null;
  format: WorldFormat | null;
  /** Club ids in the order the source lists them. */
  clubs: string[];
  tables: WorldTable[];
}

export interface WorldCompetition {
  /** `<source>:<id at the source>`. */
  id: string;
  countryId: string | null;
  name: string;
  shortName: string | null;
  kind: WorldKind;
  /** 1 is the top flight; null for anything that is not a league. */
  tier: number | null;
  women: boolean;
  source: string;
  url: string | null;
  /** Newest first. */
  seasons: WorldSeason[];
}

/**
 * Where a real club stands against the game's clubs.
 *   auto       matched by name, country and city; sure enough to use
 *   review     a club of the game could be it, and somebody has to look
 *   none       nothing in the game looks like it
 *   confirmed  Samer said which club it is
 *   rejected   Samer said it is not in the game
 */
export type MatchStatus = 'auto' | 'review' | 'none' | 'confirmed' | 'rejected';

export interface ClubMatch {
  status: MatchStatus;
  /** `teamid` of teams.txt; null for `none` and `rejected`. */
  teamId: number | null;
  /** 0 to 1; null for a decision that was made by hand. */
  score: number | null;
  why: string | null;
}

export interface MatchCandidate {
  teamId: number;
  score: number;
  why: string;
}

/** The four positions a squad list knows. */
export type WorldPosition = 'GK' | 'DF' | 'MF' | 'FW';

/** A player of a club's first team, as the source lists him. Nothing here says which player of the game he is. */
export interface WorldPlayer {
  name: string;
  /** The number on his shirt, 1 to 99. */
  number: number | null;
  position: WorldPosition | null;
  /** His country as the source writes it. Wikipedia writes a three-letter code: `EGY`. */
  nation: string | null;
  /** His id at the source, when the source has one for him. */
  sourceId: string | null;
}

export interface WorldClub {
  /** `<source>:<id at the source>`. */
  id: string;
  countryId: string | null;
  name: string;
  officialName: string | null;
  shortName: string | null;
  city: string | null;
  stadium: string | null;
  capacity: number | null;
  founded: number | null;
  /** `#rrggbb`, the main colour first. */
  colors: string[];
  /**
   * Who makes the club's kit, as the source has it now: a name, `''` when the source says nobody
   * does, null when it does not say.
   */
  kitMaker: string | null;
  /** The name on the front of its shirt, said the same way. */
  sponsor: string | null;
  source: string;
  url: string | null;
  /** The first team in the source's order; empty when the source lists none. */
  squad: WorldPlayer[];
  /** null until the matcher has looked at the club. */
  match: ClubMatch | null;
  /** The clubs of the game it could be, best first. */
  candidates: MatchCandidate[];
}

/**
 * A player as a national team's article lists him (`national_squads`, schema version 5). Nothing
 * here says which player of the game he is: that is matched when a national team is made
 * (national.ts).
 */
export interface WorldNationalPlayer {
  /** `current`: called up last ("Current squad"). `recent`: called up in the last twelve months ("Recent call-ups"). */
  called: 'current' | 'recent';
  name: string;
  /** The number on his shirt; a recent call-up has none. */
  number: number | null;
  position: WorldPosition | null;
  /** His date of birth, `YYYY-MM-DD`. */
  born: string | null;
  caps: number | null;
  goals: number | null;
  /** His club as the list writes it ("Al-Hilal"), and the article it links ("Al Hilal SFC"). */
  club: string | null;
  clubArticle: string | null;
  sourceId: string | null;
}

/**
 * A men's national team, from its Wikipedia article (`national_teams`, schema version 5; the
 * scraper's `national`). Samer, 9 Dec 2026: every nation can get one, with "the real squad,
 * Wikipedia"; men's only.
 */
export interface WorldNationalTeam {
  /** `wikipedia:Q207441`. */
  id: string;
  /** Its country as the world database writes one: `SN`, `GB-SCT`. */
  countryId: string;
  name: string;
  /** `SEN`, as the article's infobox gives it. */
  fifaCode: string | null;
  /** `CAF`, and its regional union, `WAFU`, as the infobox names them. */
  confederation: string | null;
  zone: string | null;
  url: string | null;
  /** Its place in FIFA's ranking as the infobox gives it now. The game keeps a national team's place in league 78's table (`currenttableposition`). */
  fifaRank: number | null;
  /** The captain the infobox names. */
  captain: string | null;
  /** Up to three colours of its first kit as the article draws it, the shirt first (`#rrggbb`), as a club's. Empty when the drawing gives none. */
  colors: string[];
  /** The players called up last, then the others called up in the last twelve months, in the article's order. Empty when it lists none. */
  squad: WorldNationalPlayer[];
}

export interface WorldData {
  countries: WorldCountry[];
  competitions: WorldCompetition[];
  clubs: WorldClub[];
  /** The men's national teams the world database has (schema version 5). Left out by a file older than that. */
  nationalTeams?: WorldNationalTeam[];
}

/**
 * A club's crest as the world database has it (`club_assets`, schema version 4): the picture at
 * the top of its Wikipedia page's infobox, which the scraper read with `crests` (CLAUDE.md
 * sections 9 and 10, KITS.md). A club whose crest was looked for and not found has one too,
 * with no file and a note that says why.
 */
export interface WorldCrest {
  /** The picture, a PNG, as a path from the database's folder (`crests/wikipedia_Q223566-1a2b3c4d5e6f.png`); null when there is none. */
  file: string | null;
  /** The address the picture was read from, or the club's page when it has none. */
  source: string | null;
  /** The wiki's page of the file, which says who made it and under which licence. */
  page: string | null;
  width: number | null;
  height: number | null;
  /** Some of it is see-through, as a crest texture needs; null when there is no picture. */
  seeThrough: boolean | null;
  /** SHA-256 of the picture. */
  sha256: string | null;
  /** When the picture was read from the site, as UTC. */
  fetched: string | null;
  /** Why there is no picture, or why the kit maker would refuse the one there is. */
  note: string | null;
  /** Samer put this very picture into the kit library ("Use it as its crest" on the Kits screen). */
  approved: boolean;
}

/** A club of the world database and its crest: null when nobody has looked for one yet. */
export interface WorldClubCrest {
  club: string;
  name: string;
  /** The country it plays in, by its code (`EG`): the scraper's `crests` is run for a country. */
  country: string | null;
  crest: WorldCrest | null;
}

/**
 * One snapshot of the world database: what it held after a reading that changed it
 * (CLAUDE.md section 9). The scraper keeps them as files next to world.db.
 */
export interface WorldSnapshot {
  /** `20261207T101500Z-1a2b3c4d`: when it was taken (UTC) and the start of its fingerprint. */
  id: string;
  /** `2026-12-07T10:15:00Z`. */
  taken: string;
  /** What was done: `crawl EG`, `load two-tiers.json`, or that it is the database as it was before a reading. */
  what: string;
}

/** Only these count as "this club is in the game" (CLAUDE.md section 9): a guess that waits for review does not. */
export function mappedTeam(club: Pick<WorldClub, 'match'>): number | null {
  const match = club.match;
  return match !== null && (match.status === 'auto' || match.status === 'confirmed') ? match.teamId : null;
}

/** The newest season of a competition, or undefined when it has none. */
export function latestSeason(comp: Pick<WorldCompetition, 'seasons'>): WorldSeason | undefined {
  return comp.seasons[0];
}

/**
 * The season whose final table says where clubs finished "last season": the newest finished
 * one that has a table. It feeds initteams.txt (CLAUDE.md section 4.7).
 */
export function lastFinishedSeason(comp: Pick<WorldCompetition, 'seasons'>): WorldSeason | undefined {
  return comp.seasons.find((s) => s.finished && s.tables.some((t) => t.rows.length > 0));
}

/** The order a season ended in: every club once, the champion first. */
export interface FinalOrder {
  /** The rows of the tables it was read from, each with its final place as `position`. */
  rows: WorldTableRow[];
  /** `table`: one table has the order. `groups`: the season ended in groups, read one after the other. */
  from: 'table' | 'groups';
  /** `groups`: the names of the groups in the order they were read, the top group first. Empty for `table`. */
  groups: string[];
}

/**
 * The final order of a season, or null when its tables do not give one.
 *
 *  - A season with one table: that table, as it is.
 *  - A season that was split (CONFIRMED, Samer, 4 Dec 2026; he was asked about Egypt's
 *    2025/26, a regular season and then a championship group of 7 and a relegation group
 *    of 14): the championship group's places first, then the relegation group's. In the
 *    data that is one table every club is in and groups that divide its clubs between them
 *    by place; the group of its top clubs comes first. Stock's own split leagues keep their
 *    first places from the championship group (CLAUDE.md §4.8). More than two groups are
 *    read the same way, one after the other; that part is Claude's reading.
 *
 * Anything else has no one order, and nothing is made up for it: two zones side by side, a
 * group that only some of the clubs play in, groups that are not runs of the table before
 * them, a table that names a club or a place twice.
 */
export function finalOrder(season: Pick<WorldSeason, 'tables'>): FinalOrder | null {
  const plain = season.tables.find((t) => t.stage === '') ?? (season.tables.length === 1 ? season.tables[0] : undefined);
  if (plain) return plain.rows.length > 0 ? { rows: plain.rows, from: 'table', groups: [] } : null;

  const tables = season.tables.filter((t) => t.rows.length > 0);
  if (tables.length < 3) return null;
  for (const table of tables) {
    const n = table.rows.length;
    if (new Set(table.rows.map((r) => r.clubId)).size !== n || new Set(table.rows.map((r) => r.position)).size !== n) return null;
  }
  // The table before the groups: every club of every other table is in it, and the others divide its clubs between them.
  const before = tables.filter((table) => {
    const own = new Set(table.rows.map((r) => r.clubId));
    const seen = new Set<string>();
    for (const other of tables) {
      if (other === table) continue;
      for (const row of other.rows) {
        if (!own.has(row.clubId) || seen.has(row.clubId)) return false;
        seen.add(row.clubId);
      }
    }
    return seen.size === own.size;
  });
  if (before.length !== 1) return null;
  const regular = before[0]!;
  const placeIn = new Map(regular.rows.map((r) => [r.clubId, r.position]));
  const groups = tables
    .filter((table) => table !== regular)
    .map((table) => {
      const places = table.rows.map((r) => placeIn.get(r.clubId)!);
      return { table, top: Math.min(...places), bottom: Math.max(...places) };
    })
    .sort((a, b) => a.top - b.top);
  // Each group is a run of the table before it: the top group has its first clubs, the next one the clubs after them.
  for (let i = 1; i < groups.length; i++) if (groups[i - 1]!.bottom >= groups[i]!.top) return null;

  const rows: WorldTableRow[] = [];
  for (const group of groups) {
    for (const row of [...group.table.rows].sort((a, b) => a.position - b.position)) rows.push({ ...row, position: rows.length + 1 });
  }
  return { rows, from: 'groups', groups: groups.map((g) => g.table.stage) };
}
