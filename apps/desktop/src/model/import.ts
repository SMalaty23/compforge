/**
 * The Import screen's view model (CLAUDE.md sections 7 and 9): what `data/world.db` holds,
 * set against the game. Countries on the left; a country's competitions; one competition
 * with its clubs, each with the club of the game it is, might be, or is not; and the game
 * budget: how much the game holds now, and what is known about how much it can hold.
 *
 * Pure. The world arrives as plain data (the dev server reads the file and runs the engine's
 * matcher), and the game is the context every screen reads. Nothing here decides which club
 * is which.
 */
import {
  countMatches, DEFAULT_LIMITS, finalOrder, lastFinishedSeason, latestSeason, LEVEL, nodePath, setting, toInt,
  type Limits, type MatchCounts, type MatchStatus, type WorldClub, type WorldCompetition, type WorldCountry, type WorldData, type WorldFormat,
  type WorldKind, type WorldSeason, type WorldTableRow,
} from '@compforge/engine';
import { leagueLines } from '../project/league.ts';
import type { Working } from '../project/working.ts';
import { cached, type Ctx } from './context.ts';
import { fold, plural } from './format.ts';
import { dbNationName, leagueName, teamName } from './names.ts';

// ---------------------------------------------------------------------------
// the game side
// ---------------------------------------------------------------------------

/** Where a country of the world database stands in the game. */
export type GameNation =
  /** In the compdata tree, stock or built in this project: competitions can go under it. */
  | { state: 'built'; nationId: number; name: string; path: string }
  /** Only in the game's database: it has to be built on the World screen first. */
  | { state: 'database'; nationId: number; name: string }
  /** The game's database has no nation for it. */
  | { state: 'missing' };

/** nation id -> where the nation sits in the compdata tree. */
function nationPaths(ctx: Ctx): Map<number, string> {
  return cached(ctx, 'import:nation-paths', () => {
    const out = new Map<number, string>();
    for (const node of ctx.model.nodes.values()) {
      if (node.level !== LEVEL.NATION) continue;
      const id = toInt(setting(ctx.model, node.id, 'nation_id'));
      if (!Number.isNaN(id) && !out.has(id)) out.set(id, nodePath(ctx.model, node.id));
    }
    return out;
  });
}

export function gameNation(ctx: Ctx, country: Pick<WorldCountry, 'fcNationId'>): GameNation {
  const id = country.fcNationId;
  if (id === null || !ctx.nations.has(id)) return { state: 'missing' };
  const path = nationPaths(ctx).get(id);
  const name = dbNationName(ctx, id);
  return path === undefined ? { state: 'database', nationId: id, name } : { state: 'built', nationId: id, name, path };
}

/** A club of the game, as the screen names it. */
export interface GameClub {
  id: number;
  name: string;
  /** The league it plays in now, by name. Empty when the database does not say. */
  league: string;
}

interface GameClubRow extends GameClub {
  folded: string;
}

/** The clubs of the game: every team that plays in a league, national teams left out. */
function gameClubs(ctx: Ctx): { list: GameClubRow[]; byId: Map<number, GameClubRow> } {
  return cached(ctx, 'import:game-clubs', () => {
    const international = new Set(leagueLines(ctx.db).filter((l) => l.international).map((l) => l.id));
    const byId = new Map<number, GameClubRow>();
    for (const [leagueId, links] of ctx.links) {
      if (international.has(leagueId)) continue;
      const league = leagueName(ctx, leagueId);
      for (const link of links) {
        if (byId.has(link.teamId)) continue;
        const name = teamName(ctx, link.teamId);
        byId.set(link.teamId, { id: link.teamId, name, league, folded: fold(name) });
      }
    }
    const list = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id - b.id);
    return { list, byId };
  });
}

/** A club of the game by its team id. An id the game does not have is still named, so it shows. */
export function gameClub(ctx: Ctx, teamId: number): GameClub {
  const known = gameClubs(ctx).byId.get(teamId);
  return known ? { id: known.id, name: known.name, league: known.league } : { id: teamId, name: teamName(ctx, teamId), league: '' };
}

/** Clubs of the game with `query` in their name (or with that team id), for picking one by hand. */
export function findGameClubs(ctx: Ctx, query: string, limit = 6): GameClub[] {
  const needle = fold(query.trim());
  if (needle.length < 2) return [];
  return gameClubs(ctx).list
    .filter((c) => c.folded.includes(needle) || String(c.id) === needle)
    .slice(0, limit)
    .map((c) => ({ id: c.id, name: c.name, league: c.league }));
}

// ---------------------------------------------------------------------------
// the world side
// ---------------------------------------------------------------------------

export interface ImportCountry {
  /** Its id in the world database: `EG`. */
  id: string;
  name: string;
  competitions: number;
  clubs: number;
  nation: GameNation;
}

export interface ImportCompetition {
  id: string;
  name: string;
  kind: WorldKind;
  /** "League, tier 1", "Cup": what it is, in words. */
  kindLabel: string;
  tier: number | null;
  women: boolean;
  /** The newest season the file has for it ("2026/27"), or null when it has none. */
  season: string | null;
  /** Clubs of that season. */
  clubs: number;
  counts: MatchCounts;
  /** The season whose final table the file has ("2025/26"), or null. It is "last season" for the game. */
  finalTable: string | null;
  /** More clubs than a league of the game can hold (CLAUDE.md section 4.7). */
  over: boolean;
  source: string;
}

export interface ImportCandidate extends GameClub {
  /** 0 to 100. */
  percent: number;
  why: string;
}

export interface ImportClub {
  id: string;
  name: string;
  city: string | null;
  founded: number | null;
  /** `#rrggbb`, the main colour first. */
  colors: string[];
  /** Where it finished in the last finished season of this competition, or null. */
  lastPlace: number | null;
  /** `unmatched`: nobody has looked it up yet. */
  status: MatchStatus | 'unmatched';
  /** The club of the game it is (`auto`, `confirmed`) or looks most like (`review`). */
  team: GameClub | null;
  why: string | null;
  candidates: ImportCandidate[];
  /** Set when CompForge makes it for the open competition's design: the team id it has, and the club of the game it is made like. */
  made: { teamId: number; like: GameClub } | null;
}

/** How much of the game a thing takes: what it held when it was loaded, what the project added, and the most it takes. */
export interface BudgetCounter {
  key: 'leagues' | 'teams' | 'competitions' | 'objects';
  label: string;
  stock: number;
  yours: number;
  /** The hard limit, or null while nobody knows it (limits.json). */
  limit: number | null;
}

export interface Budget {
  /** The open competition's clubs against the one limit that is known: clubs in one league. */
  league: { clubs: number; limit: number; over: boolean } | null;
  counters: BudgetCounter[];
  /** Clubs of the open competition that are not in the game and are not made yet. */
  toMake: number;
  /** Clubs of it that CompForge makes (CLAUDE.md section 4B). */
  made: number;
  /** Clubs of it that somebody still has to look at. */
  toReview: number;
}

export interface ImportOpen {
  competition: ImportCompetition;
  /** What the source says about how it is played, in short lines. */
  format: string[];
  clubs: ImportClub[];
  budget: Budget;
}

export interface ImportPage {
  country: ImportCountry;
  /** Where the country's data came from: the sources of its competitions. */
  sources: string[];
  competitions: ImportCompetition[];
  /** The competition that is open: the one the address names, else the first (the top league). */
  open: ImportOpen | null;
}

export interface ImportVM {
  countries: ImportCountry[];
  /** Everything in the file. */
  totals: { countries: number; competitions: number; leagues: number; clubs: number; counts: MatchCounts };
  /** The country that is open: the one the address names, else the first that has a league. */
  page: ImportPage | null;
}

/** What the project has added to the game so far, as far as the budget counts it. */
export interface ProjectAdds {
  leagues: number;
  /** Clubs it makes (CLAUDE.md section 4B). */
  teams: number;
  competitions: number;
  objects: number;
}

export const NOTHING_ADDED: ProjectAdds = { leagues: 0, teams: 0, competitions: 0, objects: 0 };

export function projectAdds(working: Pick<Working, 'leagues' | 'clubs' | 'designs' | 'added'>): ProjectAdds {
  return {
    leagues: working.leagues.filter((l) => l.error === null).length,
    teams: working.clubs.filter((c) => c.error === null).length,
    competitions: working.designs.reduce((n, d) => n + d.paths.length, 0),
    objects: working.added.find((a) => a.file === 'compobj')?.lines ?? 0,
  };
}

/** The clubs CompForge makes for one competition of the world database: world club id -> its team id and the club it is made like. */
export type MadeClubs = ReadonlyMap<string, { teamId: number; like: number }>;

const NONE_MADE: MadeClubs = new Map();

const KIND_WORDS: Readonly<Record<WorldKind, string>> = { league: 'League', cup: 'Cup', supercup: 'Super cup', playoff: 'Play-off', other: 'Other' };

function kindLabel(comp: Pick<WorldCompetition, 'kind' | 'tier' | 'women'>): string {
  return `${KIND_WORDS[comp.kind] ?? comp.kind}${comp.tier !== null ? `, tier ${comp.tier}` : ''}${comp.women ? ' · women' : ''}`;
}

/** The order of places "last season" is read from. */
export interface LastTable {
  season: WorldSeason;
  /** Every club with its final place as `position`. */
  rows: WorldTableRow[];
  /** The groups the order was read from one after the other, the top group first. Empty when one table has it. */
  groups: string[];
}

/**
 * The final order "last season" is read from: that of the newest finished season (the
 * engine's `finalOrder`). A season with one table gives that table. A season that was split
 * gives the championship group's places and then the relegation group's (Samer, 4 Dec 2026).
 * A season whose tables give no one order (two zones side by side) gives none.
 */
export function lastTable(comp: Pick<WorldCompetition, 'seasons'>): LastTable | null {
  const season = lastFinishedSeason(comp);
  const order = season ? finalOrder(season) : null;
  return season && order ? { season, rows: order.rows, groups: order.groups } : null;
}

/** "Championship play-offs, then Relegation play-offs": the groups a final order was read from, under the source's own names. */
export function groupsInWords(groups: readonly string[]): string {
  return groups.join(', then ');
}

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** What the source says about a season's format, as short lines. Only what it says: nothing is filled in. */
export function formatFacts(format: WorldFormat | null): string[] {
  if (format === null) return [];
  const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
  const out: string[] = [];
  const teams = count(format.teams);
  const games = count(format.games);
  const rounds = count(format.rounds);
  if (teams !== null) out.push(plural(teams, 'club'));
  if (games !== null && games > 0) out.push(`each pair meets ${times(games)}`);
  if (rounds !== null && rounds > 0) out.push(plural(rounds, 'round'));
  for (const [key, one, many] of [
    ['promotion', 'goes up', 'go up'],
    ['promotionPlayoff', 'in a promotion play-off', 'in a promotion play-off'],
    ['relegation', 'goes down', 'go down'],
    ['relegationPlayoff', 'in a relegation play-off', 'in a relegation play-off'],
  ] as const) {
    const n = count(format[key]);
    if (n !== null && n > 0) out.push(`${n} ${n === 1 ? one : many}`);
  }
  if (typeof format.notes === 'string' && format.notes.trim() !== '') out.push(format.notes.trim());
  return out;
}

function competitionRow(comp: WorldCompetition, clubs: readonly WorldClub[], limits: Readonly<Limits>): ImportCompetition {
  const limit = limits.maxTeamsPerLeague;
  return {
    id: comp.id,
    name: comp.name,
    kind: comp.kind,
    kindLabel: kindLabel(comp),
    tier: comp.tier,
    women: comp.women,
    season: latestSeason(comp)?.label ?? null,
    clubs: clubs.length,
    counts: countMatches(clubs),
    finalTable: lastTable(comp)?.season.label ?? null,
    over: comp.kind === 'league' && limit !== null && clubs.length > limit,
    source: comp.source,
  };
}

function clubRow(ctx: Ctx, club: WorldClub, lastPlace: number | null, made: MadeClubs): ImportClub {
  const match = club.match;
  const own = made.get(club.id);
  return {
    id: club.id,
    name: club.name,
    city: club.city,
    founded: club.founded,
    colors: club.colors,
    lastPlace,
    status: match === null ? 'unmatched' : match.status,
    team: match !== null && match.teamId !== null ? gameClub(ctx, match.teamId) : null,
    why: match?.why ?? null,
    candidates: club.candidates.map((c) => ({ ...gameClub(ctx, c.teamId), percent: Math.round(c.score * 100), why: c.why })),
    made: own ? { teamId: own.teamId, like: gameClub(ctx, own.like) } : null,
  };
}

function countObjects(ctx: Ctx): { competitions: number; objects: number } {
  return cached(ctx, 'import:objects', () => {
    let competitions = 0;
    for (const node of ctx.model.nodes.values()) if (node.level === LEVEL.COMP || node.level === LEVEL.SPECIAL) competitions++;
    return { competitions, objects: ctx.model.nodes.size };
  });
}

/**
 * The game budget for one competition of the world database. `ctx` is the working data: the
 * game with the project in it. `made` is how many of the competition's clubs CompForge makes.
 */
export function budgetOf(
  ctx: Ctx, competition: Pick<ImportCompetition, 'kind' | 'clubs' | 'counts'>, adds: ProjectAdds, limits: Readonly<Limits> = DEFAULT_LIMITS, made = 0,
): Budget {
  const { competitions, objects } = countObjects(ctx);
  const limit = limits.maxTeamsPerLeague;
  return {
    league: competition.kind === 'league' && limit !== null ? { clubs: competition.clubs, limit, over: competition.clubs > limit } : null,
    counters: [
      { key: 'leagues', label: 'Leagues in the database', stock: ctx.leagues.size - adds.leagues, yours: adds.leagues, limit: limits.maxLeagues },
      { key: 'teams', label: 'Teams in the database', stock: ctx.teams.size - adds.teams, yours: adds.teams, limit: limits.maxTeams },
      { key: 'competitions', label: 'Competitions', stock: competitions - adds.competitions, yours: adds.competitions, limit: limits.maxCompetitions },
      { key: 'objects', label: 'Objects in compobj', stock: objects - adds.objects, yours: adds.objects, limit: limits.maxCompobjRows },
    ],
    toMake: Math.max(0, competition.counts.missing - made),
    made,
    toReview: competition.counts.review + competition.counts.unmatched,
  };
}

/**
 * `made` says which clubs of a competition CompForge makes, by the competition's id in the
 * world database: they are shown as made, and the budget counts them.
 */
export function importView(
  ctx: Ctx, world: WorldData, countryId: string | null, competitionId: string | null,
  adds: ProjectAdds = NOTHING_ADDED, limits: Readonly<Limits> = DEFAULT_LIMITS, made: ReadonlyMap<string, MadeClubs> = new Map(),
): ImportVM {
  const clubById = new Map(world.clubs.map((c) => [c.id, c]));
  /** The clubs of a competition's newest season, in the order the source lists them. */
  const clubsOf = (comp: WorldCompetition): WorldClub[] =>
    (latestSeason(comp)?.clubs ?? []).map((id) => clubById.get(id)).filter((c): c is WorldClub => c !== undefined);

  const compsOf = new Map<string, WorldCompetition[]>();
  for (const comp of world.competitions) {
    if (comp.countryId === null) continue;
    const list = compsOf.get(comp.countryId);
    if (list) list.push(comp);
    else compsOf.set(comp.countryId, [comp]);
  }
  const clubCount = new Map<string, number>();
  for (const club of world.clubs) if (club.countryId !== null) clubCount.set(club.countryId, (clubCount.get(club.countryId) ?? 0) + 1);

  const countries: ImportCountry[] = world.countries.map((c) => ({
    id: c.id,
    name: c.name,
    competitions: compsOf.get(c.id)?.length ?? 0,
    clubs: clubCount.get(c.id) ?? 0,
    nation: gameNation(ctx, c),
  }));

  const asked = countryId === null ? undefined : countries.find((c) => c.id === countryId);
  const country = asked ?? (countryId === null
    ? (countries.find((c) => (compsOf.get(c.id) ?? []).some((comp) => comp.kind === 'league')) ?? countries[0])
    : undefined);

  let page: ImportPage | null = null;
  if (country) {
    const comps = compsOf.get(country.id) ?? [];
    const competitions = comps.map((comp) => competitionRow(comp, clubsOf(comp), limits));
    // The store lists a country's men's leagues from the top down first, so the first is its top league.
    const openComp = comps.find((c) => c.id === competitionId) ?? comps[0];
    let open: ImportOpen | null = null;
    if (openComp) {
      const competition = competitions[comps.indexOf(openComp)]!;
      const places = new Map((lastTable(openComp)?.rows ?? []).map((r) => [r.clubId, r.position]));
      const own = made.get(openComp.id) ?? NONE_MADE;
      const clubs = clubsOf(openComp).map((club) => clubRow(ctx, club, places.get(club.id) ?? null, own));
      open = {
        competition,
        format: formatFacts(latestSeason(openComp)?.format ?? null),
        clubs,
        budget: budgetOf(ctx, competition, adds, limits, clubs.filter((c) => c.made !== null).length),
      };
    }
    page = { country, sources: [...new Set(comps.map((c) => c.source))].sort(), competitions, open };
  }

  return {
    countries,
    totals: {
      countries: world.countries.length,
      competitions: world.competitions.length,
      leagues: world.competitions.filter((c) => c.kind === 'league').length,
      clubs: world.clubs.length,
      counts: countMatches(world.clubs),
    },
    page,
  };
}
