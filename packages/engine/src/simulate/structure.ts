/**
 * How the simulator reads the compobj tree: what a group is (a pot, a table, a tie), which
 * settings apply to it, and which season a competition is played in.
 *
 * One reading here is INFERRED, not confirmed, and the simulator says so in its notes
 * (`SIM_NOTES` in index.ts): a setting that an object does not carry itself is taken from what
 * it sits in, up to the root (CLAUDE.md §4.2: the root holds the defaults, such as 3 points for
 * a win). That `schedule_year_start` and `schedule_year_offset` say which years a competition
 * is played is CONFIRMED (Samer, CLAUDE.md §4.6).
 */
import { indexes, setting, settingsAll, slotCount, type CompNode, type Model } from '../model.ts';
import { LEVEL } from '../schema.ts';
import { toInt } from '../util.ts';
import type { TableRules } from './standings.ts';

export type GroupKind =
  /** A group in a `SETUP` stage: it holds clubs and hands them on, and plays no games. */
  | 'pot'
  /** A league table or a group of a group stage: everyone plays everyone. */
  | 'table'
  /** Two clubs in a knockout stage: place 1 is the winner, place 2 the loser (CONFIRMED, CLAUDE.md §4.4). */
  | 'tie'
  /** A group of a `FRIENDLY` stage: the game arranges those games itself. */
  | 'friendly'
  /** Something the simulator has no reading for. */
  | 'unknown';

/** The stage (level 4) a group sits in, through any groups it is nested in. Null under a pre-season tournament. */
export function stageOfGroup(model: Model, id: number): CompNode | null {
  let node = model.nodes.get(id);
  for (let guard = 0; node && guard < 16; guard++) {
    if (node.level === LEVEL.STAGE) return node;
    if (node.level !== LEVEL.GROUP) return null;
    node = model.nodes.get(node.parent);
  }
  return null;
}

/** The object and what it sits in, nearest first, up to the root. */
function upward(model: Model, id: number): CompNode[] {
  const out: CompNode[] = [];
  let node = model.nodes.get(id);
  for (let guard = 0; node && guard < 16; guard++) {
    out.push(node);
    const parent = model.nodes.get(node.parent);
    if (!parent || parent === node) break;
    node = parent;
  }
  return out;
}

/** A setting of this object, or of the nearest thing it sits in that carries it (INFERRED, see the file comment). */
export function inherited(model: Model, id: number, key: string): string | undefined {
  for (const node of upward(model, id)) {
    const value = setting(model, node.id, key);
    if (value !== undefined) return value;
  }
  return undefined;
}

/** Every value of a repeated setting, from the nearest object that carries the key at all. */
export function inheritedAll(model: Model, id: number, key: string): string[] {
  for (const node of upward(model, id)) {
    const values = settingsAll(model, node.id, key);
    if (values.length > 0) return values;
  }
  return [];
}

/**
 * The stage type that decides what a group is: its own `match_stagetype` (pre-season
 * tournaments and one Italian play-off keep it on the group), else its stage's.
 */
function stageType(model: Model, group: CompNode): { type: string | undefined; situation: string | undefined } {
  const own = setting(model, group.id, 'match_stagetype');
  const stage = stageOfGroup(model, group.id);
  return {
    type: own ?? (stage ? setting(model, stage.id, 'match_stagetype') : undefined),
    situation: stage ? setting(model, stage.id, 'match_matchsituation') : undefined,
  };
}

/**
 * What a group is. A league stage often has no `match_stagetype` at all in stock; every one
 * of those says `match_matchsituation LEAGUE` (or `GROUP`) itself, which is what is read here.
 */
export function groupKind(model: Model, group: CompNode): GroupKind {
  const { type, situation } = stageType(model, group);
  if (type === 'SETUP') return 'pot';
  if (type === 'KO1LEG' || type === 'KO2LEGS') return slotCount(model, group.id) === 2 ? 'tie' : 'unknown';
  if (type === 'FRIENDLY') return 'friendly';
  if (type === 'LEAGUE') return 'table';
  if (type === undefined && (situation === 'LEAGUE' || situation === 'GROUP')) return 'table';
  return 'unknown';
}

/**
 * How a group's table is counted and sorted: points for a win, a draw and a defeat and the
 * `standings_sort` keys, each from the group or the nearest thing it sits in. `sort` replaces
 * the keys when a pot brings its own.
 */
export function tableRulesOf(model: Model, groupId: number, rating: (team: number) => number | null, sort?: readonly string[]): TableRules {
  const points = (key: string, fallback: number): number => {
    const value = toInt(inherited(model, groupId, key));
    return Number.isNaN(value) ? fallback : value;
  };
  return {
    win: points('standings_pointswin', 3),
    draw: points('standings_pointsdraw', 1),
    loss: points('standings_pointsloss', 0),
    sort: sort ?? inheritedAll(model, groupId, 'standings_sort'),
    rating,
  };
}

/** One game or two, for a tie. */
export function tieLegs(model: Model, group: CompNode): 1 | 2 {
  return stageType(model, group).type === 'KO2LEGS' ? 2 : 1;
}

/** True when the clubs of this pot are shuffled before they leave it (`advance_randomdraw 1` on its stage, CLAUDE.md §4.8). */
export function isShuffled(model: Model, group: CompNode): boolean {
  const stage = stageOfGroup(model, group.id);
  return stage !== null && setting(model, stage.id, 'advance_randomdraw') === '1';
}

/** `standings_sort` of a pot: its own rows, else those of its setup stage. A competition's list is for its tables. */
export function potSort(model: Model, pot: CompNode): string[] {
  const own = settingsAll(model, pot.id, 'standings_sort');
  if (own.length > 0) return own;
  const stage = stageOfGroup(model, pot.id);
  return stage ? settingsAll(model, stage.id, 'standings_sort') : [];
}

/**
 * The earlier stage whose results a group starts from, and how much of them (CLAUDE.md §4.2,
 * the split leagues): `advance_standingskeep` carries the whole record, `advance_pointskeep`
 * the points, cut by `advance_pointskeeppercentage` and rounded as `advance_pointskeeprounding`
 * says. The keys sit on the group or on its stage. That one key means "the whole record" and
 * the other "the points" is read off their names (INFERRED).
 */
export interface Carry {
  /** Id of the stage the results come from. */
  stage: number;
  /** The whole record comes along, not only the points. */
  whole: boolean;
  /** Share of the points that is kept, 0 to 100. */
  percent: number;
  rounding: 'UP' | 'DOWN';
}

export function carryOf(model: Model, group: CompNode): Carry | null {
  const stage = stageOfGroup(model, group.id);
  const own = (key: string): string | undefined => setting(model, group.id, key) ?? (stage ? setting(model, stage.id, key) : undefined);
  const whole = toInt(own('advance_standingskeep'));
  const points = toInt(own('advance_pointskeep'));
  const from = Number.isNaN(whole) ? points : whole;
  if (Number.isNaN(from) || model.nodes.get(from)?.level !== LEVEL.STAGE) return null;
  const percent = toInt(own('advance_pointskeeppercentage'));
  return {
    stage: from,
    whole: !Number.isNaN(whole),
    percent: Number.isNaN(percent) ? 100 : Math.max(0, Math.min(100, percent)),
    rounding: own('advance_pointskeeprounding') === 'UP' ? 'UP' : 'DOWN',
  };
}

/**
 * How a pot hands its clubs on (CLAUDE.md §4.4, §4.8):
 *  - `seated`: in the order the tasks and advancement put them in, so place 3 of the pot is the
 *    club in its third place;
 *  - `drawn`: its stage shuffles them first (`advance_randomdraw 1`);
 *  - `ranked`: the pot or its setup stage carries a `standings_sort` list, or its clubs bring
 *    results from an earlier stage (the best third-placed clubs of a group stage).
 */
export type PotOrder = 'seated' | 'drawn' | 'ranked';

export function potOrder(model: Model, pot: CompNode): PotOrder {
  if (carryOf(model, pot) !== null || potSort(model, pot).length > 0) return 'ranked';
  return isShuffled(model, pot) ? 'drawn' : 'seated';
}

/**
 * The stage whose groups the two clubs of a tie may not share: `advance_maxteamsgroup 1` with
 * `advance_maxteamsstageref`, on the tie or on anything it sits in up to its stage. Stock has
 * the two rows on the stage of a drawn round (the AFC Champions League, the Libertadores) and
 * on the two sections of the EFL Trophy's first knockout round. What they mean is Samer's
 * paper (KNOCKOUT.md): "stop two teams from the same group meeting". Null when nothing says so.
 */
export function keptApart(model: Model, group: CompNode): number | null {
  let node: CompNode | undefined = group;
  for (let guard = 0; node && node.level >= LEVEL.STAGE && guard < 16; guard++) {
    if (setting(model, node.id, 'advance_maxteamsgroup') === '1') {
      const stage = toInt(setting(model, node.id, 'advance_maxteamsstageref'));
      return Number.isNaN(stage) ? null : stage;
    }
    node = model.nodes.get(node.parent);
  }
  return null;
}

/**
 * The places of a pot that nothing reads, counted from 1, when the pot ranks clubs of several
 * groups and hands the best of them on by place: the third-placed clubs of the EURO and of
 * the World Cup. The clubs in those places are out (KNOCKOUT.md). Empty for any other group:
 * a pot that is drawn from, a pot of one group's clubs, a pot whose every place is read.
 */
export function unreadPlaces(model: Model, potId: number): number[] {
  const pot = model.nodes.get(potId);
  if (!pot || pot.level !== LEVEL.GROUP || groupKind(model, pot) !== 'pot' || isShuffled(model, pot)) return [];
  const idx = indexes(model);
  const tables = new Set<number>();
  for (const row of idx.advTo.get(potId) ?? []) {
    const from = model.nodes.get(toInt(row[0]));
    if (from && from.level === LEVEL.GROUP && groupKind(model, from) === 'table') tables.add(from.id);
  }
  if (tables.size < 2) return [];
  const read = new Set((idx.advFrom.get(potId) ?? []).map((row) => toInt(row[1])).filter((place) => place >= 1));
  if (read.size === 0) return [];
  const out: number[] = [];
  for (let place = 1; place <= slotCount(model, potId); place++) if (!read.has(place)) out.push(place);
  return out;
}

/**
 * The group stages of a competition, in order: stages of `GROUP` games with two or more
 * tables. They are what KNOCKOUT.md is about. A league's one table is not one.
 */
export function groupStages(model: Model, compId: number): CompNode[] {
  const out: CompNode[] = [];
  for (const id of model.nodes.get(compId)?.children ?? []) {
    const stage = model.nodes.get(id);
    if (!stage || stage.level !== LEVEL.STAGE || !settingsAll(model, stage.id, 'match_matchsituation').includes('GROUP')) continue;
    let tables = 0;
    const walk = (node: CompNode, depth: number): void => {
      if (slotCount(model, node.id) > 0 && groupKind(model, node) === 'table') tables++;
      if (depth < 8) for (const child of node.children) {
        const next = model.nodes.get(child);
        if (next) walk(next, depth + 1);
      }
    };
    for (const child of stage.children) {
      const group = model.nodes.get(child);
      if (group) walk(group, 0);
    }
    if (tables >= 2) out.push(stage);
  }
  return out;
}

/** The groups under a competition that hold clubs (have standings rows), in tree order. */
export function teamGroups(model: Model, compId: number): CompNode[] {
  const out: CompNode[] = [];
  const walk = (id: number): void => {
    const node = model.nodes.get(id);
    if (!node) return;
    if (node.level === LEVEL.GROUP && slotCount(model, node.id) > 0) out.push(node);
    for (const child of node.children) walk(child);
  };
  walk(compId);
  return out;
}

/** Competitions and pre-season tournaments, in tree order. */
export function competitions(model: Model): CompNode[] {
  return model.nodeList.filter((n) => model.nodes.get(n.id) === n && (n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL));
}

/**
 * True when the game itself picks who plays: a pre-season tournament (level 6: its clubs are
 * invited, CLAUDE.md §4.8) or a competition of friendlies. Nothing in compdata fills those.
 */
export function isInvited(model: Model, comp: CompNode): boolean {
  return comp.level === LEVEL.SPECIAL || setting(model, comp.id, 'comp_type') === 'INTERFRIENDLY';
}

/** The first year the stock data is for: the root's `schedule_year_start`. */
export function firstYear(model: Model): number {
  const year = toInt(setting(model, model.rootId, 'schedule_year_start'));
  return Number.isNaN(year) ? 2026 : year;
}

/**
 * Whether a competition is played in `year`, and when it is next played if not.
 * `schedule_year_start` is its first year and `schedule_year_offset` the years between two
 * editions (CONFIRMED, Samer; stock: the World Cup says 2030 and 4, the root 2026 and 1).
 */
export function playedIn(model: Model, comp: CompNode, year: number): { due: boolean; next: number } {
  const start = toInt(inherited(model, comp.id, 'schedule_year_start'));
  const every = toInt(inherited(model, comp.id, 'schedule_year_offset'));
  const first = Number.isNaN(start) ? year : start;
  const step = Number.isNaN(every) || every < 1 ? 1 : every;
  if (year < first) return { due: false, next: first };
  const since = (year - first) % step;
  return since === 0 ? { due: true, next: year } : { due: false, next: year + step - since };
}

/**
 * The rows of one `info_slot_*` key for a group: its own, else those of the section or the
 * stage it sits in. A stage's rows "can go to groups" (CONFIRMED, Samer, CLAUDE.md §4.2). This
 * is for the slot keys only and stops at the stage.
 */
export function slotPlaces(model: Model, group: CompNode, key: string): number[] {
  let node: CompNode | undefined = group;
  for (let guard = 0; node && guard < 8; guard++) {
    if (node.level !== LEVEL.GROUP && node.level !== LEVEL.STAGE) break;
    const own = settingsAll(model, node.id, key);
    if (own.length > 0) return own.map(toInt).filter((n) => !Number.isNaN(n));
    if (node.level === LEVEL.STAGE) break;
    node = model.nodes.get(node.parent);
  }
  return [];
}

/** One line of schedule.txt (CLAUDE.md §4.6). */
export interface CalendarRow {
  /** The stage or group the line is written on. Lines of a stage are shared by all its groups. */
  owner: number;
  /** The line's own round number. */
  round: number;
  /** Position of the line among its owner's lines for the same round. */
  index: number;
  day: number;
  time: number;
  max: number;
}

/**
 * The calendar a group plays to: its own schedule rows when it has any, else those of the
 * nearest group or stage it sits in (stock writes them on either, CLAUDE.md §4.6). Rounds come
 * back in rising order of their number, each with its lines in file order.
 */
export function calendarOf(model: Model, group: CompNode): CalendarRow[][] {
  const idx = indexes(model);
  let node: CompNode | undefined = group;
  for (let guard = 0; node && guard < 8; guard++) {
    if (node.level !== LEVEL.GROUP && node.level !== LEVEL.STAGE) break;
    const rows = idx.schedule.get(node.id);
    if (rows && rows.length > 0) {
      const byRound = new Map<number, CalendarRow[]>();
      for (const row of rows) {
        const round = toInt(row[2]);
        const day = toInt(row[1]);
        if (Number.isNaN(round) || Number.isNaN(day)) continue;
        const list = byRound.get(round) ?? [];
        const max = toInt(row[4]);
        const time = toInt(row[5]);
        list.push({ owner: node.id, round, index: list.length, day, time: Number.isNaN(time) ? 0 : time, max: Number.isNaN(max) ? 0 : max });
        byRound.set(round, list);
      }
      return [...byRound.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list);
    }
    if (node.level === LEVEL.STAGE) break;
    node = model.nodes.get(node.parent);
  }
  return [];
}
