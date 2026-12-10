/**
 * Dev-only: `data/world.db` for the Import screen (CLAUDE.md section 9).
 *
 * The world database is a SQLite file that the scraper fills. The UI cannot read SQLite and
 * makes no network calls, so its own local dev server reads the file here, looks every club
 * up in the game's tables (the engine's matcher) and hands the result over as JSON:
 *
 *   GET  /__world                what the file holds, with every club looked up, and the
 *                                snapshots that are kept next to it. Writes nothing.
 *   GET  /__world/snapshot/<id>  the world as a snapshot has it, with what is decided about
 *                                clubs today laid over it. Writes nothing.
 *   POST /__world/decide         `{ "club": "<id>", "decision": <team id> | null | "auto" }`:
 *                                Samer's word on one club. It is written into the file together
 *                                with what the matcher found, so the command line sees the same
 *                                (`compforge world show`).
 *   POST /__world/reading        `{ "kind": ..., "from": "#/..." }`: have the scraper read (dev/readings.ts:
 *                                "Check for updates", a country, its leagues found on Wikipedia, crests,
 *                                national teams; Samer, 9 Dec 2026: the scraper is a part of CompForge, on
 *                                buttons). Answers at once with where the reading stands; 409 while one runs.
 *   GET  /__world/reading        where it stands now.
 *   POST /__world/reading/stop   stop the reading that runs.
 *   GET  /__world/offer          what each button would read: the countries the scraper knows, their seeds,
 *                                how many national teams. Writes nothing.
 *   POST /__world/load?name=     a bundle written by hand, the file as the body: kept next to the database,
 *                                then loaded by the scraper, which checks it first.
 *   GET  /__world/crests         every club of the file with its crest, as the scraper read
 *                                it from the club's Wikipedia page (KITS.md). Writes nothing.
 *   POST /__world/crest          `{ "club": "<id>", "team": 20001 }`: that crest's picture, and
 *                                how the club's crest.png in the kit library stands against it.
 *                                Writes nothing.
 *   POST /__world/crest/use      `{ "club", "team", "name", "replace": false }`: Samer's click on
 *                                "Use it as its crest". The picture is copied into the club's
 *                                folder of the kit library as crest.png, and marked as his in the
 *                                file. A crest.png that is another picture is replaced only when
 *                                the call says `"replace": true` (his second click).
 *   POST /__world/crest/put      `{ "club", "team", "name", "replace": false, "look": false }`: the
 *                                same for one team of the button that puts every team's crest in
 *                                (Samer, 10 Dec 2026). A team it passes over is an answer that says
 *                                why (`CrestPut`), not an error: another crest.png is replaced only
 *                                with `"replace": true`, a crest the kit maker says to look at goes
 *                                in only with `"look": true`.
 *
 * A reading is the one thing here that reaches the network, and this server does not do it
 * itself: it starts the scraper (tools/scraper), which asks one page at a time, obeys
 * robots.txt and stops when a page is refused (CLAUDE.md section 9). The scraper is started
 * without a shell, with arguments dev/readings.ts makes itself: the file, the command, checked
 * country codes and league titles. Nothing starts one but a POST from the app's own page.
 *
 * Like dev/reference-data.ts this exists only in the Vite dev server (`apply: 'serve'`).
 * The built desktop app has no world database yet: that takes a Rust command of its own.
 * `reference/` is only ever read. What is written is the world database, and by the scraper
 * what it keeps next to it (the pages, the bundles, the snapshots, the crests); and, on
 * Samer's click (or his button for every team), a club's crest.png in the kit library.
 */
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { fcIndex, matchWorld, withMatches, type Db, type FcIndex, type WorldCrest, type WorldData } from '@compforge/engine';
import {
  approveCrest, approveNationalCrest, crestPath, decideClub, isSnapshotId, isWorldTable, loadDbDir, matchWorldFile, readCrest, readCrestPicture, readCrests, readNationalCrest, readNationalCrests,
  readSnapshot, readWorld, WorldDbError, worldSnapshots,
} from '@compforge/engine/node';
import type { CrestInLibrary, CrestPictureAnswer, CrestPut, CrestsLoad, CrestUse } from '../src/workspace/kits.ts';
import type { Decision, WorldLoad } from '../src/workspace/world.ts';
import { libraryRoot, listLibrary, runTool } from './kits-data.ts';
import { keepBundle, MAX_BUNDLE, parseReadingAsk, readingOffer, readings } from './readings.ts';

const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const GAME_DB = path.join(REPO, 'reference', 'db');

/** The game's tables the matcher reads, and its clubs indexed for it. */
export interface Game {
  db: Db;
  fc: FcIndex;
}

export function loadGame(dbDir: string = GAME_DB): Game {
  const { db } = loadDbDir(dbDir, isWorldTable);
  return { db, fc: fcIndex(db) };
}

/** Where the world database is: `COMPFORGE_WORLD` when it is set, else `data/world.db` in the repo. */
export function worldFile(): string {
  const set = process.env.COMPFORGE_WORLD;
  return set !== undefined && set !== '' ? path.resolve(set) : path.join(REPO, 'data', 'world.db');
}

/**
 * The world as the app shows it: read from the file, every club looked up in the game.
 * Nothing is written. A file that is not there, or that this version cannot read, is an
 * answer too: it says what to do.
 */
export function worldAnswer(file: string, game: Game): WorldLoad {
  try {
    const world = readWorld(file);
    return { state: 'ready', file, world: withMatches(world, matchWorld(world, game.fc)), snapshots: worldSnapshots(file) };
  } catch (e) {
    if (e instanceof WorldDbError) return { state: 'none', file, message: e.message };
    throw e;
  }
}

/**
 * The world as a snapshot has it, for setting a project against the reading it was built from.
 * A snapshot holds the real world and nothing of the game, so what is known about its clubs
 * today is laid over it: which club of the game each is, as the file says now, and for a club
 * the file no longer has, what the matcher finds. Nothing is written.
 */
export function snapshotAnswer(file: string, game: Game, id: string): { world: WorldData } | { error: string } {
  if (!isSnapshotId(id)) return { error: `"${id}" is not the id of a snapshot` };
  try {
    const then = readSnapshot(file, id);
    const looked = withMatches(then, matchWorld(then, game.fc));
    const today = readWorld(file);
    const now = withMatches(today, matchWorld(today, game.fc));
    const clubNow = new Map(now.clubs.map((c) => [c.id, c]));
    const nationNow = new Map(now.countries.map((c) => [c.id, c.fcNationId]));
    return {
      world: {
        countries: looked.countries.map((c) => ({ ...c, fcNationId: nationNow.get(c.id) ?? c.fcNationId })),
        competitions: looked.competitions,
        clubs: looked.clubs.map((c) => {
          const same = clubNow.get(c.id);
          return same ? { ...c, match: same.match, candidates: same.candidates } : c;
        }),
        ...(looked.nationalTeams !== undefined ? { nationalTeams: looked.nationalTeams } : {}),
      },
    };
  } catch (e) {
    if (e instanceof WorldDbError) return { error: e.message };
    throw e;
  }
}

/** What a decision call has to say: the club, and a team id, null or "auto". */
export function parseDecision(body: unknown): { club: string; decision: Decision } | { error: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { error: 'a decision is a JSON object: { "club": "...", "decision": ... }' };
  const { club, decision } = body as { club?: unknown; decision?: unknown };
  if (typeof club !== 'string' || club === '' || club.length > 200) return { error: '"club" has to be the id of a club of the world database' };
  if (decision === null || decision === 'auto') return { club, decision };
  if (typeof decision === 'number' && Number.isInteger(decision) && decision > 0) return { club, decision };
  return { error: '"decision" has to be a team id, null (not in the game) or "auto" (take it back)' };
}

/**
 * Write one decision and hand back the world afterwards. A team id has to be a club of the
 * game. The matcher runs again, because a decision can move another club (one club of the
 * game is one real club), and what it found is written with the decision.
 */
export function decide(file: string, game: Game, club: string, decision: Decision): WorldLoad | { error: string } {
  if (typeof decision === 'number' && !game.fc.byTeam.has(decision)) return { error: `the game has no club with team id ${decision}` };
  try {
    decideClub(file, club, decision);
    return { state: 'ready', file, world: matchWorldFile(file, game.db).world, snapshots: worldSnapshots(file) };
  } catch (e) {
    if (e instanceof WorldDbError) return { error: e.message };
    throw e;
  }
}

// -- crests: from the clubs' Wikipedia pages into the kit library ---------------------------

/** Every club of the world database with its crest, for the Kits screen. Nothing is written. */
export function crestsAnswer(file: string): CrestsLoad {
  try {
    // A national team's badge is offered as a club's crest is (Samer, 9 Dec 2026: its kits and crest are "Like made clubs").
    return { state: 'ready', file, clubs: [...readCrests(file), ...readNationalCrests(file)] };
  } catch (e) {
    if (e instanceof WorldDbError) return { state: 'none', file, message: e.message };
    throw e;
  }
}

/**
 * What a crest call has to say: a club of the world database and the team id CompForge made it as; to use it, the club's
 * name and whether to replace. `look`, for the button that puts every team's crest in: a crest the kit maker says to look
 * at goes in too (Samer has seen it).
 */
export interface CrestAsk {
  club: string;
  team: number;
  name: string;
  replace: boolean;
  look?: boolean;
}

export function parseCrestAsk(body: unknown): CrestAsk | { error: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { error: 'a crest is asked for as { "club": "...", "team": ... }' };
  const { club, team, name, replace, look } = body as Record<string, unknown>;
  if (typeof club !== 'string' || club === '' || club.length > 200) return { error: '"club" has to be the id of a club of the world database' };
  if (typeof team !== 'number' || !Number.isInteger(team) || team <= 0) return { error: '"team" has to be the team id of the club CompForge made' };
  if (name !== undefined && (typeof name !== 'string' || name.length > 200)) return { error: '"name" has to be the club\'s name' };
  if (replace !== undefined && typeof replace !== 'boolean') return { error: '"replace" is true or false' };
  if (look !== undefined && typeof look !== 'boolean') return { error: '"look" is true or false' };
  return { club, team, name: typeof name === 'string' ? name : String(team), replace: replace === true, ...(look === true ? { look: true } : {}) };
}

/** A club's crest.png in the kit library, when its folder has one: the folder's place and the file. */
function libraryCrest(root: string, team: number): { folder: string; file: string } | null {
  const folder = listLibrary(root).clubs.find((c) => c.team === team);
  if (folder === undefined) return null;
  return { folder: folder.folder, file: path.join(root, ...folder.folder.split('/'), 'crest.png') };
}

function compared(file: string, bytes: Buffer): CrestInLibrary {
  if (!existsSync(file) || !statSync(file).isFile()) return 'none';
  return readFileSync(file).equals(bytes) ? 'same' : 'other';
}

/** A crest from Wikipedia with no see-through background, with the white around it cleared by the kit maker. */
export interface ClearedCrest {
  bytes: Buffer;
  /** The colour that was cleared, and how much of the picture it was. */
  color: string;
  share: number;
  /** What looks wrong in it, in the kit maker's words. */
  warnings: string[];
}

/** How a picture of a crest is cleared: the kit maker's `clear`, or a stand-in in tests. `refused` is the kit maker's own words why not. */
export type ClearCrest = (picture: string) => Promise<ClearedCrest | { refused: string }>;

/**
 * The kit maker's `clear` (Samer, 9 Dec 2026: "Clear the background"): a crest on white, with the white around it
 * made see-through, as a PNG. Written into a folder of its own in the system's temporary folder, read, and taken out.
 */
export const clearWithKitMaker: ClearCrest = async (picture) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'compforge-crest-'));
  try {
    const out = path.join(dir, 'crest.png');
    const said = await runTool(['clear', picture, out], 60_000);
    const answer = JSON.parse(said) as { color: string; share: number; warnings: string[] };
    return { bytes: readFileSync(out), color: answer.color, share: answer.share, warnings: answer.warnings };
  } catch (e) {
    if ((e as { refused?: boolean }).refused === true) return { refused: e instanceof Error ? e.message : String(e) };
    throw e;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** A JPEG is kept as one (`.jpg`), anything else the scraper keeps is a PNG. */
const pictureType = (crestFile: string): string => (crestFile.endsWith('.jpg') ? 'image/jpeg' : 'image/png');

/**
 * A crest's picture for the screen, and how the club's crest.png stands against it. Nothing is written into the library.
 * A crest with no see-through background is shown as it would go in: with its white cleared (`cleared`), or as it is
 * with why it cannot be (`refused`).
 */
export async function crestPictureAnswer(file: string, root: string, club: string, team: number, clear: ClearCrest = clearWithKitMaker): Promise<CrestPictureAnswer | { error: string; status: number }> {
  try {
    const crest = readCrest(file, club) ?? readNationalCrest(file, club);
    if (crest === null || crest.file === null) return { error: `The world database has no crest picture of ${club}`, status: 404 };
    const bytes = readCrestPicture(file, crest);
    const there = libraryCrest(root, team);
    const library = (shown: Buffer): CrestInLibrary => (there === null ? 'none' : compared(there.file, shown));
    if (crest.seeThrough === true) return { type: pictureType(crest.file), base64: bytes.toString('base64'), library: library(bytes) };
    const cleared = await clear(crestPath(file, crest));
    if ('refused' in cleared) return { type: pictureType(crest.file), base64: bytes.toString('base64'), library: library(bytes), refused: cleared.refused };
    return {
      type: 'image/png', base64: cleared.bytes.toString('base64'), library: library(cleared.bytes),
      cleared: { color: cleared.color, share: cleared.share, warnings: cleared.warnings },
    };
  } catch (e) {
    if (e instanceof WorldDbError) return { error: e.message, status: 409 };
    throw e;
  }
}

/**
 * One team's crest from Wikipedia into its folder of the kit library as crest.png, and marked as Samer's in the world
 * database: what his click on "Use it as its crest" does, and what the button that puts every team's crest in does for
 * each team (Samer, 10 Dec 2026). A crest with no see-through background goes in with the white around it cleared by the
 * kit maker (Samer, 9 Dec 2026: "Clear the background"). Passed over, with nothing written, and the answer says why:
 *
 *   - a crest the world database has no picture of (`none`), or one the kit maker would refuse even so (`refused`);
 *   - a crest.png of another picture, unless the call says to replace it (`other`; Samer, 10 Dec 2026: "One more button");
 *   - a crest whose white was cleared and that the kit maker says to look at, unless the call says it was looked at
 *     (`look`, with the cleared picture; Samer, 10 Dec 2026: "Show them, one button").
 *
 * A crest.png that is this picture already is only marked (`same`). The club's folder is made when it has none, as the
 * library makes one for every made club. What is checked first is Claude's: another crest.png before a crest to look at,
 * so that nothing of Samer's own is replaced on the word "Put these in too".
 */
export async function putCrest(file: string, root: string, ask: CrestAsk, clear: ClearCrest = clearWithKitMaker): Promise<CrestPut | { error: string; status: number }> {
  try {
    const club = readCrest(file, ask.club);
    const national = club === null ? readNationalCrest(file, ask.club) : null;
    const crest = club ?? national;
    if (crest === null) return { outcome: 'none', why: 'no crest has been read for it from Wikipedia yet' };
    if (crest.file === null || crest.sha256 === null) return { outcome: 'none', why: crest.note ?? 'its Wikipedia page gave none' };
    if (crest.seeThrough === true && crest.note !== null) return { outcome: 'refused', why: crest.note };
    let bytes = readCrestPicture(file, crest);
    let warnings: string[] = [];
    if (crest.seeThrough !== true) {
      const cleared = await clear(crestPath(file, crest));
      if ('refused' in cleared) return { outcome: 'refused', why: cleared.refused };
      bytes = cleared.bytes;
      warnings = cleared.warnings;
    }
    const there = libraryCrest(root, ask.team) ?? libraryCrest(listLibrary(root, [{ team: ask.team, name: ask.name }]).root, ask.team);
    if (there === null) return { error: `The kit library has no folder for team ${ask.team}`, status: 500 };
    const place = `${there.folder}/crest.png`;
    const sha256 = crest.sha256;
    const approve = (): WorldCrest => (national !== null ? approveNationalCrest(file, ask.club, sha256) : approveCrest(file, ask.club, sha256));
    const before = compared(there.file, bytes);
    if (before === 'same') return { outcome: 'same', place, crest: approve() };
    if (before === 'other' && !ask.replace) return { outcome: 'other', place };
    if (warnings.length > 0 && ask.look !== true) return { outcome: 'look', warnings, picture: bytes.toString('base64') };
    // Written whole or not at all: the kit maker never finds half a crest.
    const part = `${there.file}.part`;
    try {
      writeFileSync(part, bytes);
      renameSync(part, there.file);
    } finally {
      rmSync(part, { force: true });
    }
    return { outcome: 'in', place, replaced: before === 'other', cleared: crest.seeThrough !== true, crest: approve() };
  } catch (e) {
    if (e instanceof WorldDbError) return { error: e.message, status: 409 };
    throw e;
  }
}

/**
 * Samer's click on "Use it as its crest": `putCrest` for one team he has looked at, so a crest the kit maker says to look
 * at goes in. What it passes over is refused with nothing written, in the words it always had: a crest.png of another
 * picture is replaced only when the call says so (his second click).
 */
export async function useCrest(file: string, root: string, ask: CrestAsk, clear: ClearCrest = clearWithKitMaker): Promise<CrestUse | { error: string; status: number }> {
  const put = await putCrest(file, root, { ...ask, look: true }, clear);
  if ('error' in put) return put;
  switch (put.outcome) {
    case 'in':
      return { place: put.place, replaced: put.replaced, crest: put.crest };
    case 'same':
      return { place: put.place, replaced: false, crest: put.crest };
    case 'other':
      return { error: `${put.place} is there already, and it is another picture. Only a second click puts the crest from Wikipedia in its place.`, status: 409 };
    case 'refused':
      return { error: put.why, status: 409 };
    case 'look':
      // Not with `look` set: kept for the switch to say every answer.
      return { error: put.warnings.join(' '), status: 409 };
    case 'none':
      return { error: `The world database has no crest picture of ${ask.club}`, status: 404 };
  }
}

/** The JSON body of a call, or why there is none. */
function jsonBody(req: IncomingMessage, max: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let refused = false;
    const refuse = (status: number, message: string): void => {
      if (!refused) reject(Object.assign(new Error(message), { status }));
      refused = true;
    };
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) return refuse(413, 'that is too long to be asked of the world database');
      chunks.push(chunk);
    });
    req.on('error', () => refuse(400, 'the call did not arrive whole'));
    req.on('end', () => {
      if (refused) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        refuse(400, 'the world database is asked in JSON');
      }
    });
  });
}

/** The bytes of a call, or why there are none: a file of up to `max` bytes. */
function rawBody(req: IncomingMessage, max: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let refused = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) {
        if (!refused) reject(Object.assign(new Error('that file is too large to be a bundle'), { status: 413 }));
        refused = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', () => {
      if (!refused) reject(Object.assign(new Error('the file did not arrive whole'), { status: 400 }));
      refused = true;
    });
    req.on('end', () => {
      if (!refused) resolve(new Uint8Array(Buffer.concat(chunks)));
    });
  });
}

/** A decision is a few words of JSON. Anything much longer is not one. */
const MAX_BODY = 16 * 1024;

export function worldData(): Plugin {
  // The game's tables are read once: they are the read-only reference export.
  let game: Game | undefined;
  const theGame = (): Game => (game ??= loadGame());
  const reading = readings(worldFile);

  return {
    name: 'compforge-world-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__world', (req, res) => {
        const say = (status: number, message: string): void => {
          res.statusCode = status;
          res.setHeader('content-type', 'text/plain; charset=utf-8');
          res.end(message);
        };
        const send = (answer: WorldLoad): void => {
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(answer));
        };
        const failed = (e: unknown): void => say(500, e instanceof Error ? e.message : String(e));
        const parts = new URL(req.url ?? '/', 'http://localhost').pathname.split('/').filter((p) => p !== '');

        if (parts.length === 0) {
          if (req.method !== 'GET') return say(405, 'the world database is read with GET');
          try {
            return send(worldAnswer(worldFile(), theGame()));
          } catch (e) {
            return failed(e);
          }
        }

        const json = (answer: unknown): void => {
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(answer));
        };
        // Only the app's own page may write or start a reading: a page from anywhere else is turned away.
        const origin = req.headers.origin;
        const foreign = origin !== undefined && new URL(origin).host !== req.headers.host;

        if (parts.length === 2 && parts[0] === 'snapshot') {
          if (req.method !== 'GET') return say(405, 'a snapshot is read with GET');
          try {
            const answer = snapshotAnswer(worldFile(), theGame(), parts[1]!);
            return 'error' in answer ? say(404, answer.error) : json(answer);
          } catch (e) {
            return failed(e);
          }
        }

        if (parts.length === 1 && parts[0] === 'crests') {
          if (req.method !== 'GET') return say(405, 'the crests are read with GET');
          try {
            return json(crestsAnswer(worldFile()));
          } catch (e) {
            return failed(e);
          }
        }

        if ((parts.length === 1 && parts[0] === 'crest') || (parts.length === 2 && parts[0] === 'crest' && (parts[1] === 'use' || parts[1] === 'put'))) {
          if (req.method !== 'POST') return say(405, 'a crest is asked for with POST');
          if (foreign) return say(403, 'crests are handed to the app only');
          const how = parts[1];
          jsonBody(req, MAX_BODY).then((body) => {
            const asked = parseCrestAsk(body);
            if ('error' in asked) return say(400, asked.error);
            const answer: Promise<CrestPictureAnswer | CrestUse | CrestPut | { error: string; status: number }> = how === 'use'
              ? useCrest(worldFile(), libraryRoot(), asked)
              : how === 'put' ? putCrest(worldFile(), libraryRoot(), asked) : crestPictureAnswer(worldFile(), libraryRoot(), asked.club, asked.team);
            return answer.then((a) => ('error' in a ? say(a.status, a.error) : json(a)));
          }).catch((e: unknown) => say((e as { status?: number }).status ?? 500, e instanceof Error ? e.message : String(e)));
          return undefined;
        }

        if (parts.length === 1 && parts[0] === 'offer') {
          if (req.method !== 'GET') return say(405, 'what can be read is asked with GET');
          try {
            return json(readingOffer(worldFile()));
          } catch (e) {
            return failed(e);
          }
        }

        if (parts[0] === 'reading' && (parts.length === 1 || (parts.length === 2 && parts[1] === 'stop'))) {
          if (req.method === 'GET' && parts.length === 1) return json(reading.state());
          if (req.method !== 'POST') return say(405, 'a reading is started and stopped with POST');
          if (foreign) return say(403, 'a reading is started by the app only');
          if (parts.length === 2) return json(reading.stop());
          jsonBody(req, MAX_BODY).then((body) => {
            const asked = parseReadingAsk(body);
            if ('error' in asked) return say(400, asked.error);
            const from = (body as { from?: unknown }).from;
            const answer = reading.start(asked, typeof from === 'string' && from.startsWith('#/') && from.length < 300 ? from : undefined);
            return 'error' in answer ? say(answer.status, answer.error) : json(answer);
          }).catch((e: unknown) => say((e as { status?: number }).status ?? 500, e instanceof Error ? e.message : String(e)));
          return undefined;
        }

        if (parts.length === 1 && parts[0] === 'load') {
          if (req.method !== 'POST') return say(405, 'a bundle is loaded with POST');
          if (foreign) return say(403, 'a bundle is loaded by the app only');
          const name = new URL(req.url ?? '/', 'http://localhost').searchParams.get('name') ?? 'bundle.json';
          rawBody(req, MAX_BUNDLE).then((bytes) => {
            if (reading.state().step === 'running') return say(409, 'A reading is running: wait for it to end, or stop it.');
            const kept = keepBundle(worldFile(), name, bytes);
            const answer = reading.start({ kind: 'load', name: path.basename(name) }, '#/import', kept);
            return 'error' in answer ? say(answer.status, answer.error) : json(answer);
          }).catch((e: unknown) => say((e as { status?: number }).status ?? 500, e instanceof Error ? e.message : String(e)));
          return undefined;
        }

        if (parts.length !== 1 || parts[0] !== 'decide') return say(400, 'bad request');
        if (req.method !== 'POST') return say(405, 'a decision is sent with POST');
        if (foreign) return say(403, 'decisions are written for the app only');

        const chunks: Buffer[] = [];
        let size = 0;
        let refused = false;
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BODY) {
            if (!refused) say(413, 'that is too long to be a decision');
            refused = true;
            return;
          }
          chunks.push(chunk);
        });
        req.on('error', () => {
          if (!refused) say(400, 'the decision did not arrive whole');
          refused = true;
        });
        req.on('end', () => {
          if (refused) return;
          let body: unknown;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            return say(400, 'a decision is sent as JSON');
          }
          const asked = parseDecision(body);
          if ('error' in asked) return say(400, asked.error);
          try {
            const answer = decide(worldFile(), theGame(), asked.club, asked.decision);
            if ('error' in answer) return say(400, answer.error);
            return send(answer);
          } catch (e) {
            return failed(e);
          }
        });
        return undefined;
      });
    },
  };
}
