/**
 * Dev-only: the kit maker and the kit library for the app (CLAUDE.md section 10, KITS.md).
 *
 * The kit maker is a Python tool (tools/kits). The UI cannot start a program, read a folder or
 * make network calls, so its own local dev server does it here:
 *
 *   POST /__kits/library          `{ "clubs": [{ "team": 20000, "name": "Al Ahly" }, ...] }`:
 *                                 the kit library (data/kits/library), with a folder made for
 *                                 each of these clubs that has none yet. Answers with what is in
 *                                 it: the clubs' folders and their pictures, the makers' logos,
 *                                 the sponsors' logos, each file with its size and time.
 *   POST /__kits/picture          `{ "place": "clubs/20000 Al Ahly/home.jpg" }`: a picture of
 *                                 the library, in base64, for the screen to show.
 *   POST /__kits/colors           `{ "place": ... }`: the main colours of a picture of the
 *                                 library, read by the tool, for the screen to offer.
 *   POST /__kits/preview          `{ "designs": [<design>, ...] }`: each design painted small,
 *                                 as the flat texture and as a shirt, PNG in base64. A design
 *                                 is painted once: its pictures are kept in data/kits/preview.
 *   POST /__kits/paint/<folder>   paint the kits the export `exports/<folder>` lists (its
 *                                 kits.json) into its kits folder, a folder for each team, and
 *                                 write the crests of the clubs its crests.json lists into its
 *                                 crests folder as l<team id>.png. Answers with the tool's own
 *                                 report. Nothing is painted over.
 *
 * Like the other dev plugins this exists only in the Vite dev server (`apply: 'serve'`). The
 * built desktop app cannot run the tool yet: there the command line does
 * (`npm run kits -- paint <export>`).
 *
 * The tool is started without a shell, and with arguments this file makes itself: a file of
 * designs it wrote, a picture of the library whose place was checked, or the folder of an
 * export whose name was checked. It reads the sample kit set (reference/kits) and the kit
 * library and never changes them. What it writes goes into data/kits/preview or into the
 * export's own folder, never into the reference data. The library is written to only to make
 * a club's empty folder.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage } from 'node:http';
import type { Plugin } from 'vite';
import type { KitLibrary, KitLibraryFile, KitPreviewAnswer, PictureColor } from '../src/workspace/kits.ts';
import { exportsRoot, exportTarget } from './reference-data.ts';

const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const REFERENCE = path.join(REPO, 'reference');
const TOOL_DIR = path.join(REPO, 'tools', 'kits');
const TOOL = path.join(TOOL_DIR, 'kits.py');

/**
 * The file of an export that lists its kits: the engine's `KITS_FILE`, spelled out here as
 * the two export folders are in reference-data.ts (a running dev server keeps the engine it
 * started with). A test holds the two together.
 */
export const KITS_FILE = 'kits.json';
/** The file of an export that lists the clubs whose crests the kit maker writes: the engine's `CRESTS_FILE`, spelled out the same way. */
export const CRESTS_FILE = 'crests.json';

/** The edge of the flat picture, in pixels. The shirt is as high as half of it. */
export const PREVIEW_SIZE = 512;
/** A screen shows a club's kits, or one kit of every club of a league: never more designs than this at once. */
export const MAX_DESIGNS = 96;
/** The pictures kept in data/kits/preview before the oldest go. */
const MAX_PICTURES = 1200;
const PREVIEW_TIMEOUT = 2 * 60 * 1000;
const COLORS_TIMEOUT = 60 * 1000;
/** A kit at full size takes about a quarter of a second (Egypt's 60 in 16 seconds). The time allowed is for many leagues at once on a slow machine. */
const PAINT_TIMEOUT = 30 * 60 * 1000;
/** A few dozen designs of a few lines each, or the clubs of a few leagues. */
const MAX_BODY = 256 * 1024;
/** The largest picture of the library the screen is sent. */
const MAX_PICTURE = 24 * 1024 * 1024;

/** The program that runs the tool: `COMPFORGE_PYTHON` when it is set, else `python`, as the repo's own scripts start it. */
export function pythonCommand(): string {
  const set = process.env.COMPFORGE_PYTHON;
  return set !== undefined && set !== '' ? set : 'python';
}

/** Another sample kit set than reference/kits (`COMPFORGE_KITS_SAMPLE`), or null for the tool's own default. The tests set it. */
export function kitsSample(): string | null {
  const set = process.env.COMPFORGE_KITS_SAMPLE;
  return set !== undefined && set !== '' ? path.resolve(set) : null;
}

/** Where the pictures are kept: `COMPFORGE_KITS_PREVIEW` when it is set, else data/kits/preview in the repo. */
export function previewRoot(): string {
  const set = process.env.COMPFORGE_KITS_PREVIEW;
  return set !== undefined && set !== '' ? path.resolve(set) : path.join(REPO, 'data', 'kits', 'preview');
}

/** The kit library: `COMPFORGE_KITS_LIBRARY` when it is set, else data/kits/library in the repo, which is the tool's own default. */
export function libraryRoot(): string {
  const set = process.env.COMPFORGE_KITS_LIBRARY;
  return set !== undefined && set !== '' ? path.resolve(set) : path.join(REPO, 'data', 'kits', 'library');
}

// ---------------------------------------------------------------------------
// the kit library
// ---------------------------------------------------------------------------

/**
 * The kinds of picture the library holds and where: the engine's own shapes (`isLibraryPath`
 * in packages/engine/src/kits.ts), spelled out here like `KITS_FILE`. A test holds them together.
 */
export const LIBRARY_KINDS = {
  reference: { folder: 'clubs', deep: 3, ends: ['.png', '.jpg', '.jpeg', '.webp'] },
  crest: { folder: 'clubs', deep: 3, ends: ['.png'] },
  maker: { folder: 'makers', deep: 2, ends: ['.png'] },
  sponsor: { folder: 'sponsors', deep: 2, ends: ['.png'] },
} as const;
export type LibraryKind = keyof typeof LIBRARY_KINDS;
const PICTURE_ENDS = LIBRARY_KINDS.reference.ends;
// eslint-disable-next-line no-control-regex
const BAD_NAME = /[\u0000-\u001f\\/:*?"<>|]|^\.{1,2}$|[. ]$|^ /;

/** True when `value` is a place in the library where a picture of one of these kinds can be. */
export function isLibraryPlace(value: unknown, kinds: readonly LibraryKind[] = ['reference', 'crest', 'maker', 'sponsor']): value is string {
  if (typeof value !== 'string') return false;
  const parts = value.split('/');
  if (parts.some((part) => part === '' || BAD_NAME.test(part))) return false;
  const file = parts[parts.length - 1]!.toLowerCase();
  return kinds.some((kind) => {
    const { folder, deep, ends } = LIBRARY_KINDS[kind];
    return parts.length === deep && parts[0] === folder && (ends as readonly string[]).some((end) => file.length > end.length && file.endsWith(end));
  });
}

/** The file a place of the library names, or why there is none. */
export function libraryFile(root: string, place: unknown, kinds?: readonly LibraryKind[]): { path: string } | { error: string } {
  if (!isLibraryPlace(place, kinds)) return { error: `${JSON.stringify(place)} is not a place in the kit library` };
  const full = path.resolve(root, ...place.split('/'));
  const inside = path.relative(path.resolve(root), full);
  if (inside === '' || inside.startsWith('..') || path.isAbsolute(inside)) return { error: `${place} lies outside the kit library` };
  if (!existsSync(full) || !statSync(full).isFile()) return { error: `${place} is not in the kit library (${root})` };
  return { path: full };
}

/** A club's folder name: its team id and its name, without what a Windows file name cannot hold. */
export function clubFolderName(team: number, name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return clean === '' ? String(team) : `${team} ${clean}`;
}

/** The team id a club's folder is named by, or null when its name does not start with one. */
export function teamOfFolder(folder: string): number | null {
  const m = /^(\d{1,9})(?: |$)/.exec(folder);
  return m === null ? null : Number(m[1]);
}

function filesIn(root: string, folder: string, ends: readonly string[]): KitLibraryFile[] {
  const dir = path.join(root, ...folder.split('/'));
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: KitLibraryFile[] = [];
  for (const name of names.sort((a, b) => a.localeCompare(b))) {
    const lower = name.toLowerCase();
    if (BAD_NAME.test(name) || !ends.some((end) => lower.length > end.length && lower.endsWith(end))) continue;
    try {
      const stat = statSync(path.join(dir, name));
      if (stat.isFile()) out.push({ place: `${folder}/${name}`, size: stat.size, at: Math.round(stat.mtimeMs) });
    } catch {
      // A file that went while it was being read is not there.
    }
  }
  return out;
}

/** The library as it is, with a folder made for each club given that has none yet (a folder that starts with its team id is its folder). */
export function listLibrary(root: string, clubs: readonly { team: number; name: string }[] = []): KitLibrary {
  for (const folder of ['clubs', 'makers', 'sponsors']) mkdirSync(path.join(root, folder), { recursive: true });
  const clubsDir = path.join(root, 'clubs');
  const folders = (): string[] => readdirSync(clubsDir).filter((name) => {
    try {
      return !BAD_NAME.test(name) && statSync(path.join(clubsDir, name)).isDirectory();
    } catch {
      return false;
    }
  });
  const known = new Set(folders().map(teamOfFolder).filter((t): t is number => t !== null));
  for (const club of clubs) {
    if (!Number.isInteger(club.team) || club.team <= 0 || known.has(club.team)) continue;
    mkdirSync(path.join(clubsDir, clubFolderName(club.team, club.name)), { recursive: true });
    known.add(club.team);
  }
  return {
    root,
    clubs: folders()
      .sort((a, b) => a.localeCompare(b))
      .flatMap((folder) => {
        const team = teamOfFolder(folder);
        return team === null ? [] : [{ team, folder: `clubs/${folder}`, files: filesIn(root, `clubs/${folder}`, PICTURE_ENDS) }];
      }),
    makers: filesIn(root, 'makers', LIBRARY_KINDS.maker.ends),
    sponsors: filesIn(root, 'sponsors', LIBRARY_KINDS.sponsor.ends),
  };
}

/** What the clubs of a library call asks for: their team ids and names. */
export function parseLibraryAsk(body: unknown): { clubs: { team: number; name: string }[] } | { error: string } {
  if (!isRecord(body) || !Array.isArray(body.clubs)) return { error: 'the library is asked for as { "clubs": [{ "team": ..., "name": ... }] }' };
  if (body.clubs.length > 2000) return { error: 'too many clubs at once' };
  const clubs: { team: number; name: string }[] = [];
  for (const [i, raw] of (body.clubs as unknown[]).entries()) {
    if (!isRecord(raw) || !Number.isInteger(raw.team) || (raw.team as number) <= 0 || typeof raw.name !== 'string' || raw.name.length > 200) {
      return { error: `club ${i + 1} has to be a team id and a name` };
    }
    clubs.push({ team: raw.team as number, name: raw.name });
  }
  return { clubs };
}

const PICTURE_TYPES: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/** A picture of the library as the screen gets it. */
export function readLibraryPicture(root: string, place: unknown): { type: string; base64: string } | { error: string } {
  const file = libraryFile(root, place);
  if ('error' in file) return file;
  const size = statSync(file.path).size;
  if (size > MAX_PICTURE) return { error: `${String(place)} is ${Math.round(size / 1024 / 1024)} MB; a picture of the library is shown up to ${MAX_PICTURE / 1024 / 1024} MB` };
  return { type: PICTURE_TYPES[path.extname(file.path).toLowerCase()] ?? 'application/octet-stream', base64: readFileSync(file.path).toString('base64') };
}

/** The main colours of a picture of the library, as the tool reads them. */
export function pictureColors(place: unknown, root: string = libraryRoot()): Promise<PictureColor[]> {
  const file = libraryFile(root, place, ['reference', 'crest']);
  if ('error' in file) return Promise.reject(new Error(file.error));
  return inTurn(async () => {
    const answer = JSON.parse(await runTool(['colors', file.path], COLORS_TIMEOUT)) as { colors: PictureColor[] };
    return answer.colors;
  });
}

// ---------------------------------------------------------------------------
// previews
// ---------------------------------------------------------------------------

/** A sponsor of a design as the tool reads it. */
export interface PreviewSponsor {
  logo: string;
  on: string;
  width?: number;
  at?: number;
  color?: string;
}

/** A design as the tool reads it, with nothing left out, so that one design is written one way; and its pieces, when it has them. */
export interface PreviewDesign {
  pattern: string;
  colors: { body: string; second: string; trim: string };
  sleeves: 'body' | 'second';
  panels: 'body' | 'second';
  mirror: boolean;
  crest?: string;
  maker?: { logo: string; color?: string };
  sponsors?: PreviewSponsor[];
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
/** A pattern's name. Which patterns there are is the tool's to say. */
const PATTERN = /^[a-z]{1,24}$/;
const SPONSOR_PLACES = ['front', 'back', 'sleeve_left', 'sleeve_right'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isShare = (v: unknown, least: number): boolean => typeof v === 'number' && Number.isFinite(v) && v >= least && v <= 1;

/** The pieces of a design to look at, checked; or why they are not. */
function previewPieces(raw: Record<string, unknown>, what: string): Pick<PreviewDesign, 'crest' | 'maker' | 'sponsors'> | { error: string } {
  const out: Pick<PreviewDesign, 'crest' | 'maker' | 'sponsors'> = {};
  if (raw.crest !== undefined) {
    if (!isLibraryPlace(raw.crest, ['crest'])) return { error: `${what}: the crest is not a place in the kit library` };
    out.crest = raw.crest;
  }
  if (raw.maker !== undefined) {
    const maker = raw.maker;
    if (!isRecord(maker) || !isLibraryPlace(maker.logo, ['maker'])) return { error: `${what}: the maker's logo is not a place in the kit library` };
    if (maker.color !== undefined && (typeof maker.color !== 'string' || !COLOR.test(maker.color))) return { error: `${what}: the colour of the maker's logo is written as #rrggbb` };
    out.maker = { logo: maker.logo, ...(maker.color !== undefined ? { color: (maker.color as string).toLowerCase() } : {}) };
  }
  if (raw.sponsors !== undefined) {
    if (!Array.isArray(raw.sponsors) || raw.sponsors.length > 8) return { error: `${what}: "sponsors" is a list of at most 8` };
    out.sponsors = [];
    for (const [i, s] of (raw.sponsors as unknown[]).entries()) {
      const who = `${what}, sponsor ${i + 1}`;
      if (!isRecord(s) || !isLibraryPlace(s.logo, ['sponsor']) || typeof s.on !== 'string' || !SPONSOR_PLACES.includes(s.on)) return { error: `${who}: a logo of the kit library and where it is` };
      if ((s.width !== undefined && !isShare(s.width, 0.05)) || (s.at !== undefined && !isShare(s.at, 0))) return { error: `${who}: width is from 0.05 to 1 and "at" from 0 to 1` };
      if (s.color !== undefined && (typeof s.color !== 'string' || !COLOR.test(s.color))) return { error: `${who}: a colour is written as #rrggbb` };
      out.sponsors.push({
        logo: s.logo, on: s.on,
        ...(s.width !== undefined ? { width: s.width as number } : {}), ...(s.at !== undefined ? { at: s.at as number } : {}),
        ...(s.color !== undefined ? { color: (s.color as string).toLowerCase() } : {}),
      });
    }
  }
  return out;
}

/** What a preview call has to say: a list of designs, each a pattern and colours, and its crest, maker's logo and sponsors when it has them. The shorts and the number of a kit are not painted and not read. */
export function parsePreview(body: unknown): { designs: PreviewDesign[] } | { error: string } {
  if (!isRecord(body) || !Array.isArray(body.designs)) return { error: 'a preview is asked for as { "designs": [...] }' };
  if (body.designs.length > MAX_DESIGNS) return { error: `at most ${MAX_DESIGNS} designs at once, got ${body.designs.length}` };
  const designs: PreviewDesign[] = [];
  for (const [i, raw] of (body.designs as unknown[]).entries()) {
    const what = `design ${i + 1}`;
    if (!isRecord(raw) || !isRecord(raw.colors)) return { error: `${what} has to be an object with a pattern and colours` };
    if (typeof raw.pattern !== 'string' || !PATTERN.test(raw.pattern)) return { error: `${what}: "pattern" has to be the name of a pattern` };
    const color = (key: string): string | undefined | null => {
      const value = (raw.colors as Record<string, unknown>)[key];
      if (value === undefined) return undefined;
      return typeof value === 'string' && COLOR.test(value) ? value.toLowerCase() : null;
    };
    const [body_, second, trim] = [color('body'), color('second'), color('trim')];
    if (body_ === undefined || body_ === null || second === null || trim === null) return { error: `${what}: a colour is written as #rrggbb, and the body colour has to be there` };
    const part = (key: 'sleeves' | 'panels'): 'body' | 'second' | null => {
      const value = raw[key];
      return value === undefined || value === 'body' ? 'body' : value === 'second' ? 'second' : null;
    };
    const [sleeves, panels] = [part('sleeves'), part('panels')];
    if (sleeves === null || panels === null) return { error: `${what}: sleeves and panels are "body" or "second"` };
    if (raw.mirror !== undefined && typeof raw.mirror !== 'boolean') return { error: `${what}: "mirror" is true or false` };
    const pieces = previewPieces(raw, what);
    if ('error' in pieces) return pieces;
    designs.push({ pattern: raw.pattern, colors: { body: body_, second: second ?? body_, trim: trim ?? body_ }, sleeves, panels, mirror: raw.mirror === true, ...pieces });
  }
  return { designs };
}

/**
 * What the pictures of a design depend on besides the design: the tool's own code and the
 * sample kit set it paints from. When either changes, every design is painted again.
 */
export function toolStamp(): string {
  const newest = (dir: string, ending: string): number => {
    try {
      return Math.max(0, ...readdirSync(dir).filter((f) => f.endsWith(ending)).map((f) => statSync(path.join(dir, f)).mtimeMs));
    } catch {
      return 0;
    }
  };
  const sample = kitsSample() ?? path.join(REFERENCE, 'kits');
  return [newest(path.join(TOOL_DIR, 'compforge_kits'), '.py'), newest(sample, '.png'), sample].join('|');
}

/** The pictures of the library a design is painted with, each with its size and time, so that a picture that changed is painted again. */
function piecesStamp(design: PreviewDesign, root: string): string[] {
  const places = [design.crest, design.maker?.logo, ...(design.sponsors ?? []).map((s) => s.logo)].filter((p): p is string => p !== undefined);
  return places.map((place) => {
    const file = libraryFile(root, place);
    if ('error' in file) return `${place}:gone`;
    const stat = statSync(file.path);
    return `${place}:${stat.size}:${Math.round(stat.mtimeMs)}`;
  });
}

/** The name a design's pictures are kept under: the same design, pieces, tool and sample give the same name. */
export function designKey(design: PreviewDesign, stamp: string, size: number = PREVIEW_SIZE, root: string = libraryRoot()): string {
  const { pattern, colors, sleeves, panels, mirror, crest, maker, sponsors } = design;
  const words = JSON.stringify([stamp, size, pattern, colors.body, colors.second, colors.trim, sleeves, panels, mirror, crest ?? null, maker ?? null, sponsors ?? null, piecesStamp(design, root)]);
  return createHash('sha256').update(words).digest('hex').slice(0, 24);
}

/** What the tool said when it stopped, as one sentence for the screen. */
export function toolError(stderr: string, stdout: string): string {
  const lines = `${stderr}\n${stdout}`.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  // The tool's own sentences start with its name.
  const own = lines.filter((l) => l.startsWith('kits: ')).map((l) => l.slice('kits: '.length));
  if (own.length > 0) return own.join(' ');
  if (lines.some((l) => /No module named ['"]PIL['"]/.test(l))) return 'The kit maker needs Pillow, the Python image library. Install it with: python -m pip install pillow';
  return lines.at(-1) ?? 'The kit maker stopped without saying why.';
}

/** Run the tool and hand back what it printed. Rejects with a sentence when it cannot run or says no. */
export function runTool(args: readonly string[], timeout: number): Promise<string> {
  const sample = kitsSample();
  const argv = [TOOL, ...(sample === null ? [] : ['--sample', sample]), '--library', libraryRoot(), ...args];
  return new Promise((resolve, reject) => {
    execFile(pythonCommand(), argv, { cwd: REPO, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error === null) return resolve(stdout.trim());
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reject(new Error(`The kit maker is a Python tool, and "${pythonCommand()}" was not found. Install Python 3.11 or newer with Pillow (python -m pip install pillow).`));
      }
      if (error.killed === true) return reject(new Error('The kit maker took too long and was stopped.'));
      return reject(new Error(toolError(stderr, stdout)));
    });
  });
}

/** One run of the tool at a time: two would paint the same pictures, and the tool takes a whole processor as it is. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

/** Take the oldest pictures out when there are too many. The ones that were just asked for stay. */
function trimPictures(root: string, keep: ReadonlySet<string>): void {
  let files: { name: string; at: number }[];
  try {
    files = readdirSync(root).filter((f) => f.endsWith('.png')).map((name) => ({ name, at: statSync(path.join(root, name)).mtimeMs }));
  } catch {
    return;
  }
  if (files.length <= MAX_PICTURES) return;
  files.sort((a, b) => a.at - b.at);
  for (const file of files.slice(0, files.length - MAX_PICTURES)) {
    if (keep.has(file.name.replace(/-(flat|shirt)\.png$/, ''))) continue;
    rmSync(path.join(root, file.name), { force: true });
  }
}

/**
 * The pictures of these designs, in their order. A design that was painted before is read
 * from where its pictures are kept; the others are painted in one run of the tool.
 */
export function previewKits(designs: readonly PreviewDesign[], size: number = PREVIEW_SIZE): Promise<KitPreviewAnswer> {
  return inTurn(async () => {
    const root = previewRoot();
    const stamp = toolStamp();
    const keys = designs.map((d) => designKey(d, stamp, size));
    const pictures = (key: string): [flat: string, shirt: string] => [path.join(root, `${key}-flat.png`), path.join(root, `${key}-shirt.png`)];
    const missing = [...new Set(keys)].filter((key) => !pictures(key).every((file) => existsSync(file)));
    if (missing.length > 0) {
      const work = mkdtempSync(path.join(os.tmpdir(), 'compforge-kits-'));
      try {
        const list = path.join(work, 'designs.json');
        writeFileSync(list, JSON.stringify({ designs: missing.map((key) => ({ key, ...designs[keys.indexOf(key)]! })) }));
        // Painted into a folder of their own first, so a picture that is kept is never a half-written one.
        const fresh = path.join(work, 'pictures');
        await runTool(['preview', list, '--out', fresh, '--size', String(size)], PREVIEW_TIMEOUT);
        mkdirSync(root, { recursive: true });
        for (const key of missing) {
          for (const name of [`${key}-flat.png`, `${key}-shirt.png`]) copyFileSync(path.join(fresh, name), path.join(root, name));
        }
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
      trimPictures(root, new Set(keys));
    }
    return {
      pictures: keys.map((key) => {
        const [flat, shirt] = pictures(key);
        return { flat: readFileSync(flat).toString('base64'), shirt: readFileSync(shirt).toString('base64') };
      }),
    };
  });
}

/**
 * Paint the kits an export lists into its kits folder and write the crests it lists into its
 * crests folder, and hand back the tool's report. The export is `<exports>/<folder>`, by the same
 * rules as a file of an export: a plain folder name, never inside the reference data.
 */
export function paintExport(folder: string, exportsDir: string = exportsRoot(), referenceDir: string = REFERENCE): Promise<string> {
  const list = exportTarget(exportsDir, referenceDir, folder, KITS_FILE);
  if ('error' in list) return Promise.reject(new Error(list.error));
  const crests = path.join(path.dirname(list.path), CRESTS_FILE);
  if (!existsSync(list.path) && !existsSync(crests)) {
    return Promise.reject(new Error(`${list.path} is not there, nor ${CRESTS_FILE}: this export lists no kits to paint and no crests to write`));
  }
  return inTurn(() => runTool(['paint', path.dirname(list.path)], PAINT_TIMEOUT));
}

/** The JSON body of a call, or why there is none. */
function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let refused = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        if (!refused) reject(Object.assign(new Error('that is too long to be asked of the kit maker'), { status: 413 }));
        refused = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () => {
      if (!refused) reject(Object.assign(new Error('the call did not arrive whole'), { status: 400 }));
      refused = true;
    });
    req.on('end', () => {
      if (refused) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('the kit maker is asked in JSON'), { status: 400 }));
      }
    });
  });
}

export function kitsData(): Plugin {
  return {
    name: 'compforge-kits-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__kits', (req, res) => {
        const say = (status: number, message: string): void => {
          res.statusCode = status;
          res.setHeader('content-type', 'text/plain; charset=utf-8');
          res.end(message);
        };
        const json = (answer: unknown): void => {
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(answer));
        };
        const failed = (e: unknown): void => say((e as { status?: number }).status ?? 500, e instanceof Error ? e.message : String(e));
        if (req.method !== 'POST') return say(405, 'the kit maker is asked with POST');
        // Every call starts a program or reads a folder. Only the app's own page may: a page from anywhere else is turned away.
        const origin = req.headers.origin;
        if (origin !== undefined && new URL(origin).host !== req.headers.host) return say(403, 'the kit maker runs for the app only');
        let parts: string[];
        try {
          parts = new URL(req.url ?? '/', 'http://localhost').pathname.split('/').filter((p) => p !== '').map(decodeURIComponent);
        } catch {
          return say(400, 'bad request');
        }

        if (parts.length === 2 && parts[0] === 'paint') {
          req.resume();
          paintExport(parts[1]!).then((report) => say(200, report), failed);
          return undefined;
        }
        if (parts.length !== 1 || !['preview', 'library', 'picture', 'colors'].includes(parts[0]!)) return say(400, 'bad request');
        const what = parts[0]!;
        readJson(req).then((body) => {
          try {
            answer(body);
          } catch (e) {
            failed(e);
          }
        }, failed);
        return undefined;

        function answer(body: unknown): void {
          if (what === 'library') {
            const asked = parseLibraryAsk(body);
            if ('error' in asked) return say(400, asked.error);
            return json(listLibrary(libraryRoot(), asked.clubs));
          }
          if (what === 'picture') {
            const picture = readLibraryPicture(libraryRoot(), isRecord(body) ? body.place : undefined);
            if ('error' in picture) return say(404, picture.error);
            return json(picture);
          }
          if (what === 'colors') {
            pictureColors(isRecord(body) ? body.place : undefined).then((colors) => json({ colors }), failed);
            return undefined;
          }
          const asked = parsePreview(body);
          if ('error' in asked) return say(400, asked.error);
          previewKits(asked.designs).then(json, failed);
          return undefined;
        }
      });
    },
  };
}
