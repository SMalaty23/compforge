/**
 * A competition put together from blocks and wires (CLAUDE.md §7.5), turned into a
 * spelled-out competition (`custom.ts`).
 *
 * Blocks are what the Builder's palette offers: entries (the clubs of a league, named
 * clubs, and one for every other fill task of stock: ENTRY.md §5.2), stages (a league
 * table, groups, a knockout round, a pot) and exits (the title, promotion, relegation). A wire carries clubs from one block to the next: it is the
 * advancement rows between two stages, the fill task of an entry, or the meaning of a
 * table's places.
 *
 * Every block has places to fill and clubs to give, both in a fixed order:
 *  - a table or a pot gives its places 1, 2, 3...;
 *  - groups give the winners of every group, then the runners-up, and so on;
 *  - a knockout round gives its winners tie by tie, then its losers.
 * A wire takes a run of those (`first`, `count`) and puts them into the next free places
 * of its target, in the order the wires are listed. Entries take the first places of a
 * table or a pot, as the fill tasks of a stock cup do.
 *
 * What goes where is copied from stock, like the other templates:
 *  - tables belong to league competitions and groups to cups (no stock cup has a league
 *    table, no stock league has a group stage);
 *  - clubs of a league are filled into a table or a pot, never straight into a tie or a
 *    group (all 148 stock `FillFromLeague` rows);
 *  - a pot deals its clubs into groups the way the Swedish cup does;
 *  - a round that is fed from a shuffled pot is marked as drawn, as in the FA Cup;
 *  - which round a knockout stage is (final, semi-final...) follows from where its
 *    winners go; a one-tie round fed by the losers of the semi-finals is the third-place
 *    game (World Cup).
 *
 * Out of a group stage a board makes a fixed bracket (KNOCKOUT.md, Samer: stock templates
 * only, and "track who played who"). A round that would put two clubs of one group together
 * is refused; so is a draw out of a pot that holds the clubs of several groups, and such a
 * pot read by place. The draw is a way of the format "Groups, then knockout" (groups.ts), a
 * copy of a stock competition.
 *
 * A collector is the one pot that holds the clubs of several groups and is read by place: it
 * ranks one place of every group (the third-placed clubs) and hands the best on. Samer,
 * 7 Dec 2026: on a board it may be any size ("Any size": any number of groups, any number
 * of clubs going on), where KNOCKOUT.md kept it to the two sizes stock has. It is written as
 * the EURO's pot is (SMART.md §6, his paper: "SETUP group with advance_pointskeep (default,
 * Samer) + standings_sort"). A club that comes in by its rank can meet a club of its own
 * group again, as in the EURO: KNOCKOUT.md accepts that, and the validator notes it.
 *
 * A continental exit says that places of a league table, or the winner of a final, lead into
 * another competition, and the clubs get there by a fill row of that competition (ENTRY.md,
 * Samer's paper: "This is the CAF Champions League row for each league"). Samer, 7 Dec 2026:
 * "Exit adds the way in". Which row that is, is `continentalWays`; putting it into the other
 * competition is the app's business. In its own competition it writes no `info_slot_*` row,
 * only a label next to its places (Samer, 8 Dec 2026: "Write the label"): one of the two that
 * stock has, `info_label_slot_acl` or `info_label_slot_uel` (`continentalLabels`).
 */
import { fail, isInt, type SettingRow, type Zones } from './common.ts';
import { fillCount, type CustomGroupSpec, type CustomSettingRow, type CustomSpec, type CustomStageSpec, type FillSpec, type SlotSource } from './custom.ts';
import { COLLECTOR_SORT } from './groups.ts';
import { DEFAULT_SORT, leagueDays, leagueObjectives, leagueRounds, ROUND_OBJECTIVES, wholeRound, type SeasonWindow } from './options.ts';

export type BlockId = string;

export interface TableBlock { id: BlockId; type: 'table'; clubs: number; games: number }
export interface GroupsBlock { id: BlockId; type: 'groups'; groups: number; size: number; games: number }
export interface KnockoutBlock {
  id: BlockId; type: 'knockout'; ties: number; legs: 1 | 2;
  /**
   * How the clubs that come in are paired, counted in the order they come in:
   * `seeded` first against last (1 v 8, 2 v 7...: a table's top eight, a bracket that folds),
   * `halves` the first half against the second (1 v 5, 2 v 6...: seeds that wait for winners, as in the Scottish Cup),
   * `inOrder` as they come (1 v 2, 3 v 4...: the winners of neighbouring ties, a drawn pot).
   */
  pairing: KnockoutPairing;
  /** `match_matchsituation`, when it should not follow from the wiring: THIRDPLACE, ROUNDX... */
  round?: string;
}
export type KnockoutPairing = 'seeded' | 'halves' | 'inOrder';
export const KNOCKOUT_PAIRINGS: readonly KnockoutPairing[] = ['seeded', 'halves', 'inOrder'];

/** The two clubs of tie `t` (from 0) of a round of `ties`, as numbers (from 0) in the order the clubs come in. */
export function pairOf(pairing: KnockoutPairing, ties: number, t: number): [number, number] {
  if (pairing === 'seeded') return [t, 2 * ties - 1 - t];
  if (pairing === 'halves') return [t, ties + t];
  return [2 * t, 2 * t + 1];
}

export interface PotBlock { id: BlockId; type: 'pot'; clubs: number; drawn: boolean }
/**
 * A pot that ranks the clubs of one place of every group of a group stage, one from each, and
 * hands the best of them on by place: the best third-placed clubs. `clubs` is how many it
 * holds, which is the number of groups. The places a wire takes on are its best ones, from 1;
 * the clubs in the places nothing takes are out.
 *
 * `keep` is what the clubs bring along from their groups to be ranked by: their points
 * (`advance_pointskeep`, the EURO's pot, and the default: KNOCKOUT.md) or their whole record
 * (`advance_standingskeep`, the World Cup's pot of twelve).
 */
export interface CollectorBlock { id: BlockId; type: 'collector'; clubs: number; keep?: CollectorKeep }
export type CollectorKeep = 'points' | 'record';
export const COLLECTOR_KEEPS: readonly CollectorKeep[] = ['points', 'record'];
/** The key a collector's pot carries, naming the group stage its clubs come from. */
export const COLLECTOR_KEY: Readonly<Record<CollectorKeep, string>> = { points: 'advance_pointskeep', record: 'advance_standingskeep' };
export interface EntryLeagueBlock { id: BlockId; type: 'entryLeague'; league: number; clubs: number }
export interface EntryClubsBlock { id: BlockId; type: 'entryClubs'; teams: readonly number[] }
/**
 * An entry by one of the other fill tasks (ENTRY.md §5.2, Samer's paper): the first clubs of
 * another competition's table, with or without a league to fall back on; the next clubs of a
 * league up to a number per country; clubs of a nation that has no league; a coefficient
 * rank. It counts for as many clubs as its rule asks for.
 *
 * A `spare` one counts for none: its row is written where its wire is in the order, and it
 * only seats a club when the rows before it come up short. Stock's pots have such rows (the
 * Champions League asks for 45 clubs for 28 places; CLAUDE.md §4.5).
 */
export interface EntryRuleBlock { id: BlockId; type: 'entryRule'; fill: FillSpec; spare?: boolean }
export type ExitKind = 'champion' | 'promotion' | 'promotionPlayoff' | 'relegationPlayoff' | 'relegation' | 'continental';
/** The exits that say what a place means in its own competition (`info_slot_*`). A continental exit is none of them. */
export type ZoneExit = Exclude<ExitKind, 'continental'>;
/**
 * The label a continental exit writes next to its places (Samer, 8 Dec 2026: "Write the label").
 * Stock has two (CLAUDE.md §4.8): `acl` on three league tables, whose places lead into the AFC
 * Champions League, and `uel` on two cup finals, whose winner leads into the Europa League.
 */
export type ContinentalLabel = 'acl' | 'uel' | 'none';
export const CONTINENTAL_LABEL_KEY: Readonly<Record<Exclude<ContinentalLabel, 'none'>, string>> = { acl: 'info_label_slot_acl', uel: 'info_label_slot_uel' };
export interface ExitBlock {
  id: BlockId; type: 'exit'; exit: ExitKind;
  /** Promotion and relegation: asset id of the league the clubs go to (`info_league_promo`, `info_league_releg`). */
  league?: number;
  /**
   * A continental exit: the competition its places lead into, by its path (`CAF/C9010`). Its
   * clubs come into that competition by a fill row there (`continentalWays`).
   */
  into?: string;
  /**
   * A continental exit: the label next to its places. Left out, it is the one stock has for the
   * same places: `acl` for places of a league table, `uel` for the winner of a final.
   */
  label?: ContinentalLabel;
  /**
   * A continental exit that takes the winner of a final: the league whose best-placed club comes
   * in when the winner is in that competition already (`FillFromCompTableBackupLeague`). Left
   * out in a league competition, it is the league the competition is played in.
   */
  backupLeague?: number;
}

export type StageBlock = TableBlock | GroupsBlock | KnockoutBlock | PotBlock | CollectorBlock;
export type EntryBlock = EntryLeagueBlock | EntryClubsBlock | EntryRuleBlock;
export type Block = StageBlock | EntryBlock | ExitBlock;

export interface BlockWire {
  id: string;
  from: BlockId;
  to: BlockId;
  /** The first of `from`'s clubs it takes (from 1) and how many. Left out, it takes all of them (an entry always does). */
  first?: number;
  count?: number;
}

export interface BlocksOptions {
  assetId: number;
  compType: 'LEAGUE' | 'CUP';
  /** A league competition: the league in the database it is played in. */
  leagueId?: number;
  /** Stage blocks become stages in the order they are listed. */
  blocks: readonly Block[];
  /** Wires into one block fill it in the order they are listed. */
  wires: readonly BlockWire[];
  sort?: readonly string[];
  /** Final places kept for next season (`UpdateTable`). Default: the finalists of a cup, the champion of a league with a final, the top four of a table. */
  recordPlaces?: number;
  season: SeasonWindow;
  yearReal: number;
}

export const isStageBlock = (b: Block): b is StageBlock => b.type === 'table' || b.type === 'groups' || b.type === 'knockout' || b.type === 'pot' || b.type === 'collector';
export const isEntryBlock = (b: Block): b is EntryBlock => b.type === 'entryLeague' || b.type === 'entryClubs' || b.type === 'entryRule';
/** An entry that counts for no place: a fallback row. */
export const isSpareEntry = (b: Block): boolean => b.type === 'entryRule' && b.spare === true;

const whole = (n: unknown): number => (isInt(n) && n > 0 ? n : 0);

/** Places a block has to fill. */
export function blockSlots(b: Block): number {
  switch (b.type) {
    case 'table': case 'pot': case 'collector': return whole(b.clubs);
    case 'groups': return whole(b.groups) * whole(b.size);
    case 'knockout': return 2 * whole(b.ties);
    default: return 0;
  }
}

/** Clubs a block has to give: its places, a knockout round's winners and losers, an entry's clubs. */
export function blockOutputs(b: Block): number {
  switch (b.type) {
    case 'entryLeague': return whole(b.clubs);
    case 'entryClubs': return b.teams.length;
    case 'entryRule': return b.spare === true ? 0 : whole(fillCount(b.fill));
    case 'exit': return 0;
    default: return blockSlots(b);
  }
}

export interface BlockReport {
  /** Its stage number from 0, or null for an entry or an exit. */
  stage: number | null;
  slots: number;
  filled: number;
  outputs: number;
  /** Outputs that a wire takes on to another stage. */
  taken: number;
  /** The round a knockout block is (`match_matchsituation`), else null. */
  situation: string | null;
  /** What is wrong with it, in plain words. Empty when it is fine. */
  problems: string[];
}

export interface WireReport {
  /** The run of the source's outputs it carries. */
  first: number;
  clubs: number;
  /** It comes out of a shuffled pot. */
  drawn: boolean;
  problems: string[];
}

export interface BlocksReport {
  blocks: Record<BlockId, BlockReport>;
  wires: Record<string, WireReport>;
  /** What is wrong with the competition as a whole. */
  problems: string[];
  /** Nothing is wrong anywhere: it can be built. */
  ok: boolean;
}

/** What a wire's target gets: a place of an earlier group, or a club put in by a fill task. */
export type Incoming = { wire: BlockWire; source: Block; output: number };

/** A board worked out: what `blocksFromOptions` writes from, and what says whose every written row is (block-rows.ts). */
export interface BoardPlan {
  report: BlocksReport;
  /** The stage blocks in the order they are listed: stage 1, 2, 3... of the competition. */
  stages: StageBlock[];
  stageOf: Map<BlockId, number>;
  /** Per stage block: the wires that fill it, expanded club by club, entries first. */
  incoming: Map<BlockId, Incoming[]>;
  /** Per source block: its exit wires. */
  exits: Map<BlockId, { wire: BlockWire; exit: ExitBlock; first: number; count: number }[]>;
  situations: Map<BlockId, string>;
  /** The final whose clubs are the competition's first places for next season: the first stage that is one. Null when it has none. */
  final: BlockId | null;
}

const ROUND_BY_TIES: Readonly<Record<number, string>> = { 2: 'SEMI', 4: 'QUARTER', 8: 'ROUND16', 16: 'ROUND32', 32: 'ROUND64' };

/** How many places of its final a board keeps for next season (`UpdateTable`), when it has a final: the finalists of a cup, the champion of a league. */
const keptOfFinal = (o: Pick<BlocksOptions, 'recordPlaces' | 'compType'>): number => Math.min(2, Math.max(0, o.recordPlaces ?? (o.compType === 'CUP' ? 2 : 1)));

/** An exit wire that takes the winner of the final and nothing else. `final` is the round the competition's first places are read from. */
const isWinnerOfFinal = (source: Block, final: BlockId | null, e: { first: number; count: number }): boolean =>
  source.type === 'knockout' && source.id === final && e.first === 1 && e.count === 1;

export function planBoard(o: BlocksOptions): BoardPlan {
  const blocks: Record<BlockId, BlockReport> = {};
  const wires: Record<string, WireReport> = {};
  const problems: string[] = [];
  const byId = new Map<BlockId, Block>();
  const stages = o.blocks.filter(isStageBlock);
  const stageOf = new Map(stages.map((b, i) => [b.id, i]));
  for (const b of o.blocks) {
    if (byId.has(b.id)) problems.push(`two blocks share the id ${b.id}`);
    byId.set(b.id, b);
    blocks[b.id] = { stage: stageOf.get(b.id) ?? null, slots: blockSlots(b), filled: 0, outputs: blockOutputs(b), taken: 0, situation: null, problems: [] };
  }

  // --- each block on its own ---
  for (const b of o.blocks) {
    const say = (msg: string): void => void blocks[b.id]!.problems.push(msg);
    switch (b.type) {
      case 'table':
        if (!isInt(b.clubs) || b.clubs < 2) say('a table needs at least 2 clubs');
        if (!isInt(b.games) || b.games < 1 || b.games > 4) say('clubs meet 1 to 4 times');
        if (o.compType !== 'LEAGUE') say('a cup has groups, not a league table: no stock cup has one');
        break;
      case 'groups':
        if (!isInt(b.groups) || b.groups < 1) say('it needs at least one group');
        if (!isInt(b.size) || b.size < 2) say('a group needs at least 2 clubs');
        if (!isInt(b.games) || b.games < 1 || b.games > 4) say('clubs meet 1 to 4 times');
        if (o.compType !== 'CUP') say('a league has tables, not groups: no stock league has a group stage');
        break;
      case 'knockout':
        if (!isInt(b.ties) || b.ties < 1) say('it needs at least one tie');
        if (b.legs !== 1 && b.legs !== 2) say('a tie is one game or two legs');
        if (!KNOCKOUT_PAIRINGS.includes(b.pairing)) say('the pairing must be first against last, first half against second, or as they come');
        break;
      case 'pot':
        if (!isInt(b.clubs) || b.clubs < 1) say('a pot needs at least one club');
        break;
      case 'collector':
        if (!isInt(b.clubs) || b.clubs < 2) say('it ranks one club of every group, so it needs at least 2 places');
        if (b.keep !== undefined && !COLLECTOR_KEEPS.includes(b.keep)) say('it ranks its clubs by their points or by their whole record');
        if (o.compType !== 'CUP') say('it ranks clubs of a group stage, and a league has none');
        break;
      case 'entryLeague':
        if (!isInt(b.league) || b.league <= 0) say('pick the league its clubs come from');
        if (!isInt(b.clubs) || b.clubs < 1) say('it must bring at least one club');
        break;
      case 'entryClubs':
        if (b.teams.length === 0) say('no club is named yet');
        if (b.teams.some((t) => !isInt(t) || t <= 0)) say('a named club must be a team id');
        if (new Set(b.teams).size !== b.teams.length) say('a club is named twice');
        break;
      case 'entryRule': {
        const fill = b.fill as Partial<Record<'teams' | 'comp' | 'league' | 'cap' | 'backupLeague' | 'nation' | 'coefficientRank' | 'seasonCoefficientRank', unknown>>;
        const count = fillCount(b.fill);
        const id = (n: unknown): boolean => isInt(n) && n > 0;
        if (fill.teams !== undefined) say('named clubs are an entry of fixed clubs');
        else if (count === null) say('a whole league is an entry from a league');
        else if (!isInt(count) || count < 1) say('it must ask for at least one club');
        if (fill.comp !== undefined && (typeof fill.comp !== 'string' || fill.comp === '')) say('pick the competition whose final table it reads');
        if (fill.league !== undefined && !id(fill.league)) say('pick the league its clubs come from');
        if (fill.cap !== undefined && !id(fill.cap)) say('the most clubs of one country must be 1 or more');
        if (fill.backupLeague !== undefined && !id(fill.backupLeague)) say('pick the league that gives the next club');
        if (fill.nation !== undefined && !id(fill.nation)) say('pick the nation its clubs are of');
        if (fill.coefficientRank !== undefined && !id(fill.coefficientRank)) say('a coefficient rank is 1 or more');
        if (fill.seasonCoefficientRank !== undefined && !id(fill.seasonCoefficientRank)) say('a coefficient rank is 1 or more');
        break;
      }
      case 'exit':
        if (b.league !== undefined && (!isInt(b.league) || b.league <= 0)) say('the league must be a league id');
        if (b.exit === 'continental') {
          if (typeof b.into !== 'string' || b.into === '') say('pick the competition its places lead into');
          if (b.backupLeague !== undefined && (!isInt(b.backupLeague) || b.backupLeague <= 0)) say('the league to fall back on must be a league id');
          if (b.label !== undefined && !(['acl', 'uel', 'none'] as readonly string[]).includes(b.label)) say('the label is acl, uel or none: the two stock has, or no label');
        }
        break;
    }
  }

  // --- wires ---
  const incoming = new Map<BlockId, Incoming[]>(stages.map((b) => [b.id, []]));
  const fills = new Map<BlockId, Incoming[]>(stages.map((b) => [b.id, []]));
  const exits: BoardPlan['exits'] = new Map();
  /** Per source: how many stage wires and how many exit wires take each output. */
  const takenBy = new Map<BlockId, { stage: number[]; exit: ExitKind[][] }>();
  /** Entries that are wired to a table or a pot: a spare one gives no club, and is wired all the same. */
  const wired = new Set<BlockId>();
  const seenWire = new Set<string>();
  for (const w of o.wires) {
    const report: WireReport = { first: 1, clubs: 0, drawn: false, problems: [] };
    if (seenWire.has(w.id)) problems.push(`two wires share the id ${w.id}`);
    seenWire.add(w.id);
    wires[w.id] = report;
    const from = byId.get(w.from);
    const to = byId.get(w.to);
    if (!from || !to) {
      report.problems.push('one of its ends is not on the board');
      continue;
    }
    const outputs = blockOutputs(from);
    const first = isEntryBlock(from) ? 1 : (w.first ?? 1);
    const count = isEntryBlock(from) ? outputs : (w.count ?? outputs - first + 1);
    report.first = first;
    report.clubs = Math.max(0, count);
    report.drawn = from.type === 'pot' && from.drawn;
    if (from.type === 'exit') { report.problems.push('nothing comes out of an exit'); continue; }
    if (isEntryBlock(to)) { report.problems.push('nothing goes into an entry'); continue; }
    if (w.from === w.to) { report.problems.push('a block cannot feed itself'); continue; }
    // Stock fills a league table from its league or with named clubs, and by nothing else. Every other fill task targets a
    // pot (317 rows), but for eight FillFromCompTable rows into the tie of a final: the super cups, which are a format of their own.
    if (from.type === 'entryRule' && to.type === 'table') {
      report.problems.push('the clubs of this entry go into a pot: a league table is filled from its league or with named clubs');
      continue;
    }
    if (isSpareEntry(from)) {
      // A fallback row: it is written in its turn and takes no place of its own.
      if (to.type !== 'pot') report.problems.push('the clubs of an entry go into a league table or a pot (put a pot in between)');
      else wired.add(from.id);
      continue;
    }
    if (!isInt(first) || !isInt(count) || first < 1 || count < 1 || first + count - 1 > outputs) {
      report.problems.push(outputs === 0 ? 'its source has nothing to give yet' : `it asks for ${String(count)} from number ${String(first)} on, and its source gives ${outputs}`);
      continue;
    }
    if (isEntryBlock(from)) {
      if (to.type !== 'table' && to.type !== 'pot') {
        report.problems.push('the clubs of an entry go into a league table or a pot (put a pot in between)');
        continue;
      }
      for (let k = 0; k < count; k++) fills.get(to.id)!.push({ wire: w, source: from, output: k });
      blocks[from.id]!.taken += count;
      wired.add(from.id);
      continue;
    }
    const taken = takenBy.get(from.id) ?? { stage: new Array<number>(outputs).fill(0), exit: Array.from({ length: outputs }, () => [] as ExitKind[]) };
    takenBy.set(from.id, taken);
    if (to.type === 'exit') {
      if (from.type !== 'table' && from.type !== 'knockout') {
        report.problems.push('an exit takes places of a league table or of a knockout round');
        continue;
      }
      for (let k = first - 1; k < first - 1 + count; k++) taken.exit[k]!.push(to.exit);
      exits.set(from.id, [...(exits.get(from.id) ?? []), { wire: w, exit: to, first, count }]);
      blocks[to.id]!.filled += count;
      continue;
    }
    // stage to stage
    if (stageOf.get(from.id)! >= stageOf.get(to.id)!) {
      report.problems.push('clubs move from left to right: its source must come before its target');
      continue;
    }
    if (to.type === 'collector' && from.type !== 'groups') {
      report.problems.push('a collector ranks one place of every group: its clubs come from a group stage');
      continue;
    }
    for (let k = first - 1; k < first - 1 + count; k++) {
      taken.stage[k]!++;
      incoming.get(to.id)!.push({ wire: w, source: from, output: k });
    }
    blocks[from.id]!.taken += count;
  }

  // --- a club goes to one place only ---
  for (const [id, taken] of takenBy) {
    const twice = taken.stage.findIndex((n) => n > 1);
    if (twice !== -1) blocks[id]!.problems.push(`number ${twice + 1} of what it gives goes to two places`);
    // A place has one meaning in its own competition (the title can come on top of another, as in stock), and leads into one continental competition at most.
    const zone = (kinds: readonly ExitKind[]): ExitKind[] => kinds.filter((k) => k !== 'champion' && k !== 'continental');
    const clash = taken.exit.findIndex((kinds) => zone(kinds).length > 1 || kinds.filter((k) => k === 'champion').length > 1);
    if (clash !== -1) blocks[id]!.problems.push(`number ${clash + 1} of what it gives has two meanings`);
    const twoCups = taken.exit.findIndex((kinds) => kinds.filter((k) => k === 'continental').length > 1);
    if (twoCups !== -1) blocks[id]!.problems.push(`number ${twoCups + 1} of what it gives leads into two continental competitions`);
  }

  // --- every place filled exactly once; entries first ---
  for (const b of stages) {
    const report = blocks[b.id]!;
    const all = [...fills.get(b.id)!, ...incoming.get(b.id)!];
    incoming.set(b.id, all);
    report.filled = all.length;
    if (all.length > report.slots) report.problems.push(`${all.length} clubs come in and it has room for ${report.slots}`);
    else if (all.length < report.slots) report.problems.push(all.length === 0 ? `nothing comes in yet: it has ${report.slots} places to fill` : `${all.length} of its ${report.slots} places are filled`);
  }
  // --- a collector: one place of every group comes in, its best places go on ---
  for (const b of stages) {
    if (b.type !== 'collector') continue;
    const report = blocks[b.id]!;
    const held = incoming.get(b.id)!;
    const source = held[0]?.source;
    if (source !== undefined && source.type === 'groups' && isInt(source.groups) && source.groups >= 1) {
      const rank = Math.floor(held[0]!.output / source.groups);
      const oneRank = held.every((i) => i.source.id === source.id && Math.floor(i.output / source.groups) === rank);
      const each = new Set(held.map((i) => i.output % source.groups));
      if (!oneRank || each.size !== held.length || held.length !== source.groups) {
        report.problems.push(`it takes one place of every group, one club from each: wire one whole rank of the ${source.groups} groups into it, and nothing else`);
      }
    }
    const read = (takenBy.get(b.id)?.stage ?? []).flatMap((n, k) => (n > 0 ? [k] : []));
    if (read.length === 0) report.problems.push('none of its clubs goes on yet: wire its best places into a round');
    else if (read.some((k, i) => k !== i)) report.problems.push('it hands on its best clubs: the places that go on are 1 to n, with no gap');
  }
  for (const b of o.blocks) {
    if (isEntryBlock(b) && !wired.has(b.id)) blocks[b.id]!.problems.push('it is not wired to a table or a pot yet');
    if (b.type === 'exit' && blocks[b.id]!.filled === 0) blocks[b.id]!.problems.push('nothing is wired into it yet');
  }

  // --- who played whom (KNOCKOUT.md): out of a group stage, only the ways stock has ---
  /**
   * The groups a club that comes in can have played in, through any pots. Empty when it comes
   * from anywhere else. `ranked`: it comes by its rank in that collector, so it can be of any
   * of the collector's groups, and two clubs of one collector are never of one group.
   */
  type CameFrom = { groups: Map<string, string>; drawn: boolean; ranked: BlockId | null };
  const cameFrom = (item: Incoming, depth: number): CameFrom => {
    const source = item.source;
    const none: CameFrom = { groups: new Map<string, string>(), drawn: false, ranked: null };
    if (source.type === 'groups') {
      if (!isInt(source.groups) || source.groups < 2) return none;
      const group = item.output % source.groups;
      return { groups: new Map([[`${source.id}:${group}`, `place ${Math.floor(item.output / source.groups) + 1} of group ${String.fromCharCode(65 + group)}`]]), drawn: false, ranked: null };
    }
    if ((source.type !== 'pot' && source.type !== 'collector') || depth > 8) return none;
    const held = incoming.get(source.id) ?? [];
    if (source.type === 'pot' && !source.drawn) return held[item.output] ? cameFrom(held[item.output]!, depth + 1) : none;
    const all: CameFrom = { groups: new Map<string, string>(), drawn: source.type === 'pot', ranked: source.type === 'collector' ? source.id : null };
    for (const seat of held) for (const [group, place] of cameFrom(seat, depth + 1).groups) all.groups.set(group, place);
    return all;
  };
  for (const b of stages) {
    const held = incoming.get(b.id)!;
    if (b.type === 'pot' && !b.drawn) {
      // A pot that is not drawn hands its clubs on by place. Stock has that with clubs of several groups only where the pot ranks them.
      const seats = held.map((seat) => cameFrom(seat, 0));
      const groups = new Set(seats.flatMap((seat) => [...seat.groups.keys()]));
      if (seats.some((seat) => seat.ranked !== null)) blocks[b.id]!.problems.push('a pot that is not drawn cannot hold clubs that a collector ranked: wire the collector straight into the round');
      else if (groups.size >= 2) blocks[b.id]!.problems.push('a pot that is not drawn cannot hold the clubs of several groups: wire the groups straight into the round, or rank one place of every group in a collector');
    }
    if (b.type !== 'knockout' || !isInt(b.ties) || !KNOCKOUT_PAIRINGS.includes(b.pairing) || held.length !== 2 * b.ties) continue;
    for (let t = 0; t < b.ties; t++) {
      const [one, two] = pairOf(b.pairing, b.ties, t);
      const [first, second] = [cameFrom(held[one]!, 0), cameFrom(held[two]!, 0)];
      const shared = [...first.groups.keys()].find((group) => second.groups.has(group));
      if (shared === undefined) continue;
      // A club that comes by its rank among the clubs of several groups can be of the other club's group: the EURO has
      // that, KNOCKOUT.md accepts it, and the validator notes it (ko.rematch). A draw is still held to the rule below.
      if (!first.drawn && !second.drawn && (first.ranked !== null || second.ranked !== null)) continue;
      blocks[b.id]!.problems.push(first.drawn || second.drawn
        ? 'its draw can put two clubs of one group together. Stock draws after a group stage in one way: the winners out of one pot against the runners-up out of another (the AFC Champions League). That is the format "Groups, then knockout" with a draw'
        : `tie ${t + 1} is between two clubs of one group (${first.groups.get(shared)} and ${second.groups.get(shared)!.replace(/ of group \w+$/, '')}): two clubs of a group do not meet again in the first knockout round. Pair the round another way`);
      break;
    }
  }

  // --- which round a knockout block is ---
  const situations = new Map<BlockId, string>();
  const knockouts = stages.filter((b): b is KnockoutBlock => b.type === 'knockout');
  /** Where the winners of a knockout block go: the one stage block that takes all of them, or null. */
  const winnersGoTo = (b: KnockoutBlock): BlockId | null | 'nowhere' => {
    const targets = new Set<BlockId>();
    let sent = 0;
    for (const [target, list] of incoming) {
      for (const item of list) {
        if (item.source.id === b.id && item.output < b.ties) {
          targets.add(target);
          sent++;
        }
      }
    }
    if (sent === 0) return 'nowhere';
    return targets.size === 1 && sent === b.ties ? [...targets][0]! : null;
  };
  const fedByLosersOf = (b: KnockoutBlock): Set<BlockId> => new Set(
    (incoming.get(b.id) ?? []).filter((i) => i.source.type === 'knockout' && i.output >= (i.source as KnockoutBlock).ties).map((i) => i.source.id),
  );
  // The final: the last one-tie round whose winner goes nowhere else and that is not played by losers only.
  const terminal = knockouts.filter((b) => b.ties === 1 && winnersGoTo(b) === 'nowhere');
  const final = [...terminal].reverse().find((b) => fedByLosersOf(b).size === 0) ?? terminal[terminal.length - 1];
  if (final) situations.set(final.id, 'FINAL');
  // Back from the final: the round whose winners all go into it is the semi-finals, and so on.
  let next: KnockoutBlock | undefined = final;
  while (next) {
    const target: KnockoutBlock = next;
    const before = knockouts.find((b) => !situations.has(b.id) && winnersGoTo(b) === target.id && ROUND_BY_TIES[b.ties] !== undefined && b.ties === target.ties * 2);
    if (before) situations.set(before.id, ROUND_BY_TIES[before.ties]!);
    next = before;
  }
  for (const b of knockouts) {
    if (!situations.has(b.id)) {
      const semis = knockouts.find((s) => situations.get(s.id) === 'SEMI');
      const losers = fedByLosersOf(b);
      situations.set(b.id, b.ties === 1 && semis !== undefined && losers.size === 1 && losers.has(semis.id) ? 'THIRDPLACE' : 'ROUNDX');
    }
    if (b.round !== undefined && b.round !== '') situations.set(b.id, b.round);
    blocks[b.id]!.situation = situations.get(b.id)!;
  }

  // --- a continental exit: places of a league table, or the winner of the final ---
  const finalId = stages.find((b) => situations.get(b.id) === 'FINAL')?.id ?? null;
  const kept = keptOfFinal(o);
  for (const [sourceId, list] of exits) {
    const source = byId.get(sourceId)!;
    for (const e of list) {
      if (e.exit.exit !== 'continental' || source.type !== 'knockout') continue;
      if (!isWinnerOfFinal(source, finalId, e)) {
        wires[e.wire.id]!.problems.push('of a knockout round, a continental place is the winner of the final');
        continue;
      }
      const say = (msg: string): void => {
        if (!blocks[e.exit.id]!.problems.includes(msg)) blocks[e.exit.id]!.problems.push(msg);
      };
      // The competition that takes the winner reads it from this one's final table of last season.
      if (kept < 1) say('this competition keeps no place of its final for next season, so no other competition can read its winner: keep at least 1');
      if (e.exit.backupLeague === undefined && !(o.compType === 'LEAGUE' && isInt(o.leagueId) && o.leagueId > 0)) {
        say('pick the league whose next club comes in when the winner is in that competition already');
      }
    }
  }

  // --- the competition as a whole ---
  if (stages.length === 0) problems.push('there is no stage yet: add a league table, groups, a knockout round or a pot');
  if (o.compType === 'LEAGUE') {
    if (!isInt(o.leagueId) || o.leagueId <= 0) problems.push('a league competition must say which league of the database it is played in');
    if (!stages.some((b) => b.type === 'table')) problems.push('a league competition needs a league table');
  } else if (o.compType !== 'CUP') {
    problems.push('it must be a league or a cup');
  }
  const leagueOf = (kinds: readonly ExitKind[]): Set<number> => new Set(
    [...exits.values()].flat().filter((e) => kinds.includes(e.exit.exit) && e.exit.league !== undefined).map((e) => e.exit.league!),
  );
  if (leagueOf(['promotion', 'promotionPlayoff']).size > 1) problems.push('its promotion exits name different leagues');
  if (leagueOf(['relegation', 'relegationPlayoff']).size > 1) problems.push('its relegation exits name different leagues');

  const ok = problems.length === 0 && Object.values(blocks).every((b) => b.problems.length === 0) && Object.values(wires).every((w) => w.problems.length === 0);
  return { report: { blocks, wires, problems, ok }, stages, stageOf, incoming, exits, situations, final: finalId };
}

/** What is filled, what is taken and what is wrong, block by block and wire by wire. Never throws. */
export function inspectBlocks(o: BlocksOptions): BlocksReport {
  return planBoard(o).report;
}

/** The place of an earlier group that output number `k` (from 0) of a stage block stands for. */
export function sourceOf(block: StageBlock, stage: number, k: number): SlotSource {
  switch (block.type) {
    case 'groups':
      // Winners of every group first, then the runners-up...
      return { stage, group: k % block.groups, position: Math.floor(k / block.groups) + 1 };
    case 'knockout':
      return k < block.ties ? { stage, group: k, position: 1 } : { stage, group: k - block.ties, position: 2 };
    default:
      return { stage, group: 0, position: k + 1 };
  }
}

/**
 * The fill tasks of the entries wired into a table or a pot, in wire order (the order matters:
 * ENTRY.md §1). A drawn pot is filled in order, as the FA Cup's pots are. A fallback row is
 * written in its turn and takes no place.
 */
export function entryFills(o: BlocksOptions, b: StageBlock): { entry: EntryBlock; fill: FillSpec }[] {
  const byId = new Map(o.blocks.map((block) => [block.id, block]));
  const out: { entry: EntryBlock; fill: FillSpec }[] = [];
  let slot = 1;
  for (const wire of o.wires) {
    const entry = wire.to === b.id ? byId.get(wire.from) : undefined;
    if (!entry || !isEntryBlock(entry)) continue;
    if (entry.type === 'entryLeague') out.push({ entry, fill: b.type === 'pot' && b.drawn ? { league: entry.league, inOrder: true } : { league: entry.league } });
    else if (entry.type === 'entryClubs') out.push({ entry, fill: { teams: entry.teams, firstSlot: slot } });
    else out.push({ entry, fill: entry.fill });
    slot += blockOutputs(entry);
  }
  return out;
}

/** The exit that names the league clubs go up to (`up`) or down to: the first one wired that names one, as `blocksFromOptions` takes it. */
export function leagueExit(plan: Pick<BoardPlan, 'exits'>, up: boolean): ExitBlock | undefined {
  const kinds: readonly ExitKind[] = up ? ['promotion', 'promotionPlayoff'] : ['relegation', 'relegationPlayoff'];
  return [...plan.exits.values()].flat().find((e) => kinds.includes(e.exit.exit) && e.exit.league !== undefined)?.exit;
}

/** The zone of a table or a tie that each kind of exit stands for. A continental exit stands for none: it writes a label alone (`continentalLabels`). */
export const ZONE_OF: Readonly<Record<ZoneExit, keyof Zones>> = {
  champion: 'champion', promotion: 'promotion', promotionPlayoff: 'promotionPlayoff', relegationPlayoff: 'relegationPlayoff', relegation: 'relegation',
};

/**
 * What a continental exit asks of the competition it leads into: the fill row there that
 * brings its clubs (Samer, 7 Dec 2026: "Exit adds the way in").
 */
export interface ContinentalWay {
  exit: ExitBlock;
  /** Places of a league table, or the winner of the final. */
  of: 'table' | 'final';
  /** The block the places are of. */
  source: BlockId;
  /** The places, from 1, in order. The winner of a final is place 1. */
  places: number[];
  /**
   * The row. For places of a table: the league's next clubs that are not in, as many as there
   * are places, with that number as the most clubs of its country (ENTRY.md §2.7, Samer's paper:
   * "Egyptian Premier League: 2, cap 2"). For the winner of a final: the first place of this
   * competition's final table, with a league to fall back on (ENTRY.md §2.5).
   * Null while the board does not say enough: no league.
   */
  fill: FillSpec | null;
  /** The label written next to these places in this competition (`info_label_slot_acl`...), or null when it writes none. */
  label: string | null;
  /** The places that get it: all of them but a place that carries the champion's label (`continentalLabels`). */
  labelled: number[];
}

/** A label a continental exit writes next to one of its places: on group `group` (from 0) of stage block `block`, at place `position` (from 1). */
export interface ContinentalLabelRow { exit: BlockId; block: BlockId; group: number; position: number; key: string }

/**
 * The labels a board's continental exits write next to their places (Samer, 8 Dec 2026: "Write
 * the label"), in the order they are written: block by block, then group by group and place by
 * place. The key is the exit's `label`, or what stock writes for the same places: `acl` for
 * places of a league table (China, Korea and Saudi Arabia), `uel` for the winner of a final
 * (Denmark and Romania). A place that carries the champion's label keeps that one alone, as on
 * stock's three Asian tables (`info_label_slot_champ 1`, then `info_label_slot_acl` 2, 3 and 4).
 * A tie carries no champion's label (as stock), so the winner of a final gets the exit's
 * (stock's two finals: `info_slot_champ 1` and `info_label_slot_uel 1`).
 */
export function continentalLabels(plan: Pick<BoardPlan, 'stages' | 'exits' | 'final'>): ContinentalLabelRow[] {
  const out: ContinentalLabelRow[] = [];
  plan.stages.forEach((b, s) => {
    if (b.type !== 'table' && b.type !== 'knockout') return;
    const list = plan.exits.get(b.id) ?? [];
    const placesOf = (e: { first: number; count: number }): SlotSource[] => Array.from({ length: e.count }, (_, i) => sourceOf(b, s, e.first - 1 + i));
    // A table writes the labels of its zones, a tie does not: only on a table does a place carry the champion's label.
    const champion = new Set(b.type === 'table' ? list.filter((e) => e.exit.exit === 'champion').flatMap(placesOf).map((p) => `${p.group}:${p.position}`) : []);
    const rows = new Map<string, ContinentalLabelRow>();
    for (const e of list) {
      if (e.exit.exit !== 'continental') continue;
      if (b.type === 'knockout' && !isWinnerOfFinal(b, plan.final, e)) continue;
      const label = e.exit.label ?? (b.type === 'table' ? 'acl' : 'uel');
      if (label !== 'acl' && label !== 'uel') continue;
      const key = CONTINENTAL_LABEL_KEY[label];
      for (const p of placesOf(e)) {
        if (champion.has(`${p.group}:${p.position}`)) continue;
        rows.set(`${p.group}:${p.position}:${key}`, { exit: e.exit.id, block: b.id, group: p.group, position: p.position, key });
      }
    }
    out.push(...[...rows.values()].sort((x, y) => x.group - y.group || x.position - y.position));
  });
  return out;
}

/**
 * The ways into other competitions that a board's continental exits stand for, exit by exit in
 * the order of the blocks. `self` is the path of the board's own competition, which a row that
 * takes its winner reads. Never throws: an exit that is wired to something it cannot take gives no way.
 */
export function continentalWays(o: BlocksOptions, self: string): ContinentalWay[] {
  const plan = planBoard(o);
  const labels = continentalLabels(plan);
  const league = o.compType === 'LEAGUE' && isInt(o.leagueId) && o.leagueId > 0 ? o.leagueId : undefined;
  const out: ContinentalWay[] = [];
  for (const exit of o.blocks) {
    if (exit.type !== 'exit' || exit.exit !== 'continental') continue;
    const wired = [...plan.exits].flatMap(([source, list]) => list.filter((e) => e.exit.id === exit.id).map((e) => ({ source, ...e })));
    const labelOf = (source: BlockId, shape: 'acl' | 'uel'): Pick<ContinentalWay, 'label' | 'labelled'> => {
      const label = exit.label ?? shape;
      const mine = labels.filter((l) => l.exit === exit.id && l.block === source);
      return { label: label === 'none' ? null : CONTINENTAL_LABEL_KEY[label] ?? null, labelled: mine.map((l) => l.position) };
    };
    for (const table of plan.stages) {
      if (table.type !== 'table') continue;
      const places = [...new Set(wired.filter((e) => e.source === table.id).flatMap((e) => Array.from({ length: e.count }, (_, i) => e.first + i)))].sort((a, b) => a - b);
      if (places.length === 0) continue;
      out.push({ exit, of: 'table', source: table.id, places, fill: league !== undefined ? { league, top: places.length, cap: places.length } : null, ...labelOf(table.id, 'acl') });
    }
    for (const e of wired) {
      const source = plan.stages[plan.stageOf.get(e.source)!]!;
      if (!isWinnerOfFinal(source, plan.final, e)) continue;
      const backup = exit.backupLeague ?? league;
      out.push({ exit, of: 'final', source: source.id, places: [1], fill: backup !== undefined ? { comp: self, places: 1, backupLeague: backup } : null, ...labelOf(source.id, 'uel') });
    }
  }
  return out;
}

/**
 * The spelled-out competition a board of blocks stands for, with a calendar: every round
 * of every stage, in stage order, on the Saturdays of the season (Wednesdays are added
 * when there are more rounds than Saturdays). Throws with the first thing that is wrong.
 */
export function blocksFromOptions(o: BlocksOptions): CustomSpec {
  const { report, stages, stageOf, incoming, exits, situations, final } = planBoard(o);
  if (!report.ok) {
    const first = report.problems[0]
      ?? o.blocks.map((b, i) => (report.blocks[b.id]!.problems[0] ? `block ${i + 1} (${b.type}): ${report.blocks[b.id]!.problems[0]}` : undefined)).find((p) => p !== undefined)
      ?? o.wires.map((w, i) => (report.wires[w.id]!.problems[0] ? `wire ${i + 1}: ${report.wires[w.id]!.problems[0]}` : undefined)).find((p) => p !== undefined)
      ?? 'something on the board is not finished';
    fail(first);
  }

  // --- the calendar: every round of every stage, in order ---
  const needs = stages.map((b): { rounds: number; games: number } => {
    switch (b.type) {
      case 'table': return { rounds: leagueRounds(b.clubs, b.games), games: Math.floor(b.clubs / 2) };
      case 'groups': return { rounds: leagueRounds(b.size, b.games), games: b.groups * Math.floor(b.size / 2) };
      case 'knockout': return { rounds: b.legs, games: b.ties };
      default: return { rounds: 0, games: 0 };
    }
  });
  const total = needs.reduce((n, s) => n + s.rounds, 0);
  const days = total > 0 ? leagueDays(total, o.season) : [];
  let nextDay = 0;

  // The labels of the continental exits, after a group's other rows (stock's Asian tables and cup finals have them last).
  const labels = continentalLabels({ stages, exits, final });
  const labelsOf = (b: StageBlock, group: number): SettingRow[] => labels.filter((l) => l.block === b.id && l.group === group).map((l): SettingRow => [l.key, l.position]);
  const zonesOf = (b: StageBlock, group: number): Zones | undefined => {
    const zones: { -readonly [K in keyof Zones]: number[] } = {};
    for (const e of exits.get(b.id) ?? []) {
      const kind = e.exit.exit;
      if (kind === 'continental') continue;
      for (let k = e.first - 1; k < e.first - 1 + e.count; k++) {
        const source = sourceOf(b, 0, k);
        if (source.group === group) (zones[ZONE_OF[kind]] ??= []).push(source.position);
      }
    }
    return Object.keys(zones).length > 0 ? zones : undefined;
  };
  /** Outputs of a block that a wire takes on to another stage, as numbers from 0. `plays`: only into a stage that is not a collector. */
  const movesOn = (b: StageBlock, plays = false): Set<number> => new Set(
    [...incoming].flatMap(([target, list]) => (plays && stages[stageOf.get(target)!]!.type === 'collector' ? [] : list)).filter((i) => i.source.id === b.id).map((i) => i.output),
  );

  const firstTable = stages.findIndex((b) => b.type === 'table');
  const specStages: CustomStageSpec[] = stages.map((b, s) => {
    const need = needs[s]!;
    const rounds = days.slice(nextDay, nextDay + need.rounds).map(({ day, time }) => wholeRound(day, need.games, time));
    nextDay += need.rounds;
    const all = incoming.get(b.id)!;
    const fillItems = all.filter((i) => isEntryBlock(i.source));
    const sources = all.filter((i) => !isEntryBlock(i.source)).map((i) => sourceOf(i.source as StageBlock, stageOf.get(i.source.id)!, i.output));
    const fill = entryFills(o, b).map((e) => e.fill);
    const oneGroup = (extra: Partial<CustomGroupSpec>): CustomGroupSpec => ({
      slots: blockSlots(b),
      ...(fill.length > 0 ? { fill } : {}),
      ...(sources.length > 0 ? { from: [...fillItems.map(() => null), ...sources] } : {}),
      ...extra,
    });
    const advancing = [...movesOn(b)].sort((x, y) => x - y);

    if (b.type === 'pot') return { type: 'setup', ...(b.drawn ? { drawn: true } : {}), groups: [oneGroup({})] };

    if (b.type === 'collector') {
      // The EURO's pot of third-placed clubs: a setup stage with no name; the pot names the group stage its clubs are ranked by.
      const ranks = stageOf.get(all[0]!.source.id)!;
      return {
        type: 'setup', name: ' ',
        groups: [oneGroup({ settings: [[COLLECTOR_KEY[b.keep ?? 'points'], { stage: ranks }], ...COLLECTOR_SORT.map((rule): CustomSettingRow => ['standings_sort', rule])] })],
      };
    }

    if (b.type === 'table') {
      const zones = zonesOf(b, 0);
      const promoted = zones?.promotion ?? [];
      const relegated = zones?.relegation ?? [];
      // The usual targets only where the zones are the usual ones: promotion from the top, relegation from the bottom.
      const fromTop = promoted.length > 0 && [...promoted].sort((x, y) => x - y).every((p, i) => p === i + 1);
      const fromBottom = relegated.length > 0 && [...relegated].sort((x, y) => x - y).every((p, i) => p === b.clubs - relegated.length + 1 + i);
      const objectives = leagueObjectives(b.clubs, {
        champion: zones?.champion?.includes(1) ?? false, promotion: fromTop ? promoted.length : 0, promotionPlayoff: 0,
        relegation: fromBottom ? relegated.length : 0, relegationPlayoff: 0,
      });
      // Stock labels the places of a table that play on (Liga MX: 1 to 10), and those that lead into a continental cup.
      const settings = [...advancing.map((k): SettingRow => ['info_label_slot_adv_group', k + 1]), ...labelsOf(b, 0)];
      return {
        type: 'league', sort: o.sort ?? DEFAULT_SORT, ...(s === firstTable ? { yearReal: o.yearReal } : {}), rounds,
        groups: [oneGroup({
          games: b.games,
          ...(zones ? { zones } : {}),
          ...(objectives.length > 0 ? { objectives } : {}),
          ...(settings.length > 0 ? { settings } : {}),
        })],
      };
    }

    if (b.type === 'groups') {
      // A place of every group that plays on is labelled once, on the stage (Swedish cup). A place that only goes into a
      // collector is not: of its clubs only the best play on, and stock labels no such place (the EURO, the World Cup).
      const ranks = [...new Set([...movesOn(b, true)].sort((x, y) => x - y).map((k) => Math.floor(k / b.groups) + 1))];
      return {
        type: 'groups', sort: o.sort ?? DEFAULT_SORT, rounds,
        ...(ranks.length > 0 ? { settings: ranks.map((r): SettingRow => ['info_label_slot_adv_group', r]) } : {}),
        groups: Array.from({ length: b.groups }, (_, g): CustomGroupSpec => ({
          slots: b.size, games: b.games,
          // Dealt as the Swedish cup's pot is: the first clubs one to each group, every later row backwards.
          from: Array.from({ length: b.size }, (_, i) => sources[i === 0 ? g : (i + 1) * b.groups - g - 1]!),
        })),
      };
    }

    const situation = situations.get(b.id)!;
    const objectives = ROUND_OBJECTIVES[situation];
    return {
      type: 'knockout', legs: b.legs, situation, rounds,
      ...(all.some((i) => i.source.type === 'pot' && i.source.drawn) ? { drawn: true } : {}),
      groups: Array.from({ length: b.ties }, (_, t): CustomGroupSpec => {
        const [one, two] = pairOf(b.pairing, b.ties, t);
        const pair = [sources[one]!, sources[two]!];
        const zones = zonesOf(b, t);
        const settings = labelsOf(b, t);
        return { from: pair, ...(zones ? { zones } : {}), ...(objectives ? { objectives } : {}), ...(settings.length > 0 ? { settings } : {}) };
      }),
    };
  });

  // --- what is kept for next season ---
  let record: CustomSpec['record'];
  if (final !== null) {
    record = { stage: stageOf.get(final)!, group: 0, places: keptOfFinal(o) };
  } else if (firstTable !== -1) {
    const clubs = blockSlots(stages[firstTable]!);
    record = { stage: firstTable, group: 0, places: Math.min(clubs, Math.max(0, o.recordPlaces ?? Math.min(4, clubs))) };
  }

  const promotesTo = leagueExit({ exits }, true)?.league;
  const relegatesTo = leagueExit({ exits }, false)?.league;

  return {
    kind: 'custom', assetId: o.assetId, compType: o.compType,
    ...(o.compType === 'LEAGUE' && o.leagueId !== undefined ? { leagueId: o.leagueId } : {}),
    ...(promotesTo !== undefined ? { promotesTo } : {}),
    ...(relegatesTo !== undefined ? { relegatesTo } : {}),
    ...(record && record.places > 0 ? { record } : {}),
    stages: specStages,
  };
}
