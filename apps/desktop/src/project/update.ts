/**
 * The update list (SMART.md §3, Samer's paper: "the project stays updated"). The real world
 * changes, and the project follows it change by change: never silently, and never by building
 * the project again from nothing.
 *
 * What Samer decided (7 Dec 2026): an update moves a club only between two leagues that are
 * both imported, and lists a club that comes from or goes to another league as new or as gone;
 * what he set by hand is pinned, and a change that would hit it is listed as "needs you" and
 * left unticked; the league badge on a kit's sleeve is left alone. The three ways a change can
 * stand (automatic, needs Samer, queue) and the kinds of change are his paper's (§3.2).
 *
 * How it hangs together is Claude's:
 *
 *  - What an update can do is worked out from the project and the file as it is today: where
 *    the two differ, and what makes the project agree again (`planUpdate`). It is what "Bring it
 *    up to date" did for one league, one change at a time and across leagues, so that a club
 *    can go from one imported league to another.
 *  - What changed in the real world is the difference between two readings of it: the snapshot
 *    the project was built from and the newest one (`diffWorld`, engine). It names a change
 *    (promoted, renamed, a new final table) and says what a thing was before. A difference no
 *    change of the reading explains is listed too: what was decided about clubs since, or
 *    what the project never took over.
 *  - Applying is one batch (`applyUpdate`): the ticked changes, then what follows from them
 *    (the made clubs' places in the table as the season starts; where a club that changed
 *    league finished last season). The batch records what it did to each design, part by part,
 *    as it was before and as the batch left it (`UpdateBatch`). Undo puts a part back only
 *    while it is still as the batch left it, and says what it left alone (`undoUpdate`).
 *
 * Pure: the world arrives as data, and the game is the context every screen reads. The
 * context may be the one of before a batch: nothing here reads what a batch itself changes.
 */
import {
  clubNames, describeWorldChange, diffWorld, exportCompdataFile, exportTableFile, latestSeason, mappedTeam, missingClubTables,
  type FileName, type WorldChange, type WorldChangeKind, type WorldClub, type WorldCompetition, type WorldData, type WorldSeason,
} from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { ordinal, plural } from '../model/format.ts';
import { lastTable } from '../model/import.ts';
import { leagueName, teamName, text } from '../model/names.ts';
import { hasLastPlace, inOrder, makeClubs, planClubs, strengthOrder, unmakeClubs, withLastPlace, withRivals } from './clubs.ts';
import {
  logged, madeClubsOf, PATCH_PATHS, updateDesign, UPDATES_KEPT,
  type Design, type DesignPatch, type FlaggedClub, type ImportedFrom, type MadeClub, type MadeClubLight, type PatchPath, type ProjectState,
  type UpdateBatch, type UpdateCheck, type UpdateStatus,
} from './design.ts';
import { STRINGS_TO_ADD } from './export.ts';
import { planImport, type ImportDraft } from './import.ts';
import { sourceColors, withSourceColors } from './kits.ts';
import { leagueIdOf } from './league.ts';
import type { Snapshots } from '../workspace/world.ts';
import type { Working } from './working.ts';

/** A kind of change in the list: one of the reading's, or what was decided about clubs since. */
export type UpdateKind = WorldChangeKind | 'decided';

/** The groups of the list, in order, with the paper's titles (SMART.md §3.2). */
export const UPDATE_GROUPS: readonly { kind: UpdateKind; title: string }[] = [
  { kind: 'moved', title: 'Club promoted / relegated' },
  { kind: 'size', title: 'League size changed' },
  { kind: 'joined', title: 'New club appears' },
  { kind: 'renamed', title: 'Club renamed / new short name' },
  { kind: 'final-table', title: 'New season final tables' },
  { kind: 'kit', title: 'Kit / sponsor / kit-maker change' },
  { kind: 'left', title: 'Club removed / dissolved' },
  { kind: 'season', title: 'New season' },
  { kind: 'founded', title: 'Founding year changed' },
  { kind: 'decided', title: 'Decided about clubs since' },
  { kind: 'league', title: 'New league in the source' },
  { kind: 'squad', title: 'Squad list changed' },
];

/** How each kind stands unless something of it is pinned (SMART.md §3.2; the last five, which the paper's table does not have, are Claude's). */
const STATUS: Readonly<Record<UpdateKind, UpdateStatus>> = {
  moved: 'auto', size: 'needs', joined: 'queue', renamed: 'auto', 'final-table': 'auto', kit: 'queue', left: 'needs',
  league: 'queue', season: 'auto', squad: 'queue', founded: 'auto', decided: 'auto',
};

/** What a batch notes while it is applied. */
export interface ApplyNotes {
  /** What could not be done, as sentences. */
  notes: string[];
  /** Designs whose made clubs get their places in the table as the season starts again. */
  tables: Set<string>;
  /** Made clubs that came into a design in this batch, by their ids in the world database -> that design. */
  moved: Map<string, string>;
}

/** One change of the list. */
export interface UpdateItem {
  /** The change's key in the reading (`moved:<club>`), or one of the list's own (`decided:<design>`, `last:<club>`). */
  key: string;
  kind: UpdateKind;
  status: UpdateStatus;
  /** The change, in words. */
  text: string;
  /** What applying it does to the project and to the files, in words. */
  does: string[];
  /** What it leaves alone, or would overwrite, because it was set by hand. */
  pinned: string[];
  /** A change of the reading names it. False: the project differs from the file for another reason. */
  read: boolean;
  /** The designs it changes. */
  designs: string[];
  apply: (state: ProjectState, notes: ApplyNotes) => ProjectState;
}

/** A change of the reading an update does not apply, with why. */
export interface UpdateInfo {
  kind: WorldChangeKind;
  text: string;
  why: string;
}

export interface UpdatePlan {
  /** The snapshot the project was built from, and the one the file is as. Null where none is known. */
  from: string | null;
  to: string | null;
  /** True when the reading the project was built from was there to compare with. */
  compared: boolean;
  /** What can be applied, group by group. */
  items: UpdateItem[];
  /** Changes of the reading that touch nothing in the project, or that an update does not apply. */
  info: UpdateInfo[];
  /** Changes of the reading the project has already. */
  settled: number;
  /** Imported leagues that cannot be set against the file, with why. */
  skipped: { design: string; name: string; why: string }[];
}

/** What a plan is made from besides the project: the working data of the project, and the file as it is today. */
export interface UpdateEnv {
  ctx: Ctx;
  world: WorldData;
  working: Pick<Working, 'leagues' | 'clubs'>;
}

type LeagueDesign = Extract<Design, { kind: 'league' }> & { imported: ImportedFrom };

/** An imported league of the project, with its competition in the file. */
interface League {
  design: LeagueDesign;
  comp: WorldCompetition;
  season: WorldSeason;
  inSeason: ReadonlySet<string>;
  draft: ImportDraft;
}

/** One way a club is in a league, or stops being in it. */
interface Step {
  league: League;
  form: 'team' | 'flag' | 'made';
  team?: number;
  flag?: FlaggedClub;
}

const sameList = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isLeague = (d: Design): d is LeagueDesign => d.kind === 'league' && d.imported !== undefined;
const cleaned = (name: string): string => name.trim().replace(/\s+/g, ' ');
const quoted = (names: readonly string[]): string => names.join(', ');

// ---------------------------------------------------------------------------------------
// what one change does to the project

const changeLeague = (state: ProjectState, design: string, change: (d: LeagueDesign) => LeagueDesign): ProjectState =>
  updateDesign(state, design, (d) => (isLeague(d) ? change(d) : d));

/** A club of the game goes into an imported league. */
function putIn(state: ProjectState, design: string, team: number): ProjectState {
  return changeLeague(state, design, (d) => ({
    ...d,
    league: { ...d.league, clubs: [...new Set([...(d.league?.clubs ?? []), team])] },
    imported: { ...d.imported, teams: [...new Set([...d.imported.teams, team])] },
  }));
}

/** A club of the game goes out of an imported league. In the game it is then where FET has it. */
function takeOut(state: ProjectState, design: string, team: number): ProjectState {
  return changeLeague(state, design, (d) => ({
    ...d,
    league: { ...d.league, clubs: (d.league?.clubs ?? []).filter((t) => t !== team) },
    imported: { ...d.imported, teams: d.imported.teams.filter((t) => t !== team) },
  }));
}

/** A club is noted on a league as left out, or the note about it is changed. */
function setFlag(state: ProjectState, design: string, flag: FlaggedClub): ProjectState {
  return changeLeague(state, design, (d) => {
    const at = d.imported.flagged.findIndex((f) => f.id === flag.id);
    const flagged = at === -1 ? [...d.imported.flagged, flag] : d.imported.flagged.map((f, i) => (i === at ? flag : f));
    return { ...d, imported: { ...d.imported, flagged } };
  });
}

function dropFlag(state: ProjectState, design: string, club: string): ProjectState {
  return changeLeague(state, design, (d) => (d.imported.flagged.some((f) => f.id === club)
    ? { ...d, imported: { ...d.imported, flagged: d.imported.flagged.filter((f) => f.id !== club) } }
    : d));
}

/** The three letters the clubs of a league have, a made club's own left out. */
function takenAbbr3(ctx: Ctx, design: Design, without: string): Set<string> {
  const taken = new Set<string>();
  const league = leagueIdOf(design);
  const made = new Set((design.clubs ?? []).map((c) => c.spec.teamId));
  for (const link of league === null ? [] : ctx.links.get(league) ?? []) {
    const abbr = made.has(link.teamId) ? undefined : text(ctx, `TeamName_Abbr3_${link.teamId}`);
    if (abbr) taken.add(abbr);
  }
  for (const club of design.clubs ?? []) if (club.source !== without) taken.add(club.names.abbr3);
  return taken;
}

/**
 * A club CompForge makes goes from one imported league to another: the same club, with its
 * ids, its players and its names. Only its three letters change, when a club of the new league
 * has them. Rivals that were picked by hand stay, on both sides.
 */
function moveMade(env: UpdateEnv, state: ProjectState, source: string, from: string, to: string, notes: ApplyNotes): ProjectState {
  const club = state.designs.find((d) => d.id === from)?.clubs?.find((c) => c.source === source);
  const target = state.designs.find((d) => d.id === to);
  if (!club || !target || !isLeague(target) || madeClubsOf({ ...state, designs: [target] }).some((c) => c.source === source)) return state;
  const taken = takenAbbr3(env.ctx, target, source);
  const names = taken.has(club.names.abbr3) ? { ...club.names, abbr3: clubNames(club.names.full, null, taken).abbr3 } : club.names;
  const league = leagueIdOf(target);
  const moved: MadeClub = { ...club, names, spec: { ...club.spec, ...(league !== null ? { leagueId: league } : {}) } };
  let next = updateDesign(state, from, (d) => {
    const left = withRivals(env.ctx, (d.clubs ?? []).filter((c) => c.source !== source));
    const { clubs: _clubs, ...rest } = d;
    return { ...rest, ...(left.length > 0 ? { clubs: left } : {}) } as Design;
  });
  next = updateDesign(next, to, (d) => ({ ...d, clubs: withRivals(env.ctx, [...(d.clubs ?? []), moved]) }) as Design);
  notes.tables.add(from).add(to);
  notes.moved.set(source, to);
  return dropFlag(next, to, source);
}

/** A club that is not in the game is made for its league, like the club the rule gives it. */
function make(env: UpdateEnv, state: ProjectState, design: string, club: WorldClub, notes: ApplyNotes): ProjectState {
  const done = makeClubs(env.ctx, state, env.world, env.working, design, new Map(), new Set([club.id]));
  if (done.ok && done.made === 1) {
    notes.tables.add(design);
    notes.moved.set(club.id, design);
    return done.state;
  }
  const why = done.ok ? done.failed.map((f) => f.why).join(' ') : done.why;
  notes.notes.push(`${club.name} could not be made (${why}). It is noted on its league as not in the game.`);
  return setFlag(state, design, { id: club.id, name: club.name, why: 'missing' });
}

/** A club CompForge makes is taken out of the project. Nothing of it stays, the note on its league neither. */
function unmake(env: UpdateEnv, state: ProjectState, design: string, source: string, notes: ApplyNotes): ProjectState {
  notes.tables.add(design);
  return dropFlag(unmakeClubs(env.ctx, state, design, new Set([source])), design, source);
}

const changeMade = (state: ProjectState, design: string, source: string, change: (club: MadeClub) => MadeClub): ProjectState =>
  updateDesign(state, design, (d) => ({ ...d, clubs: (d.clubs ?? []).map((c) => (c.source === source ? inOrder(change(c)) : c)) }) as Design);

/** The made clubs of a design with their places in the table as the season starts: their places in the order of the newest season. */
function withTablePlaces(env: UpdateEnv, state: ProjectState, design: string): ProjectState {
  const d = state.designs.find((x) => x.id === design);
  const comp = d?.imported ? env.world.competitions.find((c) => c.id === d.imported!.competition) : undefined;
  const season = comp ? latestSeason(comp) : undefined;
  if (!d?.clubs || !season) return state;
  const place = new Map(strengthOrder(season).clubs.map((id, i) => [id, i + 1]));
  if (d.clubs.every((c) => (place.get(c.source) ?? c.spec.tablePosition) === c.spec.tablePosition)) return state;
  return updateDesign(state, design, (x) => ({
    ...x, clubs: (x.clubs ?? []).map((c) => (place.has(c.source) && place.get(c.source) !== c.spec.tablePosition ? { ...c, spec: { ...c.spec, tablePosition: place.get(c.source)! } } : c)),
  }) as Design);
}

/** The draft of an imported league against the project as it is now: what the file says it should be. */
function draftOf(env: UpdateEnv, state: ProjectState, design: string): ImportDraft | null {
  const comp = state.designs.find((d) => d.id === design)?.imported?.competition;
  return comp === undefined ? null : planImport(env.ctx, state, env.world, comp)?.draft ?? null;
}

/**
 * Last season as the file has it: the places the league keeps, and where the clubs CompForge
 * makes finished. `only` names the made clubs it is done for; without it, every made club but
 * the ones `skip` names.
 */
function lastSeason(env: UpdateEnv, state: ProjectState, design: string, clubs: { only?: ReadonlySet<string>; skip?: ReadonlySet<string> }, places: boolean): ProjectState {
  const draft = draftOf(env, state, design);
  if (!draft) return state;
  const last = new Map(draft.madeLast.map((m) => [m.club, m]));
  return changeLeague(state, design, (d) => {
    const made = d.clubs?.map((club) => {
      const now = last.get(club.source);
      if (!now || (clubs.only && !clubs.only.has(club.source)) || clubs.skip?.has(club.source) || hasLastPlace(club, now.place, now.in)) return club;
      return withLastPlace(club, now.place, now.in);
    });
    return {
      ...d,
      ...(places ? { options: { ...d.options, lastSeason: draft.lastSeason.places }, imported: { ...d.imported, lastSeason: draft.lastSeason.season } } : {}),
      ...(made ? { clubs: made } : {}),
    };
  });
}

/** What follows from a batch's changes without being one of them. */
function settle(env: UpdateEnv, state: ProjectState, notes: ApplyNotes): ProjectState {
  let next = state;
  for (const design of notes.tables) next = withTablePlaces(env, next, design);
  // A club that came into a league in this batch: where it finished last season is read for that league.
  const arrived = new Map<string, Set<string>>();
  for (const [source, design] of notes.moved) arrived.set(design, (arrived.get(design) ?? new Set()).add(source));
  for (const [design, sources] of arrived) next = lastSeason(env, next, design, { only: sources }, false);
  return next;
}

// ---------------------------------------------------------------------------------------
// the plan

/** True when anything of a design names the team by hand: a "Pick teams" row, a place of last season, a pool. */
function namesTeam(design: Design, team: number): boolean {
  const inside = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(inside);
    if (typeof value !== 'object' || value === null) return false;
    return Object.entries(value).some(([key, v]) => (key === 'teams' && Array.isArray(v) && v.includes(team)) || inside(v));
  };
  if (inside(design.options)) return true;
  if ((design.lastSeason ?? []).some((list) => list.includes(team))) return true;
  return (design.pools ?? []).some((list) => list.some((p) => p.team === team));
}

const tierWords = (league: League): string => `${league.design.name}${league.comp.tier === null ? '' : ` (tier ${league.comp.tier})`}`;

/**
 * What an update would do: the project set against the file as it is today, each difference
 * named by the change of the reading that explains it. `base` is the reading the project was
 * built from, with today's decisions about clubs laid over it; null when it is not there.
 */
export function planUpdate(env: UpdateEnv, state: ProjectState, base: WorldData | null, snapshots: { from: string | null; to: string | null } = { from: null, to: null }): UpdatePlan {
  const { ctx, world } = env;
  const byId = new Map(world.clubs.map((c) => [c.id, c]));
  const changes = base ? diffWorld(base, world) : [];
  const byKey = new Map(changes.map((c) => [c.key, c]));
  const used = new Set<string>();
  const read = (...keys: string[]): WorldChange | undefined => {
    const hit = keys.map((k) => byKey.get(k)).find((c) => c !== undefined);
    if (hit) used.add(hit.key);
    return hit;
  };

  // The imported leagues, each with what the file says it should be.
  const leagues: League[] = [];
  const skipped: UpdatePlan['skipped'] = [];
  for (const design of state.designs) {
    if (!isLeague(design)) continue;
    const comp = world.competitions.find((c) => c.id === design.imported.competition);
    const season = comp ? latestSeason(comp) : undefined;
    const plan = comp ? planImport(ctx, state, world, comp.id) : null;
    if (!comp || !season || !plan?.draft) {
      skipped.push({ design: design.id, name: design.name, why: !comp ? 'The file does not have its competition any more.' : plan?.blocker?.text ?? 'The file lists no clubs for it.' });
      continue;
    }
    leagues.push({ design, comp, season, inSeason: new Set(season.clubs), draft: plan.draft });
  }
  const leagueOfComp = new Map(leagues.map((l) => [l.comp.id, l]));

  const teamOf = (club: WorldClub): number | null => {
    const team = mappedTeam(club);
    return team !== null && ctx.teams.has(team) ? team : null;
  };
  // team -> the club of the file that is that team: one a league of the project lists first.
  const clubOfTeam = new Map<number, string>();
  const listed = new Set(leagues.flatMap((l) => l.season.clubs));
  for (const pass of [true, false]) {
    for (const club of world.clubs) {
      const team = listed.has(club.id) === pass ? teamOf(club) : null;
      if (team !== null && !clubOfTeam.has(team)) clubOfTeam.set(team, club.id);
    }
  }
  const madeAt = new Map(state.designs.flatMap((d) => (d.clubs ?? []).map((c) => [c.source, { design: d, club: c }] as const)));
  const nameOf = (id: string): string => byId.get(id)?.name ?? madeAt.get(id)?.club.names.full ?? id;

  const items: UpdateItem[] = [];
  const add = (item: Omit<UpdateItem, 'status' | 'pinned' | 'read'> & Partial<Pick<UpdateItem, 'status' | 'pinned' | 'read'>>): void => {
    items.push({ status: STATUS[item.kind], pinned: [], read: false, ...item });
  };

  // ---- where each club arrives and where it leaves, league by league
  const arrive = new Map<string, Step[]>();
  const leave = new Map<string, Step[]>();
  const push = (map: Map<string, Step[]>, club: string, step: Step): void => {
    map.set(club, [...(map.get(club) ?? []), step]);
  };
  /** What was decided about the clubs of a league since: sentences, and what makes the project agree. */
  const decided = new Map<string, { league: League; says: string[]; steps: ((s: ProjectState) => ProjectState)[] }>();
  const decide = (league: League, says: string, step: (s: ProjectState) => ProjectState): void => {
    const d = decided.get(league.design.id) ?? { league, says: [], steps: [] };
    d.says.push(says);
    d.steps.push(step);
    decided.set(league.design.id, d);
  };

  for (const league of leagues) {
    const { design, draft, season } = league;
    const id = design.id;
    const imp = design.imported;
    const seasonClubOf = new Map<number, string>();
    for (const clubId of season.clubs) {
      const club = byId.get(clubId);
      const team = club ? teamOf(club) : null;
      if (team !== null && !seasonClubOf.has(team)) seasonClubOf.set(team, clubId);
    }
    for (const team of draft.clubs) {
      const club = seasonClubOf.get(team);
      if (!imp.teams.includes(team) && club !== undefined) push(arrive, club, { league, form: 'team', team });
    }
    for (const team of imp.teams) {
      if (draft.clubs.includes(team)) continue;
      const club = clubOfTeam.get(team);
      if (club !== undefined) push(leave, club, { league, form: 'team', team });
      else decide(league, `${teamName(ctx, team)} is not what the file says a club of it is any more: it goes out of the league.`, (s) => takeOut(s, id, team));
    }
    for (const flag of draft.flagged) {
      const was = imp.flagged.find((f) => f.id === flag.id);
      if (!was || was.why !== flag.why || was.name !== flag.name) push(arrive, flag.id, { league, form: 'flag', flag });
    }
    for (const flag of imp.flagged) {
      if (!draft.flagged.some((f) => f.id === flag.id) && !(design.clubs ?? []).some((c) => c.source === flag.id)) push(leave, flag.id, { league, form: 'flag', flag });
    }
    for (const club of draft.elsewhere) push(arrive, club, { league, form: 'made' });
    for (const club of design.clubs ?? []) if (!league.inSeason.has(club.source)) push(leave, club.source, { league, form: 'made' });
  }

  const others = (team: number, without: readonly string[]): string[] => state.designs.filter((d) => !without.includes(d.id) && namesTeam(d, team)).map((d) => d.name);
  const tables = missingClubTables(ctx.db).length === 0;
  // The clubs a league still has to make, each with the club the rule makes it like: worked out once for a league.
  const toMakeOf = new Map<string, ReturnType<typeof planClubs>>();
  const toMake = (design: string, club: string) => {
    if (!toMakeOf.has(design)) toMakeOf.set(design, planClubs(ctx, state, world, env.working, design));
    return toMakeOf.get(design)?.toMake.find((c) => c.id === club);
  };

  for (const club of new Set([...arrive.keys(), ...leave.keys()])) {
    let into = arrive.get(club) ?? [];
    let out = leave.get(club) ?? [];
    const name = nameOf(club);

    // A change inside one league is something that was decided about the club, or its name.
    for (const a of [...into]) {
      const id = a.league.design.id;
      const twin = out.find((l) => l.league === a.league);
      const was = a.form === 'flag' ? a.league.design.imported.flagged.find((f) => f.id === club) : undefined;
      if (twin) {
        if (a.form === 'team') decide(a.league, `${name} is in the game now, as ${teamName(ctx, a.team!)}: it goes into the league.`, (s) => putIn(dropFlag(s, id, club), id, a.team!));
        else if (a.form === 'flag') decide(a.league, `${name} is not ${teamName(ctx, twin.team!)} of the game any more: that club goes out of the league, and ${name} is noted as left out.`, (s) => setFlag(takeOut(s, id, twin.team!), id, a.flag!));
        out = out.filter((l) => l !== twin);
      } else if (was && was.why === a.flag!.why) {
        // Only its name is another: the club was renamed in the file.
        const change = read(`renamed:${club}`);
        add({
          key: `renamed:${club}`, kind: 'renamed', read: change !== undefined, designs: [id],
          text: change ? describeWorldChange(change) : `${was.name} is called ${a.flag!.name} in the file.`,
          does: [`It is not in the game: only the note about it on ${a.league.design.name} gets the new name.`],
          apply: (s) => setFlag(s, id, a.flag!),
        });
      } else if (was) {
        decide(a.league, `${name} is noted for another reason now: ${a.flag!.why === 'missing' ? 'it is not in the game' : a.flag!.why === 'review' ? 'somebody has to look at it' : 'its club of the game is another club of the league already'}.`, (s) => setFlag(s, id, a.flag!));
      } else continue;
      into = into.filter((x) => x !== a);
    }

    const to = into[0];
    const from = out[0];
    if (to && from) {
      // ---- from one imported league to another
      const [a, b] = [from.league, to.league];
      const change = read(`moved:${club}`, `joined:${club}`, `left:${club}`);
      const up = a.comp.tier !== null && b.comp.tier !== null && a.comp.tier !== b.comp.tier ? (b.comp.tier < a.comp.tier ? 'went up' : 'went down') : 'moved';
      const sentence = change?.kind === 'moved' ? describeWorldChange(change) : `${name} ${up} from ${tierWords(a)} to ${tierWords(b)}.`;
      const made = madeAt.get(club);
      const team = made?.club.spec.teamId ?? to.team ?? from.team;
      const does: string[] = [];
      const pinned: string[] = [];
      let apply: UpdateItem['apply'];
      if (to.form === 'made' && made) {
        const place = lastTable(a.comp)?.rows.find((r) => r.clubId === club)?.position;
        does.push(`leagueteamlinks.txt: its row is written with league ${leagueIdOf(b.design) ?? '?'} (${b.design.name}). It stays the club CompForge made: its team id, its players and its names are the same.`);
        does.push(place !== undefined
          ? `Last season it finished ${ordinal(place)} in ${a.design.name}: its row gets that league as the one it came from and that place, as the game has it for a club that changed league.`
          : `The file has no place of last season for it in ${a.design.name}, so the like-club's place stays.`);
        does.push(`Its place in the table as the season starts follows ${b.season.label}.`);
        const pickers = (a.design.clubs ?? []).filter((c) => c.rival === made.club.spec.teamId).length;
        if (pickers > 0) pinned.push(`${plural(pickers, 'club')} of ${a.design.name} ${pickers === 1 ? 'has' : 'have'} it as the rival you picked: that stays.`);
        if (made.club.rival !== undefined) pinned.push('The rival you picked for it stays.');
        apply = (s, notes) => moveMade(env, s, club, a.design.id, b.design.id, notes);
      } else if (to.form === 'team' && to.team !== undefined) {
        does.push(`leagueteamlinks.txt: ${teamName(ctx, to.team)} goes out of league ${leagueIdOf(a.design) ?? '?'} and into league ${leagueIdOf(b.design) ?? '?'}. Its other cells stay as FET exported them.`);
        const t = to.team;
        apply = (s) => putIn(from.form === 'team' ? takeOut(s, a.design.id, t) : dropFlag(s, a.design.id, club), b.design.id, t);
      } else {
        does.push(`It is not in the game: the note about it goes from ${a.design.name} to ${b.design.name}. It can be made on the panel of ${b.design.name}.`);
        const flag = to.flag ?? { id: club, name, why: 'missing' as const };
        apply = (s) => setFlag(from.form === 'team' && from.team !== undefined ? takeOut(s, a.design.id, from.team) : dropFlag(s, a.design.id, club), b.design.id, flag);
      }
      does.push('The league badge on the sleeves of its kits is left as it is.');
      does.push('A cup that takes whole leagues takes it with its new league by itself.');
      const named = team === undefined ? [] : others(team, [a.design.id, b.design.id]);
      if (named.length > 0) does.push(`It is named by hand in ${quoted(named)}: it stays there.`);
      add({ key: `moved:${club}`, kind: 'moved', read: change !== undefined, designs: [a.design.id, b.design.id], text: sentence, does, pinned, apply });
    } else if (to) {
      // ---- new to a league of the project
      const b = to.league;
      const id = b.design.id;
      const change = read(`joined:${club}`, `moved:${club}`);
      const world_ = byId.get(club);
      if (!change && to.form !== 'made') {
        // The reading does not have it as new: something was decided about it, or the project never took it over.
        if (to.form === 'team') decide(b, `${name} is in the game, as ${teamName(ctx, to.team!)}: it goes into the league.`, (s) => putIn(s, id, to.team!));
        else decide(b, `${name} is in the league in the file and ${to.flag!.why === 'review' ? 'somebody has to look at it' : 'is not in the game'}: it is noted on the league.`, (s) => setFlag(s, id, to.flag!));
        continue;
      }
      const sentence = change?.kind === 'joined' ? describeWorldChange(change)
        : change?.kind === 'moved' ? `${describeWorldChange(change)} ${change.from.name} is not in your project, so the club is new to it.`
        : `${name} is in ${b.design.name} in the file, and is made for another league of your project.`;
      if (to.form === 'team' && to.team !== undefined) {
        const t = to.team;
        add({
          key: `joined:${club}`, kind: 'joined', read: true, designs: [id], text: sentence,
          does: [`It is in the game as ${teamName(ctx, t)}: leagueteamlinks.txt gets it in league ${leagueIdOf(b.design) ?? '?'}. Its other cells stay as FET exported them.`],
          apply: (s) => putIn(s, id, t),
        });
      } else if (to.form === 'flag' && world_) {
        const wanted = toMake(id, club);
        const like = wanted?.like ?? null;
        if (wanted && like !== null && tables) {
          add({
            key: `joined:${club}`, kind: 'joined', read: true, designs: [id], text: sentence,
            does: [
              `It is not in the game: it is made like ${teamName(ctx, like)}, the club the rule gives it. To make it like another club, leave this unticked and make it on the panel of ${b.design.name}.`,
              `Rows in the tables a club has rows in, a team id from 20000 and ${wanted.listed === 0 ? "the like-club's players under their own names" : `${plural(wanted.listed, 'player')} from its squad list`}; four names to add in FET.`,
            ],
            apply: (s, notes) => make(env, s, id, world_, notes),
          });
        } else {
          const why = to.flag!.why === 'review' ? 'Somebody has to look at it first: it may be a club of the game.'
            : !tables ? 'The squads of the game are not read yet, so it cannot be made here.'
            : 'There is no club of the game to make it like.';
          add({
            key: `joined:${club}`, kind: 'joined', read: true, designs: [id], text: sentence,
            does: [`${why} It is noted on ${b.design.name} as left out, and can be made on its panel.`],
            apply: (s) => setFlag(s, id, to.flag!),
          });
        }
      }
    } else if (from) {
      // ---- gone from a league of the project
      const a = from.league;
      const id = a.design.id;
      const change = read(`left:${club}`, `moved:${club}`);
      const sentence = change?.kind === 'left' ? describeWorldChange(change)
        : change?.kind === 'moved' ? `${describeWorldChange(change)} ${change.to.name} is not in your project, so the club is gone from it.`
        : `${name} is not in ${a.design.name} in the file any more.`;
      const made = madeAt.get(club);
      if (from.form === 'made' && made) {
        const players = Array.isArray(made.club.spec.squad) ? made.club.spec.squad.length : 0;
        const pickers = (a.design.clubs ?? []).filter((c) => c.rival === made.club.spec.teamId).map((c) => c.names.full);
        const named = others(made.club.spec.teamId, [id]);
        add({
          key: `left:${club}`, kind: 'left', read: change !== undefined, designs: [id], text: sentence,
          does: [
            `It is a club CompForge makes: it is taken out of the project, with its ${plural(players, 'player')} and its names. Its team id ${made.club.spec.teamId} is free again.`,
            ...(named.length > 0 ? [`It is named by hand in ${quoted(named)}: take it out there too, or the validator holds the export.`] : []),
          ],
          pinned: [
            ...(made.club.rival !== undefined || made.club.lastAs !== undefined ? ['What you picked for it (its rival, the place it takes) goes with it.'] : []),
            ...(pickers.length > 0 ? [`${quoted(pickers)} ${pickers.length === 1 ? 'has' : 'have'} it as the rival you picked: that pick goes, and the rule gives ${pickers.length === 1 ? 'it' : 'them'} a rival.`] : []),
            ...(made.club.spec.kits !== undefined ? ['Its painted kits go with it.'] : []),
          ],
          apply: (s, notes) => unmake(env, s, id, club, notes),
        });
      } else if (from.form === 'team' && from.team !== undefined) {
        const t = from.team;
        const home = [...ctx.links].find(([league, links]) => league !== leagueIdOf(a.design) && links.some((l) => l.teamId === t))?.[0];
        add({
          key: `left:${club}`, kind: 'left', read: change !== undefined, designs: [id], text: sentence,
          does: [`leagueteamlinks.txt: ${teamName(ctx, t)} goes out of league ${leagueIdOf(a.design) ?? '?'}. In the game it is then where FET has it${home === undefined ? '' : ` (${leagueName(ctx, home)})`}.`],
          pinned: (a.design.league?.clubs ?? []).includes(t) ? [] : ['You took it out of the league by hand already: only the note of the import changes.'],
          apply: (s) => takeOut(s, id, t),
        });
      } else {
        add({
          key: `left:${club}`, kind: 'left', read: change !== undefined, designs: [id], text: sentence,
          does: [`It is not in the game: only the note about it on ${a.design.name} goes.`],
          apply: (s) => dropFlag(s, id, club),
        });
      }
    }
  }

  // ---- what was decided about clubs since, league by league
  for (const { league, says, steps } of decided.values()) {
    add({
      key: `decided:${league.design.id}`, kind: 'decided', designs: [league.design.id],
      text: `${league.design.name}: ${says.join(' ')}`,
      does: ['leagueteamlinks.txt follows for the clubs of the game; a club that is left out is only noted on the league.'],
      apply: (s) => steps.reduce((acc, step) => step(acc), s),
    });
  }

  // ---- the league itself: its size, its season, last season's places
  for (const league of leagues) {
    const { design, draft, comp } = league;
    const id = design.id;
    const imp = design.imported;
    if (imp.clubs !== draft.teams) {
      const change = read(`size:${comp.id}`);
      const byHand = design.options.teams !== imp.clubs;
      add({
        key: `size:${comp.id}`, kind: 'size', read: change !== undefined, designs: [id],
        text: change ? describeWorldChange(change) : `${design.name} has ${plural(draft.teams, 'club')} in the file. Your project has it with ${imp.clubs}.`,
        does: [`Its table gets ${plural(draft.teams, 'place')} (standings.txt). The league has to have as many clubs as its table has places: while the two differ, the validator holds the export.`],
        pinned: byHand ? [`You set its table to ${plural(design.options.teams, 'place')} by hand. Ticked, this sets it to ${draft.teams}.`] : [],
        apply: (s) => changeLeague(s, id, (d) => ({
          ...d, options: { ...d.options, teams: draft.teams, recordPlaces: Math.min(d.options.recordPlaces, draft.teams) }, imported: { ...d.imported, clubs: draft.teams },
        })),
      });
    }
    if (imp.season !== draft.season) {
      const change = read(`season:${comp.id}`);
      add({
        key: `season:${comp.id}`, kind: 'season', read: change !== undefined, designs: [id],
        text: change ? describeWorldChange(change) : `${design.name}: the newest season in the file is ${draft.season}. Your project has its clubs of ${imp.season}.`,
        does: [`The project notes ${draft.season} as the season its clubs are of. leagueteamlinks.txt: the places of the clubs CompForge makes in the table as the season starts follow its order.`],
        apply: (s, notes) => {
          notes.tables.add(id);
          return changeLeague(s, id, (d) => ({ ...d, imported: { ...d.imported, season: draft.season } }));
        },
      });
    }
    // Last season: the kept places, and where the made clubs finished. A place that was taken by hand is pinned.
    const stale = (design.clubs ?? []).flatMap((club) => {
      const now = draft.madeLast.find((m) => m.club === club.source);
      return now && !hasLastPlace(club, now.place, now.in) ? [{ club, now }] : [];
    });
    const picked = stale.filter((s) => s.club.lastAs !== undefined && s.club.spec.lastPosition !== undefined);
    const free = stale.filter((s) => !picked.includes(s));
    const places = !sameList(design.options.lastSeason ?? [], draft.lastSeason.places) || imp.lastSeason !== draft.lastSeason.season;
    if (places || free.length > 0) {
      const change = read(`final-table:${comp.id}`);
      const kept = draft.lastSeason.places;
      const skip = new Set(picked.map((p) => p.club.source));
      add({
        key: `final-table:${comp.id}`, kind: 'final-table', read: change !== undefined, designs: [id],
        text: change ? describeWorldChange(change)
          : draft.lastSeason.season === null ? `${design.name}: the file has no final order of last season to read today.`
          : `${design.name}: last season (${draft.lastSeason.season}) is not in your project as the file has it.`,
        does: [
          ...(places ? [`initteams.txt: ${kept.length === 1 ? 'its first place is' : `its first ${kept.length} places are`} ${kept.map((team) => (team === -1 ? 'an empty place' : teamName(ctx, team))).join(', ')}.`] : []),
          ...(free.length > 0 ? [`leagueteamlinks.txt: last season's place of ${plural(free.length, 'club')} CompForge makes (${quoted(free.map((f) => `${f.club.names.full}: ${f.now.place === null ? "none of its own, the like-club's stays" : ordinal(f.now.place)}`))}).`] : []),
        ],
        pinned: picked.map((p) => `${p.club.names.full} keeps the place you picked for it (${ordinal(p.club.spec.lastPosition!)}).`),
        apply: (s) => lastSeason(env, s, id, { skip }, true),
      });
    }
    for (const { club, now } of picked) {
      add({
        key: `last:${club.source}`, kind: 'final-table', status: 'needs', designs: [id],
        text: `${club.names.full}: the file has ${now.place === null ? 'no place of last season for it' : `it ${ordinal(now.place)} last season`}. Your project has it ${ordinal(club.spec.lastPosition!)}, the place of ${nameOf(club.lastAs!)}, which you picked.`,
        does: [`leagueteamlinks.txt: its place of last season ${now.place === null ? "is the like-club's again" : `is ${ordinal(now.place)}`}.`],
        pinned: ['You picked whose place it takes. Ticked, the place of the file is written; your pick is kept and counts again when the file has no place for it.'],
        apply: (s) => lastSeason(env, s, id, { only: new Set([club.source]) }, false),
      });
    }
  }

  // ---- the clubs CompForge makes: their names, their colours, who makes their kits, when they were founded
  for (const { design, club } of madeAt.values()) {
    const now = byId.get(club.source);
    if (!now) continue;
    const id = design.id;
    const renamed = byKey.get(`renamed:${club.source}`);
    const names = clubNames(now.name, now.shortName, takenAbbr3(ctx, design, club.source));
    const fullName = cleaned(now.name);
    // A short name alone counts when the reading says it changed: three letters made at another time need not be today's.
    if (club.spec.name !== fullName || club.names.full !== names.full || (renamed?.kind === 'renamed' && renamed.shortName !== undefined && names.abbr3 !== club.names.abbr3)) {
      const next = club.spec.name !== fullName || club.names.full !== names.full ? names : { ...club.names, abbr3: names.abbr3 };
      add({
        key: `renamed:${club.source}`, kind: 'renamed', read: read(`renamed:${club.source}`) !== undefined, designs: [id],
        text: renamed ? describeWorldChange(renamed) : `${club.names.full} is called ${names.full} in the file.`,
        does: [
          `teams.txt: teamname is ${fullName}.`,
          `Names to add in FET for team ${club.spec.teamId}: ${next.full} · ${next.abbr15} · ${next.abbr10} · ${next.abbr3}${next.abbr3 === club.names.abbr3 ? '' : ` (its three letters were ${club.names.abbr3})`}.`,
        ],
        apply: (s) => changeMade(s, id, club.source, (c) => ({ ...c, names: next, spec: { ...c.spec, name: fullName } })),
      });
    }

    const colors = sourceColors({ colors: now.colors.filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 3) });
    const colorsChanged = colors.length > 0 && !same(colors, sourceColors(club.spec));
    const maker = now.kitMaker !== null && now.kitMaker !== (club.kitMaker ?? null) ? now.kitMaker : null;
    const sponsor = now.sponsor !== null && now.sponsor !== (club.sponsor ?? null) ? now.sponsor : null;
    if (colorsChanged || maker !== null || sponsor !== null) {
      const change = read(`kit:${club.source}`);
      const repaint = colorsChanged ? withSourceColors(ctx, club, colors) : null;
      const said = (v: string): string => (v === '' ? 'nobody' : v);
      const was = (v: string | undefined): string => (v === undefined ? 'your project has none noted' : `it was ${said(v)}`);
      const parts = [
        ...(colorsChanged ? [`its colours are ${quoted(colors)} (your project has ${quoted(sourceColors(club.spec)) || "the like-club's"})`] : []),
        ...(maker !== null ? [`its kit is made by ${said(maker)} (${was(club.kitMaker)})`] : []),
        ...(sponsor !== null ? [`the name on its shirt is ${said(sponsor)} (${was(club.sponsor)})`] : []),
      ];
      add({
        key: `kit:${club.source}`, kind: 'kit', read: change !== undefined, designs: [id],
        // A kit that was changed by hand is pinned: the change waits for a yes, and leaves that kit alone.
        ...(repaint && repaint.kept.length > 0 ? { status: 'needs' as const } : {}),
        text: change ? describeWorldChange(change) : `${club.names.full}: ${parts.join('; ')}.`,
        does: [
          ...(colorsChanged ? [club.spec.kits === undefined
            ? 'teams.txt: its colours. It has no painted kit, so no kit changes.'
            : 'teams.txt: its colours. teamkits.txt and the textures: the kits that are still as the rule painted them are painted by the rule again.'] : []),
          ...(maker !== null || sponsor !== null ? ['Who makes its kit and whose name is on its shirt are noted with the club. Nothing in an export is made from them yet.'] : []),
        ],
        pinned: repaint && repaint.kept.length > 0 ? [`Its ${quoted(repaint.kept)} ${repaint.kept.length === 1 ? 'kit was' : 'kits were'} changed or added by hand: ${repaint.kept.length === 1 ? 'it stays' : 'they stay'} as you made ${repaint.kept.length === 1 ? 'it' : 'them'}. "Paint it by rule again" on the Kits screen repaints ${repaint.kept.length === 1 ? 'it' : 'them'}.`] : [],
        apply: (s) => changeMade(s, id, club.source, (c) => {
          const painted = colorsChanged ? withSourceColors(ctx, c, colors).club : c;
          return { ...painted, ...(maker !== null ? { kitMaker: maker } : {}), ...(sponsor !== null ? { sponsor } : {}) };
        }),
      });
    }

    if (now.founded !== null && club.spec.founded !== now.founded) {
      const change = read(`founded:${club.source}`);
      const year = now.founded;
      add({
        key: `founded:${club.source}`, kind: 'founded', read: change !== undefined, designs: [id],
        text: change ? describeWorldChange(change) : `${club.names.full} was founded in ${year}, the file says. Your project has ${club.spec.founded ?? "the like-club's year"}.`,
        does: ['teams.txt: foundationyear.'],
        apply: (s) => changeMade(s, id, club.source, (c) => ({ ...c, spec: { ...c.spec, founded: year } })),
      });
    }
  }

  // ---- what the reading has besides: already in the project, or nothing an update applies
  const inProject = (club: string): boolean => madeAt.has(club) || listed.has(club)
    || leagues.some((l) => l.design.imported.flagged.some((f) => f.id === club));
  const info: UpdateInfo[] = [];
  let settled = 0;
  for (const change of changes) {
    if (used.has(change.key)) continue;
    const sentence = describeWorldChange(change);
    if (change.kind === 'league') {
      if (leagueOfComp.has(change.league.id)) settled++;
      else info.push({ kind: change.kind, text: sentence, why: 'It is not in your project. A league is imported on this screen, under its country.' });
    } else if (change.kind === 'squad') {
      info.push({
        kind: change.kind, text: sentence,
        why: madeAt.has(change.club.id) ? 'A club CompForge makes keeps the players it was made with: its squad list is not laid over them again.'
          : inProject(change.club.id) ? 'It is not a club CompForge makes, so its players are the game\'s.' : 'It touches nothing in your project.',
      });
    } else if ('club' in change ? inProject(change.club.id) : leagueOfComp.has(change.league.id)) {
      const game = 'club' in change && !madeAt.has(change.club.id) && (change.kind === 'renamed' || change.kind === 'kit' || change.kind === 'founded');
      if (game) info.push({ kind: change.kind, text: sentence, why: 'It is a club of the game, or one that is only noted as left out: its own name, kits and year stay.' });
      else settled++;
    } else {
      info.push({ kind: change.kind, text: sentence, why: 'It touches nothing in your project.' });
    }
  }

  const order = new Map(UPDATE_GROUPS.map((g, i) => [g.kind, i]));
  items.sort((a, b) => order.get(a.kind)! - order.get(b.kind)! || a.text.localeCompare(b.text, 'en'));
  return { from: snapshots.from, to: snapshots.to, compared: base !== null, items, info, settled, skipped };
}

/** The changes that are ticked unless Samer says otherwise: the automatic ones. */
export function tickedByDefault(plan: UpdatePlan): Set<string> {
  return new Set(plan.items.filter((i) => i.status === 'auto').map((i) => i.key));
}

// ---------------------------------------------------------------------------------------
// a batch: what it did, and undoing it

const light = (club: MadeClub): MadeClubLight => {
  const { squad: _squad, ...spec } = club.spec;
  return { ...club, spec };
};

function fieldOf(design: Design, path: PatchPath): unknown {
  const options = design.options as { teams?: unknown; recordPlaces?: unknown; lastSeason?: unknown };
  switch (path) {
    case 'options.teams': return options.teams ?? null;
    case 'options.recordPlaces': return options.recordPlaces ?? null;
    case 'options.lastSeason': return options.lastSeason ?? null;
    case 'league.clubs': return design.league?.clubs ?? null;
    case 'imported': return design.imported ?? null;
  }
}

function withField(design: Design, path: PatchPath, value: unknown): Design {
  const set = (key: string): Design => {
    const { [key]: _was, ...options } = design.options as unknown as Record<string, unknown>;
    return { ...design, options: value === null ? options : { ...options, [key]: value } } as unknown as Design;
  };
  switch (path) {
    case 'options.teams': return set('teams');
    case 'options.recordPlaces': return set('recordPlaces');
    case 'options.lastSeason': return set('lastSeason');
    case 'league.clubs': {
      const { clubs: _was, ...league } = design.league ?? {};
      return { ...design, league: value === null ? league : { ...league, clubs: value as number[] } };
    }
    case 'imported': {
      const { imported: _was, ...rest } = design;
      return (value === null ? rest : { ...rest, imported: value as ImportedFrom }) as Design;
    }
  }
}

const PATH_WORDS: Readonly<Record<PatchPath, string>> = {
  'options.teams': 'the size of its table', 'options.recordPlaces': 'how many places it keeps', 'options.lastSeason': "last season's places",
  'league.clubs': 'the clubs of the game in its league', imported: 'what the import noted about it',
};

/** What changed between two states of a project, design by design, and the made clubs that are gone. */
function patchOf(before: ProjectState, after: ProjectState): { patch: DesignPatch[]; removed: MadeClub[] } {
  const patch: DesignPatch[] = [];
  for (const b of before.designs) {
    const a = after.designs.find((d) => d.id === b.id);
    if (!a || a === b) continue;
    const fields = PATCH_PATHS.filter((path) => !same(fieldOf(b, path), fieldOf(a, path))).map((path) => ({ path, before: fieldOf(b, path), after: fieldOf(a, path) }));
    const order = { before: (b.clubs ?? []).map((c) => c.source), after: (a.clubs ?? []).map((c) => c.source) };
    const clubs: DesignPatch['clubs'] = [];
    for (const source of new Set([...order.before, ...order.after])) {
      const was = b.clubs?.find((c) => c.source === source);
      const is = a.clubs?.find((c) => c.source === source);
      if (was === is) continue;
      const [lb, la] = [was ? light(was) : null, is ? light(is) : null];
      if (!same(lb, la)) clubs.push({ source, before: lb, after: la });
    }
    const moved = !same(order.before, order.after);
    if (fields.length > 0 || clubs.length > 0 || moved) patch.push({ design: b.id, fields, ...(moved ? { order } : {}), clubs });
  }
  const still = new Set(madeClubsOf(after).map((c) => c.source));
  return { patch, removed: madeClubsOf(before).filter((c) => !still.has(c.source)) };
}

/** How many of the newest batches keep what undo needs. A club that was taken out is kept whole in it. */
export const UNDO_KEPT = 5;

/** The ticked changes of a plan carried out, in the plan's order, and what follows from them. Nothing is noted in the project. */
function carriedOut(env: UpdateEnv, state: ProjectState, plan: UpdatePlan, ticked: ReadonlySet<string>): { state: ProjectState; chosen: UpdateItem[]; notes: string[] } {
  const notes: ApplyNotes = { notes: [], tables: new Set(), moved: new Map() };
  const chosen = plan.items.filter((item) => ticked.has(item.key));
  let next = state;
  for (const item of chosen) next = item.apply(next, notes);
  return { state: settle(env, next, notes), chosen, notes: notes.notes };
}

/**
 * The project as some changes of a plan would leave it, with no batch and no line in the log:
 * for showing the rows a change touches before anything is applied (`rowsChanged`).
 */
export function previewUpdate(env: UpdateEnv, state: ProjectState, plan: UpdatePlan, ticked: ReadonlySet<string>): ProjectState {
  return carriedOut(env, state, plan, ticked).state;
}

export interface Applied {
  state: ProjectState;
  /** Null when the ticked changes changed nothing. */
  batch: UpdateBatch | null;
  /** What could not be done, as sentences. */
  notes: string[];
}

/**
 * Apply the ticked changes of a plan as one batch. The project that comes back has the batch
 * at the top of its history and a line in its log. It is built from the reading the plan ends
 * at once nothing of the plan is left to apply; until then it stays built from the older one,
 * so what is left is listed again.
 */
export function applyUpdate(env: UpdateEnv, state: ProjectState, base: WorldData | null, plan: UpdatePlan, ticked: ReadonlySet<string>, at: string): Applied {
  const { state: next, chosen, notes } = carriedOut(env, state, plan, ticked);
  const { patch, removed } = patchOf(state, next);
  if (patch.length === 0) return { state, batch: null, notes };

  const from = state.world?.snapshot ?? null;
  const left = planUpdate(env, next, base, plan).items.length;
  const to = left === 0 && plan.to !== null ? plan.to : from;
  const used = (state.updates ?? []).map((b) => Number(b.id.slice(1))).filter((n) => Number.isInteger(n));
  const batch: UpdateBatch = {
    id: `u${Math.max(0, ...used) + 1}`, at, from, to,
    changes: chosen.map((item) => ({ kind: item.kind, status: item.status, text: item.text })),
    patch, removed, check: null,
  };
  // Older batches keep their words and drop what undo needs.
  const older = (state.updates ?? []).map((b, i) => (i + 1 >= UNDO_KEPT && (b.patch.length > 0 || b.removed.length > 0) ? { ...b, patch: [], removed: [] } : b));
  const { world: _world, ...rest } = next;
  return {
    notes, batch,
    state: {
      ...rest, ...(to !== null ? { world: { snapshot: to } } : {}),
      updates: [batch, ...older].slice(0, UPDATES_KEPT),
      log: logged(next, { at, what: 'updated', batch: batch.id, changes: chosen.length, from, to }),
    },
  };
}

/** The project with what the checks said about a batch. */
export function withCheck(state: ProjectState, batch: string, check: UpdateCheck): ProjectState {
  return { ...state, updates: (state.updates ?? []).map((b) => (b.id === batch ? { ...b, check } : b)) };
}

/** The batch undo would take back: the newest one that was not undone, while it still has what undo needs. */
export function undoable(state: ProjectState): UpdateBatch | null {
  const newest = (state.updates ?? []).find((b) => b.undone === undefined);
  return newest && newest.patch.length > 0 ? newest : null;
}

/**
 * Undo the newest batch. Every part goes back to what it was before the batch, while it is
 * still as the batch left it. A part that was changed since is left as it is and named
 * (`UpdateBatch.undone.left`). The project is built from the reading it was built from before.
 */
export function undoUpdate(state: ProjectState, at: string): ProjectState {
  const batch = undoable(state);
  if (!batch) return state;
  const left: string[] = [];
  let designs = state.designs;
  const change = (id: string, fn: (d: Design) => Design): void => {
    designs = designs.map((d) => (d.id === id ? fn(d) : d));
  };

  // ---- the parts of each design
  for (const p of batch.patch) {
    const design = designs.find((d) => d.id === p.design);
    if (!design) {
      left.push(`A competition of the batch is not in the project any more (${p.design}).`);
      continue;
    }
    for (const f of p.fields) {
      const now = designs.find((d) => d.id === p.design)!;
      if (same(fieldOf(now, f.path), f.after)) change(p.design, (d) => withField(d, f.path, f.before));
      else left.push(`${design.name}: ${PATH_WORDS[f.path]} was changed since, so it stays.`);
    }
  }

  // ---- the made clubs, wherever they are now
  const where = (source: string): { design: Design; club: MadeClub } | undefined => {
    for (const design of designs) {
      const club = design.clubs?.find((c) => c.source === source);
      if (club) return { design, club };
    }
    return undefined;
  };
  const setClubs = (id: string, fn: (clubs: MadeClub[]) => MadeClub[]): void => change(id, (d) => {
    const clubs = fn(d.clubs ?? []);
    const { clubs: _was, ...rest } = d;
    return (clubs.length > 0 ? { ...rest, clubs } : rest) as Design;
  });
  const beforeAt = new Map<string, { design: string; club: MadeClubLight }>();
  const afterAt = new Map<string, { design: string; club: MadeClubLight }>();
  for (const p of batch.patch) {
    for (const c of p.clubs) {
      if (c.before) beforeAt.set(c.source, { design: p.design, club: c.before });
      if (c.after) afterAt.set(c.source, { design: p.design, club: c.after });
    }
  }
  for (const source of new Set([...beforeAt.keys(), ...afterAt.keys()])) {
    const [was, is, now] = [beforeAt.get(source), afterAt.get(source), where(source)];
    const name = (is ?? was)!.club.names.full;
    if (is) {
      // The batch left it in the project: it goes back, or goes, while it is still as the batch left it.
      if (!now || now.design.id !== is.design || !same(light(now.club), is.club)) {
        left.push(`${name} was changed since, so it stays as it is.`);
        continue;
      }
      setClubs(is.design, (clubs) => clubs.filter((c) => c.source !== source));
      if (was && designs.some((d) => d.id === was.design)) {
        const back: MadeClub = { ...was.club, spec: { ...was.club.spec, squad: now.club.spec.squad } };
        setClubs(was.design, (clubs) => [...clubs, back]);
      } else if (was) {
        setClubs(is.design, (clubs) => [...clubs, now.club]);
        left.push(`${name} stays where it is: the competition it came from is not in the project any more.`);
      }
    } else if (was) {
      // The batch took it out: it comes back whole, while its ids are still free.
      const whole = batch.removed.find((c) => c.source === source);
      const made = designs.flatMap((d) => d.clubs ?? []);
      const players = new Set(made.flatMap((c) => (Array.isArray(c.spec.squad) ? c.spec.squad.map((pl) => pl.playerId) : [])));
      const clash = !whole || now !== undefined || made.some((c) => c.spec.teamId === whole.spec.teamId)
        || (Array.isArray(whole.spec.squad) && whole.spec.squad.some((pl) => players.has(pl.playerId)));
      if (clash || !designs.some((d) => d.id === was.design)) {
        left.push(`${name} could not be put back: ${!whole ? 'the batch does not have it any more' : 'its ids were given to another club since, or its competition is gone'}.`);
        continue;
      }
      setClubs(was.design, (clubs) => [...clubs, whole]);
    }
  }
  // The order the made clubs were in.
  for (const p of batch.patch) {
    if (!p.order) continue;
    const at_ = new Map(p.order.before.map((source, i) => [source, i]));
    setClubs(p.design, (clubs) => [...clubs].sort((a, b) => (at_.get(a.source) ?? Number.MAX_SAFE_INTEGER) - (at_.get(b.source) ?? Number.MAX_SAFE_INTEGER)));
  }

  const { world: _world, ...rest } = state;
  const next: ProjectState = {
    ...rest, designs,
    // The reading it was built from before the batch, when the batch moved it on.
    ...(batch.to !== batch.from ? (batch.from !== null ? { world: { snapshot: batch.from } } : {}) : state.world ? { world: state.world } : {}),
    updates: (state.updates ?? []).map((b) => (b.id === batch.id ? { ...b, patch: [], removed: [], undone: { at, left } } : b)),
  };
  return { ...next, log: logged(next, { at, what: 'update-undone', batch: batch.id, changes: batch.changes.length, from: batch.to, to: batch.from }) };
}

/** The project built from that reading: said once, when the project agrees with it. */
export function withReading(state: ProjectState, snapshot: string): ProjectState {
  return state.world?.snapshot === snapshot ? state : { ...state, world: { snapshot } };
}

// ---------------------------------------------------------------------------------------
// the reading a project is set against

/** How many of the kept snapshots are tried for a project that names none. */
export const READINGS_TRIED = 3;

/**
 * The reading a project is set against, and how it was found:
 *   named    the project names it (`ProjectState.world`), and it is kept;
 *   agrees   the project names none that is kept, and is as this one has the world: the
 *            file as it is, or else the newest of the last few snapshots;
 *   reading  it is not read yet;
 *   gone     the project names one that is not kept any more, and agrees with none that is;
 *   none     the project names none, and agrees with none that is kept.
 * Without one (`gone`, `none`) the list is the project set against the file alone.
 */
export interface BaseReading {
  how: 'named' | 'agrees' | 'reading' | 'gone' | 'none';
  /** The snapshot. Null where there is none to compare with. */
  id: string | null;
  world: WorldData | null;
  /** Why the snapshot the project names could not be read, when it could not. */
  error?: string;
}

type Readings = ReadonlyMap<string, WorldData | { error: string }>;

const imports = (state: ProjectState): boolean => state.designs.some((d) => d.imported !== undefined);
const unread = (reading: WorldData | { error: string } | undefined): reading is { error: string } => reading !== undefined && 'error' in reading;
/** The snapshot a project names, when it is kept. */
const namedIn = (state: ProjectState, snapshots: Snapshots | null): string | undefined => {
  const named = state.world?.snapshot;
  return named !== undefined && snapshots?.kept.some((s) => s.id === named) ? named : undefined;
};
/** The last few snapshots that are kept, the newest first, without the one the file is equal to and the one the project names. */
const lastFew = (state: ProjectState, snapshots: Snapshots): string[] =>
  snapshots.kept.map((s) => s.id).filter((id) => id !== snapshots.current && id !== state.world?.snapshot).reverse().slice(0, READINGS_TRIED);

/**
 * The earlier readings a project needs read to find the one it is set against: the one it
 * names, and the last few that are kept when it names none or the one it names cannot be
 * read. The file as it is needs no reading of its own. `readings` are the ones read so far.
 */
export function readingsWanted(state: ProjectState, snapshots: Snapshots | null, readings: Readings = new Map()): string[] {
  if (!snapshots || !imports(state)) return [];
  const named = namedIn(state, snapshots);
  if (named === snapshots.current && named !== undefined) return [];
  if (named !== undefined && !unread(readings.get(named))) return [named];
  return [...(named !== undefined ? [named] : []), ...lastFew(state, snapshots)];
}

/**
 * `readings` are the earlier readings that are read already, by snapshot id, each with
 * today's decisions about clubs laid over it; a text stands for one that could not be read.
 */
export function baseReading(env: UpdateEnv, state: ProjectState, snapshots: Snapshots | null, readings: Readings): BaseReading {
  const current = snapshots?.current ?? null;
  const worldOf = (id: string): WorldData | { error: string } | undefined => (id === current ? env.world : readings.get(id));
  const named = namedIn(state, snapshots);
  let error: string | undefined;
  if (named !== undefined) {
    const world = worldOf(named);
    if (world === undefined) return { how: 'reading', id: named, world: null };
    if (!unread(world)) return { how: 'named', id: named, world };
    error = world.error;
  }
  // No reading the project names can be read: the newest one it agrees with is taken.
  const agrees = (world: WorldData): boolean => {
    const plan = planUpdate({ ...env, world }, state, null);
    return plan.items.length === 0 && plan.skipped.length === 0;
  };
  for (const id of [...(current !== null ? [current] : []), ...(snapshots && imports(state) ? lastFew(state, snapshots) : [])]) {
    const world = worldOf(id);
    if (world === undefined) return { how: 'reading', id, world: null };
    if (!unread(world) && agrees(world)) return { how: 'agrees', id, world };
  }
  return { how: state.world !== undefined ? 'gone' : 'none', id: null, world: null, ...(error !== undefined ? { error } : {}) };
}

// ---------------------------------------------------------------------------------------
// the rows a change touches

/** A row that goes or comes: what names it (`teamid 20016`; nothing for a line of a compdata file), and the line as it is written. */
export interface RowLine {
  row: string;
  line: string;
}

/** A row of a table that stays and changes: what names it, and the cells that differ. */
export interface RowChanged {
  row: string;
  cells: { column: string; before: string; after: string }[];
}

/** What a change does to one file of an export. */
export interface RowsChanged {
  /** `compdata/initteams.txt`, `squadfiles/teams.txt`, `strings_to_add.txt`. */
  file: string;
  /** Rows that go, and rows that come. */
  out: RowLine[];
  in: RowLine[];
  /** Rows that are there before and after, cell by cell. They are not in `out` and `in`, and a row key is not among their cells. */
  changed: RowChanged[];
  /** Rows that are there before and after under another row key, and the column that holds it. */
  rekeyed?: { column: string; rows: number };
}

/**
 * What names a row of a table for the eye: the team, the player or the kit slot it belongs
 * to. It is not the row key (`key`), which is the next free number whenever the clubs
 * CompForge makes are written: after a change the same number can be another club's row, so
 * a row is never followed by its key.
 */
const ROW_NAMES: Readonly<Record<string, { names: readonly string[]; key?: string }>> = {
  teams: { names: ['teamid'] },
  leagueteamlinks: { names: ['teamid'], key: 'artificialkey' },
  teamstadiumlinks: { names: ['teamid'] },
  default_mentalities: { names: ['teamid'], key: 'mentalityid' },
  default_teamsheets: { names: ['teamid'] },
  defaultteamdata: { names: ['teamid'] },
  formations: { names: ['teamid'], key: 'formationid' },
  teamkits: { names: ['teamtechid', 'teamkittypetechid', 'year'], key: 'teamkitid' },
  teamplayerlinks: { names: ['teamid', 'playerid'], key: 'artificialkey' },
  players: { names: ['playerid'] },
  playernames: { names: ['nameid'] },
  leagues: { names: ['leagueid'] },
  teamnationlinks: { names: ['teamid'] },
};
const STRING_COLUMNS = ['stringid', 'sourcetext'] as const;

type Row = readonly string[];

/**
 * The rows of a table that differ. A row that is there before and after under one name is one
 * row that changes; a name that two rows of a side share pairs nothing (29 formations of stock
 * belong to no team), and neither does a table whose rows nothing names.
 */
function tableRows(file: string, columns: readonly string[], before: readonly Row[], after: readonly Row[], spec: { names: readonly string[]; key?: string } | undefined): RowsChanged | null {
  const line = (row: Row): string => row.join('\t');
  const [linesBefore, linesAfter] = [new Set(before.map(line)), new Set(after.map(line))];
  const gone = before.filter((row) => !linesAfter.has(line(row)));
  const come = after.filter((row) => !linesBefore.has(line(row)));
  if (gone.length === 0 && come.length === 0) return null;
  const at = (spec?.names ?? []).map((name) => columns.indexOf(name));
  const named = spec !== undefined && at.every((i) => i !== -1);
  const nameOf = (row: Row): string => (named ? at.map((i) => `${columns[i]} ${row[i] ?? ''}`).join(', ') : '');
  const byName = (rows: readonly Row[]): Map<string, Row | null> => {
    const map = new Map<string, Row | null>();
    for (const row of named ? rows : []) map.set(nameOf(row), map.has(nameOf(row)) ? null : row);
    return map;
  };
  const [a, b] = [byName(gone), byName(come)];
  const keyAt = spec?.key === undefined ? -1 : columns.indexOf(spec.key);
  const paired = new Set<Row>();
  const changed: RowChanged[] = [];
  let rekeyed = 0;
  for (const [name, row] of a) {
    const other = b.get(name);
    if (!row || !other) continue;
    paired.add(row).add(other);
    if (keyAt !== -1 && (row[keyAt] ?? '') !== (other[keyAt] ?? '')) rekeyed++;
    const cells = columns.flatMap((column, i) => (i === keyAt || (row[i] ?? '') === (other[i] ?? '') ? [] : [{ column, before: row[i] ?? '', after: other[i] ?? '' }]));
    if (cells.length > 0) changed.push({ row: name, cells });
  }
  const lines = (rows: readonly Row[]): RowLine[] => rows.filter((row) => !paired.has(row)).map((row) => ({ row: nameOf(row), line: line(row) }));
  return { file, out: lines(gone), in: lines(come), changed, ...(rekeyed > 0 ? { rekeyed: { column: spec!.key!, rows: rekeyed } } : {}) };
}

/**
 * What differs between two states of the project in what an export writes, file by file: the
 * rows a change touches (SMART.md section 3.3: "nothing changes without a visible diff"). A
 * compdata file is set line against line. A table and the names to add are set row by row, so
 * a row that stays says which of its cells change. Compdata is only there while the validator
 * has no error, so `compdata` says whether it was compared, and `held` which side had the error.
 */
export function rowsChanged(before: Working, after: Working): { files: RowsChanged[]; compdata: boolean; held?: 'before' | 'after' | 'both' } {
  const files: RowsChanged[] = [];
  const compdata = before.files !== null && after.files !== null;
  const held = compdata ? undefined : before.files !== null ? 'after' : after.files !== null ? 'before' : 'both';
  if (before.files && after.files) {
    for (const f of Object.keys({ ...before.files, ...after.files }) as FileName[]) {
      const [a, b] = [before.files[f], after.files[f]];
      if (a === b) continue;
      const [la, lb] = [(a ?? '').split(/\r?\n/), (b ?? '').split(/\r?\n/)];
      const [sa, sb] = [new Set(la), new Set(lb)];
      const lines = (from: readonly string[], other: ReadonlySet<string>): RowLine[] => from.filter((l) => l !== '' && !other.has(l)).map((l) => ({ row: '', line: l }));
      const [out, into] = [lines(la, sb), lines(lb, sa)];
      if (out.length > 0 || into.length > 0) files.push({ file: exportCompdataFile(f), out, in: into, changed: [] });
    }
  }
  // A table only one side writes is set against the table as it was loaded, which the other side still has.
  const tableOf = (w: Working, name: string) => w.tables.find((t) => t.name === name) ?? w.db.tables.get(name.toLowerCase()) ?? w.db.tables.get(name);
  for (const name of new Set([...before.tables, ...after.tables].map((t) => t.name))) {
    const [a, b] = [tableOf(before, name), tableOf(after, name)];
    if (a === b) continue;
    const rows = tableRows(exportTableFile(name), (b ?? a)!.header, a?.rows ?? [], b?.rows ?? [], ROW_NAMES[name.toLowerCase()]);
    if (rows) files.push(rows);
  }
  const strings = tableRows(STRINGS_TO_ADD, STRING_COLUMNS, before.strings, after.strings, { names: ['stringid'] });
  if (strings) files.push(strings);
  return { files, compdata, ...(held ? { held } : {}) };
}
