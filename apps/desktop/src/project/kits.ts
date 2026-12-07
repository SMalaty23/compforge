/**
 * The painted kits of the clubs CompForge makes (CLAUDE.md section 10). A made club has the
 * kit rows of the club it is made like until its kits are painted. Painted kits are kept with
 * the club (`MadeClub.spec.kits`): a design for each kit, from which the engine writes the
 * kit's row in teamkits.txt and the kit maker (tools/kits) paints its textures.
 *
 * Samer decided (6 Dec 2026) what a painted kit's row is, where its textures go and that the
 * sample kit set is Egypt's away kit; the engine has those rules (`kits.ts` there). What this
 * file decides is Claude's, and the screen says so wherever a kit is still as these rules
 * give it:
 *
 *   - a club is painted three kits, home, away and goalkeeper, because nearly every team of
 *     the game has those three (856 and 859 of 870 have an away and a goalkeeper kit). Whether
 *     the game needs them is not known;
 *   - the home kit of a club the source has colours for: a plain shirt in the first colour,
 *     with collar and cuffs in the second and shorts in the third, or the second when there
 *     are two. The source gives the colours of its drawing of the home kit and not which part
 *     each is of;
 *   - its away and goalkeeper kit are made up, since no source names them. Away: white on a
 *     dark home shirt and a dark colour on a light one, the club's own colour when it has
 *     one that will do, with collar and cuffs in the home shirt's colour. Goalkeeper: the
 *     first of five colours that is far from both;
 *   - a club the source has no colours for is painted in the colours of the club it is made
 *     like: each kit plain, in the colours that club's row of teamkits.txt names for that
 *     kit. It would have had those rows anyway.
 *
 * Pure: the game is the context every screen reads, and nothing here knows about React.
 */
import {
  columnIndex, KIT_PATTERNS, KIT_SLOTS, kitRowColors, kitSlotName, paintedKit, SAMPLE_KIT, toInt,
  type ClubKit, type ClubSpec, type KitColors, type KitDesign, type KitRowColors, type PaintedKit,
} from '@compforge/engine';
import { cached, type Ctx } from '../model/context.ts';
import { teamName } from '../model/names.ts';
import { updateDesign, type Design, type MadeClub, type ProjectState } from './design.ts';
import type { Working } from './working.ts';

/** Where the colours of a kit come from while it is as the rule gives it. */
export type KitFrom =
  /** The club's own colours, as the world database has them from its source. */
  | 'source'
  /** The colours the like-club's row of teamkits.txt names for this kit. */
  | 'like-club'
  /** Made up from the home kit: no source names an away or a goalkeeper kit. */
  | 'made-up';

export interface DefaultKit {
  kit: ClubKit;
  from: KitFrom;
}

const WHITE = '#ffffff';
/** The dark colour of a made-up kit: the near-black most dark kits of the game are, not pure black. */
const DARK = '#16181d';
/** The colours a made-up goalkeeper kit is picked from, in this order: yellow, green, orange, purple, grey. */
const KEEPER_COLORS = ['#f2c200', '#1f9d55', '#ff7a1a', '#7a3fc2', '#3a3f47'] as const;
/** A shirt at least this bright is a light one (0.299 R + 0.587 G + 0.114 B, of 255). */
const LIGHT_FROM = 150;
/** Two colours this far apart or more (the straight distance between them, of 441) are not mistaken for each other. */
const FAR = 120;

const HEX = /^#[0-9a-f]{6}$/;

type Rgb = readonly [number, number, number];
const rgbOf = (color: string): Rgb => [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
const luma = (color: string): number => {
  const [r, g, b] = rgbOf(color);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
const isLight = (color: string): boolean => luma(color) >= LIGHT_FROM;
const far = (a: string, b: string): boolean => {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) >= FAR;
};
const hex = (parts: Rgb): string => `#${parts.map((p) => p.toString(16).padStart(2, '0')).join('')}`;

/** The colours a design names besides the shirt's, with every one that is the shirt's own left out. */
function colorsOf(body: string, more: { second?: string | undefined; trim?: string | undefined; shorts?: string | undefined }): KitColors {
  const out: KitColors = { body };
  for (const key of ['second', 'trim', 'shorts'] as const) {
    const color = more[key];
    if (color !== undefined && color !== body) out[key] = color;
  }
  return out;
}

/** What the like-club's row of teamkits.txt names for one of its kits. */
interface RowColors {
  prim: string;
  sec: string;
  tert: string;
}

/** team -> kit slot -> the three colours its row names. Empty when teamkits.txt is not loaded. */
function kitRows(ctx: Ctx): Map<number, Map<number, RowColors>> {
  return cached(ctx, 'kits:rows', () => {
    const out = new Map<number, Map<number, RowColors>>();
    const table = ctx.db.tables.get('teamkits');
    if (!table) return out;
    const at = (name: string): number => columnIndex(table, name);
    const [team, slot] = [at('teamtechid'), at('teamkittypetechid')];
    const cells = (['prim', 'sec', 'tert'] as const).map((part) => [part, (['r', 'g', 'b'] as const).map((c) => at(`teamcolor${part}${c}`))] as const);
    if (team === -1 || slot === -1 || cells.some(([, where]) => where.includes(-1))) return out;
    for (const row of table.rows) {
      const colors: Partial<RowColors> = {};
      for (const [part, where] of cells) {
        const parts = where.map((w) => toInt(row[w]));
        if (parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 255)) colors[part] = hex(parts as unknown as Rgb);
      }
      if (colors.prim === undefined || colors.sec === undefined || colors.tert === undefined) continue;
      const id = toInt(row[team]);
      const kits = out.get(id) ?? new Map<number, RowColors>();
      // A team has one row for a slot; of two the first counts.
      if (!kits.has(toInt(row[slot]))) kits.set(toInt(row[slot]), colors as RowColors);
      out.set(id, kits);
    }
    return out;
  });
}

/** A plain kit in the colours a row of teamkits.txt names: the shirt in the first, collar and cuffs in the second, the shorts in the third. */
function plainOfRow(slot: number, row: RowColors): ClubKit {
  return { slot, pattern: 'plain', colors: colorsOf(row.prim, { trim: row.sec, shorts: row.tert }) };
}

/** The made-up away kit to a home kit: `own` are the club's other colours, which are taken first. */
function awayTo(home: ClubKit, own: readonly string[]): ClubKit {
  const shirt = home.colors.body;
  const wanted = !isLight(shirt);
  const body = own.find((c) => isLight(c) === wanted && far(c, shirt)) ?? (wanted ? WHITE : DARK);
  return { slot: KIT_SLOTS.away, pattern: 'plain', colors: colorsOf(body, { trim: shirt }) };
}

/** The made-up goalkeeper kit to a home and an away kit. */
function keeperTo(home: ClubKit, away: ClubKit): ClubKit {
  const body = KEEPER_COLORS.find((c) => far(c, home.colors.body) && far(c, away.colors.body)) ?? KEEPER_COLORS[0];
  return { slot: KIT_SLOTS.goalkeeper, pattern: 'plain', colors: { body } };
}

/** The colours the source gave for a club, as they are kept with it: `#rrggbb`, lower case, each once. */
export function sourceColors(spec: Pick<ClubSpec, 'colors'>): string[] {
  const out: string[] = [];
  for (const color of spec.colors ?? []) {
    const c = typeof color === 'string' ? color.toLowerCase() : '';
    if (HEX.test(c) && !out.includes(c)) out.push(c);
  }
  return out;
}

/**
 * The kits a made club is painted when nobody has said anything about them: home, away and
 * goalkeeper, each with where its colours come from (the rules are at the top of this file).
 * Null when there is nothing to paint them from: the source has no colours for the club, and
 * the like-club has no home kit in teamkits.txt, or that table is not loaded.
 */
export function defaultKits(ctx: Ctx, spec: Pick<ClubSpec, 'like' | 'colors'>): DefaultKit[] | null {
  const own = sourceColors(spec);
  const like = kitRows(ctx).get(spec.like);
  let home: DefaultKit;
  if (own.length > 0) {
    const [body, second, third] = own;
    home = { kit: { slot: KIT_SLOTS.home, pattern: 'plain', colors: colorsOf(body!, { trim: second, shorts: third ?? second }) }, from: 'source' };
  } else {
    const row = like?.get(KIT_SLOTS.home);
    if (row === undefined) return null;
    home = { kit: plainOfRow(KIT_SLOTS.home, row), from: 'like-club' };
  }
  // A club with colours of its own gets nothing of the like-club's: a kit in two clubs' colours is nobody's.
  const rowOf = (slot: number): RowColors | undefined => (home.from === 'like-club' ? like?.get(slot) : undefined);
  const awayRow = rowOf(KIT_SLOTS.away);
  const away: DefaultKit = awayRow !== undefined
    ? { kit: plainOfRow(KIT_SLOTS.away, awayRow), from: 'like-club' }
    : { kit: awayTo(home.kit, own.slice(1)), from: 'made-up' };
  const keeperRow = rowOf(KIT_SLOTS.goalkeeper);
  const keeper: DefaultKit = keeperRow !== undefined
    ? { kit: plainOfRow(KIT_SLOTS.goalkeeper, keeperRow), from: 'like-club' }
    : { kit: keeperTo(home.kit, away.kit), from: 'made-up' };
  return [home, away, keeper];
}

// ---------------------------------------------------------------------------
// what the Kits screen shows
// ---------------------------------------------------------------------------

/** What makes two designs the same picture: the kit maker paints the shirt, so the shorts and the numbers are not in it. */
export function pictureKey(kit: Pick<PaintedKit, 'pattern' | 'colors' | 'sleeves' | 'panels' | 'mirror'>): string {
  return [kit.pattern, kit.colors.body, kit.colors.second, kit.colors.trim, kit.sleeves, kit.panels, kit.mirror ? 'mirror' : ''].join('|');
}

/** A design as the kit maker is asked for its picture. */
export function pictureDesign(kit: PaintedKit): KitDesign {
  return {
    pattern: kit.pattern, colors: { body: kit.colors.body, second: kit.colors.second, trim: kit.colors.trim },
    sleeves: kit.sleeves, panels: kit.panels, mirror: kit.mirror,
  };
}

/** One painted kit of a club, as the screen shows it. */
export interface KitRow {
  slot: number;
  /** "home", "away", "goalkeeper", "third", "fourth". */
  name: string;
  /** As it is kept: what is left out is the shirt's colour, or worked out. */
  kit: ClubKit;
  /** With everything spelled out. */
  painted: PaintedKit;
  /** What its row of teamkits.txt says about its colours. */
  row: KitRowColors;
  /** Where its colours come from, while it is as the rule gives it; null once it was changed by hand, and for a third or fourth kit. */
  from: KitFrom | null;
  /** The colour of the numbers was picked; else the rule picks it (light on a dark shirt, dark on a light one). */
  numberPicked: boolean;
}

/** A club CompForge makes, with its kits. */
export interface KitClub {
  /** The design whose league it plays in, and its id in the world database: together they say which club of the project it is. */
  design: string;
  source: string;
  teamId: number;
  name: string;
  /** The name of the competition it was made for. */
  league: string;
  /** The club of the game it is made like. */
  like: { id: number; name: string };
  /** The colours the source gave for it; none when it gave none. */
  colors: string[];
  /** Its painted kits in slot order, or null while it has the like-club's kit rows. */
  kits: KitRow[] | null;
  /** The kits the rule would paint it, or null when there is nothing to paint them from. */
  rule: DefaultKit[] | null;
  /** The kit slots it can still be given a kit for. */
  free: number[];
  /** Why its painted kits cannot be read or written, or null. */
  error: string | null;
}

export interface KitsPlan {
  clubs: KitClub[];
  /** Clubs with painted kits, and how many kits they have between them. */
  painted: number;
  kits: number;
  /** Clubs that could be painted by rule and are not. */
  toPaint: number;
}

const clean = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const sameKit = (a: PaintedKit, b: PaintedKit): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * One kit as the screen shows it; `rule` are the kits the rule gives its club (`defaultKits`).
 * Throws with a sentence when the kit is not one the kit maker can paint.
 */
export function kitRow(kit: ClubKit, rule: readonly DefaultKit[] | null): KitRow {
  const name = kitSlotName(kit.slot);
  const painted = paintedKit(kit, `the ${name} kit`);
  const byRule = rule?.find((d) => d.kit.slot === kit.slot);
  return {
    slot: kit.slot, name, kit, painted, row: kitRowColors(painted),
    from: byRule !== undefined && sameKit(painted, paintedKit(byRule.kit)) ? byRule.from : null,
    numberPicked: kit.colors.number !== undefined,
  };
}

function kitRowsOf(kits: readonly ClubKit[], rule: readonly DefaultKit[] | null): KitRow[] {
  return kits.map((kit) => kitRow(kit, rule)).sort((a, b) => a.slot - b.slot);
}

/** Every club the project makes with its kits, design by design in the order the clubs were made. */
export function planKits(ctx: Ctx, state: ProjectState, working?: Pick<Working, 'clubs'>): KitsPlan {
  const clubs: KitClub[] = [];
  for (const design of state.designs) {
    for (const club of design.clubs ?? []) {
      const { spec } = club;
      const rule = defaultKits(ctx, spec);
      let kits: KitRow[] | null = null;
      // What the engine said when it wrote the club: a club whose kits cannot be written is not written at all.
      let error = working?.clubs.find((c) => c.design === design.id && c.source === club.source)?.error ?? null;
      if (spec.kits !== undefined) {
        try {
          if (!Array.isArray(spec.kits.kits)) throw new Error('its painted kits are not a list');
          kits = kitRowsOf(spec.kits.kits, rule);
        } catch (e) {
          kits = [];
          error = clean(e);
        }
      }
      const taken = new Set(kits?.map((k) => k.slot));
      clubs.push({
        design: design.id, source: club.source, teamId: spec.teamId, name: club.names.full, league: design.name,
        like: { id: spec.like, name: teamName(ctx, spec.like) },
        colors: sourceColors(spec),
        kits, rule,
        free: kits === null ? [] : Object.values(KIT_SLOTS).filter((slot) => !taken.has(slot)),
        error,
      });
    }
  }
  return {
    clubs,
    painted: clubs.filter((c) => c.kits !== null).length,
    kits: clubs.reduce((n, c) => n + (c.kits?.length ?? 0), 0),
    toPaint: clubs.filter((c) => c.kits === null && c.rule !== null).length,
  };
}

// ---------------------------------------------------------------------------
// changing them
// ---------------------------------------------------------------------------

/** A made club with these painted kits, or with none (`null`): it then has the like-club's kit rows again. */
function withKits(club: MadeClub, kits: readonly ClubKit[] | null): MadeClub {
  const { kits: was, ...spec } = club.spec;
  if (kits === null) return was === undefined ? club : { ...club, spec };
  return { ...club, spec: { ...spec, kits: { like: SAMPLE_KIT, kits: [...kits].sort((a, b) => a.slot - b.slot) } } };
}

/** One made club changed. A change that changes nothing gives the project back as it is, the very same one. */
function changeClub(state: ProjectState, designId: string, source: string, change: (club: MadeClub) => MadeClub): ProjectState {
  const club = state.designs.find((d) => d.id === designId)?.clubs?.find((c) => c.source === source);
  if (club === undefined) return state;
  const next = change(club);
  if (next === club) return state;
  return updateDesign(state, designId, (d) => ({ ...d, clubs: (d.clubs ?? []).map((c) => (c === club ? next : c)) }) as Design);
}

/** Paint a club the kits the rule gives it. A club there is nothing to paint from stays as it is. */
export function paintClub(ctx: Ctx, state: ProjectState, designId: string, source: string): ProjectState {
  return changeClub(state, designId, source, (club) => {
    const rule = defaultKits(ctx, club.spec);
    return rule === null ? club : withKits(club, rule.map((d) => d.kit));
  });
}

/** Take a club's painted kits off: it has the kit rows of the club it is made like again. */
/**
 * A made club with other colours from the source (an update, SMART.md §3). Its kits that are
 * still as the rule painted them are painted by the rule again, from the new colours. A kit
 * that was changed or added by hand stays as it is (Samer, 7 Dec 2026: what he set by hand is
 * not changed without asking); `kept` names those kits. A club with no painted kit only gets
 * the colours.
 */
export function withSourceColors(ctx: Ctx, club: MadeClub, colors: readonly string[]): { club: MadeClub; kept: string[] } {
  const { colors: _was, ...rest } = club.spec;
  const next: MadeClub = { ...club, spec: colors.length > 0 ? { ...rest, colors: [...colors] } : rest };
  const painted = club.spec.kits;
  if (painted === undefined) return { club: next, kept: [] };
  const was = defaultKits(ctx, club.spec);
  const now = defaultKits(ctx, next.spec);
  const kept: string[] = [];
  const kits = painted.kits.map((kit) => {
    let byRule = false;
    try {
      byRule = kitRow(kit, was).from !== null;
    } catch {
      // A kit that cannot be read as a design is not the rule's.
    }
    const again = now?.find((d) => d.kit.slot === kit.slot)?.kit;
    if (byRule && again !== undefined) return again;
    kept.push(kitSlotName(kit.slot));
    return kit;
  });
  return { club: withKits(next, kits), kept };
}

export function unpaintClub(state: ProjectState, designId: string, source: string): ProjectState {
  return changeClub(state, designId, source, (club) => withKits(club, null));
}

/** Paint every made club that has no painted kits the kits the rule gives it. Clubs that are painted are not touched. */
export function paintAll(ctx: Ctx, state: ProjectState): ProjectState {
  let next = state;
  for (const design of state.designs) {
    for (const club of design.clubs ?? []) {
      if (club.spec.kits === undefined) next = paintClub(ctx, next, design.id, club.source);
    }
  }
  return next;
}

/** Take the painted kits off every made club. */
export function unpaintAll(state: ProjectState): ProjectState {
  let next = state;
  for (const design of state.designs) {
    for (const club of design.clubs ?? []) {
      if (club.spec.kits !== undefined) next = unpaintClub(next, design.id, club.source);
    }
  }
  return next;
}

/** Put one kit of a painted club in place of the kit it has for that slot, or add it when it has none. */
export function setKit(state: ProjectState, designId: string, source: string, kit: ClubKit): ProjectState {
  return changeClub(state, designId, source, (club) => {
    const kits = club.spec.kits?.kits;
    if (!Array.isArray(kits)) return club;
    return withKits(club, [...kits.filter((k) => k.slot !== kit.slot), kit]);
  });
}

/** Take one kit of a painted club out. The home kit stays: every team has one. */
export function removeKit(state: ProjectState, designId: string, source: string, slot: number): ProjectState {
  if (slot === KIT_SLOTS.home) return state;
  return changeClub(state, designId, source, (club) => {
    const kits = club.spec.kits?.kits;
    if (!Array.isArray(kits) || !kits.some((k) => k.slot === slot)) return club;
    return withKits(club, kits.filter((k) => k.slot !== slot));
  });
}

/**
 * The kit a painted club gets for a slot it has none for. The away and the goalkeeper kit are
 * the rule's again. A third or fourth kit starts as the home kit with its colours the other
 * way round, for Samer to change: nothing says what such a kit looks like.
 */
export function newKit(ctx: Ctx, club: Pick<MadeClub, 'spec'>, slot: number): ClubKit | null {
  const kits = club.spec.kits?.kits;
  if (!Array.isArray(kits) || kits.some((k) => k.slot === slot)) return null;
  const home = kits.find((k) => k.slot === KIT_SLOTS.home);
  if (home === undefined) return null;
  const rule = defaultKits(ctx, club.spec)?.find((d) => d.kit.slot === slot);
  if (rule !== undefined) return rule.kit;
  if (slot === KIT_SLOTS.away) return awayTo(home, []);
  if (slot === KIT_SLOTS.goalkeeper) return keeperTo(home, kits.find((k) => k.slot === KIT_SLOTS.away) ?? home);
  const was = paintedKit(home);
  // Shirt and collar change places; a shirt of one colour has nothing to change places with and turns dark or white.
  const body = was.colors.trim !== was.colors.body ? was.colors.trim : isLight(was.colors.body) ? DARK : WHITE;
  return { slot, pattern: 'plain', colors: colorsOf(body, { trim: was.colors.body }) };
}

/** One colour of a kit changed, or left to the shirt's colour or the rule again (`null`; the shirt's own colour cannot be left out). */
export function withColor(kit: ClubKit, part: keyof KitColors, color: string | null): ClubKit {
  const { [part]: _was, ...rest } = kit.colors;
  if (color === null) return part === 'body' ? kit : { ...kit, colors: rest as KitColors };
  return { ...kit, colors: { ...rest, [part]: color.toLowerCase() } as KitColors };
}

/**
 * Another pattern for a kit. A pattern needs a second colour to be seen: a kit that has none
 * of its own takes the colour of its collar and cuffs, when that is another than the shirt's.
 */
export function withPattern(kit: ClubKit, pattern: ClubKit['pattern']): ClubKit {
  if (!(KIT_PATTERNS as readonly string[]).includes(pattern)) return kit;
  const { mirror: _mirror, ...rest } = kit;
  // Only halves and a sash have a side to turn round.
  const next: ClubKit = { ...rest, pattern, ...(kit.mirror === true && (pattern === 'halves' || pattern === 'sash') ? { mirror: true } : {}) };
  const { second, trim, body } = kit.colors;
  if (pattern !== 'plain' && second === undefined && trim !== undefined && trim !== body) return { ...next, colors: { ...kit.colors, second: trim } };
  return next;
}
