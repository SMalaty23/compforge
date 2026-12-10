/**
 * Dev-only: the scraper's readings, started from CompForge's own screens (CLAUDE.md sections 7 and 9).
 *
 * Samer, 9 Dec 2026: "THE SCRAPER IS NOT SOMETHING SEPERATE IT NEEDS TO BE APART OF COMPFORGE". He picked where
 * its buttons go ("Where each is used") and how a country with no seed is read ("Found, I confirm"). Every
 * reading the scraper does is started here, on a button: "Check for updates" (since 7 Dec 2026), a country's
 * leagues and its clubs' crests, the leagues of a country found on Wikipedia, a country's crests, the men's
 * national teams, a bundle written by hand. Nothing starts one but a call from the app's own page.
 *
 * The server does not reach the network itself: it starts the scraper (tools/scraper), which asks one page at a
 * time, obeys robots.txt and stops when a page is refused (CLAUDE.md section 9). It is started without a shell,
 * with arguments this file makes itself: the file, the command, and country codes it has checked. One reading
 * runs at a time, as the scraper lets one run at a time use its cache, and a reading can be stopped.
 *
 * With `COMPFORGE_REFRESH_OFFLINE=1` every reading takes the pages kept on this PC and asks the network for
 * nothing; `COMPFORGE_WORLD` names another database file, and the scraper keeps its pages, bundles, seeds and
 * snapshots next to that file.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCrests, readWorld, WorldDbError } from '@compforge/engine/node';
import {
  NO_READING, type FoundLeagues, type LeagueArticle, type OfferedCountry, type ReadingAsk, type ReadingKind, type ReadingOffer, type ReadingProgress, type ReadingState,
} from '../src/workspace/world.ts';
import { pythonCommand } from './kits-data.ts';

const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
export const SCRAPER = path.join(REPO, 'tools', 'scraper', 'world.py');
/** The seeds that come with the scraper: `EG.json` says which pages are Egypt's. */
export const TOOL_SEEDS = path.join(REPO, 'tools', 'scraper', 'seeds');
/** The seed of national teams: every nation the scraper knows by its code, with its name and confederation. */
export const NATIONAL_SEED = path.join(TOOL_SEEDS, 'national-teams.json');

/** Where the seeds CompForge keeps are: seeds/ next to the world database, as the scraper has them (data/seeds). */
export const keptSeeds = (file: string): string => path.join(path.dirname(file), 'seeds');

/** A country's code: two letters, or two and three (`GB-ENG`). Nothing else is made into a file name or an argument. */
export const isCountryCode = (id: string): boolean => /^[A-Z]{2}(-[A-Z]{3})?$/.test(id);

/** The seed of a country, where the scraper looks for one: next to the database first, then the ones of the tools. */
function seedOf(code: string, folders: readonly string[]): { place: string; file: string } | null {
  if (!isCountryCode(code)) return null;
  for (const folder of folders) {
    const file = path.join(folder, `${code}.json`);
    if (existsSync(file)) return { place: folder, file };
  }
  return null;
}

// ---------------------------------------------------------------------------
// what each button would read
// ---------------------------------------------------------------------------

/** What "Check for updates" reads: the countries of the file that have a seed. */
export interface RefreshPlan {
  countries: string[];
  /** Countries of the file no seed names. They came in as bundles written by hand, and stay as they are. */
  without: string[];
}

/** The countries of a world database the scraper can read again, and the ones it cannot. */
export function refreshPlan(file: string, seeds: readonly string[] = [keptSeeds(file), TOOL_SEEDS]): RefreshPlan | { error: string } {
  try {
    const world = readWorld(file);
    // Only a country the file has a competition of has leagues to read again: since the men's national teams are read
    // (9 Dec 2026), the file has a country for every nation, most of them for their national team alone.
    const leagued = new Set(world.competitions.map((c) => c.countryId));
    const ids = world.countries.map((c) => c.id).filter((id) => leagued.has(id)).sort();
    const seeded = (id: string): boolean => seedOf(id, seeds) !== null;
    return { countries: ids.filter(seeded), without: ids.filter((id) => !seeded(id)) };
  } catch (e) {
    if (e instanceof WorldDbError) return { error: e.message };
    throw e;
  }
}

/** A file's text without the byte-order mark an editor may put in front: JSON.parse takes none. */
const withoutBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

function leaguesOfSeed(file: string): string[] {
  try {
    const data = JSON.parse(withoutBom(readFileSync(file, 'utf8'))) as { leagues?: { article?: unknown }[] };
    return (data.leagues ?? []).map((l) => l.article).filter((a): a is string => typeof a === 'string');
  } catch {
    return [];
  }
}

interface SeedTeam {
  country: string;
  name: string;
  confederation?: string;
}

function nationalSeed(file: string): SeedTeam[] {
  try {
    const data = JSON.parse(withoutBom(readFileSync(file, 'utf8'))) as { teams?: SeedTeam[] };
    return (data.teams ?? []).filter((t) => typeof t.country === 'string' && isCountryCode(t.country) && typeof t.name === 'string');
  } catch {
    return [];
  }
}

/**
 * What each button would read: the countries "Check for updates" reads again, every country the scraper knows by
 * its code with its seed (the countries of the seed of national teams, and any other the file or a seed has), and
 * how many national teams there are. Nothing is written.
 */
export function readingOffer(file: string, options: { seeds?: readonly string[]; national?: string; offline?: boolean } = {}): ReadingOffer {
  const folders = options.seeds ?? [keptSeeds(file), TOOL_SEEDS];
  const teams = nationalSeed(options.national ?? NATIONAL_SEED);
  const plan = refreshPlan(file, folders);
  const byId = new Map<string, OfferedCountry>();
  const add = (id: string, name: string, confederation: string | null): void => {
    if (byId.has(id) || !isCountryCode(id)) return;
    const seed = seedOf(id, folders);
    byId.set(id, {
      id, name, confederation,
      seed: seed === null ? null : seed.place === TOOL_SEEDS ? 'tools' : 'data',
      leagues: seed === null ? [] : leaguesOfSeed(seed.file),
    });
  };
  for (const team of teams) add(team.country, team.name, team.confederation ?? null);
  const crests: ReadingOffer['crests'] = {};
  try {
    const world = readWorld(file);
    for (const c of world.countries) add(c.id, c.name, c.confederation);
    // The clubs a reading of a country's crests looks at: every club of the newest season of each of its competitions.
    const crestOf = new Map(readCrests(file).map((c) => [c.club, c.crest]));
    const clubsOf = new Map<string, Set<string>>();
    for (const comp of world.competitions) {
      if (comp.countryId === null) continue;
      const set = clubsOf.get(comp.countryId) ?? new Set<string>();
      for (const club of comp.seasons[0]?.clubs ?? []) set.add(club);
      clubsOf.set(comp.countryId, set);
    }
    for (const [country, clubs] of clubsOf) {
      const seen = [...clubs].map((club) => crestOf.get(club) ?? null);
      crests[country] = { clubs: clubs.size, looked: seen.filter((c) => c !== null).length, found: seen.filter((c) => c?.file != null).length };
    }
  } catch (e) {
    if (!(e instanceof WorldDbError)) throw e;
  }
  return {
    update: 'error' in plan ? { countries: [], without: [] } : plan,
    countries: [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)),
    nationalTeams: teams.length,
    crests,
    offline: options.offline ?? process.env.COMPFORGE_REFRESH_OFFLINE === '1',
  };
}

// ---------------------------------------------------------------------------
// what a button asks
// ---------------------------------------------------------------------------

const KINDS: readonly ReadingKind[] = ['update', 'country', 'find', 'crests', 'national', 'load'];
/** A league's article as the scraper's seeds take one: a title, never an address (crawl.py `parse_seed`). */
const isArticle = (title: string): boolean => title.trim() !== '' && title.length <= 200 && !/[?#[\]{}|<>]/.test(title) && !title.includes('://');

const codes = (value: unknown): string[] | null => (Array.isArray(value) && value.length > 0 && value.length <= 300 && value.every((v) => typeof v === 'string' && isCountryCode(v)) ? [...new Set(value as string[])] : null);

/** What a call asks the scraper to read, checked: every country a code, every league an article's title. */
export function parseReadingAsk(body: unknown): ReadingAsk | { error: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { error: 'a reading is asked for as a JSON object: { "kind": ... }' };
  const ask = body as Record<string, unknown>;
  const kind = ask.kind;
  if (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) return { error: `"kind" is one of ${KINDS.join(', ')}` };
  const again = ask.again === true;
  if (ask.again !== undefined && typeof ask.again !== 'boolean') return { error: '"again" is true or false' };
  switch (kind as ReadingKind) {
    case 'update':
      return { kind: 'update' };
    case 'find':
      if (typeof ask.country !== 'string' || !isCountryCode(ask.country)) return { error: '"country" is a country\'s code (SA, GB-SCT)' };
      return { kind: 'find', country: ask.country };
    case 'country': {
      if (typeof ask.country !== 'string' || !isCountryCode(ask.country)) return { error: '"country" is a country\'s code (SA, GB-SCT)' };
      let leagues: LeagueArticle[] | null = null;
      if (ask.leagues !== undefined && ask.leagues !== null) {
        if (!Array.isArray(ask.leagues) || ask.leagues.length === 0 || ask.leagues.length > 6) return { error: '"leagues" lists one to six leagues by their articles' };
        leagues = [];
        for (const raw of ask.leagues as unknown[]) {
          const league = raw as { article?: unknown; tier?: unknown };
          if (typeof raw !== 'object' || raw === null || typeof league.article !== 'string' || !isArticle(league.article)) {
            return { error: 'a league is given by the title of its article, such as "Saudi Pro League", not by an address' };
          }
          if (league.tier !== undefined && (typeof league.tier !== 'number' || !Number.isInteger(league.tier) || league.tier < 1 || league.tier > 20)) {
            return { error: 'a league\'s level is a whole number, 1 for the top flight' };
          }
          leagues.push({ article: league.article.trim(), ...(typeof league.tier === 'number' ? { tier: league.tier } : {}) });
        }
      }
      if (ask.crests !== undefined && typeof ask.crests !== 'boolean') return { error: '"crests" is true or false' };
      return { kind: 'country', country: ask.country, leagues, crests: ask.crests !== false, again };
    }
    case 'crests': {
      const countries = codes(ask.countries);
      if (countries === null) return { error: '"countries" lists the codes of countries (EG)' };
      return { kind: 'crests', countries, again };
    }
    case 'national': {
      if (ask.countries === 'all') return { kind: 'national', countries: 'all', again };
      const countries = codes(ask.countries);
      if (countries === null) return { error: '"countries" is "all", or lists the codes of countries (SN)' };
      return { kind: 'national', countries, again };
    }
    case 'load':
      return { error: 'a bundle is loaded with POST /__world/load, the file as the body' };
  }
}

// ---------------------------------------------------------------------------
// the scraper's arguments
// ---------------------------------------------------------------------------

/** One run of the scraper: what it is called on screen while it runs, what it counts, and its arguments. */
export interface ReadingStep {
  stage: string;
  unit: ReadingProgress['unit'];
  args: string[];
}

/** Every page asked for again, or the ones kept on this PC first; with the switch for trying the buttons, the pages on disk only. */
const fetching = (again: boolean, offline: boolean): string[] => (offline ? ['--offline'] : again ? ['--refresh'] : []);

/** The country's name, for what is said: the file's or the seed of national teams', else its code. */
type NameOf = (code: string) => string;
const possessive = (name: string): string => (name.endsWith('s') ? `${name}'` : `${name}'s`);
const listed = (items: readonly string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/**
 * What a reading does, in words, and the runs of the scraper it takes, in order. `file` is the world database;
 * `bundle` the file a `load` reads. The scraper is told the database, `--app` (lines the server reads), the command
 * and nothing but checked codes and titles.
 */
export function readingSteps(ask: ReadingAsk, file: string, nameOf: NameOf, options: { offline: boolean; countries?: readonly string[]; bundle?: string }): { what: string; countries: string[]; steps: ReadingStep[] } {
  const base = [SCRAPER, '--db', file, '--app'];
  const { offline } = options;
  switch (ask.kind) {
    case 'update': {
      const countries = [...(options.countries ?? [])];
      return {
        what: `${listed(countries.map(nameOf))} again`,
        countries,
        steps: [{ stage: 'the leagues', unit: 'pages', args: [...base, 'crawl', ...countries, ...(offline ? ['--offline'] : ['--refresh'])] }],
      };
    }
    case 'country': {
      const name = nameOf(ask.country);
      const leagues = ask.leagues === null ? [] : ask.leagues.flatMap((l) => ['--league', l.tier === undefined ? l.article : `${l.article}|${l.tier}`]);
      const steps: ReadingStep[] = [{ stage: `${possessive(name)} leagues`, unit: 'pages', args: [...base, 'crawl', ask.country, ...leagues, ...fetching(ask.again, offline)] }];
      if (ask.crests) steps.push({ stage: 'its clubs\' crests', unit: 'clubs', args: [...base, 'crests', ask.country, ...fetching(ask.again, offline)] });
      return { what: `${possessive(name)} leagues${ask.crests ? ', then its clubs\' crests' : ''}`, countries: [ask.country], steps };
    }
    case 'find':
      return {
        what: `${possessive(nameOf(ask.country))} leagues on Wikipedia`,
        countries: [ask.country],
        steps: [{ stage: 'the list of its confederation', unit: 'pages', args: [...base, 'find', ask.country, ...fetching(false, offline)] }],
      };
    case 'crests':
      return {
        what: `the crests of ${listed(ask.countries.map((c) => possessive(nameOf(c))))} clubs${ask.again ? ' again' : ''}`,
        countries: ask.countries,
        steps: [{ stage: 'the crests', unit: 'clubs', args: [...base, 'crests', ...ask.countries, ...fetching(ask.again, offline)] }],
      };
    case 'national': {
      const all = ask.countries === 'all';
      const countries = all ? [] : ask.countries as string[];
      return {
        what: all ? `the men's national teams${ask.again ? ' again' : ''}` : `the national team${countries.length === 1 ? '' : 's'} of ${listed(countries.map(nameOf))}${ask.again ? ' again' : ''}`,
        countries,
        steps: [{ stage: 'the national teams', unit: 'teams', args: [...base, 'national', ...(all ? ['all'] : countries), ...fetching(ask.again, offline)] }],
      };
    }
    case 'load':
      return { what: `the bundle ${ask.name}`, countries: [], steps: [{ stage: 'the bundle', unit: 'pages', args: [SCRAPER, '--db', file, 'load', options.bundle ?? ''] }] };
  }
}

// ---------------------------------------------------------------------------
// running the scraper
// ---------------------------------------------------------------------------

/** A crawl asks one page every three seconds: all 212 national teams take about twenty minutes. The time allowed is for many. */
const READING_TIMEOUT = 2 * 60 * 60 * 1000;
/** The scraper's newest lines that are kept for the screen. */
const LINES_KEPT = 40;

/** The scraper was stopped on Samer's word. */
export class StoppedError extends Error {}

/** Runs the scraper: hands on every line it says, and ends with its exit code. Stopped when the signal is. */
export type RunScraper = (args: readonly string[], onLine: (line: string) => void, signal?: AbortSignal) => Promise<number>;

/** The file the scraper takes while it may ask the network, so that one run at a time uses its cache (fetch.py `LOCK_NAME`). */
const LOCK_NAME = 'crawl.lock';

/**
 * The lock a scraper that was stopped (or ran out of time) leaves behind: a stopped program cannot take its lock away
 * itself, and the next reading would refuse to start. It is taken away here, and only when it is the lock of that
 * very process (fetch.py writes its process id first); any other lock is left alone. The cache is the one next to
 * the world database the run was given (`--db`), as the server never names another.
 */
export function releaseLock(args: readonly string[], pid: number | undefined): boolean {
  const at = args.indexOf('--db');
  if (pid === undefined || at < 0 || args[at + 1] === undefined) return false;
  const lock = path.join(path.dirname(args[at + 1]!), 'cache', LOCK_NAME);
  try {
    if (readFileSync(lock, 'utf8').split(/\s+/)[0] !== String(pid)) return false;
    rmSync(lock);
    return true;
  } catch {
    return false;
  }
}

/** Whether a process of this id runs: signal 0 only asks (Node, on Windows too). */
function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Before a reading: a lock whose process does not run any more (a scraper that died with the PC, or whose dev
 * server was closed hard) is taken away, so the reading does not stop on it. A lock of a process that runs, a
 * reading started on the command line, is left alone: the scraper then says that one is running.
 */
export function clearStaleLock(file: string, alive: (pid: number) => boolean = runs): boolean {
  const lock = path.join(path.dirname(file), 'cache', LOCK_NAME);
  try {
    const pid = Number(readFileSync(lock, 'utf8').split(/\s+/)[0]);
    if (!Number.isInteger(pid) || pid <= 0 || alive(pid)) return false;
    rmSync(lock);
    return true;
  } catch {
    return false;
  }
}

/** The scraper as a program of its own, started without a shell. It says a line for every page it asks for. */
export const runScraper: RunScraper = (args, onLine, signal) => new Promise((resolve, reject) => {
  const command = pythonCommand();
  if (signal?.aborted) {
    reject(new StoppedError('Stopped before it started.'));
    return;
  }
  const child = spawn(command, [...args], { cwd: REPO, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' } });
  let killed = false;
  const timer = setTimeout(() => {
    killed = true;
    child.kill();
  }, READING_TIMEOUT);
  const stop = (): void => {
    killed = true;
    child.kill();
  };
  signal?.addEventListener('abort', stop, { once: true });
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop() ?? '';
      for (const line of lines) if (line.trim() !== '') onLine(line);
    });
    stream.on('end', () => {
      if (rest.trim() !== '') onLine(rest);
    });
  }
  child.on('error', (e: NodeJS.ErrnoException) => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    reject(new Error(e.code === 'ENOENT'
      ? `The scraper is a Python tool, and "${command}" was not found. Install Python 3.11 or newer, or set COMPFORGE_PYTHON to the program that starts it.`
      : e.message));
  });
  child.on('close', (code) => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    if (killed) releaseLock(args, child.pid);
    if (signal?.aborted) reject(new StoppedError('Stopped.'));
    else resolve(code ?? 1);
  });
});

/** Why the scraper stopped, by its exit code (tools/scraper: cli.py), for when its own words are not enough. */
const stoppedBy = (code: number): string => (code === 3
  ? 'The reading stopped, and nothing was loaded. What it had read is kept, so the next reading goes on from there.'
  : `The scraper ended with code ${code}, and nothing was loaded.`);

/** The scraper's own sentences about why nothing was written. */
const FAILED_LINE = /^(Nothing was (read|loaded)|The (crawl|reading) stopped|.* was not loaded\.|.* is not there yet\.)/;

/** What the screen says when the scraper finds the lock of another run on its cache (fetch.py), in place of its own words, which say to delete the file. */
export const ANOTHER_RUN = 'Another reading of the scraper is running: one started on the command line, or one CompForge started before it was closed. '
  + 'One reading at a time: wait for it to end, then press the button again. Nothing was written into the world database.';

/** The scraper's words on why it stopped, as the screen says them. */
export function failureWords(errors: readonly string[]): string | null {
  if (errors.some((line) => line.includes(`${LOCK_NAME} is there`))) return ANOTHER_RUN;
  return errors.length > 0 ? errors.join(' ') : null;
}

/** A line `@progress <done> <total> <what>`, or null. */
export function progressLine(line: string, unit: ReadingProgress['unit']): ReadingProgress | null {
  const found = /^@progress (\d+) (\d+)(?: (.*))?$/.exec(line);
  if (found === null) return null;
  const total = Number(found[2]);
  return { done: Number(found[1]), total: total > 0 ? total : null, item: found[3]?.trim() || null, unit };
}

/** A line `@found <json>`, or null. */
export function foundLine(line: string): FoundLeagues | null {
  if (!line.startsWith('@found ')) return null;
  try {
    return JSON.parse(line.slice('@found '.length)) as FoundLeagues;
  } catch {
    return null;
  }
}

export interface Readings {
  state(): ReadingState;
  /** Start a reading. Refused with a sentence while one runs, or when there is nothing to read. */
  start(ask: ReadingAsk, from?: string, bundle?: string): ReadingState | { error: string; status: number };
  /** Stop the reading that runs. */
  stop(): ReadingState;
  /** Resolves when the reading that is running has ended; at once when none is. */
  settled(): Promise<void>;
}

/**
 * One reading at a time. The state is kept for as long as the dev server runs, so a page that is opened again
 * still says how the last reading went.
 */
export function readings(
  file: () => string,
  run: RunScraper = runScraper,
  options: { seeds?: readonly string[]; national?: string; now?: () => Date; offline?: boolean } = {},
): Readings {
  const now = options.now ?? ((): Date => new Date());
  const offline = (): boolean => options.offline ?? process.env.COMPFORGE_REFRESH_OFFLINE === '1';
  let state: ReadingState = NO_READING;
  let running: Promise<void> = Promise.resolve();
  let control: AbortController | null = null;

  const nameOf = (target: string): NameOf => {
    const names = new Map<string, string>();
    try {
      for (const c of readWorld(target).countries) names.set(c.id, c.name);
    } catch {
      // A file that is not there yet names nobody.
    }
    for (const team of nationalSeed(options.national ?? NATIONAL_SEED)) if (!names.has(team.country)) names.set(team.country, team.name);
    return (code) => names.get(code) ?? code;
  };

  return {
    state: () => (state.step === 'idle' ? { ...NO_READING, ...(offline() ? { offline: true } : {}) } : state),
    settled: () => running,
    stop() {
      if (state.step === 'running' && control !== null) control.abort();
      return state;
    },
    start(ask, from, bundle) {
      if (state.step === 'running') return { error: `The scraper is reading ${state.what}. One reading runs at a time: wait for it to end, or stop it.`, status: 409 };
      const target = file();
      let countries: string[] | undefined;
      if (ask.kind === 'update') {
        const plan = refreshPlan(target, options.seeds);
        if ('error' in plan) return { error: plan.error, status: 409 };
        if (plan.countries.length === 0) {
          return {
            error: 'The scraper has no seed for any country of the world database with a league, so there is nothing it can read again. '
              + 'Read a country on the Import screen first ("Read a country").',
            status: 409,
          };
        }
        countries = plan.countries;
      }
      if (ask.kind === 'country' && ask.leagues === null && seedOf(ask.country, options.seeds ?? [keptSeeds(target), TOOL_SEEDS]) === null) {
        return { error: `There is no seed of ${ask.country}: find its leagues first, or give them.`, status: 409 };
      }
      const plan = readingSteps(ask, target, nameOf(target), { offline: offline(), ...(countries ? { countries } : {}), ...(bundle !== undefined ? { bundle } : {}) });
      clearStaleLock(target);
      const mine: ReadingState = {
        ...NO_READING, kind: ask.kind, step: 'running', what: plan.what, countries: plan.countries, stage: plan.steps.length > 1 ? plan.steps[0]!.stage : null,
        started: now().toISOString(), ...(from !== undefined ? { from } : {}), ...(offline() ? { offline: true } : {}),
      };
      state = mine;
      const said: string[] = [];
      const errors: string[] = [];
      const abort = new AbortController();
      control = abort;
      const update = (next: Partial<ReadingState>): void => {
        if (state.started === mine.started) state = { ...state, ...next };
      };
      running = (async () => {
        const done: string[] = [];
        try {
          for (const [index, step] of plan.steps.entries()) {
            update({ stage: plan.steps.length > 1 ? step.stage : null, progress: null });
            const code = await run(step.args, (line) => {
              const progress = progressLine(line, step.unit);
              if (progress !== null) return update({ progress });
              const found = foundLine(line);
              if (found !== null) return update({ found });
              said.push(line);
              if (FAILED_LINE.test(line)) errors.push(line);
              update({ lines: said.slice(-LINES_KEPT) });
            }, abort.signal);
            if (code !== 0) {
              const before = done.length > 0 ? ` What was read before it is in the world database: ${listed(done)}.` : '';
              state = { ...state, step: 'failed', lines: said.slice(-LINES_KEPT), ended: now().toISOString(), message: (failureWords(errors) ?? stoppedBy(code)) + before };
              return;
            }
            done.push(step.stage);
            if (index === plan.steps.length - 1) state = { ...state, step: 'done', stage: null, lines: said.slice(-LINES_KEPT), ended: now().toISOString() };
          }
        } catch (e) {
          const before = done.length > 0 ? ` What was read before it is in the world database: ${listed(done)}.` : '';
          if (e instanceof StoppedError) {
            state = {
              ...state, step: 'failed', stopped: true, lines: said.slice(-LINES_KEPT), ended: now().toISOString(),
              message: `The pages read so far are kept on this PC, so the next reading goes on from there; nothing of this part was written into the world database.${before}`,
            };
          } else {
            state = { ...state, step: 'failed', lines: said.slice(-LINES_KEPT), ended: now().toISOString(), message: (e instanceof Error ? e.message : String(e)) + before };
          }
        } finally {
          if (control === abort) control = null;
        }
      })();
      return state;
    },
  };
}

// ---------------------------------------------------------------------------
// a bundle written by hand
// ---------------------------------------------------------------------------

/** A bundle is a JSON file about a part of the real world: a few hundred kilobytes for a country. */
export const MAX_BUNDLE = 16 * 1024 * 1024;

/**
 * Keep a bundle Samer picked where the scraper keeps bundles, next to the database (bundles/loaded/), under a name
 * of its own, whole or not at all. The scraper checks what is in it before anything is loaded.
 */
export function keepBundle(file: string, name: string, bytes: Uint8Array, at: Date = new Date()): string {
  const folder = path.join(path.dirname(file), 'bundles', 'loaded');
  mkdirSync(folder, { recursive: true });
  const plain = name.replace(/\.json$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'bundle';
  const stamp = at.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const taken = new Set(existsSync(folder) ? readdirSync(folder) : []);
  let out = `${stamp}-${plain}.json`;
  for (let n = 2; taken.has(out); n++) out = `${stamp}-${plain}-${n}.json`;
  const target = path.join(folder, out);
  const part = `${target}.part`;
  try {
    writeFileSync(part, bytes);
    renameSync(part, target);
  } finally {
    rmSync(part, { force: true });
  }
  return target;
}
