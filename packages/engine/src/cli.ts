/**
 * The command line (CLAUDE.md §6):
 *
 *   compforge validate <compdata-dir>
 *   compforge export <project> <out-dir>
 *   compforge simulate <project>
 *   compforge simplify <project> [<competition>]
 *   compforge world show | match | decide <club> <team>
 *
 * `runCli` takes the arguments and returns the exit code, so the tests can call it
 * directly. Nothing here ever writes into a source folder (CLAUDE.md §0.2).
 */
import { leagueIdProblem } from './db.ts';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  changedTables, checkFormat, countIssues, countMatches, CRESTS_DIR, CRESTS_FILE, dbNames, DEFAULT_LIMITS, describeFormatCheck, describeKitsWaiting,
  diffFiles, EQUIVALENCE_LABEL, EXPORT_DIRS, EXPORT_LIVE_EDITOR_LIMITS, exportCompdataFile, exportTableFile, formatCrestManifest,
  fcIndex, FILES, fmt, FORMAT_RUNS, formatCheckFound, formatKitManifest, formatLiveEditorLimits, isClubTable, KITS_DIR, KITS_FILE, LEVEL,
  limitLines, limitUses, LIVE_EDITOR_LIMITS_FILE, nodePath, parse, parseLimits, parseLiveEditorLimits, plainNames, plural, prepareExport, raisedLimits,
  renderText, resolvePath, setting, SIMPLIFY_REPLAYS, SIMPLIFY_RULE_LABEL, simplifyPlan,
  simulate, totalLinesChanged, validate, type ClubKitsReport, type CrestManifest, type Db, type FcIndex, type GameLimit, type Issue, type KitManifest, type Limits, type LimitUse, type Model, type Severity, type SimFinding,
  type SimSeason, type SimplifyPlan, type WorldClub, type WorldData,
} from './index.ts';
import {
  decideClub, encodeText, isEntryTable, isValidatorTable, isWorldTable, loadCompdataDir, loadDbDir, matchWorldFile, readWorld, WorldDbError, writeCompdataDir,
  writeTablesDir, type TextEncoding,
} from './node.ts';
import {
  applyDbOperations, applyOperations, formatStringsToAdd, parseProject, PROJECT_VERSION, projectCrests, projectKits, projectKitsReport, stringsToAdd, type AppliedOperation,
  type Project,
} from './project.ts';

export const VERSION = '0.1.0';
export const STRINGS_TO_ADD = 'strings_to_add.txt';

/** 0 fine, 1 errors found or export refused, 2 could not run, 3 export held until warnings are accepted. */
export const EXIT = { OK: 0, ERRORS: 1, USAGE: 2, WARNINGS_HELD: 3 } as const;

export interface CliIo {
  out: (line: string) => void;
  err: (line: string) => void;
  cwd: string;
}

const HELP = `CompForge ${VERSION} - FC 27 compdata engine

Usage
  compforge validate <compdata-dir> [options]
  compforge export <project> <out-dir> [options]
  compforge simulate <project> [options]
  compforge simplify <project> [<competition>] [options]
  compforge world show | match | decide <club> <team-id|none|auto> [options]

  validate   Check a folder with the 11 compdata files against every rule, and say
             where it stands against FC 27's limits. A ${LIVE_EDITOR_LIMITS_FILE} in the
             folder is read as the limits Live Editor gives the game.
  export     Load a project, apply its changes to a copy, renumber, validate, dry-run
             it, and write the result to <out-dir>: the compdata files into its
             "${EXPORT_DIRS.compdata}" folder, the database tables the project changed into its
             "${EXPORT_DIRS.tables}" folder. The source files are never changed.
             Export automatically paints listed kits in "${KITS_DIR}" and writes available
             team badges in "${CRESTS_DIR}" using Python and Pillow.
             When the project passes one of FC 27's limits, ${LIVE_EDITOR_LIMITS_FILE} in
             its "${EXPORT_DIRS.compdata}" folder raises it: the game then needs Live Editor.
             <project> is a project .json file, or just a compdata folder.
  simulate   Dry-run whole seasons of what an export would write: every competition
             played, clubs moved up and down, and a list of what that caught.
             Approximate: it is not FC's engine. Nothing is written. Needs the database.
  simplify   What could be taken out of a competition with nothing changing: a pot
             that only copies its clubs 1:1 into another group, and the setup stage
             such pots leave empty. Without <competition>: every competition that has
             a finding. With one (its place in the tree: C1991, UEFA/C223): each
             finding, why it is or is not taken out, and the check of before against
             after, part by part. Nothing is written: the app's Simplify button puts
             a "simplify" operation into the project.
  world      The real world next to the game: data/world.db, which the scraper fills
             (npm run scraper).
               show    what is in it, and which of its clubs are in the game
               match   look every club up in the game's teams and write what was found
               decide  say which club of the game a real club is (a team id), that it
                       is not in the game (none), or take that back (auto)

Options
  --db <dir>          FET database exports (teams, leagues, LanguageStrings...).
                      Default: a "db" folder next to the compdata folder, if there is one.
  --no-db             Skip the name, league and team checks.
  --clubs             validate: also read the tables a club has rows in (squads,
                      players, kits, tactics) and check them. export and simulate
                      read them by themselves when the project makes clubs.
  --limits <file>     Hard limits, FC 27's own. Default: limits.json in the current folder,
                      else built in.
  --all               Show every issue (default: the first 15 of each kind).
  --json              Print the result as JSON.
  --accept-warnings   export: write even though there are warnings, or the dry run
                      found something.
  --overwrite         export: replace the files of an export already in <out-dir>.
  --seed <n>          simulate: the seed of the random numbers. Default 1.
  --seasons <n>       simulate: how many seasons in a row, 1 to 20. Default 2.
  --format <path>     simulate: play one competition many times over instead, each time
                      with other draws and results, and count how often two clubs of
                      one group meet again straight after the groups and how often a
                      place stays empty. <path> is the competition's place in the tree,
                      as in the app's address: UEFA/ENGL/C203, C1991.
  --runs <n>          simulate --format: how many times, 1 to 5,000. Default ${FORMAT_RUNS}.
  --replays <n>       simplify <competition>: the check also plays the competition this
                      many times before and after with the same seeds, 0 to 200.
                      Default ${SIMPLIFY_REPLAYS}. It needs the database.
  --world <file>      world: the world database. Default: data/world.db in the current
                      folder. Its --db default is reference/db in the current folder.

Exit codes
  0 fine   1 errors (nothing exported; or simulate found a problem; or a run of
  --format found something to fix)   2 could not run
  3 export held: warnings, or what the dry run found, need --accept-warnings`;

class UsageError extends Error {}

const VALUE_FLAGS = new Set(['--db', '--limits', '--seed', '--seasons', '--world', '--format', '--runs', '--replays']);
const BOOL_FLAGS = new Set(['--no-db', '--clubs', '--all', '--json', '--accept-warnings', '--overwrite', '--help', '-h', '--version']);

interface Args {
  positional: string[];
  values: Map<string, string>;
  flags: Set<string>;
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { positional: [], values: new Map(), flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (VALUE_FLAGS.has(a)) {
      const value = argv[++i];
      if (value === undefined) throw new UsageError(`${a} needs a value`);
      args.values.set(a, value);
    } else if (BOOL_FLAGS.has(a)) args.flags.add(a);
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else args.positional.push(a);
  }
  return args;
}

const isDir = (p: string): boolean => existsSync(p) && statSync(p).isDirectory();

function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => {
    const real = existsSync(p) ? realpathSync.native(p) : path.resolve(p);
    return process.platform === 'win32' ? real.toLowerCase() : real;
  };
  return norm(a) === norm(b);
}

function show(io: CliIo, p: string): string {
  const rel = path.relative(io.cwd, p);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
}

interface DbChoice {
  db?: Db;
  dir?: string;
  /** How each table's file was decoded, so a table that is written goes out the same way. */
  encodings?: Map<string, TextEncoding>;
  note: string;
}

/**
 * `withClubs`: the project makes clubs (CLAUDE.md §4B), so the tables a club has rows in are
 * read too: squads, players, kits, tactics, about 12 MB. They are left on disk otherwise.
 */
function chooseDb(args: Args, compdataDir: string, fromProject: string | undefined, io: CliIo, withClubs = false): DbChoice {
  if (args.flags.has('--no-db')) return { note: 'skipped (--no-db): name, league and team checks not run' };
  const given = args.values.get('--db');
  const explicit = given !== undefined ? path.resolve(io.cwd, given) : fromProject;
  if (explicit !== undefined) {
    if (!isDir(explicit)) throw new UsageError(`database folder not found: ${explicit}`);
    return describeDb(explicit, '', io, withClubs);
  }
  const sibling = path.join(path.dirname(compdataDir), 'db');
  if (isDir(sibling) && readdirSync(sibling).some((e) => /^(leagues|teams)\.txt$/i.test(e))) {
    return describeDb(sibling, ' (found next to the compdata folder)', io, withClubs);
  }
  return { note: 'none given (--db <dir>): name, league and team checks not run' };
}

function describeDb(dir: string, how: string, io: CliIo, withClubs: boolean): DbChoice {
  const { db, encodings } = loadDbDir(dir, (name) => isEntryTable(name) || (withClubs ? isWorldTable(name) || isClubTable(name) : isValidatorTable(name)));
  const parts = [
    db.strings ? `${fmt(db.strings.size)} strings` : 'no LanguageStrings',
    db.leagueIds ? plural(db.leagueIds.size, 'league') : 'no leagues.txt',
    db.teamIds ? plural(db.teamIds.size, 'team') : 'no teams.txt',
  ];
  const players = db.tables.get('players');
  if (withClubs) parts.push(players ? plural(players.rows.length, 'player') : 'no players.txt');
  return { db, dir, encodings, note: `${show(io, dir)}${how}: ${parts.join(', ')}` };
}

/** True when a project makes clubs or national teams, which takes the tables a club has rows in. */
const makesClubs = (project: Project): boolean => project.operations.some((op) => op.op === 'addClub' || op.op === 'addNationalTeam');

function chooseLimits(args: Args, io: CliIo): { limits: Limits; note?: string } {
  const given = args.values.get('--limits');
  const file = given !== undefined ? path.resolve(io.cwd, given) : path.join(io.cwd, 'limits.json');
  if (given === undefined && !existsSync(file)) return { limits: { ...DEFAULT_LIMITS } };
  if (!existsSync(file)) throw new UsageError(`limits file not found: ${file}`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`${show(io, file)} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { limits: parseLimits(json), note: show(io, file) };
}

/**
 * A LIVE_EDITOR_LIMITS.json that sits with the compdata files, read as the limits Live Editor
 * gives the game (limits.ts). None in the folder: nothing is raised.
 */
function readRaised(dir: string, io: CliIo): { raised?: Partial<Record<GameLimit, number>>; note?: string } {
  const entry = readdirSync(dir).find((f) => f.toLowerCase() === LIVE_EDITOR_LIMITS_FILE.toLowerCase());
  if (entry === undefined) return {};
  const file = path.join(dir, entry);
  try {
    const raised = parseLiveEditorLimits(JSON.parse(readFileSync(file, 'utf8')));
    return { raised, note: `${show(io, file)}: ${plural(Object.keys(raised).length, 'limit')}, read as the numbers Live Editor gives the game` };
  } catch (e) {
    throw new UsageError(`${show(io, file)} cannot be read: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Where a model stands against FC 27's limits, for the text output. */
function printLimits(io: CliIo, uses: readonly LimitUse[], raised?: Partial<Record<GameLimit, number>>): void {
  io.out("  FC 27's limits (Live Editor's names, FC 27's own numbers):");
  for (const line of limitLines(uses, raised)) io.out(`    ${line}`);
}

/** Where a model stands against FC 27's limits, for the JSON output. */
const limitsJson = (uses: readonly LimitUse[]): { key: string; count: number | null; limit: number | null; over: boolean; close: boolean; reading: string }[] =>
  uses.map((u) => ({ key: u.key, count: u.count, limit: u.own, over: u.over, close: u.close, reading: u.info.reading }));

function describeModel(model: Model): string {
  const files = FILES.filter((f) => !model.meta[f].missing).length;
  let comps = 0;
  let special = 0;
  for (const n of model.nodes.values()) {
    if (n.level === LEVEL.COMP) comps++;
    else if (n.level === LEVEL.SPECIAL) special++;
  }
  return `${plural(files, 'file')}, ${plural(model.nodes.size, 'object')}, ${plural(comps, 'competition')} + ${plural(special, 'pre-season tournament')}`;
}

const SEVERITY_LABEL: Record<Severity, string> = { error: 'ERROR', warn: 'WARN ', info: 'NOTE ' };

function summaryLine(issues: readonly Issue[]): string {
  const c = countIssues(issues);
  return `${plural(c.errors, 'error')}, ${plural(c.warnings, 'warning')}, ${plural(c.infos, 'note')}`;
}

function printIssues(io: CliIo, issues: readonly Issue[], all: boolean): void {
  const PER_KIND = 15;
  for (const sev of ['error', 'warn', 'info'] as const) {
    const ofSev = issues.filter((i) => i.sev === sev);
    for (const code of new Set(ofSev.map((i) => i.code))) {
      const ofKind = ofSev.filter((i) => i.code === code);
      const shown = all ? ofKind : ofKind.slice(0, PER_KIND);
      for (const i of shown) io.out(`  ${SEVERITY_LABEL[sev]}  ${`[${i.file}]`.padEnd(14)} ${i.msg}`);
      if (shown.length < ofKind.length) io.out(`         ... and ${fmt(ofKind.length - shown.length)} more like this (--all shows every one)`);
    }
  }
}

function cmdValidate(args: Args, io: CliIo): number {
  const dirArg = args.positional[1];
  if (dirArg === undefined || args.positional.length > 2) throw new UsageError('usage: compforge validate <compdata-dir>');
  const dir = path.resolve(io.cwd, dirArg);
  if (!isDir(dir)) throw new UsageError(`compdata folder not found: ${dir}`);

  const model = parse(loadCompdataDir(dir).files);
  const dbChoice = chooseDb(args, dir, undefined, io, args.flags.has('--clubs'));
  const { limits, note: limitsNote } = chooseLimits(args, io);
  const { raised, note: raisedNote } = readRaised(dir, io);
  const issues = validate(model, { db: dbChoice.db, limits, ...(raised ? { raised } : {}) });
  const counts = countIssues(issues);
  const uses = limitUses(model, limits);

  if (args.flags.has('--json')) {
    io.out(JSON.stringify({ command: 'validate', compdata: dir, db: dbChoice.dir ?? null, ...counts, issues, limits: limitsJson(uses), liveEditorLimits: raised ?? null }, null, 2));
  } else {
    io.out(`CompForge validate: ${show(io, dir)}`);
    io.out(`  ${describeModel(model)}`);
    io.out(`  Database: ${dbChoice.note}`);
    if (limitsNote !== undefined) io.out(`  Limits: ${limitsNote}`);
    if (raisedNote !== undefined) io.out(`  Live Editor: ${raisedNote}`);
    printLimits(io, uses, raised);
    io.out('');
    io.out(`  ${summaryLine(issues)}`);
    if (issues.length > 0) io.out('');
    printIssues(io, issues, args.flags.has('--all'));
  }
  return counts.errors > 0 ? EXIT.ERRORS : EXIT.OK;
}

function loadProject(projectPath: string): { project: Project; baseDir: string } {
  if (isDir(projectPath)) {
    return { project: { version: PROJECT_VERSION, compdata: projectPath, nameOverrides: {}, operations: [] }, baseDir: projectPath };
  }
  if (!existsSync(projectPath)) throw new UsageError(`project not found: ${projectPath}`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(projectPath, 'utf8'));
  } catch (e) {
    throw new UsageError(`${projectPath} is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    return { project: parseProject(json), baseDir: path.dirname(projectPath) };
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
}

/** Use the same local painter as the Export button. Wait for the PNGs even in JSON mode. */
function paintExport(target: string, projectDir: string, overwrite: boolean): string {
  const env = process.env;
  const tool = path.resolve(import.meta.dirname, '../../../tools/kits/kits.py');
  // Projects with reused team IDs can keep their own badge library beside project.json.
  const local = path.join(projectDir, 'kit-library');
  const library = env.COMPFORGE_KITS_LIBRARY || (existsSync(local) && statSync(local).isDirectory() ? local : null);
  const result = spawnSync(env.COMPFORGE_PYTHON || 'python', [
    '-X', 'utf8', tool,
    ...(env.COMPFORGE_KITS_SAMPLE ? ['--sample', env.COMPFORGE_KITS_SAMPLE] : []),
    ...(library ? ['--library', library] : []),
    'paint', target, ...(overwrite ? ['--again'] : []),
  ], { windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || 'The kit maker stopped unexpectedly.');
  return result.stdout.trim();
}

function cmdExport(args: Args, io: CliIo): number {
  const [, projectArg, outArg] = args.positional;
  if (projectArg === undefined || outArg === undefined || args.positional.length > 3) {
    throw new UsageError('usage: compforge export <project> <out-dir>');
  }
  const json = args.flags.has('--json');
  const { project, baseDir } = loadProject(path.resolve(io.cwd, projectArg));
  const srcDir = path.resolve(baseDir, project.compdata);
  const outDir = path.resolve(io.cwd, outArg);
  if (!isDir(srcDir)) throw new UsageError(`compdata folder not found: ${srcDir}`);

  const dbChoice = chooseDb(args, srcDir, project.db === undefined ? undefined : path.resolve(baseDir, project.db), io, makesClubs(project));
  // An export is sorted into two folders of its own (EXPORT_DIRS): the compdata files in one,
  // the database tables in the other. The names to add in FET stay at the top of <out-dir>.
  const compdataOut = path.join(outDir, EXPORT_DIRS.compdata);
  const tablesOut = path.join(outDir, EXPORT_DIRS.tables);
  // The originals are read-only: an export never lands in the folder it was read from,
  // and neither does one of its two folders.
  for (const dir of [outDir, compdataOut, tablesOut]) {
    if (samePath(dir, srcDir)) throw new UsageError(`refusing to export into the source folder ${show(io, srcDir)}: pick a new folder`);
    if (dbChoice.dir !== undefined && samePath(dir, dbChoice.dir)) throw new UsageError(`refusing to export into the database folder ${show(io, dbChoice.dir)}: pick a new folder`);
  }

  const { limits, note: limitsNote } = chooseLimits(args, io);
  const loaded = loadCompdataDir(srcDir);
  const model = parse(loaded.files);
  const sourceSummary = describeModel(model);

  // The project's own database: the one that was read, plus the rows the project writes
  // (CLAUDE.md §4B). The export is checked against it, and the tables it changed go out too.
  let db = dbChoice.db;
  let applied: AppliedOperation[];
  /** The kits the project's clubs have painted: the kit maker paints their textures from this list (CLAUDE.md §10). */
  let kits: KitManifest | null;
  /** The clubs with kits of their own that are not written: those slots keep the like-club's rows (KITS.md). */
  let kitsWaiting: ClubKitsReport[];
  /** The clubs the project makes: the kit maker writes their crests as the game names a club's badge (Samer, 8 Dec 2026). */
  let crests: CrestManifest | null;
  try {
    const dbSide = applyDbOperations(db, project.operations);
    db = dbSide.db;
    const done = new Map([...dbSide.applied, ...applyOperations(model, project.operations, { db })].map((a) => [a.op, a]));
    // One list, in the project's order.
    applied = project.operations.flatMap((op) => done.get(op) ?? []);
    // Their rows are in teamkits.txt by now: `addClub` wrote them from the same designs.
    kits = projectKits(project.operations);
    kitsWaiting = projectKitsReport(project.operations).filter((club) => club.waiting.length > 0);
    crests = projectCrests(project.operations);
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
  const tables = dbChoice.db && db ? changedTables(dbChoice.db, db) : [];
  const invalidLeague = leagueIdProblem(tables);
  if (invalidLeague) throw new UsageError(invalidLeague);
  const tableFiles = tables.map((t) => `${t.name}.txt`);

  const result = prepareExport(model, { db, limits, nameOverrides: project.nameOverrides });
  // FC 27's limits (Samer, 9 Dec 2026): one the project passes is raised in a LIVE_EDITOR_LIMITS.json of the export's own.
  const uses = limitUses(result.model, limits);
  const liveEditor = result.ok ? raisedLimits(uses) : null;
  // The dry run of what would be written (CLAUDE.md §0.4). It needs the database: who is in
  // which league is not in compdata. Samer: what it finds is shown and asked about, like a
  // warning. It does not refuse an export, because the simulator is approximate.
  const dryRun = result.ok && canSimulate(db) ? dryRunOf(result.model, db) : null;
  const dryRunHolds = dryRun !== null && dryRun.problems + dryRun.warnings > 0;
  const strings = stringsToAdd(db, project.nameOverrides);
  const lineDiff = result.files ? diffFiles(loaded.files, result.files) : null;
  const changedFiles = lineDiff ? FILES.filter((f) => lineDiff[f].added.length + lineDiff[f].removed.length > 0) : [];
  const linesAdded = lineDiff ? FILES.reduce((n, f) => n + lineDiff[f].added.length, 0) : 0;
  const linesRemoved = lineDiff ? FILES.reduce((n, f) => n + lineDiff[f].removed.length, 0) : 0;

  let exit: number = EXIT.OK;
  let outcome: string;
  let paintReport: string | null = null;
  let assetsReport: string | null = null;
  let written: string[] = [];
  const existing = [
    ...FILES.map(exportCompdataFile), ...(liveEditor === null ? [] : [EXPORT_LIVE_EDITOR_LIMITS]), ...tables.map((t) => exportTableFile(t.name)), STRINGS_TO_ADD,
    ...(kits === null ? [] : [KITS_FILE]), ...(crests === null ? [] : [CRESTS_FILE]),
  ].filter((name) => existsSync(path.join(outDir, name)));

  if (!result.ok || result.files === null) {
    exit = EXIT.ERRORS;
    outcome = `Export refused: ${plural(result.errors, 'error')} to fix first. Nothing was written.`;
  } else if ((result.warnings > 0 || dryRunHolds) && !args.flags.has('--accept-warnings')) {
    exit = EXIT.WARNINGS_HELD;
    const why = [
      result.warnings > 0 && plural(result.warnings, 'warning'),
      dryRunHolds && `the dry run found ${dryRunWords(dryRun!)}`,
    ].filter((part): part is string => typeof part === 'string');
    outcome = `Export held: ${why.join(', and ')}. Read them, then run again with --accept-warnings. Nothing was written.`;
  } else if (existing.length > 0 && !args.flags.has('--overwrite')) {
    exit = EXIT.USAGE;
    outcome = `Export stopped: ${show(io, outDir)} already has ${existing.join(', ')}. Pick an empty folder or pass --overwrite. Nothing was written.`;
  } else {
    const stringFile = formatStringsToAdd(strings);
    written = writeCompdataDir(compdataOut, result.files, loaded.encodings);
    const sorted = [`${plural(written.length, 'compdata file')} in ${EXPORT_DIRS.compdata}`];
    if (liveEditor !== null) {
      const target = path.join(outDir, EXPORT_LIVE_EDITOR_LIMITS);
      writeFileSync(target, encodeText(formatLiveEditorLimits(liveEditor), 'utf8'));
      written.push(target);
      sorted.push(`${LIVE_EDITOR_LIMITS_FILE} in ${EXPORT_DIRS.compdata}, which raises ${plural(uses.filter((u) => u.over).length, "of FC 27's limits", "of FC 27's limits")} for Live Editor`);
    }
    // No table changed, no folder for tables.
    if (tables.length > 0) {
      written.push(...writeTablesDir(tablesOut, tables, dbChoice.encodings));
      sorted.push(`${plural(tables.length, 'database table')} in ${EXPORT_DIRS.tables}`);
    }
    if (strings.length > 0) {
      const target = path.join(outDir, STRINGS_TO_ADD);
      writeFileSync(target, encodeText(stringFile, 'utf8'));
      written.push(target);
      sorted.push(STRINGS_TO_ADD);
    }
    if (kits !== null) {
      const target = path.join(outDir, KITS_FILE);
      writeFileSync(target, encodeText(formatKitManifest(kits), 'utf8'));
      written.push(target);
      sorted.push(KITS_FILE);
    }
    if (crests !== null) {
      const target = path.join(outDir, CRESTS_FILE);
      writeFileSync(target, encodeText(formatCrestManifest(crests), 'utf8'));
      written.push(target);
      sorted.push(CRESTS_FILE);
    }
    outcome = `Wrote ${plural(written.length, 'file')} to ${show(io, outDir)}: ${sorted.join(', ')}`;
    if (dbChoice.dir && db?.strings) {
      const tool = path.resolve(import.meta.dirname, '../../../tools/scraper/export_assets.py');
      const assets = spawnSync(process.env.COMPFORGE_PYTHON || 'python', [
        '-X', 'utf8', tool, outDir, '--db', dbChoice.dir, '--stdin', ...(args.flags.has('--overwrite') ? ['--again'] : []),
      ], { input: JSON.stringify(project.nameOverrides), encoding: 'utf8', windowsHide: true });
      if (assets.error || assets.status !== 0) {
        exit = EXIT.ERRORS;
        outcome = `Export incomplete. Could not finish competition names and logos. ${assets.error?.message ?? assets.stderr.trim()}`;
      } else if (assets.stdout.trim()) {
        assetsReport = assets.stdout.trim();
        for (const name of ['LanguageStrings1.txt', 'LanguageStrings2.txt', 'competition-assets.json']) {
          if (existsSync(path.join(outDir, name))) written.push(path.join(outDir, name));
        }
      }
    }
    if (exit === EXIT.OK && (kits || crests)) {
      // A reused folder may contain another project's manifest. Read only this export's lists.
      const target = kits && crests ? outDir : path.join(outDir, kits ? KITS_FILE : CRESTS_FILE);
      try {
        paintReport = paintExport(target, baseDir, args.flags.has('--overwrite'));
      } catch (error) {
        exit = EXIT.ERRORS;
        outcome = `Export incomplete. ${outcome}. Could not finish the PNG files. ${error instanceof Error ? error.message : String(error)}`;
      }
    }
  }

  if (json) {
    io.out(JSON.stringify({
      command: 'export', compdata: srcDir, out: outDir, db: dbChoice.dir ?? null,
      operations: applied.map((a) => a.text),
      renumbered: result.renumber.nodesRenumbered, refsChanged: result.renumber.refsChanged,
      linesAdded, linesRemoved, filesChanged: changedFiles,
      errors: result.errors, warnings: result.warnings, infos: result.infos, issues: result.issues,
      dryRun: dryRun === null ? null : { seasons: DRY_RUN_SEASONS, problems: dryRun.problems, warnings: dryRun.warnings, findings: dryRun.lines },
      stringsToAdd: strings.map(([id, text]) => ({ id, text })), tables: tableFiles,
      paintReport, assetsReport,
      kitsToPaint: kits === null ? 0 : kits.kits.length,
      crestsOf: crests === null ? 0 : crests.clubs.length,
      kitsNotWritten: kitsWaiting.map((club) => ({ team: club.team, name: club.name, kits: club.waiting })),
      limits: limitsJson(uses), liveEditorLimits: liveEditor,
      written, outcome, exit,
    }, null, 2));
    return exit;
  }

  io.out(`CompForge export: ${show(io, path.resolve(io.cwd, projectArg))} -> ${show(io, outDir)}`);
  io.out(`  Source: ${show(io, srcDir)} (read only, never changed): ${sourceSummary}`);
  io.out(`  Database: ${dbChoice.note}`);
  if (limitsNote !== undefined) io.out(`  Limits: ${limitsNote}`);
  if (applied.length > 0) {
    io.out(`  Changes: ${plural(applied.length, 'operation')}`);
    for (const a of applied) io.out(`    - ${a.text}`);
  }
  if (result.renumber.changed) {
    io.out(`  Renumbered ${plural(result.renumber.nodesRenumbered, 'object')}: ${plural(totalLinesChanged(result.renumber), 'line')} rewritten in ${plural(Object.keys(result.renumber.linesChanged).length, 'file')}`);
  }
  if (lineDiff) {
    io.out(changedFiles.length === 0
      ? '  Result: byte-for-byte the same lines as the source'
      : `  Result: +${fmt(linesAdded)} / -${fmt(linesRemoved)} lines against the source, in ${changedFiles.join(', ')}`);
  }
  printLimits(io, uses);
  io.out('');
  io.out(`  ${summaryLine(result.issues)}`);
  if (result.issues.length > 0) io.out('');
  printIssues(io, result.issues, args.flags.has('--all'));
  if (dryRun !== null) {
    io.out('');
    io.out(`  Dry run of ${plural(DRY_RUN_SEASONS, 'season')}: ${dryRunHolds ? dryRunWords(dryRun) : 'nothing to fix'}`);
    for (const line of dryRun.lines) io.out(`  ${SEVERITY_LABEL[line.sev]}  ${'[dry run]'.padEnd(14)} ${line.text}`);
  } else if (result.ok) {
    io.out('');
    io.out('  Dry run: skipped, because it needs the database (teams.txt and leagueteamlinks.txt)');
  }
  if (strings.length > 0) {
    io.out('');
    io.out(`  ${plural(strings.length, 'string')} to add in FET (${STRINGS_TO_ADD}; hashid 0): ${strings.map(([id]) => id).join(', ')}`);
  }
  if (tableFiles.length > 0) {
    io.out('');
    io.out(`  ${plural(tableFiles.length, 'database table')} to import in FET (folder ${EXPORT_DIRS.tables}), with the project's rows in ${tableFiles.length === 1 ? 'it' : 'them'}: ${tableFiles.join(', ')}`);
  }
  if (assetsReport) io.out(assetsReport);
  if (paintReport) io.out(paintReport);
  if (kitsWaiting.length > 0) {
    const count = kitsWaiting.reduce((n, club) => n + club.waiting.length, 0);
    io.out('');
    io.out(`  ${plural(count, 'kit')} of ${plural(kitsWaiting.length, 'club')} not written: a kit is written only when it has all its pieces (KITS.md), so ${count === 1 ? 'its slot keeps' : 'those slots keep'} the like-club's kit row.`);
    for (const club of kitsWaiting) io.out(`    - ${club.name} (${club.team}): ${describeKitsWaiting(club.waiting)}`);
  }
  io.out('');
  io.out(`  ${outcome}`);
  return exit;
}

/** How many seasons the dry run in front of an export plays: the second starts from what the first left (CLAUDE.md §8). */
const DRY_RUN_SEASONS = 2;

/** The simulator needs to know who is in which league and how strong a club is. */
function canSimulate(db: Db | undefined): db is Db {
  return db !== undefined && db.tables.has('teams') && db.tables.has('leagueteamlinks');
}

interface DryRun {
  problems: number;
  warnings: number;
  /** The problems and the warnings, with names put in. Notes are left to `compforge simulate`. */
  lines: { sev: 'error' | 'warn'; code: string; text: string }[];
}

function dryRunOf(model: Model, db: Db): DryRun {
  const sim = simulate(model, db, { seasons: DRY_RUN_SEASONS });
  const names = dbNames(model, db);
  const lines = sim.seasons.flatMap((season) => season.findings.flatMap((f) => (f.sev === 'info' ? [] : [{
    sev: f.sev, code: f.code, text: `${seasonName(season)}: ${renderText(f.msg, names)}`,
  }])));
  return { problems: lines.filter((l) => l.sev === 'error').length, warnings: lines.filter((l) => l.sev === 'warn').length, lines };
}

/** "2 problems and 1 warning". */
function dryRunWords(dryRun: DryRun): string {
  return [dryRun.problems > 0 && plural(dryRun.problems, 'problem'), dryRun.warnings > 0 && plural(dryRun.warnings, 'warning')]
    .filter((part): part is string => typeof part === 'string').join(' and ');
}

function wholeNumber(args: Args, flag: string, fallback: number, min: number, max: number): number {
  const given = args.values.get(flag);
  if (given === undefined) return fallback;
  const n = Number(given);
  if (!/^\d+$/.test(given) || n < min || n > max) throw new UsageError(`${flag} must be a whole number from ${fmt(min)} to ${fmt(max)}, got "${given}"`);
  return n;
}

/** "2026/27": the year a season starts in and the one it ends in. */
const seasonName = (season: SimSeason): string => `${season.year}/${String((season.year + 1) % 100).padStart(2, '0')}`;

function cmdSimulate(args: Args, io: CliIo): number {
  const [, projectArg] = args.positional;
  if (projectArg === undefined || args.positional.length > 2) throw new UsageError('usage: compforge simulate <project>');
  const { project, baseDir } = loadProject(path.resolve(io.cwd, projectArg));
  const srcDir = path.resolve(baseDir, project.compdata);
  if (!isDir(srcDir)) throw new UsageError(`compdata folder not found: ${srcDir}`);
  const seed = wholeNumber(args, '--seed', 1, 0, 2_147_483_647);
  const seasons = wholeNumber(args, '--seasons', 2, 1, 20);
  const format = args.values.get('--format');
  const runs = wholeNumber(args, '--runs', FORMAT_RUNS, 1, 5000);
  if (format === undefined && args.values.has('--runs')) throw new UsageError('--runs goes with --format <competition>');
  if (format !== undefined && args.values.has('--seasons')) throw new UsageError('--seasons does not go with --format: a format is played one season at a time');

  const dbChoice = chooseDb(args, srcDir, project.db === undefined ? undefined : path.resolve(baseDir, project.db), io, makesClubs(project));
  // Who is in which league and how strong a club is are in the database, not in compdata.
  if (!canSimulate(dbChoice.db)) {
    throw new UsageError('simulate needs the database (teams.txt and leagueteamlinks.txt): pass --db <dir>');
  }
  const { limits } = chooseLimits(args, io);
  const model = parse(loadCompdataDir(srcDir).files);
  let db: Db = dbChoice.db;
  let applied: AppliedOperation[];
  try {
    const dbSide = applyDbOperations(db, project.operations);
    db = dbSide.db ?? db;
    const done = new Map([...dbSide.applied, ...applyOperations(model, project.operations, { db })].map((a) => [a.op, a]));
    applied = project.operations.flatMap((op) => done.get(op) ?? []);
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
  // The season is played on exactly what an export would write: the renumbered copy.
  const prepared = prepareExport(model, { db, limits, nameOverrides: project.nameOverrides });
  const names = dbNames(prepared.model, db);

  if (format !== undefined) {
    // One competition, many times over (KNOCKOUT.md). Its path is read in what an export would write.
    const compId = resolvePath(prepared.model, format);
    const comp = compId === undefined ? undefined : prepared.model.nodes.get(compId);
    if (!comp || (comp.level !== LEVEL.COMP && comp.level !== LEVEL.SPECIAL)) {
      throw new UsageError(`--format: there is no competition at "${format}". Give its place in the tree, as in the app's address: UEFA/ENGL/C203, C1991`);
    }
    const check = checkFormat(prepared.model, db, comp.id, { runs, seed });
    const lines = describeFormatCheck(check).map((line) => renderText(line, names));
    const found = formatCheckFound(check);
    const formatExit = found ? EXIT.ERRORS : EXIT.OK;
    // The competition by the name the project or the game gives it, with its place in the tree.
    const nameKey = `TrophyName_Abbr15_${setting(prepared.model, comp.id, 'asset_id') ?? ''}`;
    const called = (project.nameOverrides[nameKey] ?? db.strings?.get(nameKey) ?? '').trim();
    const where = nodePath(prepared.model, comp.id);
    const title = called === '' ? where : `${called} (${where})`;
    if (args.flags.has('--json')) {
      io.out(JSON.stringify({
        command: 'simulate', format: where, name: called === '' ? null : called, compdata: srcDir, db: dbChoice.dir ?? null,
        operations: applied.map((a) => a.text),
        validator: { errors: prepared.errors, warnings: prepared.warnings, infos: prepared.infos },
        ...check,
        leftOut: check.leftOut === null ? null : renderText(check.leftOut, names),
        examples: check.examples.map((line) => renderText(line, names)),
        text: lines,
        exit: formatExit,
      }, null, 2));
      return formatExit;
    }
    io.out(`CompForge simulate: ${show(io, path.resolve(io.cwd, projectArg))}`);
    io.out(`  Source: ${show(io, srcDir)} (read only, never changed): ${describeModel(model)}`);
    io.out(`  Database: ${dbChoice.note}`);
    if (applied.length > 0) {
      io.out(`  Changes: ${plural(applied.length, 'operation')}`);
      for (const a of applied) io.out(`    - ${a.text}`);
    }
    io.out(`  Validator: ${summaryLine(prepared.issues)}${prepared.errors > 0 ? '. Fix the errors first: the runs below are of the data as it stands.' : ''}`);
    io.out(`  Format: ${title}, on its own and with the competitions its clubs come out of.`);
    io.out("  Approximate. This is not FC's engine: it checks how a format hangs together, not who wins.");
    io.out('');
    for (const line of lines) io.out(`    ${line}`);
    return formatExit;
  }

  const sim = simulate(prepared.model, db, { seed, seasons });
  const findings = sim.seasons.flatMap((s) => s.findings);
  const count = (sev: SimFinding['sev']): number => findings.filter((f) => f.sev === sev).length;
  const exit = count('error') > 0 ? EXIT.ERRORS : EXIT.OK;
  const tally = (season: SimSeason): { games: number; played: number; notRun: number; unfinished: number; notDue: number; moves: number } => {
    const statuses = [...season.comps.values()].map((c) => c.status);
    const of = (status: string): number => statuses.filter((s) => s === status).length;
    return { games: season.matches.length, played: of('played'), notRun: of('not-run'), unfinished: of('unfinished'), notDue: of('not-due'), moves: season.moves.length };
  };

  if (args.flags.has('--json')) {
    io.out(JSON.stringify({
      command: 'simulate', compdata: srcDir, db: dbChoice.dir ?? null, seed,
      operations: applied.map((a) => a.text),
      validator: { errors: prepared.errors, warnings: prepared.warnings, infos: prepared.infos },
      errors: count('error'), warnings: count('warn'), infos: count('info'),
      seasons: sim.seasons.map((season) => ({
        year: season.year, ...tally(season),
        findings: season.findings.map((f) => ({ sev: f.sev, code: f.code, text: renderText(f.msg, names) })),
      })),
      exit,
    }, null, 2));
    return exit;
  }

  io.out(`CompForge simulate: ${show(io, path.resolve(io.cwd, projectArg))}`);
  io.out(`  Source: ${show(io, srcDir)} (read only, never changed): ${describeModel(model)}`);
  io.out(`  Database: ${dbChoice.note}`);
  if (applied.length > 0) {
    io.out(`  Changes: ${plural(applied.length, 'operation')}`);
    for (const a of applied) io.out(`    - ${a.text}`);
  }
  io.out(`  Validator: ${summaryLine(prepared.issues)}${prepared.errors > 0 ? '. Fix the errors first: the dry run below is of the data as it stands.' : ''}`);
  io.out(`  Dry run: ${plural(seasons, 'season')}, seed ${seed}. What is not known about the game is left unplayed, and said.`);
  io.out("  Approximate. This is not FC's engine: it checks how a season hangs together, not who wins.");
  const all = args.flags.has('--all');
  for (const season of sim.seasons) {
    const t = tally(season);
    const rest = [
      t.unfinished > 0 && `${fmt(t.unfinished)} could not be finished`,
      `${fmt(t.notRun)} not played`,
      t.notDue > 0 && `${fmt(t.notDue)} not due this year`,
    ].filter((part): part is string => typeof part === 'string');
    io.out('');
    io.out(`  Season ${seasonName(season)}: ${plural(t.games, 'game')} in ${plural(t.played, 'competition')}; ${rest.join(', ')}; ${plural(t.moves, 'club')} ${t.moves === 1 ? 'changes' : 'change'} league`);
    for (const sev of ['error', 'warn', 'info'] as const) {
      const ofSev = season.findings.filter((f) => f.sev === sev);
      for (const code of new Set(ofSev.map((f) => f.code))) {
        const ofKind = ofSev.filter((f) => f.code === code);
        // The competitions that were left unplayed are a long list on stock: three are enough unless all are asked for.
        const shown = all ? ofKind : ofKind.slice(0, code === 'not-run' ? 3 : 15);
        for (const f of shown) io.out(`    ${SEVERITY_LABEL[sev]}  ${renderText(f.msg, names)}`);
        if (shown.length < ofKind.length) io.out(`           ... and ${fmt(ofKind.length - shown.length)} more like this (--all shows every one)`);
      }
    }
  }
  io.out('');
  io.out(`  ${plural(count('error'), 'error')}, ${plural(count('warn'), 'warning')}, ${plural(count('info'), 'note')} over ${plural(seasons, 'season')}`);
  return exit;
}

/** A message template with the tree address of every object it names put in: the command line names an object by where it is. */
const withPaths = (model: Model, template: string): string => template.replace(/\{obj:(-?\d+)\}/g, (_, id: string) => nodePath(model, Number(id)));

const CHECK_MARK = { ok: 'ok  ', skipped: '--  ', failed: 'FAIL' } as const;

/**
 * `compforge simplify` (SMART.md §2): what could be taken out of a competition with nothing
 * changing, why a finding is not offered, and the check part by part. It writes nothing: a
 * simplification is made by a `simplify` operation in the project, which the app writes.
 */
function cmdSimplify(args: Args, io: CliIo): number {
  const [, projectArg, compArg] = args.positional;
  if (projectArg === undefined || args.positional.length > 3) throw new UsageError('usage: compforge simplify <project> [<competition>]');
  const { project, baseDir } = loadProject(path.resolve(io.cwd, projectArg));
  const srcDir = path.resolve(baseDir, project.compdata);
  if (!isDir(srcDir)) throw new UsageError(`compdata folder not found: ${srcDir}`);
  const replays = wholeNumber(args, '--replays', SIMPLIFY_REPLAYS, 0, 200);
  if (compArg === undefined && args.values.has('--replays')) throw new UsageError('--replays goes with a competition: compforge simplify <project> <competition>');

  const dbChoice = chooseDb(args, srcDir, project.db === undefined ? undefined : path.resolve(baseDir, project.db), io, makesClubs(project));
  const { limits } = chooseLimits(args, io);
  const model = parse(loadCompdataDir(srcDir).files);
  let db = dbChoice.db;
  let applied: AppliedOperation[];
  try {
    const dbSide = applyDbOperations(db, project.operations);
    db = dbSide.db;
    const done = new Map([...dbSide.applied, ...applyOperations(model, project.operations, { db })].map((a) => [a.op, a]));
    applied = project.operations.flatMap((op) => done.get(op) ?? []);
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
  // Looked at as an export would write it: an address names the same object there as in the app.
  const prepared = prepareExport(model, { db, limits, nameOverrides: project.nameOverrides });
  const m = prepared.model;
  const names = db ? dbNames(m, db) : plainNames(m);
  const say = (template: string): string => renderText(withPaths(m, template), names);
  const title = (compId: number): string => {
    const nameKey = `TrophyName_Abbr15_${setting(m, compId, 'asset_id') ?? ''}`;
    const called = (project.nameOverrides[nameKey] ?? db?.strings?.get(nameKey) ?? '').trim();
    const where = nodePath(m, compId);
    return called === '' ? where : `${called} (${where})`;
  };
  const shown = (plan: SimplifyPlan): Record<string, unknown> => ({
    competition: plan.competition,
    candidates: plan.candidates.map((c) => ({ ...c, text: say(c.text), proof: c.proof.map(say), reasons: c.reasons.map(say) })),
    effect: plan.effect,
    check: plan.check && { equivalent: plan.check.equivalent, checks: plan.check.checks.map((k) => ({ ...k, text: say(k.text), differences: k.differences.map(say) })) },
    operation: plan.effect ? { op: 'simplify', competition: plan.competition, removes: plan.effect.objects } : null,
  });
  const head = (): void => {
    io.out(`CompForge simplify: ${show(io, path.resolve(io.cwd, projectArg))}`);
    io.out(`  Source: ${show(io, srcDir)} (read only, never changed): ${describeModel(model)}`);
    io.out(`  Database: ${dbChoice.note}`);
    if (applied.length > 0) {
      io.out(`  Changes: ${plural(applied.length, 'operation')}`);
      for (const a of applied) io.out(`    - ${a.text}`);
    }
    io.out('  Nothing is written. "Nothing changes" is by the dry run\'s reading of the files, not by a test in the game.');
    io.out('');
  };
  const effectWords = (plan: SimplifyPlan): string => {
    const e = plan.effect!;
    const files = FILES.flatMap((f) => (e.lines[f] ? [`${f} ${fmt(e.lines[f]!)}`] : []));
    return `${plural(e.objects.length, 'object')} and ${plural(e.total, 'line')} fewer (${files.join(', ')}), ${plural(e.retargeted, 'row')} of advancement.txt pointed at another group, `
      + `${plural(e.setupStages.before, 'setup stage')} before and ${fmt(e.setupStages.after)} after`;
  };

  if (compArg === undefined) {
    // Every competition that has a finding, a line each. The check is made without replays here.
    const plans = m.nodeList
      .filter((node) => m.nodes.get(node.id) === node && (node.level === LEVEL.COMP || node.level === LEVEL.SPECIAL))
      .map((node) => ({ id: node.id, plan: simplifyPlan(m, node.id, { ...(db ? { db } : {}), nameOverrides: project.nameOverrides }) }))
      .filter(({ plan }) => plan.candidates.length > 0);
    if (args.flags.has('--json')) {
      io.out(JSON.stringify({ command: 'simplify', compdata: srcDir, db: dbChoice.dir ?? null, operations: applied.map((a) => a.text), competitions: plans.map(({ plan }) => shown(plan)) }, null, 2));
      return EXIT.OK;
    }
    head();
    if (plans.length === 0) io.out('  No competition has a pot that only copies its clubs on, a dead group or stage, or two sorters in a row.');
    for (const { id, plan } of plans) {
      const kinds = plan.candidates.map((c) => `${SIMPLIFY_RULE_LABEL[c.rule].toLowerCase()} in ${c.stage}`).join(', ');
      io.out(plan.effect
        ? `  ${title(id)}: could be simplified, ${effectWords(plan)}. Found: ${kinds}.`
        : `  ${title(id)}: ${plural(plan.candidates.length, 'finding')}, shown only (${kinds}).`);
    }
    if (plans.length > 0) {
      io.out('');
      io.out('  For the reasons and the check: compforge simplify <project> <competition>');
    }
    return EXIT.OK;
  }

  const compId = resolvePath(m, compArg);
  const comp = compId === undefined ? undefined : m.nodes.get(compId);
  if (!comp || (comp.level !== LEVEL.COMP && comp.level !== LEVEL.SPECIAL)) {
    throw new UsageError(`there is no competition at "${compArg}". Give its place in the tree, as in the app's address: UEFA/ENGL/C203, C1991`);
  }
  // The project's local names go with it, so the check's validator says what the project's own says.
  const plan = simplifyPlan(m, comp.id, { ...(db ? { db } : {}), nameOverrides: project.nameOverrides, replays });
  if (args.flags.has('--json')) {
    io.out(JSON.stringify({ command: 'simplify', compdata: srcDir, db: dbChoice.dir ?? null, operations: applied.map((a) => a.text), name: title(comp.id), ...shown(plan) }, null, 2));
    return EXIT.OK;
  }
  head();
  io.out(`  ${title(comp.id)}`);
  if (plan.candidates.length === 0) {
    io.out('    Nothing to take out: no pot only copies its clubs on, nothing is dead, and no two sorters follow each other.');
    return EXIT.OK;
  }
  for (const c of plan.candidates) {
    io.out(`    ${SIMPLIFY_RULE_LABEL[c.rule]} in ${c.stage}: ${c.offered ? 'can be taken out' : 'shown only'}`);
    io.out(`      ${say(c.text)}`);
    for (const line of c.proof) io.out(`      ${say(line)}`);
    for (const line of c.reasons) io.out(`      Not taken out: ${say(line)}`);
  }
  if (plan.check) {
    io.out('');
    io.out(`    The check, before against after: ${plan.check.equivalent ? 'nothing changes' : 'REFUSED'}`);
    for (const k of plan.check.checks) {
      io.out(`      ${CHECK_MARK[k.skipped ? 'skipped' : k.ok ? 'ok' : 'failed']}  ${EQUIVALENCE_LABEL[k.what]}: ${say(k.text)}`);
      for (const difference of k.differences) io.out(`              - ${say(difference)}`);
    }
  }
  if (plan.effect) {
    io.out('');
    io.out(`    Taking it out: ${effectWords(plan)}.`);
    io.out('    As an operation of a project file (the app\'s Simplify button writes it):');
    io.out(`      ${JSON.stringify({ op: 'simplify', competition: plan.competition, removes: plan.effect.objects })}`);
  }
  return EXIT.OK;
}

/** The game's tables for the world commands: --db, else reference/db in the current folder. */
function worldGame(args: Args, io: CliIo, needed: boolean): { db: Db; fc: FcIndex; dir: string } | null {
  if (args.flags.has('--no-db')) {
    if (needed) throw new UsageError('this needs the database: leave --no-db out');
    return null;
  }
  const given = args.values.get('--db');
  const dir = path.resolve(io.cwd, given ?? path.join('reference', 'db'));
  if (!isDir(dir)) {
    if (given !== undefined || needed) throw new UsageError(`database folder not found: ${dir}${given === undefined ? ' (pass --db <dir>)' : ''}`);
    return null;
  }
  const { db } = loadDbDir(dir, isWorldTable);
  if (!db.tables.has('teams')) {
    if (given !== undefined || needed) throw new UsageError(`${show(io, dir)} has no teams.txt`);
    return null;
  }
  return { db, fc: fcIndex(db), dir };
}

const WORLD_KINDS: Record<string, string> = { league: 'league', cup: 'cup', supercup: 'super cup', playoff: 'play-off', other: 'other' };

function printWorld(io: CliIo, world: WorldData, fc: FcIndex | null, all: boolean): void {
  const counts = countMatches(world.clubs);
  io.out(`  ${plural(world.countries.length, 'country', 'countries')}, ${plural(world.competitions.length, 'competition')}, ${plural(world.clubs.length, 'club')}`);
  io.out(`  In the game: ${fmt(counts.matched)}   to review: ${fmt(counts.review)}   not in the game: ${fmt(counts.missing)}${counts.unmatched > 0 ? `   not looked up yet: ${fmt(counts.unmatched)} (compforge world match)` : ''}`);
  const team = (id: number | null): string => (id === null ? '' : `${id} ${fc?.byTeam.get(id)?.name ?? ''}`.trim());

  for (const country of world.countries) {
    io.out('');
    io.out(`  ${country.name} [${country.id}]${country.fcNationId === null ? '' : `: nation ${country.fcNationId} in the game`}`);
    for (const comp of world.competitions.filter((c) => c.countryId === country.id)) {
      const what = [WORLD_KINDS[comp.kind] ?? comp.kind, comp.tier === null ? null : `tier ${comp.tier}`, comp.women ? 'women' : null].filter((x) => x !== null).join(', ');
      const seasons = comp.seasons.map((s) => {
        const table = s.tables.reduce((n, t) => n + t.rows.length, 0);
        return `${s.label}: ${plural(s.clubs.length, 'club')}${table === 0 ? '' : s.finished ? ', final table' : ', table'}`;
      });
      io.out(`    ${comp.name} (${what}) [${comp.id}]: ${seasons.join('; ') || 'no season'}`);
    }
  }

  const line = (club: WorldClub): string => {
    const facts = [club.city, club.founded === null ? null : String(club.founded)].filter((x) => x !== null).join(', ');
    return `${club.name} [${club.id}]${facts === '' ? '' : ` (${facts})`}`;
  };
  const review = world.clubs.filter((c) => c.match?.status === 'review');
  if (review.length > 0) {
    io.out('');
    io.out(`  To review (${fmt(review.length)}): compforge world decide <club> <team-id | none>`);
    const shown = all ? review : review.slice(0, 15);
    for (const club of shown) {
      io.out(`    ${line(club)}`);
      for (const c of club.candidates.slice(0, 3)) io.out(`      ${team(c.teamId)}: ${c.why}`);
    }
    if (shown.length < review.length) io.out(`    ... and ${fmt(review.length - shown.length)} more (--all shows every one)`);
  }
  const matched = world.clubs.filter((c) => c.match?.status === 'auto' || c.match?.status === 'confirmed');
  if (matched.length > 0 && all) {
    io.out('');
    io.out(`  In the game (${fmt(matched.length)})`);
    for (const club of matched) io.out(`    ${line(club)} = ${team(club.match!.teamId)}${club.match!.status === 'confirmed' ? ' (confirmed)' : ''}`);
  }
  const missing = world.clubs.filter((c) => c.match?.status === 'none' || c.match?.status === 'rejected');
  if (missing.length > 0 && all) {
    io.out('');
    io.out(`  Not in the game (${fmt(missing.length)})`);
    for (const club of missing) io.out(`    ${line(club)}${club.match!.status === 'rejected' ? ' (said by hand)' : ''}`);
  }
}

function cmdWorld(args: Args, io: CliIo): number {
  const [, action, clubArg, teamArg] = args.positional;
  const file = path.resolve(io.cwd, args.values.get('--world') ?? path.join('data', 'world.db'));
  const usage = 'usage: compforge world show | match | decide <club> <team-id|none|auto>';
  try {
    if (action === 'show' && args.positional.length === 2) {
      const world = readWorld(file);
      if (args.flags.has('--json')) {
        io.out(JSON.stringify({ command: 'world show', world: file, ...countMatches(world.clubs), data: world }, null, 2));
        return EXIT.OK;
      }
      const game = worldGame(args, io, false);
      io.out(`CompForge world: ${show(io, file)}`);
      printWorld(io, world, game?.fc ?? null, args.flags.has('--all'));
      return EXIT.OK;
    }
    if (action === 'match' && args.positional.length === 2) {
      const game = worldGame(args, io, true)!;
      const { world, saved } = matchWorldFile(file, game.db);
      if (args.flags.has('--json')) {
        io.out(JSON.stringify({ command: 'world match', world: file, db: game.dir, written: saved, ...countMatches(world.clubs), data: world }, null, 2));
        return EXIT.OK;
      }
      io.out(`CompForge world match: ${show(io, file)}`);
      io.out(`  Game: ${show(io, game.dir)}: ${plural(game.fc.clubs.length, 'club')}`);
      io.out(`  ${saved.clubs + saved.countries === 0 ? 'Nothing new: the file already said the same.' : `Wrote ${plural(saved.clubs, 'club')}${saved.countries > 0 ? ` and ${plural(saved.countries, 'country', 'countries')}` : ''}.`} What was decided by hand is kept.`);
      printWorld(io, world, game.fc, args.flags.has('--all'));
      return EXIT.OK;
    }
    if (action === 'decide' && clubArg !== undefined && teamArg !== undefined && args.positional.length === 4) {
      const game = worldGame(args, io, true)!;
      let decision: number | null | 'auto';
      if (teamArg === 'none') decision = null;
      else if (teamArg === 'auto') decision = 'auto';
      else if (/^\d+$/.test(teamArg)) decision = Number(teamArg);
      else throw new UsageError(`"${teamArg}" is not a team id, "none" or "auto"`);
      if (typeof decision === 'number' && !game.fc.byTeam.has(decision)) {
        throw new UsageError(`no club with team id ${decision} in ${show(io, game.dir)}${game.db.teamIds?.has(decision) ? ' (that team is a national team)' : ''}`);
      }
      decideClub(file, clubArg, decision);
      // Looked up again at once: a club of the game that was confirmed for one club is no longer free for another.
      const { world } = matchWorldFile(file, game.db);
      const club = world.clubs.find((c) => c.id === clubArg)!;
      const now = club.match === null ? 'not looked up'
        : club.match.teamId === null ? (club.match.status === 'rejected' ? 'not in the game (said by hand)' : 'not in the game')
        : `${club.match.teamId} ${game.fc.byTeam.get(club.match.teamId)?.name ?? ''}`.trim() + ` (${club.match.status})`;
      if (args.flags.has('--json')) io.out(JSON.stringify({ command: 'world decide', world: file, club: club.id, match: club.match }, null, 2));
      else io.out(`${club.name} [${club.id}]: ${now}`);
      return EXIT.OK;
    }
  } catch (e) {
    if (e instanceof WorldDbError) throw new UsageError(e.message);
    throw e;
  }
  throw new UsageError(usage);
}

/** Run the CLI. Returns the exit code; never calls process.exit. */
export function runCli(argv: readonly string[], io: Partial<CliIo> = {}): number {
  const full: CliIo = {
    out: io.out ?? ((line) => console.log(line)),
    err: io.err ?? ((line) => console.error(line)),
    cwd: io.cwd ?? process.cwd(),
  };
  try {
    const args = parseArgs(argv);
    if (args.flags.has('--version')) {
      full.out(VERSION);
      return EXIT.OK;
    }
    const command = args.positional[0];
    if (args.flags.has('--help') || args.flags.has('-h') || command === undefined || command === 'help') {
      full.out(HELP);
      return command === undefined && !args.flags.has('--help') && !args.flags.has('-h') ? EXIT.USAGE : EXIT.OK;
    }
    if (command === 'validate') return cmdValidate(args, full);
    if (command === 'export') return cmdExport(args, full);
    if (command === 'simulate') return cmdSimulate(args, full);
    if (command === 'simplify') return cmdSimplify(args, full);
    if (command === 'world') return cmdWorld(args, full);
    throw new UsageError(`unknown command "${command}" (known: validate, export, simulate, simplify, world)`);
  } catch (e) {
    if (e instanceof UsageError) {
      full.err(`compforge: ${e.message}`);
      full.err('Run "compforge --help" for usage.');
      return EXIT.USAGE;
    }
    full.err(`compforge: unexpected failure: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    return EXIT.USAGE;
  }
}
