/**
 * Painted kits (CLAUDE.md §10). The kit maker (tools/kits) paints a kit's textures from a
 * design: a pattern and a few colours. This is the engine's side of it: what a design is, the
 * row of `teamkits` that goes with a painted kit, and the list of kits an export asks the tool
 * to paint (kits.json). Row and texture agree because both are made from the same design.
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
export const KIT_PATTERNS = ['plain', 'stripes', 'hoops', 'halves', 'sash', 'chevron'] as const;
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
  /** The shorts. Left out: the body colour. The kit maker paints no shorts yet; the colour is written into the kit's row. */
  shorts?: string;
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

/** One painted kit of a club. */
export interface ClubKit extends KitDesign {
  /** 0 home, 1 away, 2 goalkeeper, 3 third, 4 fourth. */
  slot: number;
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

/** The painted kits of a club. With them a club has these kits and no other: a row without textures would show nothing. */
export interface ClubKits {
  /** The kit whose row every painted kit's row is made from: the kit of the sample set the textures are painted from. */
  like: KitRef;
  /** The kits, one for a slot. A home kit has to be among them. */
  kits: readonly ClubKit[];
}

/** A kit with nothing left out. */
export interface PaintedKit {
  slot: number;
  pattern: KitPattern;
  colors: Required<KitColors>;
  sleeves: KitPartColor;
  panels: KitPartColor;
  mirror: boolean;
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
  pattern: { plain: 0, stripes: 13.14, hoops: 13.3, halves: 13.6, sash: 8.87, chevron: 1.37 },
  /** What a pattern paints in the second colour on sleeves that are in the body colour: the rings of a hooped shirt. */
  patternOnSleeves: { plain: 0, stripes: 0, hoops: 10.95, halves: 0, sash: 0, chevron: 0 },
} as const satisfies { pattern: Record<KitPattern, number>; patternOnSleeves: Record<KitPattern, number>; [part: string]: unknown };

/** The patterns that run on over the shoulders and down the back, where the number is. */
const ON_THE_BACK: ReadonlySet<KitPattern> = new Set(['stripes', 'hoops', 'halves', 'sash']);

type Rgb = readonly [r: number, g: number, b: number];

const COLOR = /^#[0-9a-fA-F]{6}$/;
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
  const shorts = color('shorts', 'the colour of the shorts') ?? body;
  return {
    slot: kit.slot,
    pattern,
    colors: {
      body,
      second,
      trim: color('trim', 'the trim colour') ?? body,
      shorts,
      number: color('number', 'the colour of the numbers') ?? (ON_THE_BACK.has(pattern) ? readableOn(body, second) : readableOn(body)),
    },
    sleeves: part('sleeves'),
    panels: part('panels'),
    mirror: kit.mirror === true,
  };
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

/**
 * The rows of a club's painted kits, in slot order: each the sample kit's row with its own
 * `teamkitid` (from `firstKitId` up), team, slot and year, the colours of its design, and the
 * cells of `KIT_CELLS_OF_LIKE_CLUB` from the like-club's home kit. Everything is checked first;
 * an error is a sentence that says what to change.
 */
export function paintedKitRows(table: Table, club: { teamId: number; like: number; kits: ClubKits }, firstKitId: number): string[][] {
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
  const listed: unknown = club.kits.kits;
  if (!Array.isArray(listed) || listed.length === 0) fail('its painted kits must be a list with at least a home kit');
  const kits = (listed as ClubKit[]).map((kit, i) => paintedKit(kit, isRecord(kit) && isInt(kit.slot) && SLOT_NAMES[kit.slot] !== undefined ? `the ${kitSlotName(kit.slot)} kit` : `kit ${i + 1} of its painted kits`));
  const slots = new Set<number>();
  for (const kit of kits) {
    if (slots.has(kit.slot)) fail(`it has two ${kitSlotName(kit.slot)} kits; a club has one kit for a slot`);
    slots.add(kit.slot);
  }
  if (!slots.has(KIT_SLOTS.home)) fail('its painted kits have no home kit (slot 0), and every team has one');

  const at = { id: column('teamkitid'), team: column(TEAM_COLUMN), slot: column(SLOT_COLUMN), year: column('year') };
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
  return [...kits].sort((a, b) => a.slot - b.slot).map((kit, i) => {
    const colors = kitRowColors(kit);
    const row = [...sampleRow];
    row[at.id] = String(firstKitId + i);
    row[at.team] = String(club.teamId);
    row[at.slot] = String(kit.slot);
    row[at.year] = String(KIT_YEAR);
    paint(row, cells.prim, colors.prim);
    row[cells.primPercent] = String(colors.primPercent);
    paint(row, cells.sec, colors.sec);
    row[cells.secPercent] = String(colors.secPercent);
    // How much of the shorts is in their colour stays what the sample's row says: no shorts are painted.
    paint(row, cells.shorts, colors.shorts);
    for (const where of cells.number) paint(row, where, colors.number);
    for (const where of cells.shortsNumber) paint(row, where, colors.shortsNumber);
    for (const where of cells.ofLikeClub) row[where] = home[where] ?? '';
    return row;
  });
}

// ---------------------------------------------------------------------------
// kits.json: what an export asks the kit maker to paint
// ---------------------------------------------------------------------------

/** The file of an export that lists its painted kits. It is at the top of the export's folder. */
export const KITS_FILE = 'kits.json';
/** The folder of an export the kit maker paints into, a folder for each team in it (Samer, 6 Dec 2026). */
export const KITS_DIR = 'kits';
/** What the kit maker reads (`MANIFEST_FORMAT` in tools/kits). */
export const KITS_FORMAT = 'compforge-kits/1';

/** One kit of kits.json. The kit maker reads the design; the shorts and the number colour are for whoever reads the file. */
export interface KitOrder extends Omit<PaintedKit, 'slot'> {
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

/**
 * The list of kits to paint for these clubs, or null when none of them has painted kits. The
 * kits of a club are in slot order, the clubs in the order given. Throws when two clubs name
 * different sample kits: the kit maker paints an export from one sample set.
 */
export function kitManifest(clubs: readonly { teamId: number; name: string; kits?: ClubKits }[]): KitManifest | null {
  let sample: KitRef | undefined;
  const kits: KitOrder[] = [];
  for (const club of clubs) {
    if (club.kits === undefined) continue;
    const like = club.kits.like;
    if (sample === undefined) sample = { team: like.team, slot: like.slot, year: like.year };
    else if (sample.team !== like.team || sample.slot !== like.slot || sample.year !== like.year) {
      throw new Error(
        `the kits of team ${club.teamId} (${club.name}) are made from the sample kit ${like.team}_${like.slot}_${like.year}, and the kits before it from ${sample.team}_${sample.slot}_${sample.year}. An export is painted from one sample kit set`,
      );
    }
    const painted = club.kits.kits.map((kit) => paintedKit(kit, `team ${club.teamId} (${club.name})`)).sort((a, b) => a.slot - b.slot);
    for (const { slot, ...design } of painted) kits.push({ team: club.teamId, slot, year: KIT_YEAR, name: club.name, ...design });
  }
  return sample === undefined ? null : { format: KITS_FORMAT, sample, kits };
}

/** kits.json as text: two spaces, a line for each kit's cells, LF. */
export function formatKitManifest(manifest: KitManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
