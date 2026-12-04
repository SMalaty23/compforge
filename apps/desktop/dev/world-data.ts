/**
 * Dev-only: `data/world.db` for the Import screen (CLAUDE.md section 9).
 *
 * The world database is a SQLite file that the scraper fills. The UI cannot read SQLite and
 * makes no network calls, so its own local dev server reads the file here, looks every club
 * up in the game's tables (the engine's matcher) and hands the result over as JSON:
 *
 *   GET  /__world          what the file holds, with every club looked up. Writes nothing.
 *   POST /__world/decide   `{ "club": "<id>", "decision": <team id> | null | "auto" }`:
 *                          Samer's word on one club. It is written into the file together with
 *                          what the matcher found, so the command line sees the same
 *                          (`compforge world show`).
 *
 * Like dev/reference-data.ts this exists only in the Vite dev server (`apply: 'serve'`).
 * The built desktop app has no world database yet: that takes a Rust command of its own.
 * `reference/` is only ever read, and the one file that is written is the world database.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { fcIndex, matchWorld, withMatches, type Db, type FcIndex } from '@compforge/engine';
import { decideClub, isWorldTable, loadDbDir, matchWorldFile, readWorld, WorldDbError } from '@compforge/engine/node';
import type { Decision, WorldLoad } from '../src/workspace/world.ts';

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
    return { state: 'ready', file, world: withMatches(world, matchWorld(world, game.fc)) };
  } catch (e) {
    if (e instanceof WorldDbError) return { state: 'none', file, message: e.message };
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
    return { state: 'ready', file, world: matchWorldFile(file, game.db).world };
  } catch (e) {
    if (e instanceof WorldDbError) return { error: e.message };
    throw e;
  }
}

/** A decision is a few words of JSON. Anything much longer is not one. */
const MAX_BODY = 16 * 1024;

export function worldData(): Plugin {
  // The game's tables are read once: they are the read-only reference export.
  let game: Game | undefined;
  const theGame = (): Game => (game ??= loadGame());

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

        if (parts.length !== 1 || parts[0] !== 'decide') return say(400, 'bad request');
        if (req.method !== 'POST') return say(405, 'a decision is sent with POST');
        // Only the app's own page may write: a page from anywhere else is turned away.
        const origin = req.headers.origin;
        if (origin !== undefined && new URL(origin).host !== req.headers.host) return say(403, 'decisions are written for the app only');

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
