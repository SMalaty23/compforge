/**
 * The simplifier (SMART.md §2, Samer's paper): what could be taken out of a competition with
 * nothing changing, and the check that has to pass before anything is.
 *
 * The paper's: the three rules (a pass-through pot collapses; dead groups and stages; two
 * sorters in a row), the list of what is never simplified, and the policy: nothing is taken
 * out by itself, the check comes first, and whatever differs refuses it with the reason.
 *
 * Claude's: when a finding is offered and when it is only shown (`reasons` says why not), and
 * how the check is made. "Equivalent" here means: by the dry run's reading of the files, the
 * same club is in every place of every group that stays, whatever the draws and the results
 * are. It is that reading, not a test in the game.
 */
import type { Db } from '../db.ts';
import { diff, diffLines, pathIndex, pathRows } from '../diff.ts';
import { removeNode } from '../edit.ts';
import {
  cloneModel, compOf, indexes, isLiveNode, nodePath, resolvePath, setting, slotCount, subtreeIds, touch, type CompNode, type Model, type Row,
} from '../model.ts';
import { renumber } from '../renumber.ts';
import { DATA_FILES, LEVEL, refColumns, TASK_COL, type DataFile, type FileName } from '../schema.ts';
import { formatRun, formatSetup } from '../simulate/format.ts';
import { seatSeasonStart, type Seating, type StartGroup } from '../simulate/seating.ts';
import { carryOf, groupKind, isShuffled, potOrder, potSort, stageOfGroup, unreadPlaces, type GroupKind } from '../simulate/structure.ts';
import type { SimSeason } from '../simulate/types.ts';
import { stockStart } from '../simulate/world.ts';
import { fmt, plural, toInt } from '../util.ts';
import { validate, type ValidateOptions } from '../validate.ts';
import { flowOf, matrixKey, meetMatrix, originKey, type Flow } from './flow.ts';
import { analyzeCompetition, nounOf, type CompetitionAnalysis, type GroupAnalysis } from './jobs.ts';

/** How many times the check plays a competition before and after when a panel or the command line asks for the full check. */
export const SIMPLIFY_REPLAYS = 20;

/** The paper's three rules (SMART.md §2.2). */
export type SimplifyRule = 'passThrough' | 'dead' | 'duplicateSorter';

export const SIMPLIFY_RULE_LABEL: Readonly<Record<SimplifyRule, string>> = {
  passThrough: 'Pass-through',
  dead: 'Dead',
  duplicateSorter: 'Two sorters in a row',
};

export interface SimplifyCandidate {
  rule: SimplifyRule;
  /** The stage it is in, as a stable address (`C1991/S3`). */
  stage: string;
  /** What would go, as stable addresses in tree order: pots, and before them their stage when nothing is left in it. Empty for a suggestion. */
  objects: string[];
  /** True when CompForge offers to take it out. Nothing is ever taken out without the check (`SimplifyPlan.check`). */
  offered: boolean;
  /** What it is. Names are placeholders for `renderText` (`{obj:17}`), ids of the model the plan was made for. */
  text: string;
  /** The paper's "proof pattern": rows of the same kind that the files already have elsewhere. */
  proof: string[];
  /** Why it is not offered. Empty when it is. */
  reasons: string[];
}

/** What taking out everything that is offered does to the files. */
export interface SimplifyEffect {
  /** The objects that go, as stable addresses in tree order. */
  objects: string[];
  /** Lines that go, by file. compobj.txt has one for every object. */
  lines: Partial<Record<FileName, number>>;
  /** All of them together. */
  total: number;
  /** Rows of advancement.txt that stay and name another group. */
  retargeted: number;
  setupStages: { before: number; after: number };
}

export interface SimplifyPlan {
  /** The competition, as a stable address. */
  competition: string;
  candidates: SimplifyCandidate[];
  /** Null when nothing is offered. */
  effect: SimplifyEffect | null;
  /** The check of what is offered, before and after. Null when nothing was offered by the rules. */
  check: Equivalence | null;
}

export type EquivalenceWhat = 'files' | 'entrants' | 'pots' | 'meet' | 'paths' | 'table' | 'validator' | 'replay';

/** What each part of the check is called on screen. The middle five are the paper's list (SMART.md §2.3). */
export const EQUIVALENCE_LABEL: Readonly<Record<EquivalenceWhat, string>> = {
  files: 'Nothing else in the files',
  entrants: 'The entrants',
  pots: 'The pots',
  meet: 'Who can meet whom',
  paths: "Every team's path",
  table: "The competition's table",
  validator: 'The validator',
  replay: 'Played with the same seeds',
};

export interface EquivalenceCheck {
  what: EquivalenceWhat;
  /** False when something differs. True also for a check that was not made (`skipped`). */
  ok: boolean;
  /** Nothing was compared; `text` says why. */
  skipped: boolean;
  /**
   * What was compared and what came of it. A message template (`renderText`): an object is a
   * placeholder (`{obj:17}`) with its id in the model that was passed as `before`.
   */
  text: string;
  /** What differs, the first few. Templates like `text`. */
  differences: string[];
}

export interface Equivalence {
  /** Every check that was made found nothing. */
  equivalent: boolean;
  checks: EquivalenceCheck[];
}

export interface EquivalenceOptions {
  /** The database: with it the resolver seats every competition before and after, and replays can be played. */
  db?: Db;
  /**
   * Local names of a project (`ValidateOptions.nameOverrides`). With them the check's validator reads the files as the
   * project's own does: a competition whose name is not in FET yet is a warning there, and an error without them.
   */
  nameOverrides?: ValidateOptions['nameOverrides'];
  /** How many times to play the competition before and after with the same seeds. Default 0. */
  replays?: number;
  /** The first seed of the replays. Default 1. */
  seed?: number;
}

// ---------------------------------------------------------------------------
// words
// ---------------------------------------------------------------------------

const obj = (id: number): string => `{obj:${id}}`;

const joinAnd = (parts: readonly string[]): string =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `{obj:4}`, `{obj:4} and {obj:5}`, `5 pots of {obj:2}`. */
const these = (ids: readonly number[], stage: number): string =>
  ids.length <= 3 ? joinAnd(ids.map(obj)) : `${ids.length} pots of ${obj(stage)}`;

const fileList = (rows: readonly { file: DataFile }[]): string => joinAnd([...new Set(rows.map((r) => `${r.file}.txt`))]);

const KIND_NOUN: Readonly<Record<GroupKind | 'none', string>> = {
  pot: 'a pot', table: 'a table', tie: 'a tie', friendly: 'a group of friendlies', unknown: 'a group CompForge cannot read', none: 'nothing',
};

type RowKind = `${GroupKind | 'none'}:${'draw' | 'place'}:${GroupKind | 'none'}`;

/** `a draw out of a pot straight into a table`. */
function kindWords(kind: RowKind): string {
  const [from, how, to] = kind.split(':') as [GroupKind | 'none', 'draw' | 'place', GroupKind | 'none'];
  if (how === 'draw') return `a draw out of ${KIND_NOUN[from]} straight into ${KIND_NOUN[to]}`;
  return `${from === 'tie' ? 'the winner or the loser of a tie' : `a place of ${KIND_NOUN[from]}`} sent straight into ${KIND_NOUN[to]}`;
}

// ---------------------------------------------------------------------------
// what the rules find
// ---------------------------------------------------------------------------

/** A setup stage's own rows that say nothing but "this is a setup stage". */
const PLAIN_STAGE_KEYS: ReadonlySet<string> = new Set(['match_stagetype']);

/** Every row outside standings.txt and advancement.txt in which an id cell names one of these objects. */
function mentions(model: Model, ids: ReadonlySet<number>): Map<number, { file: DataFile; row: Row }[]> {
  const out = new Map<number, { file: DataFile; row: Row }[]>();
  for (const file of DATA_FILES) {
    if (file === 'standings' || file === 'advancement') continue;
    for (const row of model.rows[file]) {
      for (const col of refColumns(file, row)) {
        const id = toInt(row[col]);
        if (ids.has(id)) out.set(id, [...(out.get(id) ?? []), { file, row }]);
      }
    }
  }
  return out;
}

/** A key about how clubs come in or go on (`advance_...`), on a group or on what it sits in up to its stage. */
function advanceKeyOver(model: Model, groupId: number): { on: number; key: string } | null {
  let node = model.nodes.get(groupId);
  for (let guard = 0; node && node.level >= LEVEL.STAGE && guard < 16; guard++) {
    const row = (indexes(model).settings.get(node.id) ?? []).find((r) => (r[1] ?? '').startsWith('advance_'));
    if (row) return { on: node.id, key: row[1]! };
    node = model.nodes.get(node.parent);
  }
  return null;
}

function kindReader(model: Model): (id: number) => GroupKind | 'none' {
  const known = new Map<number, GroupKind | 'none'>();
  return (id) => {
    let kind = known.get(id);
    if (kind === undefined) {
      const node = model.nodes.get(id);
      kind = node && node.level === LEVEL.GROUP ? groupKind(model, node) : 'none';
      known.set(id, kind);
    }
    return kind;
  };
}

const stagesOf = (model: Model, comp: CompNode): number[] => comp.children.filter((id) => model.nodes.get(id)?.level === LEVEL.STAGE);

/**
 * Rule S1 (SMART.md §2.2): a pass-through pot. "Incoming rows retarget to its target, its
 * outgoing rows are deleted, and a stage left empty is deleted too." The pots of one stage are
 * one finding: they go together or not at all.
 *
 * What a pass-through is, is the analyzer's (`copiesInto` in jobs.ts), and with it most of the
 * paper's "never simplify" list: a sorter, a collector, a pot with a rule key, a fill target and
 * anything a settings key or `UpdateTable` names is no pass-through. A pot splitter is kept here.
 */
function passThroughCandidates(model: Model, comp: CompNode, analysis: CompetitionAnalysis): SimplifyCandidate[] {
  const passing = analysis.stages.flatMap((s) => s.groups.filter((g) => g.jobs.includes('passThrough')));
  if (passing.length === 0) return [];
  const idx = indexes(model);
  const noun = nounOf(model, comp);
  const kindOf = kindReader(model);
  const rowKind = (row: Row, target = toInt(row[2])): RowKind => `${kindOf(toInt(row[0]))}:${toInt(row[1]) === 0 ? 'draw' : 'place'}:${kindOf(target)}`;

  // The rows of every kind that have nothing to do with a pass-through of this competition: the proof patterns.
  const mine = new Set(passing.map((g) => g.id));
  const elsewhere = new Map<RowKind, { rows: number; comps: Set<number> }>();
  for (const row of model.rows.advancement) {
    if (mine.has(toInt(row[0])) || mine.has(toInt(row[2]))) continue;
    const kind = rowKind(row);
    const entry = elsewhere.get(kind) ?? { rows: 0, comps: new Set<number>() };
    entry.rows++;
    const owner = compOf(model, toInt(row[2]));
    if (owner) entry.comps.add(owner.id);
    elsewhere.set(kind, entry);
  }

  const first = stagesOf(model, comp)[0];
  const out: SimplifyCandidate[] = [];
  for (const s of analysis.stages) {
    const stage = model.nodes.get(s.id);
    const pots = s.groups.filter((g) => g.jobs.includes('passThrough'));
    if (!stage || stage.level !== LEVEL.STAGE || pots.length === 0) continue;
    const ids = new Set(pots.map((g) => g.id));
    const named = mentions(model, new Set([...ids, s.id]));
    const reasons: string[] = [];
    const proof: string[] = [];
    const kinds = new Map<RowKind, number>();
    const flaw = { section: [] as number[], splitter: [] as number[], filled: [] as number[], self: [] as number[] };
    /** The pots clubs are drawn into. */
    const drawn: number[] = [];
    let rowsIn = 0;
    let drawsIn = 0;
    for (const g of pots) {
      const node = model.nodes.get(g.id)!;
      const target = g.copiesInto!;
      if (node.parent !== s.id) flaw.section.push(g.id);
      if (g.jobs.includes('splitter')) flaw.splitter.push(g.id);
      if (target === g.id) flaw.self.push(g.id);
      const others = named.get(g.id) ?? [];
      if (others.length > 0) reasons.push(`${plural(others.length, 'row')} of ${fileList(others)} ${others.length === 1 ? 'names' : 'name'} ${obj(g.id)}.`);
      const inRows = idx.advTo.get(g.id) ?? [];
      const fed = new Map<number, number>();
      for (const row of inRows) fed.set(toInt(row[3]), (fed.get(toInt(row[3])) ?? 0) + 1);
      if (fed.size !== g.places || [...fed].some(([slot, n]) => n !== 1 || !(slot >= 1 && slot <= g.places))) flaw.filled.push(g.id);
      const draws = inRows.filter((row) => toInt(row[1]) === 0).length;
      rowsIn += inRows.length;
      drawsIn += draws;
      if (draws > 0) {
        drawn.push(g.id);
        const rule = advanceKeyOver(model, target);
        if (rule) {
          reasons.push(`${capital(noun)}s are drawn into ${obj(g.id)}, and ${obj(rule.on)} carries ${rule.key}. A draw straight into ${obj(target)} would be made under that key, and a draw into the pot is not. Nobody knows that the two come to the same.`);
        }
      }
      for (const row of inRows) kinds.set(rowKind(row, target), (kinds.get(rowKind(row, target)) ?? 0) + 1);
    }
    if (flaw.section.length > 0) reasons.push(`${these(flaw.section, s.id)} ${flaw.section.length === 1 ? 'sits' : 'sit'} in a section of the stage, and what a section is left with is not worked out.`);
    if (flaw.splitter.length > 0) reasons.push(`${these(flaw.splitter, s.id)} ${flaw.splitter.length === 1 ? 'is' : 'are'} also a pot splitter, and SMART.md keeps every pot splitter.`);
    if (flaw.self.length > 0) reasons.push(`${these(flaw.self, s.id)} ${flaw.self.length === 1 ? 'copies' : 'copy'} into ${flaw.self.length === 1 ? 'itself' : 'themselves'}.`);
    if (flaw.filled.length > 0) reasons.push(`Not every place of ${these(flaw.filled, s.id)} is filled exactly once. That is a mistake to repair first.`);

    for (const [kind, n] of kinds) {
      const have = elsewhere.get(kind);
      if (!have) {
        reasons.push(`No row in the files is ${kindWords(kind)}. Taking ${pots.length === 1 ? 'it' : 'them'} out would write ${n} of them, and nobody knows that the game takes that.`);
        continue;
      }
      // Other competitions first: a row of this one proves less.
      const owners = [...have.comps].sort((x, y) => Number(x === comp.id) - Number(y === comp.id));
      const where = owners.length > 3 ? `${owners.slice(0, 3).map(obj).join(', ')} and ${owners.length - 3} more` : joinAnd(owners.map(obj));
      proof.push(`The files already have ${plural(have.rows, 'row')} that ${have.rows === 1 ? 'is' : 'are'} ${kindWords(kind)}, in ${where}.`);
    }

    // What the stage is left with.
    const children = stage.children;
    const all = children.every((id) => ids.has(id));
    const lastKept = children.findLastIndex((id) => !ids.has(id));
    const firstGone = children.findIndex((id) => ids.has(id));
    if (all) {
      const keys = [...new Set((idx.settings.get(s.id) ?? []).map((row) => row[1] ?? '').filter((key) => !PLAIN_STAGE_KEYS.has(key)))];
      if (keys.length > 0) reasons.push(`${obj(s.id)} carries ${joinAnd(keys)}, and what ${keys.length === 1 ? 'that does' : 'those do'} once the stage is gone is not known.`);
      const stageNamed = (named.get(s.id) ?? []).filter(({ file, row }) => !(file === 'settings' && toInt(row[0]) === s.id));
      if (stageNamed.length > 0) reasons.push(`${plural(stageNamed.length, 'row')} of ${fileList(stageNamed)} ${stageNamed.length === 1 ? 'names' : 'name'} ${obj(s.id)}.`);
      if (first === s.id) reasons.push(`${obj(s.id)} is the first stage of its competition, and what the game does when a competition's first stage is gone is not known.`);
    } else {
      if (flaw.section.length === 0 && firstGone < lastKept) {
        const left = children.filter((id) => !ids.has(id)).map((id) => model.nodes.get(id)?.short ?? '?');
        reasons.push(`The ${left.length === 1 ? 'group' : 'groups'} that ${left.length === 1 ? 'stays' : 'stay'} in ${obj(s.id)} would be ${joinAnd(left)}. Whether the game minds a stage whose groups are not numbered from G1 with no gap is not known, so CompForge leaves it.`);
      }
      // The stage stays, and with it a key the draws into its pots are made under.
      const under = drawn.map((id) => advanceKeyOver(model, id)).find((rule) => rule !== null);
      if (under) {
        reasons.push(`${capital(noun)}s are drawn into ${these(drawn, s.id)} under ${under.key} of ${obj(under.on)}. A draw straight into another group would not be made under that key, and nobody knows that the two come to the same.`);
      }
    }

    const targets = [...new Set(pots.map((g) => g.copiesInto!))];
    const targetStages = new Set(targets.map((id) => stageOfGroup(model, id)?.id ?? -1));
    const into = targets.length === 1
      ? obj(targets[0]!)
      : targetStages.size === 1 && !targetStages.has(-1) ? `the groups of ${obj([...targetStages][0]!)}` : plural(targets.length, 'group');
    const one = pots.length === 1;
    const what = one
      ? `${obj(pots[0]!.id)} only copies its ${pots[0]!.places === 1 ? `one ${noun}` : plural(pots[0]!.places, noun)} 1:1 into ${into}.`
      : `${all ? `The ${pots.length} pots` : `${pots.length} pots`} of ${obj(s.id)} only copy their ${noun}s 1:1 into ${into}.`;
    const bring = drawsIn === rowsIn ? 'draw' : drawsIn === 0 ? 'send' : 'bring';
    const rowsWords = rowsIn === 1
      ? `the one row that ${bring}s a ${noun} into it`
      : `the ${plural(rowsIn, 'row')} that ${bring} ${noun}s into ${one ? 'it' : 'them'}`;
    const how = `With ${rowsWords} pointed straight at ${targets.length === 1 ? 'that group' : 'those groups'}, ${all ? `the stage and its ${one ? 'pot' : 'pots'}` : one ? 'the pot' : 'the pots'} can go.`;
    out.push({
      rule: 'passThrough', stage: s.path, objects: [...(all ? [s.path] : []), ...pots.map((g) => g.path)],
      offered: reasons.length === 0, text: `${what} ${how}`, proof, reasons,
    });
  }
  return out;
}

/**
 * Rule S2 (SMART.md §2.2): "groups/stages with nothing in or nothing out (not played finals)".
 * The paper takes them for removable with no proof, because "they can't do anything". None is
 * offered here: every dead thing of stock is a setup stage that holds no group, eight play-offs
 * open with one, and nobody knows what the game does with it (CLAUDE.md §4.8). The rest are
 * mistakes to repair. So they are shown, each with why it stays.
 */
function deadCandidates(model: Model, comp: CompNode, analysis: CompetitionAnalysis): SimplifyCandidate[] {
  const idx = indexes(model);
  const noun = nounOf(model, comp);
  const first = stagesOf(model, comp)[0];
  const out: SimplifyCandidate[] = [];
  for (const s of analysis.stages) {
    if (s.groups.length === 0 && s.jobs.includes('dead')) {
      out.push({
        rule: 'dead', stage: s.path, objects: [s.path], offered: false, proof: [],
        text: `${obj(s.id)} holds no group: nothing enters it and nothing leaves it.`,
        reasons: [first === s.id
          ? 'It is the first stage of its competition, and what the game does with an empty stage there is not known. It is shown and not taken out.'
          : 'What the game does with an empty stage is not known. It is shown and not taken out.'],
      });
      continue;
    }
    for (const g of s.groups.filter((group) => group.jobs.includes('dead'))) {
      const enters = (idx.advTo.get(g.id) ?? []).length > 0 || g.jobs.includes('entry');
      const feeds = (idx.advFrom.get(g.id) ?? []).length;
      let text: string;
      let reason: string;
      if (g.kind !== 'pot') {
        text = `Games are meant to be played in ${obj(g.id)} and nothing fills it.`;
        reason = 'That is a mistake to repair, not waste to take out.';
      } else if (!enters) {
        text = `Nothing enters ${obj(g.id)}.`;
        reason = feeds > 0
          ? `The ${plural(feeds, 'place')} it feeds would stay empty with or without it. That is a mistake to repair, not waste to take out.`
          : 'The dry run stops at a place nobody fills, so taking it out would change what the dry run says. That is a repair, not a simplification.';
      } else {
        text = `${capital(noun)}s come into ${obj(g.id)} and nothing takes them on.`;
        reason = `Whether the game treats a ${noun} that is sent nowhere like one that ends in a pot is not known. It is shown and not taken out.`;
      }
      out.push({ rule: 'dead', stage: s.path, objects: [g.path], offered: false, text, proof: [], reasons: [reason] });
    }
  }
  return out;
}

/**
 * Rule S3 (SMART.md §2.2): "two consecutive sorters with the same sort keys and the same teams:
 * the first sort is overwritten (INFERRED); suggest only". So it is never offered.
 */
function duplicateSorterCandidates(model: Model, comp: CompNode, analysis: CompetitionAnalysis): SimplifyCandidate[] {
  const idx = indexes(model);
  const noun = nounOf(model, comp);
  const sorters = new Map<number, GroupAnalysis>();
  const stageOf = new Map<number, string>();
  for (const s of analysis.stages) {
    for (const g of s.groups) {
      stageOf.set(g.id, s.path);
      if (g.kind === 'pot' && g.jobs.includes('sorter')) sorters.set(g.id, g);
    }
  }
  const out: SimplifyCandidate[] = [];
  for (const second of sorters.values()) {
    const inRows = idx.advTo.get(second.id) ?? [];
    const source = toInt(inRows[0]?.[0]);
    const firstPot = sorters.get(source);
    if (!firstPot || firstPot.places !== second.places || inRows.length !== second.places) continue;
    // The same clubs: every place of the first, each once, and nothing of the first goes anywhere else.
    const places = new Set(inRows.filter((row) => toInt(row[0]) === source).map((row) => toInt(row[1])));
    if (places.size !== second.places || places.has(0) || (idx.advFrom.get(source) ?? []).length !== inRows.length) continue;
    const keys = potSort(model, model.nodes.get(source)!);
    if (keys.join(',') !== potSort(model, model.nodes.get(second.id)!).join(',')) continue;
    out.push({
      rule: 'duplicateSorter', stage: stageOf.get(source) ?? '', objects: [], offered: false, proof: [],
      text: `${obj(source)} and ${obj(second.id)} put the same ${plural(second.places, noun)} in order by the same keys (${keys.join(', ')}), one straight after the other.`,
      reasons: ['That the second order replaces the first is a reading of the files (INFERRED), not something the game has shown. SMART.md has this rule as a suggestion only, so nothing is taken out.'],
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// taking it out
// ---------------------------------------------------------------------------

interface Counter {
  objects: string[];
  lines: Partial<Record<FileName, number>>;
  /** Every row of advancement.txt that stays and names another group: the row as it is now, and the row of the file it was. */
  moved: Map<Row, Row>;
}

const newCounter = (): Counter => ({ objects: [], lines: {}, moved: new Map() });

/**
 * Take objects out of a model, in place: every row into a pot gets the place its club is
 * copied to as its target, the pot's own rows out go, and then the pot; a stage goes once
 * nothing is left in it. Throws, with the model half changed, when a row of another object
 * would have to go too: work on a copy.
 */
function takeOut(model: Model, objects: readonly string[], counter: Counter): void {
  const count = (file: FileName, n: number): void => {
    if (n > 0) counter.lines[file] = (counter.lines[file] ?? 0) + n;
  };
  const remove = (id: number): void => {
    const path = nodePath(model, id);
    const result = removeNode(model, id);
    if (result.removedIds.length !== 1) throw new Error(`${path} still holds ${plural(result.removedIds.length - 1, 'object')}`);
    if (result.collateral.length > 0) throw new Error(`${plural(result.collateral.length, 'row')} of other objects ${result.collateral.length === 1 ? 'names' : 'name'} ${path}`);
    count('compobj', 1);
    for (const file of DATA_FILES) count(file, result.removedRows[file] ?? 0);
    counter.objects.push(path);
  };
  const ids = objects.map((path) => {
    const id = resolvePath(model, path);
    if (id === undefined) throw new Error(`there is no object at "${path}"`);
    return id;
  });
  const level = (id: number): number => model.nodes.get(id)?.level ?? -1;
  for (const pot of ids.filter((id) => level(id) === LEVEL.GROUP)) {
    // Where the club in each place of the pot is copied to.
    const to = new Map<number, readonly [string, string]>();
    for (const row of indexes(model).advFrom.get(pot) ?? []) to.set(toInt(row[1]), [row[2]!, row[3]!]);
    const kept: Row[] = [];
    let copies = 0;
    for (const row of model.rows.advancement) {
      if (toInt(row[0]) === pot) {
        copies++;
        // A copy row that was itself pointed here, out of a pot that copies into this one: it goes, so it did not move.
        counter.moved.delete(row);
      } else if (toInt(row[2]) !== pot) {
        kept.push(row);
      } else {
        const next = to.get(toInt(row[3]));
        if (!next || toInt(next[0]) === pot) throw new Error(`a row sends a club into place ${row[3]} of ${nodePath(model, pot)}, which is copied nowhere`);
        const now: Row = [row[0]!, row[1]!, next[0], next[1], ...row.slice(4)];
        kept.push(now);
        // A row that was moved before (into a pot that copies into this one) is still the same row of the file.
        counter.moved.set(now, counter.moved.get(row) ?? row);
        counter.moved.delete(row);
      }
    }
    model.rows.advancement = kept;
    touch(model);
    count('advancement', copies);
    remove(pot);
  }
  for (const stage of ids.filter((id) => level(id) === LEVEL.STAGE)) remove(stage);
  // Tree order: a stage before its pots.
  counter.objects.sort((x, y) => objects.indexOf(x) - objects.indexOf(y));
}

function effectOf(model: Model, compId: number, counter: Counter, before: number): SimplifyEffect {
  return {
    objects: counter.objects,
    lines: counter.lines,
    total: Object.values(counter.lines).reduce((sum, n) => sum + (n ?? 0), 0),
    retargeted: counter.moved.size,
    setupStages: { before, after: analyzeCompetition(model, compId).setupStages },
  };
}

const isCompetition = (node: CompNode | undefined): node is CompNode =>
  node !== undefined && (node.level === LEVEL.COMP || node.level === LEVEL.SPECIAL);

/**
 * What could be taken out of one competition (SMART.md §2). Every finding of the three rules
 * is listed; what is offered has been taken out of a copy and has passed the check, which the
 * plan carries. The model is only read.
 */
export function simplifyPlan(model: Model, compId: number, options: EquivalenceOptions = {}): SimplifyPlan {
  const comp = model.nodes.get(compId);
  if (!isCompetition(comp)) throw new Error(`simplify: object ${compId} is not a competition`);
  const analysis = analyzeCompetition(model, compId);
  const candidates = [
    ...passThroughCandidates(model, comp, analysis),
    ...deadCandidates(model, comp, analysis),
    ...duplicateSorterCandidates(model, comp, analysis),
  ];
  const competition = analysis.path;
  const attempt = (list: readonly SimplifyCandidate[]): { effect: SimplifyEffect | null; check: Equivalence | null; error: string | null } => {
    const trial = cloneModel(model);
    const counter = newCounter();
    try {
      for (const c of list) takeOut(trial, c.objects, counter);
    } catch (e) {
      return { effect: null, check: null, error: e instanceof Error ? e.message : String(e) };
    }
    return { effect: effectOf(trial, compId, counter, analysis.setupStages), check: checkEquivalence(model, trial, competition, options), error: null };
  };
  const refuse = (c: SimplifyCandidate, tried: ReturnType<typeof attempt>, together: boolean): void => {
    c.offered = false;
    const lead = together ? 'Taken out together with the rest, the check finds a difference' : 'The check finds a difference';
    if (tried.error !== null) c.reasons.push(`It cannot be taken out: ${tried.error}.`);
    for (const check of tried.check?.checks.filter((k) => !k.ok) ?? []) c.reasons.push(`${lead}. ${check.text}${check.differences.length > 0 ? ` ${capital(check.differences[0]!)}.` : ''}`);
  };

  let offered = candidates.filter((c) => c.offered);
  if (offered.length === 0) return { competition, candidates, effect: null, check: null };
  let tried = attempt(offered);
  if (!(tried.check?.equivalent ?? false) && offered.length > 1) {
    // Which of them is it? Each on its own.
    for (const c of offered) {
      const alone = attempt([c]);
      if (!(alone.check?.equivalent ?? false)) refuse(c, alone, false);
    }
    offered = candidates.filter((c) => c.offered);
    if (offered.length === 0) return { competition, candidates, effect: null, check: tried.check };
    tried = attempt(offered);
    if (!(tried.check?.equivalent ?? false)) {
      for (const c of offered) refuse(c, tried, true);
      return { competition, candidates, effect: null, check: tried.check };
    }
  } else if (!(tried.check?.equivalent ?? false)) {
    for (const c of offered) refuse(c, tried, false);
    return { competition, candidates, effect: null, check: tried.check };
  }
  return { competition, candidates, effect: tried.effect, check: tried.check };
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Take out of a competition what the plan offers, in place. The plan is made first, and with
 * it the check: when nothing is offered, or the check refuses, this throws and the model is
 * untouched. `expect` is what a project recorded when the simplification was first made (the
 * objects that went): when the competition would now lose anything else, it throws too.
 */
export function applySimplify(model: Model, compId: number, options: EquivalenceOptions & { expect?: readonly string[] } = {}): SimplifyEffect {
  const plan = simplifyPlan(model, compId, options);
  if (!plan.effect) {
    const why = plan.candidates.flatMap((c) => c.reasons)[0];
    throw new Error(`simplify: there is nothing CompForge takes out of ${plan.competition}${why === undefined ? '' : ` (${why.replace(/\{obj:(-?\d+)\}/g, (_, id: string) => nodePath(model, Number(id)))})`}`);
  }
  if (options.expect && !sameList(options.expect, plan.effect.objects)) {
    throw new Error(`simplify: ${plan.competition} would now lose ${joinAnd(plan.effect.objects)}, and the project recorded ${joinAnd([...options.expect])}. Take the simplification off and make it again`);
  }
  const counter = newCounter();
  for (const c of plan.candidates) if (c.offered) takeOut(model, c.objects, counter);
  return plan.effect;
}

/** A row of advancement.txt that stays and names another group: as the file has it, and as it would be. Ids are the model's own. */
export interface Retarget {
  before: Row;
  after: Row;
}

/**
 * A copy of a model with what a plan offers taken out of it, for looking at the before and
 * the after side by side: the copy is not renumbered, so its ids are still the model's, and a
 * row that was not touched is the very same row in both. `retargets` are the rows that name
 * another group now, in the order of the file.
 *
 * The plan has to be this model's own (`simplifyPlan`). Nothing is checked here: what comes
 * back is for showing, never for writing. `applySimplify` is what changes a model.
 */
export function simplifiedCopy(model: Model, plan: SimplifyPlan): { model: Model; retargets: Retarget[] } {
  const copy = cloneModel(model);
  const counter = newCounter();
  for (const c of plan.candidates) if (c.offered) takeOut(copy, c.objects, counter);
  const at = new Map(model.rows.advancement.map((row, i) => [row, i]));
  const retargets = [...counter.moved].map(([after, before]) => ({ before, after }));
  retargets.sort((x, y) => (at.get(x.before) ?? 0) - (at.get(y.before) ?? 0));
  return { model: copy, retargets };
}

// ---------------------------------------------------------------------------
// the check
// ---------------------------------------------------------------------------

/** How many differences a check lists. */
const SHOWN = 4;

function finish(what: EquivalenceWhat, problems: readonly string[], fine: string, wrong: string): EquivalenceCheck {
  return {
    what, ok: problems.length === 0, skipped: false,
    text: problems.length === 0 ? fine : wrong,
    differences: problems.length > SHOWN ? [...problems.slice(0, SHOWN), `and ${fmt(problems.length - SHOWN)} more`] : [...problems],
  };
}

const skip = (what: EquivalenceWhat, why: string): EquivalenceCheck => ({ what, ok: true, skipped: true, text: why, differences: [] });

/** What a pot is and does, as text that stays the same when the objects are renumbered. */
function potSignature(model: Model, flow: Flow, pot: CompNode): string {
  const out = indexes(model).advFrom.get(pot.id) ?? [];
  const carry = carryOf(model, pot);
  return JSON.stringify({
    places: slotCount(model, pot.id),
    order: potOrder(model, pot),
    sort: potSort(model, pot),
    shuffled: isShuffled(model, pot),
    carry: carry ? { stage: nodePath(model, carry.stage), whole: carry.whole, percent: carry.percent, rounding: carry.rounding } : null,
    draws: out.filter((row) => toInt(row[1]) === 0).length,
    byPlace: [...new Set(out.map((row) => toInt(row[1])).filter((place) => place >= 1))].sort((x, y) => x - y),
    unread: unreadPlaces(model, pot.id),
    slots: flow.slots(pot.id).map((origin) => originKey(model, origin)),
  });
}

/** A season as text that stays the same when the objects are renumbered. Groups that are gone are left out. */
function seasonText(paths: ReadonlyMap<number, string>, season: SimSeason, gone: ReadonlySet<string>): { games: string[]; groups: Map<string, string>; rest: string[] } {
  const p = (id: number | null): string | null => (id === null ? null : paths.get(id) ?? `#${id}`);
  const words = (text: string | null): string => (text ?? '').replace(/\{obj:(-?\d+)\}/g, (_, id: string) => `{obj:${p(Number(id))}}`);
  const games = season.matches.map((m) =>
    JSON.stringify([p(m.comp), p(m.stage), p(m.group), m.round, m.leg, m.day, m.time, m.home, m.away, m.goals, m.extra ?? null, m.pens ?? null]));
  const groups = new Map<string, string>();
  for (const g of season.groups.values()) {
    const path = p(g.id)!;
    if (!gone.has(path)) groups.set(path, JSON.stringify([g.kind, g.seats, g.order, g.table, g.start, g.firstDay, g.lastDay, g.seatedDay]));
  }
  const rest: string[] = [];
  for (const c of season.comps.values()) rest.push(`${p(c.id)} is ${c.status}${c.why ? ` (${c.why})` : ''}, champion ${c.champion ?? 'nobody'}. ${words(c.reason)}`);
  for (const [comp, table] of season.end.tables) rest.push(`the final table of ${p(comp)} is ${JSON.stringify(table)}`);
  for (const [league, clubs] of season.end.leagues) rest.push(`league ${league} ends as ${clubs.join(' ')}`);
  for (const m of season.moves) rest.push(`team ${m.team} is ${m.kind} from league ${m.from} to ${m.to} by place ${m.position} of ${p(m.group)}`);
  rest.push(...season.findings.map((f) => `the dry run says (${f.sev} ${f.code}, ${p(f.comp)}, ${p(f.id)}): ${words(f.msg)}`).sort());
  return { games, groups, rest };
}

/**
 * Is `after` the same competition as `before`, with pots and empty setup stages taken out and
 * nothing else changed (SMART.md §2.3)? Both are looked at as an export would write them. The
 * paper's five are compared (entrants, pots, who can meet whom, every team's path, the
 * competition's table), and around them: that no other line of any file changes, that the
 * validator says the same, and, when asked, that the dry run plays the same games with the
 * same seeds. The two models are only read.
 */
export function checkEquivalence(before: Model, after: Model, competition: string, options: EquivalenceOptions = {}): Equivalence {
  const a = cloneModel(before);
  renumber(a);
  const b = cloneModel(after);
  renumber(b);
  const compA = resolvePath(a, competition);
  const compB = resolvePath(b, competition);
  if (compA === undefined || compB === undefined || !isCompetition(a.nodes.get(compA)) || !isCompetition(b.nodes.get(compB))) {
    return { equivalent: false, checks: [finish('files', ['there is none'], '', `There is no competition at ${competition} before and after.`)] };
  }
  /** An object by its address, as a placeholder of the model that was passed as `before`. */
  const label = (path: string): string => {
    const id = resolvePath(before, path);
    return id === undefined ? path : obj(id);
  };
  const inside = (path: string): boolean => path.startsWith(`${competition}/`);
  const here = label(competition);
  const noun = nounOf(a, a.nodes.get(compA));
  const pa = pathIndex(a);
  const pb = pathIndex(b);
  const idA = new Map([...pa].map(([id, path]) => [path, id]));
  const d = diff(a, b);
  const gone = new Set(d.nodesRemoved);
  const strip = (cell: string | undefined): string | null => (cell?.startsWith('@') ? cell.slice(1) : null);
  const checks: EquivalenceCheck[] = [];

  // 1. Nothing else in the files.
  {
    const problems: string[] = [];
    for (const path of d.nodesAdded) problems.push(`${label(path)} would be added`);
    for (const change of d.nodesChanged) problems.push(`${label(change.path)} would change`);
    for (const path of d.nodesMoved) problems.push(`${label(path)} would move`);
    for (const path of gone) {
      const node = a.nodes.get(idA.get(path)!)!;
      if (!inside(path)) problems.push(`${label(path)} would go, and it is not part of ${here}`);
      else if (node.level === LEVEL.GROUP) {
        if (groupKind(a, node) !== 'pot') problems.push(`${label(path)} would go, and it is not a pot`);
        else if (potOrder(a, node) !== 'seated') problems.push(`${label(path)} would go, and it puts its ${noun}s in an order of its own`);
      } else if (node.level === LEVEL.STAGE) {
        if (setting(a, node.id, 'match_stagetype') !== 'SETUP') problems.push(`${label(path)} would go, and it is not a setup stage`);
      } else {
        problems.push(`${label(path)} would go, and it is neither a pot nor a stage`);
      }
    }
    let own = 0;
    for (const file of DATA_FILES) {
      if (d.reordered[file]) problems.push(`the lines of ${d.reordered[file]!.map((owner) => label(owner.replace(/^@/, ''))).join(', ')} in ${file}.txt would come in another order`);
      if (file === 'advancement') continue;
      for (const line of d.rows[file].added) problems.push(`${file}.txt would gain the line ${line}`);
      for (const line of d.rows[file].removed) {
        const cells = line.split(',');
        const owner = strip(cells[0]);
        const plain = file === 'standings' || (file === 'settings' && PLAIN_STAGE_KEYS.has(cells[1] ?? ''));
        if (owner !== null && gone.has(owner) && plain) own++;
        else problems.push(`${file}.txt would lose the line ${line}`);
      }
    }
    // advancement.txt: the rows out of a pot that goes say where each of its places is copied to;
    // every row into such a pot has to come back with that place as its target, and nothing else may change.
    const copies = new Map<string, [string, string]>();
    for (const line of pathRows(a, 'advancement', pa)) {
      const cells = line.split(',');
      const from = strip(cells[0]);
      if (from === null || !gone.has(from)) continue;
      const key = `${from}#${cells[1]}`;
      if (cells[1] === '0') problems.push(`a draw out of ${label(from)} would go`);
      else if (copies.has(key)) problems.push(`place ${cells[1]} of ${label(from)} goes to two places, so it is not a copy`);
      else copies.set(key, [cells[2] ?? '', cells[3] ?? '']);
    }
    const follow = (to: string, slot: string): [string, string] | null => {
      for (let guard = 0; guard < 16; guard++) {
        const pot = strip(to);
        if (pot === null || !gone.has(pot)) return [to, slot];
        const next = copies.get(`${pot}#${slot}`);
        if (!next) return null;
        [to, slot] = next;
      }
      return null;
    };
    const expected: string[] = [];
    let copied = 0;
    for (const line of d.rows.advancement.removed) {
      const cells = line.split(',');
      const from = strip(cells[0]);
      const to = strip(cells[2]);
      if (from !== null && gone.has(from)) {
        copied++;
      } else if (to !== null && gone.has(to)) {
        const next = follow(cells[2]!, cells[3] ?? '');
        if (next === null) problems.push(`the ${noun} that comes into place ${cells[3]} of ${label(to)} would be sent nowhere`);
        else expected.push([cells[0], cells[1], ...next, ...cells.slice(4)].join(','));
      } else {
        problems.push(`advancement.txt would lose the line ${line}`);
      }
    }
    const off = diffLines(expected, d.rows.advancement.added);
    for (const line of off.added) problems.push(`advancement.txt would gain the line ${line}`);
    for (const line of off.removed) problems.push(`advancement.txt would lack the line ${line}`);
    checks.push(finish('files', problems,
      gone.size === 0
        ? 'The two versions are the same files.'
        : `What goes is ${plural(gone.size, 'object')} and the ${plural(own + copied, 'line')} that are theirs alone. ${plural(expected.length, 'row')} of advancement.txt ${expected.length === 1 ? 'names' : 'name'} another group. Every other line of every file is as it was.`,
      'More would change in the files than pots and empty setup stages going.'));
  }

  // 2. The entrants: the resolver, before and after. Who is in which league is in the database.
  const db = options.db && options.db.tables.has('teams') && options.db.tables.has('leagueteamlinks') ? options.db : null;
  if (db) {
    const problems: string[] = [];
    const teams = (g: StartGroup): string => `${g.seats.map((seat) => seat?.team ?? '-').join(',')} ${g.settled} ${g.blocked?.why ?? ''}`;
    const seated = (model: Model): Seating => seatSeasonStart(model, stockStart(model, db));
    const seatA = seated(a);
    const seatB = seated(b);
    const was = new Map([...seatA.groups.values()].map((g) => [pa.get(g.id)!, g]));
    let entrants = 0;
    for (const g of seatB.groups.values()) {
      const path = pb.get(g.id)!;
      const old = was.get(path);
      was.delete(path);
      if (!old) problems.push(`${label(path)} is seated only after`);
      else if (teams(old) !== teams(g)) problems.push(`the season-start tasks seat other ${noun}s in ${label(path)}`);
      if (inside(path)) entrants += g.seats.filter((seat) => seat !== null).length;
    }
    for (const [path, g] of was) {
      if (!gone.has(path)) problems.push(`${label(path)} is no longer seated`);
      else if (g.seats.some((seat) => seat !== null)) problems.push(`${label(path)} would go, and the season-start tasks seat ${noun}s in it`);
    }
    const rows = (seating: Seating, paths: ReadonlyMap<number, string>): string[] =>
      seating.rows.map((r) => `${r.row} ${paths.get(r.group) ?? '?'} ${r.state} ${r.seated.map((s) => `${s.place}=${s.team}`).join(',')} ${r.passed.length} ${r.over}`);
    const rowsA = rows(seatA, pa);
    const rowsB = rows(seatB, pb);
    if (rowsA.length !== rowsB.length || rowsA.some((row, i) => row !== rowsB[i])) problems.push('a fill row of tasks.txt does something else');
    checks.push(finish('entrants', problems,
      `The season-start tasks seat the same ${plural(entrants, noun)} in the same places of ${here}, and the same clubs in every other competition.`,
      'The season-start tasks would seat other clubs.'));
  } else {
    checks.push(skip('entrants', 'Not compared by the resolver: the database tables that say who is in which league are not loaded. The fill tasks themselves are the same rows.'));
  }

  const fa = flowOf(a);
  const fb = flowOf(b);

  // 3. The pots that stay.
  {
    const problems: string[] = [];
    const potsOf = (model: Model, comp: number, paths: ReadonlyMap<number, string>): Map<string, CompNode> => {
      const out = new Map<string, CompNode>();
      for (const id of subtreeIds(model, comp)) {
        const node = model.nodes.get(id)!;
        if (node.level === LEVEL.GROUP && groupKind(model, node) === 'pot') out.set(paths.get(id)!, node);
      }
      return out;
    };
    const was = potsOf(a, compA, pa);
    const now = potsOf(b, compB, pb);
    for (const [path, pot] of now) {
      const old = was.get(path);
      was.delete(path);
      if (!old) problems.push(`${label(path)} is a pot only after`);
      else if (potSignature(a, fa, old) !== potSignature(b, fb, pot)) problems.push(`${label(path)} would hold other ${noun}s or hand them on differently`);
    }
    for (const path of was.keys()) if (!gone.has(path)) problems.push(`${label(path)} would no longer be a pot`);
    checks.push(finish('pots', problems,
      now.size === 0
        ? `${here} has no pot left, and had none that did anything.`
        : `The ${plural(now.size, 'pot')} that ${now.size === 1 ? 'stays holds' : 'stay hold'} the same ${noun}s and ${now.size === 1 ? 'hands' : 'hand'} them on in the same order.`,
      'A pot that stays would not be the same.'));
  }

  // 4. Who can meet whom.
  {
    const problems: string[] = [];
    const ma = meetMatrix(a, compA, fa);
    const mb = meetMatrix(b, compB, fb);
    if (matrixKey(a, ma) !== matrixKey(b, mb)) {
      const stages = (model: Model, matrix: typeof ma): string[] =>
        matrix.stages.map((s) => `${label(nodePath(model, s.stage))}|${s.apart === null ? '' : nodePath(model, s.apart)}|${s.meets.map((row) => row.map((v) => (v ? 1 : 0)).join('')).join('/')}`);
      const sa = stages(a, ma);
      const sb = stages(b, mb);
      if (ma.pools.map((id) => nodePath(a, id)).join() !== mb.pools.map((id) => nodePath(b, id)).join()) problems.push('the entry pools are not the same');
      sb.forEach((stage, i) => {
        if (stage !== sa[i]) problems.push(`who can meet whom in ${stage.split('|')[0]} would change`);
      });
      if (problems.length === 0) problems.push('the matrix would change');
    }
    checks.push(finish('meet', problems,
      `The same in ${mb.stages.length === 1 ? 'the one played stage' : `all ${fmt(mb.stages.length)} played stages`}, entry pool against entry pool (${plural(mb.pools.length, 'pool')}).`,
      'Who can meet whom would change.'));
  }

  // 5. Every team's path: where the club in every place of every group that stays comes from.
  {
    const problems: string[] = [];
    let places = 0;
    let groups = 0;
    let others = 0;
    for (const node of b.nodeList) {
      if (node.level !== LEVEL.GROUP || !isLiveNode(b, node) || slotCount(b, node.id) === 0) continue;
      const path = pb.get(node.id)!;
      const old = idA.get(path);
      if (old === undefined) continue;
      const now = fb.slots(node.id).map((origin) => originKey(b, origin));
      const then = fa.slots(old).map((origin) => originKey(a, origin));
      if (!inside(path)) others++;
      else if (groupKind(b, node) !== 'pot') {
        groups++;
        places += now.length;
      }
      for (let i = 0; i < Math.max(now.length, then.length); i++) {
        if (now[i] !== then[i]) problems.push(`place ${i + 1} of ${label(path)} was "${then[i] ?? 'not there'}" and would be "${now[i] ?? 'not there'}"`);
      }
    }
    checks.push(finish('paths', problems,
      `Every place of every table and tie is reached the same way: ${fmt(places)} places in ${plural(groups, 'group')} of ${here}, and every place of the ${plural(others, 'group')} of the other competitions.`,
      `A ${noun} would come into a place another way.`));
  }

  // 6. The competition's table.
  {
    const rows = (model: Model, comp: number, flow: Flow, paths: ReadonlyMap<number, string>): string[] =>
      (indexes(model).tasks.get(comp) ?? []).filter((row) => row[TASK_COL.action] === 'UpdateTable').map((row) => {
        const group = toInt(row[TASK_COL.p1]);
        const place = toInt(row[TASK_COL.p2]);
        return `place ${row[TASK_COL.p3]} of the table is place ${place} of ${label(paths.get(group) ?? `#${group}`)} (${originKey(model, flow.place(group, place))})`;
      });
    const ra = rows(a, compA, fa, pa);
    const rb = rows(b, compB, fb, pb);
    const problems: string[] = [];
    for (let i = 0; i < Math.max(ra.length, rb.length); i++) if (ra[i] !== rb[i]) problems.push(`${ra[i] ?? 'nothing'} before, ${rb[i] ?? 'nothing'} after`);
    checks.push(finish('table', problems,
      rb.length === 0
        ? `${here} keeps no place at season end (no UpdateTable task), before or after.`
        : `The ${plural(rb.length, 'place')} its table keeps at season end (UpdateTable) ${rb.length === 1 ? 'is' : 'are'} read from the same ${rb.length === 1 ? 'place' : 'places'}.`,
      'The table it keeps at season end would be read from other places.'));
  }

  // 7. The validator, on the compdata rules.
  {
    const issues = (model: Model, paths: ReadonlyMap<number, string>): { key: string; msg: string }[] =>
      validate(model, { ...(db ? { db } : {}), ...(options.nameOverrides ? { nameOverrides: options.nameOverrides } : {}) }).map((issue) => ({ key: `${issue.sev} ${issue.code} ${issue.id === null ? '-' : paths.get(issue.id) ?? `#${issue.id}`}`, msg: issue.msg }));
    const ia = issues(a, pa);
    const ib = issues(b, pb);
    const off = diffLines(ia.map((i) => i.key), ib.map((i) => i.key));
    const problems: string[] = [];
    for (const key of off.added) problems.push(`it would say something new (${key.split(' ').slice(0, 2).join(' ')}): ${ib.find((i) => i.key === key)?.msg ?? ''}`);
    for (const key of off.removed) {
      const about = key.split(' ')[2] ?? '-';
      if (!gone.has(about)) problems.push(`it would no longer say (${key.split(' ').slice(0, 2).join(' ')}): ${ia.find((i) => i.key === key)?.msg ?? ''}`);
    }
    const count = (sev: string): number => ib.filter((i) => i.key.startsWith(`${sev} `)).length;
    const say = (n: number, one: string): string => (n === 0 ? `no ${one}` : plural(n, one));
    checks.push(finish('validator', problems,
      `It says the same about the files before and after: ${say(count('error'), 'error')}, ${say(count('warn'), 'warning')} and ${say(count('info'), 'note')}.`,
      'The validator would say something else about the files.'));
  }

  // 8. The dry run, with the same seeds.
  const replays = Math.max(0, Math.floor(options.replays ?? 0));
  if (replays > 0 && db) {
    const setA = formatSetup(a, db, compA)!;
    const setB = formatSetup(b, db, compB)!;
    const seed = Math.floor(options.seed ?? 1);
    const problems: string[] = [];
    let games = 0;
    let leftOut: string | null = null;
    for (let k = 0; k < replays && problems.length === 0; k++) {
      const seasonA = formatRun(a, setA, seed + k);
      const seasonB = formatRun(b, setB, seed + k);
      const status = seasonB.comps.get(compB)?.status;
      if (status !== 'played' && status !== 'unfinished' && seasonA.comps.get(compA)?.status === status) {
        // The dry run's own sentence, with its objects as the caller's model numbers them.
        leftOut = (seasonB.comps.get(compB)?.reason ?? 'It was not played.')
          .replace(/\{obj:(-?\d+)\}/g, (_, id: string) => label(pb.get(Number(id)) ?? `#${id}`));
        break;
      }
      const ta = seasonText(pa, seasonA, gone);
      const tb = seasonText(pb, seasonB, new Set());
      const at = `seed ${seed + k}`;
      const game = ta.games.findIndex((g, i) => g !== tb.games[i]);
      if (ta.games.length !== tb.games.length) problems.push(`${at}: ${plural(ta.games.length, 'game')} before and ${fmt(tb.games.length)} after`);
      else if (game !== -1) problems.push(`${at}: game ${game + 1} was ${ta.games[game]} and would be ${tb.games[game]}`);
      for (const [path, text] of tb.groups) if (ta.groups.get(path) !== text) problems.push(`${at}: ${label(path)} would be seated or would end differently`);
      for (const path of ta.groups.keys()) if (!tb.groups.has(path)) problems.push(`${at}: ${label(path)} would not be played`);
      const rest = diffLines(ta.rest, tb.rest);
      for (const line of rest.added) problems.push(`${at}, only after: ${line}`);
      for (const line of rest.removed) problems.push(`${at}, only before: ${line}`);
      games += tb.games.length;
    }
    const season = `${setB.year}/${String((setB.year + 1) % 100).padStart(2, '0')}`;
    checks.push(leftOut !== null
      ? skip('replay', `Not played: the dry run leaves ${here} out. ${leftOut}`)
      : finish('replay', problems,
        `${replays === 1 ? 'Once' : `${fmt(replays)} times`} before and after, as the season ${season}: the same ${plural(games, 'game')} with the same results, the same tables and the same findings.`,
        'The dry run would not play the same season.'));
  } else if (replays > 0) {
    checks.push(skip('replay', 'Not played: the database tables that say who is in which league are not loaded.'));
  }

  return { equivalent: checks.every((check) => check.ok), checks };
}

/**
 * A copy of a model with a competition simplified, and what that did. For looking at the
 * before and the after side by side; the model passed in is not changed.
 */
export function simplified(model: Model, compId: number, options: EquivalenceOptions = {}): { model: Model; effect: SimplifyEffect } {
  const copy = cloneModel(model);
  return { model: copy, effect: applySimplify(copy, compId, options) };
}
