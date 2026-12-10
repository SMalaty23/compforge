/**
 * What the app is handed about `data/world.db` (CLAUDE.md section 9): the real world as the
 * scraper brought it in, with every club looked up in the game. Plain data, so the dev
 * server can send it as JSON and the tests can write one by hand.
 */
import type { WorldData, WorldSnapshot } from '@compforge/engine';

/**
 * Samer's word on one real club: a team id says "it is this club of the game", null says
 * "it is not in the game", and 'auto' takes the decision back.
 */
export type Decision = number | null | 'auto';

/**
 * The snapshots kept next to the world database, the oldest first, and the one the file is
 * equal to (null when it names none: it was last filled before snapshots were kept, or a
 * reading was cut off). A snapshot is what the file held after a reading that changed it.
 */
export interface Snapshots {
  current: string | null;
  kept: WorldSnapshot[];
}

export type WorldLoad =
  | { state: 'ready'; /** The file that was read. */ file: string; world: WorldData; /** Left out by a source that keeps no snapshots. */ snapshots?: Snapshots }
  /** There is nothing to show, and `message` says why: no file yet, or a file this version cannot read. */
  | { state: 'none'; file: string | null; message: string };

/**
 * What the scraper is asked to read, on one of Samer's buttons (Samer, 9 Dec 2026: the scraper "NEEDS TO BE APART
 * OF COMPFORGE"; 6 Dec 2026: "Only on a button"). The app starts none by itself and fetches nothing: its data source
 * has the scraper read, and says how far it is.
 *
 * - `update`: "Check for updates", the leagues of every country of the file that has a seed, every page asked again.
 * - `country`: one country's leagues (its seed's, or the ones Samer confirmed), then its clubs' crests.
 * - `find`: a country's leagues as Wikipedia's list of its confederation names them, for Samer to confirm.
 * - `crests`: the crests of the clubs of some countries.
 * - `national`: men's national teams, all of them or some, with their players and badges.
 * - `load`: a bundle file written by hand.
 */
export type ReadingKind = 'update' | 'country' | 'find' | 'crests' | 'national' | 'load';

/** A league's article as a country is read with it: its level only where its page does not say it. */
export interface LeagueArticle {
  article: string;
  tier?: number;
}

/** What one button asks the scraper to read. `again` asks for every page again; else a page this PC has kept is taken from there. */
export type ReadingAsk =
  | { kind: 'update' }
  | { kind: 'country'; country: string; /** Null: the country's seed. */ leagues: LeagueArticle[] | null; crests: boolean; again: boolean }
  | { kind: 'find'; country: string }
  | { kind: 'crests'; countries: string[]; again: boolean }
  | { kind: 'national'; /** Codes as the seed of national teams writes them; "all" for every team. */ countries: string[] | 'all'; again: boolean }
  | { kind: 'load'; /** The file's own name, for what is said about it. */ name: string };

/** How far a reading is: the scraper's own count. */
export interface ReadingProgress {
  done: number;
  /** Null while it is not known how many there are: a crawl learns that as it reads. */
  total: number | null;
  /** What was read last: an article's title, a club's or a team's name. */
  item: string | null;
  /** What is counted: pages, clubs, teams. */
  unit: 'pages' | 'clubs' | 'teams';
}

/** A league the scraper found for a country (`find`): its article, its level and its number of clubs as its page says them. */
export interface FoundLeague {
  article: string;
  name: string;
  tier: number;
  /** True when its article says its level; else the level comes from the list or from the league above. */
  tierSaid: boolean;
  clubs: number | null;
  /** "list": the confederation's list names it as the top league; "below": the league above names it under "Relegation to". */
  via: 'list' | 'below';
}

/** What `find` found for a country. */
export interface FoundLeagues {
  country: string;
  name: string;
  confederation: string | null;
  /** The list that was read, and the heading of the country's section on it. */
  list: string | null;
  section: string | null;
  leagues: FoundLeague[];
  notes: string[];
}

/**
 * Where a reading of the real world stands. One runs at a time; the state is the one that runs, or the last one,
 * for as long as the dev server runs, so a page that is opened again still says how it went.
 */
export interface ReadingState {
  /** What is read; null before any reading. */
  kind: ReadingKind | null;
  step: 'idle' | 'running' | 'done' | 'failed';
  /** What is read, in words: "Saudi Arabia's leagues, then its clubs' crests", "the men's national teams". */
  what: string;
  /** The countries it reads, by their codes. */
  countries: string[];
  /** The part of it that runs now, when it has several ("the crests"); null when it has one. */
  stage: string | null;
  progress: ReadingProgress | null;
  /** What the scraper said, line by line; the newest lines when there are many. */
  lines: string[];
  /** When it started and ended, as ISO times. */
  started: string | null;
  ended: string | null;
  /** Why it stopped, when it failed or was stopped. */
  message: string | null;
  /** True when it was stopped on Samer's word. */
  stopped?: boolean;
  /** What a `find` found. */
  found?: FoundLeagues;
  /** The address of the screen it was started from, so the strip in the top bar can lead back there. */
  from?: string;
  /** True when the pages kept on this PC are read again and the network is asked for nothing (a switch for trying the buttons). */
  offline?: boolean;
}

export const NO_READING: ReadingState = {
  kind: null, step: 'idle', what: '', countries: [], stage: null, progress: null, lines: [], started: null, ended: null, message: null,
};

/** A country the scraper knows by its code, for "Read a country": the seed of national teams names 212. */
export interface OfferedCountry {
  id: string;
  name: string;
  confederation: string | null;
  /** Its seed, when it has one: kept next to the world database (`data`) or come with the tools (`tools`). */
  seed: 'data' | 'tools' | null;
  /** The articles of the leagues its seed names. */
  leagues: string[];
}

/** What each button would read, so it can say so before it is pressed. */
export interface ReadingOffer {
  /** "Check for updates": the countries of the file that have a seed, and the ones that have none. */
  update: { countries: string[]; without: string[] };
  countries: OfferedCountry[];
  /** How many men's national teams the seed of national teams names. */
  nationalTeams: number;
  /** The crests of each country's clubs: how many clubs the file has a row of, how many were looked for, how many have a picture. */
  crests: Record<string, { clubs: number; looked: number; found: number }>;
  offline: boolean;
}

export const NO_OFFER: ReadingOffer = { update: { countries: [], without: [] }, countries: [], nationalTeams: 0, crests: {}, offline: false };

// ---------------------------------------------------------------------------
// how long a reading takes
// ---------------------------------------------------------------------------

/** The scraper asks one page every three seconds (tools/scraper: fetch.py). */
export const SECONDS_A_PAGE = 3;
/** A crawl reads a league's article, its season that is on and the one before, and a page for each club. */
export const PAGES_A_LEAGUE_BESIDES_CLUBS = 3;
/** A crest takes its club's page (kept by the crawl) and its picture, and now and then a second page. */
export const PAGES_A_CREST = 1.2;
/** A national team takes its article and its badge. */
export const PAGES_A_NATIONAL_TEAM = 2;

/** Pages, in words with how long they take: "about 400 pages, one every 3 seconds: about 20 minutes". */
export function pagesWords(pages: number): string {
  const n = Math.max(1, Math.round(pages));
  const rough = n >= 100 ? Math.round(n / 10) * 10 : n;
  return `about ${rough.toLocaleString('en-GB')} ${rough === 1 ? 'page' : 'pages'}, one every ${SECONDS_A_PAGE} seconds: ${durationWords(n * SECONDS_A_PAGE)}`;
}

/** A time in words: "a few seconds", "about a minute", "about 20 minutes", "about 1 hour 10 minutes". */
export function durationWords(seconds: number): string {
  if (seconds < 45) return 'a few seconds';
  const minutes = Math.round(seconds / 60);
  if (minutes <= 1) return 'about a minute';
  if (minutes < 60) return `about ${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `about ${hours} ${hours === 1 ? 'hour' : 'hours'}${rest === 0 ? '' : ` ${rest} minutes`}`;
}

/** A league the world database has no season of is taken to have this many clubs, for an estimate. */
const CLUBS_GUESSED = 20;

/**
 * The pages a crawl of these countries asks for, by what the world database has of them: each league's article, its
 * two newest seasons and a page for every club of those. A country it has no league of counts as one league.
 */
export function crawlPages(world: WorldData | null, countries: readonly string[]): number {
  let pages = 0;
  for (const id of countries) {
    const leagues = world?.competitions.filter((c) => c.countryId === id && c.kind === 'league') ?? [];
    if (leagues.length === 0) pages += PAGES_A_LEAGUE_BESIDES_CLUBS + CLUBS_GUESSED;
    for (const league of leagues) pages += PAGES_A_LEAGUE_BESIDES_CLUBS + new Set(league.seasons.slice(0, 2).flatMap((s) => s.clubs)).size;
  }
  return pages;
}

/** The clubs whose crests a reading of these countries looks for: every club of the newest season of each of their competitions. */
export function crestClubs(world: WorldData | null, countries: readonly string[]): number {
  const clubs = new Set<string>();
  for (const c of world?.competitions ?? []) if (c.countryId !== null && countries.includes(c.countryId)) for (const club of c.seasons[0]?.clubs ?? []) clubs.add(club);
  return clubs.size;
}

/** The pages a country's reading asks for when its leagues have just been found: each league with its clubs, then their crests. */
export function foundPages(leagues: readonly { clubs: number | null }[], crests: boolean): number {
  const clubs = leagues.reduce((sum, l) => sum + (l.clubs ?? CLUBS_GUESSED), 0);
  return leagues.length * PAGES_A_LEAGUE_BESIDES_CLUBS + clubs + (crests ? clubs * PAGES_A_CREST : 0);
}

/** How long is left by the pace so far, or null while there is nothing to go by. */
export function timeLeft(progress: ReadingProgress | null, started: string | null, now: Date): string | null {
  if (progress === null || progress.total === null || progress.done === 0 || started === null) return null;
  const spent = (now.getTime() - new Date(started).getTime()) / 1000;
  if (!(spent > 0)) return null;
  const left = (spent / progress.done) * Math.max(0, progress.total - progress.done);
  return left < 5 ? 'almost done' : `${durationWords(left)} left`;
}
