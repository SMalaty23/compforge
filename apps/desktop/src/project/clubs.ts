/**
 * Making the clubs of an imported league that the game does not have (CLAUDE.md sections 4B
 * and 9). Samer decided (3 Dec 2026) that CompForge makes them through FET's tables: each
 * like a club of the game, with the real names of its squad list, player ids from 88151,
 * the like-club's `assetid`, and generic faces.
 *
 * The engine knows the tables (`addClub`) and how a club of the world database becomes a
 * club spec (`clubFromWorld`). This file decides the rest, and all of it is Claude's:
 *
 *   - which club of the game a club is made like unless Samer picks another: the league's
 *     clubs in the order of the source's newest table are laid over the clubs of the league
 *     its row is made like, strongest first (`overallrating`), top on top and bottom on
 *     bottom;
 *   - its place in the table as the season starts: its place in that same table;
 *   - last season's place: only when the source has one final order of places;
 *   - its rival: the made club that is made like its like-club's rival, when there is one;
 *   - its ids: the lowest free team ids from 20000 and player ids from 88151.
 *
 * A made club is kept whole with its design (`MadeClub`), so the project builds without the
 * world database. Pure: the world arrives as data, the game is the context every screen reads.
 */
import {
  clubFromWorld, columnIndex, fcNations, FIRST_NEW_PLAYER_ID, FIRST_NEW_TEAM_ID, freeIds, latestSeason, mappedTeam, missingClubTables, toInt, usedPlayerIds, usedTeamIds,
  type WorldClub, type WorldCompetition, type WorldData, type WorldSeason,
} from '@compforge/engine';
import { cached, type Ctx } from '../model/context.ts';
import { lastTable } from '../model/import.ts';
import { leagueName, teamName, text } from '../model/names.ts';
import { madeClubsOf, updateDesign, type Design, type MadeClub, type ProjectState } from './design.ts';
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

/** A club the design makes, as the screens show it. */
export interface MadeRow {
  /** Its id in the world database. */
  source: string;
  teamId: number;
  name: string;
  abbr3: string;
  /** The club of the game it is made like. */
  like: LikeChoice;
  /** Its players: how many come from the squad list, and how many are the like-club's under their own names. */
  players: number;
  listed: number;
  notes: string[];
  /** Why it is not written into the tables, or null. */
  error: string | null;
}

export interface ClubsPlan {
  /** The design whose league the clubs are for. */
  design: string;
  leagueId: number;
  /** The league whose clubs they are made like, by name; null when it is not known. */
  likeLeague: { id: number; name: string } | null;
  /** Where the order of the clubs comes from: "the table of 2026/27 after 8 games", or the source's list. */
  order: string;
  /** The season last season's places are read from ("2025/26"), or null when the source has no one final table: a made club then keeps the like-club's place. */
  lastSeason: string | null;
  toMake: ClubToMake[];
  made: MadeRow[];
  /** Clubs somebody still has to look at: they can be made once it is said that they are not in the game. */
  toReview: number;
  /** The clubs of the like league, strongest first: what a club can be made like. */
  choices: LikeChoice[];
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
  const made: MadeRow[] = mine.map((club) => {
    const squad = Array.isArray(club.spec.squad) ? club.spec.squad : [];
    return {
      source: club.source, teamId: club.spec.teamId, name: club.names.full, abbr3: club.names.abbr3,
      like: { id: club.spec.like, name: teamName(ctx, club.spec.like), overall: ctx.teams.get(club.spec.like)?.overall ?? null },
      players: squad.length, listed: squad.filter((p) => p.name !== undefined).length,
      notes: club.notes, error: built.get(club.source)?.error ?? null,
    };
  });

  return {
    design: design.id, leagueId,
    likeLeague: likeLeagueId === null ? null : { id: likeLeagueId, name: leagueName(ctx, likeLeagueId) },
    order: order.from === 'table'
      ? `the table of ${season.label}${season.finished || order.played === null ? '' : ` after ${order.played} ${order.played === 1 ? 'game' : 'games'}`}`
      : `the order the source lists them in for ${season.label}`,
    lastSeason: lastTable(comp)?.season.label ?? null,
    toMake, made, toReview, choices,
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

/**
 * Every made club of a league with its rival set: the made club that is made like its
 * like-club's rival (the first one, when two are). A club with no such partner keeps the
 * like-club's rival, which is a club of the league it was made like.
 */
function withRivals(ctx: Ctx, clubs: readonly MadeClub[]): MadeClub[] {
  const rivalOf = rivals(ctx);
  const madeLike = new Map<number, number>();
  for (const club of clubs) if (!madeLike.has(club.spec.like)) madeLike.set(club.spec.like, club.spec.teamId);
  return clubs.map((club) => {
    const partner = madeLike.get(rivalOf.get(club.spec.like) ?? NaN);
    const { rival: _was, ...spec } = club.spec;
    return { ...club, spec: partner !== undefined && partner !== club.spec.teamId ? { ...spec, rival: partner } : spec };
  });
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
  | { ok: true; state: ProjectState; made: number; failed: { name: string; why: string }[] }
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
  const nations = fcNations(ctx.db);
  const made: MadeClub[] = [];
  const failed: { name: string; why: string }[] = [];
  for (const row of rows) {
    const club = byId.get(row.id);
    const like = likes.get(row.id) ?? row.like;
    if (!club || like === null) {
      failed.push({ name: row.name, why: 'there is no club of the game to make it like' });
      continue;
    }
    const lastPosition = last.get(row.id);
    try {
      // The next id goes to the next club that is made, so a club that cannot be made leaves no gap.
      const draft = clubFromWorld(ctx.db, club, {
        teamId: teamIds[made.length]!, like, leagueId, tablePosition: row.place, nextPlayerId, takenAbbr3: taken, nations,
        ...(lastPosition !== undefined ? { lastPosition, champion: lastPosition === 1 } : {}),
      });
      taken.add(draft.names.abbr3);
      made.push({ source: row.id, spec: draft.spec, names: draft.names, notes: draft.notes });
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
  return { ok: true, state: next, made: made.length, failed };
}

/**
 * Take made clubs out of a design again: the ones `sources` names, or all of them. They are
 * flagged as not in the game again, which is what they are, and a place of last season that
 * one of them had is empty again.
 */
export function unmakeClubs(ctx: Ctx, state: ProjectState, designId: string, sources?: ReadonlySet<string>): ProjectState {
  return updateDesign(state, designId, (d) => {
    const out = (d.clubs ?? []).filter((c) => sources === undefined || sources.has(c.source));
    if (out.length === 0) return d;
    const kept = withRivals(ctx, (d.clubs ?? []).filter((c) => !out.includes(c)));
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
