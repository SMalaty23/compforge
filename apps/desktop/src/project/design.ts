/**
 * A project is the stock data plus the competitions Samer designs in the Builder.
 *
 * A design is small: which template, where it goes, its name and a handful of choices.
 * The engine turns those choices into a full template spec (calendar, zones, the rules
 * stock competitions of that kind carry) and the spec into compdata. Nothing here knows
 * about React or the disk.
 */
import {
  blocksFromOptions, cupFromOptions, cupPairFromOptions, groupsKnockoutFromOptions, WORLD_REGIONS, HALF_SEASON, halfSeasonFromOptions, leagueFromOptions, leaguePhaseFromOptions,
  OWN_TABLE, playoffFromOptions, preseasonFromOptions, readPathRows, relegationPlayoffFromOptions, splitLeagueFromOptions, superCupFromOptions, toInt,
  type BlocksOptions, type ClubNames, type ClubSpec, type CompetitionSpec, type CupOptions, type FillSpec, type GroupsKnockoutOptions, type Half,
  type HalfSeasonFinals, type LeagueOptions, type LeaguePhaseOptions, type Model, type NationalMember, type NationalTeamSpec, type NationSpec, type PathRow,
  type PlayoffOptions, type PoolClub, type PreseasonOptions,
  type RelegationPlayoffOptions, type SeasonWindow, type SplitLeagueOptions, type SuperCupOptions,
} from '@compforge/engine';

/**
 * What Samer chooses about a league that FET's database does not have yet (CLAUDE.md
 * section 4B). CompForge writes its row in `leagues` and moves its clubs to it in
 * `leagueteamlinks`; whatever is left out here is worked out (`project/league.ts`).
 */
export interface LeagueChoices {
  /** `leagueid` of the existing league its row is copied from. */
  like?: number;
  /** Tier inside its country: 1 is the top flight. */
  level?: number;
  /** Its `leaguename` in FET's table, when "<Country> <name> (<level>)" is not it. */
  tableName?: string;
  /** Team ids of the clubs that play in it. Each leaves the league it is in now. */
  clubs?: number[];
}

/** A club of an imported league that did not go into the design, because the game does not have it or nobody has said which club it is. */
export interface FlaggedClub {
  /** Its id in the world database. */
  id: string;
  name: string;
  /** `missing`: not in the game. `review`: a club of the game might be it, and somebody has to look. `taken`: another club of this league is the same club of the game. */
  why: 'missing' | 'review' | 'taken';
}

/**
 * Where a design came from, when it was imported from the world database (CLAUDE.md
 * section 9). It is what the import found on the day: nothing here is written to compdata.
 */
export interface ImportedFrom {
  /** The competition's id in the world database. */
  competition: string;
  /** Its country's id there (`EG`): with the competition it is the address of its Import screen. */
  country: string;
  /** Where the data came from, as the world database names it. */
  source: string;
  /** The season its clubs are of ("2026/27"). */
  season: string;
  /** How many clubs that season has. */
  clubs: number;
  /** Team ids of its clubs that were in the game, and so went into its league. What is changed in the Builder afterwards is not in here. */
  teams: number[];
  /** The clubs that were left out. They are flagged, never invented. */
  flagged: FlaggedClub[];
  /** The season last season's places were read from ("2025/26"), or null when the file has no final table. */
  lastSeason: string | null;
}

/**
 * A club CompForge makes (CLAUDE.md section 4B): a club of the world database that the game
 * does not have, written into FET's tables like a club of the game. It is kept whole, so the
 * project builds the same without the world database, and its ids never change once made
 * (its names are added in FET under its team id).
 */
export interface MadeClub {
  /** Its id in the world database. */
  source: string;
  /** What the engine's `addClub` is given. Its league is the design's own, whatever this says. */
  spec: ClubSpec;
  /**
   * `teamid` of the rival Samer picked for it: another club CompForge makes for the league,
   * or a club of the game. Left out, a rule picks (`project/clubs.ts`). `spec.rival` is what
   * is written into teams.txt either way.
   */
  rival?: number;
  /**
   * The club of the world database whose place of last season it takes: a club that finished
   * last season in the league and has left it (Samer, 4 Dec 2026: a club that came out of a
   * merger takes the place of the club it came out of). It counts only while the source has
   * no place of its own for this club (`project/clubs.ts`).
   */
  lastAs?: string;
  /**
   * The design whose league it finished last season in, when that is another league of the
   * project than its own: it came up or went down between two imported leagues (M5d). Its place
   * of last season is then its place there, and the league is written as the one it came from.
   */
  lastIn?: string;
  /**
   * Who makes its kit and whose name is on its shirt, as the source had them when the project
   * last took them over (M5d). `''`: the source says nobody. Left out: it never said. Nothing in
   * an export is made from them yet; they are kept so that an update can say what changed.
   */
  kitMaker?: string;
  sponsor?: string;
  /**
   * The rating its players were rated for (PLAYERS.md §4.1): each has a model player and a
   * target from it (`spec.squad`). Left out, its players are copies of the like-club's, as every
   * made club's were until 9 Dec 2026.
   */
  rating?: number;
  /** True when Samer typed the rating: it stays when the level changes, until he takes it back. */
  ratingTyped?: true;
  /** The four names the game shows for a team. They go into `strings_to_add.txt`. */
  names: ClubNames;
  /** What is not as the source has it: who kept a like-player's name, what stayed the like-club's. */
  notes: string[];
}

interface DesignBase {
  /** Stable handle inside the project (`d3`). Not written to compdata. */
  id: string;
  /** Path of the object it goes under: a nation, a confederation, or '' for the root. */
  parent: string;
  /** Its display name. A local name until the string exists in FET (CLAUDE.md section 4.9). */
  name: string;
  /** The league it is played in, when the database does not have that league yet. */
  league?: LeagueChoices;
  /** Set on a design that was imported from the world database. */
  imported?: ImportedFrom;
  /** The clubs CompForge makes for its league, in the order they were made. */
  clubs?: MadeClub[];
  /**
   * The league of the game whose team ratings its made clubs take (PLAYERS.md §4.1; Samer, 9 Dec
   * 2026: Egypt's is the Saudi Pro League). Left out, the league its own row is made like.
   */
  level?: number;
  /**
   * Last season's final places of each competition the design makes, champion first (initteams.txt;
   * ENTRY.md §5.4). It is what another competition reads when a season starts: a super cup takes the
   * winner. A league keeps its own list in its options (`lastSeason`), where an import writes it.
   */
  lastSeason?: number[][];
  /**
   * The clubs Samer adds to the pools of nations, for each competition the design makes
   * (teamnationlinks.txt; ENTRY.md §2.10). They are written under that competition's own list,
   * whose id is its asset id, as the Libertadores' clubs are under list 1003. Only the clubs of
   * a nation one of the competition's rows names are written (`poolOf`).
   */
  pools?: PoolClub[][];
}

/**
 * An Apertura and a Clausura: one design, two competitions (CLAUDE.md section 4.8). Both
 * are played in one league of the database, which has no competition of its own.
 */
export interface AperturaClausuraOptions {
  /** Asset id of the Apertura. */
  assetId: number;
  /** Asset id of the Clausura. */
  clausuraId: number;
  /** The league in the database both are played in (Liga MX: 341, with tournaments 85 and 84). */
  leagueId: number;
  teams: number;
  games: number;
  finals: HalfSeasonFinals;
  /** Quarter-finals, semi-finals and final over two legs. */
  twoLegged: boolean;
  sort?: readonly string[];
  /** JUL: Apertura from July, Clausura from January (Liga MX). JAN: both inside one calendar year (Argentina). */
  start: 'JUL' | 'JAN';
  yearReal: number;
}

/**
 * Two cups that hang together: one design, two competitions (KNOCKOUT.md, the Libertadores
 * and the Sudamericana). The third-placed clubs of the upper cup's groups drop into the lower
 * one, so the upper one is built first. The design's own name is the upper cup's.
 */
export interface CupPairChoices {
  /** Asset id of the upper cup. */
  assetId: number;
  /** Asset id of the lower cup. */
  lowerId: number;
  /** The lower cup's display name. */
  lowerName: string;
  /** What fills each cup's pot of 32, in order (ENTRY.md). */
  upperFill: readonly FillSpec[];
  lowerFill: readonly FillSpec[];
  season: SeasonWindow;
}

export type Design =
  | (DesignBase & { kind: 'league'; options: LeagueOptions })
  | (DesignBase & { kind: 'aperturaClausura'; options: AperturaClausuraOptions })
  | (DesignBase & { kind: 'splitLeague'; options: SplitLeagueOptions })
  | (DesignBase & { kind: 'playoff'; options: PlayoffOptions })
  | (DesignBase & { kind: 'relegationPlayoff'; options: RelegationPlayoffOptions })
  | (DesignBase & { kind: 'cup'; options: CupOptions })
  | (DesignBase & { kind: 'groupsKnockout'; options: GroupsKnockoutOptions })
  /** A league phase and its knockout, in one of the sizes stock has (KNOCKOUT.md). */
  | (DesignBase & { kind: 'leaguePhase'; options: LeaguePhaseOptions })
  | (DesignBase & { kind: 'cupPair'; options: CupPairChoices })
  | (DesignBase & { kind: 'superCup'; options: SuperCupOptions })
  | (DesignBase & { kind: 'preseason'; options: PreseasonOptions })
  /** Put together by hand from blocks and wires (CLAUDE.md section 7.5). */
  | (DesignBase & { kind: 'blocks'; options: BlocksOptions });

export type DesignKind = Design['kind'];

export const DESIGN_KINDS: readonly DesignKind[] = [
  'league', 'aperturaClausura', 'splitLeague', 'playoff', 'relegationPlayoff', 'cup', 'groupsKnockout', 'leaguePhase', 'cupPair', 'superCup', 'preseason', 'blocks',
];

/**
 * A nation added to the tree (CLAUDE.md section 4.10): which one, under which
 * confederation, and which existing nation it is made like.
 */
export interface NationDesign {
  /** Stable handle inside the project (`n1`). Not written to compdata. */
  id: string;
  /** Path of the confederation it goes under: `CAF`. */
  confed: string;
  spec: NationSpec;
}

/**
 * A simplification (SMART.md §2, Samer's paper): what was taken out of one competition because
 * nothing changes without it. The project keeps what went, and every time it is built the
 * simplifier looks again and makes its check again (`project/working.ts`): nothing is taken on trust.
 */
export interface Simplification {
  /** Path of the competition: `C1991`. */
  competition: string;
  /** What went when it was made, as paths in tree order: `C1991/S3`, `C1991/S3/G1`... */
  removes: string[];
}

/** A line of the project's log about the simplifier: a competition was simplified, or put back, and when. */
export interface SimplifyLogEntry {
  /** When, as an ISO time. */
  at: string;
  what: 'simplified' | 'undone';
  /** The competition's path, and its name on the day. */
  competition: string;
  name: string;
  /** What went, or came back: objects, lines of all files together, and rows of advancement.txt pointed at another group. */
  objects: number;
  lines: number;
  retargeted: number;
}

/** A line of the project's log about an update from the real world (SMART.md §3): a batch was applied, or undone. */
export interface UpdateLogEntry {
  at: string;
  what: 'updated' | 'update-undone';
  /** The batch (`UpdateBatch.id`), and how many changes it holds. */
  batch: string;
  changes: number;
  /** The snapshots of the world database the project was built from before and after; null where it named none. */
  from: string | null;
  to: string | null;
}

/**
 * A stock competition the project takes out of the files (Samer, 9 Dec 2026: "delete pre existing
 * comps and rebuild them with other stuff, or just delete them"). It is taken out again every time
 * the project is built (`project/working.ts`), with the rows of other competitions that name it.
 * A design that makes a competition at its address (its parent and its asset id: Samer, 9 Dec 2026,
 * "always its id") takes its place.
 */
export interface Deletion {
  /** Its path: `UEFA/ENGL/C201`. */
  competition: string;
  /** Its name on the day it was deleted, for the lists once it is gone. */
  name: string;
  /**
   * Rows of other competitions that named it and that the design in its place is to name instead,
   * with their ids written as paths. Every other row that named it goes with it. They are kept
   * while no design is in its place, and are used again when one is.
   */
  pointed?: PathRow[];
}

/** A line of the project's log about a stock competition that was deleted, or put back. */
export interface DeleteLogEntry {
  /** When, as an ISO time. */
  at: string;
  what: 'deleted' | 'restored';
  competition: string;
  name: string;
  /** What went with it, or came back: its objects, its own lines, and rows of other competitions. */
  objects: number;
  lines: number;
  rows: number;
}

/** One line of the project's log (the paper's changes.log). */
export type LogEntry = SimplifyLogEntry | UpdateLogEntry | DeleteLogEntry;

/** How many lines the log keeps: the newest. */
export const LOG_KEPT = 200;

/**
 * A men's national team the project makes (Samer, 9 Dec 2026: "lets make it so we can [add] more
 * national teams to the game"). It is kept whole, as a made club is, so the project builds the
 * same without the world database; its ids never change once made.
 */
export interface MadeNationalTeam {
  /** Its id in the world database (`wikipedia:Q207441`); `team:<id>` for one made without a list. */
  source: string;
  /** What the engine's `addNationalTeam` is given. */
  spec: NationalTeamSpec;
  /** Its four names. */
  names: ClubNames;
  /** True when the game's language strings have its names already (its id came from there): nothing is added in FET. */
  inStrings: boolean;
  /** The rating its made players are rated around (PLAYERS.md §4.1). */
  level: number;
  /** True when Samer typed the level: it stays when its squad is made again. */
  levelTyped?: true;
  /** Its players as the screens list them. */
  members: NationalMember[];
  /** What is not as the list has it. */
  notes: string[];
}

/** A group of nations the project makes (Samer: "sort them"). The confederations and "Arab" are every project's (`builtInGroups`). */
export interface GroupDesign {
  /** `g1`, `g2`... */
  id: string;
  name: string;
  /** `nationid`s of nations.txt, in the group's order. */
  nations: number[];
}

export interface ProjectState {
  version: 1;
  designs: Design[];
  /** Nations added to the tree. They are built first, so competitions can go under them. */
  nations?: NationDesign[];
  /** The men's national teams the project makes, in the order they were made. Built after the clubs, whose players they can take. */
  nationalTeams?: MadeNationalTeam[];
  /** The groups of nations the project makes. */
  groups?: GroupDesign[];
  /** The competitions that are simplified, in the order they were. */
  simplified?: Simplification[];
  /** The stock competitions the project deletes, in the order they were deleted. */
  deleted?: Deletion[];
  /** What was simplified, deleted and put back, and which updates were applied and undone, oldest first. It is in the project, so an export writes it into project.json. */
  log?: LogEntry[];
  /**
   * The reading of the world database the project was built from: the id of its snapshot
   * (SMART.md §3; tools/scraper keeps one after every reading that changed the database).
   * An update list is what changed between that reading and the newest one.
   */
  world?: { snapshot: string };
  /** The batches of updates that were applied, newest first (`UPDATES_KEPT` of them). */
  updates?: UpdateBatch[];
}

/** How a change of an update stands: applied unless unticked, waiting for a decision, or waiting to be approved. */
export type UpdateStatus = 'auto' | 'needs' | 'queue';

/** One made club as an update record keeps it: everything but its players, who no update changes. */
export type MadeClubLight = Omit<MadeClub, 'spec'> & { spec: Omit<ClubSpec, 'squad'> };

/**
 * What a batch did to one design, each part as it was before and as the batch left it. Undo
 * puts a part back when it is still as the batch left it.
 */
export interface DesignPatch {
  design: string;
  /** `options.teams`, `options.recordPlaces`, `options.lastSeason`, `league.clubs` and `imported`, where the batch changed them. */
  fields: { path: PatchPath; before: unknown; after: unknown }[];
  /** Its made clubs by their ids in the world database, in order, before and after, when the batch changed who they are. */
  order?: { before: string[]; after: string[] };
  /** The made clubs the batch changed, made (`before` null) or took out (`after` null), without their players. */
  clubs: { source: string; before: MadeClubLight | null; after: MadeClubLight | null }[];
}

export const PATCH_PATHS = ['options.teams', 'options.recordPlaces', 'options.lastSeason', 'league.clubs', 'imported'] as const;
export type PatchPath = typeof PATCH_PATHS[number];

/** What the validator and the dry run of two seasons said about the project right after a batch. */
export interface UpdateCheck {
  errors: number;
  warnings: number;
  /** Null when the dry run was not played: the validator has errors, or the database is not loaded. */
  dryRun: { problems: number; warnings: number } | null;
  /** The first findings, as sentences. */
  lines: string[];
}

/** One batch of an update: what was applied, what it did to the project, and what the checks said. */
export interface UpdateBatch {
  /** `u1`, `u2`... */
  id: string;
  /** When, as an ISO time. */
  at: string;
  /** The snapshot the project was built from before the batch, and after it. Null where it named none. */
  from: string | null;
  to: string | null;
  /** The changes that were applied, in words. */
  changes: { kind: string; status: UpdateStatus; text: string }[];
  /** What the batch did, design by design. */
  patch: DesignPatch[];
  /** Made clubs the batch took out of the project, whole, so that undo can put them back. */
  removed: MadeClub[];
  check: UpdateCheck | null;
  /** When it was undone, and what undo left as it was because it had been changed since. */
  undone?: { at: string; left: string[] };
}

/** How many batches the project keeps: the newest. */
export const UPDATES_KEPT = 20;

export const EMPTY_PROJECT: ProjectState = { version: 1, designs: [] };

/** True when the project changes nothing: no competition, no country, no national team, no simplification, no deletion. A log or a group alone changes nothing. */
export function changesNothing(state: ProjectState): boolean {
  return state.designs.length === 0 && (state.nations ?? []).length === 0 && (state.simplified ?? []).length === 0 && (state.deleted ?? []).length === 0
    && (state.nationalTeams ?? []).length === 0;
}

/** The deletion of the stock competition at `path`, when the project has one. */
export function deletionOf(state: ProjectState, path: string): Deletion | undefined {
  return (state.deleted ?? []).find((d) => d.competition === path);
}

/**
 * The design that takes the place of a deleted competition: the one that makes a competition at
 * its address (its parent and its asset id), with which of its competitions that is.
 */
export function replacementOf(state: ProjectState, path: string): { design: Design; part: number } | null {
  for (const design of state.designs) {
    let paths: string[];
    try {
      paths = pathsOf(design);
    } catch {
      continue;
    }
    const part = paths.indexOf(path);
    if (part !== -1) return { design, part };
  }
  return null;
}

/**
 * The project with a stock competition deleted, and a line in its log. A competition is deleted
 * once: a second deletion takes the place of the first. Its simplification goes with it, because
 * there is nothing left to simplify.
 */
export function withDeleted(state: ProjectState, made: Deletion, noted: Omit<DeleteLogEntry, 'what' | 'competition' | 'name'>): ProjectState {
  const others = (state.deleted ?? []).filter((d) => d.competition !== made.competition);
  const { simplified: _old, ...rest } = state;
  const simplified = (state.simplified ?? []).filter((s) => s.competition !== made.competition);
  return {
    ...rest,
    ...(simplified.length > 0 ? { simplified } : {}),
    deleted: [...others, { competition: made.competition, name: made.name, ...(made.pointed && made.pointed.length > 0 ? { pointed: made.pointed.map(copyRow) } : {}) }],
    log: logged(state, { ...noted, what: 'deleted', competition: made.competition, name: made.name }),
  };
}

/**
 * The project with a deletion taken off again (undo), and a line in its log with the numbers of
 * the day it was made. A design in its place is left as it is: `project/delete.ts` gives it a
 * number of its own first, so that it does not stand where the stock competition is back.
 */
export function withoutDeleted(state: ProjectState, path: string, at: string): ProjectState {
  const gone = deletionOf(state, path);
  if (!gone) return state;
  const made = (state.log ?? []).findLast((entry): entry is DeleteLogEntry => entry.what === 'deleted' && entry.competition === path);
  const { deleted: _old, ...rest } = state;
  const left = (state.deleted ?? []).filter((d) => d !== gone);
  return {
    ...rest,
    ...(left.length > 0 ? { deleted: left } : {}),
    log: logged(state, { at, what: 'restored', competition: path, name: gone.name, objects: made?.objects ?? 0, lines: made?.lines ?? 0, rows: made?.rows ?? 0 }),
  };
}

/** The project with the rows of other competitions that the design in a deleted competition's place names instead. */
export function withPointed(state: ProjectState, path: string, rows: readonly PathRow[]): ProjectState {
  if (!deletionOf(state, path)) return state;
  return {
    ...state,
    deleted: (state.deleted ?? []).map((d) => {
      if (d.competition !== path) return d;
      const { pointed: _old, ...rest } = d;
      return rows.length > 0 ? { ...rest, pointed: rows.map(copyRow) } : rest;
    }),
  };
}

const copyRow = (row: PathRow): PathRow => ({ file: row.file, cells: [...row.cells] });

/** The simplification of the competition at `path`, when the project has one. */
export function simplificationOf(state: ProjectState, path: string): Simplification | undefined {
  return (state.simplified ?? []).find((s) => s.competition === path);
}

/** The log with one more line. */
export const logged = (state: ProjectState, entry: LogEntry): LogEntry[] => [...(state.log ?? []), entry].slice(-LOG_KEPT);

/** The project with a competition simplified, and a line in its log. A competition is simplified once: a second one replaces the first. */
export function withSimplified(state: ProjectState, made: Simplification, noted: Omit<SimplifyLogEntry, 'what' | 'competition'>): ProjectState {
  const others = (state.simplified ?? []).filter((s) => s.competition !== made.competition);
  return {
    ...state,
    simplified: [...others, { competition: made.competition, removes: [...made.removes] }],
    log: logged(state, { ...noted, what: 'simplified', competition: made.competition }),
  };
}

/** The project with a simplification taken off again (undo), and a line in its log. The numbers are those of the day it was made. */
export function withoutSimplified(state: ProjectState, path: string, at: string): ProjectState {
  const gone = simplificationOf(state, path);
  if (!gone) return state;
  const made = (state.log ?? []).findLast((entry): entry is SimplifyLogEntry => entry.what === 'simplified' && entry.competition === path);
  const { simplified: _old, ...rest } = state;
  const left = (state.simplified ?? []).filter((s) => s !== gone);
  return {
    ...rest,
    ...(left.length > 0 ? { simplified: left } : {}),
    log: logged(state, {
      at, what: 'undone', competition: path, name: made?.name ?? path,
      objects: made?.objects ?? gone.removes.length, lines: made?.lines ?? 0, retargeted: made?.retargeted ?? 0,
    }),
  };
}

/** Where an added nation sits in the tree: `CAF/EGYP`. */
export function nationPath(nation: NationDesign): string {
  return `${nation.confed}/${nation.spec.code}`;
}

/** The next free nation handle: `n1`, `n2`... */
export function nextNationId(state: ProjectState): string {
  const used = (state.nations ?? []).map((n) => Number(n.id.slice(1))).filter((n) => Number.isInteger(n));
  return `n${Math.max(0, ...used) + 1}`;
}

/** A path that starts at one of the `moves` goes with it. */
function moved(value: string, moves: readonly (readonly [from: string, to: string])[]): string {
  for (const [from, to] of moves) {
    if (value === from) return to;
    if (value.startsWith(`${from}/`)) return `${to}${value.slice(from.length)}`;
  }
  return value;
}

/** A way in that reads another competition's final table follows that competition. Its own table is no path. */
function fillWithPath(fill: FillSpec, follow: (path: string) => string): FillSpec {
  if (!('comp' in fill) || fill.comp === OWN_TABLE || fill.comp === '') return fill;
  const comp = follow(fill.comp);
  return comp === fill.comp ? fill : { ...fill, comp };
}

/**
 * What a path inside a design is: where the design sits (`parent`); a competition, or a table
 * of one, that it reads when it is built (`reads`: a play-off's league table, a super cup's
 * sources, a way in that takes the first places of a final table); or the competition a
 * continental exit of its board leads into (`leads`), which it only points at.
 */
type PathRole = 'parent' | 'reads' | 'leads';

/** Every path a design holds, put through `to`. */
function mapPaths(design: Design, to: (path: string, role: PathRole) => string): Design {
  const d = { ...design, parent: to(design.parent, 'parent') } as Design;
  const reads = (path: string): string => to(path, 'reads');
  const fills = (list: readonly FillSpec[]): FillSpec[] => list.map((fill) => fillWithPath(fill, reads));
  switch (d.kind) {
    case 'leaguePhase':
      return { ...d, options: { ...d.options, fill: fills(d.options.fill) } };
    case 'groupsKnockout':
      return d.options.fill ? { ...d, options: { ...d.options, fill: fills(d.options.fill) } } : d;
    case 'cupPair':
      return { ...d, options: { ...d.options, upperFill: fills(d.options.upperFill), lowerFill: fills(d.options.lowerFill) } };
    case 'blocks': {
      // Only a board with a block whose path changes is touched: the board is drawn from the design itself.
      const blocks = d.options.blocks.map((b) => {
        if (b.type === 'entryRule') {
          const fill = fillWithPath(b.fill, reads);
          return fill === b.fill ? b : { ...b, fill };
        }
        if (b.type === 'exit' && typeof b.into === 'string' && b.into !== '') {
          const into = to(b.into, 'leads');
          return into === b.into ? b : { ...b, into };
        }
        return b;
      });
      return blocks.every((b, i) => b === d.options.blocks[i]) ? d : { ...d, options: { ...d.options, blocks } };
    }
    case 'playoff':
      return { ...d, options: { ...d.options, table: reads(d.options.table) } };
    case 'relegationPlayoff':
      return { ...d, options: { ...d.options, upper: { ...d.options.upper, table: reads(d.options.upper.table) }, lower: { ...d.options.lower, table: reads(d.options.lower.table) } } };
    case 'superCup':
      return { ...d, options: { ...d.options, from: d.options.from.map((s) => ({ ...s, comp: reads(s.comp) })) } };
    default:
      return d;
  }
}

/** Every path a design holds (where it sits, and what a play-off, a super cup, a way in or a continental exit points at), put through `follow`. */
function withPaths(design: Design, follow: (path: string) => string): Design {
  return mapPaths(design, (path) => follow(path));
}

/**
 * The paths of other competitions a design reads when it is built: it cannot be built before
 * they are. Where a continental exit leads is none of them: the exit writes nothing about
 * that competition, and that competition reads this one.
 */
export function readsOf(design: Design): string[] {
  const out: string[] = [];
  mapPaths(design, (path, role) => {
    if (role === 'reads' && path !== '' && !out.includes(path)) out.push(path);
    return path;
  });
  return out;
}

/**
 * The order the designs are built in: the project's own, but a design that reads another
 * design's competition comes after it. So a continental cup can take the winner of a cup that
 * was put into the project after it. A project in which every design reads earlier ones only
 * is built in its own order, as it always was. Two designs that read each other are built in
 * the project's order, and the first of them says what it cannot find.
 */
export function buildOrder(projectDesigns: readonly Design[]): Design[] {
  // Resolve from the current project on each build, including when Copa was created first.
  const gold = projectDesigns.find(d => d.kind === 'groupsKnockout' && d.options.goldCup);
  const designs = projectDesigns.map(d => {
    if (!gold || d.kind !== 'groupsKnockout' || !d.options.copaAmerica) return d;
    return { ...d, options: { ...d.options, copaAmerica: { ...d.options.copaAmerica, goldCupPath: pathOf(gold) } } };
  });
  // A design that is not in the shape its kind expects reads nothing and is read by nothing: building it says what is wrong.
  const safe = <T>(read: () => T[]): T[] => {
    try {
      return read();
    } catch {
      return [];
    }
  };
  const paths = designs.map((design) => safe(() => pathsOf(design)));
  const needs = designs.map((design, i) => {
    const reads = safe(() => readsOf(design));
    if (design.kind === 'groupsKnockout' && design.options.copaAmerica?.goldCupPath) reads.push(design.options.copaAmerica.goldCupPath);
    return designs.flatMap((_, j) => (j !== i && paths[j]!.some((path) => reads.some((r) => r === path || r.startsWith(`${path}/`))) ? [j] : []));
  });
  const done = new Set<number>();
  const order: Design[] = [];
  while (order.length < designs.length) {
    const ready = designs.findIndex((_, i) => !done.has(i) && needs[i]!.every((j) => done.has(j)));
    const next = ready !== -1 ? ready : designs.findIndex((_, i) => !done.has(i));
    done.add(next);
    order.push(designs[next]!);
  }
  return order;
}

/** Change an added nation. When its code or confederation changes, the competitions under it go with it. */
export function updateNation(state: ProjectState, id: string, change: (nation: NationDesign) => NationDesign): ProjectState {
  const nations = state.nations ?? [];
  const before = nations.find((n) => n.id === id);
  if (!before) return state;
  const after = change(before);
  const moves = nationPath(before) === nationPath(after) ? [] : [[nationPath(before), nationPath(after)] as const];
  return {
    ...state,
    nations: nations.map((n) => (n.id === id ? after : n)),
    designs: moves.length === 0 ? state.designs : state.designs.map((d) => withPaths(d, (p) => moved(p, moves))),
    ...(moves.length === 0 ? {} : simplifiedWithPaths(state, (p) => moved(p, moves))),
  };
}

/** The simplifications with every path put through `follow`: one of a competition that moves goes with it. */
function simplifiedWithPaths(state: ProjectState, follow: (path: string) => string): Pick<ProjectState, 'simplified'> {
  if (!state.simplified) return {};
  return { simplified: state.simplified.map((s) => ({ competition: follow(s.competition), removes: s.removes.map(follow) })) };
}

/** The designs that sit under an added nation. It cannot be taken out while there are any. */
export function designsUnder(state: ProjectState, nation: NationDesign): Design[] {
  const path = nationPath(nation);
  return state.designs.filter((d) => d.parent === path || d.parent.startsWith(`${path}/`));
}

export function removeNation(state: ProjectState, id: string): ProjectState {
  const nations = (state.nations ?? []).filter((n) => n.id !== id);
  const { nations: _dropped, ...rest } = state;
  return nations.length > 0 ? { ...rest, nations } : rest;
}

/** One competition a design makes: most designs make one, an Apertura/Clausura makes two. */
export interface DesignPart {
  /** What tells the parts of one design apart: "Apertura", "Clausura". Empty when there is only one. */
  label: string;
  /** The number in the competition's short name: its asset id, or a pre-season tournament's code. */
  number: number;
  /** The language string that names it, or null (stock gives a pre-season tournament no name). */
  nameKey: string | null;
  /** The local name for it. */
  name: string;
}

const HALVES: readonly (readonly [half: Half, label: string])[] = [['APERTURA', 'Apertura'], ['CLAUSURA', 'Clausura']];

/** The competitions a design makes, in the order they are built. Read off the design alone. */
export function partsOf(design: Design): DesignPart[] {
  const name = design.name.trim();
  if (design.kind === 'preseason') return [{ label: '', number: design.options.code, nameKey: null, name: '' }];
  if (design.kind === 'aperturaClausura') {
    const ids = [design.options.assetId, design.options.clausuraId];
    return HALVES.map(([, label], i) => ({ label, number: ids[i]!, nameKey: `TrophyName_Abbr15_${ids[i]}`, name: name === '' ? '' : `${name} ${label}` }));
  }
  if (design.kind === 'cupPair') {
    const { assetId, lowerId, lowerName } = design.options;
    return [
      { label: 'Upper cup', number: assetId, nameKey: `TrophyName_Abbr15_${assetId}`, name },
      { label: 'Lower cup', number: lowerId, nameKey: `TrophyName_Abbr15_${lowerId}`, name: typeof lowerName === 'string' ? lowerName.trim() : '' },
    ];
  }
  return [{ label: '', number: design.options.assetId, nameKey: `TrophyName_Abbr15_${design.options.assetId}`, name }];
}

/**
 * Names a design needs besides its competitions' own. Both stock Apertura/Clausura pairs
 * also have a `TrophyName_Abbr15_` string for the league they are played in (341 "Liga
 * BBVA MX", 353 "LPF"), so a pair asks for that one too.
 */
export function extraNamesOf(design: Design): [key: string, name: string][] {
  const name = design.name.trim();
  return design.kind === 'aperturaClausura' && name !== '' ? [[`TrophyName_Abbr15_${design.options.leagueId}`, name]] : [];
}

/**
 * The full template spec for one of the competitions a design makes (`part` counts as
 * `partsOf` does). `model` is the model so far: a pair's second spec is asked for after
 * its first is built. Throws with a plain message when the choices cannot work.
 */
export function specOf(model: Model, design: Design, part = 0): CompetitionSpec {
  const spec = plainSpecOf(model, design, part);
  // A league's own choices hold its last season. Every other format that keeps a table takes the design's list.
  const last = design.kind === 'league' ? [] : (design.lastSeason?.[part] ?? []);
  return last.length > 0 && keepsTable(spec) ? { ...spec, lastSeason: last } : spec;
}

/** The specs that can be given last season's final places: every format but a play-off, a super cup and a pre-season tournament. */
function keepsTable(spec: CompetitionSpec): spec is Extract<CompetitionSpec, { lastSeason?: readonly number[] }> {
  return spec.kind === 'league' || spec.kind === 'splitLeague' || spec.kind === 'cup' || spec.kind === 'groupsKnockout' || spec.kind === 'custom';
}

/** The design kinds whose competitions can be given last season's final places by hand. */
const TAKES_LAST_SEASON: readonly DesignKind[] = ['league', 'aperturaClausura', 'splitLeague', 'cup', 'groupsKnockout', 'leaguePhase', 'cupPair', 'blocks'];

/** Whether last season's places of this design are set by hand. An imported league's are read from its source (CLAUDE.md §7). */
export function takesLastSeason(design: Design): boolean {
  return TAKES_LAST_SEASON.includes(design.kind) && !(design.kind === 'league' && design.imported !== undefined);
}

/** Last season's final places of one of a design's competitions, champion first. `-1` is a place nobody is known for. */
export function lastSeasonOf(design: Design, part = 0): readonly number[] {
  if (design.kind === 'league') return part === 0 ? (design.options.lastSeason ?? []) : [];
  return design.lastSeason?.[part] ?? [];
}

/** The design with last season's places of one of its competitions set. An empty list takes them away. */
export function withLastSeason(design: Design, part: number, teams: readonly number[]): Design {
  if (design.kind === 'league') {
    if (part !== 0) return design;
    const { lastSeason: _old, ...rest } = design.options;
    return { ...design, options: teams.length > 0 ? { ...rest, lastSeason: [...teams] } : rest };
  }
  const lists = partsOf(design).map((_, i) => (i === part ? [...teams] : [...(design.lastSeason?.[i] ?? [])]));
  const { lastSeason: _old, ...rest } = design;
  return (lists.some((list) => list.length > 0) ? { ...rest, lastSeason: lists } : rest) as Design;
}

/** What fills one of a design's competitions, as far as the design holds it as a list of ways in. */
export function fillsOf(design: Design, part: number): readonly FillSpec[] {
  switch (design.kind) {
    case 'leaguePhase': return part === 0 ? design.options.fill : [];
    case 'groupsKnockout': return part === 0 && !design.options.worldCup && !design.options.copaAmerica && !design.options.goldCup && !design.options.asianCup && !design.options.nationsLeague && !design.options.arabCup ? (design.options.fill ?? []) : [];
    case 'cupPair': return part === 0 ? design.options.upperFill : part === 1 ? design.options.lowerFill : [];
    case 'blocks': return part === 0 ? design.options.blocks.flatMap((b) => (b.type === 'entryRule' ? [b.fill] : [])) : [];
    default: return [];
  }
}

/**
 * The ways in of one of a design's competitions as a list that can be changed, for the formats
 * that keep one ("Who enters"): a league phase, a group cup, each cup of a pair. Null for every
 * other format; a board's ways in are its entry blocks. A group cup that takes whole leagues
 * only has the list that says the same, which is what its "Other ways in" starts from.
 */
export function wayInList(design: Design, part: number): readonly FillSpec[] | null {
  switch (design.kind) {
    case 'leaguePhase': return part === 0 ? design.options.fill : null;
    case 'groupsKnockout': return part === 0 && !design.options.worldCup && !design.options.copaAmerica && !design.options.goldCup && !design.options.asianCup && !design.options.nationsLeague && !design.options.arabCup ? (design.options.fill ?? design.options.enter.map((e): FillSpec => ({ league: e.league }))) : null;
    case 'cupPair': return part === 0 ? design.options.upperFill : part === 1 ? design.options.lowerFill : null;
    default: return null;
  }
}

/** The design with the list of ways in of one of its competitions set. A format that keeps no such list is left as it is. */
export function withWayInList(design: Design, part: number, fills: readonly FillSpec[]): Design {
  if (wayInList(design, part) === null) return design;
  switch (design.kind) {
    case 'leaguePhase': case 'groupsKnockout': return { ...design, options: { ...design.options, fill: [...fills] } } as Design;
    case 'cupPair': return { ...design, options: { ...design.options, ...(part === 0 ? { upperFill: [...fills] } : { lowerFill: [...fills] }) } };
    default: return design;
  }
}

/** The nations one of a design's competitions takes clubs of (`FillFromSpecialTeamsWithNation`), each once, in the order of its rows. */
export function nationsNamed(design: Design, part = 0): number[] {
  return [...new Set(fillsOf(design, part).flatMap((fill) => ('nation' in fill ? [fill.nation] : [])))];
}

/**
 * The clubs one of a design's competitions adds to nations' pools: only those of a nation one
 * of its rows names. A club of a row that was taken out is kept in the design and not written,
 * so it is there again when the row comes back.
 */
export function poolOf(design: Design, part = 0): PoolClub[] {
  const named = new Set(nationsNamed(design, part));
  return (design.pools?.[part] ?? []).filter((club) => named.has(club.nation));
}

/** The design with the clubs it adds to one nation's pool set, for one of its competitions. The other nations' clubs stay. */
export function withPool(design: Design, part: number, nation: number, teams: readonly number[]): Design {
  const lists = partsOf(design).map((_, i) => {
    const before = design.pools?.[i] ?? [];
    if (i !== part) return [...before];
    const unique = teams.filter((team, k) => teams.indexOf(team) === k);
    return [...before.filter((club) => club.nation !== nation), ...unique.map((team) => ({ team, nation }))];
  });
  const { pools: _old, ...rest } = design;
  return (lists.some((list) => list.length > 0) ? { ...rest, pools: lists } : rest) as Design;
}

function plainSpecOf(model: Model, design: Design, part: number): CompetitionSpec {
  switch (design.kind) {
    case 'league': return leagueFromOptions(design.options);
    case 'aperturaClausura': {
      const o = design.options;
      const [half] = HALVES[part]!;
      if (o.clausuraId === o.assetId) throw new Error('the Apertura and the Clausura need two different asset ids');
      if (part === 0) {
        // The Apertura carries the league's id as a second asset id (as stock does), and an asset id names one competition.
        const owner = model.rows.settings.find((r) => r[1] === 'asset_id' && r[2] === String(o.leagueId));
        if (owner) {
          const short = model.nodes.get(toInt(owner[0]))?.short ?? `object ${owner[0]}`;
          throw new Error(`league ${o.leagueId} already has a competition of its own (${short}). An Apertura and a Clausura are their league's competitions, so they need a league that has none`);
        }
      }
      return halfSeasonFromOptions({
        assetId: part === 0 ? o.assetId : o.clausuraId, half, leagueId: o.leagueId, teams: o.teams, games: o.games, finals: o.finals,
        twoLegged: o.twoLegged, ...(o.sort ? { sort: o.sort } : {}), season: HALF_SEASON[o.start === 'JAN' ? 'JAN' : 'JUL'][half], yearReal: o.yearReal,
      });
    }
    case 'splitLeague': return splitLeagueFromOptions(design.options);
    case 'playoff': return playoffFromOptions(model, design.options);
    case 'relegationPlayoff': return relegationPlayoffFromOptions(model, design.options);
    case 'cup': return cupFromOptions(design.options);
    case 'groupsKnockout': return groupsKnockoutFromOptions(design.options);
    case 'leaguePhase': return leaguePhaseFromOptions(design.options);
    case 'cupPair': {
      const o = design.options;
      // The lower cup names the upper one by its path, so the upper one is built first (part 0).
      const pair = cupPairFromOptions({ parent: design.parent, upper: { assetId: o.assetId, fill: o.upperFill }, lower: { assetId: o.lowerId, fill: o.lowerFill }, season: o.season });
      return part === 0 ? pair.upper : pair.lower;
    }
    case 'superCup': return superCupFromOptions(model, design.options);
    case 'preseason': return preseasonFromOptions(design.options);
    case 'blocks': return blocksFromOptions(design.options);
  }
}

/** The number in the (first) competition's short name: its asset id, or a pre-season tournament's code. */
export function numberOf(design: Design): number {
  return partsOf(design)[0]!.number;
}

/** Every number a design takes: its competitions' and, for an Apertura/Clausura, the league's (it is written as an asset id too). */
export function numbersOf(design: Design): number[] {
  const numbers = partsOf(design).map((p) => p.number);
  return design.kind === 'aperturaClausura' ? [...numbers, design.options.leagueId] : numbers;
}

/** Where the design's competitions will sit in the tree: `UEFA/SCOT/C9002`. */
export function pathsOf(design: Design): string[] {
  return partsOf(design).map((p) => (design.parent === '' ? `C${p.number}` : `${design.parent}/C${p.number}`));
}

/** Where the (first) competition will sit. */
export function pathOf(design: Design): string {
  return pathsOf(design)[0]!;
}

/**
 * Change one design. Other designs that point at it by path (a play-off at its table, a
 * super cup at the competition) follow when its place or number changes.
 */
export function updateDesign(state: ProjectState, id: string, change: (design: Design) => Design): ProjectState {
  const before = state.designs.find((d) => d.id === id);
  if (!before) return state;
  const after = change(before);
  const next = pathsOf(after);
  const moves = pathsOf(before).map((from, i) => [from, next[i] ?? from] as const).filter(([from, to]) => from !== to);
  const designs = state.designs.map((d): Design => {
    if (d.id === id) return after;
    if (moves.length === 0) return d;
    // Only what points INTO the moved competition follows: where another design sits does not change.
    const pointers = withPaths(d, (p) => moved(p, moves));
    return { ...pointers, parent: d.parent } as Design;
  });
  // A simplification of a competition that moves goes with it.
  return { ...state, designs, ...(moves.length === 0 ? {} : simplifiedWithPaths(state, (p) => moved(p, moves))) };
}

/** Take a design out. A simplification of one of its competitions goes with it; the log keeps its lines. */
export function removeDesign(state: ProjectState, id: string): ProjectState {
  const gone = state.designs.filter((d) => d.id === id).flatMap(pathsOf);
  const { simplified: _old, ...rest } = state;
  const left = (state.simplified ?? []).filter((s) => !gone.includes(s.competition));
  return { ...rest, designs: state.designs.filter((d) => d.id !== id), ...(left.length > 0 ? { simplified: left } : {}) };
}

/** The next free design id: `d1`, `d2`... */
export function nextDesignId(state: ProjectState): string {
  const used = state.designs.map((d) => Number(d.id.slice(1))).filter((n) => Number.isInteger(n));
  return `d${Math.max(0, ...used) + 1}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isWhole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** The league choices of a saved design, keeping only what has the right shape. */
function readLeagueChoices(raw: unknown): LeagueChoices | null {
  if (!isRecord(raw)) return null;
  const out: LeagueChoices = {};
  if (typeof raw.like === 'number' && Number.isInteger(raw.like)) out.like = raw.like;
  if (typeof raw.level === 'number' && Number.isInteger(raw.level)) out.level = raw.level;
  if (typeof raw.tableName === 'string') out.tableName = raw.tableName;
  if (Array.isArray(raw.clubs)) out.clubs = [...new Set(raw.clubs.filter((c): c is number => typeof c === 'number' && Number.isInteger(c)))];
  return Object.keys(out).length > 0 ? out : null;
}

/** Last season's places of a saved design: a list of team ids for each of its competitions, or nothing. */
function readLastSeason(raw: unknown): number[][] | null {
  if (!Array.isArray(raw) || !raw.every((list) => Array.isArray(list) && list.every((team) => typeof team === 'number' && Number.isInteger(team)))) return null;
  return (raw as number[][]).some((list) => list.length > 0) ? (raw as number[][]).map((list) => [...list]) : null;
}

/** The pools of a saved design: for each of its competitions a list of { team, nation }, a team once in the whole design. */
function readPools(raw: unknown): PoolClub[][] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<number>();
  const lists = raw.map((list: unknown) => {
    const out: PoolClub[] = [];
    for (const club of Array.isArray(list) ? (list as unknown[]) : []) {
      if (!isRecord(club) || !isWhole(club.team) || !isWhole(club.nation) || club.team < 1 || club.nation < 0 || seen.has(club.team)) continue;
      seen.add(club.team);
      out.push({ team: club.team, nation: club.nation });
    }
    return out;
  });
  return lists.some((list) => list.length > 0) ? lists : null;
}

const FLAG_WHYS: readonly unknown[] = ['missing', 'review', 'taken'];

/** Where a saved design was imported from, or null when it does not say so in the right shape. */
function readImported(raw: unknown): ImportedFrom | null {
  if (!isRecord(raw)) return null;
  const { competition, country, source, season, clubs, teams, flagged, lastSeason } = raw;
  if (typeof competition !== 'string' || typeof country !== 'string' || typeof season !== 'string') return null;
  const list: FlaggedClub[] = [];
  for (const club of Array.isArray(flagged) ? (flagged as unknown[]) : []) {
    if (!isRecord(club) || typeof club.id !== 'string' || typeof club.name !== 'string' || !FLAG_WHYS.includes(club.why)) continue;
    list.push({ id: club.id, name: club.name, why: club.why as FlaggedClub['why'] });
  }
  return {
    competition, country, source: typeof source === 'string' ? source : '', season,
    clubs: typeof clubs === 'number' && Number.isInteger(clubs) && clubs >= 0 ? clubs : list.length,
    teams: Array.isArray(teams) ? [...new Set(teams.filter((t): t is number => typeof t === 'number' && Number.isInteger(t)))] : [],
    flagged: list, lastSeason: typeof lastSeason === 'string' ? lastSeason : null,
  };
}

/**
 * The made clubs of a saved design, keeping only what has the shape of one. What is inside a
 * club's spec is checked by the engine when the club is written: a spec that does not work
 * shows its error, like a design that does not build.
 */
function readMadeClubs(raw: unknown): MadeClub[] {
  const out: MadeClub[] = [];
  for (const club of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(club) || typeof club.source !== 'string' || !isRecord(club.spec) || !isRecord(club.names)) continue;
    const { teamId, like, name, squad } = club.spec;
    if (!isWhole(teamId) || !isWhole(like) || typeof name !== 'string' || !Array.isArray(squad)) continue;
    const { full, abbr15, abbr10, abbr3 } = club.names;
    if (typeof full !== 'string' || typeof abbr15 !== 'string' || typeof abbr10 !== 'string' || typeof abbr3 !== 'string') continue;
    if (out.some((c) => c.source === club.source || c.spec.teamId === teamId)) continue;
    out.push({
      source: club.source,
      spec: club.spec as unknown as ClubSpec,
      // A pick that is not a team id is no pick: the rule gives the club its rival.
      ...(isWhole(club.rival) && club.rival >= 1 && club.rival !== teamId ? { rival: club.rival } : {}),
      // Whose place of last season it takes: the id of another club of the world database.
      ...(typeof club.lastAs === 'string' && club.lastAs !== '' && club.lastAs !== club.source ? { lastAs: club.lastAs } : {}),
      ...(typeof club.lastIn === 'string' && /^d\d+$/.test(club.lastIn) ? { lastIn: club.lastIn } : {}),
      ...(typeof club.kitMaker === 'string' ? { kitMaker: club.kitMaker } : {}),
      ...(typeof club.sponsor === 'string' ? { sponsor: club.sponsor } : {}),
      // A rating that is no rating is none: the players are then the like-club's copies, as the spec has them.
      ...(isWhole(club.rating) && club.rating >= 1 && club.rating <= 99 ? { rating: club.rating, ...(club.ratingTyped === true ? { ratingTyped: true as const } : {}) } : {}),
      names: { full, abbr15, abbr10, abbr3 },
      notes: Array.isArray(club.notes) ? club.notes.filter((n): n is string => typeof n === 'string') : [],
    });
  }
  return out;
}

/** Every club the project makes, design by design. */
export function madeClubsOf(state: ProjectState): MadeClub[] {
  return state.designs.flatMap((d) => d.clubs ?? []);
}

/**
 * Read a saved project. Anything that is not a design of a known kind is dropped rather
 * than trusted; a design whose choices no longer work shows its error in the Builder.
 */
export function parseProjectState(json: unknown): ProjectState {
  if (!isRecord(json) || json.version !== 1 || !Array.isArray(json.designs)) return EMPTY_PROJECT;
  const designs: Design[] = [];
  const seen = new Set<string>();
  for (const raw of json.designs as unknown[]) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !/^d\d+$/.test(raw.id) || seen.has(raw.id)) continue;
    if (typeof raw.parent !== 'string' || typeof raw.name !== 'string' || !isRecord(raw.options)) continue;
    if (!(DESIGN_KINDS as readonly unknown[]).includes(raw.kind)) continue;
    // A board of blocks is drawn straight from the design, so its two lists have to be lists.
    if (raw.kind === 'blocks' && (!Array.isArray(raw.options.blocks) || !Array.isArray(raw.options.wires))) continue;
    // So is an entry list: the Builder shows it row by row.
    if (raw.kind === 'leaguePhase' && !Array.isArray(raw.options.fill)) continue;
    if (raw.kind === 'groupsKnockout' && raw.options.fill !== undefined && !Array.isArray(raw.options.fill)) continue;
    if (raw.kind === 'groupsKnockout' && raw.options.arabCup !== undefined &&
      !(Array.isArray(raw.options.arabCup) && raw.options.arabCup.every(isWhole))) continue;
    if (raw.kind === 'groupsKnockout' && raw.options.goldCup !== undefined &&
      !(Array.isArray(raw.options.goldCup) && raw.options.goldCup.every(isWhole))) continue;
    if (raw.kind === 'groupsKnockout' && raw.options.nationsLeague !== undefined &&
      !(Array.isArray(raw.options.nationsLeague) && raw.options.nationsLeague.every(g => Array.isArray(g) && g.every(isWhole)))) continue;
    if (raw.kind === 'groupsKnockout' && raw.options.asianCup !== undefined &&
      !(Array.isArray(raw.options.asianCup) && raw.options.asianCup.every(g => Array.isArray(g) && g.every(isWhole)))) continue;
    if (raw.kind === 'groupsKnockout' && raw.options.copaAmerica !== undefined) {
      const field = raw.options.copaAmerica;
      if (!isRecord(field) || ![field.CONMEBOL, field.CONCACAF].every(ids => Array.isArray(ids) && ids.every(isWhole))) continue;
      if (field.qualified !== undefined && !(Array.isArray(field.qualified) && field.qualified.every(isWhole))) continue;
    }
    if (raw.kind === 'groupsKnockout' && raw.options.worldCup !== undefined) {
      const teams = raw.options.worldCup;
      if (!isRecord(teams) || WORLD_REGIONS.some(r => !Array.isArray(teams[r]) || !teams[r].every(isWhole))) continue;
    }
    if (raw.kind === 'groupsKnockout' && raw.options.qualifiers !== undefined) {
      const q = raw.options.qualifiers;
      if (!isRecord(q) || !isWhole(q.entrants) || !isWhole(q.groups) || !isWhole(q.finalsDay) ||
          !Array.isArray(q.days) || q.days.length !== 10 || !q.days.every(isWhole)) continue;
    }
    if (raw.kind === 'cupPair' && (!Array.isArray(raw.options.upperFill) || !Array.isArray(raw.options.lowerFill))) continue;
    seen.add(raw.id);
    const { league: _league, imported: _imported, clubs: _clubs, level: _level, lastSeason: _last, pools: _pools, ...rest } = raw;
    const league = readLeagueChoices(raw.league);
    const imported = readImported(raw.imported);
    const clubs = readMadeClubs(raw.clubs);
    const level = isWhole(raw.level) && raw.level >= 1 ? raw.level : undefined;
    const lastSeason = readLastSeason(raw.lastSeason);
    const pools = readPools(raw.pools);
    designs.push({
      ...rest, ...(league ? { league } : {}), ...(imported ? { imported } : {}), ...(clubs.length > 0 ? { clubs } : {}), ...(level !== undefined ? { level } : {}),
      ...(lastSeason ? { lastSeason } : {}), ...(pools ? { pools } : {}),
    } as unknown as Design);
  }
  const nations: NationDesign[] = [];
  for (const raw of Array.isArray(json.nations) ? (json.nations as unknown[]) : []) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !/^n\d+$/.test(raw.id) || nations.some((n) => n.id === raw.id)) continue;
    if (typeof raw.confed !== 'string' || !isRecord(raw.spec)) continue;
    const { code, nationId, like } = raw.spec;
    if (typeof code !== 'string' || typeof nationId !== 'number' || typeof like !== 'string') continue;
    nations.push(raw as unknown as NationDesign);
  }
  const simplified = readSimplified(json.simplified);
  const deleted = readDeleted(json.deleted);
  const log = readLog(json.log);
  const world = isRecord(json.world) && isText(json.world.snapshot) ? { snapshot: json.world.snapshot } : null;
  const updates = readUpdates(json.updates);
  const nationalTeams = readNationalTeams(json.nationalTeams);
  const groups = readGroups(json.groups);
  return {
    version: 1, designs, ...(nations.length > 0 ? { nations } : {}), ...(nationalTeams.length > 0 ? { nationalTeams } : {}), ...(groups.length > 0 ? { groups } : {}),
    ...(simplified.length > 0 ? { simplified } : {}), ...(deleted.length > 0 ? { deleted } : {}), ...(log.length > 0 ? { log } : {}),
    ...(world ? { world } : {}), ...(updates.length > 0 ? { updates } : {}),
  };
}

/**
 * The national teams of a saved project, keeping only what has the shape of one: a team once by its
 * id and by its nation. What is inside its spec is checked by the engine when it is written: a spec
 * that does not work shows its error on the National teams screen.
 */
function readNationalTeams(raw: unknown): MadeNationalTeam[] {
  const out: MadeNationalTeam[] = [];
  for (const team of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(team) || !isText(team.source) || !isRecord(team.spec) || !isRecord(team.names)) continue;
    const { teamId, like, nation, name, squad } = team.spec;
    if (!isWhole(teamId) || !isWhole(like) || !isWhole(nation) || typeof name !== 'string' || !Array.isArray(squad)) continue;
    const { full, abbr15, abbr10, abbr3 } = team.names;
    if (typeof full !== 'string' || typeof abbr15 !== 'string' || typeof abbr10 !== 'string' || typeof abbr3 !== 'string') continue;
    if (out.some((t) => t.source === team.source || t.spec.teamId === teamId || t.spec.nation === nation)) continue;
    out.push({
      source: team.source, spec: team.spec as unknown as NationalTeamSpec, names: { full, abbr15, abbr10, abbr3 }, inStrings: team.inStrings === true,
      level: isWhole(team.level) && team.level >= 1 && team.level <= 99 ? team.level : 65, ...(team.levelTyped === true ? { levelTyped: true as const } : {}),
      members: Array.isArray(team.members) ? (team.members as unknown[]).filter(isRecord) as unknown as NationalMember[] : [],
      notes: Array.isArray(team.notes) ? team.notes.filter((n): n is string => typeof n === 'string') : [],
    });
  }
  return out;
}

/** The groups of a saved project: an id once, a name, and nations each once. */
function readGroups(raw: unknown): GroupDesign[] {
  const out: GroupDesign[] = [];
  for (const group of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(group) || !isText(group.id) || !/^g\d+$/.test(group.id) || typeof group.name !== 'string' || out.some((g) => g.id === group.id)) continue;
    const nations = Array.isArray(group.nations) ? [...new Set(group.nations.filter((n): n is number => isWhole(n) && n >= 0))] : [];
    out.push({ id: group.id, name: group.name, nations });
  }
  return out;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** The deletions of a saved project: a competition once, with its name and the rows pointed at what is in its place. Whether one can still be made is seen when the project is built. */
function readDeleted(raw: unknown): Deletion[] {
  const out: Deletion[] = [];
  for (const entry of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(entry) || !isText(entry.competition) || out.some((d) => d.competition === entry.competition)) continue;
    const pointed = entry.pointed === undefined ? [] : (readPathRows(entry.pointed) ?? []);
    out.push({ competition: entry.competition, name: isText(entry.name) ? entry.name : entry.competition, ...(pointed.length > 0 ? { pointed } : {}) });
  }
  return out;
}

/** The simplifications of a saved project: a competition once, each with the paths that went. Whether one still fits is seen when the project is built. */
function readSimplified(raw: unknown): Simplification[] {
  const out: Simplification[] = [];
  for (const entry of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(entry) || !isText(entry.competition) || !Array.isArray(entry.removes) || entry.removes.length === 0 || !entry.removes.every(isText)) continue;
    if (out.some((s) => s.competition === entry.competition)) continue;
    out.push({ competition: entry.competition, removes: [...(entry.removes as string[])] });
  }
  return out;
}

/** The log of a saved project, keeping only lines that have the shape of one. */
function readLog(raw: unknown): LogEntry[] {
  const out: LogEntry[] = [];
  const count = (v: unknown): number => (isWhole(v) && v >= 0 ? v : 0);
  const snapshot = (v: unknown): string | null => (isText(v) ? v : null);
  for (const entry of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(entry) || !isText(entry.at) || Number.isNaN(Date.parse(entry.at))) continue;
    if ((entry.what === 'updated' || entry.what === 'update-undone') && isText(entry.batch)) {
      out.push({ at: entry.at, what: entry.what, batch: entry.batch, changes: count(entry.changes), from: snapshot(entry.from), to: snapshot(entry.to) });
      continue;
    }
    if ((entry.what === 'deleted' || entry.what === 'restored') && isText(entry.competition)) {
      out.push({
        at: entry.at, what: entry.what, competition: entry.competition, name: isText(entry.name) ? entry.name : entry.competition,
        objects: count(entry.objects), lines: count(entry.lines), rows: count(entry.rows),
      });
      continue;
    }
    if (!isText(entry.competition) || (entry.what !== 'simplified' && entry.what !== 'undone')) continue;
    out.push({
      at: entry.at, what: entry.what, competition: entry.competition, name: isText(entry.name) ? entry.name : entry.competition,
      objects: count(entry.objects), lines: count(entry.lines), retargeted: count(entry.retargeted),
    });
  }
  return out.slice(-LOG_KEPT);
}

const STATUSES: readonly unknown[] = ['auto', 'needs', 'queue'];

/**
 * The batches of a saved project, keeping only what has the shape of one. What a batch did is
 * only ever used to undo it, and undo looks at the project before it puts anything back, so a
 * part that makes no sense puts nothing back.
 */
function readUpdates(raw: unknown): UpdateBatch[] {
  const out: UpdateBatch[] = [];
  const count = (v: unknown): number => (isWhole(v) && v >= 0 ? v : 0);
  for (const entry of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(entry) || !isText(entry.id) || !/^u\d+$/.test(entry.id) || out.some((b) => b.id === entry.id)) continue;
    if (!isText(entry.at) || Number.isNaN(Date.parse(entry.at)) || !Array.isArray(entry.changes) || !Array.isArray(entry.patch)) continue;
    const changes: UpdateBatch['changes'] = [];
    for (const c of entry.changes as unknown[]) {
      if (isRecord(c) && isText(c.kind) && isText(c.text) && STATUSES.includes(c.status)) changes.push({ kind: c.kind, status: c.status as UpdateStatus, text: c.text });
    }
    const patch: DesignPatch[] = [];
    for (const p of entry.patch as unknown[]) {
      if (!isRecord(p) || !isText(p.design) || !Array.isArray(p.fields) || !Array.isArray(p.clubs)) continue;
      const fields = (p.fields as unknown[]).filter((f): f is DesignPatch['fields'][number] => isRecord(f) && (PATCH_PATHS as readonly unknown[]).includes(f.path));
      const clubs = (p.clubs as unknown[]).filter((c): c is DesignPatch['clubs'][number] => isRecord(c) && isText(c.source)
        && (c.before === null || isRecord(c.before)) && (c.after === null || isRecord(c.after)));
      const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
      const order = isRecord(p.order) && texts(p.order.before) && texts(p.order.after) ? { before: p.order.before, after: p.order.after } : null;
      patch.push({ design: p.design, fields, ...(order ? { order } : {}), clubs });
    }
    const check = isRecord(entry.check)
      ? {
        errors: count(entry.check.errors), warnings: count(entry.check.warnings),
        dryRun: isRecord(entry.check.dryRun) ? { problems: count(entry.check.dryRun.problems), warnings: count(entry.check.dryRun.warnings) } : null,
        lines: Array.isArray(entry.check.lines) ? entry.check.lines.filter(isText) : [],
      }
      : null;
    const undone = isRecord(entry.undone) && isText(entry.undone.at)
      ? { at: entry.undone.at, left: Array.isArray(entry.undone.left) ? entry.undone.left.filter(isText) : [] }
      : null;
    out.push({
      id: entry.id, at: entry.at, from: isText(entry.from) ? entry.from : null, to: isText(entry.to) ? entry.to : null,
      changes, patch, removed: readMadeClubs(entry.removed), check, ...(undone ? { undone } : {}),
    });
  }
  return out.slice(0, UPDATES_KEPT);
}
