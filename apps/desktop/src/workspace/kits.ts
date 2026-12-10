/**
 * What the kit maker and the kit library hand the app (CLAUDE.md section 10, KITS.md). The kit
 * maker is a Python tool (tools/kits): it paints a kit's textures from a design and the pieces
 * of the real kit. The app does not paint and does not read folders. It asks its data source
 * for pictures of a design, for what is in the kit library, and for the colours of a picture,
 * so what is on screen is what the tool paints and what is on disk.
 */

import type { KitDesign, KitSponsorPlace, WorldClubCrest, WorldCrest } from '@compforge/engine';

/** A design as the kit maker is asked for its pictures: the shirt, and the crest, maker's logo and sponsors it has, as places of the kit library. */
export interface PreviewKitDesign extends KitDesign {
  crest?: string;
  maker?: { logo: string; color?: string };
  sponsors?: { logo: string; on: KitSponsorPlace; width?: number; at?: number; color?: string }[];
}

/** A design painted small, two pictures of it, each a PNG as a `data:` address. */
export interface KitPicture {
  /** The shirt's texture as the game has it: front, back, sleeves and side panels laid out flat, the sponsors painted in. */
  flat: string;
  /** The same texture put together as a shirt, front and back, with crest and maker's logo on the chest. */
  shirt: string;
}

/** What the dev server answers a preview with: the pictures in the order of the designs, each PNG in base64. */
export interface KitPreviewAnswer {
  pictures: { flat: string; shirt: string }[];
}

/** A PNG in base64 as an address an `<img>` can show. Nothing is fetched for it. */
export function pngAddress(base64: string): string {
  return `data:image/png;base64,${base64}`;
}

/** A picture of the kit library: its place (`clubs/20000 Al Ahly/home.jpg`), size in bytes and when it was last changed (milliseconds). */
export interface KitLibraryFile {
  place: string;
  size: number;
  at: number;
}

/** What is in the kit library (data/kits/library). */
export interface KitLibrary {
  /** The library's folder on this machine, to say where pictures go. */
  root: string;
  /** Every club's folder, by the team id its name starts with, with its pictures. */
  clubs: { team: number; folder: string; files: KitLibraryFile[] }[];
  /** The makers' logos and the sponsors' logos. */
  makers: KitLibraryFile[];
  sponsors: KitLibraryFile[];
}

/**
 * The names the app gives a picture of a real kit that it puts into a club's folder, one for each
 * kit slot from 0 to 4: home.png, away.jpg and so on. Each is the engine's name of the slot
 * (`kitSlotName`); a test holds the two together. Here, and not in project/kits.ts, so that the
 * dev server reads the same words without the engine.
 */
export const KIT_PICTURE_NAMES = ['home', 'away', 'goalkeeper', 'third', 'fourth'] as const;
export type KitPictureName = (typeof KIT_PICTURE_NAMES)[number];

/** The words a picture of a kit is known by in its club's folder, the kit's own name first: `home.jpg`, `away-back.png`, `gk.webp`. */
export const KIT_PICTURE_WORDS_OF: Readonly<Record<KitPictureName, readonly string[]>> = {
  home: ['home'],
  away: ['away'],
  goalkeeper: ['goalkeeper', 'keeper', 'gk'],
  third: ['third'],
  fourth: ['fourth'],
};

/** The kit a picture of a club's folder is of, by its file's name ("away-back.png" is the away kit's), or null. */
export function kitOfPicture(place: string): KitPictureName | null {
  const name = place.slice(place.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '').toLowerCase();
  for (const kit of KIT_PICTURE_NAMES) {
    if (KIT_PICTURE_WORDS_OF[kit].some((word) => name === word || (name.startsWith(word) && !/[a-z]/.test(name.charAt(word.length))))) return kit;
  }
  return null;
}

/** What a picture Samer gives the Kits screen is to be in the kit library, and so where it goes. */
export type LibraryAdd =
  /** A picture of the club's real kit of a slot: `clubs/<its folder>/<name>.png` (or .jpg, .webp: the file's own kind). */
  | { kind: 'reference'; team: number; club: string; slot: KitPictureName }
  /** The club's crest: `clubs/<its folder>/crest.png`. */
  | { kind: 'crest'; team: number; club: string }
  /** A maker's logo or a sponsor's logo: `makers/<name>.png`, `sponsors/<name>.png`. */
  | { kind: 'maker' | 'sponsor'; name: string };

/** The largest picture that goes into the library: a photo of a kit is a few MB. */
export const MAX_LIBRARY_PICTURE = 24 * 1024 * 1024;

/** The kind of file a picture is, by its first bytes: one of the three the library takes, or null. */
export function pictureKind(bytes: Uint8Array): 'png' | 'jpg' | 'webp' | null {
  const starts = (sig: readonly number[], at = 0): boolean => bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts([0xff, 0xd8, 0xff])) return 'jpg';
  // "RIFF", four bytes of size, "WEBP".
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  return null;
}

/**
 * How a picture to put in is asked of the dev server: what it is, and the place of the picture it
 * replaces (null for none: then nothing is written over). The picture's bytes are the body.
 */
export function libraryAddQuery(add: LibraryAdd, replace: string | null): string {
  const q = new URLSearchParams({ kind: add.kind });
  if (add.kind === 'reference' || add.kind === 'crest') {
    q.set('team', String(add.team));
    q.set('club', add.club);
    if (add.kind === 'reference') q.set('slot', add.slot);
  } else {
    q.set('name', add.name);
  }
  if (replace !== null) q.set('replace', replace);
  return q.toString();
}

/** What putting a picture into the kit library did. */
export interface LibraryAdded {
  /** Where it is now. */
  place: string;
  /** The picture it was put in place of, or null. A picture of a kit of another kind of file has another name, and the one it replaced is gone. */
  replaced: string | null;
  /** Its size, as the kit maker read it; null when the kit maker could not look at it. */
  width: number | null;
  height: number | null;
  /** What the kit maker says looks wrong in it, or that it could not look at it. */
  warnings: string[];
  /** Said when the app drew the picture again in another kind of file first ("a WebP picture, saved as PNG"). */
  converted?: string;
}

/** One of the main colours of a picture: what the tool read, its share of the picture, and whether it may be the picture's background. */
export interface PictureColor {
  color: string;
  share: number;
  background?: boolean;
}

/**
 * The crests the scraper read from the clubs' Wikipedia pages ("Read the crests" on the Kits and
 * Import screens), every club of the world database with its crest; or why there are none to show.
 */
export type CrestsLoad =
  | { state: 'ready'; file: string; clubs: WorldClubCrest[] }
  | { state: 'none'; file: string | null; message: string };

/** How a club's crest.png in the kit library stands against its crest from Wikipedia. */
export type CrestInLibrary = 'none' | 'same' | 'other';

/**
 * A crest from Wikipedia that had no see-through background, with the white around it cleared by the kit maker (Samer,
 * 9 Dec 2026: "Clear the background"): the colour cleared, how much of the picture it was, and what looks wrong in it.
 */
export interface CrestCleared {
  color: string;
  share: number;
  warnings: string[];
}

/** A crest's picture for the screen, and how the club's crest.png stands against it. */
export interface CrestPicture {
  /** The picture as a `data:` address: what would go into the folder, so the cleared one where it was cleared. */
  address: string;
  library: CrestInLibrary;
  /** Its white was cleared: the picture is the one that goes in. */
  cleared?: CrestCleared;
  /** It has no see-through background and cannot be cleared: the kit maker's words why. */
  refused?: string;
}

/** What the dev server answers a crest's picture with. */
export interface CrestPictureAnswer {
  type: string;
  base64: string;
  library: CrestInLibrary;
  cleared?: CrestCleared;
  refused?: string;
}

/** What putting a crest into the kit library did: where it is, whether another crest.png went, and the crest as the world database has it now. */
export interface CrestUse {
  place: string;
  replaced: boolean;
  crest: WorldCrest;
}

/**
 * What one team's crest from Wikipedia came to when the button for every team asked for it (Samer, 10 Dec 2026: "a
 * button that uses every team['s] crest.png available ... instead of me having to click"). A team it passes over is an
 * answer that says why, not an error, so one call after another goes through every team.
 */
export type CrestPut =
  /** It is the team's crest.png now, and marked as his: written (`replaced`: in place of another picture), with its white cleared or not. */
  | { outcome: 'in'; place: string; replaced: boolean; cleared: boolean; crest: WorldCrest }
  /** Its crest.png is this very picture already: only marked as his. */
  | { outcome: 'same'; place: string; crest: WorldCrest }
  /** Its folder has a crest.png of another picture, and the call did not say to replace it: nothing is written. */
  | { outcome: 'other'; place: string }
  /** Its white was cleared, and the kit maker says to look at it ("some white inside it went see-through too"): not put in unless the call says so. `picture` is the cleared PNG, in base64. */
  | { outcome: 'look'; warnings: string[]; picture: string }
  /** The kit maker would refuse it, even with its white cleared: its words why. */
  | { outcome: 'refused'; why: string }
  /** The world database has no picture of its crest: none was read, or its page gave none. */
  | { outcome: 'none'; why: string };

/** What Samer has said yes to for one team, beyond what the button does by itself: replacing another crest.png, a crest to look at. */
export interface CrestAllow {
  replace: boolean;
  look: boolean;
}
