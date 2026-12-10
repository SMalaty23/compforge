/**
 * National teams and groups of nations in a project (Samer, 9 Dec 2026: "lets make it so we can [add]
 * more national teams to the game and sort them when we want to make competitions like an africa only
 * one an arab one").
 *
 * His answers that day (CLAUDE.md §12): every nation can get one, read by the scraper; its players are
 * "the real squad, Wikipedia"; a made player is kept in the free agents too; its id is the one the
 * language strings name for it, else his pick; its kits are like a made club's; groups are the
 * confederations, the Arab League's 22, and any he makes; a competition takes national teams by name.
 *
 * The engine knows the tables (`addNationalTeam`, `nationalSquad`, national.ts). This file puts a team
 * of the world database together with the game: which nation it is, its id, the national team of the
 * game it is made like, its level, and its players rated. Nothing here knows React or the disk.
 */
import {
  addNationalTeam, builtInGroups, checkNationalTeam, clubSquad, defaultLikeTeam, fillSquad, FIRST_NEW_PLAYER_ID, fcNations, fifaCodeOf, fold, listedName, matchListed, menNationalTeams,
  missingClubTables, modelPool, NATIONAL_SQUAD_SIZE, nationalLevel, nationalPlayerIds, nationalSquad, nationalTeamNames, nationFor, nationPlayers, nextFreeTeamId, rankLevel, rateSquad,
  replaceTables, teamIdsInStrings, usedPlayerIds, usedTeamIds,
  type Db,
  type ClubNames, type ClubPlayerSpec, type NationalListed, type NationalMember, type NationalTeamSpec, type NationGroup, type StringTeamId, type WorldData,
  type WorldNationalTeam,
} from '@compforge/engine';
import { cached, type Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import { madeClubsOf, type GroupDesign, type MadeNationalTeam, type ProjectState } from './design.ts';
import { fillerNamer, fillerNamesInUse } from './fillers.ts';

/** The nation of the game a national team of the world database plays for: by its country's code, the British four by their names. */
export function nationOfTeam(ctx: Ctx, team: Pick<WorldNationalTeam, 'countryId' | 'name'>): number | null {
  const nations = cached(ctx, 'national:nations', () => fcNations(ctx.db));
  // The game writes Curaçao as the Netherlands Antilles: its name finds it.
  return nationFor({ name: team.name, iso2: team.countryId.slice(0, 2), fcNationId: null }, nations);
}

/** The next free team id that works for a new national team, as the project stands (`nextFreeTeamId`, from 20000). */
export function freeTeamIdOf(ctx: Ctx): number {
  return nextFreeTeamId(ctx.db, usedTeamIds(ctx.db, ctx.model));
}

/** The national team of the world database of a nation, or null. */
export function worldTeamOf(ctx: Ctx, world: WorldData | null, nation: number): WorldNationalTeam | null {
  return (world?.nationalTeams ?? []).find((t) => nationOfTeam(ctx, t) === nation) ?? null;
}

/**
 * The codes the scraper reads the national teams of these nations by: the countries it knows (the seed of national
 * teams, as the dev server hands them over) that are these nations of the game, matched as a team of the world
 * database is. A nation the scraper knows no code for is left out.
 */
export function scraperCodesOf(ctx: Ctx, countries: readonly { id: string; name: string }[], nations: readonly number[]): string[] {
  const wanted = new Set(nations);
  return countries.filter((c) => {
    const nation = nationOfTeam(ctx, { countryId: c.id, name: c.name });
    return nation !== null && wanted.has(nation);
  }).map((c) => c.id);
}

/** A team's list as the engine takes it. */
export function listOf(team: WorldNationalTeam | null): NationalListed[] {
  return (team?.squad ?? []).map((p) => ({ name: p.name, number: p.number, position: p.position, born: p.born, caps: p.caps, called: p.called, club: p.club }));
}

/** The game's name of a nation. */
export function nationNameOf(ctx: Ctx, nation: number): string {
  return ctx.nations.get(nation)?.name ?? `Nation ${nation}`;
}

/** Every group: the confederations and "Arab", then the project's own. */
export function allGroups(ctx: Ctx): NationGroup[] {
  return [...cached(ctx, 'national:groups', () => builtInGroups(ctx.db)), ...ctx.groups];
}

/** Ids of the players of the clubs the project makes: a national team takes them by name alone (their birth dates are their like-players'). */
function madePlayerIds(state: ProjectState): Set<number> {
  const out = new Set<number>();
  for (const club of madeClubsOf(state)) for (const p of Array.isArray(club.spec.squad) ? club.spec.squad : []) out.add(p.playerId);
  return out;
}

/** Model players other made players of the project have (PLAYERS.md §4.2): nobody else gets one of them. */
function modelsInUse(state: ProjectState, except?: string): Set<number> {
  const out = new Set<number>();
  for (const club of madeClubsOf(state)) for (const p of Array.isArray(club.spec.squad) ? club.spec.squad : []) if (p.model !== undefined) out.add(p.model);
  for (const team of state.nationalTeams ?? []) {
    if (team.source === except) continue;
    for (const p of Array.isArray(team.spec.squad) ? team.spec.squad : []) if (p.model !== undefined) out.add(p.model);
  }
  return out;
}

/** One nation as the National teams screen lists it. */
export interface NationRow {
  nation: number;
  name: string;
  confederation: number;
  /** A men's national team of the game, or one the project makes. */
  team: { teamId: number; name: string; overall: number | null; made: boolean } | null;
  /** The world database's national team of the nation: its list and its article. */
  world: WorldNationalTeam | null;
}

/** The nations of a group, each with its national team of the game or of the project, and what the world database has for it. */
export function nationRows(ctx: Ctx, state: ProjectState, world: WorldData | null, group: Pick<NationGroup, 'nations'>): NationRow[] {
  const game = new Map(menNationalTeams(ctx.db).map((t) => [t.nation, t]));
  const made = new Map((state.nationalTeams ?? []).map((t) => [t.spec.nation, t]));
  return group.nations.map((nation) => {
    const team = game.get(nation);
    const own = made.get(nation);
    return {
      nation, name: nationNameOf(ctx, nation), confederation: ctx.nations.get(nation)?.confederation ?? 0,
      team: team ? { teamId: team.teamId, name: ctx.teams.get(team.teamId)?.name ?? team.name, overall: Number.isNaN(team.overall) ? null : team.overall, made: own !== undefined } : null,
      world: worldTeamOf(ctx, world, nation),
    };
  });
}

/** What Samer can choose about a national team before it is made. */
export interface NationalChoices {
  /** Its team id, picked by Samer: for a nation the language strings name no team for (Samer: "if not let me pick"). */
  teamId?: number;
  /** The men's national team of the game it is made like. */
  like?: number;
  /** The rating its made players are rated around. */
  level?: number;
}

/** Everything the screen says about a national team before "Make it", and what is made from it. */
export interface NationalPlan {
  nation: number;
  name: string;
  world: WorldNationalTeam | null;
  /** The ids the strings name for it, best first. */
  stringIds: StringTeamId[];
  /**
   * The next free team id that works, offered when the strings name none (Samer, 10 Dec 2026: "if it doesnt have a
   * national teams id just tell should it pick the free one"): free in every table and named by no string, from 20000.
   */
  freeId: number;
  /** Its id: Samer's pick, else the strings' first; null while there is none, and he has to pick one. */
  teamId: number | null;
  /** Where the id comes from. */
  idFrom: 'strings' | 'picked' | null;
  like: number;
  level: number;
  /** True when the level is the one worked out (not typed). */
  levelOwn: boolean;
  names: ClubNames | null;
  inStrings: boolean;
  members: NationalMember[];
  notes: string[];
  /** The spec `addNationalTeam` would be given, or null while it cannot be made (`error` says why). */
  spec: NationalTeamSpec | null;
  error: string | null;
}

/**
 * A national team as it would be made (Claude's choices where Samer's answers leave one, said on the
 * screen): its id from the language strings unless picked; made like the men's national team of the game
 * of its confederation rated nearest to its players of the game (the lowest rated of its confederation
 * when the game has none of them); its made players rated around the middle rating of its players of the
 * game (else the like-team's rating), unless a level is typed; its captain the one its article names, when
 * he is in its squad; its place in FIFA's ranking from its article.
 */
export function planNationalTeam(ctx: Ctx, state: ProjectState, world: WorldData | null, nation: number, choices: NationalChoices = {}): NationalPlan {
  const name = nationNameOf(ctx, nation);
  const team = worldTeamOf(ctx, world, nation);
  const fifa = team?.fifaCode ?? fifaCodeOf(ctx.db, nation);
  const used = usedTeamIds(ctx.db, ctx.model);
  const stringIds = teamIdsInStrings(ctx.db, used, [name, ...(team ? [team.name] : [])], fifa);
  const freeId = nextFreeTeamId(ctx.db, used);
  const list = listOf(team);
  const base = (more: Partial<NationalPlan>): NationalPlan => ({
    nation, name, world: team, stringIds, freeId, teamId: null, idFrom: null, like: 0, level: 0, levelOwn: true, names: null, inStrings: false, members: [], notes: [], spec: null, error: null,
    ...more,
  });
  const missing = missingClubTables(ctx.db);
  if (missing.length > 0) return base({ error: `A national team has rows in the squad tables, and ${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not read yet.` });
  if (menNationalTeams(ctx.db).some((t) => t.nation === nation)) return base({ error: `${name} has a men's national team already.` });

  let teamId: number | null = null;
  let idFrom: NationalPlan['idFrom'] = null;
  if (choices.teamId !== undefined) {
    if (!Number.isInteger(choices.teamId) || choices.teamId < 1) return base({ error: 'A team id is a whole number from 1.' });
    if (used.has(choices.teamId)) return base({ error: `Team id ${choices.teamId} is in use already. Pick another.` });
    teamId = choices.teamId;
    idFrom = 'picked';
  } else if (stringIds.length > 0) {
    teamId = stringIds[0]!.teamId;
    idFrom = 'strings';
  }

  // How strong it is, before it has a like-team: what its place in FIFA's ranking gives in the game's own national teams,
  // else the middle rating of its players of the game. The teams the project makes are neither the line nor a like-team.
  const own = new Set((state.nationalTeams ?? []).map((t) => t.spec.teamId));
  const made = madePlayerIds(state);
  const pool = nationPlayers(ctx.db, nation, made, nationalPlayerIds(ctx.db));
  const found = matchListed(list, pool).filter((id): id is number => id !== null);
  const overall = new Map(pool.map((p) => [p.playerId, p.overall]));
  const ratings = (found.length > 0 ? found.map((id) => overall.get(id)!) : pool.map((p) => p.overall).sort((a, b) => b - a).slice(0, 23)).sort((a, b) => a - b);
  const byRank = team?.fifaRank ? rankLevel(ctx.db, team.fifaRank, own) : null;
  const middle = byRank ?? (ratings.length === 0 ? null : ratings[Math.floor(ratings.length / 2)]!);
  const like = choices.like ?? defaultLikeTeam(ctx.db, nation, middle, own);
  if (like === null) return base({ teamId, idFrom, error: 'The game has no men\'s national team to make it like.' });

  const usedPlayers = usedPlayerIds(ctx.db);
  let next = FIRST_NEW_PLAYER_ID;
  const nextPlayerId = (): number => {
    while (usedPlayers.has(next)) next++;
    usedPlayers.add(next);
    return next;
  };
  let squad: ReturnType<typeof nationalSquad>;
  try {
    // Fillers, made-up players of the nation, where its list, its recent call-ups and its players of the game leave places, and up to 26 (Samer, 10 Dec 2026).
    const fillers = { name: fillerNamer(ctx, world, nation, fillerNamesInUse(state)) };
    squad = nationalSquad(ctx.db, { like, nation, list, made, nextPlayerId, fillers });
  } catch (e) {
    return base({ teamId, idFrom, like, error: (e instanceof Error ? e.message : String(e)).replace(/^addNationalTeam: /, '') });
  }
  const level = choices.level ?? byRank ?? nationalLevel(ctx.db, like, squad.squad);
  let rated: ClubPlayerSpec[] = squad.squad;
  const notes = [...squad.notes];
  if (squad.squad.some((p) => !p.existing)) {
    try {
      const own = new Set(squad.squad.filter((p) => p.existing).map((p) => p.playerId));
      const done = rateSquad(ctx.db, { like, squad: squad.squad }, level, {
        pool: cached(ctx, 'national:pool', () => modelPool(ctx.db, new Set(madeClubsOf(state).map((c) => c.spec.teamId)))),
        used: new Set([...modelsInUse(state), ...own]),
      });
      rated = done.squad;
      notes.push(...done.notes);
    } catch (e) {
      notes.push(`Its made players keep the like-players' abilities: ${e instanceof Error ? e.message : String(e)}.`);
    }
  }
  const ratingOf = new Map(rated.map((p) => [p.playerId, p.rating]));
  const members = squad.members.map((m) => (m.existing ? m : { ...m, overall: ratingOf.get(m.playerId) ?? null }));
  if (teamId === null) {
    return base({ like, level, levelOwn: choices.level === undefined, members, notes, error: `The game's language strings name no team for ${name}. Pick its team id, or take the next free one, ${freeId}.` });
  }

  const { names, inStrings } = nationalTeamNames(ctx.db, teamId, name, fifa);
  const captain = team?.captain ? members.find((m) => fold(m.name) === fold(team.captain!))?.playerId : undefined;
  // Its colours are its first kit's as its article draws it, as a made club's are; without them the like-team's stay.
  const colors = (team?.colors ?? []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  const spec: NationalTeamSpec = {
    teamId, like, nation, name: names.full, squad: rated,
    ...(captain !== undefined ? { captain } : {}), ...(team?.fifaRank ? { fifaRank: team.fifaRank } : {}),
    ...(colors.length > 0 ? { colors } : {}),
  };
  let error: string | null = null;
  try {
    checkNationalTeam(ctx.db, spec);
  } catch (e) {
    error = (e instanceof Error ? e.message : String(e)).replace(/^addNationalTeam: /, '');
  }
  return base({ teamId, idFrom, like, level, levelOwn: choices.level === undefined, names, inStrings, members, notes, spec: error === null ? spec : null, error });
}

export type NationalResult = { ok: true; state: ProjectState } | { ok: false; why: string };

/** A national team of the project from its plan. */
function teamOf(plan: NationalPlan, typedLevel: boolean): MadeNationalTeam | null {
  if (plan.spec === null || plan.names === null) return null;
  return {
    source: plan.world?.id ?? `team:${plan.spec.teamId}`, spec: plan.spec, names: plan.names, inStrings: plan.inStrings, level: plan.level,
    ...(typedLevel ? { levelTyped: true as const } : {}), members: plan.members, notes: plan.notes,
  };
}

/** The project with a national team made, as `planNationalTeam` plans it. */
export function makeNationalTeam(ctx: Ctx, state: ProjectState, world: WorldData | null, nation: number, choices: NationalChoices = {}): NationalResult {
  const plan = planNationalTeam(ctx, state, world, nation, choices);
  const team = teamOf(plan, choices.level !== undefined);
  if (team === null) return { ok: false, why: plan.error ?? 'It cannot be made.' };
  return { ok: true, state: { ...state, nationalTeams: [...(state.nationalTeams ?? []), team] } };
}

/**
 * The national teams of these nations made, each as `makeNationalTeam` makes it, one after another, so
 * each sees the ones made before it (their ids and players are in use). A nation the strings name no id
 * for takes the lowest free id from `from` up when Samer gave one; without it, it is left out and said.
 * A nation that has a team, or that cannot be made, is left out and said.
 */
export function makeNationalTeams(
  ctx: Ctx, state: ProjectState, world: WorldData | null, nations: readonly number[], from?: number,
): { state: ProjectState; made: string[]; failed: { name: string; why: string }[] } {
  let next = state;
  let run = ctx;
  const made: string[] = [];
  const failed: { name: string; why: string }[] = [];
  const game = new Set(menNationalTeams(ctx.db).map((t) => t.nation));
  let nextId = from;
  for (const nation of nations) {
    if (game.has(nation) || (next.nationalTeams ?? []).some((t) => t.spec.nation === nation)) continue;
    let plan = planNationalTeam(run, next, world, nation);
    if (plan.teamId === null && plan.spec === null && plan.error !== null && /Pick its team id/.test(plan.error)) {
      if (nextId === undefined) {
        failed.push({ name: plan.name, why: 'the language strings name no team for it, and no id to start from was given ("Use the next free ids")' });
        continue;
      }
      // The next id from there that works: free in every table, and named by no string (another team's names are under such an id).
      nextId = nextFreeTeamId(run.db, usedTeamIds(run.db, run.model), nextId);
      plan = planNationalTeam(run, next, world, nation, { teamId: nextId });
      nextId++;
    }
    const team = teamOf(plan, false);
    if (team === null) {
      failed.push({ name: plan.name, why: plan.error ?? 'it cannot be made' });
      continue;
    }
    next = { ...next, nationalTeams: [...(next.nationalTeams ?? []), team] };
    made.push(plan.name);
    // The next team is planned on the tables with this one in them. The model players stay the clubs' leagues', and the
    // names fillers are made from the real players' (its made players are of its list, whose names are there already).
    try {
      const db: Db = addNationalTeam(run.db, team.spec);
      const kept = ['national:pool', 'fillers:names'].flatMap((key): [string, unknown][] => (run.cache.has(key) ? [[key, run.cache.get(key)]] : []));
      run = { ...run, db, cache: new Map(kept) };
    } catch {
      // Said where the team is listed; the next one is planned without it.
    }
  }
  return { state: next, made, failed };
}

/** The project without one of the national teams it makes. Its team id and its players' ids are free again. */
export function unmakeNationalTeam(state: ProjectState, source: string): ProjectState {
  const teams = (state.nationalTeams ?? []).filter((t) => t.source !== source);
  const { nationalTeams: _old, ...rest } = state;
  return teams.length > 0 ? { ...rest, nationalTeams: teams } : rest;
}

/**
 * A made national team made again with other choices: another like-team or level (`null` takes a typed
 * level back). Its id stays; its made players get new ids where their places change.
 */
export function remakeNationalTeam(ctx: Ctx, state: ProjectState, world: WorldData | null, source: string, choices: { like?: number; level?: number | null }): NationalResult {
  const team = (state.nationalTeams ?? []).find((t) => t.source === source);
  if (!team) return { ok: false, why: 'There is no such national team in the project.' };
  const without = unmakeNationalTeam(state, source);
  const level = choices.level === null ? undefined : (choices.level ?? (team.levelTyped ? team.level : undefined));
  const like = choices.like ?? team.spec.like;
  // Planned on the tables without it: its own id and players are free for it again.
  const plan = planNationalTeam(withoutTeam(ctx, team), without, world, team.spec.nation, { teamId: team.spec.teamId, like, ...(level !== undefined ? { level } : {}) });
  if (plan.spec === null || plan.names === null) return { ok: false, why: plan.error ?? 'It cannot be made.' };
  const again: MadeNationalTeam = {
    ...team, spec: { ...plan.spec, ...(team.spec.kits !== undefined ? { kits: team.spec.kits } : {}) }, names: team.inStrings ? plan.names : team.names, level: plan.level,
    members: plan.members, notes: plan.notes,
  };
  if (level === undefined) delete again.levelTyped;
  else again.levelTyped = true;
  return { ok: true, state: { ...state, nationalTeams: (state.nationalTeams ?? []).map((t) => (t.source === source ? again : t)) } };
}

/**
 * A made national team of fewer than 26 players filled up with fillers (Samer, 10 Dec 2026: "26 a national team"), as a
 * team made today is: fillers in reserve, over the like-team's reserves and then further copies (`fillSquad`), each a
 * made-up player of the nation rated around the team's level. Its players stay as they are, ids, places and models.
 */
export function fillNationalTeam(ctx: Ctx, state: ProjectState, world: WorldData | null, source: string): NationalResult {
  const team = (state.nationalTeams ?? []).find((t) => t.source === source);
  if (!team) return { ok: false, why: 'There is no such national team in the project.' };
  const squad = Array.isArray(team.spec.squad) ? team.spec.squad : [];
  if (squad.length >= NATIONAL_SQUAD_SIZE) return { ok: false, why: `It has ${plural(squad.length, 'player')} already.` };
  const missing = missingClubTables(ctx.db);
  if (missing.length > 0) return { ok: false, why: `Fillers are laid over the squad tables, and ${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not read yet.` };
  const usedPlayers = usedPlayerIds(ctx.db);
  for (const club of madeClubsOf(state)) for (const p of Array.isArray(club.spec.squad) ? club.spec.squad : []) usedPlayers.add(p.playerId);
  for (const t of state.nationalTeams ?? []) for (const p of Array.isArray(t.spec.squad) ? t.spec.squad : []) usedPlayers.add(p.playerId);
  let next = FIRST_NEW_PLAYER_ID;
  const nextPlayerId = (): number => {
    while (usedPlayers.has(next)) next++;
    usedPlayers.add(next);
    return next;
  };
  const like = clubSquad(ctx.db, team.spec.like);
  const name = fillerNamer(ctx, world, team.spec.nation, fillerNamesInUse(state));
  const done = fillSquad(like, squad, { size: NATIONAL_SQUAD_SIZE, name, nationality: team.spec.nation, nextPlayerId });
  if (done.added === 0) return { ok: false, why: `${team.names.full} has nobody to lay a filler over.` };
  let rated: ClubPlayerSpec[] = done.squad;
  const notes = [...team.notes];
  try {
    const own = new Set(done.squad.filter((p) => p.existing).map((p) => p.playerId));
    rated = rateSquad(ctx.db, { like: team.spec.like, squad: done.squad }, team.level, {
      pool: cached(ctx, 'national:pool', () => modelPool(ctx.db, new Set(madeClubsOf(state).map((c) => c.spec.teamId)))),
      used: new Set([...modelsInUse(state, team.source), ...own]),
    }).squad;
  } catch (e) {
    notes.push(`Its fillers keep the like-players' abilities: ${e instanceof Error ? e.message : String(e)}.`);
  }
  const group = new Map(like.map((m) => [m.playerId, m.group]));
  const members: NationalMember[] = [
    ...team.members,
    ...rated.slice(squad.length).map((p): NationalMember => ({
      playerId: p.playerId, existing: false, name: listedName(p.name!), group: group.get(p.like) ?? null, from: 'filler', club: null, overall: p.rating ?? null, number: p.number, plays: false,
    })),
  ];
  notes.push(`${plural(done.added, 'filler')}, made-up ${done.added === 1 ? 'player' : 'players'} of the nation, ${done.added === 1 ? 'fills' : 'fill'} the squad up to ${NATIONAL_SQUAD_SIZE}.`);
  const again: MadeNationalTeam = { ...team, spec: { ...team.spec, squad: rated }, members, notes };
  return { ok: true, state: { ...state, nationalTeams: (state.nationalTeams ?? []).map((t) => (t.source === source ? again : t)) } };
}

/** The context whose database does not have one made national team: the project's database built without it. */
function withoutTeam(ctx: Ctx, team: MadeNationalTeam): Ctx {
  const db = ctx.db;
  if (!db.teamIds?.has(team.spec.teamId)) return ctx;
  const id = String(team.spec.teamId);
  const players = new Set(team.spec.squad.filter((p) => !p.existing).map((p) => String(p.playerId)));
  const tables = [...db.tables.values()].map((t) => {
    const teamCols = ['teamid', 'teamtechid'].map((c) => t.header.indexOf(c)).filter((i) => i !== -1);
    const playerCol = t.name.toLowerCase() === 'players' ? t.header.indexOf('playerid') : -1;
    const squadPlayer = t.name.toLowerCase() === 'teamplayerlinks' ? t.header.indexOf('playerid') : -1;
    const rows = t.rows.filter((r) => !teamCols.some((i) => r[i] === id) && !(playerCol !== -1 && players.has(r[playerCol] ?? '')) && !(squadPlayer !== -1 && players.has(r[squadPlayer] ?? '')));
    return rows.length === t.rows.length ? t : { ...t, rows };
  });
  return { ...ctx, db: replaceTables(db, tables.filter((t) => t !== db.tables.get(t.name.toLowerCase()))), cache: new Map() };
}

// -- groups ------------------------------------------------------------------------------------

/** The next free group id: `g1`, `g2`... */
export function nextGroupId(state: ProjectState): string {
  const used = (state.groups ?? []).map((g) => Number(g.id.slice(1))).filter((n) => Number.isInteger(n));
  return `g${Math.max(0, ...used) + 1}`;
}

/** The project with a group of its own added, or changed when it has one of that id. */
export function withGroup(state: ProjectState, group: GroupDesign): ProjectState {
  const groups = state.groups ?? [];
  const at = groups.findIndex((g) => g.id === group.id);
  const clean: GroupDesign = { id: group.id, name: group.name, nations: [...new Set(group.nations)] };
  return { ...state, groups: at === -1 ? [...groups, clean] : groups.map((g, i) => (i === at ? clean : g)) };
}

/** The project without one of its groups. Competitions that took its teams keep them: they were added by name. */
export function withoutGroup(state: ProjectState, id: string): ProjectState {
  const groups = (state.groups ?? []).filter((g) => g.id !== id);
  const { groups: _old, ...rest } = state;
  return groups.length > 0 ? { ...rest, groups } : rest;
}

/** What a group stands at, in words: "54 nations · 5 national teams in the game · 3 made here · 44 can be made". */
export function groupSummary(rows: readonly NationRow[]): string {
  const game = rows.filter((r) => r.team !== null && !r.team.made).length;
  const made = rows.filter((r) => r.team?.made).length;
  const can = rows.filter((r) => r.team === null && r.world !== null).length;
  return [plural(rows.length, 'nation'), `${game} in the game`, ...(made > 0 ? [`${made} made here`] : []), ...(can > 0 ? [`${can} can be read from Wikipedia`] : [])].join(' · ');
}
