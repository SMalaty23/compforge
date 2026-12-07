/**
 * Two stock competitions laid out as boards of blocks (CLAUDE.md §7.5): the Scottish Cup, with
 * its byes, and Liga MX's Apertura, with its play-in. Built from these a board gives stock's
 * slots, advancement and tasks line for line (templates-blocks.test.ts), so they are what the
 * other tests about boards start from.
 */
import { SEASON, type Block, type BlocksOptions, type BlockWire } from '../src/index.ts';
import { pick, randInt } from './helpers.ts';

let wireNumber = 0;
/** A wire: `first` and `count` are left out for an entry, or to take everything. */
export const wire = (from: string, to: string, first?: number, count?: number): BlockWire => ({
  id: `w${++wireNumber}`, from, to, ...(first === undefined ? {} : { first }), ...(count === undefined ? {} : { count }),
});

export interface StockBoard {
  /** Where the stock competition is. */
  path: string;
  options: BlocksOptions;
}

/** The Scottish Cup (C219): the bottom eight play a first round, the top four wait. */
export function scottishCupBoard(): StockBoard {
  return {
    path: 'UEFA/SCOT/C219',
    options: {
      assetId: 219, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
      blocks: [
        { id: 'league', type: 'entryLeague', league: 50, clubs: 12 },
        { id: 'pot', type: 'pot', clubs: 12, drawn: false },
        { id: 'r1', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' },
        { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'halves' },
        { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'seeded' },
        { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'seeded' },
        { id: 'title', type: 'exit', exit: 'champion' },
      ],
      wires: [
        wire('league', 'pot'),
        // Places 5 to 12 of the pot, first against last: 5 v 12, 6 v 11...
        wire('pot', 'r1', 5, 8),
        // Places 1 to 4 wait, each for the winner of the tie with its number.
        wire('pot', 'qf', 1, 4), wire('r1', 'qf', 1, 4),
        wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), wire('f', 'title', 1, 1),
      ],
    },
  };
}

/** The Liga MX Apertura (C85): play-in, eighth seed, and the bracket in stock's own order. */
export function ligaMxAperturaBoard(): StockBoard {
  return {
    path: 'CCAF/MEXI/C85',
    options: {
      assetId: 85, compType: 'LEAGUE', leagueId: 341, season: { firstDay: 202, lastDay: 357 }, yearReal: 2026,
      blocks: [
        { id: 'liga', type: 'entryLeague', league: 341, clubs: 18 },
        { id: 'table', type: 'table', clubs: 18, games: 1 },
        { id: 'playin', type: 'knockout', ties: 2, legs: 1, pairing: 'inOrder' },
        { id: 'eighth', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
        { id: 'qf', type: 'knockout', ties: 4, legs: 2, pairing: 'seeded' },
        { id: 'sf', type: 'knockout', ties: 2, legs: 2, pairing: 'inOrder' },
        { id: 'f', type: 'knockout', ties: 1, legs: 2, pairing: 'inOrder' },
        { id: 'title', type: 'exit', exit: 'champion' },
      ],
      wires: [
        wire('liga', 'table'),
        wire('table', 'playin', 7, 4),
        // The loser of 7 v 8 (a round gives its winners first, then its losers), then the winner of 9 v 10.
        wire('playin', 'eighth', 3, 1), wire('playin', 'eighth', 2, 1),
        // Stock's quarter-finals are 1 v eighth seed, 4 v 5, 2 v seventh seed, 3 v 6: first against last of this list.
        wire('table', 'qf', 1, 1), wire('table', 'qf', 4, 1), wire('table', 'qf', 2, 2), wire('table', 'qf', 6, 1),
        wire('playin', 'qf', 1, 1), wire('table', 'qf', 5, 1), wire('eighth', 'qf', 1, 1),
        wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), wire('f', 'title', 1, 1),
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// boards made at random
// ---------------------------------------------------------------------------

/** The leagues a random cup takes its clubs from, with the clubs each has in stock. */
const LEAGUES = [{ id: 13, clubs: 20 }, { id: 14, clubs: 24 }, { id: 50, clubs: 12 }, { id: 60, clubs: 24 }];

/** A cup: clubs into a pot (drawn or not), maybe groups, then knockout rounds down to a final, maybe with a third-place game. */
export function randomCup(rand: () => number, assetId: number): BlocksOptions {
  const blocks: Block[] = [];
  const wires: BlockWire[] = [];
  let n = 0;
  const link = (from: string, to: string, first?: number, count?: number): void => void wires.push({ id: `w${++n}`, from, to, ...(first === undefined ? {} : { first, count: count! }) });
  const rounds = randInt(rand, 1, 4);
  let clubs = 2 ** rounds;
  const withGroups = rounds >= 2 && rand() < 0.4;
  const groupSize = withGroups ? randInt(rand, 3, 4) : 0;
  const groups = withGroups ? clubs / 2 : 0;
  const entrants = withGroups ? groups * groupSize : clubs;
  const named = rand() < 0.3 ? randInt(rand, 1, Math.min(3, entrants - 1)) : 0;
  // A pot may not have a place nobody comes into (ENTRY.md §7), so the clubs come from a league that has that many,
  // and from two when no league has. The named clubs are of the Premier League, so that league is not asked as well.
  const need = entrants - named;
  const fits = LEAGUES.filter((l) => l.clubs >= need && !(named > 0 && l.id === 13));
  const second = fits.length === 0 ? need - 24 : 0;
  blocks.push({ id: 'league', type: 'entryLeague', league: fits.length === 0 ? 14 : pick(rand, fits).id, clubs: need - second });
  if (second > 0) blocks.push({ id: 'league2', type: 'entryLeague', league: 60, clubs: second });
  if (named > 0) blocks.push({ id: 'named', type: 'entryClubs', teams: [1, 2, 5].slice(0, named) });
  const drawn = rand() < 0.5;
  blocks.push({ id: 'pot', type: 'pot', clubs: entrants, drawn });
  link('league', 'pot');
  if (second > 0) link('league2', 'pot');
  if (named > 0) link('named', 'pot');
  let previous = 'pot';
  let give = entrants;
  if (withGroups) {
    blocks.push({ id: 'groups', type: 'groups', groups, size: groupSize, games: randInt(rand, 1, 2) });
    link('pot', 'groups');
    previous = 'groups';
    give = clubs;
  }
  for (let r = 0; r < rounds; r++) {
    const ties = clubs / 2;
    const id = `ko${r}`;
    const pairing = pick(rand, ['seeded', 'halves', 'inOrder'] as const);
    // Straight after the groups the first half against the second is every winner against its own runner-up, which a board refuses.
    blocks.push({ id, type: 'knockout', ties, legs: rand() < 0.3 ? 2 : 1, pairing: withGroups && r === 0 && pairing === 'halves' ? 'seeded' : pairing });
    link(previous, id, 1, give);
    if (ties === 1 && r > 0 && rand() < 0.4) {
      blocks.splice(blocks.length - 1, 0, { id: 'third', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' });
      link(previous, 'third', 3, 2);
    }
    previous = id;
    clubs = ties;
    give = ties;
  }
  blocks.push({ id: 'title', type: 'exit', exit: 'champion' });
  link(previous, 'title', 1, 1);
  return { assetId, compType: 'CUP', blocks, wires, season: pick(rand, [SEASON.JUL, SEASON.JAN]), yearReal: 2026 };
}

/** The league a random league is played in. It is new, so a test can give it as many clubs as the table has places. */
export const NEW_LEAGUE = 9500;

/** A league: one table with zones, and sometimes its top 2, 4 or 8 playing for the title. */
export function randomLeague(rand: () => number, assetId: number): BlocksOptions {
  const clubs = randInt(rand, 8, 20);
  const blocks: Block[] = [{ id: 'clubs', type: 'entryLeague', league: NEW_LEAGUE, clubs }, { id: 'table', type: 'table', clubs, games: randInt(rand, 1, 2) }];
  const wires: BlockWire[] = [{ id: 'w0', from: 'clubs', to: 'table' }];
  let n = 0;
  const link = (from: string, to: string, first: number, count: number): void => void wires.push({ id: `w${++n}`, from, to, first, count });
  const finals = pick(rand, [0, 0, 2, 4, 8]);
  let previous = 'table';
  for (let size = finals; size >= 2; size /= 2) {
    const id = `ko${size}`;
    blocks.push({ id, type: 'knockout', ties: size / 2, legs: rand() < 0.5 ? 2 : 1, pairing: 'seeded' });
    link(previous, id, 1, size);
    previous = id;
  }
  blocks.push({ id: 'title', type: 'exit', exit: 'champion' });
  link(previous, 'title', 1, 1);
  const down = randInt(rand, 0, 3);
  if (down > 0) {
    blocks.push({ id: 'down', type: 'exit', exit: 'relegation', league: 14 });
    link('table', 'down', clubs - down + 1, down);
  }
  return { assetId, compType: 'LEAGUE', leagueId: NEW_LEAGUE, blocks, wires, season: pick(rand, [SEASON.JUL, SEASON.JAN]), yearReal: 2026 };
}
