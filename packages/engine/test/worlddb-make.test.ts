/**
 * A club of the world database as a club CompForge makes (CLAUDE.md §4B, §9): its names in
 * the game, and its squad list laid over a club of the game.
 *
 * The clubs and players here are made up. The like-clubs are the game's own.
 */
import { describe, expect, it } from 'vitest';
import {
  addClub, clubFromWorld, clubNames, columnIndex, fcIndex, fcNations, FILLER_CLUB_SIZE, fillerKey, fillerName, fillerNames, teamNameStrings, toInt, validate,
  type WorldClub, type WorldPlayer, type WorldPosition,
} from '../src/index.ts';
import { loadClubDb, loadStockDb, stockModel } from './helpers.ts';

describe('clubNames', () => {
  it('keeps a short name as it is in all three texts', () => {
    expect(clubNames('Nile City', null)).toEqual({ full: 'Nile City', abbr15: 'Nile City', abbr10: 'Nile City', abbr3: 'NIL' });
    expect(clubNames('  Port   Fuad ', null)).toEqual({ full: 'Port Fuad', abbr15: 'Port Fuad', abbr10: 'Port Fuad', abbr3: 'POR' });
  });

  it('cuts the 10-character name at a word, and never on a small word', () => {
    const ten = (name: string): string => clubNames(name, null).abbr10;
    expect(ten('Delta Petroleum')).toBe('Delta');
    expect(ten('Canal Bank of Sinai')).toBe('Canal Bank');
    expect(ten('Wadi El Rimal')).toBe('Wadi');
    expect(ten('Nasr El Sahel')).toBe('Nasr');
    expect(ten('El Sharqia United')).toBe('El Sharqia');
    // Not even the first real word fits: it is kept whole, as stock has names of up to 13 characters here.
    expect(ten('Al Mohandiseen Al Arab')).toBe('Al Mohandiseen');
    expect(ten('Internazionale Sinai')).toBe('Internazionale');
    // The full name and the 15-character name are never cut.
    expect(clubNames('Canal Bank of Sinai', null)).toMatchObject({ full: 'Canal Bank of Sinai', abbr15: 'Canal Bank of Sinai' });
  });

  it('takes three letters the source gives, else the first three of the name without Al or El', () => {
    const three = (name: string, short: string | null = null): string => clubNames(name, short).abbr3;
    expect(three('Nile City', 'NCY')).toBe('NCY');
    expect(three('Nile City', 'NCY, NIL')).toBe('NCY');
    // Only three capital letters count as such an abbreviation.
    expect(three('Nile City', 'Nile')).toBe('NIL');
    expect(three('Nile City', 'NC')).toBe('NIL');
    // As stock does it: Al Hilal is HIL, Abha Club is ABH.
    expect(three('Al Hilal')).toBe('HIL');
    expect(three('Abha Club')).toBe('ABH');
    expect(three('El Sharqia United')).toBe('SHA');
    expect(three("Tala'ea El Nasr")).toBe('TAL');
    expect(three('Étoile du Canal')).toBe('ETO');
    expect(three('FC')).toBe('FC');
    expect(three('Al')).toBe('AL');
  });

  it('gives a club letters no other club of its league has', () => {
    expect(clubNames('Nile City', 'NCY', new Set(['NCY'])).abbr3).toBe('NIL');
    expect(clubNames('Nile City', null, new Set(['NIL'])).abbr3).toBe('NIE');
    expect(clubNames('Nile City', null, new Set(['NIL', 'NIE', 'NIC', 'NII', 'NIT', 'NIY'])).abbr3).toBe('NLE');
    expect(clubNames('Abc', null, new Set(['ABC'])).abbr3).toBe('AB2');
    expect(clubNames('Abc', null, new Set(['ABC', 'AB2'])).abbr3).toBe('AB3');
    const taken = new Set<string>();
    const all = ['Nile City', 'Nile Sporting', 'Nile Stars', 'Nile United'].map((name) => {
      const abbr3 = clubNames(name, null, taken).abbr3;
      taken.add(abbr3);
      return abbr3;
    });
    expect(all).toEqual(['NIL', 'NIE', 'NIS', 'NIU']);
  });

  it('agrees with stock where stock takes the first three letters', () => {
    const db = loadStockDb();
    const clubs = fcIndex(db).clubs.filter((c) => c.leagueId === 350);
    const same = clubs.filter((c) => clubNames(db.strings!.get(`TeamName_${c.teamId}`)!, null).abbr3 === db.strings!.get(`TeamName_Abbr3_${c.teamId}`));
    // 13 of the 18 clubs of the Saudi league. The other five are abbreviated by hand in stock:
    // Al Shabab SHB, Al Taawoun TWN, Al Khaleej KLJ, Al Fayha FYH, Al Kholood KLD.
    expect([clubs.length, same.length]).toEqual([18, 13]);
  });

  it('names the four strings of a team', () => {
    expect(teamNameStrings(20000, clubNames('Canal Bank of Sinai', 'CBS'))).toEqual([
      ['TeamName_20000', 'Canal Bank of Sinai'], ['TeamName_Abbr15_20000', 'Canal Bank of Sinai'], ['TeamName_Abbr10_20000', 'Canal Bank'], ['TeamName_Abbr3_20000', 'CBS'],
    ]);
  });
});

function listed(name: string, position: WorldPosition | null, number: number | null, nation: string | null = 'EGY'): WorldPlayer {
  return { name, number, position, nation, sourceId: null };
}

/** A squad list of 3 + 8 + 8 + 6 made-up players. */
function squadList(): WorldPlayer[] {
  const of = (position: WorldPosition, count: number, from: number, nation: string): WorldPlayer[] =>
    Array.from({ length: count }, (_, i) => listed(`${position === 'GK' ? 'Keeper' : position === 'DF' ? 'Back' : position === 'MF' ? 'Middle' : 'Front'} Number${from + i}`, position, from + i, nation));
  return [
    listed('Karim El Masri', 'GK', 1), ...of('GK', 2, 40, 'EGY'),
    ...of('DF', 8, 2, 'EGY'), ...of('MF', 8, 12, 'NGA'),
    listed('Bibo', 'FW', 9, 'GHA'), listed('Tarek "Kiko" Mansour', 'FW', 10, 'XYZ'), ...of('FW', 4, 30, 'CIV'),
  ];
}

function worldClub(over: Partial<WorldClub> = {}): WorldClub {
  return {
    id: 'made-up:1', countryId: 'EG', name: 'Nile City', officialName: 'Nile City Sporting Club', shortName: 'NCY', city: 'Nile City', stadium: null, capacity: null,
    founded: 1931, colors: ['#cc0000', '#ffffff'], kitMaker: null, sponsor: null, source: 'made-up', url: null, squad: squadList(), match: null, candidates: [], ...over,
  };
}

describe('clubFromWorld', () => {
  const db = loadClubDb();
  let nextPlayer = 88151;
  const options = { teamId: 20000, like: 605, leagueId: 350, tablePosition: 19, nextPlayerId: () => nextPlayer++ };

  it('reads the nations of the game', () => {
    const nations = fcNations(db);
    expect(nations.length).toBe(219);
    expect(nations.find((n) => n.nationId === 111)).toEqual({ nationId: 111, name: 'Egypt', iso2: 'EG' });
    expect(fcNations(loadStockDb())).toEqual([]);
    expect(fcIndex(db).nations).toEqual(nations);
  });

  it('makes the club the source describes, like a club of the game', () => {
    nextPlayer = 88151;
    const draft = clubFromWorld(db, worldClub(), { ...options, lastPosition: 3, champion: true, rival: 112139 });
    const { squad, ...club } = draft.spec;
    expect(club).toEqual({
      teamId: 20000, like: 605, name: 'Nile City', leagueId: 350, tablePosition: 19, lastPosition: 3, champion: true,
      colors: ['#cc0000', '#ffffff'], founded: 1931, rival: 112139,
    });
    expect(draft.names).toEqual({ full: 'Nile City', abbr15: 'Nile City', abbr10: 'Nile City', abbr3: 'NCY' });
    // Al Hilal has 32 players; the list has 25. Everybody of the list is in, and whoever the sheet still needs stays.
    expect(draft.listed).toBe(25);
    expect(squad.length).toBe(draft.listed + draft.kept);
    expect(squad.map((p) => p.playerId)).toEqual(squad.map((_, i) => 88151 + i));
    const keeper = squad.find((p) => p.name?.last === 'El Masri')!;
    expect(keeper).toMatchObject({ number: 1, name: { first: 'Karim', last: 'El Masri' }, nationality: 111 });
    expect(squad.find((p) => p.name?.common === 'Bibo')).toMatchObject({ number: 9, name: { first: 'Bibo', last: 'Bibo', common: 'Bibo' }, nationality: 117 });
    // XYZ is no country of FIFA's: he keeps the like-player's.
    expect(squad.find((p) => p.name?.common === 'Kiko')!.nationality).toBeUndefined();
    expect(draft.notes.some((n) => n.startsWith('Not a country the game knows: XYZ (1 player).'))).toBe(true);

    // addClub takes it, and the tables pass the validator's rules about them.
    const made = addClub(db, draft.spec);
    expect(made.teamIds!.has(20000)).toBe(true);
    expect(validate(stockModel(), { db: made }).filter((i) => /^(db|squad)\./.test(i.code))).toEqual([]);
    const teams = made.tables.get('teams')!;
    const row = teams.rows.find((r) => toInt(r[columnIndex(teams, 'teamid')]) === 20000)!;
    expect(['teamname', 'foundationyear', 'teamcolor1r', 'teamcolor1g', 'teamcolor1b', 'teamcolor2r', 'rivalteam'].map((c) => row[columnIndex(teams, c)])).toEqual(['Nile City', '1931', '204', '0', '0', '255', '112139']);
  });

  it('says what stays the like-club\'s', () => {
    nextPlayer = 88151;
    const bare = clubFromWorld(db, worldClub({ colors: [], founded: null, shortName: null, squad: [] }), options);
    expect(bare.spec.colors).toBeUndefined();
    expect(bare.spec.founded).toBeUndefined();
    expect([bare.listed, bare.kept]).toEqual([0, 32]);
    expect(bare.spec.squad.every((p) => p.name === undefined && p.nationality === undefined)).toBe(true);
    expect(bare.notes).toEqual([
      "No squad list: all 32 players are the like-club's, under their own names.",
      "The source gives no colours and no founding year for it: they are the like-club's.",
    ]);
    expect(bare.names.abbr3).toBe('NIL');
    expect(clubFromWorld(db, worldClub({ founded: null }), options).notes.at(-1)).toBe("The source gives no founding year for it: it is the like-club's.");
    expect(clubFromWorld(db, worldClub({ colors: ['red'] }), options).notes.at(-1)).toBe("The source gives no colours for it: they are the like-club's.");
  });

  it('makes fillers of the club\'s country where its list has nobody, up to 27 players (Samer, 10 Dec 2026)', () => {
    nextPlayer = 88151;
    const egypt = fillerNames(db, 111);
    const used = new Set<string>();
    const fillers = {
      size: FILLER_CLUB_SIZE, nationality: 111,
      name: (id: number) => {
        const name = fillerName(egypt, id, used);
        used.add(fillerKey(name));
        return name;
      },
    };
    // A list of 14, as Abou Qir's: the places the sheet needs and the squad up to 27 are fillers.
    const short = clubFromWorld(db, worldClub({ squad: squadList().slice(0, 14) }), { ...options, fillers });
    expect([short.listed, short.kept, short.fillers, short.spec.squad.length]).toEqual([14, 0, 13, 27]);
    expect(short.notes[0]).toMatch(/^13 fillers, made-up players, stand where the list has nobody: \d+ for places the team sheet needs, \d+ to fill the squad up to 27\.$/);
    // No list at all: 27 fillers, not Al Hilal's 32 under their own names.
    const none = clubFromWorld(db, worldClub({ squad: [] }), { ...options, teamId: 20001, fillers });
    expect([none.listed, none.kept, none.fillers]).toEqual([0, 0, 27]);

    // Written, a filler is an Egyptian with a name mixed from two real players', and the validator has nothing to say.
    const made = addClub(addClub(db, short.spec), none.spec);
    expect(validate(stockModel(), { db: made }).filter((i) => /^(db|squad|player)\./.test(i.code))).toEqual([]);
    const players = made.tables.get('players')!;
    const names = new Map(made.tables.get('playernames')!.rows.map((r) => [r[0], r[2]]));
    for (const p of [...short.spec.squad, ...none.spec.squad].filter((s) => s.filler)) {
      const row = players.rows.find((r) => toInt(r[columnIndex(players, 'playerid')]) === p.playerId)!;
      expect(row[columnIndex(players, 'nationality')]).toBe('111');
      const written = { first: names.get(row[columnIndex(players, 'firstnameid')]!)!, last: names.get(row[columnIndex(players, 'lastnameid')]!)! };
      expect(written).toEqual(p.name);
      expect(egypt.taken.has(fillerKey(written))).toBe(false);
    }
    expect(used.size).toBe(13 + 27);
  });

  it('keeps the letters of the other clubs of the league free', () => {
    expect(clubFromWorld(db, worldClub(), { ...options, takenAbbr3: new Set(['NCY']) }).names.abbr3).toBe('NIL');
  });

  it('needs a like-club with players', () => {
    // Team 111 has no players.
    expect(() => clubFromWorld(db, worldClub(), { ...options, like: 111 })).toThrow('club 111 has no players in teamplayerlinks.txt, so there is no squad to make Nile City like');
    expect(() => clubFromWorld(loadStockDb(), worldClub(), options)).toThrow(/clubSquad: .* are not loaded/);
  });
});
