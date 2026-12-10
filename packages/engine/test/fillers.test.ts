/**
 * Filler players' names (Samer, 10 Dec 2026: "Mixed names, team's country"; fillers.ts).
 *
 * Checked against the reference tables: the game's players of a nation are its names; a filler's
 * first and last name are two real players' parts and never one real player's whole name; a nation with
 * too few names borrows its region's, else its confederation's. The world database's lists here are
 * made up: no page of any website is in these tests.
 */
import { describe, expect, it } from 'vitest';
import {
  columnIndex, FILLER_NAMES_ENOUGH, fillerKey, fillerName, fillerNames, fold, namesByNation, toInt,
  type Db, type FillerNames, type WorldData, type WorldNationalTeam,
} from '../src/index.ts';
import { isValidatorTable, loadDbDir } from '../src/node.ts';
import { DB_DIR } from './helpers.ts';
import { club } from './worlddb-helpers.ts';

const db: Db = loadDbDir(DB_DIR, (name) => isValidatorTable(name) || /^(players|playernames|nations)$/i.test(name)).db;

const EGYPT = 111;
const BHUTAN = 152;

function nationId(name: string): number {
  const nations = db.tables.get('nations')!;
  const row = nations.rows.find((r) => r[columnIndex(nations, 'nationname')] === name)!;
  return toInt(row[columnIndex(nations, 'nationid')]);
}

/** The game's men (`gender` 0) or women (1) of a nation, by their first and last names. */
function gamePlayers(nation: number, gender = '0'): { first: string; last: string }[] {
  const players = db.tables.get('players')!;
  const names = db.tables.get('playernames')!;
  const text = new Map(names.rows.map((r) => [r[columnIndex(names, 'nameid')], r[columnIndex(names, 'name')]]));
  return players.rows
    .filter((r) => toInt(r[columnIndex(players, 'nationality')]) === nation && r[columnIndex(players, 'gender')] === gender)
    .map((r) => ({ first: text.get(r[columnIndex(players, 'firstnameid')]) ?? '', last: text.get(r[columnIndex(players, 'lastnameid')]) ?? '' }));
}

/** A national team of the world database with a made-up list. */
function nationalTeam(countryId: string, name: string, zone: string | null, players: readonly string[]): WorldNationalTeam {
  return {
    id: `test:${countryId}`, countryId, name, fifaCode: null, confederation: 'AFC', zone, url: null, fifaRank: null, captain: null, colors: [],
    squad: players.map((p) => ({ called: 'current', name: p, number: null, position: 'MF', born: null, caps: null, goals: null, club: null, clubArticle: null, sourceId: null })),
  };
}

const made = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${prefix}first${i} ${prefix}last${i}`);

describe('namesByNation', () => {
  it('has the game\'s players of each nation, by their first and last names, each once', () => {
    const egypt = namesByNation(db).get(EGYPT)!;
    const game = gamePlayers(EGYPT).filter((p) => p.first !== '' && p.last !== '' && fold(p.first) !== fold(p.last));
    expect(egypt.map(fillerKey).sort()).toEqual([...new Set(game.map(fillerKey))].sort());
    // Nobody plays for Bhutan in the game.
    expect(namesByNation(db).get(BHUTAN)).toBeUndefined();
  });

  it('leaves the game\'s women out: a filler is a man', () => {
    // Algeria has 64 men and 8 women in the game, under the same nationality.
    const algeria = nationId('Algeria');
    const women = gamePlayers(algeria, '1');
    expect(women.length).toBe(8);
    const names = new Set(namesByNation(db).get(algeria)!.map(fillerKey));
    expect(women.map(fillerKey).filter((n) => names.has(n))).toEqual([]);
    expect(names.size).toBe(new Set(gamePlayers(algeria).filter((p) => p.first !== '' && p.last !== '' && fold(p.first) !== fold(p.last)).map(fillerKey)).size);
  });

  it('adds the lists of the world database: a club\'s players by the code each has, a national team\'s by its country', () => {
    const world: WorldData = {
      countries: [], competitions: [],
      clubs: [club('c1', 'Nile City', 'EG', {
        squad: [
          { name: 'Karim Fathy', number: 1, position: 'GK', nation: 'EGY', sourceId: null },
          { name: 'Kwame Mensah', number: 2, position: 'DF', nation: 'GHA', sourceId: null },
          { name: 'Zizo', number: 10, position: 'FW', nation: 'EGY', sourceId: null },
          { name: 'Nobody Known', number: 11, position: 'FW', nation: null, sourceId: null },
        ],
      })],
      nationalTeams: [nationalTeam('BT', 'Bhutan', 'SAFF', ['Tashi Dorji', 'Karma Wangchuk'])],
    };
    const names = namesByNation(db, world);
    expect(names.get(EGYPT)!.map(fillerKey)).toContain('karim fathy');
    // A player known by one name gives none; a player with no country is nobody's.
    expect(names.get(EGYPT)!.some((n) => fold(n.first) === 'zizo')).toBe(false);
    expect(names.get(nationId('Ghana'))!.map(fillerKey)).toContain('kwame mensah');
    expect(names.get(BHUTAN)).toEqual([{ first: 'Tashi', last: 'Dorji' }, { first: 'Karma', last: 'Wangchuk' }]);
  });
});

describe('fillerNames', () => {
  it('takes a nation\'s own names when it has enough of them', () => {
    const own = namesByNation(db).get(EGYPT)!;
    const egypt = fillerNames(db, EGYPT);
    const enough = new Set(own.map((n) => fold(n.first))).size >= FILLER_NAMES_ENOUGH && new Set(own.map((n) => fold(n.last))).size >= FILLER_NAMES_ENOUGH;
    expect(egypt.borrowed === null).toBe(enough);
    // With the lists of a world database it has more than enough.
    const world: WorldData = { countries: [], competitions: [], clubs: [], nationalTeams: [nationalTeam('EG', 'Egypt', 'UNAF', made('egy', 30))] };
    const more = fillerNames(db, EGYPT, { world });
    expect(more.borrowed).toBeNull();
    expect(more.own).toBe(own.length + 30);
    expect(new Set(more.firsts).size).toBeGreaterThanOrEqual(30);
  });

  it('borrows its regional union\'s names when it has too few, and weighs its own as much as all of those', () => {
    const world: WorldData = {
      countries: [], competitions: [], clubs: [],
      nationalTeams: [nationalTeam('BT', 'Bhutan', 'SAFF', made('bhu', 3)), nationalTeam('NP', 'Nepal', 'SAFF', made('nep', 30)), nationalTeam('JP', 'Japan', 'EAFF', made('jpn', 30))],
    };
    const bhutan = fillerNames(db, BHUTAN, { world });
    expect(bhutan.borrowed).toEqual({ from: 'region', region: 'SAFF', nations: 1 });
    expect(bhutan.own).toBe(3);
    // Nepal's names (its 30 of the list and its players of the game) against Bhutan's 3: Bhutan's own are counted as often.
    const nepal = namesByNation(db, world).get(nationId('Nepal'))!.length;
    expect(nepal).toBeGreaterThanOrEqual(30);
    expect(bhutan.firsts.filter((f) => f.startsWith('bhu')).length).toBe(3 * Math.round(nepal / 3));
    expect(bhutan.firsts.length - 3 * Math.round(nepal / 3)).toBe(nepal);
    // Japan is another region: none of its names.
    expect(bhutan.firsts.some((f) => f.startsWith('jpn'))).toBe(false);
  });

  it('borrows its confederation\'s names when no region is known, and says so', () => {
    const bhutan = fillerNames(db, BHUTAN);
    expect(bhutan.own).toBe(0);
    expect(bhutan.borrowed?.from).toBe('confederation');
    // Every name is a name of a player of the game whose nation is in Bhutan's confederation (AFC, 5 in nations.txt).
    const nations = db.tables.get('nations')!;
    const afc = new Set(nations.rows.filter((r) => r[columnIndex(nations, 'confederation')] === '5').map((r) => toInt(r[columnIndex(nations, 'nationid')])));
    const asian = new Set([...afc].flatMap((n) => gamePlayers(n).map((p) => p.first)));
    expect(bhutan.firsts.every((f) => asian.has(f))).toBe(true);
    expect(new Set(bhutan.firsts).size).toBeGreaterThanOrEqual(FILLER_NAMES_ENOUGH);
  });
});

describe('fillerName', () => {
  const egypt = fillerNames(db, EGYPT, {
    world: { countries: [], competitions: [], clubs: [], nationalTeams: [nationalTeam('EG', 'Egypt', 'UNAF', ['Mohamed Hassan', 'Ahmed Fathy', 'Omar Gaber', 'Mahmoud Hamdy', 'Ali Maaloul'])] },
  });

  it('mixes two real players\' names and never gives one real player\'s whole name', () => {
    const used = new Set<string>();
    for (let id = 88151; id < 88151 + 300; id++) {
      const name = fillerName(egypt, id, used);
      expect(egypt.firsts).toContain(name.first);
      expect(egypt.lasts).toContain(name.last);
      expect(egypt.taken.has(fillerKey(name))).toBe(false);
      // No word twice ("Ahmed Hassan Hassan"), and no name another filler has.
      const first = fold(name.first).split(' ');
      expect(fold(name.last).split(' ').some((w) => first.includes(w))).toBe(false);
      expect(used.has(fillerKey(name))).toBe(false);
      used.add(fillerKey(name));
    }
  });

  it('gives the same name to the same id, and another to another id', () => {
    expect(fillerName(egypt, 90001)).toEqual(fillerName(egypt, 90001));
    const names = new Set(Array.from({ length: 50 }, (_, i) => fillerKey(fillerName(egypt, 90000 + i))));
    expect(names.size).toBeGreaterThan(40);
  });

  it('takes a name another filler has only when the names hold no other', () => {
    const tiny: FillerNames = { nation: 1, firsts: ['Adam'], lasts: ['Brook'], taken: new Set(), own: 1, borrowed: null };
    expect(fillerName(tiny, 1, new Set(['adam brook']))).toEqual({ first: 'Adam', last: 'Brook' });
  });

  it('says what he is when there are no names at all', () => {
    const none: FillerNames = { nation: 1, firsts: [], lasts: [], taken: new Set(), own: 0, borrowed: null };
    expect(fillerName(none, 7)).toEqual({ first: 'Filler', last: '7' });
  });
});
