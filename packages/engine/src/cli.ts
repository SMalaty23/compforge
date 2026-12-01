/**
 * The command line (CLAUDE.md §6):
 *
 *   compforge validate <compdata-dir>
 *   compforge export <project> <out-dir>
 *   compforge simulate <project>
 *
 * `runCli` takes the arguments and returns the exit code, so the tests can call it
 * directly. Nothing here ever writes into a source folder (CLAUDE.md §0.2).
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  changedTables, countIssues, dbNames, DEFAULT_LIMITS, diffFiles, FILES, fmt, LEVEL, parse, parseLimits, plural, prepareExport, renderText,
  simulate, totalLinesChanged, validate, type Db, type Issue, type Limits, type Model, type Severity, type SimFinding, type SimSeason,
} from './index.ts';
import { encodeText, isValidatorTable, loadCompdataDir, loadDbDir, writeCompdataDir, writeTablesDir, type TextEncoding } from './node.ts';
import {
  applyDbOperations, applyOperations, formatStringsToAdd, parseProject, PROJECT_VERSION, stringsToAdd, type AppliedOperation, type Project,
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

  validate   Check a folder with the 11 compdata files against every rule.
  export     Load a project, apply its changes to a copy, renumber, validate, dry-run
             it, and write the result to <out-dir>. The source files are never changed.
             <project> is a project .json file, or just a compdata folder.
  simulate   Dry-run whole seasons of what an export would write: every competition
             played, clubs moved up and down, and a list of what that caught.
             Approximate: it is not FC's engine. Nothing is written. Needs the database.

Options
  --db <dir>          FET database exports (teams, leagues, LanguageStrings...).
                      Default: a "db" folder next to the compdata folder, if there is one.
  --no-db             Skip the name, league and team checks.
  --limits <file>     Hard limits. Default: limits.json in the current folder, else built in.
  --all               Show every issue (default: the first 15 of each kind).
  --json              Print the result as JSON.
  --accept-warnings   export: write even though there are warnings, or the dry run
                      found something.
  --overwrite         export: replace compdata files already in <out-dir>.
  --seed <n>          simulate: the seed of the random numbers. Default 1.
  --seasons <n>       simulate: how many seasons in a row, 1 to 20. Default 2.

Exit codes
  0 fine   1 errors (nothing exported; or simulate found a problem)   2 could not run
  3 export held: warnings, or what the dry run found, need --accept-warnings`;

class UsageError extends Error {}

const VALUE_FLAGS = new Set(['--db', '--limits', '--seed', '--seasons']);
const BOOL_FLAGS = new Set(['--no-db', '--all', '--json', '--accept-warnings', '--overwrite', '--help', '-h', '--version']);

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

function chooseDb(args: Args, compdataDir: string, fromProject: string | undefined, io: CliIo): DbChoice {
  if (args.flags.has('--no-db')) return { note: 'skipped (--no-db): name, league and team checks not run' };
  const given = args.values.get('--db');
  const explicit = given !== undefined ? path.resolve(io.cwd, given) : fromProject;
  if (explicit !== undefined) {
    if (!isDir(explicit)) throw new UsageError(`database folder not found: ${explicit}`);
    return describeDb(explicit, '', io);
  }
  const sibling = path.join(path.dirname(compdataDir), 'db');
  if (isDir(sibling) && readdirSync(sibling).some((e) => /^(leagues|teams)\.txt$/i.test(e))) {
    return describeDb(sibling, ' (found next to the compdata folder)', io);
  }
  return { note: 'none given (--db <dir>): name, league and team checks not run' };
}

function describeDb(dir: string, how: string, io: CliIo): DbChoice {
  const { db, encodings } = loadDbDir(dir, isValidatorTable);
  const parts = [
    db.strings ? `${fmt(db.strings.size)} strings` : 'no LanguageStrings',
    db.leagueIds ? plural(db.leagueIds.size, 'league') : 'no leagues.txt',
    db.teamIds ? plural(db.teamIds.size, 'team') : 'no teams.txt',
  ];
  return { db, dir, encodings, note: `${show(io, dir)}${how}: ${parts.join(', ')}` };
}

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
  const dbChoice = chooseDb(args, dir, undefined, io);
  const { limits, note: limitsNote } = chooseLimits(args, io);
  const issues = validate(model, { db: dbChoice.db, limits });
  const counts = countIssues(issues);

  if (args.flags.has('--json')) {
    io.out(JSON.stringify({ command: 'validate', compdata: dir, db: dbChoice.dir ?? null, ...counts, issues }, null, 2));
  } else {
    io.out(`CompForge validate: ${show(io, dir)}`);
    io.out(`  ${describeModel(model)}`);
    io.out(`  Database: ${dbChoice.note}`);
    if (limitsNote !== undefined) io.out(`  Limits: ${limitsNote}`);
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

  const dbChoice = chooseDb(args, srcDir, project.db === undefined ? undefined : path.resolve(baseDir, project.db), io);
  // The originals are read-only: an export never lands in the folder it was read from.
  if (samePath(outDir, srcDir)) throw new UsageError(`refusing to export into the source folder ${show(io, srcDir)}: pick a new folder`);
  if (dbChoice.dir !== undefined && samePath(outDir, dbChoice.dir)) throw new UsageError(`refusing to export into the database folder ${show(io, dbChoice.dir)}: pick a new folder`);

  const { limits, note: limitsNote } = chooseLimits(args, io);
  const loaded = loadCompdataDir(srcDir);
  const model = parse(loaded.files);
  const sourceSummary = describeModel(model);

  // The project's own database: the one that was read, plus the rows the project writes
  // (CLAUDE.md §4B). The export is checked against it, and the tables it changed go out too.
  let db = dbChoice.db;
  let applied: AppliedOperation[];
  try {
    const dbSide = applyDbOperations(db, project.operations);
    db = dbSide.db;
    const done = new Map([...dbSide.applied, ...applyOperations(model, project.operations)].map((a) => [a.op, a]));
    // One list, in the project's order.
    applied = project.operations.flatMap((op) => done.get(op) ?? []);
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
  const tables = dbChoice.db && db ? changedTables(dbChoice.db, db) : [];
  const tableFiles = tables.map((t) => `${t.name}.txt`);

  const result = prepareExport(model, { db, limits, nameOverrides: project.nameOverrides });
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
  let written: string[] = [];
  const existing = [...FILES.map((f) => `${f}.txt`), ...tableFiles, STRINGS_TO_ADD].filter((name) => existsSync(path.join(outDir, name)));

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
    written = writeCompdataDir(outDir, result.files, loaded.encodings);
    written.push(...writeTablesDir(outDir, tables, dbChoice.encodings));
    if (strings.length > 0) {
      const target = path.join(outDir, STRINGS_TO_ADD);
      writeFileSync(target, encodeText(formatStringsToAdd(strings), 'utf8'));
      written.push(target);
    }
    outcome = `Wrote ${plural(written.length, 'file')} to ${show(io, outDir)}`;
  }

  if (json) {
    io.out(JSON.stringify({
      command: 'export', compdata: srcDir, out: outDir, db: dbChoice.dir ?? null,
      operations: applied.map((a) => a.text),
      renumbered: result.renumber.nodesRenumbered, refsChanged: result.renumber.refsChanged,
      linesAdded, linesRemoved, filesChanged: changedFiles,
      errors: result.errors, warnings: result.warnings, infos: result.infos, issues: result.issues,
      dryRun: dryRun === null ? null : { seasons: DRY_RUN_SEASONS, problems: dryRun.problems, warnings: dryRun.warnings, findings: dryRun.lines },
      stringsToAdd: strings.map(([id, text]) => ({ id, text })), tables: tableFiles, written, outcome, exit,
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
    io.out(`  ${plural(strings.length, 'string')} to add in FET (${STRINGS_TO_ADD}; FET assigns the hash): ${strings.map(([id]) => id).join(', ')}`);
  }
  if (tableFiles.length > 0) {
    io.out('');
    io.out(`  ${plural(tableFiles.length, 'database table')} to import in FET, with the project's rows in ${tableFiles.length === 1 ? 'it' : 'them'}: ${tableFiles.join(', ')}`);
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

  const dbChoice = chooseDb(args, srcDir, project.db === undefined ? undefined : path.resolve(baseDir, project.db), io);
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
    const done = new Map([...dbSide.applied, ...applyOperations(model, project.operations)].map((a) => [a.op, a]));
    applied = project.operations.flatMap((op) => done.get(op) ?? []);
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : String(e));
  }
  // The season is played on exactly what an export would write: the renumbered copy.
  const prepared = prepareExport(model, { db, limits, nameOverrides: project.nameOverrides });
  const sim = simulate(prepared.model, db, { seed, seasons });
  const names = dbNames(prepared.model, db);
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
    throw new UsageError(`unknown command "${command}" (known: validate, export, simulate)`);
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
