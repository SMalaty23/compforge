/**
 * Editing a board of blocks (CLAUDE.md section 7.5): add a block, move it, wire two
 * blocks, take things out. Every function returns a new set of options and leaves the old
 * one alone; what the result means is the engine's business (`inspectBlocks`,
 * `blocksFromOptions`).
 */
import {
  blockOutputs, blockSlots, isEntryBlock, isStageBlock, OWN_TABLE,
  type Block, type BlockId, type BlocksOptions, type BlockWire, type ExitKind, type FillSpec, type GroupsBlock, type StageBlock,
} from '@compforge/engine';

/**
 * The ways in that are an entry block of their own kind (ENTRY.md §5.2): every fill task but a
 * whole league and named clubs, which have had their blocks from the start.
 */
export type EntryRuleKind = 'entryTable' | 'entryCupWinner' | 'entryOwnLeague' | 'entryCapped' | 'entryNation';

/** What the palette offers. A two-leg tie is a knockout round with two legs; the four exits are one kind of block. */
export type PaletteKind = 'entryLeague' | 'entryClubs' | EntryRuleKind | 'table' | 'groups' | 'knockout' | 'twoLeg' | 'pot' | 'collector' | 'champion' | 'promotion' | 'relegation' | 'continental';

export interface PaletteItem {
  kind: PaletteKind;
  label: string;
  /** Which colour of block it is on the board. */
  swatch: 'entry' | 'table' | 'groups' | 'knockout' | 'two-leg' | 'pots' | 'exit';
  about: string;
  /** Only in a league, or only in a cup (stock has tables in leagues and groups in cups, never the other way round). */
  only?: 'LEAGUE' | 'CUP';
}

export const BLOCK_PALETTE: readonly PaletteItem[] = [
  { kind: 'entryLeague', label: 'Entry · from league', swatch: 'entry', about: 'Every club of a league in the database. Goes into a league table or a pot.' },
  { kind: 'entryClubs', label: 'Entry · pick teams', swatch: 'entry', about: 'Teams you name, one by one or as a pasted list. Go into a league table or a pot.' },
  { kind: 'entryTable', label: 'Entry · from another competition (top N)', swatch: 'entry', about: "The first clubs of a competition's final table of last season; its own table gives the holder. Goes into a pot.", only: 'CUP' },
  { kind: 'entryCupWinner', label: 'Entry · cup winner, fallback league', swatch: 'entry', about: "A cup's winner; when that club is in already, the best-placed club of a league that is not in. Goes into a pot.", only: 'CUP' },
  { kind: 'entryOwnLeague', label: 'Entry · continental winner, fallback own league', swatch: 'entry', about: "A competition's winner; when that club is in already, the next club of its own league. Goes into a pot.", only: 'CUP' },
  { kind: 'entryCapped', label: 'Entry · top N of league, cap per nation', swatch: 'entry', about: 'The next clubs of a league that are not in, while its country has fewer than the cap. Goes into a pot.', only: 'CUP' },
  { kind: 'entryNation', label: 'Entry · clubs of a nation (no league)', swatch: 'entry', about: 'Clubs of a nation that has no league in the game, out of the club lists of teamnationlinks. Goes into a pot.', only: 'CUP' },
  { kind: 'table', label: 'League table', swatch: 'table', about: 'Everyone plays everyone.', only: 'LEAGUE' },
  { kind: 'groups', label: 'Groups', swatch: 'groups', about: 'Several small tables, filled from a pot.', only: 'CUP' },
  { kind: 'knockout', label: 'Knockout round', swatch: 'knockout', about: 'Ties of two, one game each.' },
  { kind: 'twoLeg', label: 'Two-leg tie', swatch: 'two-leg', about: 'Ties of two, home and away.' },
  { kind: 'pot', label: 'Draw / pots', swatch: 'pots', about: 'A pot nobody plays in: clubs wait here, or are shuffled for a draw.' },
  {
    kind: 'collector', label: 'Collector · best third-placed', swatch: 'pots', only: 'CUP',
    about: 'A pot that ranks one place of every group against each other, such as the third-placed clubs, and sends the best of them on.',
  },
  { kind: 'champion', label: 'Exit · title', swatch: 'exit', about: 'The place (or the winner) that is champion.' },
  { kind: 'promotion', label: 'Exit · promotion', swatch: 'exit', about: 'Places that go up. Can be changed to the promotion play-off.' },
  { kind: 'relegation', label: 'Exit · relegation', swatch: 'exit', about: 'Places that go down. Can be changed to "may go down".' },
  {
    kind: 'continental', label: 'Exit · continental', swatch: 'exit',
    about: 'Places that lead into a continental cup of this project: the top of a league table, or the winner of the final. The row that brings them in is added to that cup.',
  },
];

const numbered = (ids: readonly string[], prefix: string): string => {
  const used = ids.filter((id) => id.startsWith(prefix)).map((id) => Number(id.slice(prefix.length))).filter((n) => Number.isInteger(n));
  return `${prefix}${Math.max(0, ...used) + 1}`;
};

export const nextBlockId = (o: BlocksOptions): string => numbered(o.blocks.map((b) => b.id), 'b');
export const nextWireId = (o: BlocksOptions): string => numbered(o.wires.map((w) => w.id), 'w');

export const blockOf = (o: BlocksOptions, id: BlockId): Block | undefined => o.blocks.find((b) => b.id === id);
export const stagesOf = (o: BlocksOptions): StageBlock[] => o.blocks.filter(isStageBlock);

/**
 * Which of a block's outputs a wire of the given sort already takes. Three sorts are counted
 * apart: wires to stages, wires to the exits that say what a place means in its own
 * competition (`zones`), and wires to continental exits, whose places lead into another
 * competition whatever else they mean. The title counts with none of them: the champion's
 * place can be a promotion place as well, as in stock.
 */
function taken(o: BlocksOptions, id: BlockId, sort: 'stages' | 'zones' | 'continental'): boolean[] {
  const block = blockOf(o, id);
  const out = new Array<boolean>(block ? blockOutputs(block) : 0).fill(false);
  for (const w of o.wires) {
    if (w.from !== id) continue;
    const target = blockOf(o, w.to);
    if (!target) continue;
    const its = target.type !== 'exit' ? 'stages' : target.exit === 'continental' ? 'continental' : target.exit === 'champion' ? null : 'zones';
    if (its !== sort) continue;
    const first = w.first ?? 1;
    const count = w.count ?? out.length - first + 1;
    for (let k = first - 1; k < first - 1 + count && k < out.length; k++) if (k >= 0) out[k] = true;
  }
  return out;
}

/** Places of a block that no wire fills yet. */
export function roomIn(o: BlocksOptions, id: BlockId): number {
  const block = blockOf(o, id);
  if (!block) return 0;
  let filled = 0;
  for (const w of o.wires) {
    if (w.to !== id) continue;
    const source = blockOf(o, w.from);
    if (!source) continue;
    filled += isEntryBlock(source) ? blockOutputs(source) : (w.count ?? blockOutputs(source) - (w.first ?? 1) + 1);
  }
  return Math.max(0, blockSlots(block) - filled);
}

/** The last group stage of a board: the one a new collector ranks the clubs of. */
function lastGroups(o: BlocksOptions): GroupsBlock | undefined {
  return stagesOf(o).filter((b): b is GroupsBlock => b.type === 'groups').pop();
}

/**
 * A new block of a palette kind, sized from what is on the board: a knockout round takes
 * what the last stage still has to give, a pot what the entries bring, a collector one club
 * of every group.
 */
export function makeBlock(o: BlocksOptions, kind: PaletteKind, defaults: { league: number; clubs: number; comp?: string; nation?: number; into?: string }): Block {
  const id = nextBlockId(o);
  const stages = stagesOf(o);
  const last = stages[stages.length - 1];
  const rule = (fill: FillSpec): Block => ({ id, type: 'entryRule', fill });
  switch (kind) {
    case 'entryLeague': return { id, type: 'entryLeague', league: defaults.league, clubs: Math.max(1, defaults.clubs) };
    case 'entryClubs': return { id, type: 'entryClubs', teams: [] };
    // The holder first: a competition that has none yet reads its own table.
    case 'entryTable': return rule({ comp: o.blocks.some((b) => b.type === 'entryRule' && 'comp' in b.fill && b.fill.comp === OWN_TABLE) ? (defaults.comp ?? '') : OWN_TABLE, places: 1 });
    case 'entryCupWinner': return rule({ comp: defaults.comp ?? '', places: 1, backupLeague: defaults.league });
    case 'entryOwnLeague': return rule({ comp: defaults.comp ?? '', places: 1, backupOwnLeague: true });
    case 'entryCapped': return rule({ league: defaults.league, top: 2, cap: 2 });
    case 'entryNation': return rule({ nation: defaults.nation ?? 0, clubs: 1 });
    case 'table': return { id, type: 'table', clubs: Math.max(2, defaults.clubs), games: 2 };
    case 'groups': {
      // Four groups when the pot before it divides by four, else two.
      const clubs = last?.type === 'pot' ? last.clubs : 16;
      const groups = clubs % 4 === 0 && clubs >= 12 ? 4 : 2;
      return { id, type: 'groups', groups, size: Math.max(2, Math.floor(clubs / groups)), games: 1 };
    }
    case 'knockout': case 'twoLeg': {
      // The next round of a bracket has half the ties; after anything else, a final.
      const ties = last?.type === 'knockout' && last.ties >= 2 ? last.ties / 2 : 1;
      return { id, type: 'knockout', ties: Number.isInteger(ties) ? ties : 1, legs: kind === 'twoLeg' ? 2 : 1, pairing: last?.type === 'knockout' ? 'inOrder' : 'seeded' };
    }
    case 'pot': {
      const waiting = o.blocks.filter((b) => isEntryBlock(b) && !o.wires.some((w) => w.from === b.id)).reduce((n, b) => n + blockOutputs(b), 0);
      return { id, type: 'pot', clubs: waiting > 0 ? waiting : 16, drawn: false };
    }
    case 'collector': {
      // One club of every group: as many places as the last group stage has groups.
      const groups = lastGroups(o);
      return { id, type: 'collector', clubs: groups ? Math.max(2, groups.groups) : 4 };
    }
    case 'continental':
      // Where it leads is picked on the block, unless the project has one competition it can lead into. The winner of a
      // cup's final needs a league to fall back on; a league competition falls back on its own.
      return {
        id, type: 'exit', exit: 'continental', ...(defaults.into !== undefined && defaults.into !== '' ? { into: defaults.into } : {}),
        ...(o.compType === 'CUP' && defaults.league > 0 ? { backupLeague: defaults.league } : {}),
      };
    default: return { id, type: 'exit', exit: kind };
  }
}

/**
 * Put a block on the board. A stage block goes to `column` among the stages (default:
 * last; a collector: straight after the last group stage, whose clubs it ranks). The next
 * round of a bracket comes wired: its ties take the winners of the round before it.
 */
export function addBlock(o: BlocksOptions, block: Block, column?: number): BlocksOptions {
  if (!isStageBlock(block)) return { ...o, blocks: [...o.blocks, block] };
  const stages = stagesOf(o);
  const groups = block.type === 'collector' ? lastGroups(o) : undefined;
  const last = groups ? stages.indexOf(groups) + 1 : stages.length;
  const at = column === undefined ? last : Math.max(0, Math.min(stages.length, column));
  const before = stages[at];
  const blocks = [...o.blocks];
  blocks.splice(before ? blocks.indexOf(before) : blocks.length, 0, block);
  let next: BlocksOptions = { ...o, blocks };
  const previous = stages[at - 1];
  if (block.type === 'knockout' && previous?.type === 'knockout' && previous.ties === 2 * block.ties && !taken(o, previous.id, 'stages').slice(0, previous.ties).some(Boolean)) {
    next = { ...next, wires: [...next.wires, { id: nextWireId(next), from: previous.id, to: block.id, first: 1, count: previous.ties }] };
  }
  return next;
}

/** Take a block off the board, with every wire that touches it. */
export function removeBlock(o: BlocksOptions, id: BlockId): BlocksOptions {
  return { ...o, blocks: o.blocks.filter((b) => b.id !== id), wires: o.wires.filter((w) => w.from !== id && w.to !== id) };
}

/** Move a stage block to `column` among the stages. Entries and exits have no column of their own. */
export function moveBlock(o: BlocksOptions, id: BlockId, column: number): BlocksOptions {
  const block = blockOf(o, id);
  if (!block || !isStageBlock(block)) return o;
  const stages = stagesOf(o);
  const from = stages.indexOf(block);
  const to = Math.max(0, Math.min(stages.length - 1, column));
  if (from === to) return o;
  const order = stages.filter((b) => b !== block);
  order.splice(to, 0, block);
  // Stage blocks keep their places in the list among the others; only their order changes.
  let n = 0;
  return { ...o, blocks: o.blocks.map((b) => (isStageBlock(b) ? order[n++]! : b)) };
}

/**
 * Play a league competition in another league of the database. The entry that brought the
 * old league's clubs brings the new league's (`clubs` of them, when the database knows how
 * many); an entry from any other league is left alone.
 */
export function setLeague(o: BlocksOptions, league: number, clubs: number): BlocksOptions {
  return {
    ...o,
    leagueId: league,
    blocks: o.blocks.map((b) => (b.type === 'entryLeague' && b.league === o.leagueId ? { ...b, league, ...(clubs > 0 ? { clubs } : {}) } : b)),
  };
}

export function setBlock(o: BlocksOptions, id: BlockId, change: (block: Block) => Block): BlocksOptions {
  return { ...o, blocks: o.blocks.map((b) => (b.id === id ? change(b) : b)) };
}

export function setWire(o: BlocksOptions, id: string, change: Partial<Pick<BlockWire, 'first' | 'count'>>): BlocksOptions {
  return { ...o, wires: o.wires.map((w) => (w.id === id ? { ...w, ...change } : w)) };
}

export function removeWire(o: BlocksOptions, id: string): BlocksOptions {
  return { ...o, wires: o.wires.filter((w) => w.id !== id) };
}

/** Clubs fill a block in the order its wires are listed: move one wire earlier (-1) or later (+1) among those into the same block. */
export function moveWire(o: BlocksOptions, id: string, by: -1 | 1): BlocksOptions {
  const wire = o.wires.find((w) => w.id === id);
  if (!wire) return o;
  const same = o.wires.filter((w) => w.to === wire.to);
  const other = same[same.indexOf(wire) + by];
  if (!other) return o;
  return { ...o, wires: o.wires.map((w) => (w === wire ? other : w === other ? wire : w)) };
}

const EXIT_DEFAULT: Readonly<Record<ExitKind, { fromTop: boolean; count: number }>> = {
  champion: { fromTop: true, count: 1 }, promotion: { fromTop: true, count: 2 }, promotionPlayoff: { fromTop: true, count: 4 },
  relegationPlayoff: { fromTop: false, count: 1 }, relegation: { fromTop: false, count: 3 }, continental: { fromTop: true, count: 2 },
};

export interface Connected {
  options: BlocksOptions;
  /** The wire that was made, or null when the two blocks cannot be wired. */
  wire: string | null;
  /** Why not, in plain words. */
  why: string | null;
}

/**
 * Wire `from` to `to`. The new wire takes the clubs of `from` that nothing takes yet, as
 * many as `to` still has room for; an exit takes the top or the bottom places its kind is
 * about. What it takes can be changed afterwards.
 */
export function connect(o: BlocksOptions, fromId: BlockId, toId: BlockId): Connected {
  const no = (why: string): Connected => ({ options: o, wire: null, why });
  const from = blockOf(o, fromId);
  const to = blockOf(o, toId);
  if (!from || !to) return no('one of the two blocks is not on the board');
  if (from.id === to.id) return no('a block cannot feed itself');
  if (from.type === 'exit') return no('nothing comes out of an exit');
  if (isEntryBlock(to)) return no('nothing goes into an entry');
  const id = nextWireId(o);

  if (isEntryBlock(from)) {
    if (to.type !== 'table' && to.type !== 'pot') return no('the clubs of an entry go into a league table or a pot');
    if (from.type === 'entryRule' && to.type !== 'pot') return no('the clubs of this entry go into a pot: a league table is filled from its league or with named clubs');
    // An entry fills one block: wiring it again moves it.
    return { options: { ...o, wires: [...o.wires.filter((w) => w.from !== from.id), { id, from: from.id, to: to.id }] }, wire: id, why: null };
  }
  const outputs = blockOutputs(from);
  if (outputs === 0) return no('it has nothing to give yet');

  if (to.type === 'exit') {
    if (from.type !== 'table' && from.type !== 'knockout') return no('an exit takes places of a league table or of a knockout round');
    const rule = EXIT_DEFAULT[to.exit];
    // A continental place can be a place of any zone as well, so only the other continental exits count as taking it.
    const used = taken(o, from.id, to.exit === 'continental' ? 'continental' : 'zones');
    let first: number;
    let count: number;
    if (to.exit === 'continental' && from.type === 'knockout') {
      // Of a knockout round only the winner of the final leads on: the engine says so when this round is another.
      first = 1;
      count = 1;
    } else if (from.type === 'knockout') {
      // The winners for the title and promotion, the losers for relegation.
      first = rule.fromTop ? 1 : from.ties + 1;
      count = from.ties;
    } else if (rule.fromTop) {
      // The title is the top place whatever else that place means; the others start below what is already marked.
      const start = to.exit === 'champion' ? 0 : Math.max(0, used.lastIndexOf(true, Math.floor(outputs / 2)) + 1);
      first = start + 1;
      count = Math.max(1, Math.min(rule.count, outputs - start));
    } else {
      const firstUsedAtBottom = used.findIndex((u, k) => u && k >= Math.floor(outputs / 2));
      const end = firstUsedAtBottom === -1 ? outputs : firstUsedAtBottom;
      count = Math.max(1, Math.min(rule.count, end));
      first = Math.max(1, end - count + 1);
    }
    return { options: { ...o, wires: [...o.wires, { id, from: from.id, to: to.id, first, count }] }, wire: id, why: null };
  }

  if (stagesOf(o).indexOf(from as StageBlock) >= stagesOf(o).indexOf(to as StageBlock)) return no('clubs move from left to right: wire an earlier block to a later one');
  if (to.type === 'groups' && from.type !== 'pot' && from.type !== 'knockout' && from.type !== 'groups') return no('groups are filled from a pot or from an earlier round');
  if (to.type === 'collector') {
    if (from.type !== 'groups') return no('a collector ranks one place of every group: wire a group stage into it');
    // One whole rank: the first place of every group that nothing takes yet (the third, when the top two play on).
    const free = taken(o, from.id, 'stages');
    const rank = Array.from({ length: from.size }, (_, r) => r).find((r) => !free.slice(r * from.groups, (r + 1) * from.groups).some(Boolean));
    if (rank === undefined) return no('every place of its groups is already wired on');
    return { options: { ...o, wires: [...o.wires, { id, from: from.id, to: to.id, first: rank * from.groups + 1, count: from.groups }] }, wire: id, why: null };
  }
  // The first run of clubs nothing takes yet. A knockout round gives its winners first, and a wire does not run on from winners into losers.
  const used = taken(o, from.id, 'stages');
  const start = used.indexOf(false);
  if (start === -1) return no('everything it gives is already wired on');
  let end = start;
  const limit = from.type === 'knockout' && start < from.ties ? from.ties : outputs;
  while (end < limit && !used[end]) end++;
  const room = roomIn(o, to.id);
  const count = Math.max(1, room > 0 ? Math.min(end - start, room) : end - start);
  return { options: { ...o, wires: [...o.wires, { id, from: from.id, to: to.id, first: start + 1, count }] }, wire: id, why: null };
}
