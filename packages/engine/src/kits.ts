/**
 * Painted kits (CLAUDE.md §10, KITS.md). The kit maker (tools/kits) paints a kit's textures from
 * a design: a pattern and a few colours, with the club's crest, the maker's logo and the
 * sponsors' logos. This is the engine's side of it: what a design is, what a kit has to name
 * before it is written, the row of `teamkits` that goes with a painted kit, and the list of
 * kits an export asks the tool to paint (kits.json). Row and texture agree because both are
 * made from the same design.
 *
 * Samer's rule (KITS.md, 6 Dec 2026): every kit must look like the club's real kit. A plain
 * coloured shirt is a failure, never an output. So a kit is written only when it names its
 * pieces: the picture of the real kit it was made from, the club's crest, the maker's logo, its
 * sponsors (or the word that it has none) and the colour of its numbers. A kit that does not is
 * kept with the club and not written: its slot has the kit row of the club it is made like, as
 * a club without kits of its own has for every slot (Samer: "Export it unpainted, say so").
 * What exactly a kit has to name is Claude's reading of the rule (`kitNeeds`).
 *
 * What Samer decided (6 Dec 2026):
 *  - A painted kit's row is the row of the sample kit, the kit whose seam and fabric maps its
 *    textures reuse (Egypt's away kit), with the ids, the colours and the number colours its own.
 *  - The sample is a national team's kit, with a number on the chest and an armband only
 *    national teams have. A painted kit takes those cells from the home kit of the club it is
 *    made like.
 *  - The game finds a kit's textures by the club's own team id, so that id is in the row and in
 *    the names of the texture files.
 *  - Kit slots: 0 home, 1 away, 2 goalkeeper, 3 third, 4 fourth.
 *  - A sponsor is painted into the shirt's own texture; crest and maker's logo are textures of
 *    their own, which the game places.
 *  - The row names the club's league on the right sleeve (`jerseyrightsleevebadge`).
 *
 * What is read off the stock table (INFERRED, nobody has said it):
 *  - `teamcolorprim` and `teamcolorsec` are the two colours a shirt has most of, and their
 *    percent cells how much of the shirt's texture is in each. The sample kit's row says 93 and
 *    6, and its texture is 93.9% one grey and 6.1% dark trim and label. A shirt of one colour
 *    has it in both (440 kit rows of the game's teams).
 *  - `teamcolortert` is the colour of the shorts: nine of nine well-known kits (Dortmund's
 *    black, Brazil's blue, Liverpool's red ...).
 *  - Numbers and names are (220,220,220) on a dark shirt and (12,12,12) on a light one in 1,845
 *    of the 2,686 kit rows of the game's teams. Light numbers go with a shirt whose colour is
 *    darker than 148 of 255 (0.299 R + 0.587 G + 0.114 B): that line fits 91% of those rows.
 *
 * Everything else here is Claude's: the patterns, how a design is written, and the rule for a
 * number that is not named.
 */
import { columnIndex, type Table } from './db.ts';
import { toInt } from './util.ts';

/** The patterns the kit maker paints. */
export const KIT_PATTERNS = ['plain', 'stripes', 'hoops', 'halves', 'sash', 'chevron', 'pinstripes', 'centre', 'twin', 'quarters', 'checks', 'band', 'yoke', 'cross'] as const;
export type KitPattern = (typeof KIT_PATTERNS)[number];

/** What sleeves and side panels can be painted in. */
export type KitPartColor = 'body' | 'second';

/** A kit slot (`teamkittypetechid`) by name. Slots 5 to 9 are only on teams that are not in `teams`; what they are is not known. */
export const KIT_SLOTS = { home: 0, away: 1, goalkeeper: 2, third: 3, fourth: 4 } as const;
const SLOT_NAMES: Readonly<Record<number, string>> = { 0: 'home', 1: 'away', 2: 'goalkeeper', 3: 'third', 4: 'fourth' };

/** "home", "away", "goalkeeper", "third" or "fourth"; "kit 7" for a slot nobody has named. */
export function kitSlotName(slot: number): string {
  return SLOT_NAMES[slot] ?? `kit ${slot}`;
}

/** `year` of every kit row of stock (all 4,054), and so of a painted kit and of the names of its texture files. */
export const KIT_YEAR = 0;

/** The colours of a kit, each as `#rrggbb`. */
export interface KitColors {
  /** The shirt. */
  body: string;
  /** The pattern's other colour, and sleeves or side panels that are switched to it. Left out: the body colour. */
  second?: string;
  /** Cuffs, collar and the two strips beside the side panels. Left out: the body colour. */
  trim?: string;
  /** The shorts. Left out: the body colour. Also written into the kit row. */
  shorts?: string;
  /** Texture colours only. Socks follow the shirt and both accents follow the collar by default. */
  socks?: string;
  shortsTrim?: string;
  socksTrim?: string;
  /** Numbers and names. Left out: light on a dark shirt, dark on a light one, as most kits of the game have them. */
  number?: string;
}

/** How a shirt is painted. The same words as the kit maker's kits.json. */
export interface KitDesign {
  pattern: KitPattern;
  colors: KitColors;
  /** Left out: the body colour. */
  sleeves?: KitPartColor;
  /** Left out: the body colour. */
  panels?: KitPartColor;
  /** The other way round, for the two patterns that have a side: halves and sash. */
  mirror?: boolean;
}

/** Where on a shirt a sponsor's logo can be painted. The two sleeves are named as the texture lies, not as the shirt is worn. */
export const KIT_SPONSOR_PLACES = ['front', 'back', 'sleeve_left', 'sleeve_right'] as const;
export type KitSponsorPlace = (typeof KIT_SPONSOR_PLACES)[number];

/**
 * How wide a sponsor's logo is and where it sits when the kit does not say. `width` is a share
 * of the part it is on: of the front or back from side to side, of a sleeve round the arm. `at`
 * is how far its middle is from the shoulder: 0 at the shoulder line (a sleeve: where it meets
 * the shirt), 1 at the lower edge (a sleeve: the cuff). Claude's numbers, for Samer to change
 * kit by kit against the picture of the real kit.
 */
export const KIT_SPONSOR_DEFAULTS: Readonly<Record<KitSponsorPlace, { width: number; at: number }>> = {
  front: { width: 0.5, at: 0.4 },
  back: { width: 0.45, at: 0.78 },
  sleeve_left: { width: 0.3, at: 0.5 },
  sleeve_right: { width: 0.3, at: 0.5 },
};
/** The narrowest a sponsor's logo can be: below this nothing of it is left on the shirt. */
export const KIT_SPONSOR_MIN_WIDTH = 0.05;

/** A sponsor's logo on a shirt. It is painted into the shirt's own texture (Samer, 6 Dec 2026). */
export interface KitSponsor {
  /** Its picture in the kit library: `sponsors/<name>.png`, with a see-through background. */
  logo: string;
  on: KitSponsorPlace;
  /** Left out: `KIT_SPONSOR_DEFAULTS`. */
  width?: number;
  /** Left out: `KIT_SPONSOR_DEFAULTS`. */
  at?: number;
  /** The whole logo in this one colour (`#rrggbb`): its shape is kept, its own colours are not. Left out: its own colours. */
  color?: string;
}

/**
 * The pieces of a real kit. Each is a place in the kit library (`data/kits/library`), written
 * with forward slashes: `clubs/<the club's folder>/<file>`, `makers/<file>`, `sponsors/<file>`.
 * The engine checks how a place is written; whether the file is there is for whoever reads the
 * library, the app and the kit maker.
 */
export interface KitPieces {
  /** The picture of the real kit this design was made from: a png, jpg, jpeg or webp in the club's folder. */
  reference?: string;
  /** The club's crest: a png in the club's folder. */
  crest?: string;
  /** The maker's logo: `makers/<name>.png`. */
  maker?: string;
  /** The maker's logo in this one colour. Left out: the picture's own colours. */
  makerColor?: string;
  /** The sponsors on the shirt. An empty list says that the kit has none; left out, nobody has said. */
  sponsors?: readonly KitSponsor[];
}

/** One kit of a club. */
export interface ClubKit extends KitDesign {
  /** 0 home, 1 away, 2 goalkeeper, 3 third, 4 fourth. */
  slot: number;
  /** The pieces of the real kit. A kit is written only when it has them all (`kitNeeds`). */
  pieces?: KitPieces;
  /**
   * Made by the kit generator, not from a picture of the real kit. Samer, 9 Dec 2026: generated
   * kits are exported as kits, in their slots, with the club's crest when its folder has one, a
   * see-through maker's logo and no sponsor. So a generated kit needs nothing but the colour of
   * its numbers (`kitNeeds`); what pieces it names are used.
   */
  generated?: boolean;
}

/** A kit as its texture files name it: `jersey_<team>_<slot>_<year>_color.png`. */
export interface KitRef {
  team: number;
  slot: number;
  year: number;
}

/**
 * The sample kit set FET exported (reference/kits): Egypt's away kit, `teamkitid` 4667. Its
 * seam, material and fabric maps go out with every painted kit, so its row is the row a
 * painted kit's is made from (Samer, 6 Dec 2026).
 */
export const SAMPLE_KIT: KitRef = { team: 111130, slot: 1, year: 0 };

/**
 * The kits of a club. A kit that has all its pieces takes the place of the like-club's row for
 * its slot, or is one more row when the like-club has no kit for that slot. Every other row is
 * the like-club's, as it is for a club with no kits of its own.
 */
export interface ClubKits {
  /** The kit whose row every painted kit's row is made from: the kit of the sample set the textures are painted from. */
  like: KitRef;
  /** The kits, one for a slot. */
  kits: readonly ClubKit[];
}

/** A design with nothing left out. */
export interface PaintedKit {
  slot: number;
  pattern: KitPattern;
  colors: KitColors & Required<Pick<KitColors, 'second' | 'trim' | 'shorts' | 'number'>>;
  sleeves: KitPartColor;
  panels: KitPartColor;
  mirror: boolean;
}

/** A sponsor's logo with nothing left out but its colour, which is the picture's own when it is not named. */
export interface PaintedSponsor {
  logo: string;
  on: KitSponsorPlace;
  width: number;
  at: number;
  color?: string;
}

/**
 * The pieces of a kit that is written. A kit from a picture of the real kit has them all; a
 * generated kit has what it names, and no picture of the real kit.
 */
export interface RealPieces {
  /** Made by the kit generator (Samer, 9 Dec 2026), not from a picture of the real kit. */
  generated?: true;
  /** The picture of the real kit it was made from. Every kit has one but a generated kit. */
  reference?: string;
  /** The club's crest. Left out (a generated kit only): the kit maker writes a see-through one. */
  crest?: string;
  /** The maker's logo. Left out (a generated kit only): the kit maker writes a see-through one. */
  maker?: { logo: string; color?: string };
  sponsors: PaintedSponsor[];
}

/** A kit that is written and painted: one with all its pieces, or a generated one. */
export interface RealKit extends PaintedKit, RealPieces {}

/** What a kit can still need before it is written (KITS.md: crest, maker's logo, sponsors, design, number colours). */
export const KIT_NEEDS = ['reference', 'crest', 'maker', 'sponsors', 'number'] as const;
export type KitNeed = (typeof KIT_NEEDS)[number];

const NEED_WORDS: Readonly<Record<KitNeed, string>> = {
  reference: 'a picture of the real kit',
  crest: "the club's crest",
  maker: "the maker's logo",
  sponsors: 'its sponsors (or that it has none)',
  number: 'the colour of its numbers and names',
};

/** A need in words that finish "it still needs ...". */
export function describeKitNeed(need: KitNeed): string {
  return NEED_WORDS[need];
}

/** "a", "a and b", "a, b and c". */
function andList(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * What a club's kits still need, in words, kits that need the same said once: "the home, away
 * and goalkeeper kits need a picture of the real kit and the club's crest; the third kit needs
 * the maker's logo".
 */
export function describeKitsWaiting(waiting: readonly { slot: number; needs: readonly KitNeed[] }[]): string {
  const groups = new Map<string, number[]>();
  for (const kit of waiting) groups.set(kit.needs.join(' '), [...(groups.get(kit.needs.join(' ')) ?? []), kit.slot]);
  return [...groups.entries()].map(([needs, slots]) => {
    const what = needs.split(' ').filter((n) => n !== '').map((n) => describeKitNeed(n as KitNeed));
    return `the ${andList(slots.map(kitSlotName))} ${slots.length === 1 ? 'kit needs' : 'kits need'} ${andList(what)}`;
  }).join('; ');
}

/** The two colours most numbers of the game are written in. */
export const KIT_NUMBER_DARK = '#0c0c0c';
export const KIT_NUMBER_LIGHT = '#dcdcdc';
/** A shirt darker than this has light numbers (see the top of this file). */
const LIGHT_NUMBERS_BELOW = 148;

/**
 * How much of the shirt's texture each part of a design covers, in percent. Measured by the
 * kit maker on the sample kit set (`Painter.shares` in tools/kits); a test of the tool holds
 * these numbers against its own measure when the sample set is on the machine.
 */
export const KIT_COVERAGE = {
  /** Cuffs, collar and the two strips. */
  trim: 4.79,
  /** The label at the hem. It is the sample's own pixels, dark like the sample's trim, and is counted with the trim. */
  label: 1.29,
  /** Both sleeves, when they are in the second colour. */
  sleeves: 20.59,
  /** Both side panels, when they are in the second colour. */
  panels: 7.34,
  /** What a pattern paints in the second colour on front, back and hem. */
  pattern: { plain: 0, stripes: 13.14, hoops: 13.3, halves: 13.6, sash: 8.87, chevron: 1.37, pinstripes: 3.66, centre: 10.03, twin: 8.24, quarters: 13.6, checks: 13.61, band: 3.67, yoke: 4.15, cross: 3.52 },
  /** What a pattern paints in the second colour on sleeves that are in the body colour: the rings of a hooped shirt. */
  patternOnSleeves: { plain: 0, stripes: 0, hoops: 10.95, halves: 0, sash: 0, chevron: 0, pinstripes: 0, centre: 0, twin: 0, quarters: 0, checks: 0, band: 0, yoke: 0, cross: 0 },
} as const satisfies { pattern: Record<KitPattern, number>; patternOnSleeves: Record<KitPattern, number>; [part: string]: unknown };

/** The patterns that run on over the shoulders and down the back, where the number is. */
const ON_THE_BACK: ReadonlySet<KitPattern> = new Set(['stripes', 'hoops', 'halves', 'sash', 'pinstripes', 'centre', 'twin', 'quarters', 'checks']);

type Rgb = readonly [r: number, g: number, b: number];

const COLOR = /^#[0-9a-fA-F]{6}$/;

/** The folders of the kit library, and what a file in each has to end in. */
const LIBRARY = {
  reference: { folder: 'clubs', deep: 3, ends: ['.png', '.jpg', '.jpeg', '.webp'], shape: "clubs/<the club's folder>/<a png, jpg, jpeg or webp>" },
  crest: { folder: 'clubs', deep: 3, ends: ['.png'], shape: "clubs/<the club's folder>/<a png>" },
  maker: { folder: 'makers', deep: 2, ends: ['.png'], shape: 'makers/<a png>' },
  sponsor: { folder: 'sponsors', deep: 2, ends: ['.png'], shape: 'sponsors/<a png>' },
} as const;
/** The kinds of file the kit library holds. */
export type LibraryKind = keyof typeof LIBRARY;

/** A name no folder or file of the library can have: Windows refuses these characters, and a name that begins with a space or ends in a dot or a space. */
// eslint-disable-next-line no-control-regex
const BAD_NAME = /[\u0000-\u001f\\/:*?"<>|]|^\.{1,2}$|[. ]$|^ /;

/** True when `value` is a place in the kit library where a file of this kind can be. */
export function isLibraryPath(value: unknown, kind: LibraryKind): value is string {
  if (typeof value !== 'string') return false;
  const { folder, deep, ends } = LIBRARY[kind];
  const parts = value.split('/');
  if (parts.length !== deep || parts[0] !== folder) return false;
  if (parts.some((part) => part === '' || BAD_NAME.test(part))) return false;
  const file = parts[parts.length - 1]!.toLowerCase();
  return ends.some((end) => file.length > end.length && file.endsWith(end));
}
const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function rgbOf(color: string): Rgb {
  return [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
}

const luma = ([r, g, b]: Rgb): number => 0.299 * r + 0.587 * g + 0.114 * b;

/** The colour numbers are written in on this ground, when the kit does not name one. */
function readableOn(...ground: readonly string[]): string {
  const lightest = Math.max(...ground.map((c) => luma(rgbOf(c))));
  return lightest < LIGHT_NUMBERS_BELOW ? KIT_NUMBER_LIGHT : KIT_NUMBER_DARK;
}

/**
 * A kit with everything spelled out, checked. Throws with a sentence that says what to change;
 * `what` names the kit in it ("the home kit").
 */
export function paintedKit(kit: ClubKit, what = 'the kit'): PaintedKit {
  const fail = (msg: string): never => {
    throw new Error(`${what}: ${msg}`);
  };
  if (!isRecord(kit)) fail('it must be an object with a slot, a pattern and colours');
  if (!isInt(kit.slot) || SLOT_NAMES[kit.slot] === undefined) {
    fail(`the kit slot must be 0 (home), 1 (away), 2 (goalkeeper), 3 (third) or 4 (fourth), got ${JSON.stringify(kit.slot)}`);
  }
  const pattern: KitPattern = (KIT_PATTERNS as readonly unknown[]).includes(kit.pattern)
    ? kit.pattern
    : fail(`there is no pattern ${JSON.stringify(kit.pattern)}; the patterns are ${KIT_PATTERNS.join(', ')}`);
  if (!isRecord(kit.colors)) fail('"colors" must hold its colours: body, and second, trim, shorts and number when they differ');
  const color = (key: keyof KitColors, name: string): string | undefined => {
    const value: unknown = kit.colors[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !COLOR.test(value)) fail(`${name} ${JSON.stringify(value)} is not a colour; write it as #rrggbb`);
    return (value as string).toLowerCase();
  };
  const body = color('body', 'the body colour') ?? fail('it has no body colour');
  const second = color('second', 'the second colour') ?? body;
  const part = (key: 'sleeves' | 'panels'): KitPartColor => {
    const value: unknown = kit[key];
    if (value === undefined) return 'body';
    return value === 'body' || value === 'second' ? value : fail(`the ${key} are painted in the body colour or the second ("body", "second"), got ${JSON.stringify(value)}`);
  };
  if (kit.mirror !== undefined && typeof kit.mirror !== 'boolean') fail(`"mirror" is true or false, got ${JSON.stringify(kit.mirror)}`);
  if (kit.generated !== undefined && typeof kit.generated !== 'boolean') fail(`"generated" is true or false, got ${JSON.stringify(kit.generated)}`);
  const socks = color('socks', 'the sock colour');
  const shortsTrim = color('shortsTrim', 'the shorts trim');
  const socksTrim = color('socksTrim', 'the sock trim');
  const shorts = color('shorts', 'the colour of the shorts') ?? body;
  checkedPieces(kit.pieces, fail);
  return {
    slot: kit.slot,
    pattern,
    colors: {
      body,
      second,
      trim: color('trim', 'the trim colour') ?? body,
      shorts,
      ...(socks && { socks }),
      ...(shortsTrim && { shortsTrim }),
      ...(socksTrim && { socksTrim }),
      number: color('number', 'the colour of the numbers') ?? (ON_THE_BACK.has(pattern) ? readableOn(body, second) : readableOn(body)),
    },
    sleeves: part('sleeves'),
    panels: part('panels'),
    mirror: kit.mirror === true,
  };
}

/** A kit's pieces as they are written, checked: each place is one the library can have, each number in its range. */
function checkedPieces(pieces: unknown, fail: (msg: string) => never): Partial<RealPieces> {
  if (pieces === undefined) return {};
  if (!isRecord(pieces)) return fail('"pieces" must be an object: the picture of the real kit, the crest, the maker\'s logo and the sponsors');
  const place = (key: 'reference' | 'crest' | 'maker', name: string): string | undefined => {
    const value: unknown = pieces[key];
    if (value === undefined) return undefined;
    if (!isLibraryPath(value, key)) fail(`${name} ${JSON.stringify(value)} is not a place in the kit library; write it as ${LIBRARY[key].shape}`);
    return value as string;
  };
  const tint = (value: unknown, name: string): string | undefined => {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !COLOR.test(value)) fail(`${name} ${JSON.stringify(value)} is not a colour; write it as #rrggbb`);
    return (value as string).toLowerCase();
  };
  const out: Partial<RealPieces> = {};
  const reference = place('reference', 'the picture of the real kit');
  if (reference !== undefined) out.reference = reference;
  const crest = place('crest', 'the crest');
  if (crest !== undefined) out.crest = crest;
  const maker = place('maker', "the maker's logo");
  const makerColor = tint(pieces.makerColor, "the colour of the maker's logo");
  if (maker !== undefined) out.maker = { logo: maker, ...(makerColor !== undefined ? { color: makerColor } : {}) };
  const listed: unknown = pieces.sponsors;
  if (listed !== undefined) {
    if (!Array.isArray(listed)) return fail('"sponsors" must be a list; an empty one says that the kit has no sponsor');
    out.sponsors = listed.map((sponsor: unknown, i): PaintedSponsor => {
      const what = `sponsor ${i + 1}`;
      if (!isRecord(sponsor)) return fail(`${what} must be an object with its logo and where it is`);
      if (!isLibraryPath(sponsor.logo, 'sponsor')) fail(`the logo of ${what} ${JSON.stringify(sponsor.logo)} is not a place in the kit library; write it as ${LIBRARY.sponsor.shape}`);
      const on = (KIT_SPONSOR_PLACES as readonly unknown[]).includes(sponsor.on)
        ? (sponsor.on as KitSponsorPlace)
        : fail(`${what} is on ${JSON.stringify(sponsor.on)}; a sponsor is on one of ${KIT_SPONSOR_PLACES.join(', ')}`);
      const share = (key: 'width' | 'at', least: number, words: string): number => {
        const value: unknown = sponsor[key];
        if (value === undefined) return KIT_SPONSOR_DEFAULTS[on][key];
        if (typeof value !== 'number' || !(value >= least && value <= 1)) fail(`${words} of ${what} is a number from ${least} to 1, got ${JSON.stringify(value)}`);
        return value as number;
      };
      const color = tint(sponsor.color, `the colour of ${what}`);
      return {
        logo: sponsor.logo as string,
        on,
        width: share('width', KIT_SPONSOR_MIN_WIDTH, 'the width'),
        at: share('at', 0, 'the place ("at")'),
        ...(color !== undefined ? { color } : {}),
      };
    });
  }
  return out;
}

/**
 * What a kit still needs before it is written, in the order of `KIT_NEEDS`; nothing when it is
 * a real kit. Throws, like `paintedKit`, when the kit is not one that can be read at all.
 */
export function kitNeeds(kit: ClubKit, what = 'the kit'): KitNeed[] {
  paintedKit(kit, what);
  // A generated kit is written as it is (Samer, 9 Dec 2026); it only has to say what colour its numbers are.
  if (kit.generated === true) return kit.colors.number === undefined ? ['number'] : [];
  const pieces: KitPieces = kit.pieces ?? {};
  const needs: KitNeed[] = [];
  if (pieces.reference === undefined) needs.push('reference');
  if (pieces.crest === undefined) needs.push('crest');
  if (pieces.maker === undefined) needs.push('maker');
  if (pieces.sponsors === undefined) needs.push('sponsors');
  if (kit.colors.number === undefined) needs.push('number');
  return needs;
}

/** A kit that is written, with nothing left out (a generated one with the pieces it names), or null when it still needs something (`kitNeeds`). */
export function realKit(kit: ClubKit, what = 'the kit'): RealKit | null {
  if (kitNeeds(kit, what).length > 0) return null;
  const fail = (msg: string): never => {
    throw new Error(`${what}: ${msg}`);
  };
  const pieces = checkedPieces(kit.pieces, fail);
  return { ...paintedKit(kit, what), ...pieces, sponsors: pieces.sponsors ?? [], ...(kit.generated === true ? { generated: true } : {}) };
}

/** How much of the shirt's texture is in each colour of a design, in percent. The four add up to 100. */
export function kitShares(kit: Pick<PaintedKit, 'pattern' | 'sleeves' | 'panels'>): { body: number; second: number; trim: number; label: number } {
  // In hundredths, so that the four add up to 100 exactly.
  const of = (percent: number): number => Math.round(percent * 100);
  const second = of(KIT_COVERAGE.pattern[kit.pattern])
    + (kit.sleeves === 'second' ? of(KIT_COVERAGE.sleeves) : of(KIT_COVERAGE.patternOnSleeves[kit.pattern]))
    + (kit.panels === 'second' ? of(KIT_COVERAGE.panels) : 0);
  const trim = of(KIT_COVERAGE.trim);
  const label = of(KIT_COVERAGE.label);
  return { body: (10000 - second - trim - label) / 100, second: second / 100, trim: trim / 100, label: label / 100 };
}

/** What a painted kit's row says about its colours. */
export interface KitRowColors {
  /** The colour the shirt has most of, and how much of the texture it is, in whole percent. */
  prim: string;
  primPercent: number;
  /** The colour it has second most of. A shirt of one colour has it here too. */
  sec: string;
  secPercent: number;
  shorts: string;
  /** Numbers and names on the shirt. */
  number: string;
  /** The number on the shorts. */
  shortsNumber: string;
}

/** The colours a kit's row names, worked out from its design the way the sample kit's row fits its own texture. */
export function kitRowColors(kit: PaintedKit): KitRowColors {
  const shares = kitShares(kit);
  // The label is not painted. It is counted with the trim, as the sample's row counts it with its own dark trim.
  const parts: [color: string, share: number][] = [[kit.colors.body, shares.body], [kit.colors.second, shares.second], [kit.colors.trim, shares.trim + shares.label]];
  const byColor = new Map<string, number>();
  for (const [color, share] of parts) byColor.set(color, (byColor.get(color) ?? 0) + share);
  // The most first; of two colours with as much, the one that was named first.
  const ranked = [...byColor.entries()].sort((a, b) => b[1] - a[1]);
  const [prim, sec = prim] = ranked;
  // Whole percent, cut off: the sample's row says 93 for 93.9.
  const percent = (share: number): number => Math.floor(Math.round(share * 100) / 100);
  return {
    prim: prim![0],
    primPercent: percent(prim![1]),
    sec: sec![0],
    secPercent: percent(sec![1]),
    shorts: kit.colors.shorts,
    number: kit.colors.number,
    shortsNumber: readableOn(kit.colors.shorts),
  };
}

/** The cells a painted kit takes from the home kit of the club it is made like (Samer, 6 Dec 2026). */
export const KIT_CELLS_OF_LIKE_CLUB = ['jerseyfrontnumberplacementcode', 'captainarmband', 'armbandtype'] as const;

/** The cells of a kit row that hold the colour of numbers and names on the shirt. All five are one colour in the sample's row. */
const SHIRT_NUMBER_CELLS = ['jerseynumbercolorprim', 'jerseynumbercolorsec', 'jerseynumbercolorter', 'jerseynamecolor', 'jerseynameoutlinecolor'] as const;
const SHORTS_NUMBER_CELLS = ['shortsnumbercolorprim', 'shortsnumbercolorsec', 'shortsnumbercolorter'] as const;

const SLOT_COLUMN = 'teamkittypetechid';
const TEAM_COLUMN = 'teamtechid';

/** The cell that names the league whose patch is on the right sleeve (Samer, 6 Dec 2026: "Yes, right sleeve"). */
export const KIT_LEAGUE_PATCH_COLUMN = 'jerseyrightsleevebadge';

/**
 * The rows of a club's real kits, in slot order: the kits that have all their pieces, and no
 * other (`kitNeeds`). Each is the sample kit's row with the club as its team, its slot and
 * year, the colours of its design, the club's league on the right sleeve, and the cells of
 * `KIT_CELLS_OF_LIKE_CLUB` from the like-club's home kit. `teamkitid` is still the sample's:
 * whoever puts the rows into the table gives each its own. Every kit of the club is checked
 * first, written or not; an error is a sentence that says what to change.
 */
export function paintedKitRows(table: Table, club: { teamId: number; like: number; leagueId: number; kits: ClubKits }): { slot: number; row: string[] }[] {
  const fail = (msg: string): never => {
    throw new Error(msg);
  };
  const column = (name: string): number => {
    const at = columnIndex(table, name);
    return at === -1 ? fail(`${table.name}.txt has no "${name}" column`) : at;
  };
  const spec: unknown = club.kits;
  if (!isRecord(spec)) fail('"kits" must be an object: the sample kit the rows are made from ("like") and the kits');
  const like: unknown = club.kits.like;
  if (!isRecord(like) || !isInt(like.team) || !isInt(like.slot) || !isInt(like.year)) {
    fail(`the sample kit of its painted kits must name a team, a kit slot and a year, got ${JSON.stringify(like)}`);
  }
  const sample = club.kits.like;
  if (!isInt(club.leagueId)) fail(`the league whose patch its kits wear must be a whole number, got ${JSON.stringify(club.leagueId)}`);
  const listed: unknown = club.kits.kits;
  if (!Array.isArray(listed)) fail('its kits must be a list');
  const named = (kit: unknown, i: number): string => (isRecord(kit) && isInt(kit.slot) && SLOT_NAMES[kit.slot] !== undefined ? `the ${kitSlotName(kit.slot)} kit` : `kit ${i + 1} of its kits`);
  const slots = new Set<number>();
  const kits: RealKit[] = [];
  (listed as ClubKit[]).forEach((kit, i) => {
    const real = realKit(kit, named(kit, i));
    if (slots.has(kit.slot)) fail(`it has two ${kitSlotName(kit.slot)} kits; a club has one kit for a slot`);
    slots.add(kit.slot);
    if (real !== null) kits.push(real);
  });
  if (kits.length === 0) return [];

  const at = { team: column(TEAM_COLUMN), slot: column(SLOT_COLUMN), year: column('year'), patch: column(KIT_LEAGUE_PATCH_COLUMN) };
  const rowsOf = (team: number, slot: number, year?: number): string[][] =>
    table.rows.filter((r) => toInt(r[at.team]) === team && toInt(r[at.slot]) === slot && (year === undefined || toInt(r[at.year]) === year));
  const sampleRows = rowsOf(sample.team, sample.slot, sample.year);
  const name = `${sample.team}_${sample.slot}_${sample.year}`;
  if (sampleRows.length === 0) fail(`the sample kit ${name} has no row in ${table.name}.txt, so there is no row to make a painted kit's from`);
  if (sampleRows.length > 1) fail(`the sample kit ${name} has ${sampleRows.length} rows in ${table.name}.txt; a painted kit's row is made from one`);
  const sampleRow = sampleRows[0]!;
  const home = rowsOf(club.like, KIT_SLOTS.home)[0] ?? fail(`team ${club.like} has no home kit in ${table.name}.txt to take the chest number and the armband from. Pick another club to make it like`);

  const colorCells = (prefix: string): [number, number, number] => [column(`${prefix}r`), column(`${prefix}g`), column(`${prefix}b`)];
  const cells = {
    prim: colorCells('teamcolorprim'), primPercent: column('teamcolorprimpercent'),
    sec: colorCells('teamcolorsec'), secPercent: column('teamcolorsecpercent'),
    shorts: colorCells('teamcolortert'),
    number: SHIRT_NUMBER_CELLS.map(colorCells),
    shortsNumber: SHORTS_NUMBER_CELLS.map(colorCells),
    ofLikeClub: KIT_CELLS_OF_LIKE_CLUB.map(column),
  };
  const paint = (row: string[], where: readonly [number, number, number], color: string): void => {
    const [r, g, b] = rgbOf(color);
    row[where[0]] = String(r);
    row[where[1]] = String(g);
    row[where[2]] = String(b);
  };
  return [...kits].sort((a, b) => a.slot - b.slot).map((kit) => {
    const colors = kitRowColors(kit);
    const row = [...sampleRow];
    row[at.team] = String(club.teamId);
    row[at.slot] = String(kit.slot);
    row[at.year] = String(KIT_YEAR);
    row[at.patch] = String(club.leagueId);
    paint(row, cells.prim, colors.prim);
    row[cells.primPercent] = String(colors.primPercent);
    paint(row, cells.sec, colors.sec);
    row[cells.secPercent] = String(colors.secPercent);
    // How much of the shorts is in their colour stays what the sample's row says.
    paint(row, cells.shorts, colors.shorts);
    for (const where of cells.number) paint(row, where, colors.number);
    for (const where of cells.shortsNumber) paint(row, where, colors.shortsNumber);
    for (const where of cells.ofLikeClub) row[where] = home[where] ?? '';
    return { slot: kit.slot, row };
  });
}

// ---------------------------------------------------------------------------
// kits.json: what an export asks the kit maker to paint
// ---------------------------------------------------------------------------

/** The file of an export that lists its painted kits. It is at the top of the export's folder. */
export const KITS_FILE = 'kits.json';
/** The folder of an export the kit maker paints into, a folder for each team in it (Samer, 6 Dec 2026). */
export const KITS_DIR = 'kits';
/**
 * What the kit maker reads (`MANIFEST_FORMAT` in tools/kits). Format 2 names the pieces of every
 * kit; format 1 (6 Dec 2026, in the morning) had designs alone, and the kit maker no longer
 * paints it.
 */
export const KITS_FORMAT = 'compforge-kits/2';

/**
 * One kit of kits.json. The kit maker reads the design, the crest, the maker's logo and the
 * sponsors; the picture of the real kit and the number colour are for whoever reads
 * the file. A generated kit says `"generated": true` and names only the pieces it has: no
 * picture of the real kit, a crest only when its club's folder had one, no maker's logo.
 */
export interface KitOrder extends Omit<RealKit, 'slot'> {
  team: number;
  slot: number;
  year: number;
  /** The club's name, for the tool's report. */
  name: string;
}

export interface KitManifest {
  format: typeof KITS_FORMAT;
  /** The kit the rows were made from. The kit maker paints only when that is the sample set it has. */
  sample: KitRef;
  kits: KitOrder[];
}

/** A club as the lists of kits take it: the spec of an `addClub` operation will do. */
export interface KitClubRef {
  teamId: number;
  name: string;
  kits?: ClubKits;
}

/**
 * The list of kits to paint for these clubs: the kits that have all their pieces, and no other.
 * Null when there is none. The kits of a club are in slot order, the clubs in the order given.
 * Throws when two clubs name different sample kits: the kit maker paints an export from one
 * sample set.
 */
export function kitManifest(clubs: readonly KitClubRef[]): KitManifest | null {
  let sample: KitRef | undefined;
  const kits: KitOrder[] = [];
  for (const club of clubs) {
    if (club.kits === undefined) continue;
    const real = club.kits.kits.flatMap((kit) => realKit(kit, `team ${club.teamId} (${club.name})`) ?? []).sort((a, b) => a.slot - b.slot);
    if (real.length === 0) continue;
    const like = club.kits.like;
    if (sample === undefined) sample = { team: like.team, slot: like.slot, year: like.year };
    else if (sample.team !== like.team || sample.slot !== like.slot || sample.year !== like.year) {
      throw new Error(
        `the kits of team ${club.teamId} (${club.name}) are made from the sample kit ${like.team}_${like.slot}_${like.year}, and the kits before it from ${sample.team}_${sample.slot}_${sample.year}. An export is painted from one sample kit set`,
      );
    }
    for (const { slot, ...kit } of real) kits.push({ team: club.teamId, slot, year: KIT_YEAR, name: club.name, ...kit });
  }
  return sample === undefined ? null : { format: KITS_FORMAT, sample, kits };
}

/** The kits of one club against the rule: which are written, and what the others still need. */
export interface ClubKitsReport {
  team: number;
  name: string;
  /** The slots it has a real kit for, made from a picture of the real kit, in slot order: these are written and painted. */
  real: number[];
  /** The slots it has a generated kit for (Samer, 9 Dec 2026), in slot order: these are written and painted too. */
  generated: number[];
  /** Its kits that are not written, in slot order, each with what it still needs. */
  waiting: { slot: number; needs: KitNeed[] }[];
}

/**
 * Every club given with its kits against the rule, in the order given. A club with nothing
 * under `real` or `generated` has no kit of its own in the game: every kit row it has is the
 * like-club's.
 */
export function kitsReport(clubs: readonly KitClubRef[]): ClubKitsReport[] {
  return clubs.map((club) => {
    const kits = [...(club.kits?.kits ?? [])].sort((a, b) => a.slot - b.slot);
    const needs = kits.map((kit) => ({ slot: kit.slot, generated: kit.generated === true, needs: kitNeeds(kit, `team ${club.teamId} (${club.name})`) }));
    return {
      team: club.teamId,
      name: club.name,
      real: needs.filter((k) => k.needs.length === 0 && !k.generated).map((k) => k.slot),
      generated: needs.filter((k) => k.needs.length === 0 && k.generated).map((k) => k.slot),
      waiting: needs.filter((k) => k.needs.length > 0).map(({ slot, needs: what }) => ({ slot, needs: what })),
    };
  });
}

/** kits.json as text: two spaces, a line for each kit's cells, LF. */
export function formatKitManifest(manifest: KitManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// crests.json: the clubs' crests as the game names a club's badge
// ---------------------------------------------------------------------------

/** The file of an export that lists the clubs CompForge makes, for the kit maker to write their crests. At the top of the export's folder. */
export const CRESTS_FILE = 'crests.json';
/** The folder of an export the crests go into. */
export const CRESTS_DIR = 'crests';
/** What the kit maker reads (`CRESTS_FORMAT` in tools/kits). */
export const CRESTS_FORMAT = 'compforge-crests/1';
/** A crest is written as a square of this many pixels, see-through round the crest (Samer, 8 Dec 2026: "256×256 PNG, see-through"). */
export const CREST_EDGE = 256;

/** A club whose crest the kit maker writes: its team id and, for its report, its name. */
export interface CrestOrder {
  team: number;
  name: string;
}

export interface CrestManifest {
  format: typeof CRESTS_FORMAT;
  /** The edge of the square each crest is fitted into. */
  edge: number;
  clubs: CrestOrder[];
}

/**
 * The name a club's crest is written under: `l` and its team id (Samer, 8 Dec 2026), the way
 * the game names a club's badge. A made club's `assetid` is its own team id (Samer, 9 Dec
 * 2026; from 3 to 9 Dec it was the like-club's), so this is the name the game looks for.
 */
export function crestFileName(team: number): string {
  return `l${team}.png`;
}

/**
 * The clubs an export asks the kit maker for crests of: every club CompForge makes, in team id
 * order. The kit maker writes `crests/l<team id>.png` for each whose folder of the kit library
 * has its crest.png, and says which have none. Null when no club is made.
 */
export function crestManifest(clubs: readonly Pick<KitClubRef, 'teamId' | 'name'>[]): CrestManifest | null {
  if (clubs.length === 0) return null;
  const sorted = [...clubs].sort((a, b) => a.teamId - b.teamId);
  return { format: CRESTS_FORMAT, edge: CREST_EDGE, clubs: sorted.map((club) => ({ team: club.teamId, name: club.name })) };
}

export function formatCrestManifest(manifest: CrestManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
