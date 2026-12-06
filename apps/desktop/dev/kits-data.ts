/**
 * Dev-only: the kit maker for the app (CLAUDE.md section 10).
 *
 * The kit maker is a Python tool (tools/kits). The UI cannot start a program and makes no
 * network calls, so its own local dev server runs the tool here:
 *
 *   POST /__kits/preview          `{ "designs": [<design>, ...] }`: each design painted small,
 *                                 as the flat texture and as a shirt, PNG in base64. A design
 *                                 is painted once: its pictures are kept in data/kits/preview.
 *   POST /__kits/paint/<folder>   paint the kits the export `exports/<folder>` lists (its
 *                                 kits.json) into its kits folder, a folder for each team.
 *                                 Answers with the tool's own report. Nothing is painted over.
 *
 * Like the other dev plugins this exists only in the Vite dev server (`apply: 'serve'`). The
 * built desktop app cannot run the tool yet: there the command line does
 * (`npm run kits -- paint <export>`).
 *
 * The tool is started without a shell, and with arguments this file makes itself: a file of
 * designs it wrote, or the folder of an export whose name was checked. It reads the sample
 * kit set (reference/kits) and never changes it. What it writes goes into data/kits/preview
 * or into the export's own folder, never into the reference data.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import type { KitPreviewAnswer } from '../src/workspace/kits.ts';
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

/** The edge of the flat picture, in pixels. The shirt is as high as half of it. */
export const PREVIEW_SIZE = 512;
/** A screen shows a club's kits, or one kit of every club of a league: never more designs than this at once. */
export const MAX_DESIGNS = 96;
/** The pictures kept in data/kits/preview before the oldest go. */
const MAX_PICTURES = 1200;
const PREVIEW_TIMEOUT = 2 * 60 * 1000;
/** A kit at full size takes about a quarter of a second (Egypt's 60 in 16 seconds). The time allowed is for many leagues at once on a slow machine. */
const PAINT_TIMEOUT = 30 * 60 * 1000;
/** A few dozen designs of a few lines each. */
const MAX_BODY = 256 * 1024;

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

/** A design as the tool reads it, with nothing left out, so that one design is written one way. */
export interface PreviewDesign {
  pattern: string;
  colors: { body: string; second: string; trim: string };
  sleeves: 'body' | 'second';
  panels: 'body' | 'second';
  mirror: boolean;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
/** A pattern's name. Which patterns there are is the tool's to say. */
const PATTERN = /^[a-z]{1,24}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What a preview call has to say: a list of designs, each a pattern and colours. The shorts and the number of a kit are not painted and not read. */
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
    designs.push({ pattern: raw.pattern, colors: { body: body_, second: second ?? body_, trim: trim ?? body_ }, sleeves, panels, mirror: raw.mirror === true });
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

/** The name a design's pictures are kept under: the same design, tool and sample give the same name. */
export function designKey(design: PreviewDesign, stamp: string, size: number = PREVIEW_SIZE): string {
  const { pattern, colors, sleeves, panels, mirror } = design;
  const words = JSON.stringify([stamp, size, pattern, colors.body, colors.second, colors.trim, sleeves, panels, mirror]);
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
  const argv = [TOOL, ...(sample === null ? [] : ['--sample', sample]), ...args];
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
 * Paint the kits an export lists into its kits folder, and hand back the tool's report. The
 * export is `<exports>/<folder>`, by the same rules as a file of an export: a plain folder
 * name, never inside the reference data.
 */
export function paintExport(folder: string, exportsDir: string = exportsRoot(), referenceDir: string = REFERENCE): Promise<string> {
  const list = exportTarget(exportsDir, referenceDir, folder, KITS_FILE);
  if ('error' in list) return Promise.reject(new Error(list.error));
  if (!existsSync(list.path)) return Promise.reject(new Error(`${list.path} is not there: this export lists no kits to paint`));
  return inTurn(() => runTool(['paint', path.dirname(list.path)], PAINT_TIMEOUT));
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
        const failed = (e: unknown): void => say(500, e instanceof Error ? e.message : String(e));
        if (req.method !== 'POST') return say(405, 'the kit maker is asked with POST');
        // Both calls start a program. Only the app's own page may: a page from anywhere else is turned away.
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
        if (parts.length !== 1 || parts[0] !== 'preview') return say(400, 'bad request');

        const chunks: Buffer[] = [];
        let size = 0;
        let refused = false;
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY) {
            if (!refused) say(413, 'that is too long to be a list of designs');
            refused = true;
            return;
          }
          chunks.push(chunk);
        });
        req.on('error', () => {
          if (!refused) say(400, 'the designs did not arrive whole');
          refused = true;
        });
        req.on('end', () => {
          if (refused) return;
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            return say(400, 'designs are sent as JSON');
          }
          const asked = parsePreview(body);
          if ('error' in asked) return say(400, asked.error);
          previewKits(asked.designs).then((answer) => {
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.setHeader('cache-control', 'no-store');
            res.end(JSON.stringify(answer));
          }, failed);
          return undefined;
        });
        return undefined;
      });
    },
  };
}
