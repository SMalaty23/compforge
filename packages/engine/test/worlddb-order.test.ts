/**
 * The final order of a season (src/worlddb/types.ts, `finalOrder`; CLAUDE.md sections 4B, 7
 * and 9): one table as it is, and a split season as Samer said to read it on 4 Dec 2026,
 * the championship group's places first and then the relegation group's.
 *
 * The clubs are made up.
 */
import { describe, expect, it } from 'vitest';
import { finalOrder, type WorldTable, type WorldTableRow } from '../src/index.ts';

const place = (position: number, club: string, note: string | null = null): WorldTableRow =>
  ({ position, clubId: `test:${club}`, played: null, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: null, note });
const table = (stage: string, clubs: readonly string[]): WorldTable => ({ stage, rows: clubs.map((club, i) => place(i + 1, club)) });
const order = (tables: WorldTable[]): string[] | null => finalOrder({ tables })?.rows.map((r) => `${r.position} ${r.clubId.slice(5)}`) ?? null;

describe('the final order of a season', () => {
  it('is its table when it has one', () => {
    const plain = table('', ['a', 'b', 'c']);
    expect(finalOrder({ tables: [plain] })).toEqual({ rows: plain.rows, from: 'table', groups: [] });
    // One table under a name is the season's table too.
    const named = table('Regular season', ['b', 'a']);
    expect(finalOrder({ tables: [named] })).toEqual({ rows: named.rows, from: 'table', groups: [] });
    // The plain table is the order, whatever stands next to it.
    expect(finalOrder({ tables: [table('Play-off', ['c', 'a']), plain] })!.rows).toBe(plain.rows);
  });

  it('is nothing for a season with no table, or with an empty one', () => {
    expect(finalOrder({ tables: [] })).toBeNull();
    expect(finalOrder({ tables: [table('', [])] })).toBeNull();
    expect(finalOrder({ tables: [table('', []), table('Top', ['a']), table('Bottom', ['b'])] })).toBeNull();
  });

  it('of a split season is the championship group, then the relegation group', () => {
    // Seven clubs met, then the top three and the bottom four played on among themselves.
    const regular = table('Regular season', ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    const top: WorldTable = { stage: 'Championship play-offs', rows: [place(1, 'b', 'Champions'), place(2, 'a'), place(3, 'c')] };
    const bottom = table('Relegation play-offs', ['e', 'd', 'g', 'f']);
    const found = finalOrder({ tables: [top, regular, bottom] })!;
    expect(found.from).toBe('groups');
    expect(found.groups).toEqual(['Championship play-offs', 'Relegation play-offs']);
    expect(found.rows.map((r) => `${r.position} ${r.clubId.slice(5)}`)).toEqual(['1 b', '2 a', '3 c', '4 e', '5 d', '6 g', '7 f']);
    // A row keeps what the group's table says about it.
    expect(found.rows[0]).toEqual({ ...top.rows[0], position: 1 });
    expect(found.rows[3]).toEqual({ ...bottom.rows[0], position: 4 });
    // The order the tables come in does not matter, nor does the order of a table's rows.
    const shuffled: WorldTable = { stage: bottom.stage, rows: [...bottom.rows].reverse() };
    expect(order([shuffled, top, regular])).toEqual(['1 b', '2 a', '3 c', '4 e', '5 d', '6 g', '7 f']);
    // The tables themselves are not changed.
    expect(bottom.rows.map((r) => r.position)).toEqual([1, 2, 3, 4]);
  });

  it('reads three groups one after the other, the group of the top clubs first', () => {
    const regular = table('Regular season', ['a', 'b', 'c', 'd', 'e', 'f']);
    const found = finalOrder({ tables: [regular, table('Relegation group', ['f', 'e']), table('Middle group', ['d', 'c']), table('Title group', ['b', 'a'])] })!;
    expect(found.groups).toEqual(['Title group', 'Middle group', 'Relegation group']);
    expect(found.rows.map((r) => r.clubId.slice(5)).join('')).toBe('badcfe');
  });

  it('is nothing when the tables do not say it', () => {
    const regular = table('Regular season', ['a', 'b', 'c', 'd', 'e', 'f']);
    // Two zones side by side: no table has every club.
    expect(order([table('Zone A', ['a', 'b', 'c']), table('Zone B', ['d', 'e', 'f'])])).toBeNull();
    expect(order([table('Zone A', ['a', 'b']), table('Zone B', ['c', 'd']), table('Zone C', ['e', 'f'])])).toBeNull();
    // A group that only some of the clubs play in: where the others finished is not said.
    expect(order([regular, table('Championship group', ['b', 'a', 'c'])])).toBeNull();
    expect(order([regular, table('Championship group', ['b', 'a']), table('Relegation group', ['f', 'e'])])).toBeNull();
    // Groups that are not runs of the table before them.
    expect(order([regular, table('Odd', ['a', 'c', 'e']), table('Even', ['b', 'd', 'f'])])).toBeNull();
    // A club in two groups, a club the table before does not have, a club or a place twice.
    expect(order([regular, table('Top', ['a', 'b', 'c']), table('Bottom', ['c', 'd', 'e', 'f'])])).toBeNull();
    expect(order([regular, table('Top', ['a', 'b', 'c']), table('Bottom', ['d', 'e', 'x'])])).toBeNull();
    expect(order([regular, table('Top', ['a', 'b', 'c']), { stage: 'Bottom', rows: [place(1, 'd'), place(1, 'e'), place(2, 'f')] }])).toBeNull();
    expect(order([regular, table('Top', ['a', 'b', 'c']), { stage: 'Bottom', rows: [place(1, 'd'), place(2, 'd'), place(3, 'f')] }])).toBeNull();
    // The groups are there, and it is read.
    expect(order([regular, table('Top', ['a', 'b', 'c']), table('Bottom', ['d', 'e', 'f'])])).toEqual(['1 a', '2 b', '3 c', '4 d', '5 e', '6 f']);
  });
});
