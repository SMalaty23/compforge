/**
 * The validator's rules about getting clubs from a group stage into a knockout
 * (KNOCKOUT.md §7, Samer's paper; CLAUDE.md §5).
 *
 * Samer's decision is "stock templates only": CompForge copies a way EA ships and never
 * makes one up. So every error here says that a competition does something stock FC 27
 * never does. Each rule was checked against the stock files first, where all of them hold.
 * One thing he lifted on 7 Dec 2026, for the collector block of a board ("Any size"): a pot
 * that picks the best clubs of one place, one from each group, may be of any size, and a
 * size stock does not have is a warning (`ko.collector-size`) where it was an error.
 *
 *  - [E] `ko.teams`: a knockout round has a place nobody comes into, or as many clubs
 *    coming in as it has places is not true of it.
 *  - [E] `ko.collector-keep`: a pot ranks clubs of several groups and nothing says by what
 *    (`advance_pointskeep` or `advance_standingskeep` naming the stage they come from).
 *  - [E] `ko.no-stock-format`: a pot picks clubs across groups in a way stock does not: stock
 *    picks the best clubs of one place, one from each group.
 *  - [W] `ko.collector-size`: such a pot in a size stock does not have. Stock has the best 4
 *    of 6 (the EURO) and the best 8 of 12 through a stage of their own (the World Cup). Nobody
 *    has seen the game play another size.
 *  - [E] `ko.wc-key`: `advance_2026_wc_third_place_setup` on anything but 12 groups and 8 places.
 *  - [E] `ko.same-group`: a tie of the first knockout round that can only be between two
 *    clubs of one group.
 *  - [E] `ko.draw-unprotected`: a draw that can put two clubs of one group together, without
 *    the rows stock has on such a round (`advance_maxteamsgroup 1`, `advance_maxteamsstageref`).
 *  - [W] `ko.pot-sizes`: two pots that are drawn against each other hold different numbers.
 *  - [I] `ko.rematch`: a club comes into a tie by its rank among clubs of several groups, so
 *    it can meet a club of its own group again. Stock's EURO has the same. Two clubs that are
 *    ranked in one pot of one club from each group are never of one group, and are not noted.
 *  - [I] `ko.out`: places of such a pot that nothing reads. Those clubs are out.
 *
 * What is Samer's and what is Claude's: the rules are the paper's. How each is recognised in
 * the files is Claude's, and so are two readings: `ko.draw-unprotected` is the paper's "a
 * structure that doesn't match a stock template" for draws, and a fixed bracket from exact
 * group places counts as stock's in any pairing (the paper: "zero rematch risk by construction").
 * That a new size is a warning, and not a note, is Claude's too: it asks to be confirmed at
 * an export, because only a test in the game can say that the game ranks such a pot.
 *
 * How a pot hands its clubs on (seated, drawn, ranked) is the simulator's reading
 * (simulate/structure.ts), so the validator and the dry run never disagree about a pot.
 * Like the rest of the validator this never throws on bad data and never changes the model.
 */
import { indexes, nodeLabel, setting, settingsAll, slotCount, type CompNode, type Model } from './model.ts';
import { LEVEL, TASK_COL } from './schema.ts';
import { carryOf, groupKind, isShuffled, keptApart, potOrder, potSort, stageOfGroup, unreadPlaces } from './simulate/structure.ts';
import { plural, toInt } from './util.ts';
import type { AddIssue } from './validate.ts';

/** The World Cup's key on the stage of its best eight third-placed clubs (KNOCKOUT.md 5b). What it does is not known. */
export const WORLD_CUP_THIRDS_KEY = 'advance_2026_wc_third_place_setup';

/** The sizes stock picks the best clubs across groups in: clubs taken, clubs that go on. */
const BEST_OF: readonly (readonly [held: number, on: number])[] = [[6, 4], [12, 8]];

interface Adv {
  from: number;
  /** Place read, from 1. 0 draws a club at random (CLAUDE.md §4.4). */
  position: number;
  to: number;
  slot: number;
}

/** Where the club in a place can have played its group games. */
interface Origin {
  /** Ids of the tables it can come from. */
  groups: Set<number>;
  /** `exact`: the place names one club. `ranked`: it is a rank among clubs of several tables. `drawn`: it came out of a draw. */
  how: 'exact' | 'ranked' | 'drawn';
  /** It passed the pot that carries the World Cup's key. */
  worldCupKey: boolean;
  /** `ranked`, in a pot that holds one club from each group: that pot's id. Two clubs of one such pot are never of one group. */
  rankedIn: number | null;
}

const HOW_RANK: Readonly<Record<Origin['how'], number>> = { exact: 0, ranked: 1, drawn: 2 };

function list(items: readonly string[], most = 3): string {
  const shown = items.slice(0, most);
  const more = items.length - shown.length;
  return shown.join(', ') + (more > 0 ? ` and ${more} more` : '');
}

function places(numbers: readonly number[]): string {
  if (numbers.length === 1) return `place ${numbers[0]}`;
  const run = numbers.every((n, i) => i === 0 || n === numbers[i - 1]! + 1);
  if (run && numbers.length > 2) return `places ${numbers[0]} to ${numbers[numbers.length - 1]}`;
  return `places ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`;
}

export function validateKnockout(model: Model, add: AddIssue): void {
  const idx = indexes(model);
  const into = new Map<number, Adv[]>();
  const outOf = new Map<number, Adv[]>();
  for (const row of model.rows.advancement) {
    if (row.length < 4) continue;
    const adv: Adv = { from: toInt(row[0]), position: toInt(row[1]), to: toInt(row[2]), slot: toInt(row[3]) };
    if (Number.isNaN(adv.from) || Number.isNaN(adv.position) || Number.isNaN(adv.to) || Number.isNaN(adv.slot)) continue;
    if (!model.nodes.has(adv.from) || !model.nodes.has(adv.to)) continue; // reported as a missing reference
    (into.get(adv.to) ?? into.set(adv.to, []).get(adv.to)!).push(adv);
    (outOf.get(adv.from) ?? outOf.set(adv.from, []).get(adv.from)!).push(adv);
  }
  if (into.size === 0) return;

  const label = (id: number): string => nodeLabel(model, id);
  const kinds = new Map<number, ReturnType<typeof groupKind>>();
  const kindOf = (group: CompNode): ReturnType<typeof groupKind> => {
    let kind = kinds.get(group.id);
    if (kind === undefined) kinds.set(group.id, kind = group.level === LEVEL.GROUP ? groupKind(model, group) : 'unknown');
    return kind;
  };
  const hasFill = (id: number): boolean => (idx.tasksTarget.get(id) ?? []).some((row) => (row[TASK_COL.action] ?? '').startsWith('Fill'));
  const groups = [...model.nodes.values()].filter((n) => n.level === LEVEL.GROUP && slotCount(model, n.id) > 0).sort((a, b) => a.id - b.id);

  /** The tables under a stage. */
  const tablesOf = new Map<number, number[]>();
  for (const group of groups) {
    if (kindOf(group) !== 'table') continue;
    const stage = stageOfGroup(model, group.id);
    if (stage) (tablesOf.get(stage.id) ?? tablesOf.set(stage.id, []).get(stage.id)!).push(group.id);
  }
  /** The id of the group stage a table is in, when that stage has two or more groups: the only kind of stage these rules are about. */
  const groupStageOf = (tableId: number): number | null => {
    const stage = stageOfGroup(model, tableId);
    if (!stage || (tablesOf.get(stage.id)?.length ?? 0) < 2) return null;
    return settingsAll(model, stage.id, 'match_matchsituation').includes('GROUP') ? stage.id : null;
  };

  // -------------------------------------------------------------------------
  // knockout rounds: as many clubs come in as there are places
  // -------------------------------------------------------------------------

  const rounds = new Map<number, CompNode[]>();
  for (const group of groups) {
    const stage = stageOfGroup(model, group.id);
    if (!stage) continue;
    const type = setting(model, group.id, 'match_stagetype') ?? setting(model, stage.id, 'match_stagetype');
    if (type !== 'KO1LEG' && type !== 'KO2LEGS') continue;
    (rounds.get(stage.id) ?? rounds.set(stage.id, []).get(stage.id)!).push(group);
  }
  const roundIds = [...rounds.keys()].sort((a, b) => a - b);

  /** A pot whose every place takes the same place of another table: one club from each group. */
  const oneFromEach = (potId: number): boolean => {
    const rowsIn = into.get(potId) ?? [];
    if (rowsIn.length < 2 || rowsIn.length !== slotCount(model, potId)) return false;
    const tables = new Set(rowsIn.map((r) => r.from));
    return tables.size === rowsIn.length && rowsIn.every((r) => r.position === rowsIn[0]!.position && r.position >= 1 && kindOf(model.nodes.get(r.from)!) === 'table');
  };

  for (const stageId of roundIds) {
    const ties = rounds.get(stageId)!;
    // A fill task seats clubs straight into a tie (stock: four super cups). How many is the task's business.
    if (ties.some((tie) => hasFill(tie.id))) continue;
    let held = 0;
    let arriving = 0;
    const empty: string[] = [];
    for (const tie of ties) {
      const cap = slotCount(model, tie.id);
      const rows = into.get(tie.id) ?? [];
      held += cap;
      arriving += rows.length;
      const filled = new Set(rows.map((r) => r.slot));
      for (let slot = 1; slot <= cap; slot++) if (!filled.has(slot)) empty.push(`place ${slot} of ${label(tie.id)}`);
    }
    if (arriving === held && empty.length === 0) continue;
    add('error', 'ko.teams', 'advancement', stageId,
      `${label(stageId)}: ${plural(arriving, 'club')} ${arriving === 1 ? 'comes' : 'come'} into this round, and it has ${plural(held, 'place')}`
      + (empty.length > 0 ? `. Nobody comes into ${list(empty)}` : ''));
  }

  // -------------------------------------------------------------------------
  // pots that rank clubs of several groups
  // -------------------------------------------------------------------------

  for (const pot of groups) {
    if (kindOf(pot) !== 'pot' || isShuffled(model, pot)) continue;
    const rowsIn = into.get(pot.id) ?? [];
    const sources = rowsIn.filter((r) => kindOf(model.nodes.get(r.from)!) === 'table');
    const from = new Set(sources.map((r) => r.from));
    if (from.size < 2) continue;
    const read = [...new Set((outOf.get(pot.id) ?? []).map((r) => r.position).filter((p) => p >= 1))].sort((a, b) => a - b);
    if (read.length === 0) continue; // only drawn from: a pot of a draw, not a ranking
    const stages = new Set<number>();
    for (const id of from) {
      const stage = stageOfGroup(model, id);
      if (stage) stages.add(stage.id);
    }
    const stageNames = [...stages].sort((a, b) => a - b).map(label).join(' and ');
    const held = slotCount(model, pot.id);

    const carry = carryOf(model, pot);
    // A pot explicitly seeded by team strength has no earlier results to carry.
    if (!carry && potSort(model, pot).join(',') === 'TEAMRATING') continue;
    if (!carry) {
      add('error', 'ko.collector-keep', 'settings', pot.id,
        `${label(pot.id)} takes clubs from ${plural(from.size, 'group')} of ${stageNames} and hands them on by place, but nothing says what it ranks them by. `
        + `Stock carries their points or their whole record over: advance_pointskeep or advance_standingskeep naming ${stageNames}, on the pot or its stage (KNOCKOUT.md)`);
    } else if (!stages.has(carry.stage)) {
      add('error', 'ko.collector-keep', 'settings', pot.id,
        `${label(pot.id)} ranks its clubs by what they did in ${label(carry.stage)} (${carry.whole ? 'advance_standingskeep' : 'advance_pointskeep'}), but they come from the groups of ${stageNames}`);
    }

    if (read.length >= held) continue;
    // It picks: fewer places are read than it holds.
    const best = read.every((p, i) => p === i + 1);
    const onePerGroup = sources.length === rowsIn.length && from.size === sources.length && held === sources.length
      && sources.every((r) => r.position === sources[0]!.position);
    const size = BEST_OF.some(([h, on]) => h === held && on === read.length);
    // The best 8 of 12 are stock's only through the World Cup's own stage.
    const targets = new Set((outOf.get(pot.id) ?? []).filter((r) => r.position >= 1).map((r) => r.to));
    const throughKey = targets.size === 1 && setting(model, [...targets][0]!, WORLD_CUP_THIRDS_KEY) !== undefined;
    const hands = `${label(pot.id)} hands on ${read.length} of the ${plural(held, 'club')} it takes from the groups of ${stageNames}`;
    if (!best || !onePerGroup) {
      add('error', 'ko.no-stock-format', 'advancement', pot.id,
        `${hands}. Stock picks the best clubs of one place, one from each group. KNOCKOUT.md: pick the nearest stock format`);
    } else if (!size || (held === 12 && !throughKey)) {
      // Samer, 7 Dec 2026: a collector may be any size. It is the best clubs of one place, as stock's are, in a size nobody has seen the game play.
      const why = size
        ? `Stock hands the best 8 of 12 to a stage of their own that carries ${WORLD_CUP_THIRDS_KEY} (the World Cup)`
        : 'Stock picks the best clubs across groups in two sizes only: the best 4 of 6 (the EURO) and the best 8 of 12 (the World Cup)';
      add('warn', 'ko.collector-size', 'advancement', pot.id,
        `${hands}. ${why}. Nobody has seen the game play it this way, so try it in the game`);
    }
    // The same list the Bracket screen shows as "out" (simulate/structure.ts).
    const unread = unreadPlaces(model, pot.id);
    if (unread.length === 0) continue;
    add('info', 'ko.out', 'advancement', pot.id,
      `${label(pot.id)}: nothing reads ${places(unread)}, so ${unread.length === 1 ? 'that club is' : 'those clubs are'} out`);
  }

  // -------------------------------------------------------------------------
  // the World Cup's key
  // -------------------------------------------------------------------------

  for (const row of model.rows.settings) {
    if (row[1] !== WORLD_CUP_THIRDS_KEY) continue;
    const owner = model.nodes.get(toInt(row[0]));
    if (!owner) continue;
    const named = model.nodes.get(toInt(row[2]));
    const wrong: string[] = [];
    if (owner.level !== LEVEL.GROUP || kindOf(owner) !== 'pot') {
      wrong.push('it is not on a pot');
    } else {
      const cap = slotCount(model, owner.id);
      if (cap !== 8) wrong.push(`its pot has ${plural(cap, 'place')}, not 8`);
      const rowsIn = into.get(owner.id) ?? [];
      const feeders = new Set(rowsIn.map((r) => r.from));
      const read = rowsIn.map((r) => r.position).sort((a, b) => a - b);
      const oneOfTwelve = feeders.size === 1 && slotCount(model, [...feeders][0]!) === 12;
      if (!oneOfTwelve || rowsIn.length !== 8 || read.some((p, i) => p !== i + 1)) wrong.push('its clubs are not places 1 to 8 of one pot of 12');
    }
    if (!named || named.level !== LEVEL.STAGE) {
      wrong.push('its value is not a stage');
    } else {
      const count = tablesOf.get(named.id)?.length ?? 0;
      if (count !== 12) wrong.push(`the stage it names has ${plural(count, 'group')}, not 12`);
    }
    if (wrong.length === 0) continue;
    add('error', 'ko.wc-key', 'settings', owner.id,
      `${label(owner.id)}: ${WORLD_CUP_THIRDS_KEY} is the World Cup's key for the best 8 third-placed clubs of 12 groups, and here ${wrong.join(', and ')}. `
      + 'Nobody has tried it on anything else (KNOCKOUT.md 5b)');
  }

  // -------------------------------------------------------------------------
  // who can meet whom in the first knockout round
  // -------------------------------------------------------------------------

  /**
   * The tables the club in a place can come from, through any pots. A club that comes from
   * anywhere else (a tie, a fill task) has played in none: the rules are about the first
   * knockout round after the groups.
   */
  const originOf = (groupId: number, position: number, depth: number): Origin => {
    const none: Origin = { groups: new Set(), how: 'exact', worldCupKey: false, rankedIn: null };
    const group = model.nodes.get(groupId);
    if (!group || depth > 12) return none;
    const kind = kindOf(group);
    if (kind === 'table') return { groups: new Set([groupId]), how: 'exact', worldCupKey: false, rankedIn: null };
    if (kind !== 'pot') return none;
    const rowsIn = into.get(groupId) ?? [];
    const key = setting(model, groupId, WORLD_CUP_THIRDS_KEY) !== undefined;
    const order = potOrder(model, group);
    if (position >= 1 && order === 'seated') {
      const seat = rowsIn.filter((r) => r.slot === position);
      if (seat.length !== 1) return none;
      const origin = originOf(seat[0]!.from, seat[0]!.position, depth + 1);
      return { ...origin, worldCupKey: origin.worldCupKey || key };
    }
    const drawn = position === 0 || order === 'drawn';
    const all: Origin = { groups: new Set(), how: drawn ? 'drawn' : 'ranked', worldCupKey: key, rankedIn: !drawn && oneFromEach(groupId) ? groupId : null };
    for (const r of rowsIn) {
      const origin = originOf(r.from, r.position, depth + 1);
      for (const id of origin.groups) all.groups.add(id);
      if (HOW_RANK[origin.how] > HOW_RANK[all.how]) all.how = origin.how;
      all.worldCupKey ||= origin.worldCupKey;
    }
    return all;
  };

  for (const stageId of roundIds) {
    const sameGroup: string[] = [];
    const unprotected: string[] = [];
    const rematch: string[] = [];
    let unprotectedStage: number | null = null;
    let throughKey = false;
    const against = new Map<number, Set<number>>();

    for (const tie of rounds.get(stageId)!) {
      const rows = into.get(tie.id) ?? [];
      const one = rows.filter((r) => r.slot === 1);
      const two = rows.filter((r) => r.slot === 2);
      if (slotCount(model, tie.id) !== 2 || one.length !== 1 || two.length !== 1) continue;
      const [a, b] = [one[0]!, two[0]!];

      if (a.position === 0 && b.position === 0 && a.from !== b.from) {
        (against.get(a.from) ?? against.set(a.from, new Set()).get(a.from)!).add(b.from);
        (against.get(b.from) ?? against.set(b.from, new Set()).get(b.from)!).add(a.from);
      }

      const first = originOf(a.from, a.position, 0);
      const second = originOf(b.from, b.position, 0);
      // Two places of one pot that holds one club from each group: two clubs of two groups, whatever their ranks.
      if (first.rankedIn !== null && first.rankedIn === second.rankedIn) continue;
      const common = [...first.groups].filter((id) => second.groups.has(id) && groupStageOf(id) !== null);
      if (common.length === 0) continue;
      const sides = `${label(tie.id)}: ${a.position === 0 ? 'a club drawn from' : `place ${a.position} of`} ${label(a.from)} v ${b.position === 0 ? 'a club drawn from' : `place ${b.position} of`} ${label(b.from)}`;
      if (first.groups.size === 1 && second.groups.size === 1) {
        sameGroup.push(sides);
      } else if (first.how === 'drawn' || second.how === 'drawn') {
        const guard = keptApart(model, tie);
        if (guard === null || common.some((id) => groupStageOf(id) !== guard)) {
          unprotected.push(sides);
          unprotectedStage ??= groupStageOf(common[0]!);
        }
      } else {
        rematch.push(sides);
        throughKey ||= first.worldCupKey || second.worldCupKey;
      }
    }

    if (sameGroup.length > 0) {
      add('error', 'ko.same-group', 'advancement', stageId,
        `${label(stageId)}: ${plural(sameGroup.length, 'tie')} can only be between two clubs of one group (${sameGroup[0]}). `
        + 'In stock two clubs of a group never meet again in the first knockout round (KNOCKOUT.md)');
    }
    if (unprotected.length > 0) {
      const stage = unprotectedStage === null ? 'the group stage' : label(unprotectedStage);
      add('error', 'ko.draw-unprotected', 'settings', stageId,
        `${label(stageId)}: the draw can put two clubs of one group together in ${plural(unprotected.length, 'tie')} (${unprotected[0]}). `
        + `Stock rules that out on such a round: advance_maxteamsgroup 1 with advance_maxteamsstageref naming ${stage} (KNOCKOUT.md)`);
    }
    if (rematch.length > 0) {
      add('info', 'ko.rematch', 'advancement', stageId,
        `${label(stageId)}: ${plural(rematch.length, 'tie')} ${rematch.length === 1 ? 'takes' : 'take'} a club by its rank among clubs of several groups, so it can meet a club of its own group again (${rematch[0]}). `
        + "Stock's EURO has the same, so this is a note (KNOCKOUT.md)"
        + (throughKey ? `. ${WORLD_CUP_THIRDS_KEY} may put the clubs in another order so that it does not happen: what that key does is not known` : ''));
    }

    // Two pots that are only drawn against each other hold the same number of clubs in stock.
    const seen = new Set<string>();
    for (const [pot, others] of [...against].sort((x, y) => x[0] - y[0])) {
      if (others.size !== 1) continue;
      const other = [...others][0]!;
      if (against.get(other)?.size !== 1) continue;
      const pair = pot < other ? `${pot}:${other}` : `${other}:${pot}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      const [n, m] = [slotCount(model, pot), slotCount(model, other)];
      if (n === m) continue;
      const [big, small] = n > m ? [pot, other] : [other, pot];
      add('warn', 'ko.pot-sizes', 'standings', stageId,
        `${label(stageId)} draws ${label(pot)} against ${label(other)}, and they hold ${n} and ${plural(m, 'club')}: ${plural(Math.abs(n - m), 'club')} of ${label(big)} ${Math.abs(n - m) === 1 ? 'has' : 'have'} nobody of ${label(small)} to meet`);
    }
  }
}
