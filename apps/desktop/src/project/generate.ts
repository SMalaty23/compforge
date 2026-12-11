/**
 * Kits generated in a batch (Samer, 9 Dec 2026: "randomly generate kits with different types of
 * patterns for each one like batch ... make sure each kit is in its different type like home away
 * gk ... the away shouldn't be the same colors as the home"). His answers that day:
 *
 *   - generated kits are exported as kits, each in its slot, with the club's crest when its
 *     folder of the kit library has one, a blank maker's logo and no sponsor (the engine writes
 *     a kit marked `generated` without the pieces KITS.md asks of a kit made from a picture);
 *   - their colours are the club's own: from Wikipedia's drawing of its kit (the world
 *     database), or read from its crest; the away and goalkeeper kits are in other colours,
 *     unlike the home kit.
 *
 * What is Claude's: the three kits a club gets (home, away, goalkeeper), that each of them has
 * a pattern of its own, the palettes the other colours are picked from, how far apart two
 * colours have to be not to be "the same", that a club with no colours known gets home colours
 * from the palette, and that a kit started from a picture of the real kit is never replaced.
 *
 * Pure, and seeded: the same project and seed give the same kits.
 */
import { KIT_PATTERNS, KIT_SLOTS, paintedKit, type ClubKit, type KitPattern } from '@compforge/engine';
import type { PictureColor } from '../workspace/kits.ts';
import type { MadeClub, ProjectState } from './design.ts';
import { dressedTeams, NATIONAL_DESIGN, setKit, sourceColors } from './kits.ts';

/** A small seeded random number generator (mulberry32): numbers from 0 up to 1, the same for the same seed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rgb = readonly [number, number, number];
const rgbOf = (color: string): Rgb => [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
const distance = (a: string, b: string): number => {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const luma = (color: string): number => {
  const [r, g, b] = rgbOf(color);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

/** Two colours this far apart or more (the straight distance between them, of 441) are not "the same colour". */
export const UNLIKE = 110;
/** Whether a colour is unlike every one of others. */
export const unlike = (color: string, others: readonly string[]): boolean => others.every((o) => distance(color, o) >= UNLIKE);

const WHITE = '#ffffff';
const DARK = '#14161b';

/** What the other colours of a generated kit are picked from: the colours football kits are mostly made of. */
export const KIT_PALETTE = [
  WHITE, DARK, '#c8102e', '#0b3d91', '#6cabdd', '#ffd200', '#00843d', '#f58220', '#6a1b9a', '#7b1e3a', '#8a8d8f', '#00a3ad', '#e4007c', '#1d2a44', '#b5985a',
] as const;
/** What a goalkeeper's kit is picked from: bright colours, or black and grey. */
export const KEEPER_PALETTE = ['#ffd200', '#39b54a', '#f58220', '#8e44ad', '#ff4fa3', '#00b5e2', '#e8e337', '#5a5f66', DARK, '#2ecc71'] as const;

/** White or dark, whichever is farther from a colour: what a second colour is when nothing else is known. */
const contrast = (color: string): string => (luma(color) >= 150 ? DARK : WHITE);

/** Where a club's own colours come from. */
export type OwnColorsFrom = 'source' | 'crest' | 'none';

/**
 * A club's own colours, the most first, and where they come from: the world database's colours
 * (Wikipedia's drawing of its home kit), else the main colours read from its crest (a colour
 * that is under 5% of the crest is left out), else none.
 */
export function ownColors(colors: readonly string[], crest: readonly PictureColor[] | undefined): { colors: string[]; from: OwnColorsFrom } {
  if (colors.length > 0) return { colors: [...colors], from: 'source' };
  const read = (crest ?? []).filter((c) => !c.background && c.share >= 0.05).map((c) => c.color.toLowerCase()).slice(0, 3);
  return read.length > 0 ? { colors: read, from: 'crest' } : { colors: [], from: 'none' };
}

/** One kit's colours, as a generated kit has them. */
interface Colours {
  body: string;
  second: string;
}

/**
 * The kits generated for the given slots of a club (home 0, away 1, goalkeeper 2), in slot order.
 * `own` are the club's own colours, the most first; `keep` its kits that stay, which the new ones
 * are made unlike (an away kit is unlike a home kit that was started from a picture too).
 */
export function generateKits(own: readonly string[], random: () => number, options: { slots?: readonly number[]; keep?: readonly ClubKit[]; crest?: string } = {}): ClubKit[] {
  const slots = options.slots ?? [KIT_SLOTS.home, KIT_SLOTS.away, KIT_SLOTS.goalkeeper];
  const keep = options.keep ?? [];
  const pick = <T>(from: readonly T[], fallback: T): T => (from.length === 0 ? fallback : from[Math.floor(random() * from.length)]!);
  // Each kit of a club has a pattern of its own.
  const used = new Set<KitPattern>(keep.map((k) => k.pattern));
  const pattern = (from: readonly KitPattern[] = KIT_PATTERNS): KitPattern => {
    const left = from.filter((p) => !used.has(p));
    const chosen = pick(left.length > 0 ? left : from, 'plain');
    used.add(chosen);
    return chosen;
  };
  const coloursOf = (kit: ClubKit): Colours => {
    const painted = paintedKit(kit);
    return { body: painted.colors.body, second: painted.colors.second };
  };

  const made = new Map<number, ClubKit>();
  const colours = new Map<number, Colours>(keep.map((k) => [k.slot, coloursOf(k)]));
  const build = (slot: number, c: Colours, shorts: string, kitPattern: KitPattern): ClubKit => {
    const sleeves = random() < (kitPattern === 'plain' ? 0.35 : 0.2) ? 'second' : 'body';
    const panels = random() < 0.3 ? 'second' : 'body';
    const trim = random() < 0.65 ? c.second : c.body;
    const kit: ClubKit = {
      slot, pattern: kitPattern,
      colors: { body: c.body, ...(c.second !== c.body ? { second: c.second } : {}), ...(trim !== c.body ? { trim } : {}), ...(shorts !== c.body ? { shorts } : {}),
        ...(random() < 0.35 ? { socks: c.second, socksTrim: c.body } : {}),
        ...(shorts === trim ? { shortsTrim: shorts === c.body ? c.second : c.body } : {}),
      },
      ...(sleeves === 'second' ? { sleeves } : {}), ...(panels === 'second' ? { panels } : {}),
      ...((kitPattern === 'halves' || kitPattern === 'sash') && random() < 0.5 ? { mirror: true } : {}),
      generated: true,
      ...(options.crest !== undefined ? { pieces: { crest: options.crest } } : {}),
    };
    // The colour of the numbers is said, as every kit that is written says it: readable on the shirt.
    return { ...kit, colors: { ...kit.colors, number: paintedKit(kit).colors.number } };
  };

  for (const slot of [...slots].sort((a, b) => a - b)) {
    const home = colours.get(KIT_SLOTS.home);
    if (slot === KIT_SLOTS.home) {
      // The club's own colours: the first is the shirt, the next one unlike it the second colour.
      const body = own[0] ?? pick(KIT_PALETTE, WHITE);
      const second = own.slice(1).find((c) => unlike(c, [body])) ?? contrast(body);
      const third = own.slice(1).find((c) => c !== second && unlike(c, [body]));
      const shorts = third ?? (random() < 0.5 ? second : body);
      const c = { body, second };
      colours.set(slot, c);
      made.set(slot, build(slot, c, shorts, pattern()));
    } else if (slot === KIT_SLOTS.away) {
      // Unlike the home kit: neither of its two colours is one of the home kit's.
      const avoid = home === undefined ? [] : [home.body, home.second];
      const body = pick([...own.slice(2), ...KIT_PALETTE].filter((c) => unlike(c, avoid)), contrast(home?.body ?? WHITE));
      const second = pick(KIT_PALETTE.filter((c) => unlike(c, [body, ...avoid])), contrast(body));
      const c = { body, second };
      colours.set(slot, c);
      made.set(slot, build(slot, c, random() < 0.5 ? second : body, pattern()));
    } else {
      // The goalkeeper's: unlike both outfield kits.
      const away = colours.get(KIT_SLOTS.away);
      const avoid = [home?.body, home?.second, away?.body, away?.second].filter((c): c is string => c !== undefined);
      const body = pick(KEEPER_PALETTE.filter((c) => unlike(c, avoid)), KEEPER_PALETTE[0]);
      const second = pick([...KEEPER_PALETTE, ...KIT_PALETTE].filter((c) => unlike(c, [body])), contrast(body));
      const c = { body, second };
      colours.set(slot, c);
      made.set(slot, build(slot, c, body, pattern()));
    }
  }
  return [...made.values()];
}

/**
 * A kit the generator may replace: one it made, or one that names no piece but its team's crest.png (a kit the rule of
 * 6 Dec 2026 painted, which the button that puts every team's crest in may have given its crest.png since: Samer, 10 Dec
 * 2026, "Yes, those kits too"). A kit started from a picture of the real kit stays, and so does one that names a crest
 * of another name, which was picked by hand.
 */
export function replaceable(kit: ClubKit): boolean {
  if (kit.generated === true) return true;
  return Object.entries(kit.pieces ?? {}).every(([key, value]) => value === undefined || (key === 'crest' && typeof value === 'string' && /(^|\/)crest\.png$/i.test(value)));
}

/** What the generator knows of a club: its own colours, and the crest of its folder in the kit library. */
export interface ClubToGenerate {
  colors: readonly string[];
  crest?: string;
}

/**
 * A club's home, away and goalkeeper kits generated again: every one of the three slots that has
 * no kit, or a kit the generator may replace (`replaceable`). Kits that stay are left as they are.
 */
export function generateClub(state: ProjectState, designId: string, source: string, club: ClubToGenerate, random: () => number): ProjectState {
  // A made club, or a national team the project makes: its kits are made like a club's (Samer, 9 Dec 2026).
  const made = dressedTeams(state).find((t) => t.design === designId && t.source === source);
  if (made === undefined) return state;
  const kits = made.kits?.kits ?? [];
  const keep = kits.filter((k) => !replaceable(k));
  const slots = [KIT_SLOTS.home, KIT_SLOTS.away, KIT_SLOTS.goalkeeper].filter((slot) => !keep.some((k) => k.slot === slot));
  if (slots.length === 0) return state;
  let next = state;
  for (const kit of generateKits(club.colors, random, { slots, keep, ...(club.crest !== undefined ? { crest: club.crest } : {}) })) {
    next = setKit(next, designId, source, kit);
  }
  return next;
}

/** Every made club's kits generated, one club after another from one seed (`generateClub`), then every national team's. */
export function generateAll(state: ProjectState, clubOf: (club: Pick<MadeClub, 'spec'>) => ClubToGenerate, seed: number): ProjectState {
  const random = seeded(seed);
  let next = state;
  for (const design of state.designs) {
    for (const club of design.clubs ?? []) next = generateClub(next, design.id, club.source, clubOf(club), random);
  }
  for (const team of state.nationalTeams ?? []) {
    next = generateClub(next, NATIONAL_DESIGN, team.source, clubOf({ spec: { ...team.spec, leagueId: 0, tablePosition: 1 } }), random);
  }
  return next;
}

/** How many of a project's made clubs and national teams have kits the generator made, and so would get other ones if it ran again. */
export function generatedClubs(state: ProjectState): number {
  return dressedTeams(state).filter((t) => (t.kits?.kits ?? []).some((k) => k.generated === true)).length;
}

/** The colours the world database has for a club, as the generator takes them. */
export function sourceOf(club: Pick<MadeClub, 'spec'>): string[] {
  return sourceColors(club.spec);
}
