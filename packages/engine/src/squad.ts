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
  /** The name he goes by: the list's, or the like-player's when he stays under his own. */
  name: string;
  /** True for a player of the list; false for a player of the like-club who stays under his own name. */
  listed: boolean;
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

export interface LayOverOptions {
  /** Hands out the ids of the new players, one per call. */
  nextPlayerId: () => number;
  /** `nationid` for a country as the list writes it, or null when it cannot be told. Left out, nobody's country is changed. */
  nationOf?: (nation: string) => number | null;
  /** Places on a team sheet. Stock: 52. */
  sheetPlaces?: number;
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
  const seats: Seat[] = like
    .filter((m) => partner.has(m.playerId) || m.needed || list.length === 0)
    .map((m) => ({ like: m, listed: partner.get(m.playerId) ?? null, first: true }));
  for (const g of GROUPS) {
    const places = likeBy.get(g)!;
    spare.get(g)!.forEach((p, i) => {
      if (places.length === 0) leftOut.push(p);
      else seats.push({ like: places[places.length - 1 - (i % places.length)]!, listed: p, first: false });
    });
  }
  noPosition.slice(open.length).forEach((p, i) => {
    if (like.length === 0) leftOut.push(p);
    else seats.push({ like: like[like.length - 1 - (i % like.length)]!, listed: p, first: false });
  });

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
    }
    const moved = seat.listed !== null && movedTo.has(seat.listed) && seat.first;
    return {
      spec,
      name: seat.listed ? listedName(spec.name!) : seat.like.name,
      listed: seat.listed !== null,
      group: seat.listed ? seat.listed.position : seat.like.group,
      like: seat.like,
      first: seat.first,
      moved,
      source: seat.listed,
    };
  });

  // What is not as the list has it
  const kept = players.filter((p) => !p.listed);
  if (list.length === 0) {
    if (kept.length > 0) notes.push(`No squad list: all ${plural(kept.length, 'player')} are the like-club's, under their own names.`);
  } else if (kept.length > 0) {
    notes.push(`${plural(kept.length, 'player')} of the like-club ${kept.length === 1 ? 'stays' : 'stay'} under ${kept.length === 1 ? 'his' : 'their'} own ${kept.length === 1 ? 'name' : 'names'}, because the list has nobody for ${kept.length === 1 ? 'his place' : 'their places'}: ${kept.map((p) => p.name).join(', ')}.`);
  }
  const moved = players.filter((p) => p.moved);
  if (moved.length > 0) {
    notes.push(`${plural(moved.length, 'player')} ${moved.length === 1 ? 'plays' : 'play'} in another position than the list says, to fill the eleven and the bench: ${moved.map((p) => `${p.name} (${GROUP_WORDS[p.group!]}, as a ${GROUP_WORDS[p.like.group!]})`).join(', ')}.`);
  }
  const copies = players.filter((p) => !p.first).length;
  if (copies > 0) notes.push(`${plural(copies, 'player')} ${copies === 1 ? 'shares' : 'share'} a like-player with another: the list has more players of a position than the like-club.`);
  if (renumbered > 0) notes.push(`${plural(renumbered, 'player')} ${renumbered === 1 ? 'wears' : 'wear'} another number than the list gives: the number was taken.`);
  if (unknown.size > 0) {
    notes.push(`Not a country the game knows: ${[...unknown].map(([code, n]) => `${code} (${plural(n, 'player')})`).join(', ')}. They keep the like-player's country.`);
  }
  if (leftOut.length > 0) notes.push(`${plural(leftOut.length, 'player')} of the list found no place and ${leftOut.length === 1 ? 'is' : 'are'} left out: ${leftOut.map((p) => p.name).join(', ')}.`);

  return { players, leftOut, unknownNations: [...unknown.keys()], notes };
}

/** The name a player goes by in a list: the one he is known by, else first and last name. */
export function listedName(name: PlayerName): string {
  return name.common !== undefined && name.common !== '' ? name.common : `${name.first} ${name.last}`.trim();
}
