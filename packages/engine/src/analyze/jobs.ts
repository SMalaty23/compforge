/**
 * The structure analyzer (SMART.md §1, Samer's paper): what every stage and group of a
 * competition is for, read from the files alone, with a sentence that says so.
 *
 * The nine jobs of `PAPER_JOBS` and how each is recognised are the paper's. Four more are
 * Claude's, for what the files have and the nine do not cover (the last part of SMART.md): a
 * pot a draw is made from, a pot that deals its clubs on by place, a group that only holds
 * other groups, and a group the game fills itself.
 *
 * A sentence says what the files say and no more. Where a key is only read one way (INFERRED,
 * CLAUDE.md §4.2) or nobody knows what it does, the sentence says that too. Names in a
 * sentence are placeholders for `renderText` of the simulator: `{obj:17}`, `{league:13}`.
 */
import { compOf, indexes, nodePath, setting, settingsAll, slotCount, type CompNode, type Model, type Row } from '../model.ts';
import { LEVEL, REF_KEYS, TASK_COL } from '../schema.ts';
import { toInt } from '../util.ts';
import { entryRuleOf, isEntryRow, type EntryRule } from '../entry.ts';
import {
  carryOf, groupKind, isInvited, isShuffled, potSort, stageOfGroup, tieLegs, unreadPlaces, type GroupKind,
} from '../simulate/structure.ts';

export type Job =
  // The paper's nine (SMART.md §1).
  | 'entry' | 'sorter' | 'splitter' | 'drawTarget' | 'collector' | 'special' | 'passThrough' | 'dead' | 'played'
  // Claude's four.
  | 'drawPot' | 'relay' | 'section' | 'invited';

export const PAPER_JOBS: readonly Job[] = ['entry', 'sorter', 'splitter', 'drawTarget', 'collector', 'special', 'passThrough', 'dead', 'played'];

/** What a job is called on a card. */
export const JOB_LABEL: Readonly<Record<Job, string>> = {
  entry: 'Entry pool',
  sorter: 'Sorter',
  splitter: 'Pot splitter',
  drawTarget: 'Draw target',
  collector: 'Collector',
  special: 'Special rule',
  passThrough: 'Pass-through',
  dead: 'Dead',
  played: 'Played',
  drawPot: 'Draw pot',
  relay: 'Relay',
  section: 'Section',
  invited: 'Filled by the game',
};

/** What each job is, in a line, for a legend. */
export const JOB_ABOUT: Readonly<Record<Job, string>> = {
  entry: 'A fill task seats clubs here when the season starts.',
  sorter: 'Puts its clubs in an order, so that later rows can take them by rank.',
  splitter: 'Takes some of the places of one bigger pot.',
  drawTarget: 'Clubs are drawn into it.',
  collector: 'Ranks clubs that come from several groups by what they did there.',
  special: 'Carries a key that changes how clubs are placed.',
  passThrough: 'Copies its clubs 1:1 into one group and does nothing else.',
  dead: 'Nothing enters it, or nothing leaves it.',
  played: 'Games are played here.',
  drawPot: 'A draw is made from it.',
  relay: 'Takes clubs by place and deals them on by place.',
  section: 'Holds other groups and no clubs of its own.',
  invited: 'The game itself picks who plays here.',
};

export interface GroupAnalysis {
  id: number;
  /** The stable address of the group (`UEFA/ENGL/C201/S2/G1`). */
  path: string;
  kind: GroupKind | 'section';
  places: number;
  /** Every job it has, the one that says most about it first. Never empty. */
  jobs: Job[];
  /** What it is for. Names are placeholders for `renderText`. */
  sentence: string;
  /** For a pass-through: the group its clubs are copied into. */
  copiesInto: number | null;
}

export interface StageAnalysis {
  id: number;
  path: string;
  /** `SETUP`, `LEAGUE`, `KO1LEG`, `KO2LEGS`, `FRIENDLY`, or `TABLE` for a league stage with no `match_stagetype`. */
  type: string;
  jobs: Job[];
  sentence: string;
  /** Every group under the stage in tree order, the groups of a section after the section. */
  groups: GroupAnalysis[];
}

export interface CompetitionAnalysis {
  id: number;
  path: string;
  /** Its stages; for a pre-season tournament, whose groups hang off the competition, one entry that stands for it. */
  stages: StageAnalysis[];
  setupStages: number;
  /** Groups that copy their clubs 1:1 and do nothing else. */
  passThroughs: number;
  /** Stages and groups nothing enters or nothing leaves. */
  dead: number;
}

// ---------------------------------------------------------------------------
// words
// ---------------------------------------------------------------------------

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
};

const joinAnd = (parts: readonly string[]): string =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

/** `1, 3, 5 and 7`; `13 to 27`; `1 to 4 and 9`. */
export function listNumbers(numbers: readonly number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    if (j - i >= 2) parts.push(`${sorted[i]} to ${sorted[j]}`);
    else for (let k = i; k <= j; k++) parts.push(String(sorted[k]));
    i = j + 1;
  }
  return joinAnd(parts);
}

const placesOf = (numbers: readonly number[]): string => `${new Set(numbers).size === 1 ? 'place' : 'places'} ${listNumbers(numbers)}`;

// ---------------------------------------------------------------------------
// keys that change how clubs are placed
// ---------------------------------------------------------------------------

/**
 * The keys that make an object a "special rule", with what each is taken to do and how sure
 * that is. `advance_maxteamsstageref` belongs to `advance_maxteamsgroup` and is read with it.
 */
const RULE_KEYS: Readonly<Record<string, (value: string, model: Model, id: number) => string>> = {
  advance_2026_wc_third_place_setup: (value) =>
    `Carries advance_2026_wc_third_place_setup with {obj:${value}}: taken to seat the best third-placed teams by FIFA's table of combinations for 2026. That is KNOCKOUT.md's reading; no test in the game has shown it and the dry run does not apply it.`,
  advance_standingsrank: (value) =>
    `Carries advance_standingsrank with {obj:${value}}. Nobody has said what the key does; it reads like "order the clubs by their place there". The dry run does not apply it.`,
  standings_checkrank: (value) => `Carries standings_checkrank with {obj:${value}}. What the key does is not known.`,
  advance_lsp_force_stage_logic: (value) => `Carries advance_lsp_force_stage_logic with {obj:${value}}. What the key does is not known.`,
  advance_calccompavgs: () => 'Carries advance_calccompavgs. What the key does is not known.',
  advance_does_not_adv_further: () => 'Carries advance_does_not_adv_further: its clubs drop out here or leave for another competition (KNOCKOUT.md).',
  advance_maxteamsgroup: (_value, model, id) => {
    const ref = setting(model, id, 'advance_maxteamsstageref');
    return ref === undefined
      ? 'Carries advance_maxteamsgroup with no stage to go with it.'
      : `Two clubs of one group of {obj:${ref}} are kept apart here (advance_maxteamsgroup; KNOCKOUT.md).`;
  },
  advance_maxteamsassoc: (value) => `At most ${value} of one association in a group (advance_maxteamsassoc; KNOCKOUT.md).`,
};

/** The rule keys an object carries itself, each with its sentence. */
function ruleSentences(model: Model, id: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of indexes(model).settings.get(id) ?? []) {
    const key = row[1] ?? '';
    const say = RULE_KEYS[key];
    if (!say || seen.has(key)) continue;
    seen.add(key);
    out.push(say(row[2] ?? '', model, id));
  }
  return out;
}

/** True when the object carries a key that changes how clubs are placed. */
export function hasRuleKey(model: Model, id: number): boolean {
  return (indexes(model).settings.get(id) ?? []).some((row) => RULE_KEYS[row[1] ?? ''] !== undefined);
}

/** What a sort key is read as, for a sentence about a pot. */
function sortWords(sort: readonly string[]): string {
  const keys = sort.join(', ');
  const unknown = sort.filter((key) => key === 'UEFACOEF' || key === 'COUNTRY');
  if (unknown.length > 0) {
    return `${keys} (${unknown.length === sort.length ? 'a number no file has, so CompForge cannot work the order out' : `${joinAnd(unknown)} is in no file`})`;
  }
  if (sort.length === 1 && sort[0] === 'TEAMRATING') return 'TEAMRATING (read as overallrating of teams.txt)';
  if (sort.length === 1 && sort[0] === 'PREVRANK') return 'PREVRANK (read as the order the clubs came in)';
  return keys;
}

// ---------------------------------------------------------------------------
// what the model says about every group, gathered once
// ---------------------------------------------------------------------------

interface Facts {
  node: CompNode;
  kind: GroupKind | 'section';
  places: number;
  stage: CompNode | null;
  comp: CompNode | undefined;
  fills: EntryRule[];
  inRows: readonly Row[];
  outRows: readonly Row[];
  drawsIn: readonly Row[];
  drawsOut: readonly Row[];
  placeOut: readonly Row[];
  sort: string[];
  shuffled: boolean;
  collects: boolean;
  /** Rows of settings.txt on the group itself. */
  own: number;
  /** A rule key on the group, or on the stage of a pot. */
  ruled: boolean;
  /** `UpdateTable` rows that read a place of it. */
  recorded: number;
  /** A settings key or a task of another object names it or its stage. */
  named: boolean;
}

interface Context {
  model: Model;
  /** Ids a settings key with an id value names. */
  namedBySetting: Set<number>;
  /** Group id -> how many `UpdateTable` rows read it. */
  recorded: Map<number, number>;
  facts: Map<number, Facts>;
}

function contextOf(model: Model): Context {
  const namedBySetting = new Set<number>();
  for (const row of model.rows.settings) if (REF_KEYS.has(row[1] ?? '')) namedBySetting.add(toInt(row[2]));
  const recorded = new Map<number, number>();
  for (const row of model.rows.tasks) {
    if (row[TASK_COL.action] !== 'UpdateTable') continue;
    const group = toInt(row[TASK_COL.p1]);
    recorded.set(group, (recorded.get(group) ?? 0) + 1);
  }
  return { model, namedBySetting, recorded, facts: new Map() };
}

function factsOf(ctx: Context, node: CompNode): Facts {
  const known = ctx.facts.get(node.id);
  if (known) return known;
  const { model } = ctx;
  const idx = indexes(model);
  const places = slotCount(model, node.id);
  const stage = stageOfGroup(model, node.id);
  const holdsGroups = node.children.some((child) => model.nodes.get(child)?.level === LEVEL.GROUP);
  const kind: GroupKind | 'section' = places === 0 && holdsGroups ? 'section' : groupKind(model, node);
  const inRows = idx.advTo.get(node.id) ?? [];
  const outRows = idx.advFrom.get(node.id) ?? [];
  const isDraw = (row: Row): boolean => toInt(row[1]) === 0;
  const pot = kind === 'pot';
  const facts: Facts = {
    node, kind, places, stage,
    comp: compOf(model, node.id),
    fills: (idx.tasksTarget.get(node.id) ?? []).filter(isEntryRow).map(entryRuleOf),
    inRows, outRows,
    drawsIn: inRows.filter(isDraw),
    drawsOut: outRows.filter(isDraw),
    placeOut: outRows.filter((row) => toInt(row[1]) >= 1),
    sort: pot ? potSort(model, node) : [],
    shuffled: pot && isShuffled(model, node),
    collects: pot && carryOf(model, node) !== null,
    own: (idx.settings.get(node.id) ?? []).length,
    ruled: hasRuleKey(model, node.id) || (pot && stage !== null && hasRuleKey(model, stage.id)),
    recorded: ctx.recorded.get(node.id) ?? 0,
    named: ctx.namedBySetting.has(node.id) || (stage !== null && pot && ctx.namedBySetting.has(stage.id)),
  };
  ctx.facts.set(node.id, facts);
  return facts;
}

/**
 * A pass-through as the paper has it (SMART.md §1): a pot whose every row out has position =
 * slot, all into one group, with every place leaving; no settings, no sort, not a fill target,
 * and nothing that names it. Added here, because a key on a SETUP stage counts for its pots:
 * the stage does not shuffle, sort, carry results or hold a rule key either.
 */
function copiesInto(f: Facts): number | null {
  if (f.kind !== 'pot' || f.places === 0 || f.inRows.length === 0) return null;
  if (f.fills.length > 0 || f.own > 0 || f.sort.length > 0 || f.shuffled || f.collects || f.ruled || f.recorded > 0 || f.named) return null;
  if (f.drawsOut.length > 0 || f.placeOut.length !== f.places) return null;
  const target = toInt(f.placeOut[0]![2]);
  const seen = new Set<number>();
  for (const row of f.placeOut) {
    const place = toInt(row[1]);
    if (toInt(row[2]) !== target || place !== toInt(row[3]) || place > f.places || seen.has(place)) return null;
    seen.add(place);
  }
  return target;
}

/** The one pot or table a pot takes all its clubs from by place, when that group deals its places out to more than one group. */
function splitSource(ctx: Context, f: Facts): number | null {
  if (f.kind !== 'pot' || f.fills.length > 0 || f.drawsIn.length > 0 || f.inRows.length === 0) return null;
  const source = toInt(f.inRows[0]![0]);
  if (f.inRows.some((row) => toInt(row[0]) !== source)) return null;
  const from = ctx.model.nodes.get(source);
  // A tie has a winner and a loser, not places to split.
  if (!from || (factsOf(ctx, from).kind !== 'pot' && factsOf(ctx, from).kind !== 'table')) return null;
  const targets = new Set(factsOf(ctx, from).placeOut.map((row) => toInt(row[2])));
  return targets.size >= 2 ? source : null;
}

/**
 * A draw that settles an order and nothing else: every club the pot has to give away by draw
 * goes into the same group. Who is in that group is fixed then, and the draw only says which of
 * them takes which place there. Stock has it after the round of 16 of the UEFA cups: a pot of
 * two for each tie.
 */
function orderDrawInto(f: Facts): number | null {
  if (f.kind !== 'pot' || f.drawsOut.length < 2) return null;
  const pool = f.places - new Set(f.placeOut.map((row) => toInt(row[1]))).size;
  const target = toInt(f.drawsOut[0]![2]);
  return f.drawsOut.length === pool && f.drawsOut.every((row) => toInt(row[2]) === target) ? target : null;
}

/** The pot a group has all its drawn clubs from, when that pot's draw settles only their order (`orderDrawInto`). */
function orderDrawFrom(ctx: Context, f: Facts): number | null {
  if (f.drawsIn.length < 2) return null;
  const source = toInt(f.drawsIn[0]![0]);
  if (f.drawsIn.some((row) => toInt(row[0]) !== source)) return null;
  const pot = ctx.model.nodes.get(source);
  return pot && orderDrawInto(factsOf(ctx, pot)) === f.node.id ? source : null;
}

/** `both`, `all 4`. */
const bothOrAll = (n: number): string => (n === 2 ? 'both' : `all ${n}`);

/** `both its clubs`, `all 16 of its clubs`. */
const allOfIts = (n: number, noun: string): string => (n === 2 ? `both its ${noun}s` : `all ${n} of its ${noun}s`);

/**
 * What a draw of order settles. In a tie that is which of the two has which slot. In a pot or
 * a table it is the order the clubs stand in, which can still decide who meets whom later on.
 */
const orderSettles = (tie: boolean, there: boolean): string =>
  tie
    ? `the draw only settles which of the two has which slot${there ? ' there' : ''}`
    : `the draw settles their order${there ? ' there' : ''}, not who is ${there ? 'there' : 'in it'}`;

/** A group has clubs drawn into it: out of which pots, or that the draw is only about their order. */
function drawnInWords(ctx: Context, f: Facts, noun: string): string {
  const order = orderDrawFrom(ctx, f);
  const n = f.drawsIn.length;
  if (order !== null) {
    const tie = f.kind === 'tie';
    const whose = n === f.places ? capital(allOfIts(n, noun)) : `${n} of its ${plural(f.places, noun)}`;
    return `${whose} come out of {obj:${order}}, whose draw is for this ${tie ? 'tie' : 'group'} alone: ${tie ? 'who meets whom is fixed, and ' : ''}${orderSettles(tie, false)}.`;
  }
  return `${plural(n, noun)} ${n === 1 ? 'is' : 'are'} drawn into it: ${drawnFromWords(f.drawsIn)}.`;
}

// ---------------------------------------------------------------------------
// sentences about a group
// ---------------------------------------------------------------------------

const POT_ORDER: readonly Job[] = ['dead', 'passThrough', 'collector', 'special', 'entry', 'splitter', 'sorter', 'drawTarget', 'drawPot', 'relay'];
const PLAYED_ORDER: readonly Job[] = ['played', 'invited', 'entry', 'drawTarget', 'special', 'dead'];

/** `club` or `team`: a competition of national teams has teams. */
export function nounOf(model: Model, comp: CompNode | undefined): string {
  return comp && (setting(model, comp.id, 'comp_type') ?? '').startsWith('INTER') ? 'team' : 'club';
}

/** What the fill rows of a group bring, as the object of "Receives ...". */
function fillWords(rules: readonly EntryRule[], noun: string, self: number | undefined): string {
  const parts: string[] = [];
  const named = rules.filter((r) => r.kind === 'team').length;
  if (named > 0) parts.push(`${plural(named, `named ${noun}`)}`);
  const leagues = rules.filter((r): r is Extract<EntryRule, { kind: 'league' }> => r.kind === 'league');
  if (leagues.length > 0) {
    const names = leagues.map((r) => `{league:${r.league}}${r.part !== 0 ? ` (part ${r.part})` : ''}`);
    parts.push(`the ${noun}s of ${joinAnd(names)}${leagues.every((r) => r.inOrder) ? ' in table order' : ''}`);
  }
  for (const r of rules) {
    if (r.kind === 'table' || r.kind === 'tableBackupLeague' || r.kind === 'tableBackupOwnLeague') {
      const whose = r.comp === self ? 'its own table of last season (the holder)' : `last season's table of {obj:${r.comp}}`;
      const backup = r.kind === 'tableBackupLeague' ? `, with {league:${r.league}} as the backup` : r.kind === 'tableBackupOwnLeague' ? ", with that club's own league as the backup" : '';
      parts.push(`the first ${r.count === 1 ? '' : `${r.count} `}of ${whose}${backup}`);
    }
  }
  const capped = rules.filter((r): r is Extract<EntryRule, { kind: 'leagueCapped' }> => r.kind === 'leagueCapped');
  if (capped.length > 0) parts.push(`${plural(capped.length, 'row')} for the next ${noun}s of a league, with a cap for its country`);
  const coefficient = rules.filter((r) => r.kind === 'coefficient' || r.kind === 'coefficientSeason').length;
  if (coefficient > 0) parts.push(`${plural(coefficient, 'row')} by country coefficient rank (a rank no file has)`);
  const nations = rules.filter((r) => r.kind === 'nation').length;
  if (nations > 0) parts.push(`${plural(nations, 'row')} for the ${noun}s of a nation out of teamnationlinks`);
  const unknown = rules.filter((r) => r.kind === 'unknown').length;
  if (unknown > 0) parts.push(`${plural(unknown, 'row')} nobody has read`);
  return joinAnd(parts);
}

/** Where the place rows into a group come from: `the clubs placed 3rd in 12 groups of {obj:29}`. */
function sourceWords(ctx: Context, rows: readonly Row[], noun: string): string {
  const { model } = ctx;
  const bySource = new Map<number, number[]>();
  for (const row of rows) {
    const from = toInt(row[0]);
    bySource.set(from, [...(bySource.get(from) ?? []), toInt(row[1])]);
  }
  const sources = [...bySource.keys()];
  const kinds = new Set(sources.map((id) => { const n = model.nodes.get(id); return n ? factsOf(ctx, n).kind : 'unknown'; }));
  const stages = new Set(sources.map((id) => stageOfGroup(model, id)?.id ?? -1));
  const where = stages.size === 1 && !stages.has(-1) ? ` of {obj:${[...stages][0]}}` : '';
  const samePlaces = new Set([...bySource.values()].map((p) => [...p].sort((a, b) => a - b).join(',')));
  if (sources.length >= 2 && kinds.size === 1 && samePlaces.size === 1) {
    const places = bySource.get(sources[0]!)!;
    if (kinds.has('tie') && places.length === 1) return `the ${places[0] === 1 ? 'winners' : 'losers'} of ${plural(sources.length, 'tie')}${where}`;
    if (kinds.has('table')) return `the ${noun}s placed ${joinAnd(places.map(ordinal))} in ${plural(sources.length, 'group')}${where}`;
    if (kinds.has('pot')) return `${placesOf(places)} of ${plural(sources.length, 'pot')}${where}`;
  }
  if (sources.length <= 3) return joinAnd(sources.map((id) => `${placesOf(bySource.get(id)!)} of {obj:${id}}`));
  return `${plural(rows.length, noun)} out of ${plural(sources.length, 'group')}${where}`;
}

/** Where the place rows out of a group lead: `places 1 to 4 to {obj:12}, 5 to 8 to {obj:13}`. */
function targetWords(ctx: Context, rows: readonly Row[]): string {
  const { model } = ctx;
  const byTarget = new Map<number, number[]>();
  for (const row of rows) {
    const to = toInt(row[2]);
    byTarget.set(to, [...(byTarget.get(to) ?? []), toInt(row[1])]);
  }
  const targets = [...byTarget.keys()];
  const go = (places: readonly number[]): string => `${placesOf(places)} ${new Set(places).size === 1 ? 'goes' : 'go'} to`;
  if (targets.length <= 3) return joinAnd(targets.map((id) => `${go(byTarget.get(id)!)} {obj:${id}}`));
  const stages = new Map<number, number[]>();
  for (const id of targets) {
    const stage = stageOfGroup(model, id)?.id ?? -1;
    stages.set(stage, [...(stages.get(stage) ?? []), id]);
  }
  const groupWord = (ids: readonly number[]): string => {
    const kinds = new Set(ids.map((id) => { const n = model.nodes.get(id); return n ? factsOf(ctx, n).kind : 'unknown'; }));
    return kinds.size === 1 && kinds.has('tie') ? 'tie' : kinds.size === 1 && kinds.has('pot') ? 'pot' : 'group';
  };
  return joinAnd([...stages.entries()].map(([stage, ids]) => {
    const places = ids.flatMap((id) => byTarget.get(id)!);
    return `${go(places)} ${plural(ids.length, groupWord(ids))}${stage === -1 ? '' : ` of {obj:${stage}}`}`;
  }));
}

/** Which pots the draws into a group come out of: `1 from {obj:9}, 1 from {obj:11}`. */
function drawnFromWords(rows: readonly Row[]): string {
  const bySource = new Map<number, number>();
  for (const row of rows) bySource.set(toInt(row[0]), (bySource.get(toInt(row[0])) ?? 0) + 1);
  const sources = [...bySource.entries()];
  return sources.length <= 4 ? joinAnd(sources.map(([id, n]) => `${n} from {obj:${id}}`)) : `out of ${plural(sources.length, 'pot')}`;
}

function describePot(ctx: Context, f: Facts, jobs: readonly Job[], target: number | null): string {
  const { model } = ctx;
  const noun = nounOf(model, f.comp);
  const say: string[] = [];
  const has = (job: Job): boolean => jobs.includes(job);
  const placeIn = f.inRows.filter((row) => toInt(row[1]) >= 1);

  // What comes in.
  if (has('entry')) {
    const asked = f.fills.reduce((n, r) => n + (r.kind === 'league' || r.kind === 'unknown' ? 0 : r.kind === 'team' ? 1 : r.count), 0);
    const spare = f.fills.every((r) => r.kind !== 'league' && r.kind !== 'unknown') && asked > f.places;
    say.push(`Receives ${fillWords(f.fills, noun, f.comp?.id)} when the season starts${spare ? `: the rows ask for ${asked} and it has ${plural(f.places, 'place')}, so the later rows are spares` : ''}.`);
  }
  if (has('drawTarget')) say.push(drawnInWords(ctx, f, noun));
  const split = has('splitter') ? splitSource(ctx, f) : null;
  if (split !== null) say.push(`Takes ${placesOf(f.inRows.map((row) => toInt(row[1])))} of {obj:${split}}, which holds ${slotCount(model, split)}.`);
  else if (placeIn.length > 0) say.push(`Takes ${sourceWords(ctx, placeIn, noun)}.`);

  // What it does with them.
  if (has('collector')) {
    const carry = carryOf(model, f.node)!;
    const sort = f.sort.length > 0 ? f.sort : settingsAll(model, f.node.id, 'standings_sort');
    say.push(`Ranks its ${plural(f.places, noun)} by what they did in {obj:${carry.stage}}${sort.length > 0 ? ` (${sort.join(', ')})` : ''}: ${carry.whole ? 'the whole record comes along (advance_standingskeep)' : 'the points come along (advance_pointskeep)'}.`);
  } else if (has('sorter')) {
    say.push(`Puts its ${plural(f.places, noun)} in order by ${sortWords(f.sort)}${f.shuffled ? ', in a stage that also says advance_randomdraw' : ''}.`);
  }
  if (has('special')) {
    say.push(...ruleSentences(model, f.node.id));
    if (f.stage) say.push(...ruleSentences(model, f.stage.id).map((s) => s.replace(/^Carries /, 'Its stage carries ')));
  }

  // What goes out.
  if (has('passThrough') && target !== null) {
    say.push(`Copies its ${plural(f.places, noun)} 1:1 into {obj:${target}}. Does nothing else.`);
  } else if (f.drawsOut.length > 0) {
    const pool = f.places - new Set(f.placeOut.map((row) => toInt(row[1]))).size;
    const left = pool - f.drawsOut.length;
    const targets = new Set(f.drawsOut.map((row) => toInt(row[2])));
    const stages = new Set([...targets].map((id) => stageOfGroup(model, id)?.id ?? -1));
    const where = stages.size === 1 && !stages.has(-1) ? ` of {obj:${[...stages][0]}}` : '';
    const order = orderDrawInto(f);
    if (order !== null) {
      const into = model.nodes.get(order);
      say.push(`A draw is made from it, but ${bothOrAll(pool)} ${noun}s go into {obj:${order}}: ${orderSettles(into !== undefined && factsOf(ctx, into).kind === 'tie', true)}.`);
    } else {
      say.push(`A draw is made from it: ${f.drawsOut.length === pool ? `its ${plural(pool, noun)} are` : `${f.drawsOut.length} of its ${plural(pool, noun)} are`} drawn into ${targets.size === 1 ? `{obj:${[...targets][0]}}` : `${plural(targets.size, 'group')}${where}`}.${left > 0 ? ` ${left === 1 ? 'One is' : `${left} are`} never drawn: nothing takes ${left === 1 ? 'it' : 'them'} on.` : ''}`);
    }
    if (f.placeOut.length > 0) say.push(`${capital(targetWords(ctx, f.placeOut))}.`);
  } else if (f.placeOut.length > 0) {
    const where = targetWords(ctx, f.placeOut);
    say.push(f.shuffled && !has('sorter') && !has('collector') ? `Its ${noun}s are shuffled first (advance_randomdraw); then ${where}.` : `${capital(where)}.`);
  }
  const unread = unreadPlaces(model, f.node.id);
  if (unread.length > 0) say.push(`Nothing reads ${placesOf(unread)}: those ${noun}s are out.`);
  if (f.recorded > 0) say.push(`${f.recorded === f.places ? 'Every place' : plural(f.recorded, 'place')} of it is written into the competition's table at season end (UpdateTable).`);
  if (has('dead')) say.push(f.inRows.length === 0 && f.fills.length === 0 ? 'Nothing enters it.' : 'Nothing leaves it.');
  return say.join(' ');
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function describePlayed(ctx: Context, f: Facts, jobs: readonly Job[]): string {
  const { model } = ctx;
  const noun = nounOf(model, f.comp);
  const say: string[] = [];
  if (f.kind === 'tie') {
    say.push(`A tie of two, ${tieLegs(model, f.node) === 2 ? 'over two legs' : 'one game'}.`);
  } else if (f.kind === 'table') {
    const games = toInt(setting(model, f.node.id, 'num_games'));
    const limited = toInt(setting(model, f.node.id, 'num_limited_games'));
    const how = !Number.isNaN(limited) ? `${limited} games each` : Number.isNaN(games) ? 'with no num_games row, so how its fixture list is made is not known' : games === 1 ? 'every pair once' : games === 2 ? 'every pair twice' : `every pair ${games} times`;
    say.push(`A table of ${f.places}, ${how}.`);
  } else if (f.kind === 'friendly') {
    say.push(`Friendly games for ${plural(f.places, noun)}.`);
  } else {
    say.push(`${plural(f.places, 'place')} in a stage CompForge has no reading for.`);
  }
  if (jobs.includes('invited')) say.push('Nothing in the files fills it: the game picks who plays.');
  const placeIn = f.inRows.filter((row) => toInt(row[1]) >= 1);
  if (placeIn.length > 0) say.push(`Takes ${sourceWords(ctx, placeIn, noun)}.`);
  if (jobs.includes('entry')) say.push(`Receives ${fillWords(f.fills, noun, f.comp?.id)} when the season starts.`);
  if (jobs.includes('drawTarget')) say.push(drawnInWords(ctx, f, noun));
  if (jobs.includes('special')) say.push(...ruleSentences(model, f.node.id));
  if (jobs.includes('dead')) say.push('Nothing enters it.');
  return say.join(' ');
}

function analyzeGroup(ctx: Context, node: CompNode): GroupAnalysis {
  const { model } = ctx;
  const f = factsOf(ctx, node);
  const jobs = new Set<Job>();
  let target: number | null = null;
  let sentence: string;

  if (f.kind === 'section') {
    jobs.add('section');
    if (f.ruled) jobs.add('special');
    const groups = node.children.filter((child) => model.nodes.get(child)?.level === LEVEL.GROUP).length;
    sentence = [`Holds ${plural(groups, 'group')} and no ${nounOf(model, f.comp)}s of its own.`, ...ruleSentences(model, node.id)].join(' ');
  } else if (f.kind === 'pot') {
    target = copiesInto(f);
    const enters = f.inRows.length > 0 || f.fills.length > 0;
    const leaves = f.outRows.length > 0;
    if (f.fills.length > 0) jobs.add('entry');
    if (f.collects) jobs.add('collector');
    else if (f.sort.length > 0) jobs.add('sorter');
    if (f.ruled) jobs.add('special');
    if (f.drawsIn.length > 0) jobs.add('drawTarget');
    if (splitSource(ctx, f) !== null) jobs.add('splitter');
    if (f.drawsOut.length > 0 || (f.shuffled && f.placeOut.length > 0 && f.sort.length === 0 && !f.collects)) jobs.add('drawPot');
    if (target !== null) jobs.add('passThrough');
    // Nothing enters, or nothing leaves and nothing says why: no rule key, no place read at season end.
    if (!enters || (!leaves && f.recorded === 0 && !f.ruled)) jobs.add('dead');
    if (jobs.size === 0) jobs.add('relay');
    const ordered = POT_ORDER.filter((job) => jobs.has(job));
    sentence = describePot(ctx, f, ordered, target);
    return { id: node.id, path: nodePath(model, node.id), kind: f.kind, places: f.places, jobs: ordered, sentence, copiesInto: target };
  } else {
    jobs.add('played');
    const invited = f.comp !== undefined && isInvited(model, f.comp);
    if (invited) jobs.add('invited');
    if (f.fills.length > 0) jobs.add('entry');
    if (f.drawsIn.length > 0) jobs.add('drawTarget');
    if (hasRuleKey(model, node.id)) jobs.add('special');
    if (!invited && f.places > 0 && f.inRows.length === 0 && f.fills.length === 0) jobs.add('dead');
    sentence = describePlayed(ctx, f, [...jobs]);
  }
  const order = f.kind === 'section' ? (['section', 'special'] as const) : PLAYED_ORDER;
  return { id: node.id, path: nodePath(model, node.id), kind: f.kind, places: f.places, jobs: order.filter((job) => jobs.has(job)), sentence, copiesInto: target };
}

// ---------------------------------------------------------------------------
// stages
// ---------------------------------------------------------------------------

const SETUP_ORDER: readonly Job[] = ['dead', 'passThrough', 'collector', 'special', 'entry', 'splitter', 'sorter', 'drawTarget', 'drawPot', 'relay'];
const PLAYED_STAGE_ORDER: readonly Job[] = ['played', 'invited', 'entry', 'drawTarget', 'special', 'section', 'dead'];

/** Every group under a stage or a pre-season tournament in tree order, a section before its groups. */
function groupsUnder(model: Model, parent: CompNode): CompNode[] {
  const out: CompNode[] = [];
  const walk = (id: number, depth: number): void => {
    const node = model.nodes.get(id);
    if (!node || node.level !== LEVEL.GROUP || depth > 8) return;
    out.push(node);
    for (const child of node.children) walk(child, depth + 1);
  };
  for (const child of parent.children) walk(child, 0);
  return out;
}

const sizesOf = (groups: readonly GroupAnalysis[]): string => {
  const sizes = [...new Set(groups.map((g) => g.places))].sort((a, b) => a - b);
  return sizes.length === 1 ? `of ${sizes[0]}` : `of ${sizes[0]} to ${sizes[sizes.length - 1]}`;
};

/** `Each is`, `One is`, `3 are`: how many of a stage's pots a clause is about. */
const howMany = (n: number, total: number, one: string, many: string): string =>
  n === total ? `Each ${one}` : n === 1 ? `One ${one}` : `${n} ${many}`;

function describeSetupStage(ctx: Context, stage: CompNode, groups: readonly GroupAnalysis[]): string {
  const { model } = ctx;
  const noun = nounOf(model, compOf(model, stage.id));
  const rules = ruleSentences(model, stage.id);
  if (groups.length === 0) {
    return ['Holds no group: nothing enters it and nothing leaves it.', ...rules, rules.length === 0 ? 'What an empty stage does in the game is not known.' : ''].filter(Boolean).join(' ');
  }
  const pots = groups.filter((g) => g.kind === 'pot');
  // One pot: the stage is that pot, and the pot's own sentence already names the stage's keys.
  if (pots.length === 1 && groups.length === 1) return pots[0]!.sentence;
  const of = (job: Job): GroupAnalysis[] => pots.filter((g) => g.jobs.includes(job));
  const n = (job: Job): number => of(job).length;
  const all = pots.length;
  const head = `${plural(all, 'pot')} ${sizesOf(pots)}`;

  if (n('passThrough') === all) {
    const targetStages = new Set(pots.map((g) => stageOfGroup(model, g.copiesInto!)?.id ?? -1));
    const into = targetStages.size === 1 && !targetStages.has(-1) ? `a group of {obj:${[...targetStages][0]}}` : 'one group';
    return `${head}. ${n('drawTarget') === all ? `Each has its ${noun}s drawn into it and copies them` : `Each copies its ${noun}s`} 1:1 into ${into}. Nothing else happens here.`;
  }
  const say: string[] = [`${head}, ${plural(pots.reduce((sum, g) => sum + g.places, 0), 'place')}.`];
  if (n('entry') > 0) {
    const fills = of('entry').flatMap((g) => factsOf(ctx, model.nodes.get(g.id)!).fills);
    say.push(`${howMany(n('entry'), all, 'is an entry pool', 'are entry pools')}: ${fillWords(fills, noun, compOf(model, stage.id)?.id)}.`);
  }
  if (n('collector') > 0) say.push(`${howMany(n('collector'), all, 'ranks', 'rank')} ${noun}s that come from several groups by what they did there.`);
  if (n('splitter') > 0) {
    const sources = new Set(of('splitter').map((g) => splitSource(ctx, factsOf(ctx, model.nodes.get(g.id)!))!));
    say.push(`${howMany(n('splitter'), all, 'takes', 'take')} some of the places of ${joinAnd([...sources].slice(0, 3).map((id) => `{obj:${id}}`))}${sources.size > 3 ? ` and ${sources.size - 3} more` : ''}.`);
  }
  if (n('sorter') > 0) {
    const sorts = of('sorter').map((g) => factsOf(ctx, model.nodes.get(g.id)!).sort);
    const keys = new Set(sorts.map((sort) => sort.join(', ')));
    say.push(`${howMany(n('sorter'), all, 'is', 'are')} put in order by ${keys.size === 1 ? sortWords(sorts[0]!) : [...keys].join(' or ')}.`);
  }
  if (n('drawTarget') > 0) say.push(`${howMany(n('drawTarget'), all, 'has', 'have')} ${noun}s drawn into ${n('drawTarget') === 1 || n('drawTarget') === all ? 'it' : 'them'}.`);
  if (n('drawPot') > 0) {
    const made = `A draw is made from ${n('drawPot') === all ? 'each' : n('drawPot') === 1 ? 'one of them' : `${n('drawPot')} of them`}${setting(model, stage.id, 'advance_randomdraw') === '1' ? ' (advance_randomdraw)' : ''}`;
    // A draw of order only: the pot gives all its clubs to one group.
    const orders = of('drawPot').map((g) => orderDrawInto(factsOf(ctx, model.nodes.get(g.id)!))).filter((id): id is number => id !== null);
    if (orders.length === n('drawPot')) {
      const kinds = new Set(orders.map((id) => { const node = model.nodes.get(id); return node ? factsOf(ctx, node).kind : 'unknown'; }));
      const stages = new Set(orders.map((id) => stageOfGroup(model, id)?.id ?? -1));
      const sizes = new Set(of('drawPot').map((g) => factsOf(ctx, model.nodes.get(g.id)!).drawsOut.length));
      const ties = kinds.size === 1 && kinds.has('tie');
      const one = `one ${ties ? 'tie' : 'group'}${stages.size === 1 && !stages.has(-1) ? ` of {obj:${[...stages][0]}}` : ''}`;
      say.push(`${made}, but ${n('drawPot') === 1 ? 'it' : 'each'} gives ${sizes.size === 1 ? allOfIts([...sizes][0]!, noun) : `all its ${noun}s`} to ${one}: ${orderSettles(ties, true)}.`);
    } else {
      say.push(`${made}.${orders.length > 0 ? ` ${orders.length === 1 ? 'One of those draws only settles' : `${orders.length} of those draws only settle`} places in one group.` : ''}`);
    }
  }
  if (n('passThrough') > 0) say.push(`${howMany(n('passThrough'), all, 'only copies its', 'only copy their')} ${noun}s 1:1 into one group.`);
  if (n('relay') > 0) say.push(`${howMany(n('relay'), all, 'deals its', 'deal their')} ${noun}s on by place.`);
  if (n('dead') > 0) say.push(`Nothing enters or nothing leaves ${n('dead') === all ? 'them' : plural(n('dead'), 'pot')}.`);
  say.push(...rules);
  return say.join(' ');
}

function describePlayedStage(ctx: Context, stage: CompNode, type: string, groups: readonly GroupAnalysis[]): string {
  const { model } = ctx;
  const noun = nounOf(model, compOf(model, stage.id));
  const held = groups.filter((g) => g.kind !== 'section');
  const tables = held.filter((g) => g.kind === 'table');
  const ties = held.filter((g) => g.kind === 'tie');
  const word = ties.length === held.length ? 'tie' : 'group';
  const say: string[] = [];
  if (held.length === 0) {
    say.push('Holds no group.');
  } else if (ties.length === held.length) {
    const legs = type === 'KO2LEGS' ? 'two legs' : 'one game';
    say.push(ties.length === 1 ? `One tie, ${legs}.` : `${ties.length} ties, ${legs} each.`);
  } else if (tables.length === held.length) {
    const first = model.nodes.get(tables[0]!.id)!;
    const games = toInt(setting(model, first.id, 'num_games'));
    const limited = toInt(setting(model, first.id, 'num_limited_games'));
    const how = !Number.isNaN(limited) ? `${limited} games each` : Number.isNaN(games) ? 'no num_games row' : games === 1 ? 'single round' : games === 2 ? 'every pair twice' : `every pair ${games} times`;
    say.push(tables.length === 1 ? `A table of ${tables[0]!.places}, ${how}.` : `${tables.length} groups ${sizesOf(tables)}, ${how}.`);
  } else {
    say.push(`${plural(held.length, 'group')}.`);
  }
  const sections = groups.length - held.length;
  if (sections > 0) say.push(`They sit in ${plural(sections, 'section')}.`);
  const filled = held.filter((g) => g.jobs.includes('entry'));
  if (filled.length > 0) say.push(`Receives ${fillWords(filled.flatMap((g) => factsOf(ctx, model.nodes.get(g.id)!).fills), noun, compOf(model, stage.id)?.id)} when the season starts.`);
  const targets = held.filter((g) => g.jobs.includes('drawTarget'));
  const drawn = targets.length;
  // A draw of order only: each group has all its drawn clubs from a pot that gives it nobody else.
  const orders = targets.map((g) => orderDrawFrom(ctx, factsOf(ctx, model.nodes.get(g.id)!))).filter((id): id is number => id !== null);
  if (drawn > 0 && orders.length === drawn && drawn === held.length) {
    const stages = new Set(orders.map((id) => stageOfGroup(model, id)?.id ?? -1));
    const where = stages.size === 1 && !stages.has(-1) ? ` of {obj:${[...stages][0]}}` : '';
    const each = held.length === 1 ? 'It takes' : `Each ${word} takes`;
    say.push(`${each} the ${noun}s of one pot${where}: ${word === 'tie' ? 'who meets whom is fixed, and ' : ''}${orderSettles(word === 'tie', false)}.`);
  } else if (drawn > 0) {
    say.push(drawn === held.length ? `Its ${noun}s are drawn into it.` : `${plural(drawn, word)} ${drawn === 1 ? 'has' : 'have'} ${noun}s drawn into ${drawn === 1 ? 'it' : 'them'}.`);
    if (orders.length > 0) say.push(`In ${orders.length === 1 ? 'one of them' : `${orders.length} of them`} the draw only settles the order.`);
  }
  if (held.some((g) => g.jobs.includes('invited'))) say.push('Nothing in the files fills it: the game picks who plays.');
  say.push(...ruleSentences(model, stage.id));
  for (const section of groups.filter((g) => g.kind === 'section' && g.jobs.includes('special')).slice(0, 1)) say.push(...ruleSentences(model, section.id));
  return say.join(' ');
}

function analyzeStage(ctx: Context, stage: CompNode): StageAnalysis {
  const { model } = ctx;
  const groups = groupsUnder(model, stage).map((node) => analyzeGroup(ctx, node));
  const ownType = stage.level === LEVEL.STAGE ? setting(model, stage.id, 'match_stagetype') : undefined;
  const type = ownType ?? (groups.some((g) => g.kind === 'table') ? 'TABLE' : groups.some((g) => g.kind === 'friendly') ? 'FRIENDLY' : '');
  const jobs = new Set<Job>(groups.flatMap((g) => g.jobs));
  if (hasRuleKey(model, stage.id)) jobs.add('special');
  if (type === 'SETUP') {
    if (groups.length === 0 && !jobs.has('special')) jobs.add('dead');
    // A stage is a pass-through only when every one of its pots is.
    if (!groups.every((g) => g.jobs.includes('passThrough'))) jobs.delete('passThrough');
    return { id: stage.id, path: nodePath(model, stage.id), type, jobs: SETUP_ORDER.filter((job) => jobs.has(job)), sentence: describeSetupStage(ctx, stage, groups), groups };
  }
  jobs.add('played');
  return { id: stage.id, path: nodePath(model, stage.id), type, jobs: PLAYED_STAGE_ORDER.filter((job) => jobs.has(job)), sentence: describePlayedStage(ctx, stage, type, groups), groups };
}


// ---------------------------------------------------------------------------
// competitions
// ---------------------------------------------------------------------------

function analyzeWith(ctx: Context, comp: CompNode): CompetitionAnalysis {
  const { model } = ctx;
  const stages: StageAnalysis[] = [];
  const children = comp.children.map((id) => model.nodes.get(id)).filter((n): n is CompNode => n !== undefined);
  for (const child of children) if (child.level === LEVEL.STAGE) stages.push(analyzeStage(ctx, child));
  // A pre-season tournament has its groups straight under it (CLAUDE.md §4.1): it stands for its own one stage.
  if (children.some((child) => child.level === LEVEL.GROUP)) stages.push(analyzeStage(ctx, comp));
  const groups = stages.flatMap((s) => s.groups);
  return {
    id: comp.id,
    path: nodePath(model, comp.id),
    stages,
    setupStages: stages.filter((s) => s.type === 'SETUP').length,
    passThroughs: groups.filter((g) => g.jobs.includes('passThrough')).length,
    dead: groups.filter((g) => g.jobs.includes('dead')).length + stages.filter((s) => s.groups.length === 0 && s.jobs.includes('dead')).length,
  };
}

/** What every stage and group of one competition is for. */
export function analyzeCompetition(model: Model, compId: number): CompetitionAnalysis {
  const comp = model.nodes.get(compId);
  if (!comp || (comp.level !== LEVEL.COMP && comp.level !== LEVEL.SPECIAL)) throw new Error(`analyzeCompetition: object ${compId} is not a competition`);
  return analyzeWith(contextOf(model), comp);
}

/** Every competition and pre-season tournament of the model, in tree order. */
export function analyzeStructure(model: Model): CompetitionAnalysis[] {
  const ctx = contextOf(model);
  return model.nodeList
    .filter((n) => model.nodes.get(n.id) === n && (n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL))
    .map((comp) => analyzeWith(ctx, comp));
}
