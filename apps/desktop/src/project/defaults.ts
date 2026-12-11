/**
 * A new design, filled in from what is already there: the country's own top league, how
 * many clubs it has in the database, when its season runs. The Builder then only has to
 * be told what should differ.
 */
import {
  CUP_PAIR, indexes, LEAGUE_PHASE_SIZES, MAX_LEAGUE_ID, LEVEL, NO_ZONES, nodePath, resolvePath, SEASON, setting, slotCount, toInt,
  type CompNode, type FillSpec, type SeasonWindow,
} from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { isCompetition, stageKind, stagesOf, teamGroups } from '../model/structure.ts';
import { leagueIdOf } from './league.ts';
import { nextDesignId, numbersOf, type Design, type DesignKind, type ProjectState } from './design.ts';

/**
 * New asset ids are handed out from here. Below it are 9002 to 9004, which are Egypt's (see
 * `RESERVED_ASSET_IDS`), and 9001. That one was kept for the Egyptian Premier League until
 * 5 Dec 2026 and is kept for nothing now. It is still not handed out by itself, which is
 * Claude's choice: the name Samer once added for it in FET as a test may still be there.
 * Any of them can be typed in the Builder.
 */
export const FIRST_ASSET_ID = 9005;

/** A new database league needs an ID that fits FET even when it doubles as a competition asset. */
export function freeLeagueId(ctx: Ctx, state: ProjectState, preferred: number | null = null): number {
  const used = usedNumbers(ctx, state);
  for (const design of state.designs) {
    const league = leagueIdOf(design);
    if (league !== null) used.add(league);
  }
  const free = (id: number) => !used.has(id) && !ctx.db.leagueIds?.has(id);
  if (preferred !== null && preferred > 0 && preferred <= MAX_LEAGUE_ID && free(preferred)) return preferred;
  for (const kept of RESERVED_ASSET_IDS) used.add(kept.assetId);
  const available = (id: number) => free(id) && !['LeagueName_', 'LeagueName_Abbr15_', 'TrophyName_Abbr15_'].some((prefix) => ctx.db.strings?.has(prefix + id));
  for (let id = 4000; id <= MAX_LEAGUE_ID; id++) if (available(id)) return id;
  for (let id = 3999; id > 0; id--) if (available(id)) return id;
  throw new Error('No free league IDs remain in the FET range.');
}

/** An asset id that is kept for one competition of a nation: its men's league of a tier, or its cup. */
export type KeptAssetId = { assetId: number; nationId: number } & ({ tier: number } | { cup: true });

/**
 * The asset ids Samer has kept for Egypt (5 Dec 2026, asked which ids are Egypt's: "1336,
 * then 9002 to 9004"; CLAUDE.md section 4.9). The league is 1336, the id it has in his own
 * export of 4 Dec 2026. Nothing else is given one of these by itself.
 *
 * When each is handed out is Claude's: a league's when a league of that tier is imported, the
 * cup's to the first design of the Cup format under the nation.
 */
export const RESERVED_ASSET_IDS: readonly KeptAssetId[] = [
  // The Egyptian Premier League.
  { assetId: 1336, nationId: 111, tier: 1 },
  // "Egypt Cup", as in his export.
  { assetId: 9002, nationId: 111, cup: true },
  // Egypt's second and third tiers.
  { assetId: 9003, nationId: 111, tier: 2 },
  { assetId: 9004, nationId: 111, tier: 3 },
];
/** Stock pre-season tournaments are C90001 to C90011. */
export const FIRST_PRESEASON_CODE = 90012;

const DEFAULT_NAMES: Readonly<Record<DesignKind, string>> = {
  league: 'New league',
  aperturaClausura: 'New league',
  splitLeague: 'New split league',
  playoff: 'New play-off',
  relegationPlayoff: 'New relegation play-off',
  cup: 'New cup',
  groupsKnockout: 'New group cup',
  leaguePhase: 'New league-phase cup',
  cupPair: 'New upper cup',
  superCup: 'New super cup',
  preseason: 'Pre-season tournament',
  blocks: 'New competition',
};

/** Every number a competition in the model or a design of the project uses. */
export function usedNumbers(ctx: Ctx, state: ProjectState): Set<number> {
  const used = new Set<number>(state.designs.flatMap(numbersOf));
  for (const row of ctx.model.rows.settings) if (row[1] === 'asset_id') used.add(toInt(row[2]));
  for (const node of ctx.model.nodes.values()) {
    if (node.level === LEVEL.COMP || node.level === LEVEL.SPECIAL) used.add(toInt(node.short.slice(1)));
  }
  return used;
}

/** The first `count` numbers from `start` that no competition in the model and no design uses, and that are not kept for a league. */
export function freeNumbers(ctx: Ctx, state: ProjectState, start: number, count: number): number[] {
  const used = usedNumbers(ctx, state);
  for (const kept of RESERVED_ASSET_IDS) used.add(kept.assetId);
  const out: number[] = [];
  for (let n = start; out.length < count; n++) if (!used.has(n)) out.push(n);
  return out;
}

/** The first number from `start` that nothing uses. */
export function freeNumber(ctx: Ctx, state: ProjectState, start: number): number {
  return freeNumbers(ctx, state, start, 1)[0]!;
}

/** The asset id that is kept for a nation's men's league of a tier, or for its cup, whether or not something has it. Null when none is kept. */
export function keptIdOf(nationId: number, what: { tier: number } | 'cup'): number | null {
  return RESERVED_ASSET_IDS.find((r) => r.nationId === nationId && (what === 'cup' ? 'cup' in r : 'tier' in r && r.tier === what.tier))?.assetId ?? null;
}

/** The same, while it is free: null too when a competition of the model or a design of the project has it already. */
export function keptAssetId(ctx: Ctx, state: ProjectState, nationId: number, what: { tier: number } | 'cup'): number | null {
  const kept = keptIdOf(nationId, what);
  return kept !== null && !usedNumbers(ctx, state).has(kept) ? kept : null;
}

/** The nation a path is in (or is), or null for a confederation or the root. */
function nationOf(ctx: Ctx, path: string): CompNode | null {
  let id = resolvePath(ctx.model, path);
  for (let guard = 0; id !== undefined && guard < 8; guard++) {
    const node = ctx.model.nodes.get(id);
    if (!node) return null;
    if (node.level === LEVEL.NATION) return node;
    if (node.level < LEVEL.NATION) return null;
    id = node.parent;
  }
  return null;
}

/** The season window of whatever sits at `path`: its nation's own `schedule_seasonstartmonth` decides. */
export function seasonAt(ctx: Ctx, path: string): SeasonWindow {
  const nation = nationOf(ctx, path);
  return nation && setting(ctx.model, nation.id, 'schedule_seasonstartmonth') === 'JAN' ? SEASON.JAN : SEASON.JUL;
}

/** Men's leagues of the country at `path`, top tier first. Empty for a country with none in the database. */
export function leaguesAt(ctx: Ctx, path: string): { id: number; level: number; clubs: number }[] {
  const nation = nationOf(ctx, path);
  const nationId = nation ? toInt(setting(ctx.model, nation.id, 'nation_id')) : NaN;
  if (Number.isNaN(nationId)) return [];
  return [...ctx.leagues.values()]
    .filter((l) => l.countryId === nationId && !l.women)
    .sort((a, b) => a.level - b.level || a.id - b.id)
    .map((l) => ({ id: l.id, level: l.level, clubs: ctx.links.get(l.id)?.length ?? 0 }));
}

/**
 * The leagues a cup at `path` would take its clubs from: a country's own men's leagues by tier,
 * or, under a confederation (or the root), the top men's league of each of its countries in
 * the order of the tree. Leagues with no club in the database are left out.
 */
export function entryLeaguesAt(ctx: Ctx, path: string): { id: number; clubs: number }[] {
  if (nationOf(ctx, path) !== null) return leaguesAt(ctx, path).filter((l) => l.clubs > 0).map(({ id, clubs }) => ({ id, clubs }));
  const top = path === '' ? ctx.model.rootId : resolvePath(ctx.model, path);
  const out: { id: number; clubs: number }[] = [];
  const walk = (id: number, depth: number): void => {
    const node = ctx.model.nodes.get(id);
    if (!node || depth > 3) return;
    if (node.level === LEVEL.NATION) {
      const first = leaguesAt(ctx, nodePath(ctx.model, node.id)).find((l) => l.clubs > 0);
      if (first && !out.some((l) => l.id === first.id)) out.push({ id: first.id, clubs: first.clubs });
      return;
    }
    if (node.level < LEVEL.NATION) for (const child of node.children) walk(child, depth + 1);
  };
  if (top !== undefined) walk(top, 0);
  return out;
}

/**
 * Whole leagues, in order, until a pot of `places` is full. Only what is confirmed about
 * fills is used: a pot that is smaller than its leagues takes the top of the table (CLAUDE.md
 * section 4.5). `used` is how many of the leagues it took.
 */
export function wholeLeagues(leagues: readonly { id: number; clubs: number }[], places: number): { fill: FillSpec[]; used: number } {
  const fill: FillSpec[] = [];
  let clubs = 0;
  for (const league of leagues) {
    if (clubs >= places) break;
    fill.push({ league: league.id });
    clubs += league.clubs;
  }
  return { fill, used: fill.length };
}

/** Tables of league stages under `path`, with how many places each has: where a play-off can take clubs from. */
export function leagueTablesAt(ctx: Ctx, path: string): { path: string; slots: number; comp: CompNode }[] {
  const id = resolvePath(ctx.model, path);
  const root = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (!root) return [];
  const out: { path: string; slots: number; comp: CompNode }[] = [];
  for (const childId of root.children) {
    const comp = ctx.model.nodes.get(childId);
    if (!comp || !isCompetition(comp) || comp.level !== LEVEL.COMP) continue;
    for (const stage of stagesOf(ctx, comp)) {
      if (stageKind(ctx, stage) !== 'league') continue;
      for (const group of teamGroups(ctx, stage.id)) out.push({ path: nodePath(ctx.model, group.id), slots: slotCount(ctx.model, group.id), comp });
    }
  }
  return out;
}

/** The year the season starts in, as the root says (`schedule_year_start`). */
export function seasonYear(ctx: Ctx): number {
  const year = toInt(setting(ctx.model, ctx.model.rootId, 'schedule_year_start'));
  return Number.isNaN(year) ? 2026 : year;
}

/**
 * A new design of `kind` under `parent`. It may not build yet (a play-off in a country
 * with no league table, say); the Builder then shows why.
 */
export function newDesign(ctx: Ctx, state: ProjectState, kind: DesignKind, parent: string): Design {
  const id = nextDesignId(state);
  const name = DEFAULT_NAMES[kind];
  const nation = nationOf(ctx, parent);
  const nationId = nation ? toInt(setting(ctx.model, nation.id, 'nation_id')) : NaN;
  // The first cup under a nation that has an id kept for its cup gets that id (Egypt Cup: 9002).
  const assetId = (kind === 'cup' && !Number.isNaN(nationId) ? keptAssetId(ctx, state, nationId, 'cup') : null) ?? freeNumber(ctx, state, FIRST_ASSET_ID);
  const season = seasonAt(ctx, parent);
  const leagues = leaguesAt(ctx, parent);
  const top = leagues[0];
  const clubs = top && top.clubs >= 2 ? top.clubs : 12;
  const tables = leagueTablesAt(ctx, parent);
  const comps = (() => {
    const node = ctx.model.nodes.get(resolvePath(ctx.model, parent) ?? -1);
    return (node?.children ?? []).map((c) => ctx.model.nodes.get(c)).filter((n): n is CompNode => n !== undefined && n.level === LEVEL.COMP);
  })();

  switch (kind) {
    case 'league':
      return {
        id, kind, parent, name,
        options: {
          assetId: top ? assetId : freeLeagueId(ctx, state), ...(top ? { leagueId: top.id } : {}), teams: clubs, games: 2, zones: NO_ZONES,
          recordPlaces: Math.min(4, clubs), season, yearReal: seasonYear(ctx),
        },
      };
    case 'aperturaClausura': {
      // Three numbers: the two tournaments and the league they are played in, which must have no competition of its own.
      const taken = new Set(ctx.model.rows.settings.filter((r) => r[1] === 'asset_id').map((r) => toInt(r[2])));
      const league = leagues.find((l) => !taken.has(l.id));
      const [apertura, clausura] = freeNumbers(ctx, state, FIRST_ASSET_ID, 2) as [number, number];
      const teams = league && league.clubs >= 2 ? league.clubs : 18;
      return {
        id, kind, parent, name,
        options: {
          assetId: apertura, clausuraId: clausura, leagueId: league?.id ?? freeLeagueId(ctx, state), teams, games: 1,
          finals: teams >= 8 ? 'top8' : teams >= 4 ? 'top4' : 'top2', twoLegged: true,
          start: season === SEASON.JAN ? 'JAN' : 'JUL', yearReal: seasonYear(ctx),
        },
      };
    }
    case 'splitLeague': {
      const teams = clubs % 2 === 0 && clubs >= 8 ? clubs : 12;
      return {
        id, kind, parent, name,
        options: {
          assetId: top ? assetId : freeLeagueId(ctx, state), ...(top ? { leagueId: top.id } : {}), teams, games: teams <= 12 ? 3 : 2, top: teams / 2, secondGames: 1,
          relegation: 0, relegationPlayoff: 0, recordPlaces: Math.min(4, teams / 2), season, yearReal: seasonYear(ctx),
        },
      };
    }
    case 'playoff': {
      const table = tables.find((t) => t.slots >= 6) ?? tables[0];
      const league = table ? toInt(setting(ctx.model, table.comp.id, 'info_league_promo')) : NaN;
      return {
        id, kind, parent, name,
        options: { assetId, table: table?.path ?? '', format: 'semis', first: 3, promotesTo: Number.isNaN(league) ? (top?.id ?? 0) : league },
      };
    }
    case 'relegationPlayoff': {
      const [upper, lower] = [tables[0], tables[1] ?? tables[0]];
      return {
        id, kind, parent, name,
        options: {
          assetId,
          upper: { table: upper?.path ?? '', place: upper ? Math.max(1, upper.slots - 2) : 1 },
          lower: { table: lower?.path ?? '', place: 3 },
          promotesTo: leagues[0]?.id ?? 0, relegatesTo: leagues[1]?.id ?? 0,
        },
      };
    }
    case 'cup':
      return { id, kind, parent, name, options: { assetId, pairing: 'seeded', enter: [[{ league: top?.id ?? 0, clubs }]], season } };
    case 'groupsKnockout': {
      // Where no league is at home (a confederation, the root) a cup is entered by rows of its own: the top leagues of the
      // countries below, whole, until four groups of four are full. The rows are changed in the inspector (ENTRY.md §5.2).
      if (!top) {
        return { id, kind, parent, name, options: { assetId, enter: [], fill: wholeLeagues(entryLeaguesAt(ctx, parent), 16).fill, groups: 4, groupSize: 4, games: 1, season } };
      }
      const groups = [4, 8, 2].find((g) => clubs % g === 0 && clubs / g >= 3) ?? 4;
      return {
        id, kind, parent, name,
        options: { assetId, enter: [{ league: top?.id ?? 0, clubs }], groups, groupSize: Math.max(3, Math.floor(clubs / groups)), games: 1, season },
      };
    }
    case 'leaguePhase': {
      // The Champions League's size; the other two are picked in the inspector.
      const size = LEAGUE_PHASE_SIZES[0]!;
      return { id, kind, parent, name, options: { assetId, clubs: size.clubs, games: size.games, fill: wholeLeagues(entryLeaguesAt(ctx, parent), size.clubs).fill, season } };
    }
    case 'cupPair': {
      const [upperId, lowerId] = freeNumbers(ctx, state, FIRST_ASSET_ID, 2) as [number, number];
      const places = CUP_PAIR.groups * CUP_PAIR.groupSize;
      const all = entryLeaguesAt(ctx, parent);
      const upper = wholeLeagues(all, places);
      // The lower cup starts from the leagues the upper one did not take: a club plays in one of the two.
      const lower = wholeLeagues(all.slice(upper.used), places);
      return { id, kind, parent, name, options: { assetId: upperId, lowerId, lowerName: 'New lower cup', upperFill: upper.fill, lowerFill: lower.fill, season } };
    }
    case 'superCup': {
      const idx = indexes(ctx.model);
      // Last season's tables are what fills it: prefer competitions that have one.
      const withTable = comps.filter((c) => (idx.initteams.get(c.id) ?? []).length > 0);
      const [a, b] = withTable.length >= 2 ? withTable : comps;
      const from = a && b ? [{ comp: nodePath(ctx.model, a.id), places: 1 }, { comp: nodePath(ctx.model, b.id), places: 1 }] : [];
      return { id, kind, parent, name, options: { assetId, from } };
    }
    case 'blocks': {
      // Something that already builds, to add to: in a country with a league, its clubs in one table with a champion;
      // anywhere else an empty cup, which says on the board what it still needs.
      if (top) {
        return {
          id, kind, parent, name,
          options: {
            assetId, compType: 'LEAGUE', leagueId: top.id, season, yearReal: seasonYear(ctx),
            blocks: [
              { id: 'b1', type: 'entryLeague', league: top.id, clubs },
              { id: 'b2', type: 'table', clubs, games: 2 },
              { id: 'b3', type: 'exit', exit: 'champion' },
            ],
            wires: [{ id: 'w1', from: 'b1', to: 'b2' }, { id: 'w2', from: 'b2', to: 'b3', first: 1, count: 1 }],
          },
        };
      }
      return {
        id, kind, parent, name,
        options: {
          assetId, compType: 'CUP', season, yearReal: seasonYear(ctx),
          blocks: [{ id: 'b1', type: 'pot', clubs: 8, drawn: false }, { id: 'b2', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' }],
          wires: [{ id: 'w1', from: 'b1', to: 'b2', first: 1, count: 8 }],
        },
      };
    }
    case 'preseason': {
      // A pre-season tournament hangs off a confederation, whatever was open when it was added.
      const nation = nationOf(ctx, parent);
      const confed = nation ? nodePath(ctx.model, nation.parent) : parent;
      const january = season === SEASON.JAN;
      return {
        id, kind, parent: confed, name,
        options: {
          code: freeNumber(ctx, state, FIRST_PRESEASON_CODE), refLeagues: top ? [top.id] : [],
          inviteDay: january ? 35 : 190, ...(january ? { seasonStartMonth: 'JAN' } : {}),
        },
      };
    }
  }
}
