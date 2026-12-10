/**
 * The launcher (scripts/launch.ts, started by CompForge.cmd): what it opens, what it opens
 * it with, and how it tells CompForge's own server from anything else on the port.
 * Starting the server and the window is not tried here: a test run must not open windows.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { browserCandidates, clearLocks, devLockOn, LOCK_DIR, ORIGIN, PORT, profileDir, setupNotes, startUrl, waitFor, whoAnswers, windowArgs } from '../scripts/launch.ts';
import { APP_DIR, REPO } from './helpers.ts';

const scratch = mkdtempSync(path.join(os.tmpdir(), 'compforge-launch-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('the launcher', () => {
  it('uses the port the dev server and the desktop app are set to', () => {
    expect(ORIGIN).toBe(`http://localhost:${PORT}`);
    expect(readFileSync(path.join(APP_DIR, 'vite.config.ts'), 'utf8')).toContain(`const PORT = ${PORT};`);
    const tauri = JSON.parse(readFileSync(path.join(APP_DIR, 'src-tauri', 'tauri.conf.json'), 'utf8')) as { build: { devUrl: string } };
    expect(tauri.build.devUrl).toBe(ORIGIN);
  });

  it('opens the start page, or one of the app\'s own addresses, and nothing else', () => {
    expect(startUrl(undefined)).toBe('http://localhost:1420/');
    expect(startUrl('#/simulate')).toBe('http://localhost:1420/#/simulate');
    expect(startUrl('#/bracket/UEFA/ENGL/C201?round=S7&run=3')).toBe('http://localhost:1420/#/bracket/UEFA/ENGL/C201?round=S7&run=3');
    expect(startUrl('#/world/db:111')).toBe('http://localhost:1420/#/world/db:111');
    expect(startUrl('#/world/~international')).toBe('http://localhost:1420/#/world/~international');
    for (const other of ['https://example.com', '--browser', '#/a b', '#/x"y', '#', 'simulate']) expect(startUrl(other), other).toBe('http://localhost:1420/');
  });

  it('looks for a browser that can open an app window: Edge first on Windows, then Chrome', () => {
    const windows = browserCandidates({ 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32');
    expect(windows).toEqual([
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Users\\me\\AppData\\Local\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
    ]);
    // A folder Windows does not name is left out, not guessed.
    expect(browserCandidates({ ProgramFiles: 'D:\\Apps', LOCALAPPDATA: '' }, 'win32')).toEqual([
      'D:\\Apps\\Microsoft\\Edge\\Application\\msedge.exe', 'D:\\Apps\\Google\\Chrome\\Application\\chrome.exe',
    ]);
    expect(browserCandidates({}, 'win32')).toEqual([]);
    expect(browserCandidates({}, 'darwin').length).toBeGreaterThan(0);
    expect(browserCandidates({}, 'linux').every((p) => p.startsWith('/usr/bin/'))).toBe(true);
  });

  it('keeps the window\'s profile outside the repo, so a fresh clone does not lose the project being designed', () => {
    expect(profileDir({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, 'win32', 'C:\\Users\\me')).toBe('C:\\Users\\me\\AppData\\Local\\CompForge\\window');
    expect(profileDir({}, 'linux', '/home/me')).toBe(path.join('/home/me', '.compforge', 'window'));
    expect(profileDir({}, 'win32', '/home/me')).toBe(path.join('/home/me', '.compforge', 'window'));
    const here = path.relative(REPO, profileDir());
    expect(here.startsWith('..') || path.isAbsolute(here)).toBe(true);
  });

  it('opens one app window on that profile, with nothing in it but CompForge', () => {
    const args = windowArgs('http://localhost:1420/#/simulate', 'C:\\profile');
    expect(args.slice(0, 2)).toEqual(['--app=http://localhost:1420/#/simulate', '--user-data-dir=C:\\profile']);
    // The size of the desktop app's own window (tauri.conf.json).
    expect(args).toContain('--window-size=1440,900');
    // No extensions, no sync, no downloads of its own: a new profile would bring all three.
    for (const flag of ['--no-first-run', '--disable-extensions', '--disable-sync', '--disable-component-update', '--disable-background-networking']) expect(args).toContain(flag);
  });

  it('tells CompForge\'s own server from something else on the port, and from nothing at all', async () => {
    const answering = (body: string, status = 200): typeof fetch => (async () => new Response(body, { status })) as typeof fetch;
    const asked: string[] = [];
    const ours: typeof fetch = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response(JSON.stringify({ compdataDir: 'C:\\compforge\\reference\\stock', dbDir: '', compdata: [], db: [] }));
    }) as typeof fetch;
    expect(await whoAnswers(ours)).toBe('compforge');
    expect(asked).toEqual(['http://localhost:1420/__reference/list']);
    expect(await whoAnswers(answering('<html>another app</html>'))).toBe('other');
    expect(await whoAnswers(answering('{"hello":"world"}'))).toBe('other');
    expect(await whoAnswers(answering('{"compdataDir":"x"}', 404))).toBe('other');
    expect(await whoAnswers((async () => { throw new TypeError('fetch failed'); }) as typeof fetch)).toBe('down');
  });

  it('says what is not in place yet, and nothing when it all is', () => {
    expect(setupNotes(scratch)).toEqual([
      'reference/stock has no compdata files. Copy the 11 stock files there, or the app has nothing to show.',
      'reference/db has no database tables. Copy the FET exports there for names, clubs and leagues.',
    ]);
    mkdirSync(path.join(scratch, 'reference', 'stock'), { recursive: true });
    mkdirSync(path.join(scratch, 'reference', 'db'), { recursive: true });
    writeFileSync(path.join(scratch, 'reference', 'stock', 'compobj.txt'), '');
    expect(setupNotes(scratch).length).toBe(1);
    writeFileSync(path.join(scratch, 'reference', 'db', 'teams.txt'), '');
    expect(setupNotes(scratch)).toEqual([]);
  });

  it('waits for the server, and stops waiting when the time is up or there is no point', async () => {
    let asked = 0;
    expect(await waitFor(async () => ++asked >= 3, 2000, () => false, 1)).toBe(true);
    expect(asked).toBe(3);
    expect(await waitFor(async () => false, 20, () => false, 5)).toBe(false);
    let tries = 0;
    expect(await waitFor(async () => { tries++; return false; }, 60_000, () => true, 5)).toBe(false);
    expect(tries).toBe(1);
  });
});

describe('CompForge.cmd', () => {
  const file = path.join(REPO, 'CompForge.cmd');
  const text = readFileSync(file, 'utf8');

  it('starts the launcher that is in the repo, from wherever it is double-clicked', () => {
    expect(text).toContain('cd /d "%~dp0"');
    expect(text).toContain('node apps\\desktop\\scripts\\launch.ts %*');
    expect(existsSync(path.join(REPO, 'apps', 'desktop', 'scripts', 'launch.ts'))).toBe(true);
    const root = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string>; engines: { node: string } };
    expect(root.scripts.start).toBe('node apps/desktop/scripts/launch.ts');
    // It asks for the Node the project asks for, in words a person can act on.
    expect(root.engines.node).toBe('>=23.6');
    expect(text).toContain('CompForge needs Node.js 23.6 or newer');
    expect(text).toContain('major > 23 || (major === 23 && minor >= 6)');
  });

  it('has Windows line endings: cmd.exe misreads a batch file with bare line feeds', () => {
    expect(text.includes('\r\n')).toBe(true);
    expect(/[^\r]\n/.test(text)).toBe(false);
    expect(readFileSync(path.join(REPO, '.gitattributes'), 'utf8')).toContain('*.cmd text eol=crlf');
  });

  it('keeps the window open on a failure, so the reason can be read', () => {
    expect(text.trimEnd().endsWith('if errorlevel 1 pause')).toBe(true);
  });
});

describe('a lock a stopped server left behind', () => {
  // As Vite 8 writes a dev server's lock, with the number the old server had.
  const lock = (command: string, pid: number, port: number): string => JSON.stringify({
    command, root: 'C:/compforge/apps/desktop', configFile: 'C:/compforge/apps/desktop/vite.config.ts', mode: 'development', pid,
    startTime: 'win32:639325184581054068', urls: { local: [`http://localhost:${port}/`], network: [] },
  }, null, 2);

  it('is looked for where Vite keeps the locks of this app', () => {
    expect(LOCK_DIR).toBe(path.join(APP_DIR, 'node_modules', '.vite', 'lock'));
    // Vite's lock folder is "lock" in its cache folder, which the app's config leaves where it is.
    expect(readFileSync(path.join(APP_DIR, 'vite.config.ts'), 'utf8')).not.toContain('cacheDir');
  });

  it('is a lock of a dev server on the port', () => {
    expect(devLockOn(JSON.parse(lock('dev', 6336, PORT)), PORT)).toBe(true);
    expect(devLockOn(JSON.parse(lock('dev', 6336, 1441)), PORT)).toBe(false);
    expect(devLockOn(JSON.parse(lock('build', 6336, PORT)), PORT)).toBe(false);
    expect(devLockOn({ command: 'dev', pid: 1 }, PORT)).toBe(false);
    expect(devLockOn({ command: 'dev', urls: { local: ['not an address'], network: null } }, PORT)).toBe(false);
  });

  it('is taken away, and nothing else of the folder', () => {
    const dir = path.join(scratch, 'lock');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'a1.json'), lock('dev', 6336, PORT));
    writeFileSync(path.join(dir, 'b2.json'), lock('dev', 7000, 1441));
    writeFileSync(path.join(dir, 'c3.json'), lock('build', 7100, PORT));
    writeFileSync(path.join(dir, 'd4.json'), 'not json');
    writeFileSync(path.join(dir, 'e5.txt'), lock('dev', 6336, PORT));
    expect(clearLocks((record) => devLockOn(record, PORT), dir)).toEqual(['a1.json']);
    expect(existsSync(path.join(dir, 'a1.json'))).toBe(false);
    for (const left of ['b2.json', 'c3.json', 'd4.json', 'e5.txt']) expect(existsSync(path.join(dir, left)), left).toBe(true);
    // The server the launcher ends takes its own lock with it, found by its number.
    expect(clearLocks((record) => record.pid === 7000, dir)).toEqual(['b2.json']);
    expect(existsSync(path.join(dir, 'c3.json'))).toBe(true);
    // No folder yet: nothing to take away.
    expect(clearLocks(() => true, path.join(scratch, 'no such folder'))).toEqual([]);
  });
});

describe('the app window\'s icon', () => {
  it('is the app\'s own icon, from a file that is there', () => {
    const html = readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
    const href = /<link rel="icon" type="image\/png" href="([^"]+)" \/>/.exec(html)?.[1];
    expect(href).toBe('/src-tauri/icons/32x32.png');
    expect(existsSync(path.join(APP_DIR, href!))).toBe(true);
  });
});
