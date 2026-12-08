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

/** One of the main colours of a picture: what the tool read, its share of the picture, and whether it may be the picture's background. */
export interface PictureColor {
  color: string;
  share: number;
  background?: boolean;
}

/**
 * The crests the scraper read from the clubs' Wikipedia pages (`npm run scraper -- crests EG`),
 * every club of the world database with its crest; or why there are none to show.
 */
export type CrestsLoad =
  | { state: 'ready'; file: string; clubs: WorldClubCrest[] }
  | { state: 'none'; file: string | null; message: string };

/** How a club's crest.png in the kit library stands against its crest from Wikipedia. */
export type CrestInLibrary = 'none' | 'same' | 'other';

/** A crest's picture for the screen, and how the club's crest.png stands against it. */
export interface CrestPicture {
  /** A PNG as a `data:` address. */
  address: string;
  library: CrestInLibrary;
}

/** What the dev server answers a crest's picture with. */
export interface CrestPictureAnswer {
  type: string;
  base64: string;
  library: CrestInLibrary;
}

/** What putting a crest into the kit library did: where it is, whether another crest.png went, and the crest as the world database has it now. */
export interface CrestUse {
  place: string;
  replaced: boolean;
  crest: WorldCrest;
}
