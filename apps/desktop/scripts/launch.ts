/**
 * Start CompForge without a terminal. `CompForge.cmd` in the root of the repo runs this
 * (so does `npm start`).
 *
 * The real app is a Tauri window (`npm run app`), which needs Rust to build. This opens the
 * same screens from the app's local dev server instead, in a window of their own: an app
 * window of Edge or Chrome on a profile kept for CompForge. It has no address bar, and it
 * keeps its own storage, which is where the project you are designing lives until it is
 * exported. Closing the window stops the server.
 *
 * Without such a browser, or with `--browser`, it opens a tab in the default browser and
 * runs until its console is closed.
 *
 * The server listens on this PC only and reads the files in reference/. The app itself makes
 * no network calls (CLAUDE.md section 2).
 *
 *   CompForge.cmd               open CompForge
 *   CompForge.cmd #/simulate    open it on a screen (any address the app has)
 *   CompForge.cmd --browser     use a tab of the default browser
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The dev server's port. It is fixed: vite.config.ts and tauri.conf.json name the same one. */
export const PORT = 1420;
export const ORIGIN = `http://localhost:${PORT}`;

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(APP_DIR, '../..');

/** The page to open: the start page, or one of the app's own addresses (`#/simulate`, `#/bracket/UEFA/ENGL/C201?run=1`). */
export function startUrl(address: string | undefined): string {
  return address !== undefined && /^#\/[\w~:/?&=,.%-]*$/.test(address) ? `${ORIGIN}/${address}` : `${ORIGIN}/`;
}

/** Where a browser that can open an app window may be installed, the one to try first at the front. */
export function browserCandidates(env: Readonly<Record<string, string | undefined>> = process.env, platform: string = process.platform): string[] {
  if (platform === 'win32') {
    const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter((r): r is string => r !== undefined && r !== '');
    return [
      // Edge comes with Windows, so it is tried first.
      ...roots.map((r) => path.win32.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
      ...roots.map((r) => path.win32.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    ];
  }
  if (platform === 'darwin') {
    return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  }
  return ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
}

/**
 * The browser profile CompForge's window runs on. It is kept outside the repo, so the
 * project that is being designed is still there after the folder is cloned afresh.
 */
export function profileDir(env: Readonly<Record<string, string | undefined>> = process.env, platform: string = process.platform, home: string = os.homedir()): string {
  const local = env.LOCALAPPDATA;
  return platform === 'win32' && local !== undefined && local !== ''
    ? path.win32.join(local, 'CompForge', 'window')
    : path.join(home, '.compforge', 'window');
}

/**
 * What the browser is started with: one window, no address bar, its own profile, the size of
 * the desktop app.
 *
 * The rest keeps that profile to what CompForge needs. Left to itself a new profile installs
 * the extensions the browser always has (their welcome pages open in a second window), signs
 * in to sync, and downloads components until it weighs half a gigabyte. None of that is for a
 * page that is served from this PC.
 */
export function windowArgs(url: string, profile: string): string[] {
  return [
    `--app=${url}`, `--user-data-dir=${profile}`, '--window-size=1440,900',
    '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-component-update', '--disable-background-networking', '--disable-default-apps',
  ];
}

export type Answer =
  /** CompForge's own dev server. */
  | 'compforge'
  /** Something answers on the port, and it is not CompForge. */
  | 'other'
  /** Nothing listens there. */
  | 'down';

/** Who answers on the app's port. Only CompForge's dev server has the reference listing. */
export async function whoAnswers(fetcher: typeof fetch = fetch, origin: string = ORIGIN): Promise<Answer> {
  let response: Response;
  try {
    response = await fetcher(`${origin}/__reference/list`, { signal: AbortSignal.timeout(1500) });
  } catch {
    return 'down';
  }
  try {
    const listing = (await response.json()) as { compdataDir?: unknown };
    return response.ok && typeof listing.compdataDir === 'string' ? 'compforge' : 'other';
  } catch {
    return 'other';
  }
}

/** What is not in place yet, in words. The app opens anyway and says the same on its start page. */
export function setupNotes(repo: string): string[] {
  const notes: string[] = [];
  if (!existsSync(path.join(repo, 'reference', 'stock', 'compobj.txt'))) {
    notes.push('reference/stock has no compdata files. Copy the 11 stock files there, or the app has nothing to show.');
  }
  if (!existsSync(path.join(repo, 'reference', 'db', 'teams.txt'))) {
    notes.push('reference/db has no database tables. Copy the FET exports there for names, clubs and leagues.');
  }
  return notes;
}

/**
 * Where Vite keeps the locks of this app's commands: `lock/` in its cache folder, which vite.config.ts leaves where it
 * is (`node_modules/.vite` of the app). A dev server writes one while it runs, with its process and its address.
 */
export const LOCK_DIR = path.join(APP_DIR, 'node_modules', '.vite', 'lock');

/** A lock as Vite writes it, as far as it is read here. */
export interface LockRecord {
  command?: unknown;
  pid?: unknown;
  urls?: { local?: unknown; network?: unknown } | null;
}

/** True when a lock is of a dev server on this port. */
export function devLockOn(record: LockRecord, port: number): boolean {
  if (record.command !== 'dev') return false;
  const urls = [record.urls?.local, record.urls?.network].flatMap((list) => (Array.isArray(list) ? list : []));
  return urls.some((url) => {
    try {
      return typeof url === 'string' && new URL(url).port === String(port);
    } catch {
      return false;
    }
  });
}

/**
 * Take away the locks `stale` picks, and say which files went. A file that is no lock is left alone.
 *
 * Why the launcher does it: Vite takes its lock away when its dev server stops by itself, and the launcher stops the
 * server by ending its process, so the lock stays. Vite then clears a lock whose process has ended when it next
 * starts, but Windows hands the number to other programs, and when Vite cannot read that program's start time it
 * takes it for the old server and refuses to start ("Found another Vite dev process for this project"). Seen on
 * 10 Dec 2026, with a Razer service holding the old server's number.
 */
export function clearLocks(stale: (record: LockRecord) => boolean, dir: string = LOCK_DIR): string[] {
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return [];
  }
  const cleared: string[] = [];
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const place = path.join(dir, file);
    try {
      const record = JSON.parse(readFileSync(place, 'utf8')) as unknown;
      if (typeof record !== 'object' || record === null || !stale(record as LockRecord)) continue;
      rmSync(place, { force: true });
      cleared.push(file);
    } catch {
      // Not a lock Vite would read either.
    }
  }
  return cleared;
}

/** Ask `ready` again and again until it says yes, the time is up, or `gaveUp` says there is no point. */
export async function waitFor(ready: () => Promise<boolean>, timeoutMs: number, gaveUp: () => boolean = () => false, everyMs = 250): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    if (await ready()) return true;
    if (gaveUp() || Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

function openTab(url: string): void {
  // No shell: an address can hold `&`, which a shell would read as its own.
  const [command, args] = process.platform === 'win32'
    ? ['rundll32', ['url.dll,FileProtocolHandler', url]] as const
    : process.platform === 'darwin' ? ['open', [url]] as const : ['xdg-open', [url]] as const;
  spawn(command, [...args], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function main(argv: readonly string[]): Promise<number> {
  const say = (line: string): void => console.log(`  ${line}`);
  const url = startUrl(argv.find((a) => a.startsWith('#/')));
  console.log('CompForge');
  for (const note of setupNotes(REPO)) say(note);

  let server: ChildProcess | null = null;
  const stop = (): void => {
    if (server && server.exitCode === null) {
      const pid = server.pid;
      server.kill();
      // Ended this way, the server cannot take its lock away itself (see clearLocks).
      if (pid !== undefined) clearLocks((record) => record.pid === pid);
    }
  };
  process.on('exit', stop);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(0));

  const before = await whoAnswers();
  if (before === 'other') {
    say(`Something else is using port ${PORT} on this PC, and CompForge needs that port. Close it and start CompForge again.`);
    return 1;
  }
  if (before === 'compforge') {
    say('It is already running: opening a window on it.');
  } else {
    const vite = path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!existsSync(vite)) {
      say('CompForge is not set up in this folder yet. Open a terminal here, run "npm ci" once, and start it again.');
      return 1;
    }
    // Nothing answers on the port, so a lock of a dev server on it is one that ended without taking it away.
    if (clearLocks((record) => devLockOn(record, PORT)).length > 0) say('An earlier CompForge server had left its lock behind: it is cleared.');
    say('Starting...');
    let output = '';
    server = spawn(process.execPath, [vite], { cwd: APP_DIR, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    server.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    server.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    const up = await waitFor(async () => (await whoAnswers()) === 'compforge', 60_000, () => server?.exitCode !== null);
    if (!up) {
      say('The server did not start. What it said:');
      console.log(output.trim() === '' ? '  (nothing)' : output);
      stop();
      return 1;
    }
  }

  /** Keep the server up for as long as this console is open (closing it ends this process, and the server with it). */
  const untilClosed = async (running: ChildProcess): Promise<number> => {
    say('Close this window to stop CompForge.');
    await new Promise<void>((resolve) => {
      running.on('exit', () => resolve());
    });
    return 0;
  };

  const browser = argv.includes('--browser') ? undefined : browserCandidates().find((candidate) => existsSync(candidate));
  if (browser === undefined) {
    openTab(url);
    say(`Open in your browser: ${url}`);
    return server ? untilClosed(server) : 0;
  }

  const profile = profileDir();
  mkdirSync(profile, { recursive: true });
  const opened = Date.now();
  const window = spawn(browser, windowArgs(url, profile), { stdio: 'ignore' });
  say(server ? 'Open. Close the CompForge window to stop it.' : 'Open.');
  await new Promise<void>((resolve) => {
    window.on('exit', () => resolve());
    window.on('error', () => resolve());
  });
  if (!server) return 0;
  // A browser that already has this profile open hands the window to that process and leaves
  // at once. The window is open all the same, so the server has to stay.
  if (Date.now() - opened < 4000 && (await whoAnswers()) === 'compforge') return untilClosed(server);
  stop();
  return 0;
}

// Only when this file is what was started: the tests import its parts.
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
  // A server that is still running keeps the process alive; when nothing is, leave.
  if (process.exitCode !== 0) process.exit(process.exitCode);
}
