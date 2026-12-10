/**
 * A real squad laid over the squad of a like-club (CLAUDE.md §4B), the names of its players
 * as the game keeps names, and their countries.
 *
 * The squads and the names here are made up, apart from the checks against the reference tables at the end.
 */
import { describe, expect, it } from 'vitest';
import {
  addClub, clubSquad, columnIndex, fcIndex, fifaCountry, fillSquad, layOverSquad, listedName, nationOfFifaCode, splitName, toInt,
  type ListedPlayer, type PlayerName, type SquadGroup, type SquadMember,
} from '../src/index.ts';
import { loadClubDb } from './helpers.ts';

/** A like-club: `shape` says how many of each position are in the eleven, on the bench and in reserve. */
function likeClub(shape: Record<SquadGroup, [eleven: number, bench: number, reserve: number]>): SquadMember[] {
  const members: SquadMember[] = [];
  // The eleven takes places 0 to 10 of a team sheet, the bench 11 to 22, the reserves 23 and up.
  const firstPlace = [0, 11, 23] as const;
  for (const part of [0, 1, 2] as const) {
    let slot: number = firstPlace[part];
    for (const group of ['GK', 'DF', 'MF', 'FW'] as const) {
      for (let i = 0; i < shape[group][part]; i++) {
        const n = members.length + 1;
        members.push({ playerId: 1000 + n, slot: slot++, needed: part < 2, group, number: n, name: `Like ${group}${n}`, overall: 70, nationality: 183 });
      }
    }
  }
  return members;
}

/** 1 + 4 + 4 + 2 in the eleven, 1 + 2 + 2 + 2 on the bench, 1 + 2 + 2 + 1 in reserve: 24 players, numbered 1 to 24 in that order. */
const LIKE = likeClub({ GK: [1, 1, 1], DF: [4, 2, 2], MF: [4, 2, 2], FW: [2, 2, 1] });

const listed = (name: string, position: SquadGroup | null, number: number | null = null, nation: string | null = 'TLD'): ListedPlayer => ({ name, number, position, nation });
const many = (group: SquadGroup, count: number, nation = 'TLD'): ListedPlayer[] => Array.from({ length: count }, (_, i) => listed(`${group} Player${i + 1}`, group, null, nation));

function lay(list: readonly ListedPlayer[], like: readonly SquadMember[] = LIKE) {
  let next = 88151;
  return layOverSquad(like, list, { nextPlayerId: () => next++, nationOf: (code) => (code === 'TLD' ? 5 : code === 'NRD' ? 6 : null) });
}

describe('the made-up like-club', () => {
  it('has its eleven, its bench and its reserves where a team sheet has them', () => {
    expect(LIKE.length).toBe(24);
    expect(LIKE.filter((m) => m.slot < 11).map((m) => m.group).join(' ')).toBe('GK DF DF DF DF MF MF MF MF FW FW');
    expect(LIKE.filter((m) => m.slot >= 11 && m.slot < 23).length).toBe(7);
    expect(LIKE.filter((m) => m.needed).length).toBe(18);
    expect(LIKE.filter((m) => m.slot >= 23).map((m) => m.group).join(' ')).toBe('GK DF DF MF MF FW');
  });
});

describe('layOverSquad', () => {
  it('lays the list over the like-club position by position, in the order of the two', () => {
    const list = [...many('GK', 3), ...many('DF', 8), ...many('MF', 8), ...many('FW', 5)];
    const laid = lay(list);
    expect(laid.players.length).toBe(24);
    expect(laid.notes).toEqual([]);
    expect(laid.leftOut).toEqual([]);
    // The first goalkeeper of the list is the like-club's first goalkeeper, the second its second.
    const keepers = laid.players.filter((p) => p.group === 'GK');
    expect(keepers.map((p) => [p.name, p.like.name, p.like.slot])).toEqual([['GK Player1', 'Like GK1', 0], ['GK Player2', 'Like GK12', 11], ['GK Player3', 'Like GK19', 23]]);
    // The squad comes in the order of the like-club's sheet, and everybody takes the place of his like-player.
    expect(laid.players.map((p) => p.like.playerId)).toEqual(LIKE.map((m) => m.playerId));
    expect(laid.players.every((p) => p.listed && p.first && !p.moved)).toBe(true);
    expect(laid.players.map((p) => p.spec.playerId)).toEqual(Array.from({ length: 24 }, (_, i) => 88151 + i));
    expect(laid.players[0]!.spec).toEqual({ like: 1001, playerId: 88151, number: 1, name: { first: 'GK', last: 'Player1' }, nationality: 5 });
  });

  it('makes a further copy of a like-player for whoever the like-club has no place for, from its last one', () => {
    const laid = lay([...many('GK', 3), ...many('DF', 8), ...many('MF', 8), ...many('FW', 8)]);
    expect(laid.players.length).toBe(27);
    const extra = laid.players.slice(24);
    expect(extra.map((p) => [p.name, p.like.name, p.first])).toEqual([['FW Player6', 'Like FW24', false], ['FW Player7', 'Like FW18', false], ['FW Player8', 'Like FW17', false]]);
    expect(laid.notes).toEqual(['3 players share a like-player with another: the list has more players of a position than the like-club.']);
  });

  it('fills a place of the eleven or the bench from a neighbouring position before it keeps a like-club name', () => {
    // Two midfielders short and three forwards over: two forwards take the midfield places the sheet needs.
    const laid = lay([...many('GK', 3), ...many('DF', 8), ...many('MF', 4), ...many('FW', 8)]);
    const moved = laid.players.filter((p) => p.moved);
    // The like-club's bench: a goalkeeper in place 11, defenders in 12 and 13, midfielders in 14 and 15.
    expect(moved.map((p) => [p.name, p.group, p.like.group, p.like.slot])).toEqual([['FW Player6', 'FW', 'MF', 14], ['FW Player7', 'FW', 'MF', 15]]);
    // The two midfield reserves of the like-club are not needed and nobody is left for them: they are left out.
    expect(laid.players.filter((p) => !p.listed)).toEqual([]);
    expect(laid.players.length).toBe(3 + 8 + 4 + 8);
    expect(laid.players.at(-1)).toMatchObject({ name: 'FW Player8', first: false });
    expect(laid.notes).toEqual([
      '2 players play in another position than the list says, to fill the eleven and the bench: FW Player6 (forward, as a midfielder), FW Player7 (forward, as a midfielder).',
      '1 player shares a like-player with another: the list has more players of a position than the like-club.',
    ]);
  });

  it('never puts an outfield player in goal', () => {
    const laid = lay([...many('GK', 1), ...many('DF', 12), ...many('MF', 8), ...many('FW', 5)]);
    const keepers = laid.players.filter((p) => p.like.group === 'GK');
    // The bench goalkeeper stays the like-club's, under his own name; its third goalkeeper is left out.
    expect(keepers.map((p) => [p.name, p.listed])).toEqual([['GK Player1', true], ['Like GK12', false]]);
    // He is the twelfth of the sheet, so he gets the twelfth id; his name and his country are not touched.
    expect(keepers[1]!.spec).toEqual({ like: 1012, playerId: 88162, number: 12 });
    expect(laid.notes[0]).toBe('1 player of the like-club stays under his own name, because the list has nobody for his place: Like GK12.');
  });

  it('keeps the like-club players the team sheet needs when the list is short', () => {
    const laid = lay([...many('GK', 1), ...many('DF', 3), ...many('MF', 3), ...many('FW', 1)]);
    expect(laid.players.length).toBe(18);
    expect(laid.players.filter((p) => p.listed).length).toBe(8);
    expect(laid.players.every((p) => p.like.needed)).toBe(true);
    expect(laid.notes[0]).toMatch(/^10 players of the like-club stay under their own names, because the list has nobody for their places: Like DF5, /);
  });

  it('is the like-club as it is when there is no list', () => {
    const laid = lay([]);
    expect(laid.players.length).toBe(24);
    expect(laid.players.every((p) => !p.listed && p.first && p.spec.name === undefined && p.spec.nationality === undefined)).toBe(true);
    expect(laid.players.map((p) => p.spec.number)).toEqual(LIKE.map((m) => m.number));
    expect(laid.notes).toEqual(["No squad list: all 24 players are the like-club's, under their own names."]);
  });

  it('gives a player with no position a place nobody has', () => {
    const laid = lay([...many('GK', 3), ...many('DF', 8), ...many('MF', 7), ...many('FW', 5), listed('Somebody Else', null, 77)]);
    const him = laid.players.find((p) => p.name === 'Somebody Else')!;
    expect([him.like.name, him.group, him.first, him.spec.number]).toEqual(['Like MF23', null, true, 77]);
    expect(laid.players.length).toBe(24);
  });

  it('gives everybody a number of his own: the list first, then the like-player, then the lowest free one', () => {
    const list = [
      listed('First Keeper', 'GK', 16), listed('Second Keeper', 'GK', 16), listed('Third Keeper', 'GK'),
      ...many('DF', 8), ...many('MF', 8), ...many('FW', 5),
    ];
    const laid = lay(list);
    const number = (name: string): number => laid.players.find((p) => p.name === name)!.spec.number;
    expect(number('First Keeper')).toBe(16);
    // 16 is taken, so he wears his like-player's 12; the third wears his like-player's 19.
    expect(number('Second Keeper')).toBe(12);
    expect(number('Third Keeper')).toBe(19);
    // The like-player with 16 is a midfielder, and the list gives his copy no number: the lowest free one,
    // which is the 1 the first keeper did not take.
    const sixteen = laid.players.find((p) => p.like.number === 16)!;
    expect([sixteen.name, sixteen.spec.number]).toEqual(['MF Player6', 1]);
    const numbers = laid.players.map((p) => p.spec.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.every((n) => n >= 1 && n <= 99)).toBe(true);
    expect(laid.notes).toEqual(['1 player wears another number than the list gives: the number was taken.']);
  });

  it('says which countries it could not tell, and leaves those players the like-player\'s', () => {
    const list = [listed('Home Keeper', 'GK', 1, 'TLD'), listed('Far Keeper', 'GK', 2, 'XYZ'), listed('No Country', 'GK', 3, null), ...many('DF', 8), ...many('MF', 8), ...many('FW', 5)];
    const laid = lay(list);
    const nation = (name: string): number | undefined => laid.players.find((p) => p.name === name)!.spec.nationality;
    expect([nation('Home Keeper'), nation('Far Keeper'), nation('No Country')]).toEqual([5, undefined, undefined]);
    expect(laid.unknownNations).toEqual(['XYZ']);
    expect(laid.notes).toEqual(["Not a country the game knows: XYZ (1 player). They keep the like-player's country."]);
  });

  it('leaves out who does not fit on a team sheet, from the end of the list', () => {
    const laid = lay([...many('GK', 3), ...many('DF', 8), ...many('MF', 8), ...many('FW', 40)]);
    // 18 in the eleven and on the bench, and 29 places after the bench.
    expect(laid.players.length).toBe(18 + 29);
    expect(laid.leftOut.map((p) => p.name)).toEqual(['FW Player29', 'FW Player30', 'FW Player31', 'FW Player32', 'FW Player33', 'FW Player34', 'FW Player35', 'FW Player36', 'FW Player37', 'FW Player38', 'FW Player39', 'FW Player40']);
    expect(laid.notes.at(-1)).toMatch(/^12 players of the list found no place and are left out: FW Player29, /);
    const numbers = laid.players.map((p) => p.spec.number);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('has nothing to lay a list over when the like-club has no players', () => {
    const laid = lay(many('GK', 2), []);
    expect(laid.players).toEqual([]);
    expect(laid.leftOut.length).toBe(2);
  });
});

describe('layOverSquad with fillers (Samer, 10 Dec 2026)', () => {
  /** A filler's name: made from his id here, so a test can tell who is who. */
  const name = (id: number): PlayerName => ({ first: 'Made', last: `Up${id}` });
  function filled(list: readonly ListedPlayer[], size: number, like: readonly SquadMember[] = LIKE) {
    let next = 88151;
    return layOverSquad(like, list, { nextPlayerId: () => next++, nationOf: (code) => (code === 'TLD' ? 5 : null), fillers: { size, name, nationality: 5 } });
  }

  it('puts a filler in every place of the sheet the list has nobody for, then fills the squad up to its size', () => {
    const laid = filled([...many('GK', 1), ...many('DF', 3), ...many('MF', 3), ...many('FW', 1)], 22);
    expect(laid.players.length).toBe(22);
    expect(laid.players.filter((p) => p.listed).length).toBe(8);
    const fillers = laid.players.filter((p) => p.filler);
    expect(fillers.length).toBe(14);
    // Nobody stays under the like-club's name: the ten places of the sheet are fillers, then four reserves in the order of its sheet.
    expect(laid.players.filter((p) => !p.listed && !p.filler)).toEqual([]);
    expect(fillers.filter((p) => p.like.needed).length).toBe(10);
    expect(fillers.filter((p) => !p.like.needed).map((p) => p.like.name)).toEqual(['Like GK19', 'Like DF20', 'Like DF21', 'Like MF22']);
    expect(fillers.every((p) => p.first && p.source === null && p.group === p.like.group)).toBe(true);
    // A filler has a made-up name and the team's country, and is marked.
    const first = fillers[0]!;
    expect(first.spec).toEqual({ like: first.like.playerId, playerId: first.spec.playerId, number: first.like.number, name: { first: 'Made', last: `Up${first.spec.playerId}` }, nationality: 5, filler: true });
    expect(first.name).toBe(`Made Up${first.spec.playerId}`);
    expect(laid.notes).toEqual(['14 fillers, made-up players, stand where the list has nobody: 10 for places the team sheet needs, 4 to fill the squad up to 22.']);
  });

  it('makes a club with no list all fillers, as many as its size, and further copies from its last player past its like-club', () => {
    const few = filled([], 20);
    expect(few.players.length).toBe(20);
    expect(few.players.every((p) => p.filler && p.first)).toBe(true);
    // Its eleven and bench, then the like-club's first two reserves.
    expect(few.players.map((p) => p.like.playerId)).toEqual(LIKE.slice(0, 20).map((m) => m.playerId));
    expect(few.notes).toEqual(['No squad list: all 20 players are fillers, made-up players.']);
    const many27 = filled([], 27);
    expect(many27.players.length).toBe(27);
    expect(many27.players.slice(24).map((p) => [p.like.name, p.first])).toEqual([['Like FW24', false], ['Like MF23', false], ['Like MF22', false]]);
    const numbers = many27.players.map((p) => p.spec.number);
    expect(new Set(numbers).size).toBe(27);
    // A further copy wears the lowest free number: the like-club's 1 to 24 are taken.
    expect(numbers.slice(24)).toEqual([25, 26, 27]);
  });

  it('leaves a list that is as long as the squad as it is, and fills a shorter one up', () => {
    const list = [...many('GK', 3), ...many('DF', 8), ...many('MF', 8), ...many('FW', 5)];
    expect(filled(list, 24).players.filter((p) => p.filler)).toEqual([]);
    expect(filled(list, 20).players.length).toBe(24);
    const up = filled(list, 27);
    expect(up.players.length).toBe(27);
    expect(up.players.filter((p) => p.filler).map((p) => [p.like.name, p.first])).toEqual([['Like FW24', false], ['Like MF23', false], ['Like MF22', false]]);
    expect(up.notes).toEqual(['3 fillers, made-up players, stand where the list has nobody: 3 to fill the squad up to 27.']);
  });

  it('is as before without fillers', () => {
    const list = [...many('GK', 1), ...many('DF', 3), ...many('MF', 3), ...many('FW', 1)];
    expect(lay(list).players.every((p) => !p.filler)).toBe(true);
    expect(lay([]).players.length).toBe(24);
  });
});

describe('fillSquad (a club made before fillers)', () => {
  const name = (id: number): PlayerName => ({ first: 'Made', last: `Up${id}` });

  it('makes the like-club\'s players under their own names fillers: their ids, numbers, places and models stay', () => {
    const before = lay([...many('GK', 1), ...many('DF', 3), ...many('MF', 3), ...many('FW', 1)]).players.map((p) => p.spec);
    // Rated before, as a made club since 9 Dec 2026 is: every player has a model.
    const rated = before.map((p, i) => ({ ...p, model: 500 + i, rating: 60 }));
    let next = 90000;
    const done = fillSquad(LIKE, rated, { size: 18, name, nationality: 5, nextPlayerId: () => next++ });
    expect(done.renamed).toBe(10);
    expect(done.added).toBe(0);
    expect(done.squad.length).toBe(18);
    done.squad.forEach((p, i) => {
      const was = rated[i]!;
      expect([p.like, p.playerId, p.number, p.model, p.rating]).toEqual([was.like, was.playerId, was.number, was.model, was.rating]);
      if (was.name !== undefined) expect(p).toBe(was);
      else expect(p).toMatchObject({ name: { first: 'Made', last: `Up${was.playerId}` }, nationality: 5, filler: true });
    });
  });

  it('fills a short squad up to its size with new players, and takes nobody out of a long one', () => {
    const before = lay([...many('GK', 1), ...many('DF', 3), ...many('MF', 3), ...many('FW', 1)]).players.map((p) => p.spec);
    let next = 90000;
    const done = fillSquad(LIKE, before, { size: 27, name, nationality: 5, nextPlayerId: () => next++ });
    expect(done.added).toBe(9);
    expect(done.squad.length).toBe(27);
    const added = done.squad.slice(18);
    expect(added.map((p) => p.playerId)).toEqual(Array.from({ length: 9 }, (_, i) => 90000 + i));
    // The like-club's six reserves first, then further copies from its last player.
    expect(added.map((p) => p.like)).toEqual([1019, 1020, 1021, 1022, 1023, 1024, 1024, 1023, 1022]);
    expect(added.every((p) => p.filler === true && p.nationality === 5 && p.model === undefined)).toBe(true);
    const numbers = done.squad.map((p) => p.number);
    expect(new Set(numbers).size).toBe(27);
    // A squad already as long as its size gets nobody, and loses nobody.
    const whole = lay([]).players.map((p) => p.spec);
    const same = fillSquad(LIKE, whole, { size: 20, name, nextPlayerId: () => next++ });
    expect([same.squad.length, same.renamed, same.added]).toEqual([24, 24, 0]);
  });
});

describe('splitName', () => {
  it('takes the first word as the first name and the rest of a two-word name as the last', () => {
    expect(splitName('Karim Fathy')).toEqual({ first: 'Karim', last: 'Fathy' });
    expect(splitName('  Omar   Nabil ')).toEqual({ first: 'Omar', last: 'Nabil' });
  });

  it('keeps a particle with the family name', () => {
    expect(splitName('Karim El Masri')).toEqual({ first: 'Karim', last: 'El Masri' });
    expect(splitName('Tarek Abou El Nour')).toEqual({ first: 'Tarek', last: 'Abou El Nour' });
    expect(splitName('Sami Ali Ben Khalil')).toEqual({ first: 'Sami Ali', last: 'Ben Khalil' });
    expect(splitName('Abdel Rahman El Nagar')).toEqual({ first: 'Abdel Rahman', last: 'El Nagar' });
    expect(splitName('Jan van Dorp')).toEqual({ first: 'Jan', last: 'van Dorp' });
    // A particle is never all there is of a first name.
    expect(splitName('El Hadi Kone')).toEqual({ first: 'El Hadi', last: 'Kone' });
    expect(splitName('Ben Stopper')).toEqual({ first: 'Ben', last: 'Stopper' });
  });

  it('puts two given names into the first name', () => {
    expect(splitName('Hassan Mahmoud Fathy')).toEqual({ first: 'Hassan Mahmoud', last: 'Fathy' });
    expect(splitName('Nour Eddine Salem')).toEqual({ first: 'Nour Eddine', last: 'Salem' });
  });

  it('reads a name in quotes as the name he is known by', () => {
    expect(splitName('Tarek "Kiko" Mansour')).toEqual({ first: 'Tarek', last: 'Mansour', common: 'Kiko' });
    expect(splitName('Nader Samir “Koko”')).toEqual({ first: 'Nader', last: 'Samir', common: 'Koko' });
    expect(listedName(splitName('Tarek "Kiko" Mansour'))).toBe('Kiko');
    expect(listedName(splitName('Karim El Masri'))).toBe('Karim El Masri');
  });

  it('writes a single name into both names, and as the name he is known by', () => {
    expect(splitName('Bibo')).toEqual({ first: 'Bibo', last: 'Bibo', common: 'Bibo' });
    expect(listedName(splitName('Bibo'))).toBe('Bibo');
    expect(splitName('')).toEqual({ first: '', last: '' });
  });
});

describe('FIFA codes', () => {
  const db = loadClubDb();
  const nations = fcIndex(db).nations;
  const nameOf = (id: number | null): string | undefined => nations.find((n) => n.nationId === id)?.name;

  it('turns a code into the country it stands for', () => {
    expect(['EGY', 'egy', ' GHA ', 'CIV', 'RSA', 'ENG', 'SCO', 'WAL', 'NIR', 'KSA', 'SUI'].map(fifaCountry)).toEqual(['EG', 'EG', 'GH', 'CI', 'ZA', 'GB-ENG', 'GB-SCT', 'GB-WLS', 'GB-NIR', 'SA', 'CH']);
    expect(fifaCountry('XYZ')).toBeNull();
    expect(fifaCountry('')).toBeNull();
  });

  it('finds the nation of the game, which abbreviates countries its own way', () => {
    expect(nationOfFifaCode('EGY', nations)).toBe(111);
    expect(['GHA', 'CIV', 'BFA', 'SLE', 'PLE', 'TAN', 'LBR', 'LBN', 'CTA', 'ERI', 'UGA', 'SVN', 'ANG', 'NGA', 'MAR'].map((c) => nameOf(nationOfFifaCode(c, nations)))).toEqual([
      'Ghana', "Côte d'Ivoire", 'Burkina Faso', 'Sierra Leone', 'Palestine', 'Tanzania', 'Liberia', 'Lebanon', 'Central African Rep.', 'Eritrea', 'Uganda', 'Slovenia', 'Angola', 'Nigeria', 'Morocco',
    ]);
    // The game writes SLV for Slovenia and GHN for Ghana; FIFA's SLV is El Salvador.
    expect(db.strings!.get('nationname_abbr3_44')).toBe('SLV');
    expect(nameOf(nationOfFifaCode('SLV', nations))).toBe('El Salvador');
    expect(db.strings!.get('nationname_abbr3_117')).toBe('GHN');
    expect(nationOfFifaCode('GHN', nations)).toBeNull();
    expect(['ENG', 'SCO', 'WAL', 'NIR'].map((c) => nameOf(nationOfFifaCode(c, nations)))).toEqual(['England', 'Scotland', 'Wales', 'Northern Ireland']);
    expect(nationOfFifaCode('XYZ', nations)).toBeNull();
  });

  it('knows a nation of the game for nearly every code', () => {
    const codes = 'AFG ALB ALG AND ANG ARG ARM AUS AUT AZE BEL BEN BFA BIH BLR BOL BRA BUL CAN CHI CHN CIV CMR COD COL CRC CRO CYP CZE DEN ECU EGY ENG ESP EST FIN FRA GAB GAM GEO GER GHA GRE GUI HON HUN IRL IRN IRQ ISL ISR ITA JAM JOR JPN KOR KSA MAR MEX MLI NED NGA NIR NOR NZL PAR PER POL POR QAT ROU RSA RUS SCO SEN SRB SUI SVK SVN SWE TUN TUR UAE UKR URU USA VEN WAL ZAM ZIM'.split(' ');
    expect(codes.filter((c) => nationOfFifaCode(c, nations) === null)).toEqual([]);
  });
});

describe('a list laid over a club of the game', () => {
  const db = loadClubDb();

  it('makes a club that addClub takes, with the names of the list', () => {
    const like = clubSquad(db, 605);
    const list: ListedPlayer[] = [
      listed('Karim El Masri', 'GK', 1, 'EGY'), listed('Adel Sobhy', 'GK', 31, 'EGY'),
      ...many('DF', 9, 'EGY'), ...many('MF', 9, 'NGA'), listed('Bibo', 'FW', 25, 'EGY'), listed('Tarek "Kiko" Mansour', 'FW', 9, 'XYZ'), ...many('FW', 6, 'GHA'),
    ];
    let next = 88151;
    const nations = fcIndex(db).nations;
    const laid = layOverSquad(like, list, { nextPlayerId: () => next++, nationOf: (code) => nationOfFifaCode(code, nations) });
    const made = addClub(db, { teamId: 20000, like: 605, name: 'Al Ahly', leagueId: 350, tablePosition: 19, squad: laid.players.map((p) => p.spec) });

    const players = made.tables.get('players')!;
    const names = new Map(made.tables.get('playernames')!.rows.map((r) => [r[0], r[2]]));
    const at = (column: string): number => columnIndex(players, column);
    const row = (id: number): string[] => players.rows.find((r) => toInt(r[at('playerid')]) === id)!;
    const shown = (id: number): string[] => ['firstnameid', 'lastnameid', 'commonnameid', 'playerjerseynameid'].map((c) => names.get(row(id)[at(c)]) ?? '?');
    const keeper = laid.players.find((p) => p.name === 'Karim El Masri')!;
    expect(keeper.like.slot).toBe(0);
    expect(shown(keeper.spec.playerId)).toEqual(['Karim', 'El Masri', '', 'El Masri']);
    expect(row(keeper.spec.playerId)[at('nationality')]).toBe('111');
    expect(shown(laid.players.find((p) => p.name === 'Bibo')!.spec.playerId)).toEqual(['Bibo', 'Bibo', 'Bibo', 'Bibo']);
    const kiko = laid.players.find((p) => p.name === 'Kiko')!;
    expect(shown(kiko.spec.playerId)).toEqual(['Tarek', 'Mansour', 'Kiko', 'Kiko']);
    // XYZ is no country: he keeps the like-player's.
    expect(row(kiko.spec.playerId)[at('nationality')]).toBe(row(kiko.spec.like)[at('nationality')]);
    expect(laid.unknownNations).toEqual(['XYZ']);
    // Everybody the like-club's sheet needs is there, so the club could be written.
    expect(made.teamIds!.has(20000)).toBe(true);
  });
});
