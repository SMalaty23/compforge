/**
 * What changed in the real world between two readings of it (SMART.md section 3; CLAUDE.md
 * section 9). The clubs are made up: no page of any website is in these tests.
 */
import { describe, expect, it } from 'vitest';
import {
  describeWorldChange, diffWorld, NOT_READ_YET, WORLD_CHANGE_ORDER, WORLD_CHANGE_TITLE,
  type WorldChange, type WorldData, type WorldPlayer, type WorldSeason, type WorldTableRow,
} from '../src/index.ts';
import { club, competition, country, season } from './worlddb-helpers.ts';

const FIRST = ['ashby', 'brookfield', 'carrow', 'dunmore', 'eastham', 'farleigh', 'glenrock', 'hartwell'];
const SECOND = ['ironbridge', 'kingsmead', 'larkhill', 'marlow-heath', 'netherby', 'oakhurst', 'penhallow', 'quarry-bank'];
const NAMES: Record<string, string> = {
  ashby: 'Ashby', brookfield: 'Brookfield', carrow: 'Carrow', dunmore: 'Dunmore', eastham: 'Eastham', farleigh: 'Farleigh', glenrock: 'Glenrock', hartwell: 'Hartwell',
  ironbridge: 'Ironbridge', kingsmead: 'Kingsmead', larkhill: 'Larkhill', 'marlow-heath': 'Marlow Heath', netherby: 'Netherby', oakhurst: 'Oakhurst', penhallow: 'Penhallow',
  'quarry-bank': 'Quarry Bank', riverside: 'Riverside Works',
};

const rows = (ids: readonly string[]): WorldTableRow[] =>
  ids.map((id, i) => ({ position: i + 1, clubId: `test:${id}`, played: null, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: null, note: null }));

/** A season that is over, with the order it ended in. */
const over = (year: number, order: readonly string[], more: Partial<WorldSeason> = {}): WorldSeason =>
  season(year, [...order].sort(), { finished: true, tables: [{ stage: '', rows: rows(order) }], ...more });

/** Testland as a first reading has it: two divisions of eight, 2026/27 on, 2025/26 over. */
function before(): WorldData {
  return {
    countries: [country('ZZ', 'Testland')],
    clubs: [...FIRST, ...SECOND].map((id) => club(id, NAMES[id]!, 'ZZ')),
    competitions: [
      competition('ZZ1', 'First Division', 'ZZ', [season(2026, FIRST), over(2025, FIRST)]),
      competition('ZZ2', 'Second Division', 'ZZ', [season(2026, SECOND), over(2025, SECOND)], { tier: 2 }),
    ],
  };
}

const clubIn = (world: WorldData, id: string) => world.clubs.find((c) => c.id === `test:${id}`)!;
const league = (world: WorldData, id: string) => world.competitions.find((c) => c.id === `test:${id}`)!;
const kinds = (changes: readonly WorldChange[]): string[] => changes.map((c) => c.key);

/**
 * A year later: three clubs went up and three down, one club is new in the Second Division and
 * one is out of it, one club has another name and one another sponsor. 2026/27 is over.
 */
function after(): WorldData {
  const world = before();
  const up = ['ironbridge', 'kingsmead', 'larkhill'];
  const down = ['farleigh', 'glenrock', 'hartwell'];
  const first = [...FIRST.filter((c) => !down.includes(c)), ...up];
  const second = [...down, ...SECOND.filter((c) => !up.includes(c) && c !== 'oakhurst'), 'riverside'];
  world.clubs.push(club('riverside', NAMES.riverside!, 'ZZ'));
  league(world, 'ZZ1').seasons = [season(2027, first), over(2026, ['brookfield', 'ashby', ...FIRST.slice(2)]), over(2025, FIRST)];
  league(world, 'ZZ2').seasons = [season(2027, second), over(2026, SECOND), over(2025, SECOND)];
  clubIn(world, 'ashby').name = 'Ashby Athletic';
  clubIn(world, 'brookfield').sponsor = 'Northern Rail';
  return world;
}

describe('diffWorld', () => {
  it('finds nothing between two readings that say the same', () => {
    expect(diffWorld(before(), before())).toEqual([]);
    expect(diffWorld(after(), after())).toEqual([]);
  });

  it('reads a year that went by: three up, three down, a new club, a club that is out, a new name, a new sponsor, two final tables', () => {
    const was = before();
    clubIn(was, 'brookfield').sponsor = 'Bay Ferries';
    const changes = diffWorld(was, after());
    expect(kinds(changes)).toEqual([
      // Who went into the First Division, then who went into the Second, each by name.
      'moved:test:ironbridge', 'moved:test:kingsmead', 'moved:test:larkhill',
      'moved:test:farleigh', 'moved:test:glenrock', 'moved:test:hartwell',
      'joined:test:riverside',
      'renamed:test:ashby',
      'final-table:test:ZZ1', 'final-table:test:ZZ2',
      'kit:test:brookfield',
      'left:test:oakhurst',
      'season:test:ZZ1', 'season:test:ZZ2',
    ]);
    expect(changes.map(describeWorldChange)).toEqual([
      'Ironbridge went up from Second Division (tier 2) to First Division (tier 1).',
      'Kingsmead went up from Second Division (tier 2) to First Division (tier 1).',
      'Larkhill went up from Second Division (tier 2) to First Division (tier 1).',
      'Farleigh went down from First Division (tier 1) to Second Division (tier 2).',
      'Glenrock went down from First Division (tier 1) to Second Division (tier 2).',
      'Hartwell went down from First Division (tier 1) to Second Division (tier 2).',
      'Riverside Works is new: it is in Second Division, and the source did not have the club before.',
      'Ashby is called Ashby Athletic now.',
      'First Division has a new final table: 2026/27 (the last one was 2025/26).',
      'Second Division has a new final table: 2026/27 (the last one was 2025/26).',
      'Brookfield: shirt sponsor Northern Rail (was Bay Ferries).',
      'Oakhurst is not in Second Division any more, and in no league the source has.',
      'First Division: 2027/28 is the newest season (it was 2026/27).',
      'Second Division: 2027/28 is the newest season (it was 2026/27).',
    ]);

    const up = changes[0]!;
    expect(up).toEqual({
      kind: 'moved', key: 'moved:test:ironbridge', club: { id: 'test:ironbridge', name: 'Ironbridge' }, direction: 'promoted',
      from: { id: 'test:ZZ2', name: 'Second Division', tier: 2, countryId: 'ZZ', women: false },
      to: { id: 'test:ZZ1', name: 'First Division', tier: 1, countryId: 'ZZ', women: false },
    });
    expect(changes.find((c) => c.key === 'moved:test:glenrock')).toMatchObject({ direction: 'relegated' });
    // A club's name in a change is the one it has now.
    expect(changes.find((c) => c.key === 'renamed:test:ashby')).toEqual({
      kind: 'renamed', key: 'renamed:test:ashby', club: { id: 'test:ashby', name: 'Ashby Athletic' }, name: { before: 'Ashby', after: 'Ashby Athletic' },
    });
    expect(changes.find((c) => c.key === 'final-table:test:ZZ1')).toEqual({
      kind: 'final-table', key: 'final-table:test:ZZ1', league: { id: 'test:ZZ1', name: 'First Division', tier: 1, countryId: 'ZZ', women: false },
      season: 2026, label: '2026/27', was: { season: 2025, label: '2025/26' },
      order: ['brookfield', 'ashby', ...FIRST.slice(2)].map((c) => `test:${c}`),
    });
    expect(changes.find((c) => c.key === 'kit:test:brookfield')).toEqual({
      kind: 'kit', key: 'kit:test:brookfield', club: { id: 'test:brookfield', name: 'Brookfield' }, sponsor: { before: 'Bay Ferries', after: 'Northern Rail' },
    });
    expect(changes.find((c) => c.key === 'joined:test:riverside')).toMatchObject({ known: false, to: { id: 'test:ZZ2' } });
    expect(changes.find((c) => c.key === 'left:test:oakhurst')).toMatchObject({ gone: false, from: { id: 'test:ZZ2' } });
    // Both divisions have eight clubs as before, so no size is listed.
    expect(changes.some((c) => c.kind === 'size')).toBe(false);
  });

  it('reads the same year backwards as its mirror', () => {
    const changes = diffWorld(after(), before());
    expect(changes.filter((c) => c.kind === 'moved').map((c) => [c.club.name, c.kind === 'moved' ? c.direction : ''])).toEqual([
      ['Farleigh', 'promoted'], ['Glenrock', 'promoted'], ['Hartwell', 'promoted'], ['Ironbridge', 'relegated'], ['Kingsmead', 'relegated'], ['Larkhill', 'relegated'],
    ]);
    // The source has the club that was out before, so it is in a league again and not new.
    expect(changes.find((c) => c.key === 'joined:test:oakhurst')).toMatchObject({ known: true });
    expect(describeWorldChange(changes.find((c) => c.key === 'joined:test:oakhurst')!)).toBe('Oakhurst is in Second Division now. It was in no league the source has.');
    // And the club the older reading does not have at all is gone.
    expect(changes.find((c) => c.key === 'left:test:riverside')).toMatchObject({ gone: true, club: { name: 'Riverside Works' } });
    expect(describeWorldChange(changes.find((c) => c.key === 'left:test:riverside')!)).toBe('Riverside Works is not in the source any more. It was in Second Division.');
  });

  it('says when a league has another number of clubs', () => {
    const now = before();
    now.clubs.push(club('riverside', NAMES.riverside!, 'ZZ'));
    league(now, 'ZZ2').seasons[0]!.clubs.push('test:riverside');
    const changes = diffWorld(before(), now);
    expect(kinds(changes)).toEqual(['size:test:ZZ2', 'joined:test:riverside']);
    expect(changes[0]).toMatchObject({ kind: 'size', before: 8, after: 9 });
    expect(describeWorldChange(changes[0]!)).toBe('Second Division has 9 clubs. It had 8.');
  });

  it('takes a league the source did not have as one piece of news, not as a new club for each of its clubs', () => {
    const now = before();
    const third = ['riverside', 'saltmarsh', 'thornley'];
    now.clubs.push(...third.map((id) => club(id, id === 'riverside' ? NAMES.riverside! : id[0]!.toUpperCase() + id.slice(1), 'ZZ')));
    // One club of the new league was in the Second Division before.
    league(now, 'ZZ2').seasons[0]!.clubs = SECOND.filter((c) => c !== 'quarry-bank').map((c) => `test:${c}`);
    now.competitions.push(competition('ZZ3', 'Third Division', 'ZZ', [season(2026, [...third, 'quarry-bank'])], { tier: 3 }));
    const changes = diffWorld(before(), now);
    expect(kinds(changes)).toEqual(['moved:test:quarry-bank', 'size:test:ZZ2', 'league:test:ZZ3']);
    expect(changes.map(describeWorldChange)).toEqual([
      'Quarry Bank went down from Second Division (tier 2) to Third Division (tier 3).',
      'Second Division has 7 clubs. It had 8.',
      'The source has a league it had not: Third Division (tier 3), 4 clubs.',
    ]);
  });

  it('takes the higher of two leagues that both list a club, and calls a move between leagues of one tier a move', () => {
    const was = before();
    const now = before();
    // A list that has not caught up: the club is in both divisions' newest seasons.
    league(now, 'ZZ1').seasons[0]!.clubs.push('test:ironbridge');
    expect(kinds(diffWorld(was, now))).toEqual(['moved:test:ironbridge', 'size:test:ZZ1']);

    const side = before();
    side.competitions.push(competition('ZZ2b', 'Second Division South', 'ZZ', [season(2026, [])], { tier: 2 }));
    const moved = before();
    moved.competitions.push(competition('ZZ2b', 'Second Division South', 'ZZ', [season(2026, ['penhallow'])], { tier: 2 }));
    league(moved, 'ZZ2').seasons[0]!.clubs = SECOND.filter((c) => c !== 'penhallow').map((c) => `test:${c}`);
    const changes = diffWorld(side, moved);
    expect(changes.find((c) => c.kind === 'moved')).toMatchObject({ direction: 'moved' });
    expect(describeWorldChange(changes.find((c) => c.kind === 'moved')!)).toBe('Penhallow moved from Second Division (tier 2) to Second Division South (tier 2).');
  });

  it('only reads leagues: a cup changes nothing', () => {
    const now = before();
    now.competitions.push(competition('ZZC', 'Testland Cup', 'ZZ', [season(2026, ['ashby', 'ironbridge'])], { kind: 'cup', tier: null }));
    expect(diffWorld(before(), now)).toEqual([]);
  });

  describe('a final table', () => {
    it('is news the first time a league has one', () => {
      const was = before();
      league(was, 'ZZ1').seasons = [season(2026, FIRST)];
      const changes = diffWorld(was, before());
      expect(kinds(changes)).toEqual(['final-table:test:ZZ1']);
      expect(changes[0]).toMatchObject({ season: 2025, was: null });
      expect(describeWorldChange(changes[0]!)).toBe('First Division has a final table: 2025/26, 8 clubs.');
    });

    it('is news when the same season has another order, and not while a table is still being played', () => {
      const now = before();
      league(now, 'ZZ1').seasons[1] = over(2025, [...FIRST].reverse());
      const changes = diffWorld(before(), now);
      expect(kinds(changes)).toEqual(['final-table:test:ZZ1']);
      expect(describeWorldChange(changes[0]!)).toBe('The final table of First Division 2025/26 is in another order.');

      // The table of the season that is on moves every week. It is no final table.
      const playing = before();
      league(playing, 'ZZ1').seasons[0]!.tables = [{ stage: '', rows: rows([...FIRST].reverse()) }];
      expect(diffWorld(before(), playing)).toEqual([]);
      // Points and goals of a final table are not what is compared: the order is.
      const points = before();
      league(points, 'ZZ1').seasons[1]!.tables[0]!.rows[0]!.points = 99;
      expect(diffWorld(before(), points)).toEqual([]);
    });

    it('is the order a split season ended in, group after group', () => {
      const now = before();
      const top = FIRST.slice(0, 3);
      const rest = FIRST.slice(3);
      league(now, 'ZZ1').seasons[1] = season(2025, FIRST, {
        finished: true,
        tables: [
          { stage: 'Regular season', rows: rows(FIRST) },
          { stage: 'Championship group', rows: rows([...top].reverse()) },
          { stage: 'Relegation group', rows: rows([...rest].reverse()) },
        ],
      });
      const changes = diffWorld(before(), now);
      expect(kinds(changes)).toEqual(['final-table:test:ZZ1']);
      expect(changes[0]).toMatchObject({ order: [...[...top].reverse(), ...[...rest].reverse()].map((c) => `test:${c}`) });
    });

    it('is not made up for a season whose tables give no one order', () => {
      const now = before();
      league(now, 'ZZ1').seasons = [season(2027, FIRST), season(2026, FIRST, {
        finished: true,
        tables: [{ stage: 'Zone A', rows: rows(FIRST.slice(0, 4)) }, { stage: 'Zone B', rows: rows(FIRST.slice(4)) }],
      }), over(2025, FIRST)];
      // The season with two zones is the last finished one now, and it has no order: nothing is said about a final table.
      expect(kinds(diffWorld(before(), now))).toEqual(['season:test:ZZ1']);
    });
  });

  describe('a club', () => {
    it('has another short name or full name', () => {
      const was = before();
      Object.assign(clubIn(was, 'carrow'), { shortName: 'CAR', officialName: null });
      const now = before();
      Object.assign(clubIn(now, 'carrow'), { shortName: 'CRW', officialName: 'Carrow Football Club' });
      const changes = diffWorld(was, now);
      expect(changes).toEqual([{
        kind: 'renamed', key: 'renamed:test:carrow', club: { id: 'test:carrow', name: 'Carrow' },
        shortName: { before: 'CAR', after: 'CRW' }, officialName: { before: null, after: 'Carrow Football Club' },
      }]);
      expect(describeWorldChange(changes[0]!)).toBe('Carrow: short name CRW (was CAR); full name Carrow Football Club (was none).');
    });

    it('has another kit maker, sponsor or colours: a name, nobody, or not said', () => {
      const was = before();
      Object.assign(clubIn(was, 'dunmore'), { kitMaker: 'Anchor', sponsor: 'Bay Ferries', colors: ['#0a3d91', '#ffffff'] });
      const now = before();
      // '' is the source saying that nobody is on the shirt; null is the source saying nothing.
      Object.assign(clubIn(now, 'dunmore'), { kitMaker: null, sponsor: '', colors: ['#0a3d91', '#ffcc00'] });
      const changes = diffWorld(was, now);
      expect(changes).toEqual([{
        kind: 'kit', key: 'kit:test:dunmore', club: { id: 'test:dunmore', name: 'Dunmore' },
        colors: { before: ['#0a3d91', '#ffffff'], after: ['#0a3d91', '#ffcc00'] },
        kitMaker: { before: 'Anchor', after: null }, sponsor: { before: 'Bay Ferries', after: '' },
      }]);
      expect(describeWorldChange(changes[0]!)).toBe('Dunmore: shirt sponsor nobody (was Bay Ferries); kit maker not said (was Anchor); colours #0a3d91, #ffcc00 (were #0a3d91, #ffffff).');

      // Nobody on the shirt and nothing said are two different things, in both directions.
      const none = before();
      clubIn(none, 'dunmore').sponsor = '';
      expect(kinds(diffWorld(before(), none))).toEqual(['kit:test:dunmore']);
      expect(describeWorldChange(diffWorld(none, before())[0]!)).toBe('Dunmore: shirt sponsor not said (was nobody).');
    });

    it('has another squad list: who is new on it, who is off it, who has another number', () => {
      const player = (name: string, more: Partial<WorldPlayer> = {}): WorldPlayer => ({ name, number: null, position: 'MF', nation: 'ZZL', sourceId: null, ...more });
      const was = before();
      clubIn(was, 'eastham').squad = [player('Adam Reed', { number: 1, position: 'GK' }), player('Ben Shore', { number: 8 }), player('Cal Dune', { number: 9, sourceId: 'p3' })];
      const now = before();
      // The player with an id at the source is the same player under another name; the others are known by name.
      clubIn(now, 'eastham').squad = [player('Adam Reed', { number: 13, position: 'GK' }), player('Callum Dune', { number: 9, sourceId: 'p3' }), player('Dev Marsh', { number: 20 })];
      const changes = diffWorld(was, now);
      expect(changes).toEqual([{ kind: 'squad', key: 'squad:test:eastham', club: { id: 'test:eastham', name: 'Eastham' }, joined: ['Dev Marsh'], left: ['Ben Shore'], changed: 2 }]);
      expect(describeWorldChange(changes[0]!)).toBe("Eastham's squad list: 1 new on the list, 1 off it, 2 with another number, position or country.");
      // The order of a list is not a change.
      const shuffled = before();
      clubIn(shuffled, 'eastham').squad = [...clubIn(was, 'eastham').squad].reverse();
      expect(diffWorld(was, shuffled)).toEqual([]);
    });

    it('has another founding year', () => {
      const now = before();
      clubIn(now, 'farleigh').founded = 1904;
      const changes = diffWorld(before(), now);
      expect(changes).toEqual([{ kind: 'founded', key: 'founded:test:farleigh', club: { id: 'test:farleigh', name: 'Farleigh' }, before: null, after: 1904 }]);
      expect(describeWorldChange(changes[0]!)).toBe('Farleigh was founded in 1904 (it said nothing).');
    });

    it('is not compared by what CompForge writes nothing from, or by what was decided on the game\'s side', () => {
      const now = before();
      Object.assign(clubIn(now, 'glenrock'), {
        city: 'Glenrock', stadium: 'The Rock', capacity: 12000, url: 'https://example.org/glenrock',
        match: { status: 'confirmed', teamId: 1, score: null, why: null }, candidates: [{ teamId: 2, score: 0.7, why: 'name' }],
      });
      now.countries[0]!.fcNationId = 14;
      expect(diffWorld(before(), now)).toEqual([]);
    });

    it('that the source only has now and that is in no league is no news', () => {
      const now = before();
      now.clubs.push(club('riverside', NAMES.riverside!, 'ZZ'));
      expect(diffWorld(before(), now)).toEqual([]);
    });
  });

  it('has a heading for every kind, in the order a list shows them', () => {
    expect(Object.keys(WORLD_CHANGE_TITLE).sort()).toEqual([...WORLD_CHANGE_ORDER].sort());
    expect(new Set(WORLD_CHANGE_ORDER).size).toBe(WORLD_CHANGE_ORDER.length);
    // The paper's table (SMART.md section 3.2) has ten change types: seven can be read, three cannot yet.
    expect(WORLD_CHANGE_ORDER.slice(0, 7).map((k) => WORLD_CHANGE_TITLE[k])).toEqual([
      'Club promoted / relegated', 'League size changed', 'New club appears', 'Club renamed / new short name',
      'New season final tables', 'Kit / sponsor / kit-maker change', 'Club removed / dissolved',
    ]);
    expect(NOT_READ_YET.map((n) => n.title)).toEqual(['Cup winners / continental winners', 'Crest changed', 'National-team entrants']);
  });

  it('gives every change a key of its own', () => {
    const changes = diffWorld(before(), after());
    expect(new Set(kinds(changes)).size).toBe(changes.length);
  });
});
