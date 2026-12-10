/**
 * Making the clubs of an imported league that the game does not have (CLAUDE.md sections 4B
 * and 9). Samer decided (3 Dec 2026) that CompForge makes them through FET's tables: each
 * like a club of the game, with the real names of its squad list, player ids from 88151,
 * and generic faces. Its `assetid` is its own team id (Samer, 9 Dec 2026; until then the
 * like-club's, by his answer of 3 Dec).
 *
 * The engine knows the tables (`addClub`) and how a club of the world database becomes a
 * club spec (`clubFromWorld`). This file decides the rest, and all of it is Claude's:
 *
 *   - which club of the game a club is made like unless Samer picks another: the league's
 *     clubs in the order of the source's newest table are laid over the clubs of the league
 *     its row is made like, strongest first (`overallrating`), top on top and bottom on
 *     bottom;
 *   - its place in the table as the season starts: its place in that same table;
 *   - last season's place: its place in the final order of the newest finished season, when
 *     that season has one (a split season has: the championship group first, Samer, 4 Dec
 *     2026). It follows the source when the league is brought up to date on the Import screen.
 *     A club the source has no place for can take the place of a club that has left the
 *     league (Samer, 4 Dec 2026: the two Egyptian clubs that came out of a merger take the
 *     places of the clubs they came out of); which club that is, is picked by hand;
 *   - its rival: the club Samer picks for it. Until he does: the made club that picked it,
 *     else the made club that is made like its like-club's rival, when there is one;
 *   - its ids: the lowest free team ids from 20000 and player ids from 88151.
 *
 * A made club is kept whole with its design (`MadeClub`), so the project builds without the
 * world database. Pure: the world arrives as data, the game is the context every screen reads.
 */
import {
  ageOn, clubFromWorld, clubLeagueIds, clubSquad, columnIndex, fcNations, filledIn, FILLER_CLUB_SIZE, fillSquad, FIRST_NEW_PLAYER_ID, FIRST_NEW_TEAM_ID, freeIds, latestSeason,
  leagueRatings, mappedTeam, missingClubTables, modelPool, namesOfPlayers, plural, POSITION_NAMES, rateSquad, squadPlaces, toInt, usedPlayerIds, usedTeamIds,
  type ModelPool, type SquadPlace,
  type WorldClub, type WorldCompetition, type WorldData, type WorldSeason,
} from '@compforge/engine';
import { cached, type Ctx } from '../model/context.ts';
import { groupsInWords, lastTable } from '../model/import.ts';
import { leagueName, teamName, text } from '../model/names.ts';
import { madeClubsOf, updateDesign, type Design, type MadeClub, type ProjectState } from './design.ts';
import { fillerNamer, fillerNamesInUse } from './fillers.ts';
import { leagueIdOf } from './league.ts';
import type { Working } from './working.ts';

/** A club of the game a new club can be made like. */
export interface LikeChoice {
  id: number;
  name: string;
  /** `overallrating` of teams.txt, or null when the row has none. */
  overall: number | null;
}

/** A club of the league that is not in the game and has not been made. */
export interface ClubToMake {
  /** Its id in the world database. */
  id: string;
  name: string;
  /** Its place in the league's table as the season starts, from 1. */
  place: number;
  /** The club of the game it is made like unless another is picked. Null when there is nothing to make it like. */
  like: number | null;
  /** Players on its squad list. 0: the like-club's players stay, under their own names. */
  listed: number;
  /** What the source gives for it besides its name. */
  colors: boolean;
  founded: boolean;
}

/** Who says what a made club's rival is while nobody picks one. */
export type RivalBy =
  /** Another made club of the league has this club as the rival that was picked for it. */
  | 'named'
  /** It is the made club that is made like the like-club's rival. */
  | 'like'
  /** Nothing of its own league: the like-club's rival stays, a club of the league it was made like. */
  | 'like-club';

export interface RivalRow {
  id: number;
  name: string;
  by: RivalBy;
}

/** A club that finished last season in the league and is not in it now, with where it finished. */
export interface LeftClub {
  /** Its id in the world database. */
  id: string;
  name: string;
  place: number;
}

/** A club the design makes, as the screens show it. */
export interface MadeRow {
  /** Its id in the world database. */
  source: string;
  teamId: number;
  name: string;
  abbr3: string;
  /** The club of the game it is made like. */
  like: LikeChoice;
  /** Its players: how many come from the squad list, how many are fillers, and the rest are the like-club's under their own names. */
  players: number;
  listed: number;
  /** Made-up players where its list has nobody (Samer, 10 Dec 2026). */
  fillers: number;
  /** Where it finished last season as the project has it; null when the like-club's place stays. */
  lastPlace: number | null;
  /** The same as the world database has it today: its own place, or the place it takes. The two differ until the league is brought up to date. */
  lastInFile: number | null;
  /** The source has a place of its own for it. Without one it can take the place of a club that has left the league. */
  lastOwn: boolean;
  /** The club whose place of last season it takes, when one was picked for it and the pick counts. */
  lastFrom: LeftClub | null;
  /** The league its place of last season is in, by name, when that is another league of the project: it came up or went down. */
  lastLeague: string | null;
  /** Its rival as it is written into teams.txt: its own, or the like-club's when it has none. `picked`: it was picked by hand. */
  rival: { id: number; name: string; picked: boolean } | null;
  /** What its rival is while nobody picks one, and who says so. */
  unpicked: RivalRow | null;
  notes: string[];
  /** Why it is not written into the tables, or null. */
  error: string | null;
  /** The rating its players are rated for (PLAYERS.md §4.1); null while they are copies of the like-club's. */
  rating: number | null;
  /** True when Samer typed it. */
  ratingTyped: boolean;
  /** What the level gives it by its place in the order the clubs were made in; null without a level. */
  levelRating: number | null;
  /** Its overall in teams.txt as the project writes it: worked out from its eleven once its players are rated, else the like-club's. */
  overall: number | null;
}

export interface ClubsPlan {
  /** The design whose league the clubs are for. */
  design: string;
  leagueId: number;
  /** The league whose clubs they are made like, by name; null when it is not known. */
  likeLeague: { id: number; name: string } | null;
  /** Where the order of the clubs comes from: "the table of 2026/27 after 8 games", or the source's list. */
  order: string;
  /** The season last season's places are read from ("2025/26"), or null when the source has no one final order: a made club then keeps the like-club's place. */
  lastSeason: string | null;
  /** The groups that season ended in, in the order they are read ("Championship play-offs, then Relegation play-offs"); '' when one table has the order. */
  lastGroups: string;
  toMake: ClubToMake[];
  made: MadeRow[];
  /** The clubs a made club's rival can be picked from: the clubs of its league, by name. */
  rivalChoices: { id: number; name: string }[];
  /** The clubs whose place of last season can be taken, by place: each with the made club that has taken it, by its id in the world database. */
  lastFree: (LeftClub & { takenBy: string | null })[];
  /** Clubs somebody still has to look at: they can be made once it is said that they are not in the game. */
  toReview: number;
  /** The clubs of the like league, strongest first: what a club can be made like. */
  choices: LikeChoice[];
  /** The league of the game the made clubs are rated like (PLAYERS.md §4.1), and whether it was picked or is the league the row is made like. */
  level: (LevelChoice & { picked: boolean }) | null;
  /** The leagues it can be rated like, the weakest first. */
  levels: LevelChoice[];
  /** Made clubs whose players are not rated yet: copies of the like-club's, as every made club's were until 9 Dec 2026. */
  unrated: number;
  /** The game's name of the league's country, whose fillers' names and nationality the clubs get; null when it is not known. */
  country: string | null;
  /** Made clubs that still have players of the like-club under their own names, or fewer than 27 players (`needsFillers`). */
  toFill: number;
}

/**
 * True when a made club still has a player of the like-club under his own name, or fewer than 27 players: a club made
 * before fillers (Samer, 10 Dec 2026: "A button", `fillClubs`).
 */
export function needsFillers(club: MadeClub): boolean {
  const squad = Array.isArray(club.spec.squad) ? club.spec.squad : [];
  return squad.length < FILLER_CLUB_SIZE || squad.some((p) => p.name === undefined && !p.existing && !p.filler);
}

/** The nation of the country a design's league is played in, from the row CompForge writes for it (else the league of the game). */
function countryOf(ctx: Ctx, working: Pick<Working, 'leagues'>, design: string, leagueId: number): number | null {
  return working.leagues.find((l) => l.design === design)?.spec?.countryId ?? ctx.leagues.get(leagueId)?.countryId ?? null;
}

const byStrength = (a: LikeChoice, b: LikeChoice): number => (b.overall ?? -1) - (a.overall ?? -1) || a.id - b.id;

/** The clubs of a league of the game, strongest first. */
function clubsOfLeague(ctx: Ctx, leagueId: number, without: ReadonlySet<number>): LikeChoice[] {
  return (ctx.links.get(leagueId) ?? [])
    .filter((link) => !without.has(link.teamId))
    .map((link) => ({ id: link.teamId, name: teamName(ctx, link.teamId), overall: ctx.teams.get(link.teamId)?.overall ?? null }))
    .sort(byStrength);
}

/**
 * The clubs of a season from the top of the table down: the season's own table when it
 * lists every club once, else the order the source lists them in.
 */
export function strengthOrder(season: WorldSeason): { clubs: string[]; from: 'table' | 'list'; played: number | null } {
  const table = season.tables.find((t) => t.stage === '') ?? (season.tables.length === 1 ? season.tables[0] : undefined);
  if (table) {
    const rows = [...table.rows].sort((a, b) => a.position - b.position);
    const ids = rows.map((r) => r.clubId);
    if (ids.length === season.clubs.length && new Set(ids).size === ids.length && season.clubs.every((id) => ids.includes(id))) {
      const played = rows.map((r) => r.played).filter((n): n is number => n !== null);
      return { clubs: ids, from: 'table', played: played.length > 0 ? Math.max(...played) : null };
    }
  }
  return { clubs: [...season.clubs], from: 'list', played: null };
}

/** Place `i` of `n` clubs on a scale of `m`: the first on the first, the last on the last. */
function laidOver(i: number, n: number, m: number): number {
  return n <= 1 ? 0 : Math.round((i * (m - 1)) / (n - 1));
}

/** The imported league design a plan is about, with its competition in the world database. */
function importedLeague(state: ProjectState, world: WorldData, designId: string): { design: Design; comp: WorldCompetition; season: WorldSeason; leagueId: number } | null {
  const design = state.designs.find((d) => d.id === designId);
  if (!design?.imported) return null;
  const comp = world.competitions.find((c) => c.id === design.imported!.competition);
  const season = comp ? latestSeason(comp) : undefined;
  const leagueId = leagueIdOf(design);
  return comp && season && leagueId !== null ? { design, comp, season, leagueId } : null;
}

/** True for a club that is not in the game, by the matcher or by Samer's word: it can be made. */
function notInGame(ctx: Ctx, club: WorldClub): boolean {
  const team = mappedTeam(club);
  if (team !== null && ctx.teams.has(team)) return false;
  const status = club.match?.status;
  return status === 'none' || status === 'rejected';
}

/**
 * What can be made for an imported league and what has been made, or null when the design
 * is not an imported league of this world database. `ctx` and `working` are the working
 * data: the game with the project in it.
 */
export function planClubs(ctx: Ctx, state: ProjectState, world: WorldData, working: Pick<Working, 'leagues' | 'clubs'>, designId: string): ClubsPlan | null {
  const found = importedLeague(state, world, designId);
  if (!found) return null;
  const { design, comp, season, leagueId } = found;
  const byId = new Map(world.clubs.map((c) => [c.id, c]));
  const mine = design.clubs ?? [];
  const madeIds = new Set(mine.map((c) => c.source));
  const allMade = new Set(madeClubsOf(state).map((c) => c.spec.teamId));

  // The league its clubs are made like: the one its own row is made like, or, for a league the game has, itself.
  const row = working.leagues.find((l) => l.design === design.id);
  const likeLeagueId = row?.spec?.like ?? (ctx.leagues.has(leagueId) && !row ? leagueId : null);
  const choices = likeLeagueId === null ? [] : clubsOfLeague(ctx, likeLeagueId, allMade);

  const order = strengthOrder(season);
  const toMake: ClubToMake[] = [];
  let toReview = 0;
  order.clubs.forEach((id, i) => {
    const club = byId.get(id);
    if (!club || madeIds.has(id)) return;
    const team = mappedTeam(club);
    if (team !== null && ctx.teams.has(team)) return;
    if (!notInGame(ctx, club)) {
      toReview++;
      return;
    }
    toMake.push({
      id, name: club.name, place: i + 1,
      like: choices[laidOver(i, order.clubs.length, choices.length)]?.id ?? null,
      listed: club.squad.length, colors: club.colors.length > 0, founded: club.founded !== null,
    });
  });

  const built = new Map(working.clubs.filter((c) => c.design === design.id).map((c) => [c.source, c]));
  // A made club is named as it was made, whether or not the tables have it yet.
  const madeName = new Map(mine.map((c) => [c.spec.teamId, c.names.full]));
  const nameOf = (team: number): string => madeName.get(team) ?? teamName(ctx, team);
  const rule = rivalRule(ctx, mine);
  const likeRival = rivals(ctx);
  const lastOf = lastOfMade(ctx, world, comp, mine, { state, design: design.id });
  const figures = levelFigures(ctx, working, design);
  const made: MadeRow[] = mine.map((club, at) => {
    const squad = Array.isArray(club.spec.squad) ? club.spec.squad : [];
    // The like-club's own rival: what teams.txt keeps when the club has none of its own.
    const kept = likeRival.get(club.spec.like);
    const likes = kept !== undefined && ctx.teams.has(kept) ? kept : undefined;
    const without = rule.get(club.source)?.rule;
    const written = club.spec.rival ?? likes;
    return {
      source: club.source, teamId: club.spec.teamId, name: club.names.full, abbr3: club.names.abbr3,
      like: { id: club.spec.like, name: teamName(ctx, club.spec.like), overall: ctx.teams.get(club.spec.like)?.overall ?? null },
      players: squad.length, listed: squad.filter((p) => p.name !== undefined && !p.filler).length, fillers: squad.filter((p) => p.filler).length,
      lastPlace: club.spec.lastPosition ?? null,
      lastInFile: lastOf.place.get(club.source) ?? null,
      lastOwn: lastOf.own.has(club.source),
      lastFrom: lastOf.from.get(club.source) ?? null,
      lastLeague: state.designs.find((d) => d.id === (club.lastIn ?? lastOf.in.get(club.source)))?.name ?? null,
      rival: written === undefined ? null : { id: written, name: nameOf(written), picked: club.rival !== undefined && club.rival === club.spec.rival },
      unpicked: without ? { id: without.team, name: nameOf(without.team), by: without.by } : likes === undefined ? null : { id: likes, name: nameOf(likes), by: 'like-club' },
      notes: club.notes, error: built.get(club.source)?.error ?? null,
      rating: club.rating ?? null, ratingTyped: club.ratingTyped === true, levelRating: figures[at] ?? null,
      overall: ctx.teams.get(club.spec.teamId)?.overall ?? null,
    };
  });

  // A rival is picked among the clubs of the league: the ones CompForge makes, and the clubs of the game that play in it.
  const inLeague = new Map<number, string>(mine.map((c) => [c.spec.teamId, c.names.full]));
  for (const link of ctx.links.get(leagueId) ?? []) if (!inLeague.has(link.teamId)) inLeague.set(link.teamId, teamName(ctx, link.teamId));
  const rivalChoices = [...inLeague].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id - b.id);

  const last = lastTable(comp);
  const levels = levelChoices(ctx, working);
  const levelNow = levelOf(ctx, working, design);
  const country = countryOf(ctx, working, design.id, leagueId);
  return {
    design: design.id, leagueId,
    likeLeague: likeLeagueId === null ? null : { id: likeLeagueId, name: leagueName(ctx, likeLeagueId) },
    order: order.from === 'table'
      ? `the table of ${season.label}${season.finished || order.played === null ? '' : ` after ${order.played} ${order.played === 1 ? 'game' : 'games'}`}`
      : `the order the source lists them in for ${season.label}`,
    lastSeason: last?.season.label ?? null,
    lastGroups: last ? groupsInWords(last.groups) : '',
    toMake, made, rivalChoices, lastFree: lastOf.free, toReview, choices,
    level: levelNow === null ? null : { ...(levels.find((l) => l.id === levelNow) ?? { id: levelNow, name: leagueName(ctx, levelNow), ratings: [] }), picked: design.level === levelNow },
    levels, unrated: mine.filter((c) => !isRated(c)).length,
    country: country === null ? null : ctx.nations.get(country)?.name ?? null, toFill: mine.filter(needsFillers).length,
  };
}

/** team id -> its rival, from teams.txt. */
function rivals(ctx: Ctx): Map<number, number> {
  return cached(ctx, 'clubs:rivals', () => {
    const out = new Map<number, number>();
    const teams = ctx.db.tables.get('teams');
    if (!teams) return out;
    const [id, rival] = [columnIndex(teams, 'teamid'), columnIndex(teams, 'rivalteam')];
    if (id === -1 || rival === -1) return out;
    for (const r of teams.rows) out.set(toInt(r[id]), toInt(r[rival]));
    return out;
  });
}

const NO_TEAMS: ReadonlySet<number> = new Set();

/** What decides a made club's rival: the club Samer picked for it, and what it is without a pick. */
interface RivalRule {
  /** The pick, when it names a club that is there. */
  pick: number | undefined;
  /** Without a pick: the made club that picked it, else the made club made like its like-club's rival. */
  rule: { team: number; by: 'named' | 'like' } | undefined;
}

/**
 * The rival of every made club of a league, by its id in the world database. All of it is
 * Claude's (Samer asked for real rivals on 4 Dec 2026; the source names none, so he picks):
 *
 *  1. the club that was picked for it (`MadeClub.rival`), when that club is there: another
 *     club CompForge makes for the league, or a club of the game;
 *  2. else the first made club of the league that has this club as its picked rival: a
 *     rivalry goes both ways until somebody says otherwise;
 *  3. else the made club that is made like its like-club's rival (the first one, when two are);
 *  4. else nothing of its own: the like-club's rival stays, a club of the league it was made like.
 *
 * `gone` are clubs that are being taken out: a pick that names one of them is no pick.
 */
function rivalRule(ctx: Ctx, clubs: readonly MadeClub[], gone: ReadonlySet<number> = NO_TEAMS): Map<string, RivalRule> {
  const rivalOf = rivals(ctx);
  const here = new Set(clubs.map((c) => c.spec.teamId));
  const picks = new Map<string, number>();
  const namedBy = new Map<number, number>();
  const madeLike = new Map<number, number>();
  for (const club of clubs) {
    if (!madeLike.has(club.spec.like)) madeLike.set(club.spec.like, club.spec.teamId);
    const pick = club.rival;
    if (pick === undefined || pick === club.spec.teamId || gone.has(pick) || !(here.has(pick) || ctx.teams.has(pick))) continue;
    picks.set(club.source, pick);
    if (here.has(pick) && !namedBy.has(pick)) namedBy.set(pick, club.spec.teamId);
  }
  const out = new Map<string, RivalRule>();
  for (const club of clubs) {
    const named = namedBy.get(club.spec.teamId);
    const partner = madeLike.get(rivalOf.get(club.spec.like) ?? NaN);
    out.set(club.source, {
      pick: picks.get(club.source),
      rule: named !== undefined
        ? { team: named, by: 'named' }
        : partner !== undefined && partner !== club.spec.teamId ? { team: partner, by: 'like' } : undefined,
    });
  }
  return out;
}

/**
 * Every made club of a league with its rival written into its spec (`rivalRule`). A club
 * with no rival of its own league has none in its spec, so the like-club's stays. A pick
 * that names a club that is not there any more is dropped.
 */
export function withRivals(ctx: Ctx, clubs: readonly MadeClub[], gone: ReadonlySet<number> = NO_TEAMS): MadeClub[] {
  const rule = rivalRule(ctx, clubs, gone);
  return clubs.map((club) => {
    const { pick, rule: without } = rule.get(club.source)!;
    const rival = pick ?? without?.team;
    const { source, spec: was, rival: _picked, ...rest } = club;
    const { rival: _was, ...spec } = was;
    return { source, spec: rival !== undefined ? { ...spec, rival } : spec, ...(pick !== undefined ? { rival: pick } : {}), ...rest };
  });
}

/**
 * Pick the rival of a made club, or take the pick back (`null`): its rival is then what the
 * rule gives it. The rival is a team id: a club CompForge makes for the same league, or a
 * club of the game. A pick that names the club itself or a club that is not there is no pick.
 */
export function setRival(ctx: Ctx, state: ProjectState, designId: string, source: string, rival: number | null): ProjectState {
  return updateDesign(state, designId, (d) => {
    const clubs = d.clubs ?? [];
    if (!clubs.some((c) => c.source === source)) return d;
    const next = clubs.map((club) => {
      if (club.source !== source) return club;
      const { rival: _was, ...rest } = club;
      return rival === null ? rest : { ...rest, rival };
    });
    return { ...d, clubs: withRivals(ctx, next) } as Design;
  });
}

/** Where the made clubs of a league finished last season, as the world database has it today. */
export interface LastOfMade {
  /** A made club's place of last season, by its id in the world database: its own, or the one it takes. A club with none is not in it. */
  place: Map<string, number>;
  /** The made clubs the source has a place of their own for. */
  own: Set<string>;
  /** A made club -> the club whose place it takes, for the picks that count. */
  from: Map<string, LeftClub>;
  /** A club that has left the league -> `teamid` of the made club that takes its place. */
  takers: Map<string, number>;
  /** The clubs whose place can be taken, by place, each with the made club that has taken it. */
  free: (LeftClub & { takenBy: string | null })[];
  /** A made club whose place is its place in another league of the project -> the design of that league: it came up or went down. */
  in: Map<string, string>;
}

/** Where to look for a made club that did not finish last season in its own league: the other imported leagues of the project. */
export interface Elsewhere {
  state: ProjectState;
  /** The design the clubs are made for, when the league is in the project already. */
  design: string | undefined;
}

/** The final orders of the other imported leagues of a project: design -> club -> place. Only seasons of the year `year`, when one is given. */
function otherTables(world: WorldData, elsewhere: Elsewhere | undefined, year: number | null): { design: string; place: Map<string, number> }[] {
  const out: { design: string; place: Map<string, number> }[] = [];
  for (const d of elsewhere?.state.designs ?? []) {
    if (d.id === elsewhere!.design || d.kind !== 'league' || !d.imported) continue;
    const other = world.competitions.find((c) => c.id === d.imported!.competition);
    const table = other ? lastTable(other) : null;
    if (!table || (year !== null && table.season.season !== year)) continue;
    out.push({ design: d.id, place: new Map(table.rows.map((r) => [r.clubId, r.position])) });
  }
  return out;
}

/**
 * Last season's place of every made club of a league. Samer decided on 4 Dec 2026 that the
 * two Egyptian clubs that came out of a merger take the places of the clubs they came out
 * of. The source does not say which club came out of which, so that is picked by hand
 * (`MadeClub.lastAs`), and the rest of the rule is Claude's:
 *
 *  1. a club that is in the final order of the newest finished season has its place there,
 *     whatever was picked for it;
 *  2. else the place of the club that was picked for it, when that place is free to take:
 *     the club finished that season in the league, is not in the league now, is not in the
 *     game and is not a club CompForge makes, and no made club before this one took it;
 *  3. else, with `elsewhere`, its place in the final order of another imported league of the
 *     project, of the same season: it came up or went down, and stock has such a club with the
 *     league it came from and its place there (M5d);
 *  4. else none: the like-club's place stays.
 */
export function lastOfMade(ctx: Ctx, world: WorldData, comp: WorldCompetition, clubs: readonly MadeClub[], elsewhere?: Elsewhere): LastOfMade {
  const own = lastTable(comp);
  const others = otherTables(world, elsewhere, own?.season.season ?? null);
  const rows = [...(own?.rows ?? [])].sort((a, b) => a.position - b.position);
  const placeOf = new Map(rows.map((r) => [r.clubId, r.position]));
  const now = new Set(latestSeason(comp)?.clubs ?? []);
  const madeHere = new Set(clubs.map((c) => c.source));
  const byId = new Map(world.clubs.map((c) => [c.id, c]));
  const left: LeftClub[] = [];
  for (const row of rows) {
    const club = byId.get(row.clubId);
    if (!club || now.has(club.id) || madeHere.has(club.id)) continue;
    const team = mappedTeam(club);
    if (team !== null && ctx.teams.has(team)) continue;
    left.push({ id: club.id, name: club.name, place: row.position });
  }
  const leftById = new Map(left.map((l) => [l.id, l]));

  const out: LastOfMade = { place: new Map(), own: new Set(), from: new Map(), takers: new Map(), free: [], in: new Map() };
  for (const club of clubs) {
    const mine = placeOf.get(club.source);
    if (mine !== undefined) {
      out.place.set(club.source, mine);
      out.own.add(club.source);
      continue;
    }
    const from = club.lastAs === undefined ? undefined : leftById.get(club.lastAs);
    if (from !== undefined && !out.takers.has(from.id)) {
      out.place.set(club.source, from.place);
      out.from.set(club.source, from);
      out.takers.set(from.id, club.spec.teamId);
      continue;
    }
    const other = others.find((o) => o.place.has(club.source));
    if (other) {
      out.place.set(club.source, other.place.get(club.source)!);
      out.in.set(club.source, other.design);
    }
  }
  const takenBy = new Map([...out.from].map(([source, from]) => [from.id, source]));
  out.free = left.map((l) => ({ ...l, takenBy: takenBy.get(l.id) ?? null }));
  return out;
}

/** A made club with its keys in the order the project file has them. */
export function inOrder(club: MadeClub): MadeClub {
  const { source, spec, rival, lastAs, lastIn, kitMaker, sponsor, rating, ratingTyped, names, notes } = club;
  return {
    source, spec, ...(rival !== undefined ? { rival } : {}), ...(lastAs !== undefined ? { lastAs } : {}), ...(lastIn !== undefined ? { lastIn } : {}),
    ...(kitMaker !== undefined ? { kitMaker } : {}), ...(sponsor !== undefined ? { sponsor } : {}),
    ...(rating !== undefined ? { rating, ...(ratingTyped ? { ratingTyped } : {}) } : {}), names, notes,
  };
}

/** A made club with whose place of last season it takes set, or taken away. */
function withLastAs(club: MadeClub, from: string | null): MadeClub {
  const { lastAs: _was, ...rest } = club;
  return inOrder(from !== null ? { ...rest, lastAs: from } : rest);
}

/**
 * Say whose place of last season a made club takes, or take that back (`null`). Only this
 * club changes: its place of last season, and the league's kept place when it is one. A
 * pick that cannot count changes nothing: the club has a place of its own, the place is not
 * free to take (`lastOfMade`), or another made club has taken it.
 */
export function setLastAs(ctx: Ctx, state: ProjectState, world: WorldData, designId: string, source: string, from: string | null): ProjectState {
  const found = importedLeague(state, world, designId);
  if (!found) return state;
  return updateDesign(state, designId, (d) => {
    const clubs = d.clubs ?? [];
    const club = clubs.find((c) => c.source === source);
    if (!club || (from === null && club.lastAs === undefined)) return d;
    // A place another made club has taken stays that club's, wherever the two stand in the list.
    const elsewhere = { state, design: designId };
    if (from !== null && lastOfMade(ctx, world, found.comp, clubs, elsewhere).free.some((f) => f.id === from && f.takenBy !== null && f.takenBy !== source)) return d;
    const picked = clubs.map((c) => (c === club ? withLastAs(c, from) : c));
    const now = lastOfMade(ctx, world, found.comp, picked, elsewhere);
    if (from !== null && now.from.get(source)?.id !== from) return d;
    const placed = withLastPlace(withLastAs(club, from), now.place.get(source) ?? null, now.in.get(source));
    const next = { ...d, clubs: picked.map((c) => (c.source === source ? placed : c)) } as Design;
    return seated(unseated(next, new Set([club.spec.teamId])), [placed]);
  });
}

/**
 * A made club with another place of last season: `null` when the source has none for it, so
 * the like-club's place stays. Only place 1 makes it last season's champion. It is the shape
 * `makeClubs` gives a club, so a club that is brought up to date is as if it were made today.
 * Its ids, its players and its names are not touched. `lastIn` is the design of the league the
 * place is in, when that is another league of the project than its own.
 */
export function withLastPlace(club: MadeClub, place: number | null, lastIn?: string): MadeClub {
  const { teamId, like, name, leagueId, tablePosition, lastPosition: _was, champion: _champion, ...rest } = club.spec;
  const { lastIn: _in, ...others } = club;
  return inOrder({
    ...others,
    ...(place !== null && lastIn !== undefined ? { lastIn } : {}),
    spec: { teamId, like, name, leagueId, tablePosition, ...(place !== null ? { lastPosition: place } : {}), ...(place === 1 ? { champion: true } : {}), ...rest },
  });
}

/** True when a made club has that place of last season (`null`: none of its own), in that league (`lastIn`; left out: its own). */
export function hasLastPlace(club: MadeClub, place: number | null, lastIn?: string): boolean {
  return (club.spec.lastPosition ?? null) === place && (club.spec.champion === true) === (place === 1)
    && (club.lastIn ?? null) === (place !== null ? lastIn ?? null : null);
}

/**
 * Last season's kept places of a league design with made clubs in them: a club that finished
 * in a kept place takes it, when nobody has it. It is the rule the import reads those places
 * by (`project/import.ts`), so a design that makes its clubs needs no bringing up to date.
 */
function seated(design: Design, clubs: readonly MadeClub[]): Design {
  if (design.kind !== 'league' || !design.options.lastSeason) return design;
  const places = [...design.options.lastSeason];
  for (const club of clubs) {
    const at = (club.spec.lastPosition ?? 0) - 1;
    if (at >= 0 && at < places.length && places[at] === -1 && !places.includes(club.spec.teamId)) places[at] = club.spec.teamId;
  }
  return { ...design, options: { ...design.options, lastSeason: places } };
}

/** The same places with clubs taken out again: their places are empty, as for any club that is not in the game. */
function unseated(design: Design, teams: ReadonlySet<number>): Design {
  if (design.kind !== 'league' || !design.options.lastSeason) return design;
  return { ...design, options: { ...design.options, lastSeason: design.options.lastSeason.map((team) => (teams.has(team) ? -1 : team)) } };
}

export type MakeResult =
  | {
    ok: true; state: ProjectState; made: number; failed: { name: string; why: string }[];
    /** Why the clubs that were made are not rated (their players are then copies of the like-club's), when they are not. */
    unrated?: string;
    /** Fillers the clubs that were made got: made-up players where their lists have nobody, and up to 27 players. */
    fillers: number;
  }
  | { ok: false; why: string };

/**
 * Make clubs for an imported league: every club of `planClubs(...).toMake`, or only those
 * `only` names. `likes` says which club of the game a club is made like where the default
 * is not wanted. Needs the tables a club has rows in (the squads); says so when they are
 * not loaded. A club that cannot be made is left out and named with why.
 */
export function makeClubs(
  ctx: Ctx, state: ProjectState, world: WorldData, working: Pick<Working, 'leagues' | 'clubs'>, designId: string,
  likes: ReadonlyMap<string, number> = new Map(), only?: ReadonlySet<string>,
): MakeResult {
  const found = importedLeague(state, world, designId);
  const plan = planClubs(ctx, state, world, working, designId);
  if (!found || !plan) return { ok: false, why: 'This competition was not imported from the world database, so there are no clubs to make for it.' };
  const missing = missingClubTables(ctx.db);
  if (missing.length > 0) {
    return { ok: false, why: `A club has rows in the squad tables, and ${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not read yet.` };
  }
  const rows = plan.toMake.filter((row) => only === undefined || only.has(row.id));
  if (rows.length === 0) return { ok: false, why: 'There is no club to make.' };

  const { design, comp, leagueId } = found;
  const byId = new Map(world.clubs.map((c) => [c.id, c]));
  const already = madeClubsOf(state);

  // Ids nothing uses: in the tables as they are with the project in them, in compdata, and in the clubs the project makes.
  const usedTeams = usedTeamIds(ctx.db, ctx.model);
  for (const club of already) usedTeams.add(club.spec.teamId);
  const teamIds = freeIds(usedTeams, FIRST_NEW_TEAM_ID, rows.length);
  const usedPlayers = usedPlayerIds(ctx.db);
  for (const club of already) for (const p of Array.isArray(club.spec.squad) ? club.spec.squad : []) usedPlayers.add(p.playerId);
  let nextPlayer = FIRST_NEW_PLAYER_ID;
  const nextPlayerId = (): number => {
    while (usedPlayers.has(nextPlayer)) nextPlayer++;
    usedPlayers.add(nextPlayer);
    return nextPlayer;
  };

  // The three letters of the clubs the league has now: no two clubs of a stock league share them.
  const taken = new Set<string>();
  for (const link of ctx.links.get(leagueId) ?? []) {
    const abbr = text(ctx, `TeamName_Abbr3_${link.teamId}`);
    if (abbr) taken.add(abbr);
  }
  for (const club of design.clubs ?? []) taken.add(club.names.abbr3);

  const last = new Map((lastTable(comp)?.rows ?? []).map((r) => [r.clubId, r.position]));
  const others = otherTables(world, { state, design: design.id }, lastTable(comp)?.season.season ?? null);
  const nations = fcNations(ctx.db);
  // Fillers where a list has nobody, up to 27 players, of the league's country (Samer, 10 Dec 2026).
  const country = countryOf(ctx, working, design.id, leagueId);
  const fillers = country === null ? undefined : { size: FILLER_CLUB_SIZE, nationality: country, name: fillerNamer(ctx, world, country, fillerNamesInUse(state)) };
  const made: MadeClub[] = [];
  const failed: { name: string; why: string }[] = [];
  let filled = 0;
  for (const row of rows) {
    const club = byId.get(row.id);
    const like = likes.get(row.id) ?? row.like;
    if (!club || like === null) {
      failed.push({ name: row.name, why: 'there is no club of the game to make it like' });
      continue;
    }
    // Its place of last season: in this league, or in another league of the project it came from.
    const other = last.has(row.id) ? undefined : others.find((o) => o.place.has(row.id));
    const lastPosition = last.get(row.id) ?? other?.place.get(row.id);
    try {
      // The next id goes to the next club that is made, so a club that cannot be made leaves no gap.
      const draft = clubFromWorld(ctx.db, club, {
        teamId: teamIds[made.length]!, like, leagueId, tablePosition: row.place, nextPlayerId, takenAbbr3: taken, nations,
        ...(lastPosition !== undefined ? { lastPosition, champion: lastPosition === 1 } : {}),
        ...(fillers ? { fillers } : {}),
      });
      taken.add(draft.names.abbr3);
      filled += draft.fillers;
      made.push(inOrder({
        source: row.id, spec: draft.spec, ...(other ? { lastIn: other.design } : {}),
        // Who makes its kit and whose name is on its shirt, when the source says: kept so that an update can say what changed.
        ...(club.kitMaker !== null ? { kitMaker: club.kitMaker } : {}), ...(club.sponsor !== null ? { sponsor: club.sponsor } : {}),
        names: draft.names, notes: draft.notes,
      }));
    } catch (e) {
      failed.push({ name: row.name, why: e instanceof Error ? e.message : String(e) });
    }
  }
  if (made.length === 0) return { ok: false, why: failed.map((f) => `${f.name}: ${f.why}`).join(' ') };

  const madeNow = new Set(made.map((c) => c.source));
  const next = updateDesign(state, design.id, (d) => seated({
    ...d,
    clubs: withRivals(ctx, [...(d.clubs ?? []), ...made]),
    // They are no longer left out, so the note of the import does not list them.
    ...(d.imported ? { imported: { ...d.imported, flagged: d.imported.flagged.filter((f) => !madeNow.has(f.id)) } } : {}),
  } as Design, made));
  // Their players are rated like the level at once (PLAYERS.md §4). The clubs made before keep theirs.
  const rated = rateClubs(ctx, next, working, design.id, madeNow);
  if (!rated.ok) return { ok: true, state: next, made: made.length, failed, unrated: rated.why, fillers: filled };
  return { ok: true, state: rated.state, made: made.length, failed, fillers: filled };
}

export type FillResult =
  | { ok: true; state: ProjectState; clubs: number; renamed: number; added: number; failed: string[]; unrated?: string }
  | { ok: false; why: string };

/** A made club's notes, with what said its players stood under the like-club's names taken out (they are fillers now). */
const notesWithout = (notes: readonly string[]): string[] => notes.filter((n) => !/under (his|their) own names?/.test(n));

/**
 * Give fillers to made clubs that were made before them (Samer, 10 Dec 2026: "A button"): every club `only` names (all
 * that need them, left out) that has a player of the like-club under his own name, or fewer than 27 players (`fillSquad`).
 * Such a player is a filler now, with the same id, number, place, rating and model player, and a name and the country
 * of the league; a squad below 27 gets more fillers, which are rated like the club's other players (`rateClubs`) when
 * its players are rated. Nothing else of a club changes. Needs the squads.
 */
export function fillClubs(ctx: Ctx, state: ProjectState, world: WorldData, working: Pick<Working, 'leagues'>, designId: string, only?: ReadonlySet<string>): FillResult {
  const design = state.designs.find((d) => d.id === designId);
  const clubs = design?.clubs ?? [];
  const todo = new Set(clubs.filter((c) => (only === undefined || only.has(c.source)) && needsFillers(c)).map((c) => c.source));
  if (!design || todo.size === 0) return { ok: false, why: 'Every club made here has its fillers already.' };
  const missing = missingClubTables(ctx.db);
  if (missing.length > 0) {
    return { ok: false, why: `Fillers are laid over the squad tables, and ${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not read yet.` };
  }
  const leagueId = leagueIdOf(design);
  const country = leagueId === null ? null : countryOf(ctx, working, design.id, leagueId);
  if (country === null) return { ok: false, why: 'The country of this league is not known, so its fillers would have no country.' };

  // Ids nothing uses: in the tables as they are with the project in them, and in what the project makes.
  const usedPlayers = usedPlayerIds(ctx.db);
  for (const club of madeClubsOf(state)) for (const p of Array.isArray(club.spec.squad) ? club.spec.squad : []) usedPlayers.add(p.playerId);
  for (const team of state.nationalTeams ?? []) for (const p of Array.isArray(team.spec.squad) ? team.spec.squad : []) usedPlayers.add(p.playerId);
  let nextPlayer = FIRST_NEW_PLAYER_ID;
  const nextPlayerId = (): number => {
    while (usedPlayers.has(nextPlayer)) nextPlayer++;
    usedPlayers.add(nextPlayer);
    return nextPlayer;
  };
  const name = fillerNamer(ctx, world, country, fillerNamesInUse(state));
  // Model players other made players have, project-wide: nobody gets one of them.
  const owner = new Map<number, number>();
  for (const club of madeClubsOf(state)) for (const p of Array.isArray(club.spec.squad) ? club.spec.squad : []) if (p.model !== undefined) owner.set(p.model, club.spec.teamId);
  for (const team of state.nationalTeams ?? []) for (const p of Array.isArray(team.spec.squad) ? team.spec.squad : []) if (p.model !== undefined) owner.set(p.model, team.spec.teamId);
  let pool: ModelPool | null = null;
  let renamed = 0;
  let added = 0;
  const failed: string[] = [];
  const unrated: string[] = [];
  const next = clubs.map((club) => {
    if (!todo.has(club.source)) return club;
    try {
      const done = fillSquad(clubSquad(ctx.db, club.spec.like), club.spec.squad, { size: FILLER_CLUB_SIZE, name, nationality: country, nextPlayerId });
      let squad = done.squad;
      // A club whose players are rated: its new fillers get model players for the rating it has, and its other players keep theirs.
      if (club.rating !== undefined && squad.some((p) => !p.existing && p.model === undefined)) {
        try {
          pool ??= modelPool(ctx.db, madeTeams(state));
          const used = new Set([...owner].filter(([, team]) => team !== club.spec.teamId).map(([model]) => model));
          squad = rateSquad(ctx.db, { like: club.spec.like, squad }, club.rating, { pool, used }).squad;
          for (const p of squad) if (p.model !== undefined) owner.set(p.model, club.spec.teamId);
        } catch (e) {
          unrated.push(`${club.names.full}: ${e instanceof Error ? e.message.replace(/^rateSquad: /, '') : String(e)}`);
        }
      }
      renamed += done.renamed;
      added += done.added;
      const said = [
        done.renamed > 0 ? `${plural(done.renamed, 'player')} who stood under the like-club's names ${done.renamed === 1 ? 'is a filler' : 'are fillers'} now, with the same places, numbers and ratings` : '',
        done.added > 0 ? `${plural(done.added, 'more filler')} fill${done.added === 1 ? 's' : ''} the squad up to ${FILLER_CLUB_SIZE}` : '',
      ].filter((s) => s !== '');
      const notes = said.length === 0 ? club.notes : [...notesWithout(club.notes), `Fillers, made-up players: ${said.join(', and ')}.`];
      return inOrder({ ...club, spec: { ...club.spec, squad }, notes });
    } catch (e) {
      failed.push(`${club.names.full}: ${e instanceof Error ? e.message : String(e)}`);
      return club;
    }
  });
  if (renamed + added === 0) return { ok: false, why: failed.length > 0 ? failed.join(' ') : 'Every club made here has its fillers already.' };
  const filled = updateDesign(state, designId, (d) => ({ ...d, clubs: next }) as Design);
  return { ok: true, state: filled, clubs: todo.size - failed.length, renamed, added, failed, ...(unrated.length > 0 ? { unrated: unrated.join(' ') } : {}) };
}

/**
 * Take made clubs out of a design again: the ones `sources` names, or all of them. They are
 * flagged as not in the game again, which is what they are, a place of last season that one
 * of them had is empty again, and nobody has one of them as a rival.
 */
export function unmakeClubs(ctx: Ctx, state: ProjectState, designId: string, sources?: ReadonlySet<string>): ProjectState {
  return updateDesign(state, designId, (d) => {
    const out = (d.clubs ?? []).filter((c) => sources === undefined || sources.has(c.source));
    if (out.length === 0) return d;
    const kept = withRivals(ctx, (d.clubs ?? []).filter((c) => !out.includes(c)), new Set(out.map((c) => c.spec.teamId)));
    const { clubs: _clubs, ...rest } = d;
    const flagged = d.imported
      ? [...d.imported.flagged, ...out.filter((c) => !d.imported!.flagged.some((f) => f.id === c.source)).map((c) => ({ id: c.source, name: c.names.full, why: 'missing' as const }))]
      : [];
    return unseated({
      ...rest,
      ...(kept.length > 0 ? { clubs: kept } : {}),
      ...(d.imported ? { imported: { ...d.imported, flagged } } : {}),
    } as Design, new Set(out.map((c) => c.spec.teamId)));
  });
}

// ---- How good a made league, its clubs and their players are (PLAYERS.md §4) ----

/** A league of the game a made league can be rated like, with its clubs' ratings, strongest first. */
export interface LevelChoice {
  id: number;
  name: string;
  ratings: number[];
}

/**
 * The leagues of the game a made league can be rated like: the men's club leagues (PLAYERS.md
 * §3.5), but for the leagues this project writes, by how strong their clubs are, the weakest first.
 */
export function levelChoices(ctx: Ctx, working: Pick<Working, 'leagues'>): LevelChoice[] {
  return cached(ctx, 'clubs:levels', () => {
    const written = new Set(working.leagues.map((l) => l.leagueId));
    const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
    return clubLeagueIds(ctx.db)
      .filter((id) => !written.has(id))
      .map((id) => ({ id, name: leagueName(ctx, id), ratings: leagueRatings(ctx.db, id) }))
      .filter((l) => l.ratings.length >= 2)
      .sort((a, b) => mean(a.ratings) - mean(b.ratings) || a.id - b.id);
  });
}

/**
 * The league a design's made clubs are rated like: the one picked for it, else the league its
 * own row is made like (Egypt: the Saudi Pro League, Samer, 9 Dec 2026). Null when neither is a
 * league of the game with clubs.
 */
export function levelOf(ctx: Ctx, working: Pick<Working, 'leagues'>, design: Design): number | null {
  const choices = new Set(levelChoices(ctx, working).map((l) => l.id));
  if (design.level !== undefined && choices.has(design.level)) return design.level;
  const like = working.leagues.find((l) => l.design === design.id)?.spec?.like;
  return like !== undefined && choices.has(like) ? like : null;
}

/**
 * What the level gives each made club of a design (PLAYERS.md §4.1): the level's team ratings,
 * strongest first, in the order the clubs were made in, filled in evenly when the two leagues
 * have another number of clubs. Empty when the design has no level.
 */
export function levelFigures(ctx: Ctx, working: Pick<Working, 'leagues'>, design: Design): number[] {
  const level = levelOf(ctx, working, design);
  return level === null ? [] : filledIn(leagueRatings(ctx.db, level), (design.clubs ?? []).length);
}


/** True when every player of a made club is rated, for the rating the club has. */
export function isRated(club: MadeClub): boolean {
  const squad = Array.isArray(club.spec.squad) ? club.spec.squad : [];
  return club.rating !== undefined && squad.length > 0 && squad.every((p) => p.model !== undefined && p.rating !== undefined);
}

export type RateResult = { ok: true; state: ProjectState; rated: number } | { ok: false; why: string };

/** The teams of the clubs a project makes: their players are no model players. */
function madeTeams(state: ProjectState): Set<number> {
  return new Set(madeClubsOf(state).map((c) => c.spec.teamId));
}

/**
 * Rate made clubs of a design (PLAYERS.md §4): every club `only` names (all of them, left out)
 * gets the rating it is to have, and its players targets and model players for it (`rateSquad`).
 * That is the rating Samer typed for it, else what the level gives its place; `typed` types one
 * (a number) or takes it back (null). A model player is never one another made player of the
 * project has. A club that is rated for its rating already keeps its players as they are, model
 * players and all. Needs the squads.
 */
export function rateClubs(
  ctx: Ctx, state: ProjectState, working: Pick<Working, 'leagues'>, designId: string, only?: ReadonlySet<string>, typed: ReadonlyMap<string, number | null> = new Map(),
): RateResult {
  const design = state.designs.find((d) => d.id === designId);
  const clubs = design?.clubs ?? [];
  if (!design || clubs.length === 0) return { ok: false, why: 'This design makes no clubs.' };
  const missing = missingClubTables(ctx.db);
  if (missing.length > 0) {
    return { ok: false, why: `Rating players reads the squad tables, and ${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not read yet.` };
  }
  const figures = levelFigures(ctx, working, design);
  let pool: ModelPool | null = null;
  // Who has which model player now, project-wide: a club's own are free for itself.
  const owner = new Map<number, number>();
  for (const club of madeClubsOf(state)) for (const p of Array.isArray(club.spec.squad) ? club.spec.squad : []) if (p.model !== undefined) owner.set(p.model, club.spec.teamId);
  let rated = 0;
  const failed: string[] = [];
  let changed = false;
  const next = clubs.map((club, i) => {
    if (only !== undefined && !only.has(club.source)) return club;
    const typedNow = typed.has(club.source) ? typed.get(club.source)! : club.ratingTyped && club.rating !== undefined ? club.rating : null;
    const want = typedNow ?? figures[i] ?? null;
    if (want === null) {
      failed.push(`${club.names.full}: there is no league of the game to rate it like`);
      return club;
    }
    const { rating: _rating, ratingTyped: _typed, ...rest } = club;
    const flag = typedNow !== null ? { ratingTyped: true as const } : {};
    if (club.rating === want && isRated(club)) {
      if ((club.ratingTyped === true) === (typedNow !== null)) return club;
      changed = true;
      return inOrder({ ...rest, rating: want, ...flag });
    }
    try {
      pool ??= modelPool(ctx.db, madeTeams(state));
      const used = new Set([...owner].filter(([, team]) => team !== club.spec.teamId).map(([model]) => model));
      const done = rateSquad(ctx.db, club.spec, want, { pool, used });
      for (const [model, team] of [...owner]) if (team === club.spec.teamId) owner.delete(model);
      for (const p of done.squad) if (p.model !== undefined) owner.set(p.model, club.spec.teamId);
      rated++;
      changed = true;
      return inOrder({ ...rest, spec: { ...club.spec, squad: done.squad }, rating: want, ...flag });
    } catch (e) {
      failed.push(`${club.names.full}: ${e instanceof Error ? e.message.replace(/^rateSquad: /, '') : String(e)}`);
      return club;
    }
  });
  if (!changed && failed.length > 0) return { ok: false, why: failed.join(' ') };
  return { ok: true, state: changed ? updateDesign(state, designId, (d) => ({ ...d, clubs: next }) as Design) : state, rated };
}

/**
 * Rate a design's made clubs like another league of the game, or like the league its row is made
 * like again (`null`). Clubs whose rating Samer typed keep it; clubs whose players were never
 * rated stay as they are until they are rated (`rateClubs`).
 */
export function setLevel(ctx: Ctx, state: ProjectState, working: Pick<Working, 'leagues'>, designId: string, level: number | null): RateResult {
  const picked = updateDesign(state, designId, (d) => {
    const { level: _was, ...rest } = d;
    return (level === null ? rest : { ...rest, level }) as Design;
  });
  const design = picked.designs.find((d) => d.id === designId);
  const again = new Set((design?.clubs ?? []).filter((c) => c.rating !== undefined && !c.ratingTyped).map((c) => c.source));
  if (again.size === 0) return { ok: true, state: picked, rated: 0 };
  return rateClubs(ctx, picked, working, designId, again);
}

/**
 * Type a made club's rating, or take it back (`null`): it then has what the level gives it again.
 * Its players are rated for it at once.
 */
export function setClubRating(ctx: Ctx, state: ProjectState, working: Pick<Working, 'leagues'>, designId: string, source: string, rating: number | null): RateResult {
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 99)) return { ok: false, why: 'A rating is a whole number from 1 to 99.' };
  return rateClubs(ctx, state, working, designId, new Set([source]), new Map([[source, rating]]));
}

/** One player of a made club, as the Import screen lists him (PLAYERS.md §4.5). */
export interface MadePlayer {
  playerId: number;
  name: string;
  number: number;
  /** His main position, by its short name. */
  position: string;
  place: SquadPlace;
  /** As the tables have him once the club is written; null while it is not. */
  rating: number | null;
  potential: number | null;
  age: number | null;
  /** The player of the game he plays like: his name, his club and his own rating. Null for a copy of the like-player. */
  model: { id: number; name: string; club: string; rating: number } | null;
  /** True for a filler: a made-up player where its list has nobody (Samer, 10 Dec 2026). */
  filler: boolean;
}

/** The model-player pool of a project's working data: the men's club leagues without the clubs it makes. Kept with the context. */
export function projectPool(ctx: Ctx, state: ProjectState): ModelPool {
  return cached(ctx, 'clubs:pool', () => modelPool(ctx.db, madeTeams(state)));
}

/** The players of a made club as the tables have them. Empty while the squads are not read. */
export function madePlayers(ctx: Ctx, state: ProjectState, club: MadeClub): MadePlayer[] {
  const players = ctx.db.tables.get('players');
  const squad = Array.isArray(club.spec.squad) ? club.spec.squad : [];
  if (!players || missingClubTables(ctx.db).length > 0 || squad.length === 0) return [];
  const rows = cached(ctx, 'clubs:player-rows', () => {
    const at = columnIndex(players, 'playerid');
    return new Map(players.rows.map((r) => [toInt(r[at]), r]));
  });
  const cell = (row: readonly string[] | undefined, name: string): number | null => {
    if (!row) return null;
    const n = toInt(row[columnIndex(players, name)]);
    return Number.isNaN(n) ? null : n;
  };
  let places: ReturnType<typeof squadPlaces>;
  try {
    places = squadPlaces(ctx.db, club.spec);
  } catch {
    return [];
  }
  const models = squad.flatMap((p) => (p.model !== undefined ? [p.model] : []));
  const names = namesOfPlayers(ctx.db, [...squad.map((p) => p.playerId), ...squad.map((p) => p.like), ...models]);
  const of = projectPool(ctx, state);
  return squad.map((p, i) => {
    const row = rows.get(p.playerId);
    const likeRow = rows.get(p.like);
    const birth = cell(row ?? likeRow, 'birthdate');
    const model = p.model === undefined ? null : of.players.get(p.model);
    return {
      playerId: p.playerId,
      name: names.get(p.playerId) ?? (p.name ? (p.name.common || `${p.name.first} ${p.name.last}`) : names.get(p.like) ?? String(p.playerId)),
      number: p.number,
      filler: p.filler === true,
      position: POSITION_NAMES[places[i]!.position] ?? '?',
      place: places[i]!.place,
      rating: cell(row, 'overallrating'),
      potential: cell(row, 'potential'),
      age: birth === null ? null : ageOn(birth),
      model: p.model === undefined ? null : {
        id: p.model, name: names.get(p.model) ?? String(p.model), club: model ? teamName(ctx, model.teamId) : 'a club of the game', rating: model?.rating ?? p.rating!,
      },
    };
  });
}
