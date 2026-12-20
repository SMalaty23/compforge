/**
 * The validator (CLAUDE.md §5). Ported from `validate` in reference/compdata.js and
 * extended to the full rule list. It never changes the model and never throws on bad
 * data: whatever is wrong comes back as an issue.
 *
 * Severity follows §5: an error blocks export, a warning asks for confirmation, an
 * info is a note. Rules that need the FET database (names, leagues, teams) live in
 * validate-db.ts and run when a database is passed in; the rules about its tables
 * themselves (ids, rows per team, squads) live in validate-tables.ts. The rules about
 * getting clubs from a group stage into a knockout (KNOCKOUT.md) live in validate-knockout.ts.
 */
import {
  canonicalOrder, compOf, dfsOrder, indexes, isLiveNode, nodeLabel, setting, slotCount, subtreeIds,
  type CompNode, type Model,
} from './model.ts';
import { countWords, DEFAULT_LIMITS, limitFile, limitUses, type GameLimit, type Limits } from './limits.ts';
import {
  DATA_FILES, FILES, LEVEL, levelName, refColumns, refLabel, SETTING_KINDS, TASK_COL, TASKS,
  type DataFile, type FileName,
} from './schema.ts';
import { fmt, plural, toInt } from './util.ts';
import { validateDb, type DbLookup } from './validate-db.ts';
import { validateEntry } from './validate-entry.ts';
import { validateKnockout } from './validate-knockout.ts';
import { validatePlayers } from './validate-players.ts';
import { validateTables } from './validate-tables.ts';

export type Severity = 'error' | 'warn' | 'info';

export type IssueCode =
  // files
  | 'file.missing' | 'file.mixed-eol' | 'row.too-short'
  // structure
  | 'compobj.empty' | 'compobj.bad-row' | 'compobj.duplicate-id' | 'compobj.not-sequential'
  | 'compobj.parent-missing' | 'compobj.parent-loop' | 'compobj.stage-parent' | 'compobj.group-parent' | 'compobj.not-dfs'
  // references
  | 'ref.missing' | 'ref.setting-target' | 'ref.task-param' | 'ref.captured'
  // advancement, standings
  | 'adv.bad-number' | 'adv.slot-overflow' | 'adv.position-overflow' | 'adv.slot-filled-twice'
  | 'standings.not-contiguous'
  // competitions
  | 'compids.missing' | 'schedule.missing'
  // from a group stage into a knockout (validate-knockout.ts, KNOCKOUT.md)
  | 'ko.teams' | 'ko.collector-keep' | 'ko.no-stock-format' | 'ko.collector-size' | 'ko.wc-key' | 'ko.same-group' | 'ko.draw-unprotected'
  | 'ko.pot-sizes' | 'ko.rematch' | 'ko.out'
  // team entry: the season-start fill tasks (validate-entry.ts, ENTRY.md)
  | 'entry.target' | 'entry.slot' | 'entry.slot-twice' | 'entry.team-twice' | 'entry.table-short'
  | 'entry.nation' | 'entry.pool-short' | 'entry.fixed-mover' | 'entry.empty' | 'entry.dead'
  // limits
  | 'limit.league-size' | 'limit.stages' | 'limit.groups' | 'asset.reused' | 'asset.league'
  // FC 27's compdata limits (limits.ts, Live Editor's MAX_FCEDATA_*)
  | 'limit.game' | 'limit.game-raised' | 'limit.game-reading'
  // things nobody has classified yet
  | 'settings.unknown-key' | 'tasks.unknown-action'
  // database
  | 'name.missing' | 'league.missing' | 'league.empty' | 'league.clubs' | 'team.missing' | 'team.missing-special'
  // the tables of the database themselves
  | 'db.duplicate-id' | 'db.row-missing' | 'db.ref-missing' | 'squad.outside' | 'squad.twice' | 'squad.two-clubs'
  // the players themselves (validate-players.ts, PLAYERS.md)
  | 'player.attribute' | 'player.overall' | 'player.card';

export interface Issue {
  sev: Severity;
  /** Stable rule id. Group or filter on this, not on the message text. */
  code: IssueCode;
  /** The file the problem is in (`db` for a missing database row). */
  file: FileName | 'db';
  /** The compobj id to jump to, when there is one. */
  id: number | null;
  /** 1-based line in `file`, when the problem sits on one line. */
  line?: number;
  msg: string;
}

export interface ValidateOptions {
  /** Hard limits. Defaults to DEFAULT_LIMITS (64 teams per league, FC 27's compdata limits). */
  limits?: Limits;
  /**
   * The numbers of a LIVE_EDITOR_LIMITS.json that goes with the files, when there is one: with
   * Live Editor the game holds these in place of its own. Without it, a count over FC 27's own
   * number is read as one that an export raises.
   */
  raised?: Readonly<Partial<Record<GameLimit, number>>>;
  /** The FET database. Without it the name, league and team rules are skipped. */
  db?: DbLookup;
  /**
   * Local display-name overrides from the project file, keyed by string id
   * (`TrophyName_Abbr15_1336`). A competition whose string is missing from the
   * database but has an override is a warning instead of an error (CLAUDE.md §5).
   */
  nameOverrides?: ReadonlyMap<string, string> | Readonly<Record<string, string>>;
}

export type AddIssue = (sev: Severity, code: IssueCode, file: Issue['file'], id: number | null, msg: string, line?: number) => void;

/** Fewest columns a row of each file can have (CLAUDE.md §4). Extra columns are allowed and preserved. */
const MIN_COLUMNS: Readonly<Record<DataFile, number>> = {
  settings: 3, standings: 2, advancement: 4, schedule: 6, tasks: 7, initteams: 3, objectives: 3, weather: 9, compids: 1, activeteams: 1,
};

export function validate(model: Model, opts: ValidateOptions = {}): Issue[] {
  const issues: Issue[] = [];
  const add: AddIssue = (sev, code, file, id, msg, line) => {
    issues.push(line === undefined ? { sev, code, file, id, msg } : { sev, code, file, id, line, msg });
  };

  checkFiles(model, add);
  if (model.nodes.size === 0) {
    add('error', 'compobj.empty', 'compobj', null, 'compobj.txt has no objects, so nothing else can be checked');
    return issues;
  }
  checkStructure(model, add);
  checkReferences(model, add);
  checkAdvancement(model, add);
  checkStandings(model, add);
  checkCompetitions(model, add);
  validateKnockout(model, add);
  validateEntry(model, opts.db, add);
  checkLimits(model, add, opts.limits ?? DEFAULT_LIMITS);
  checkGameLimits(model, add, opts.limits ?? DEFAULT_LIMITS, opts.raised);
  checkCatalog(model, add);
  if (opts.db) {
    validateDb(model, opts.db, opts.nameOverrides, add);
    if (opts.db.tables) {
      validateTables(model, opts.db.tables, add);
      validatePlayers(opts.db.tables, add);
    }
  }
  return issues;
}

export interface IssueCounts {
  errors: number;
  warnings: number;
  infos: number;
}

export function countIssues(issues: readonly Issue[]): IssueCounts {
  const counts: IssueCounts = { errors: 0, warnings: 0, infos: 0 };
  for (const i of issues) {
    if (i.sev === 'error') counts.errors++;
    else if (i.sev === 'warn') counts.warnings++;
    else counts.infos++;
  }
  return counts;
}

// ---------------------------------------------------------------------------
// files
// ---------------------------------------------------------------------------

function checkFiles(model: Model, add: AddIssue): void {
  for (const f of FILES) {
    const meta = model.meta[f];
    if (meta.missing) add('error', 'file.missing', f, null, `${f}.txt is missing (a compdata set is 11 files)`);
    if (meta.mixedEol) {
      add('warn', 'file.mixed-eol', f, null,
        `${f}.txt mixes CRLF and LF line endings; it will be written with ${meta.eol === '\r\n' ? 'CRLF' : 'LF'} only`);
    }
  }
  for (const f of DATA_FILES) {
    const min = MIN_COLUMNS[f];
    model.rows[f].forEach((row, i) => {
      if (row.length >= min) return;
      const what = row.length === 1 && row[0] === '' ? 'is blank' : `has ${plural(row.length, 'column')}, expected ${min}`;
      add('error', 'row.too-short', f, null, `Line ${fmt(i + 1)} ${what}`, i + 1);
    });
  }
}

// ---------------------------------------------------------------------------
// structure
// ---------------------------------------------------------------------------

function checkStructure(model: Model, add: AddIssue): void {
  const firstLine = new Map<number, number>();
  let outOfSequence = 0;
  let firstOutOfSequence = -1;

  model.nodeList.forEach((n, i) => {
    const line = i + 1;
    if (Number.isNaN(n.id) || Number.isNaN(n.level) || Number.isNaN(n.parent)) {
      const text = (n.raw ?? []).join(',');
      add('error', 'compobj.bad-row', 'compobj', Number.isNaN(n.id) ? null : n.id,
        text === '' ? `Line ${fmt(line)} is blank` : `Line ${fmt(line)} is not a compobj row (id, level, short, long, parent): "${text}"`, line);
    }
    if (!Number.isNaN(n.id)) {
      const first = firstLine.get(n.id);
      if (first !== undefined) add('error', 'compobj.duplicate-id', 'compobj', n.id, `Duplicate id ${n.id} (lines ${fmt(first)} and ${fmt(line)})`, line);
      else firstLine.set(n.id, line);
    }
    if (n.id !== i) {
      outOfSequence++;
      if (firstOutOfSequence === -1) firstOutOfSequence = i;
    }
  });

  if (outOfSequence > 0) {
    const n = model.nodeList[firstOutOfSequence]!;
    const more = outOfSequence > 1 ? ` (and ${plural(outOfSequence - 1, 'more line')})` : '';
    add('error', 'compobj.not-sequential', 'compobj', Number.isNaN(n.id) ? null : n.id,
      `IDs are not 0..N-1 in order: line ${fmt(firstOutOfSequence + 1)} has id ${Number.isNaN(n.id) ? '(none)' : n.id}${more}. Export renumbers them.`,
      firstOutOfSequence + 1);
  }

  for (const n of model.nodeList) {
    if (!isLiveNode(model, n) || n.id === model.rootId || Number.isNaN(n.parent)) continue;
    const p = model.nodes.get(n.parent);
    if (!p) {
      add('error', 'compobj.parent-missing', 'compobj', n.id, `${nodeLabel(model, n.id)}: parent ${n.parent} doesn't exist`);
      continue;
    }
    if (n.level === LEVEL.GROUP && !(p.level === LEVEL.STAGE || p.level === LEVEL.GROUP || p.level === LEVEL.SPECIAL)) {
      add('error', 'compobj.group-parent', 'compobj', n.id, `Group ${nodeLabel(model, n.id)} sits under a ${levelName(p.level)}; it must be under a stage, a group or a pre-season tournament`);
    }
    if (n.level === LEVEL.STAGE && p.level !== LEVEL.COMP) {
      add('error', 'compobj.stage-parent', 'compobj', n.id, `Stage ${nodeLabel(model, n.id)} sits under a ${levelName(p.level)}; it must be under a competition`);
    }
  }

  const { detached } = canonicalOrder(model);
  for (const id of detached) {
    if (inParentLoop(model, model.nodes.get(id)!)) {
      add('error', 'compobj.parent-loop', 'compobj', id, `${model.nodes.get(id)!.short} (id ${id}) is in a parent loop and cannot be reached from the root`);
    }
  }

  if (detached.length === 0) {
    const fileOrder = model.nodeList.filter((n) => isLiveNode(model, n)).map((n) => n.id);
    const tree = dfsOrder(model);
    if (tree.some((id, i) => id !== fileOrder[i])) {
      add('warn', 'compobj.not-dfs', 'compobj', null, 'compobj.txt is not in tree order; export will renumber');
    }
  }
}

function inParentLoop(model: Model, start: CompNode): boolean {
  let cur: CompNode | undefined = start;
  for (let guard = 0; cur && guard < 256; guard++) {
    cur = model.nodes.get(cur.parent);
    if (cur === start) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// references
// ---------------------------------------------------------------------------

function checkReferences(model: Model, add: AddIssue): void {
  for (const f of DATA_FILES) {
    model.rows[f].forEach((row, i) => {
      if (row.length < MIN_COLUMNS[f]) return; // already reported as too short
      const line = i + 1;
      const owner = toInt(row[0]);
      const ownerId = model.nodes.has(owner) ? owner : null;
      for (const col of refColumns(f, row)) {
        const text = row[col] ?? '';
        const v = toInt(text);
        if (model.nodes.has(v)) continue;
        const isSettingValue = f === 'settings' && col === 2;
        const isTaskParam = f === 'tasks' && col > TASK_COL.target;
        const problem = Number.isNaN(v) ? `"${text}" is not an id` : `${text} doesn't exist in compobj`;
        if (isSettingValue) {
          add('error', 'ref.setting-target', f, ownerId, `Line ${fmt(line)}: ${row[1]} -> ${problem}`, line);
        } else if (isTaskParam) {
          add('error', 'ref.task-param', f, ownerId, `Line ${fmt(line)}: ${row[TASK_COL.action]} parameter ${col - TASK_COL.target} -> ${problem}`, line);
        } else {
          add('error', 'ref.missing', f, Number.isNaN(v) ? null : v, `Line ${fmt(line)}: ${refLabel(f, col, row)} ${problem}`, line);
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// advancement and standings
// ---------------------------------------------------------------------------

function checkAdvancement(model: Model, add: AddIssue): void {
  const filled = new Map<string, number>();
  model.rows.advancement.forEach((row, i) => {
    if (row.length < MIN_COLUMNS.advancement) return;
    const line = i + 1;
    const from = toInt(row[0]);
    const pos = toInt(row[1]);
    const to = toInt(row[2]);
    const slot = toInt(row[3]);
    if (Number.isNaN(pos) || Number.isNaN(slot)) {
      add('error', 'adv.bad-number', 'advancement', model.nodes.has(to) ? to : null, `Line ${fmt(line)}: position "${row[1]}" and slot "${row[3]}" must be numbers`, line);
      return;
    }
    const cap = slotCount(model, to);
    const fromCap = slotCount(model, from);
    if (cap > 0 && slot > cap) {
      add('error', 'adv.slot-overflow', 'advancement', to,
        `Line ${fmt(line)}: sends a team into slot ${slot} of ${nodeLabel(model, to)}, which only has ${plural(cap, 'slot')}`, line);
    }
    if (fromCap > 0 && pos > fromCap) {
      add('error', 'adv.position-overflow', 'advancement', from,
        `Line ${fmt(line)}: takes position ${pos} from ${nodeLabel(model, from)}, which only has ${plural(fromCap, 'team')}`, line);
    }
    if (slot > 0) {
      const key = `${to}:${slot}`;
      const earlier = filled.get(key);
      if (earlier !== undefined) {
        add('warn', 'adv.slot-filled-twice', 'advancement', model.nodes.has(to) ? to : null,
          `Slot ${slot} of ${nodeLabel(model, to)} is filled twice (lines ${fmt(earlier)} and ${fmt(line)})`, line);
      } else filled.set(key, line);
    }
  });
}

function checkStandings(model: Model, add: AddIssue): void {
  for (const [group, all] of indexes(model).standings) {
    const rows = all.filter((r) => r.length >= MIN_COLUMNS.standings); // short rows are reported on their own
    if (rows.some((r, i) => toInt(r[1]) !== i)) {
      add('warn', 'standings.not-contiguous', 'standings', model.nodes.has(group) ? group : null,
        `${nodeLabel(model, group)}: positions are not 0..${rows.length - 1} in order`);
    }
  }
}

// ---------------------------------------------------------------------------
// competitions
// ---------------------------------------------------------------------------

function checkCompetitions(model: Model, add: AddIssue): void {
  const idx = indexes(model);
  for (const n of model.nodes.values()) {
    if ((n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL) && !idx.compids.has(n.id)) {
      add('info', 'compids.missing', 'compids', n.id, `${n.short} is not listed in compids.txt`);
    }
  }
  for (const n of model.nodes.values()) {
    if (n.level !== LEVEL.STAGE) continue;
    const type = setting(model, n.id, 'match_stagetype');
    if (type === 'SETUP') continue;
    if (subtreeIds(model, n.id).some((id) => idx.schedule.has(id))) continue;
    add('warn', 'schedule.missing', 'schedule', n.id,
      `${nodeLabel(model, n.id)} (${type ?? 'no match_stagetype, so not a SETUP stage'}) has no schedule rows`);
  }
}

// ---------------------------------------------------------------------------
// limits
// ---------------------------------------------------------------------------

function checkLimits(model: Model, add: AddIssue, limits: Limits): void {
  const idx = indexes(model);

  if (limits.maxTeamsPerLeague !== null) {
    for (const [group, rows] of idx.standings) {
      if (rows.length <= limits.maxTeamsPerLeague) continue;
      const comp = compOf(model, group);
      // "League" = a competition whose comp_type is LEAGUE. Cup pots are bigger in stock (Carabao Cup: 70) and are fine.
      if (!comp || setting(model, comp.id, 'comp_type') !== 'LEAGUE') continue;
      add('error', 'limit.league-size', 'standings', group,
        `${nodeLabel(model, group)} has ${plural(rows.length, 'slot')}; a league holds at most ${limits.maxTeamsPerLeague} teams (activeteams.txt)`);
    }
  }
  for (const n of model.nodes.values()) {
    if (limits.maxStagesPerCompetition !== null && n.level === LEVEL.COMP) {
      const stages = n.children.filter((c) => model.nodes.get(c)?.level === LEVEL.STAGE).length;
      if (stages > limits.maxStagesPerCompetition) {
        add('error', 'limit.stages', 'compobj', n.id, `${n.short} has ${plural(stages, 'stage')}; the limit is ${limits.maxStagesPerCompetition}`);
      }
    }
    if (limits.maxGroupsPerStage !== null && n.level === LEVEL.STAGE) {
      const groups = n.children.filter((c) => model.nodes.get(c)?.level === LEVEL.GROUP).length;
      if (groups > limits.maxGroupsPerStage) {
        add('error', 'limit.groups', 'compobj', n.id, `${nodeLabel(model, n.id)} has ${plural(groups, 'group')}; the limit is ${limits.maxGroupsPerStage}`);
      }
    }
  }

  // An asset id names one competition: its short name, its trophy string and its league id.
  const byAsset = new Map<string, number[]>();
  for (const row of model.rows.settings) {
    if (row[1] !== 'asset_id') continue;
    const node = model.nodes.get(toInt(row[0]));
    if (!node || (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL)) continue;
    const list = byAsset.get(row[2] ?? '');
    // Apertura carries a second asset_id for the shared league (stock C85 and C152).
    if (node.level === LEVEL.COMP && setting(model, node.id, 'comp_type') === 'LEAGUE'
      && setting(model, node.id, 'league_type') !== 'APERTURA'
      && /^C\d+$/.test(node.short) && node.short !== 'C' + row[2]) {
      add('error', 'asset.league', 'settings', node.id,
        `${node.short} needs its own asset_id ${node.short.slice(1)}. Its settings say ${row[2]}.`);
    }
    if (list) list.push(node.id);
    else byAsset.set(row[2] ?? '', [node.id]);
  }
  for (const [asset, comps] of byAsset) {
    if (comps.length < 2) continue;
    add('error', 'asset.reused', 'settings', comps[1]!,
      `Asset id ${asset} is used by ${comps.length} competitions: ${comps.map((c) => `${nodeLabel(model, c)} (id ${c})`).join(', ')}`);
  }
}

/**
 * FC 27's compdata limits (limits.ts). Samer, 9 Dec 2026: a project over one is never held. Its
 * export raises the limit in LIVE_EDITOR_LIMITS.json, so a count over FC 27's own number is a
 * warning that the game needs Live Editor. A count by CompForge's own reading (STAGEADVANCE,
 * STADIUM) is a note and never holds anything. Close to a limit is said on the meters only.
 *
 * When the files come with a LIVE_EDITOR_LIMITS.json (`raised`), Live Editor gives the game its
 * numbers in place of FC 27's own. A count over such a number is an error: the game cannot hold
 * it even with Live Editor. That is Claude's reading of "never held": what CompForge writes always
 * raises a limit far enough, so only a file from elsewhere can fall short.
 */
function checkGameLimits(model: Model, add: AddIssue, limits: Limits, raised?: Readonly<Partial<Record<GameLimit, number>>>): void {
  for (const use of limitUses(model, limits)) {
    if (use.count === null || use.own === null) continue;
    const given = raised?.[use.limit];
    const held = given ?? use.own;
    const what = countWords(use);
    const file = limitFile(use.info);
    if (use.info.reading !== 'wiki') {
      if (use.count <= held) continue;
      add('info', 'limit.game-reading', file, null,
        `${capitalize(what)}; by CompForge's reading of what ${use.key} counts, FC 27 holds ${fmt(held)}${given !== undefined ? ' with LIVE_EDITOR_LIMITS.json' : ''}. Nobody knows what it counts, so nothing is held for it${given === undefined ? `, and an export raises it to ${fmt(use.raiseTo ?? held)} in LIVE_EDITOR_LIMITS.json all the same` : ''}.`);
      continue;
    }
    if (given !== undefined && use.count > given) {
      add('error', 'limit.game-raised', file, null,
        `${capitalize(what)}; LIVE_EDITOR_LIMITS.json raises ${use.key} to ${fmt(given)} only${given < use.own ? `, below FC 27's own ${fmt(use.own)}` : ''}, so the game cannot hold them even with Live Editor`);
      continue;
    }
    if (use.count <= use.own) continue;
    add('warn', 'limit.game', file, null, given !== undefined
      ? `${capitalize(what)}; FC 27 holds ${fmt(use.own)} (${use.key}). LIVE_EDITOR_LIMITS.json raises it to ${fmt(given)}, so the game needs Live Editor`
      : `${capitalize(what)}; FC 27 holds ${fmt(use.own)} (${use.key}). An export raises it to ${fmt(use.raiseTo ?? use.count)} in LIVE_EDITOR_LIMITS.json, so the game needs Live Editor`);
  }
}

/** A message's first words: a capital, unless they start with a file's name ("standings.txt has ..."). */
const capitalize = (s: string): string => (/^\S+\.txt\b/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));

// ---------------------------------------------------------------------------
// keys and actions nobody has classified
// ---------------------------------------------------------------------------

function checkCatalog(model: Model, add: AddIssue): void {
  const unknownKeys = new Map<string, { count: number; line: number }>();
  model.rows.settings.forEach((row, i) => {
    const key = row[1];
    if (key === undefined || SETTING_KINDS.has(key)) return;
    const seen = unknownKeys.get(key);
    if (seen) seen.count++;
    else unknownKeys.set(key, { count: 1, line: i + 1 });
  });
  for (const [key, { count, line }] of unknownKeys) {
    add('warn', 'settings.unknown-key', 'settings', null,
      `Unknown setting "${key}" (${plural(count, 'row')}, first on line ${fmt(line)}). It is kept exactly as it is, but nobody has said whether its value is a compobj id, so it is not remapped when ids change.`,
      line);
  }

  const unknownActions = new Map<string, { count: number; line: number }>();
  model.rows.tasks.forEach((row, i) => {
    const action = row[TASK_COL.action];
    if (action === undefined || TASKS[action]) return;
    const seen = unknownActions.get(action);
    if (seen) seen.count++;
    else unknownActions.set(action, { count: 1, line: i + 1 });
  });
  for (const [action, { count, line }] of unknownActions) {
    add('warn', 'tasks.unknown-action', 'tasks', null,
      `Unknown task "${action}" (${plural(count, 'row')}, first on line ${fmt(line)}). Its competition and target are remapped, its parameters are kept as they are because nobody has said whether they are ids.`,
      line);
  }
}
