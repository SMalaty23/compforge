/**
 * Where the raw file bytes come from.
 *
 * In the app that is Tauri: Rust commands that read the reference folders and one that
 * writes a file of an export into a new folder (src-tauri/src/lib.rs). The UI makes no
 * network calls (CLAUDE.md section 2). The `fetch` calls below exist only in development
 * builds, where `npm run dev` in a plain browser tab asks the local Vite server for the
 * same things (dev/reference-data.ts, dev/world-data.ts, dev/kits-data.ts). They are compiled
 * out of the real app.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { WorldData } from '@compforge/engine';
import {
  libraryAddQuery, pngAddress, type CrestAllow, type CrestPicture, type CrestPictureAnswer, type CrestPut, type CrestsLoad, type CrestUse, type KitLibrary, type KitPicture,
  type KitPreviewAnswer, type LibraryAdd, type LibraryAdded, type PictureColor, type PreviewKitDesign,
} from './kits.ts';
import { NO_OFFER, NO_READING, type Decision, type ReadingAsk, type ReadingOffer, type ReadingState, type WorldLoad } from './world.ts';

export type DataKind = 'compdata' | 'db';

export interface DataListing {
  compdataDir: string;
  dbDir: string;
  /** File names without `.txt`. */
  compdata: string[];
  db: string[];
}

export interface DataSource {
  /** Shown in the footer, so it is always clear where the data on screen came from. */
  label: string;
  list(): Promise<DataListing>;
  read(kind: DataKind, name: string): Promise<Uint8Array>;
  /**
   * Write one file of an export into `exports/<folder>/`. `name` is the file's place in
   * that folder, written with `/`: at the top (`project.json`) or in one of the export's own
   * two folders (`compdata/compobj.txt`, `squadfiles/teams.txt`). Never overwrites, and never
   * writes anywhere else. Returns the full path of the file that was written.
   */
  write(folder: string, name: string, bytes: Uint8Array): Promise<string>;
  /** What `data/world.db` holds, with every club looked up in the game (CLAUDE.md section 9). Reading writes nothing. */
  world(): Promise<WorldLoad>;
  /** Write Samer's word on one real club into the world database, and hand back the world afterwards. */
  decideClub(clubId: string, decision: Decision): Promise<WorldLoad>;
  /**
   * The world as a snapshot of the world database has it (CLAUDE.md section 9), with what is
   * decided about clubs today laid over it: a snapshot holds the real world and nothing of the game.
   */
  snapshot(id: string): Promise<WorldData>;
  /**
   * Have the scraper read the real world: "Check for updates", a country, crests, national teams (Samer, 9 Dec
   * 2026: the scraper is a part of CompForge, on buttons). It is the one thing that reaches the network, and only
   * when Samer presses a button: the scraper asks one page at a time and keeps a snapshot when something changed.
   * Answers at once with where the reading stands; rejects with a sentence while another one runs. `from` is the
   * address of the screen it is started from.
   */
  startReading(ask: ReadingAsk, from: string): Promise<ReadingState>;
  /** Where the reading stands now: the one that runs, or the last one. */
  readingState(): Promise<ReadingState>;
  /** Stop the reading that runs. */
  stopReading(): Promise<ReadingState>;
  /** What each button would read: the countries the scraper knows, their seeds, how many national teams. */
  readingOffer(): Promise<ReadingOffer>;
  /** A bundle file written by hand, put into the world database by the scraper, which checks it first. */
  loadBundle(name: string, bytes: Uint8Array): Promise<ReadingState>;
  /**
   * Pictures of kit designs, in their order, as the kit maker paints them (CLAUDE.md section 10):
   * the app does not paint. The shirt of a design is read, with its crest, maker's logo and sponsors;
   * its shorts and numbers are not painted.
   */
  previewKits(designs: readonly PreviewKitDesign[]): Promise<KitPicture[]>;
  /**
   * What is in the kit library (KITS.md: the pictures a real kit is made from), with a folder made
   * for each of these clubs that has none yet. Nothing else in the library is written.
   */
  kitLibrary(clubs: readonly { team: number; name: string }[]): Promise<KitLibrary>;
  /** A picture of the kit library by its place, as an address an `<img>` can show. */
  kitLibraryPicture(place: string): Promise<string>;
  /** The main colours of a picture of the kit library, as the kit maker reads them. */
  kitColors(place: string): Promise<PictureColor[]>;
  /**
   * Samer's pick on the Kits screen: a picture into the kit library, as what `add` says (a picture
   * of a club's real kit, its crest, a maker's or a sponsor's logo). Nothing is written over unless
   * `replace` names the picture it goes in place of. Rejects with a sentence, and the dev server's
   * status (`status`): 409 when another picture is where it would go.
   */
  addKitPicture(add: LibraryAdd, replace: string | null, bytes: Uint8Array): Promise<LibraryAdded>;
  /**
   * Have the kit maker paint the kits an export lists (its kits.json) into its `kits` folder, a
   * folder for each team. `folder` is the export's folder under `exports/`. Returns the kit
   * maker's own report. Nothing is painted over.
   */
  paintKits(folder: string): Promise<string>;
  /** Every club of the world database with the crest the scraper read from its Wikipedia page (KITS.md). Reading writes nothing. */
  crests(): Promise<CrestsLoad>;
  /** A club's crest from Wikipedia, and how its crest.png in the kit library stands against it. `team` is the team id CompForge made the club as. */
  crestPicture(club: string, team: number): Promise<CrestPicture>;
  /**
   * Samer's click on "Use it as its crest": the crest into the club's folder of the kit library as
   * crest.png. A crest.png of another picture is replaced only with `replace` (his second click).
   */
  useCrest(club: string, team: number, name: string, replace: boolean): Promise<CrestUse>;
  /**
   * One team of the button that puts every team's crest from Wikipedia in (Samer, 10 Dec 2026): the same as his click,
   * but a team it passes over is an answer that says why. Another crest.png is replaced, and a crest the kit maker says to
   * look at goes in, only where `allow` says he said yes.
   */
  putCrest(club: string, team: number, name: string, allow: CrestAllow): Promise<CrestPut>;
}

/** The desktop window has no command that reads the world database yet (it would be a fifth Rust command). */
const NO_WORLD_IN_THE_WINDOW = 'The desktop window cannot read the world database yet. Start CompForge with CompForge.cmd (or "npm run ui") to use this screen.';
/** Nor one that starts the scraper, which is a Python tool. */
export const NO_READING_IN_THE_WINDOW = 'The desktop window cannot start the scraper yet. Start CompForge with CompForge.cmd (or "npm run ui") to read the real world.';
/** Nor one that starts the kit maker, which is a Python tool. */
const NO_KITS_IN_THE_WINDOW = 'The desktop window cannot run the kit maker yet. Start CompForge with CompForge.cmd (or "npm run ui"), or paint an export from the command line: npm run kits -- paint <the export\'s folder>';

const tauriSource: DataSource = {
  label: 'desktop app',
  list: () => invoke<DataListing>('list_data'),
  read: async (kind, name) => new Uint8Array(await invoke<ArrayBuffer>('read_data_file', { kind, name })),
  // The bytes travel as the raw body of the call; the two names go in headers.
  write: (folder, name, bytes) => invoke<string>('write_export_file', bytes, { headers: { 'x-export-folder': folder, 'x-export-file': name } }),
  world: async () => ({ state: 'none', file: null, message: NO_WORLD_IN_THE_WINDOW }),
  decideClub: async () => {
    throw new Error(NO_WORLD_IN_THE_WINDOW);
  },
  snapshot: async () => {
    throw new Error(NO_WORLD_IN_THE_WINDOW);
  },
  startReading: async () => {
    throw new Error(NO_READING_IN_THE_WINDOW);
  },
  readingState: async () => NO_READING,
  stopReading: async () => NO_READING,
  readingOffer: async () => NO_OFFER,
  loadBundle: async () => {
    throw new Error(NO_READING_IN_THE_WINDOW);
  },
  previewKits: async () => {
    throw new Error(NO_KITS_IN_THE_WINDOW);
  },
  paintKits: async () => {
    throw new Error(NO_KITS_IN_THE_WINDOW);
  },
  kitLibrary: async () => {
    throw new Error(NO_KITS_IN_THE_WINDOW);
  },
  kitLibraryPicture: async () => {
    throw new Error(NO_KITS_IN_THE_WINDOW);
  },
  kitColors: async () => {
    throw new Error(NO_KITS_IN_THE_WINDOW);
  },
  addKitPicture: async () => {
    throw new Error(NO_KITS_IN_THE_WINDOW);
  },
  crests: async () => ({ state: 'none', file: null, message: NO_WORLD_IN_THE_WINDOW }),
  crestPicture: async () => {
    throw new Error(NO_WORLD_IN_THE_WINDOW);
  },
  useCrest: async () => {
    throw new Error(NO_WORLD_IN_THE_WINDOW);
  },
  putCrest: async () => {
    throw new Error(NO_WORLD_IN_THE_WINDOW);
  },
};

/** A call to the dev server's world database: its JSON answer, or its own words on why there is none. */
async function askWorld<T>(what: string, body: unknown): Promise<T> {
  const res = await fetch(`/__world/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

/** A call to the dev server's kit maker: its JSON answer, or its own words on why there is none. */
async function askKits<T>(what: string, body: unknown): Promise<T> {
  const res = await fetch(`/__kits/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

/** The dev server's answer about the world database, or its own words on why there is none. */
async function worldReply(res: Response): Promise<WorldLoad> {
  if (!res.ok) throw new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`);
  return (await res.json()) as WorldLoad;
}

async function readingReply(res: Response): Promise<ReadingState> {
  if (!res.ok) throw new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`);
  return (await res.json()) as ReadingState;
}

const devServerSource: DataSource = {
  label: 'dev server',
  list: async () => {
    const res = await fetch('/__reference/list');
    if (!res.ok) throw new Error(`dev server: ${res.status} ${res.statusText}`);
    return (await res.json()) as DataListing;
  },
  read: async (kind, name) => {
    const res = await fetch(`/__reference/${kind}/${encodeURIComponent(name)}`);
    if (!res.ok) throw new Error(`dev server: ${name}.txt: ${res.status} ${res.statusText}`);
    return new Uint8Array(await res.arrayBuffer());
  },
  write: async (folder, name, bytes) => {
    // The file's own folder, when it has one, is a part of the address.
    const file = name.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(`/__export/${encodeURIComponent(folder)}/${file}`, { method: 'POST', body: bytes as BodyInit });
    const text = await res.text();
    if (!res.ok) throw new Error(text || `dev server: ${res.status} ${res.statusText}`);
    return text;
  },
  world: async () => worldReply(await fetch('/__world')),
  decideClub: async (club, decision) =>
    worldReply(await fetch('/__world/decide', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ club, decision }) })),
  snapshot: async (id) => {
    const res = await fetch(`/__world/snapshot/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`);
    return ((await res.json()) as { world: WorldData }).world;
  },
  startReading: async (ask, from) =>
    readingReply(await fetch('/__world/reading', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ask, from }) })),
  readingState: async () => readingReply(await fetch('/__world/reading')),
  stopReading: async () => readingReply(await fetch('/__world/reading/stop', { method: 'POST' })),
  readingOffer: async () => {
    const res = await fetch('/__world/offer');
    if (!res.ok) throw new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`);
    return (await res.json()) as ReadingOffer;
  },
  loadBundle: async (name, bytes) => readingReply(await fetch(`/__world/load?name=${encodeURIComponent(name)}`, { method: 'POST', body: bytes as BodyInit })),
  previewKits: async (designs) => {
    const answer = await askKits<KitPreviewAnswer>('preview', { designs });
    return answer.pictures.map((p) => ({ flat: pngAddress(p.flat), shirt: pngAddress(p.shirt) }));
  },
  kitLibrary: (clubs) => askKits<KitLibrary>('library', { clubs }),
  kitLibraryPicture: async (place) => {
    const picture = await askKits<{ type: string; base64: string }>('picture', { place });
    return `data:${picture.type};base64,${picture.base64}`;
  },
  kitColors: async (place) => (await askKits<{ colors: PictureColor[] }>('colors', { place })).colors,
  addKitPicture: async (add, replace, bytes) => {
    const res = await fetch(`/__kits/add?${libraryAddQuery(add, replace)}`, { method: 'POST', body: bytes as BodyInit });
    if (!res.ok) throw Object.assign(new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`), { status: res.status });
    return (await res.json()) as LibraryAdded;
  },
  paintKits: async (folder) => {
    const res = await fetch(`/__kits/paint/${encodeURIComponent(folder)}`, { method: 'POST' });
    const text = await res.text();
    if (!res.ok) throw new Error(text || `dev server: ${res.status} ${res.statusText}`);
    return text;
  },
  crests: async () => {
    const res = await fetch('/__world/crests');
    if (!res.ok) throw new Error((await res.text()) || `dev server: ${res.status} ${res.statusText}`);
    return (await res.json()) as CrestsLoad;
  },
  crestPicture: async (club, team) => {
    const answer = await askWorld<CrestPictureAnswer>('crest', { club, team });
    return {
      address: `data:${answer.type};base64,${answer.base64}`, library: answer.library,
      ...(answer.cleared !== undefined ? { cleared: answer.cleared } : {}), ...(answer.refused !== undefined ? { refused: answer.refused } : {}),
    };
  },
  useCrest: (club, team, name, replace) => askWorld<CrestUse>('crest/use', { club, team, name, replace }),
  putCrest: (club, team, name, allow) => askWorld<CrestPut>('crest/put', { club, team, name, replace: allow.replace, look: allow.look }),
};

/**
 * The address the desktop app was asked to open on (the `COMPFORGE_START` environment
 * variable, e.g. `#/bracket/UEFA/C223`), or null. A browser tab has its own address bar.
 */
export async function startRoute(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return (await invoke<string | null>('start_route')) ?? null;
  } catch {
    return null;
  }
}

/** Why this window cannot have the scraper read the real world, or null where it can. */
export function readingBlocker(): string | null {
  return isTauri() ? NO_READING_IN_THE_WINDOW : null;
}

export function currentSource(): DataSource {
  if (isTauri()) return tauriSource;
  if (import.meta.env.DEV) return devServerSource;
  throw new Error('CompForge reads its data through the desktop app. Open it with "npm run app" instead of a browser.');
}
