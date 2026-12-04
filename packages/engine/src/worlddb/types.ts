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
  source: string;
  url: string | null;
  /** The first team in the source's order; empty when the source lists none. */
  squad: WorldPlayer[];
  /** null until the matcher has looked at the club. */
  match: ClubMatch | null;
  /** The clubs of the game it could be, best first. */
  candidates: MatchCandidate[];
}

export interface WorldData {
  countries: WorldCountry[];
  competitions: WorldCompetition[];
  clubs: WorldClub[];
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
