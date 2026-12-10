/**
 * The kits of the clubs CompForge makes (CLAUDE.md section 10, KITS.md). A made club has the kit
 * rows of the club it is made like until it has kits of its own. Its kits are kept with the
 * club (`MadeClub.spec.kits`): a design for each, and the pieces of the real kit, from which the
 * engine writes the kit's row in teamkits.txt and the kit maker (tools/kits) paints its textures.
 *
 * Samer's rule (KITS.md, 6 Dec 2026): every kit must look like the club's real kit, and a plain
 * coloured shirt is a failure, never an output. So:
 *
 *   - a kit is started from a picture of the real kit, dropped into the club's folder of the
 *     kit library (he answered that he drops the pictures himself), and its colours are the
 *     ones read from that picture (no colour is made up);
 *   - it is written only once it has all its pieces (the engine's `kitNeeds`): the picture, the
 *     club's crest, the maker's logo, its sponsors (or the word that it has none) and the colour
 *     of its numbers. Until then it is a draft: kept with the club, not written, and its slot
 *     keeps the like-club's kit (Samer: "Export it unpainted, say so").
 *
 * The rule of the morning of 6 Dec 2026, which painted every club three kits from its colours
 * and made up an away and a goalkeeper kit, is gone. Kits it painted in a project are drafts
 * now: they have no picture of the real kit.
 *
 * What is Claude's: the names a picture of a kit is known by in its club's folder (home, away,
 * goalkeeper or keeper or gk, third, fourth); that a kit starts with the picture's two first
 * colours; that crest.png in the club's folder is its crest.
 *
 * Pure: the game is the context every screen reads, and nothing here knows about React.
 */
import {
  describeKitNeed, isLibraryPath, KIT_SLOTS, kitNeeds, kitRowColors, kitSlotName, paintedKit, SAMPLE_KIT,
  type ClubKit, type ClubKits, type ClubSpec, type KitColors, type KitNeed, type KitPieces, type KitRowColors, type KitSponsor, type PaintedKit,
} from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { teamName } from '../model/names.ts';
import { KIT_PICTURE_NAMES, KIT_PICTURE_WORDS_OF, kitOfPicture, type KitLibrary, type KitLibraryFile, type KitPictureName, type PictureColor, type PreviewKitDesign } from '../workspace/kits.ts';
import { updateDesign, type Design, type MadeClub, type ProjectState } from './design.ts';
import type { Working } from './working.ts';

const HEX = /^#[0-9a-f]{6}$/;

/** The colours the source gave for a club, as they are kept with it: `#rrggbb`, lower case, each once. */
export function sourceColors(spec: Pick<ClubSpec, 'colors'>): string[] {
  const out: string[] = [];
  for (const color of spec.colors ?? []) {
    const c = typeof color === 'string' ? color.toLowerCase() : '';
    if (HEX.test(c) && !out.includes(c)) out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// the kit library
// ---------------------------------------------------------------------------

/** The words a picture of a kit is named by in its club's folder, by kit slot: `home.jpg`, `away-back.png`, `gk.webp`. */
export const KIT_PICTURE_WORDS: Readonly<Record<number, readonly string[]>> = Object.fromEntries(
  KIT_PICTURE_NAMES.map((name) => [KIT_SLOTS[name], KIT_PICTURE_WORDS_OF[name]]),
);

const fileName = (place: string): string => place.slice(place.lastIndexOf('/') + 1);

/** The kit slot a picture of a club's folder is of, by its name, or null. */
export function slotOfPicture(place: string): number | null {
  const kit = kitOfPicture(place);
  return kit === null ? null : KIT_SLOTS[kit];
}

/** The picture a kit of a slot starts from among a folder's pictures: the first of its name, a picture of the front before one of the back. */
export function slotPicture(places: readonly string[], slot: number): string | undefined {
  const of = places.filter((p) => slotOfPicture(p) === slot);
  return of.find((p) => !/back/i.test(fileName(p))) ?? of[0];
}

/** The name the app gives a picture of a kit of this slot that it puts into a club's folder ("home"), or null for a slot that has none. */
export function pictureNameOf(slot: number): KitPictureName | null {
  return KIT_PICTURE_NAMES.find((name) => KIT_SLOTS[name] === slot) ?? null;
}

/**
 * The project with every kit that names one picture of the library naming another: a picture of a
 * kit that was put in place of one of another kind of file has another name (home.png for
 * home.jpg), and the kits that showed the old one show the new one. Nothing else changes, and a
 * project with no such kit is given back as it is, the very same one.
 */
export function movedPicture(state: ProjectState, from: string, to: string): ProjectState {
  if (from === to) return state;
  let next = state;
  for (const team of dressedTeams(state)) {
    for (const kit of team.kits?.kits ?? []) {
      const pieces = kit.pieces;
      if (pieces === undefined) continue;
      const named = [pieces.reference, pieces.crest, pieces.maker, ...(pieces.sponsors ?? []).map((s) => s.logo)];
      if (!named.includes(from)) continue;
      const moved: KitPieces = {
        ...pieces,
        ...(pieces.reference === from ? { reference: to } : {}),
        ...(pieces.crest === from ? { crest: to } : {}),
        ...(pieces.maker === from ? { maker: to } : {}),
        ...(pieces.sponsors !== undefined ? { sponsors: pieces.sponsors.map((s) => (s.logo === from ? { ...s, logo: to } : s)) } : {}),
      };
      next = setKit(next, team.design, team.source, { ...kit, pieces: moved });
    }
  }
  return next;
}

/** The pseudo design under which the Kits screen keeps the national teams the project makes: they belong to no design. */
export const NATIONAL_DESIGN = 'national';

/** A team the project makes that wears kits of its own: a made club of a design, or a national team (`NATIONAL_DESIGN`). */
export interface DressedTeam {
  design: string;
  source: string;
  teamId: number;
  like: number;
  name: string;
  /** What it was made for: its competition's name, or "National teams". */
  league: string;
  kits?: ClubKits;
  colors: string[];
}

/** Every team the project makes that wears kits: the made clubs, design by design, then the national teams. */
export function dressedTeams(state: ProjectState): DressedTeam[] {
  const clubs = state.designs.flatMap((design) => (design.clubs ?? []).map((club): DressedTeam => ({
    design: design.id, source: club.source, teamId: club.spec.teamId, like: club.spec.like, name: club.names.full, league: design.name,
    ...(club.spec.kits !== undefined ? { kits: club.spec.kits } : {}), colors: sourceColors(club.spec),
  })));
  const national = (state.nationalTeams ?? []).map((team): DressedTeam => ({
    design: NATIONAL_DESIGN, source: team.source, teamId: team.spec.teamId, like: team.spec.like, name: team.names.full, league: 'National teams',
    ...(team.spec.kits !== undefined ? { kits: team.spec.kits } : {}), colors: sourceColors(team.spec),
  }));
  return [...clubs, ...national];
}

/** A club's folder of the library, by its team id: the first whose name starts with it. */
export function clubFolder(library: KitLibrary | null, team: number): KitLibrary['clubs'][number] | undefined {
  return library?.clubs.find((c) => c.team === team);
}

/** The club's crest in its folder: `crest.png`, whatever its letters' case. */
export function crestOf(folder: KitLibrary['clubs'][number] | undefined): string | undefined {
  return folder?.files.find((f) => fileName(f.place).toLowerCase() === 'crest.png')?.place;
}

/** Every picture of the library by its place. */
function filesByPlace(library: KitLibrary | null): Map<string, KitLibraryFile> {
  const out = new Map<string, KitLibraryFile>();
  if (library === null) return out;
  for (const file of [...library.clubs.flatMap((c) => c.files), ...library.makers, ...library.sponsors]) out.set(file.place, file);
  return out;
}

/** The places a kit names that are not in the library (null: the library is not read). */
export function missingFiles(kit: ClubKit, library: KitLibrary | null): string[] | null {
  if (library === null) return null;
  const there = filesByPlace(library);
  const pieces: KitPieces = kit.pieces ?? {};
  const named = [pieces.reference, pieces.crest, pieces.maker, ...(pieces.sponsors ?? []).map((s) => s.logo)].filter((p): p is string => typeof p === 'string');
  return named.filter((place) => !there.has(place));
}

// ---------------------------------------------------------------------------
// what the Kits screen shows
// ---------------------------------------------------------------------------

/** A kit as the kit maker is asked for its pictures: the shirt, and the pieces of it that are in the library. */
export function previewDesign(kit: ClubKit, library: KitLibrary | null): PreviewKitDesign {
  const painted = paintedKit(kit);
  const there = filesByPlace(library);
  const has = (place: string | undefined): place is string => place !== undefined && there.has(place);
  const pieces: KitPieces = kit.pieces ?? {};
  return {
    pattern: painted.pattern,
    colors: { body: painted.colors.body, second: painted.colors.second, trim: painted.colors.trim },
    sleeves: painted.sleeves,
    panels: painted.panels,
    mirror: painted.mirror,
    ...(has(pieces.crest) ? { crest: pieces.crest } : {}),
    ...(has(pieces.maker) ? { maker: { logo: pieces.maker, ...(pieces.makerColor !== undefined ? { color: pieces.makerColor.toLowerCase() } : {}) } } : {}),
    ...((pieces.sponsors ?? []).some((s) => has(s.logo))
      ? { sponsors: (pieces.sponsors ?? []).filter((s) => has(s.logo)).map((s) => ({ ...s, ...(s.color !== undefined ? { color: s.color.toLowerCase() } : {}) })) }
      : {}),
  };
}

/** What makes two designs the same picture: the shirt, and the pictures of the library it is painted with as they are on disk now. */
export function previewKey(design: PreviewKitDesign, library: KitLibrary | null): string {
  const there = filesByPlace(library);
  const stamp = (place: string | undefined): string => (place === undefined ? '' : `${place}@${there.get(place)?.at ?? 0}`);
  return JSON.stringify([
    design.pattern, design.colors.body, design.colors.second, design.colors.trim, design.sleeves, design.panels, design.mirror ? 'mirror' : '',
    stamp(design.crest), stamp(design.maker?.logo), design.maker?.color ?? '',
    (design.sponsors ?? []).map((s) => [stamp(s.logo), s.on, s.width ?? '', s.at ?? '', s.color ?? '']),
  ]);
}

/** One kit of a club, as the screen shows it. */
export interface KitRow {
  slot: number;
  /** "home", "away", "goalkeeper", "third", "fourth". */
  name: string;
  /** As it is kept. */
  kit: ClubKit;
  /** Its design with everything spelled out. */
  painted: PaintedKit;
  /** What its row of teamkits.txt says about its colours, once it is written. */
  row: KitRowColors;
  /** What it still needs before it is written; empty for a real kit. */
  needs: KitNeed[];
  /** Pictures it names that are not in the kit library (empty when the library is not read). */
  missing: string[];
  /** It is written on export: it needs nothing, and every picture it names is in the library. */
  real: boolean;
  /** Made by the kit generator (Samer, 9 Dec 2026): written on export as it is, with no picture of the real kit. */
  generated: boolean;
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
  /** The club of the game it is made like: every slot it has no real kit for keeps this club's kit. */
  like: { id: number; name: string };
  /** The colours the source gave for it; none when it gave none. */
  colors: string[];
  /** Its kits in slot order, drafts and real ones; empty while it has none of its own. */
  kits: KitRow[];
  /** The kit slots it has no kit for yet. */
  free: number[];
  /** Why its kits cannot be read or written, or null. */
  error: string | null;
}

export interface KitsPlan {
  clubs: KitClub[];
  /** Kits that are written on export (made from a picture of the real kit, or generated), and kits that are not yet. */
  real: number;
  generated: number;
  drafts: number;
  /** Clubs with at least one kit that is written. */
  dressed: number;
}

const clean = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** One kit as the screen shows it. Throws with a sentence when the kit cannot be read. */
export function kitRow(kit: ClubKit, library: KitLibrary | null = null): KitRow {
  const name = kitSlotName(kit.slot);
  const painted = paintedKit(kit, `the ${name} kit`);
  const needs = kitNeeds(kit, `the ${name} kit`);
  const missing = missingFiles(kit, library) ?? [];
  return { slot: kit.slot, name, kit, painted, row: kitRowColors(painted), needs, missing, real: needs.length === 0 && missing.length === 0, generated: kit.generated === true };
}

/** What a kit still needs, in words: "a picture of the real kit, the club's crest and the maker's logo". */
export function needsWords(row: Pick<KitRow, 'needs' | 'missing'>): string {
  const words = [...row.needs.map(describeKitNeed), ...row.missing.map((place) => `${place} in the kit library`)];
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** Every club the project makes with its kits, design by design in the order the clubs were made, then its national teams. */
export function planKits(ctx: Ctx, state: ProjectState, working?: Partial<Pick<Working, 'clubs' | 'nationalTeams'>>, library: KitLibrary | null = null): KitsPlan {
  const clubs: KitClub[] = [];
  for (const team of dressedTeams(state)) {
    let kits: KitRow[] = [];
    // What the engine said when it wrote the team: a team whose kits cannot be written is not written at all.
    let error = (team.design === NATIONAL_DESIGN
      ? working?.nationalTeams?.find((t) => t.source === team.source)?.error
      : working?.clubs?.find((c) => c.design === team.design && c.source === team.source)?.error) ?? null;
    if (team.kits !== undefined) {
      try {
        if (!Array.isArray(team.kits.kits)) throw new Error('its kits are not a list');
        kits = team.kits.kits.map((kit) => kitRow(kit, library)).sort((a, b) => a.slot - b.slot);
      } catch (e) {
        kits = [];
        error = clean(e);
      }
    }
    const taken = new Set(kits.map((k) => k.slot));
    clubs.push({
      design: team.design, source: team.source, teamId: team.teamId, name: team.name, league: team.league,
      like: { id: team.like, name: teamName(ctx, team.like) },
      colors: team.colors,
      kits,
      free: Object.values(KIT_SLOTS).filter((slot) => !taken.has(slot)),
      error,
    });
  }
  const all = clubs.flatMap((c) => c.kits);
  return {
    clubs,
    real: all.filter((k) => k.real && !k.generated).length,
    generated: all.filter((k) => k.real && k.generated).length,
    drafts: all.filter((k) => !k.real).length,
    dressed: clubs.filter((c) => c.kits.some((k) => k.real)).length,
  };
}

// ---------------------------------------------------------------------------
// starting and changing a kit
// ---------------------------------------------------------------------------

/**
 * A kit started from a picture of the real kit: plain, in the picture's two first colours that
 * are not its background (the first the shirt, the second collar and cuffs and the pattern's
 * other colour), with the picture and the club's crest as its pieces. The rest is Samer's to set
 * against the picture: the pattern, the maker's logo, the sponsors, the colour of the numbers.
 */
export function startKit(slot: number, reference: string, colors: readonly PictureColor[], crest?: string): ClubKit {
  const ordered = [...colors.filter((c) => !c.background), ...colors.filter((c) => c.background)].map((c) => c.color.toLowerCase()).filter((c) => HEX.test(c));
  const [body = '#ffffff', second] = ordered;
  const others: Partial<KitColors> = second !== undefined && second !== body ? { second, trim: second } : {};
  return { slot, pattern: 'plain', colors: { body, ...others }, pieces: { reference, ...(crest !== undefined ? { crest } : {}) } };
}

/** What wears kits of its own: a made club, or a national team the project makes. Its kits are in its spec. */
type Dressable = { spec: { kits?: ClubKits } };

/** A made club (or a national team) with these kits, or with none (`null` or an empty list): it then has the like-team's kit rows again. */
function withKits<T extends Dressable>(club: T, kits: readonly ClubKit[] | null): T {
  const { kits: was, ...spec } = club.spec;
  if (kits === null || kits.length === 0) return was === undefined ? club : { ...club, spec };
  return { ...club, spec: { ...spec, kits: { like: was?.like ?? SAMPLE_KIT, kits: [...kits].sort((a, b) => a.slot - b.slot) } } };
}

/**
 * One made club, or one national team the project makes (`NATIONAL_DESIGN`; Samer, 9 Dec 2026: its kits
 * are "Like made clubs"), changed. A change that changes nothing gives the project back as it is, the very same one.
 */
function changeClub(state: ProjectState, designId: string, source: string, change: <T extends Dressable>(club: T) => T): ProjectState {
  if (designId === NATIONAL_DESIGN) {
    const team = (state.nationalTeams ?? []).find((t) => t.source === source);
    if (team === undefined) return state;
    const next = change(team);
    if (next === team) return state;
    return { ...state, nationalTeams: (state.nationalTeams ?? []).map((t) => (t === team ? next : t)) };
  }
  const club = state.designs.find((d) => d.id === designId)?.clubs?.find((c) => c.source === source);
  if (club === undefined) return state;
  const next = change(club);
  if (next === club) return state;
  return updateDesign(state, designId, (d) => ({ ...d, clubs: (d.clubs ?? []).map((c) => (c === club ? next : c)) }) as Design);
}

/**
 * A made club with other colours from the source (an update, SMART.md section 3): its colours in
 * teams.txt change, and nothing else. Its kits stay as they are, because a kit is made from the
 * picture of the real kit and never from the source's colours (KITS.md). (Until the kits paper the
 * update painted the kits the rule had painted again; the rule is gone.)
 */
export function withSourceColors(club: MadeClub, colors: readonly string[]): MadeClub {
  const { colors: _was, ...rest } = club.spec;
  return { ...club, spec: colors.length > 0 ? { ...rest, colors: [...colors] } : rest };
}

/** Put one kit of a club in place of the kit it has for that slot, or add it when it has none. */
export function setKit(state: ProjectState, designId: string, source: string, kit: ClubKit): ProjectState {
  return changeClub(state, designId, source, <T extends Dressable>(club: T): T => {
    const kits = club.spec.kits?.kits;
    const others = Array.isArray(kits) ? kits.filter((k) => k.slot !== kit.slot) : [];
    return withKits(club, [...others, kit]);
  });
}

/** Take one kit of a club out. Its slot has the like-club's kit again. */
export function removeKit(state: ProjectState, designId: string, source: string, slot: number): ProjectState {
  return changeClub(state, designId, source, <T extends Dressable>(club: T): T => {
    const kits = club.spec.kits?.kits;
    if (!Array.isArray(kits) || !kits.some((k) => k.slot === slot)) return club;
    return withKits(club, kits.filter((k) => k.slot !== slot));
  });
}

/** Take all of a club's kits off: it has the kit rows of the club it is made like again. */
export function clearKits(state: ProjectState, designId: string, source: string): ProjectState {
  return changeClub(state, designId, source, <T extends Dressable>(club: T): T => withKits(club, null));
}

/** Take the kits off every made club and every national team the project makes. */
export function clearAllKits(state: ProjectState): ProjectState {
  let next = state;
  for (const team of dressedTeams(state)) if (team.kits !== undefined) next = clearKits(next, team.design, team.source);
  return next;
}

/**
 * Every kit that names no crest, of every team whose folder in the kit library has a crest.png, made to name that
 * crest.png (Samer, 10 Dec 2026: "Yes, those kits too"). A kit made before its team had a crest.png does not take it up
 * by itself: a generated kit names its crest when it is generated, a kit started from a picture when it is started. A
 * kit that names a crest already is left alone, whatever it names. A project with no such kit is given back as it is,
 * the very same one, with the count of the kits and teams that changed.
 */
export function crestOnKits(state: ProjectState, library: KitLibrary | null): { state: ProjectState; kits: number; teams: number } {
  let next = state;
  let kits = 0;
  let teams = 0;
  for (const team of dressedTeams(state)) {
    const crest = crestOf(clubFolder(library, team.teamId));
    const list = team.kits?.kits;
    if (crest === undefined || !isLibraryPath(crest, 'crest') || !Array.isArray(list)) continue;
    const bare = list.filter((kit) => kit.pieces?.crest === undefined);
    if (bare.length === 0) continue;
    for (const kit of bare) next = setKit(next, team.design, team.source, withPiece(kit, 'crest', crest));
    kits += bare.length;
    teams += 1;
  }
  return { state: next, kits, teams };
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
  const { mirror: _mirror, ...rest } = kit;
  // Only halves and a sash have a side to turn round.
  const next: ClubKit = { ...rest, pattern, ...(kit.mirror === true && (pattern === 'halves' || pattern === 'sash') ? { mirror: true } : {}) };
  const { second, trim, body } = kit.colors;
  if (pattern !== 'plain' && second === undefined && trim !== undefined && trim !== body) return { ...next, colors: { ...kit.colors, second: trim } };
  return next;
}

/** One piece of a kit set, or taken out (`undefined`). A place is kept only when it is one the kit library can have. */
export function withPiece<K extends 'reference' | 'crest' | 'maker' | 'makerColor'>(kit: ClubKit, key: K, value: string | undefined): ClubKit {
  const { [key]: _was, ...rest } = kit.pieces ?? {};
  const kind = key === 'makerColor' ? null : (key as 'reference' | 'crest' | 'maker');
  const ok = value !== undefined && (kind === null ? HEX.test(value.toLowerCase()) : isLibraryPath(value, kind));
  const pieces: KitPieces = ok ? { ...rest, [key]: kind === null ? value.toLowerCase() : value } : rest;
  // The maker's colour goes with the maker.
  if (key === 'maker' && !ok) delete pieces.makerColor;
  return { ...kit, pieces };
}

/** A kit's sponsors set: a list (an empty one says that it has none), or `undefined` when nobody has said. */
export function withSponsors(kit: ClubKit, sponsors: readonly KitSponsor[] | undefined): ClubKit {
  const { sponsors: _was, ...rest } = kit.pieces ?? {};
  return { ...kit, pieces: sponsors === undefined ? rest : { ...rest, sponsors: [...sponsors] } };
}
