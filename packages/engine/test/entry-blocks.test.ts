/**
 * Team entry on a board of blocks (ENTRY.md §5.2, Samer's paper): an entry block for every
 * fill task of stock, written in the order of its wires, and the fill rows of a stock group
 * read back as what writes them.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, blockOutputs, blocksFromOptions, cloneModel, compOf, entriesOf, entryCells, groupFill, fillRows, inspectBlocks, nodePath, OWN_TABLE, resolvePath,
  SEASON, slotCount,
  type Block, type BlocksOptions, type BlockWire, type CustomSpec, type EntryRule, type FillSpec,
} from '../src/index.ts';
import { stockModel } from './helpers.ts';

const stock = stockModel();

/** A cup of eight: entries into one pot, then quarter-finals, semi-finals and a final. */
function cup(entries: readonly Block[], order: readonly string[] = entries.map((e) => e.id)): BlocksOptions {
  let n = 0;
  const wire = (from: string, to: string, first?: number, count?: number): BlockWire => ({ id: `w${++n}`, from, to, ...(first === undefined ? {} : { first, count: count! }) });
  return {
    assetId: 9460, compType: 'CUP', season: SEASON.JUL, yearReal: 2026,
    blocks: [
      ...entries,
      { id: 'pot', type: 'pot', clubs: 8, drawn: false },
      { id: 'qf', type: 'knockout', ties: 4, legs: 1, pairing: 'seeded' },
      { id: 'sf', type: 'knockout', ties: 2, legs: 1, pairing: 'inOrder' },
      { id: 'f', type: 'knockout', ties: 1, legs: 1, pairing: 'inOrder' },
      { id: 'title', type: 'exit', exit: 'champion' },
    ],
    wires: [...order.map((id) => wire(id, 'pot')), wire('pot', 'qf', 1, 8), wire('qf', 'sf', 1, 4), wire('sf', 'f', 1, 2), wire('f', 'title', 1, 1)],
  };
}

const ENTRIES: readonly Block[] = [
  { id: 'holder', type: 'entryRule', fill: { comp: 'UEFA/ENGL/C201', places: 1, backupLeague: 13 } },
  { id: 'saudi', type: 'entryRule', fill: { league: 350, top: 4, cap: 4 } },
  { id: 'named', type: 'entryClubs', teams: [1, 2] },
  { id: 'nation', type: 'entryRule', fill: { nation: 52, clubs: 1 } },
  { id: 'spare', type: 'entryRule', fill: { league: 350, top: 2, cap: 6 }, spare: true },
];

/** The fill rows of a competition as `action p1,p2,p3`, with a competition id written as its path. */
function fillRowsOf(model: ReturnType<typeof stockModel>, comp: number): string[] {
  const text = (rule: EntryRule): string => {
    const { action, params } = entryCells(rule);
    const [p1, ...rest] = params;
    const first = rule.kind === 'table' || rule.kind === 'tableBackupLeague' || rule.kind === 'tableBackupOwnLeague' ? nodePath(model, rule.comp) : p1;
    return `${action} ${[first, ...rest].join(',')}`;
  };
  return entriesOf(model, comp).map((e) => text(e.rule));
}

describe('an entry by one of the other fill tasks', () => {
  it('counts for the clubs its rule asks for, and for none when it is a fallback', () => {
    expect(ENTRIES.map(blockOutputs)).toEqual([1, 4, 2, 1, 0]);
    const report = inspectBlocks(cup(ENTRIES));
    expect(report.ok).toBe(true);
    expect(report.blocks.pot).toMatchObject({ slots: 8, filled: 8, problems: [] });
    expect(report.blocks.spare).toMatchObject({ outputs: 0, problems: [] });
  });

  it('writes one row for each, in the order of the wires, with named clubs after the places taken before them', () => {
    const model = cloneModel(stock);
    const { comp } = addCompetition(model, resolvePath(model, 'AFC')!, blocksFromOptions(cup(ENTRIES)));
    expect(fillRowsOf(model, comp)).toEqual([
      'FillFromCompTableBackupLeague UEFA/ENGL/C201,13,1',
      'FillFromLeagueMaxFromCountry 350,4,4',
      'FillWithTeam 6,1,0',
      'FillWithTeam 7,2,0',
      'FillFromSpecialTeamsWithNation 1,52,0',
      'FillFromLeagueMaxFromCountry 350,2,6',
    ]);
    // Another order of the wires is another order of the rows: the order matters (ENTRY.md §1).
    const other = cloneModel(stock);
    const moved = addCompetition(other, resolvePath(other, 'AFC')!, blocksFromOptions(cup(ENTRIES, ['named', 'spare', 'saudi', 'holder', 'nation'])));
    expect(fillRowsOf(other, moved.comp)).toEqual([
      'FillWithTeam 1,1,0',
      'FillWithTeam 2,2,0',
      'FillFromLeagueMaxFromCountry 350,2,6',
      'FillFromLeagueMaxFromCountry 350,4,4',
      'FillFromCompTableBackupLeague UEFA/ENGL/C201,13,1',
      'FillFromSpecialTeamsWithNation 1,52,0',
    ]);
  });

  it('reads its own table as the holder does in stock', () => {
    const model = cloneModel(stock);
    const entries: Block[] = [{ id: 'holder', type: 'entryRule', fill: { comp: OWN_TABLE, places: 1 } }, { id: 'rest', type: 'entryRule', fill: { league: 350, top: 7, cap: 7 } }];
    const { comp } = addCompetition(model, resolvePath(model, 'AFC')!, blocksFromOptions(cup(entries)));
    expect(fillRowsOf(model, comp)).toEqual([`FillFromCompTable ${nodePath(model, comp)},1,0`, 'FillFromLeagueMaxFromCountry 350,7,7']);
  });

  it('says what is wrong with one that cannot be written', () => {
    const problems = (block: Block): string[] => inspectBlocks(cup([block, { id: 'rest', type: 'entryRule', fill: { league: 350, top: 8, cap: 8 } }], ['rest'])).blocks[block.id]!.problems;
    expect(problems({ id: 'x', type: 'entryRule', fill: { teams: [1] } })).toEqual(['named clubs are an entry of fixed clubs', 'it is not wired to a table or a pot yet']);
    expect(problems({ id: 'x', type: 'entryRule', fill: { league: 13 } })).toEqual(['a whole league is an entry from a league', 'it is not wired to a table or a pot yet']);
    expect(problems({ id: 'x', type: 'entryRule', fill: { comp: '', places: 0 } })).toEqual([
      'it must ask for at least one club', 'pick the competition whose final table it reads', 'it is not wired to a table or a pot yet',
    ]);
    expect(problems({ id: 'x', type: 'entryRule', fill: { league: 0, top: 2, cap: 0 }, spare: true })).toEqual([
      'pick the league its clubs come from', 'the most clubs of one country must be 1 or more', 'it is not wired to a table or a pot yet',
    ]);
    // A fallback goes into a table or a pot like any entry.
    const board = cup([{ id: 'rest', type: 'entryRule', fill: { league: 350, top: 8, cap: 8 } }, { id: 'spare', type: 'entryRule', fill: { nation: 52, clubs: 1 }, spare: true }], ['rest']);
    const wrong: BlocksOptions = { ...board, wires: [...board.wires, { id: 'wx', from: 'spare', to: 'qf' }] };
    expect(inspectBlocks(wrong).wires.wx!.problems).toEqual(['the clubs of an entry go into a league table or a pot (put a pot in between)']);
    expect(() => blocksFromOptions(wrong)).toThrow(/it is not wired to a table or a pot yet/);
  });

  it('goes into a pot and never into a league table, as in stock', () => {
    // Stock: the fill tasks other than a league's own and named teams target a pot (a SETUP stage) in 317 rows, and the
    // tie of a final in eight (the super cups). None targets a league table.
    const league: BlocksOptions = {
      assetId: 9461, compType: 'LEAGUE', leagueId: 13, season: SEASON.JUL, yearReal: 2026,
      blocks: [
        { id: 'holder', type: 'entryRule', fill: { comp: 'UEFA/ENGL/C201', places: 1 } },
        { id: 'clubs', type: 'entryLeague', league: 13, clubs: 19 },
        { id: 'table', type: 'table', clubs: 20, games: 2 },
      ],
      wires: [{ id: 'w1', from: 'holder', to: 'table' }, { id: 'w2', from: 'clubs', to: 'table' }],
    };
    const report = inspectBlocks(league);
    expect(report.wires.w1!.problems).toEqual(['the clubs of this entry go into a pot: a league table is filled from its league or with named clubs']);
    expect(report.blocks.table).toMatchObject({ slots: 20, filled: 19 });
    expect(report.ok).toBe(false);
  });
});

describe('the fill rows of a stock group, read back', () => {
  /** Every group of stock that a fill row targets. */
  const groups = [...new Set(entriesOf(stock).map((e) => e.target))];

  it('is one fill for every row, but for named teams side by side', () => {
    expect(groups.length).toBeGreaterThan(100);
    for (const group of groups) {
      const fill = groupFill(stock, group);
      expect(fill, nodePath(stock, group)).not.toBeNull();
      expect(fill!.reduce((n, f) => n + fillRows(f), 0), nodePath(stock, group)).toBe(entriesOf(stock).filter((e) => e.target === group).length);
    }
  });

  it('gives the rows back when a pot is built from it: every fill of stock, cell for cell', () => {
    // One pot per stock group, each in a competition of its own beside the original, filled by what was read.
    const model = cloneModel(stock);
    let asset = 9500;
    for (const group of groups) {
      const own = compOf(stock, group)!;
      const fill = groupFill(stock, group)!.map((f): FillSpec => ('comp' in f && f.comp === OWN_TABLE ? { ...f, comp: nodePath(stock, own.id) } : f));
      const spec: CustomSpec = { kind: 'custom', assetId: asset++, compType: 'CUP', stages: [{ type: 'setup', groups: [{ slots: Math.max(1, slotCount(stock, group)), fill }] }] };
      const made = addCompetition(model, stock.rootId, spec);
      expect(fillRowsOf(model, made.comp), nodePath(stock, group)).toEqual(
        entriesOf(stock).filter((e) => e.target === group).map((e) => {
          const { action, params } = entryCells(e.rule);
          const first = e.rule.kind === 'table' || e.rule.kind === 'tableBackupLeague' || e.rule.kind === 'tableBackupOwnLeague' ? nodePath(stock, e.rule.comp) : params[0];
          return `${action} ${[first, params[1], params[2]].join(',')}`;
        }),
      );
    }
  });

  it('reads the Asian Champions League as the paper has it: four leagues with a cap, then the Indian league twice', () => {
    const pot = resolvePath(stock, 'AFC/C3005/S1/G1')!;
    const fill = groupFill(stock, pot)!;
    expect(fill.slice(0, 4).every((f) => 'top' in f && 'cap' in f)).toBe(true);
    expect(fill.slice(4).map((f) => ('comp' in f ? f.places : null))).toEqual([1, 2]);
    // The holder of a competition reads its own table.
    const own = entriesOf(stock).find((e) => e.rule.kind === 'table' && e.rule.comp === e.comp)!;
    expect(groupFill(stock, own.target)!.some((f) => 'comp' in f && f.comp === OWN_TABLE)).toBe(true);
  });
});
