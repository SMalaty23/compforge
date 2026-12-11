/**
 * The Builder screen's view model (CLAUDE.md section 7.5): the project's designs, the one
 * that is open with its board and what it writes, and the lists its inspector chooses from.
 */
import {
  compOf, CUP_PAIR, GROUP_COUNTS, groupsShape, LEAGUE_PHASE_POT_SORTS, LEAGUE_PHASE_SIZES, leaguePhasePotSort, LEVEL, nodePath, resolvePath, stockOriginal,
  subtreeIds, tablePlaces,
  type CompNode, type FileName, type GroupsKnockoutOptions, type GroupsThrough, type Issue, type LeaguePhaseOptions, type LeagueRowSpec, type PoolClub,
} from '@compforge/engine';
import { leaguesAt, leagueTablesAt } from '../project/defaults.ts';
import { lastSeasonOf, partsOf, poolOf, takesLastSeason, type Design, type DesignKind, type ProjectState } from '../project/design.ts';
import { leaguePlacesOf, leagueTableName } from '../project/league.ts';
import type { BuiltDesign, Working } from '../project/working.ts';
import { linesAbout } from './compdata.ts';
import type { Ctx } from './context.ts';
import { flowView, type FlowVM } from './flow.ts';
import { hasGroupStage } from './format-check.ts';
import { groupTitle } from './members.ts';
import { humanizeConstant } from './format.ts';
import { compName, nationName, objectName } from './names.ts';
import { leagueLabel } from './structure.ts';

export interface Choice<T extends string | number = string> {
  value: T;
  label: string;
}

export interface FormatInfo {
  kind: DesignKind;
  label: string;
  /** One line on what it builds and which stock competition it is copied from. */
  about: string;
}

/** The formats the Builder offers, each a template copied from a stock competition (CLAUDE.md section 4.8). */
export const FORMATS: readonly FormatInfo[] = [
  { kind: 'league', label: 'League', about: 'One table. As the Premier League is built.' },
  { kind: 'aperturaClausura', label: 'Apertura / Clausura', about: 'Two tournaments a year, each a table and then rounds for the title. As Liga MX.' },
  { kind: 'splitLeague', label: 'Split league', about: 'A season, then a top and a bottom table. As the Scottish Premiership.' },
  { kind: 'playoff', label: 'Promotion play-off', about: 'Four or six clubs of a league table. As the EFL play-offs.' },
  { kind: 'relegationPlayoff', label: 'Relegation play-off', about: 'One tie between two leagues. As in Germany.' },
  { kind: 'cup', label: 'Cup', about: 'Seeded with byes (Scottish Cup) or a draw before every round (FA Cup).' },
  { kind: 'groupsKnockout', label: 'Groups, then knockout', about: 'Build a group cup, optionally with qualifiers and 24 finalists in one competition (EURO qualifying windows and EURO finals bracket).' },
  { kind: 'leaguePhase', label: 'League phase, then knockout', about: 'One table of 36 or 18: the top places wait, the next ones play off, the rest are out. As the Champions League.' },
  { kind: 'cupPair', label: 'Two cups that hang together', about: 'Groups and a knockout in each; the third-placed clubs of the upper cup drop into the lower one. As the Libertadores and the Sudamericana.' },
  { kind: 'superCup', label: 'Super cup', about: 'One game between the winners of last season. As the Community Shield.' },
  { kind: 'preseason', label: 'Pre-season tournament', about: '8 clubs, 3 games each. As the stock tournaments.' },
  { kind: 'blocks', label: 'From blocks', about: 'Put it together yourself: drag blocks onto the board and wire them. Rows as stock writes them.' },
];

/** The tie-breakers in words. The compdata value itself stays in sight as the chip's tooltip. */
const SORT_LABELS: Readonly<Record<string, string>> = {
  POINTS: 'Points',
  GOALDIFF: 'Goal difference',
  GOALSFOR: 'Goals scored',
  GOALSAWAY: 'Away goals',
  WINS: 'Wins',
  H2HPOINTS: 'Head-to-head points',
  H2HGOALDIFF: 'Head-to-head goal difference',
  H2HGOALSFOR: 'Head-to-head goals',
  H2HGOALSAWAY: 'Head-to-head away goals',
  UEFACOEF: 'UEFA coefficient',
  TEAMRATING: 'Team rating',
  PREVRANK: 'Previous rank',
  COUNTRY: 'Country',
};

export function sortLabel(rule: string): string {
  return SORT_LABELS[rule] ?? humanizeConstant(rule);
}

/**
 * How the clubs of a group stage get into the knockout (KNOCKOUT.md). Samer's decision:
 * stock templates only, so each choice is a copy of one stock competition and there is no
 * other way to pick. The words are the Builder's.
 */
export const THROUGH: readonly Choice<GroupsThrough>[] = [
  { value: 'crossed', label: 'Top two, crossed over' },
  { value: 'paired', label: 'Top two, groups in pairs' },
  { value: 'draw', label: 'Top two, then a draw' },
  { value: 'bestThirds', label: 'Top two and the best third-placed' },
];

/** What a stock original is called when the game's own name for it cannot be read. */
const ORIGINAL_NAMES: Readonly<Record<string, string>> = {
  'UEFA/SWED/C220': 'the Swedish cup', C2136: "the Women's Intl. Cup", 'AFC/C3005': 'the AFC Champions League', 'UEFA/C980': 'the EURO', C1991: 'the World Cup',
  'UEFA/C223': 'the Champions League', 'UEFA/C226': 'the Conference League', 'UEFA/C227': "the Women's Champions League",
  'CNBL/C1003': 'the Copa Libertadores', 'CNBL/C1014': 'the Copa Sudamericana',
};

/** A stock competition a format is copied from: its name in the game, and where it is when it is still in the tree. */
export interface Original {
  name: string;
  path: string | null;
}

function originalAt(ctx: Ctx, path: string): Original {
  const node = ctx.model.nodes.get(resolvePath(ctx.model, path) ?? -1);
  return node ? { name: compName(ctx, node), path } : { name: ORIGINAL_NAMES[path] ?? path, path: null };
}

export interface LeaguePhaseVM {
  /** The sizes stock has, as `<clubs>x<games>`. */
  sizes: Choice[];
  size: string;
  /** How the pot is ranked when the design does not say: as the stock competition of the size ranks its own. */
  potSort: string;
  potSorts: Choice[];
  /** What happens in it, sentence by sentence. */
  lines: string[];
  original: Original;
}

export const phaseSizeKey = (clubs: number, games: number): string => `${clubs}x${games}`;

/**
 * A "League phase, then knockout" design in words (KNOCKOUT.md, Samer's paper: stock
 * templates only). The sizes are the three stock has; the words are the Builder's.
 */
export function leaguePhaseView(ctx: Ctx, options: Pick<LeaguePhaseOptions, 'clubs' | 'games'>): LeaguePhaseVM {
  const sizes = LEAGUE_PHASE_SIZES.map((s) => ({ value: phaseSizeKey(s.clubs, s.games), label: `${s.clubs} clubs, ${s.games} games each: as ${originalAt(ctx, s.original).name}` }));
  const shape = LEAGUE_PHASE_SIZES.find((s) => s.clubs === options.clubs && s.games === options.games);
  const potSorts = LEAGUE_PHASE_POT_SORTS.map((rule) => ({ value: rule, label: sortLabel(rule) }));
  if (!shape) {
    return {
      sizes, size: phaseSizeKey(options.clubs, options.games), potSort: LEAGUE_PHASE_POT_SORTS[0]!, potSorts,
      lines: ['Stock has a league phase in three sizes and no other: pick one of them.'], original: originalAt(ctx, LEAGUE_PHASE_SIZES[0]!.original),
    };
  }
  const { clubs, games, direct, playoff } = shape;
  const waitsIn = shape.into === 'ROUND16' ? 'the round of 16' : 'the quarter-finals';
  return {
    sizes, size: phaseSizeKey(clubs, games), potSort: leaguePhasePotSort(clubs, games), potSorts,
    lines: [
      `One table of ${clubs}. Each club plays ${games} games against opponents the game picks itself; how it picks them is known for the sizes stock has and no other, so there is no other size.`,
      `Places 1 to ${direct} wait in ${waitsIn}. Places ${direct + 1} to ${direct + playoff} play a knockout play-off over two legs for the other ${playoff / 2} places. Places ${direct + playoff + 1} to ${clubs} are out.`,
      `Then ${shape.into === 'ROUND16' ? 'a round of 16, quarter-finals' : 'quarter-finals'}, semi-finals over two legs and a final.`,
    ],
    original: originalAt(ctx, shape.original),
  };
}

export interface CupPairVM {
  /** Places of each cup's pot. */
  places: number;
  lines: string[];
  upper: Original;
  lower: Original;
}

/** A "Two cups that hang together" design in words: one size, as stock has it once. */
export function cupPairView(ctx: Ctx): CupPairVM {
  const { groups, groupSize } = CUP_PAIR;
  return {
    places: groups * groupSize,
    lines: [
      `Each cup: ${groups} groups of ${groupSize}, each pair twice.`,
      'The upper cup: winners and runners-up into two pots, and a round of 16 drawn between them with two clubs of one group kept apart. Then quarter-finals, semi-finals and a final.',
      `The ${groups} third-placed clubs of the upper cup drop into the lower cup, where they play the runners-up of its groups in a play-off; the winners are drawn against its group winners.`,
      'Stock has this once and in this size only, so nothing can be resized.',
    ],
    upper: originalAt(ctx, CUP_PAIR.upper),
    lower: originalAt(ctx, CUP_PAIR.lower),
  };
}

/** The number of groups a way has that is nearest to `groups` (the smaller of two that are as near). */
export function nearestGroupCount(through: GroupsThrough, groups: number): number {
  return [...GROUP_COUNTS[through]].sort((a, b) => Math.abs(a - groups) - Math.abs(b - groups) || a - b)[0]!;
}

export interface ThroughVM {
  value: GroupsThrough;
  /** The numbers of groups this way has. */
  counts: Choice<number>[];
  /** What happens after the groups, sentence by sentence. */
  lines: string[];
  /** The stock competition it is copied from: its name in the game, and where it is when it is still in the tree. */
  original: { name: string; path: string | null };
}

/** The way a "Groups, then knockout" design takes its clubs on, in words. */
export function throughView(ctx: Ctx, options: Pick<GroupsKnockoutOptions, 'groups' | 'through'>): ThroughVM {
  const value = options.through ?? 'crossed';
  const { groups } = options;
  const counts = GROUP_COUNTS[value].map((n) => ({ value: n, label: `${n} groups` }));
  const lines: string[] = [];
  if (value === 'crossed') {
    lines.push('The top two of each group go through and cross over: a group winner meets the runner-up of the group mirrored to it (with four groups A1 v D2, B1 v C2).');
  } else if (value === 'paired') {
    lines.push('The top two of each group go through, and the groups are taken two at a time: the winner of A meets the runner-up of B, the winner of B the runner-up of A.');
  } else if (value === 'draw') {
    lines.push('The winners go into one pot and the runners-up into another, and every winner is drawn against a runner-up.');
    lines.push('The draw cannot put two clubs of one group together: the round carries the rows stock has for that (advance_maxteamsgroup, advance_maxteamsstageref).');
  } else if (GROUP_COUNTS.bestThirds.includes(groups)) {
    const shape = groupsShape('bestThirds', groups);
    const out = groups - shape.bestThirds;
    lines.push(`The top two of each group and the best ${shape.bestThirds} third-placed clubs go through to a round of ${shape.ties[0]! * 2}. The third-placed clubs are ranked against each other in a pot of their own, and the last ${out} of them are out.`);
    lines.push('A third-placed club can meet the winner of its own group again in that round, as it can in stock: the validator notes it and does not hold the export.');
    if (shape.thirdPlace) lines.push("The losers of the semi-finals play for third place. The round of the third-placed clubs carries the World Cup's own key (advance_2026_wc_third_place_setup); what that key does is not known.");
  } else {
    lines.push('Stock has the best third-placed clubs with 6 groups (the best four go on) and with 12 (the best eight), and with no other number.');
  }
  return { value, counts, lines, original: originalAt(ctx, stockOriginal(value, groups)) };
}

export interface DesignRow {
  design: Design;
  built: BuiltDesign;
  /** "Split league · Scotland". */
  where: string;
}

/** The league the open design is played in, when the database does not have it and CompForge writes it (CLAUDE.md section 4B). */
export interface LeagueRowVM {
  leagueId: number;
  /** The row as it is written. Null when it could not be worked out. */
  spec: LeagueRowSpec | null;
  /** Why it is not written, in plain words. */
  error: string | null;
  /** How many clubs its table has places for, when the design says. */
  places: number | null;
  /** Clubs CompForge makes for it: they are in the league besides the clubs that are picked. */
  made: number;
  /** The name it gets in FET's table when none is typed. */
  defaultName: string;
  /** The existing leagues its row can be made like. */
  likes: Choice<number>[];
  /** Leagues whose clubs can be taken in one go, with how many clubs each has now. */
  sources: (Choice<number> & { clubs: number })[];
  /** Clubs another new league of the project has taken. */
  taken: ReadonlySet<number>;
  /** Where each of its clubs comes from: "from Rest of World Men". */
  from: ReadonlyMap<number, string>;
  /** Where any other club plays now. */
  home: (team: number) => string;
}

export interface OpenDesign {
  design: Design;
  built: BuiltDesign;
  league: LeagueRowVM | null;
  /** "New · UEFA › Scotland · Split league". */
  crumbs: string;
  /** The competitions it made, each with what tells it apart ("Apertura", "Clausura"; empty for a single one). */
  parts: { label: string; path: string }[];
  /** The board of the first competition. A pair's second one is built the same way. */
  flow: FlowVM | null;
  /** Lines an export writes for this competition, per file (its own, and other objects' lines that point at it). */
  writes: { file: FileName; lines: number }[];
  /** What the validator says about this competition. */
  issues: Issue[];
  /** "Groups, then knockout": how its clubs get from the groups into the knockout. Null for any other format. */
  through: ThroughVM | null;
  /** The competitions it made that have a group stage: those can be played many times over to see what comes of it (KNOCKOUT.md). */
  checkable: { label: string; path: string }[];
  /** Last season's places of the competitions it made, where they are set by hand (ENTRY.md §5.4). */
  lastSeason: LastSeasonPart[];
  /** The clubs each competition it makes adds to nations' pools (ENTRY.md §2.10), one entry for each competition, in order. */
  pools: PoolPart[];
}

/** What one competition of a design adds to the pools of nations: rows of teamnationlinks.txt under its own list. */
export interface PoolPart {
  /** Which of the design's competitions, counted from 0. */
  part: number;
  /** Its own list: its asset id. */
  list: number;
  /** The clubs it adds, for the nations its rows name. */
  clubs: PoolClub[];
  /** Why they cannot be written, when they cannot. */
  error: string | null;
}

/**
 * Last season's final places of one competition a design makes (initteams.txt): what another
 * competition reads when a season starts, as a super cup reads the winner.
 */
export interface LastSeasonPart {
  /** Which of the design's competitions, counted from 0. */
  part: number;
  /** "Upper cup", "Apertura"; empty for a design that makes one competition. */
  label: string;
  path: string;
  /** How many places of its table the competition keeps: one for each place its UpdateTable tasks write. */
  places: number;
  /** Who is in them, champion first. Fewer than `places` when not every place has a club. */
  teams: readonly number[];
}

function lastSeasonParts(ctx: Ctx, design: Design, parts: readonly { label: string; path: string }[]): LastSeasonPart[] {
  if (!takesLastSeason(design)) return [];
  const out: LastSeasonPart[] = [];
  parts.forEach(({ label, path }, part) => {
    const id = resolvePath(ctx.model, path);
    const places = id === undefined ? 0 : tablePlaces(ctx.model, id);
    if (places > 0) out.push({ part, label, path, places, teams: lastSeasonOf(design, part) });
  });
  return out;
}

export interface BuilderVM {
  rows: DesignRow[];
  open: OpenDesign | null;
  /** Where a competition can go: countries first, then confederations, then the root. */
  parents: Choice[];
  /** Every league in the database, the open design's country first. The leagues the project writes are among them. */
  leagues: (Choice<number> & { clubs: number })[];
  /** The leagues the project writes into the database. */
  written: ReadonlySet<number>;
  /** League tables under the open design's parent: where a play-off takes its clubs from. */
  tables: (Choice & { slots: number })[];
  /** Competitions under the open design's parent: what a super cup can read, with how many places of its table each keeps. */
  comps: (Choice & { places: number })[];
  /** The whole project: lines added per file, and how much renumbering an export does. */
  project: { added: { file: FileName; lines: number }[]; renumbered: { objects: number; lines: number }; strings: number };
}

function placeLabel(ctx: Ctx, path: string): string {
  if (path === '') return 'International';
  const id = resolvePath(ctx.model, path);
  const node = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (!node) return path;
  if (node.level === LEVEL.NATION) return nationName(ctx, node);
  return objectName(ctx, node) || node.short;
}

function parents(ctx: Ctx): Choice[] {
  const nodes = [...ctx.model.nodes.values()];
  const nations = nodes.filter((n) => n.level === LEVEL.NATION)
    .map((n) => ({ value: nodePath(ctx.model, n.id), label: nationName(ctx, n) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const confeds = nodes.filter((n) => n.level === LEVEL.CONFED).map((n) => ({ value: nodePath(ctx.model, n.id), label: `${n.short} (confederation)` }));
  return [...nations, ...confeds, { value: '', label: 'International (the root)' }];
}

export function builderView(ctx: Ctx, state: ProjectState, working: Working, openId: string | null): BuilderVM {
  const builtById = new Map(working.designs.map((b) => [b.id, b]));
  const formatLabel = new Map(FORMATS.map((f) => [f.kind, f.label]));
  const rows: DesignRow[] = state.designs.map((design) => ({
    design,
    built: builtById.get(design.id) ?? { id: design.id, path: null, paths: [], error: 'not built' },
    where: `${formatLabel.get(design.kind) ?? design.kind} · ${placeLabel(ctx, design.parent)}`,
  }));

  const home = rows.find((r) => r.design.id === openId)?.design.parent ?? '';
  const local = new Set(leaguesAt(ctx, home).map((l) => l.id));
  const leagues = [...ctx.leagues.values()]
    .map((l) => ({ value: l.id, label: `${leagueLabel(ctx, l.id)} (${l.id})`, clubs: ctx.links.get(l.id)?.length ?? 0, here: local.has(l.id), level: l.level }))
    .sort((a, b) => Number(b.here) - Number(a.here) || (a.here ? a.level - b.level : a.label.localeCompare(b.label)))
    .map(({ value, label, clubs }) => ({ value, label, clubs }));
  const written = new Set(working.leagues.filter((l) => l.error === null).map((l) => l.leagueId));

  const row = rows.find((r) => r.design.id === openId) ?? null;
  let open: OpenDesign | null = null;
  if (row) {
    const { design, built } = row;
    const comps = built.paths.map((p) => ctx.model.nodes.get(resolvePath(ctx.model, p) ?? -1)).filter((n): n is CompNode => n !== undefined);
    const compIds = new Set(comps.map((c) => c.id));
    const inside = new Set(comps.flatMap((c) => subtreeIds(ctx.model, c.id)));
    const trail = design.parent === '' ? ['International'] : design.parent.split('/').map((_, i, parts) => placeLabel(ctx, parts.slice(0, i + 1).join('/')));
    const labels = partsOf(design).map((p) => p.label);
    const mine = working.leagues.find((l) => l.design === design.id) ?? null;
    let league: LeagueRowVM | null = null;
    if (mine) {
      const others = working.leagues.filter((l) => l.design !== design.id);
      const homes = new Map<number, number>();
      for (const [id, list] of ctx.links) for (const link of list) homes.set(link.teamId, id);
      league = {
        leagueId: mine.leagueId,
        spec: mine.spec,
        error: mine.error,
        places: leaguePlacesOf(design),
        made: working.clubs.filter((c) => c.design === design.id && c.error === null).length,
        defaultName: mine.spec ? leagueTableName(ctx.nations.get(mine.spec.countryId)?.name ?? '', design.name, mine.leagueId, mine.spec.level) : '',
        likes: leagues.filter((l) => !working.leagues.some((w) => w.leagueId === l.value)).map(({ value, label }) => ({ value, label })),
        sources: leagues.filter((l) => l.value !== mine.leagueId && l.clubs > 0),
        taken: new Set(others.flatMap((l) => l.spec?.clubs ?? [])),
        from: new Map(mine.from.filter((f) => !Number.isNaN(f.league)).map((f) => [f.team, `from ${leagueLabel(ctx, f.league)}`])),
        home: (team) => (homes.has(team) ? leagueLabel(ctx, homes.get(team)!) : ''),
      };
    }
    const parts = built.paths.map((path, i) => ({ label: labels[i] ?? '', path }));
    open = {
      design,
      built,
      league,
      crumbs: ['New', trail.join(' › '), formatLabel.get(design.kind) ?? design.kind].join(' · '),
      parts,
      flow: built.path === null ? null : flowView(ctx, built.path),
      writes: comps.length > 0 ? linesAbout(ctx, inside).map((f) => ({ file: f.file, lines: f.lines.length })) : [],
      issues: working.issues.filter((issue) => issue.id !== null && (inside.has(issue.id) || compIds.has(compOf(ctx.model, issue.id)?.id ?? -1))),
      through: design.kind === 'groupsKnockout' ? throughView(ctx, design.options) : null,
      checkable: parts.filter((part) => hasGroupStage(ctx, part.path)),
      lastSeason: lastSeasonParts(ctx, design, parts),
      pools: partsOf(design).map((p, part) => ({
        part, list: p.number, clubs: poolOf(design, part), error: working.pools.find((w) => w.design === design.id && w.part === part)?.error ?? null,
      })),
    };
  }

  const tables = leagueTablesAt(ctx, home).map((t) => {
    const group = ctx.model.nodes.get(resolvePath(ctx.model, t.path)!)!;
    return { value: t.path, label: `${compName(ctx, t.comp)}: ${groupTitle(ctx, group)} (${t.slots} places)`, slots: t.slots };
  });

  const homeNode = ctx.model.nodes.get(resolvePath(ctx.model, home) ?? -1);
  const comps = (homeNode?.children ?? [])
    .map((c) => ctx.model.nodes.get(c))
    .filter((n): n is CompNode => n !== undefined && n.level === LEVEL.COMP)
    // A super cup cannot read itself.
    .filter((n) => !(row && partsOf(row.design).some((p) => n.short === `C${p.number}`)))
    .map((n) => ({ value: nodePath(ctx.model, n.id), label: compName(ctx, n), places: tablePlaces(ctx.model, n.id) }));

  return {
    rows,
    open,
    parents: parents(ctx),
    leagues,
    written,
    tables,
    comps,
    project: { added: working.added, renumbered: working.renumbered, strings: working.strings.length },
  };
}
