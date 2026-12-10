/**
 * A real squad laid over the squad of a like-club (CLAUDE.md §4B).
 *
 * A club CompForge makes is a copy of a club of the game. Samer decided on 3 Dec 2026 that
 * its players get the names, numbers, positions and countries of the real squad list, and
 * that a player's abilities and looks are copied from a player of the like-club in the same
 * position. How the two lists are put together is Claude's:
 *
 *  1. Position by position (goalkeepers, defenders, midfielders, forwards), the first
 *     player of the list is laid over the first such player of the like-club, the second
 *     over the second, and so on. The like-club's players come in the order of its team
 *     sheet: the eleven, the bench, the reserves. So whoever the list names first gets the
 *     abilities of the like-club's first choice. A list does not say who plays.
 *  2. A place in the eleven or on the bench that nobody of its own position is left for takes
 *     a spare player of the list from another position: a midfielder's place a forward and the
 *     other way round, then a defender. A goalkeeper's place only ever takes a goalkeeper.
 *     He then plays there, with that like-player's abilities.
 *  3. A place that is still open stays the like-club's player, under his own name, when the
 *     team sheet needs him (the eleven, the bench, the captain, a set-piece taker). The
 *     like-club's other players are left out. A club with no list at all is the like-club's
 *     whole squad.
 *  4. When the list has more players of a position than the like-club, each further one is
 *     a second copy of a like-player of that position, starting from the last one, and is a
 *     reserve.
 *  5. A player wears the number the list gives him. Without one, or when it is taken, he
 *     wears the like-player's when that is free, else the lowest free number.
 *
 * Fillers (Samer, 10 Dec 2026: "also let it so if the teamm doesnt have a enough five it filler
 * players"; fillers.ts has his answers). With `fillers`, rule 3 is no more: a place the list has
 * nobody for is a filler, a made-up player of the team's country, and a squad of fewer than 27
 * players gets more fillers. Where those stand is Claude's: over the like-club's players the squad
 * has no copy of yet, in the order of its sheet (so its reserves first), then over further copies
 * from its last player. A filler wears the like-player's number when it is free.
 *
 * Pure: it reads nothing and writes nothing. `clubSquad` (club.ts) reads the like-club.
 */
import type { ClubPlayerSpec, PlayerName, SquadGroup, SquadMember } from './club.ts';
import { SHEET_BENCH_END } from './club.ts';
import { plural } from './util.ts';

/** A player as a squad list has him. */
export interface ListedPlayer {
  name: string;
  /** The number on his shirt, 1 to 99. */
  number: number | null;
  position: SquadGroup | null;
  /** His country as the list writes it (Wikipedia: FIFA's three-letter code). */
  nation: string | null;
}

/** Words that belong to the family name that follows them: "El Shenawy", "Ben Hammouda", "van Dijk". */
const PARTICLES: ReadonlySet<string> = new Set([
  'el', 'al', 'abu', 'abou', 'abo', 'ben', 'bin', 'ibn', 'abd', 'abdel', 'abdul', 'de', 'da', 'do', 'dos', 'das', 'di', 'del', 'della', 'van', 'von', 'der', 'den',
  'la', 'le', 'ter', 'ten',
]);

/**
 * A name as a list writes it, as the game keeps names: a first name, a last name, and for a
 * player known by one name that name as well.
 *
 *  - `Mohamed El Shenawy`: first "Mohamed", last "El Shenawy" (a particle stays with the family name).
 *  - `Hassan Mahmoud Shahin`: first "Hassan Mahmoud", last "Shahin" (stock has 1,900 first names of two words).
 *  - `Mohamed "Shika" Ibrahim`: first "Mohamed", last "Ibrahim", known as "Shika", as stock has Nabil Emad "Donga".
 *  - `Zizo`: a list that gives one name gives the name he is known by. No player of stock is without a first
 *    or a last name, so the one name is written into both.
 */
export function splitName(listed: string): PlayerName {
  let known = '';
  const rest = listed.replace(/["“”„]([^"“”„]+)["“”„]/, (_all, nick: string) => {
    known = nick.trim();
    return ' ';
  });
  const words = rest.split(/\s+/).filter((w) => w !== '');
  if (words.length === 0) return known === '' ? { first: '', last: '' } : { first: known, last: known, common: known };
  if (words.length === 1) {
    const only = words[0]!;
    return { first: only, last: only, common: known === '' ? only : known };
  }
  let from = words.length - 1;
  while (from > 1 && PARTICLES.has(words[from - 1]!.toLowerCase())) from--;
  const name: PlayerName = { first: words.slice(0, from).join(' '), last: words.slice(from).join(' ') };
  if (known !== '') name.common = known;
  return name;
}

export interface LaidPlayer {
  /** What `addClub` is given for him. */
  spec: ClubPlayerSpec;
  /** The name he goes by: the list's, a filler's, or the like-player's when he stays under his own. */
  name: string;
  /** True for a player of the list; false for a filler and for a player of the like-club who stays under his own name. */
  listed: boolean;
  /** True for a filler: a made-up player where the list has nobody (`LayOverOptions.fillers`). */
  filler: boolean;
  /** The position the list gives him; for a like-club player, his own. */
  group: SquadGroup | null;
  /** The like-player whose abilities and looks he has. */
  like: SquadMember;
  /** True when he takes the like-player's place on the team sheet; false for a further copy, who is a reserve. */
  first: boolean;
  /** True when the like-player is of another position than the list gives him (rule 2). */
  moved: boolean;
  /** The player of the list he is, as it was given; null for a player of the like-club who stays under his own name. */
  source: ListedPlayer | null;
}

export interface LaidOver {
  /** The squad in the order of the team sheet: the like-club's places, then the further copies. */
  players: LaidPlayer[];
  /** Players of the list that found no place. */
  leftOut: ListedPlayer[];
  /** Countries the list names that could not be told; those players keep the like-player's country. */
  unknownNations: string[];
  /** What is not as the list has it, as sentences for a screen or a log. */
  notes: string[];
}

/** Fillers for a squad (Samer, 10 Dec 2026): made-up players where the list has nobody. */
export interface SquadFillers {
  /** How many players the squad is filled up to (Samer: 27 for a club, `FILLER_CLUB_SIZE`). A longer list stays as it is. */
  size: number;
  /** The name of the filler with this player id (`fillerName`). */
  name: (playerId: number) => PlayerName;
  /** `nationid` of the team's country, which a filler plays for. Left out, the like-player's. */
  nationality?: number;
}

export interface LayOverOptions {
  /** Hands out the ids of the new players, one per call. */
  nextPlayerId: () => number;
  /** `nationid` for a country as the list writes it, or null when it cannot be told. Left out, nobody's country is changed. */
  nationOf?: (nation: string) => number | null;
  /** Places on a team sheet. Stock: 52. */
  sheetPlaces?: number;
  /**
   * Fillers: a place the list has nobody for is a filler, not the like-club's player under his own
   * name, and the squad is filled up to `size`. Left out, as before 10 Dec 2026.
   */
  fillers?: SquadFillers;
}

/**
 * The like-club's players a squad is filled up with: those it has no copy of yet (`has`, by their
 * ids), in the order of its sheet; then further copies, from its last player back (Claude's).
 */
export function fillerPlaces(like: readonly SquadMember[], has: ReadonlySet<number>, count: number): { like: SquadMember; first: boolean }[] {
  const out: { like: SquadMember; first: boolean }[] = [];
  for (const m of like) {
    if (out.length >= count) break;
    if (!has.has(m.playerId)) out.push({ like: m, first: true });
  }
  for (let i = 0; out.length < count && like.length > 0; i++) out.push({ like: like[like.length - 1 - (i % like.length)]!, first: false });
  return out;
}

const GROUPS: readonly SquadGroup[] = ['GK', 'DF', 'MF', 'FW'];
/** Where a place looks for a spare player when its own position has none left (rule 2). */
const NEIGHBOURS: Readonly<Record<SquadGroup, readonly SquadGroup[]>> = { GK: [], DF: ['MF', 'FW'], MF: ['FW', 'DF'], FW: ['MF', 'DF'] };
const GROUP_WORDS: Readonly<Record<SquadGroup, string>> = { GK: 'goalkeeper', DF: 'defender', MF: 'midfielder', FW: 'forward' };

interface Seat {
  like: SquadMember;
  listed: ListedPlayer | null;
  first: boolean;
}

export function layOverSquad(like: readonly SquadMember[], list: readonly ListedPlayer[], options: LayOverOptions): LaidOver {
  const notes: string[] = [];
  const leftOut: ListedPlayer[] = [];
  const likeBy = new Map<SquadGroup, SquadMember[]>(GROUPS.map((g) => [g, like.filter((m) => m.group === g)]));
  const partner = new Map<number, ListedPlayer>();
  const spare = new Map<SquadGroup, ListedPlayer[]>();

  // 1. position by position, in the order of the two lists
  for (const g of GROUPS) {
    const places = likeBy.get(g)!;
    const listed = list.filter((p) => p.position === g);
    listed.slice(0, places.length).forEach((p, i) => partner.set(places[i]!.playerId, p));
    spare.set(g, listed.slice(places.length));
  }

  // 2. a place the sheet needs takes a spare player of a neighbouring position
  const movedTo = new Map<ListedPlayer, SquadGroup>();
  for (const m of like) {
    if (!m.needed || m.group === null || partner.has(m.playerId)) continue;
    for (const g of NEIGHBOURS[m.group]) {
      const next = spare.get(g)!.shift();
      if (next === undefined) continue;
      partner.set(m.playerId, next);
      movedTo.set(next, m.group);
      break;
    }
  }

  // A player the list gives no position takes a place nobody has yet, in the order of the sheet.
  const open = like.filter((m) => !partner.has(m.playerId));
  const noPosition = list.filter((p) => p.position === null);
  noPosition.slice(0, open.length).forEach((p, i) => partner.set(open[i]!.playerId, p));

  // 3. who of the like-club is in the squad; 4. further copies
  const fill = options.fillers;
  const inSquad = (m: SquadMember): boolean => partner.has(m.playerId) || m.needed || (list.length === 0 && fill === undefined);
  const copies: Seat[] = [];
  for (const g of GROUPS) {
    const places = likeBy.get(g)!;
    spare.get(g)!.forEach((p, i) => {
      if (places.length === 0) leftOut.push(p);
      else copies.push({ like: places[places.length - 1 - (i % places.length)]!, listed: p, first: false });
    });
  }
  noPosition.slice(open.length).forEach((p, i) => {
    if (like.length === 0) leftOut.push(p);
    else copies.push({ like: like[like.length - 1 - (i % like.length)]!, listed: p, first: false });
  });
  // Fillers: the squad up to its size, over the like-club's players it has no copy of, then further copies.
  const firsts = new Set(like.filter(inSquad).map((m) => m.playerId));
  const more: Seat[] = [];
  if (fill) {
    for (const x of fillerPlaces(like, firsts, fill.size - firsts.size - copies.length)) {
      if (x.first) firsts.add(x.like.playerId);
      else more.push({ like: x.like, listed: null, first: false });
    }
  }
  const seats: Seat[] = [
    ...like.filter((m) => firsts.has(m.playerId)).map((m) => ({ like: m, listed: partner.get(m.playerId) ?? null, first: true })),
    ...copies,
    ...more,
  ];

  // The sheet has only so many places after the bench: who does not fit is left out, from the end.
  const room = (options.sheetPlaces ?? 52) - SHEET_BENCH_END;
  const inReserve = (s: Seat): boolean => !s.first || s.like.slot < 0 || s.like.slot >= SHEET_BENCH_END;
  let reserves = seats.filter(inReserve).length;
  for (let i = seats.length - 1; i >= 0 && reserves > room; i--) {
    const seat = seats[i]!;
    if (!inReserve(seat) || seat.like.needed && seat.first) continue;
    seats.splice(i, 1);
    reserves--;
    if (seat.listed) leftOut.unshift(seat.listed);
  }

  // 5. numbers
  const numbers = new Map<Seat, number>();
  const taken = new Set<number>();
  const give = (seat: Seat, n: number): void => {
    numbers.set(seat, n);
    taken.add(n);
  };
  const usable = (n: number | null): n is number => n !== null && Number.isInteger(n) && n >= 1 && n <= 99 && !taken.has(n);
  for (const seat of seats) if (seat.listed && usable(seat.listed.number)) give(seat, seat.listed.number);
  const renumbered = seats.filter((s) => s.listed && s.listed.number !== null && !numbers.has(s)).length;
  for (const seat of seats) if (!numbers.has(seat) && seat.first && usable(seat.like.number)) give(seat, seat.like.number);
  let lowest = 1;
  for (const seat of seats) {
    if (numbers.has(seat)) continue;
    while (taken.has(lowest)) lowest++;
    give(seat, lowest);
  }

  // The specs
  const unknown = new Map<string, number>();
  const players: LaidPlayer[] = seats.map((seat) => {
    const spec: ClubPlayerSpec = { like: seat.like.playerId, playerId: options.nextPlayerId(), number: numbers.get(seat)! };
    if (seat.listed) {
      spec.name = splitName(seat.listed.name);
      const nation = seat.listed.nation?.trim() ?? '';
      if (nation !== '' && options.nationOf) {
        const id = options.nationOf(nation);
        if (id === null) unknown.set(nation, (unknown.get(nation) ?? 0) + 1);
        else spec.nationality = id;
      }
    } else if (fill) {
      spec.name = fill.name(spec.playerId);
      if (fill.nationality !== undefined) spec.nationality = fill.nationality;
      spec.filler = true;
    }
    const moved = seat.listed !== null && movedTo.has(seat.listed) && seat.first;
    return {
      spec,
      name: spec.name ? listedName(spec.name) : seat.like.name,
      listed: seat.listed !== null,
      filler: spec.filler === true,
      group: seat.listed ? seat.listed.position : seat.like.group,
      like: seat.like,
      first: seat.first,
      moved,
      source: seat.listed,
    };
  });

  // What is not as the list has it
  const kept = players.filter((p) => !p.listed && !p.filler);
  const fillers = players.filter((p) => p.filler);
  if (list.length === 0) {
    if (kept.length > 0) notes.push(`No squad list: all ${plural(kept.length, 'player')} are the like-club's, under their own names.`);
    if (fillers.length > 0) notes.push(`No squad list: all ${plural(fillers.length, 'player')} are fillers, made-up players.`);
  } else {
    if (kept.length > 0) {
      notes.push(`${plural(kept.length, 'player')} of the like-club ${kept.length === 1 ? 'stays' : 'stay'} under ${kept.length === 1 ? 'his' : 'their'} own ${kept.length === 1 ? 'name' : 'names'}, because the list has nobody for ${kept.length === 1 ? 'his place' : 'their places'}: ${kept.map((p) => p.name).join(', ')}.`);
    }
    if (fillers.length > 0) {
      const sheet = fillers.filter((p) => p.first && p.like.needed).length;
      const why = [sheet > 0 ? `${sheet} for places the team sheet needs` : '', fillers.length > sheet ? `${fillers.length - sheet} to fill the squad up to ${fill!.size}` : ''].filter((s) => s !== '');
      notes.push(`${plural(fillers.length, 'filler')}, made-up ${fillers.length === 1 ? 'player' : 'players'}, ${fillers.length === 1 ? 'stands' : 'stand'} where the list has nobody: ${why.join(', ')}.`);
    }
  }
  const moved = players.filter((p) => p.moved);
  if (moved.length > 0) {
    notes.push(`${plural(moved.length, 'player')} ${moved.length === 1 ? 'plays' : 'play'} in another position than the list says, to fill the eleven and the bench: ${moved.map((p) => `${p.name} (${GROUP_WORDS[p.group!]}, as a ${GROUP_WORDS[p.like.group!]})`).join(', ')}.`);
  }
  const shared = players.filter((p) => !p.first && p.listed).length;
  if (shared > 0) notes.push(`${plural(shared, 'player')} ${shared === 1 ? 'shares' : 'share'} a like-player with another: the list has more players of a position than the like-club.`);
  if (renumbered > 0) notes.push(`${plural(renumbered, 'player')} ${renumbered === 1 ? 'wears' : 'wear'} another number than the list gives: the number was taken.`);
  if (unknown.size > 0) {
    notes.push(`Not a country the game knows: ${[...unknown].map(([code, n]) => `${code} (${plural(n, 'player')})`).join(', ')}. They keep the like-player's country.`);
  }
  if (leftOut.length > 0) notes.push(`${plural(leftOut.length, 'player')} of the list found no place and ${leftOut.length === 1 ? 'is' : 'are'} left out: ${leftOut.map((p) => p.name).join(', ')}.`);

  return { players, leftOut, unknownNations: [...unknown.keys()], notes };
}

/** A made squad with its fillers (`fillSquad`). */
export interface FilledSquad {
  squad: ClubPlayerSpec[];
  /** Players of the like-club under their own names who are fillers now. */
  renamed: number;
  /** Fillers that came in to fill the squad up to its size. */
  added: number;
}

/**
 * The squad of a club that was made before fillers, with fillers (Samer, 10 Dec 2026: "A button"):
 *  - a player of the like-club who stands under his own name (a made player with no name of his own) is
 *    a filler now: his id, number, place, rating and model player stay as they are, and he gets a
 *    filler's name and the team's country;
 *  - a squad of fewer than `size` players gets more fillers, as `layOverSquad` gives a new club: over the
 *    like-club's players it has no copy of yet, in the order of its sheet, then over further copies. Each
 *    gets the next id and wears the like-player's number when it is free, else the lowest free one.
 * A player of the list, a player of the tables (`existing`) and a filler stay as they are, and nothing
 * is taken out: a squad longer than `size` stays as long.
 */
export function fillSquad(like: readonly SquadMember[], squad: readonly ClubPlayerSpec[], fillers: SquadFillers & { nextPlayerId: () => number }): FilledSquad {
  const country = fillers.nationality !== undefined ? { nationality: fillers.nationality } : {};
  let renamed = 0;
  const out: ClubPlayerSpec[] = squad.map((p) => {
    if (p.existing || p.filler || p.name !== undefined) return p;
    renamed++;
    return { ...p, name: fillers.name(p.playerId), ...country, filler: true as const };
  });
  const numbers = new Set(out.map((p) => p.number));
  const free = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 99 && !numbers.has(n);
  let lowest = 1;
  const more = fillerPlaces(like, new Set(out.map((p) => p.like)), fillers.size - out.length);
  for (const x of more) {
    let number = x.like.number;
    if (!x.first || !free(number)) {
      while (lowest <= 99 && !free(lowest)) lowest++;
      if (lowest > 99) break;
      number = lowest;
    }
    numbers.add(number);
    const playerId = fillers.nextPlayerId();
    out.push({ like: x.like.playerId, playerId, number, name: fillers.name(playerId), ...country, filler: true });
  }
  return { squad: out, renamed, added: out.length - squad.length };
}

/** The name a player goes by in a list: the one he is known by, else first and last name. */
export function listedName(name: PlayerName): string {
  return name.common !== undefined && name.common !== '' ? name.common : `${name.first} ${name.last}`.trim();
}
