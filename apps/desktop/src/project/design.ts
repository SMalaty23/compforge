/**
 * A project is the stock data plus the competitions Samer designs in the Builder.
 *
 * A design is small: which template, where it goes, its name and a handful of choices.
 * The engine turns those choices into a full template spec (calendar, zones, the rules
 * stock competitions of that kind carry) and the spec into compdata. Nothing here knows
 * about React or the disk.
 */
import {
  blocksFromOptions, cupFromOptions, cupPairFromOptions, groupsKnockoutFromOptions, HALF_SEASON, halfSeasonFromOptions, leagueFromOptions, leaguePhaseFromOptions,
  OWN_TABLE, playoffFromOptions, preseasonFromOptions, relegationPlayoffFromOptions, splitLeagueFromOptions, superCupFromOptions, toInt,
  type BlocksOptions, type ClubNames, type ClubSpec, type CompetitionSpec, type CupOptions, type FillSpec, type GroupsKnockoutOptions, type Half,
  type HalfSeasonFinals, type LeagueOptions, type LeaguePhaseOptions, type Model, type NationSpec, type PlayoffOptions, type PoolClub, type PreseasonOptions,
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

/** One line of the project's log (the paper's changes.log): a competition was simplified, or put back, and when. */
export interface LogEntry {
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

/** How many lines the log keeps: the newest. */
export const LOG_KEPT = 200;

export interface ProjectState {
  version: 1;
  designs: Design[];
  /** Nations added to the tree. They are built first, so competitions can go under them. */
  nations?: NationDesign[];
  /** The competitions that are simplified, in the order they were. */
  simplified?: Simplification[];
  /** What was simplified and put back, oldest first. It is in the project, so an export writes it into project.json. */
  log?: LogEntry[];
}

export const EMPTY_PROJECT: ProjectState = { version: 1, designs: [] };

/** True when the project changes nothing: no competition, no country, no simplification. A log alone changes nothing. */
export function changesNothing(state: ProjectState): boolean {
  return state.designs.length === 0 && (state.nations ?? []).length === 0 && (state.simplified ?? []).length === 0;
}

/** The simplification of the competition at `path`, when the project has one. */
export function simplificationOf(state: ProjectState, path: string): Simplification | undefined {
  return (state.simplified ?? []).find((s) => s.competition === path);
}

const logged = (state: ProjectState, entry: LogEntry): LogEntry[] => [...(state.log ?? []), entry].slice(-LOG_KEPT);

/** The project with a competition simplified, and a line in its log. A competition is simplified once: a second one replaces the first. */
export function withSimplified(state: ProjectState, made: Simplification, noted: Omit<LogEntry, 'what' | 'competition'>): ProjectState {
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
  const made = (state.log ?? []).findLast((entry) => entry.what === 'simplified' && entry.competition === path);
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
export function buildOrder(designs: readonly Design[]): Design[] {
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
    case 'groupsKnockout': return part === 0 ? (design.options.fill ?? []) : [];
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
    case 'groupsKnockout': return part === 0 ? (design.options.fill ?? design.options.enter.map((e): FillSpec => ({ league: e.league }))) : null;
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
    if (raw.kind === 'cupPair' && (!Array.isArray(raw.options.upperFill) || !Array.isArray(raw.options.lowerFill))) continue;
    seen.add(raw.id);
    const { league: _league, imported: _imported, clubs: _clubs, lastSeason: _last, pools: _pools, ...rest } = raw;
    const league = readLeagueChoices(raw.league);
    const imported = readImported(raw.imported);
    const clubs = readMadeClubs(raw.clubs);
    const lastSeason = readLastSeason(raw.lastSeason);
    const pools = readPools(raw.pools);
    designs.push({
      ...rest, ...(league ? { league } : {}), ...(imported ? { imported } : {}), ...(clubs.length > 0 ? { clubs } : {}), ...(lastSeason ? { lastSeason } : {}),
      ...(pools ? { pools } : {}),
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
  const log = readLog(json.log);
  return {
    version: 1, designs, ...(nations.length > 0 ? { nations } : {}), ...(simplified.length > 0 ? { simplified } : {}), ...(log.length > 0 ? { log } : {}),
  };
}

const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';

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
  for (const entry of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (!isRecord(entry) || !isText(entry.at) || Number.isNaN(Date.parse(entry.at)) || !isText(entry.competition)) continue;
    if (entry.what !== 'simplified' && entry.what !== 'undone') continue;
    out.push({
      at: entry.at, what: entry.what, competition: entry.competition, name: isText(entry.name) ? entry.name : entry.competition,
      objects: count(entry.objects), lines: count(entry.lines), retargeted: count(entry.retargeted),
    });
  }
  return out.slice(-LOG_KEPT);
}
