/**
 * The validator's rules about getting clubs from a group stage into a knockout
 * (KNOCKOUT.md §7, src/validate-knockout.ts).
 *
 * Samer's decision is "stock templates only", so stock itself is the measure: it has no
 * error and no warning, and every case below takes stock, or a competition built by hand,
 * changes one thing and expects the one rule that is about that thing.
 *
 * One thing he lifted on 7 Dec 2026 ("Any size", for the collector block of a board): the
 * best clubs of one place, one from each group, in a size stock does not have are a warning.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, addRows, cloneModel, renumber, resolvePath, setting, slotCount, touch, validate,
  type CustomSpec, type CustomStageSpec, type DataFile, type Issue, type IssueCode, type Model, type Round, type Row, type SlotSource,
} from '../src/index.ts';
import { stockModel } from './helpers.ts';

const stock = stockModel();

const idOf = (model: Model, path: string): number => {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`nothing at ${path}`);
  return id;
};
const only = (issues: readonly Issue[], code: IssueCode): Issue[] => issues.filter((i) => i.code === code);
const serious = (issues: readonly Issue[]): string[] => issues.filter((i) => i.sev !== 'info').map((i) => `${i.sev} ${i.code}`);
/** What a model has that stock does not: stock's own four notes are left out (told apart by their text, ids move). */
const stockNotes = new Set(validate(stock).map((i) => i.msg));
const added = (issues: readonly Issue[]): Issue[] => issues.filter((i) => !stockNotes.has(i.msg));

/** A copy of stock in which the rows of one file went through `change`: a row comes back as it is, changed, or not at all. */
function changed(file: DataFile, change: (row: Row, model: Model) => Row | null): Model {
  const model = cloneModel(stock);
  let hits = 0;
  model.rows[file] = model.rows[file].flatMap((row) => {
    const next = change(row, model);
    if (next !== row) hits++;
    return next === null ? [] : [next];
  });
  if (hits === 0) throw new Error('the change touched no row');
  touch(model);
  return model;
}
const dropSetting = (path: string, key: string): Model =>
  changed('settings', (row, model) => (row[0] === String(idOf(model, path)) && row[1] === key ? null : row));
const setSetting = (path: string, key: string, value: (model: Model) => number): Model =>
  changed('settings', (row, model) => (row[0] === String(idOf(model, path)) && row[1] === key ? [row[0]!, key, String(value(model))] : row));

const EURO = 'UEFA/C980';
const WORLD_CUP = 'C1991';
const AFC = 'AFC/C3005';
const LIBERTADORES = 'CNBL/C1003';
const EFL_TROPHY = 'UEFA/ENGL/C203';

describe('stock', () => {
  const issues = validate(stock);

  it('has no error and no warning', () => {
    expect(serious(issues)).toEqual([]);
  });

  it('has four notes: the third-placed clubs of the EURO and of the World Cup', () => {
    expect(issues.map((i) => [i.sev, i.code, i.id])).toEqual([
      ['info', 'ko.out', idOf(stock, `${WORLD_CUP}/S5/G1`)],
      ['info', 'ko.out', idOf(stock, `${EURO}/S3/G1`)],
      ['info', 'ko.rematch', idOf(stock, `${WORLD_CUP}/S6`)],
      ['info', 'ko.rematch', idOf(stock, `${EURO}/S4`)],
    ]);
  });

  it('says which places of the two pots are out', () => {
    expect(only(issues, 'ko.out').map((i) => i.msg)).toEqual([
      'C1991/S5/G1: nothing reads places 9 to 12, so those clubs are out',
      'C980/S3/G1: nothing reads places 5 and 6, so those clubs are out',
    ]);
  });

  it('says that a third-placed club can meet the winner of its own group, as a note', () => {
    const [worldCup, euro] = only(issues, 'ko.rematch');
    expect(euro!.msg).toContain('C980/S4: 4 ties take a club by its rank among clubs of several groups');
    expect(euro!.msg).toContain('C980/S4/G2: place 1 of C980/S2/G2 v place 1 of C980/S3/G1');
    expect(euro!.msg).not.toContain('advance_2026_wc_third_place_setup');
    // Nobody knows what the World Cup's key does to the order of its eight, and the note says so.
    expect(worldCup!.msg).toContain('C1991/S6: 8 ties');
    expect(worldCup!.msg).toContain('advance_2026_wc_third_place_setup may put the clubs in another order');
  });
});

describe('[E] ko.teams: a knockout round and the clubs that come into it', () => {
  it('a place of a tie that nobody comes into', () => {
    const model = changed('advancement', (row, m) => (row[2] === String(idOf(m, `${EURO}/S5/G1`)) && row[3] === '2' ? null : row));
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.teams']);
    expect(only(issues, 'ko.teams')).toMatchObject([{
      id: idOf(model, `${EURO}/S5`),
      msg: 'C980/S5: 7 clubs come into this round, and it has 8 places. Nobody comes into place 2 of C980/S5/G1',
    }]);
  });

  it('leaves a tie alone that a task fills (four super cups of stock)', () => {
    const knockout = (group: number): boolean => (setting(stock, stock.nodes.get(group)!.parent, 'match_stagetype') ?? '').startsWith('KO');
    const filled = stock.rows.tasks.filter((row) => row[2]!.startsWith('Fill') && knockout(Number(row[3])));
    expect(new Set(filled.map((row) => row[3])).size).toBe(4);
    expect(filled.every((row) => stock.rows.advancement.every((adv) => adv[2] !== row[3]))).toBe(true);
    expect(only(validate(stock), 'ko.teams')).toEqual([]);
  });
});

describe('[E] ko.collector-keep: a pot that ranks clubs of several groups', () => {
  it('with nothing that says what it ranks them by', () => {
    const model = dropSetting(`${EURO}/S3/G1`, 'advance_pointskeep');
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.collector-keep']);
    expect(only(issues, 'ko.collector-keep')[0]).toMatchObject({ id: idOf(model, `${EURO}/S3/G1`) });
    expect(only(issues, 'ko.collector-keep')[0]!.msg).toContain(
      'C980/S3/G1 takes clubs from 6 groups of C980/S2 and hands them on by place, but nothing says what it ranks them by');
  });

  it('with the results of another stage than the one its clubs come from', () => {
    const model = setSetting(`${WORLD_CUP}/S5/G1`, 'advance_standingskeep', (m) => idOf(m, `${WORLD_CUP}/S3`));
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.collector-keep']);
    expect(only(issues, 'ko.collector-keep')[0]!.msg).toBe(
      'C1991/S5/G1 ranks its clubs by what they did in C1991/S3 (advance_standingskeep), but they come from the groups of C1991/S4');
  });

  it('takes the row from the stage the pot is in, as the Libertadores has it', () => {
    const model = dropSetting(`${LIBERTADORES}/S3`, 'advance_standingskeep');
    const issues = validate(model);
    // Only the pot of the third-placed clubs is read by place; the other two are drawn from.
    expect(serious(issues)).toEqual(['error ko.collector-keep']);
    expect(only(issues, 'ko.collector-keep')[0]).toMatchObject({ id: idOf(model, `${LIBERTADORES}/S3/G3`) });
  });
});

/** A group stage and a knockout written out by hand, under England: the pot, the groups, then `rest`. */
function byHand(groups: number, rest: (place: (group: number, position: number) => SlotSource) => CustomStageSpec[]): { model: Model; path: string } {
  const model = cloneModel(stock);
  const size = 4;
  const spec: CustomSpec = {
    kind: 'custom', assetId: 9300, compType: 'CUP',
    stages: [
      { type: 'setup', groups: [{ slots: groups * size, fill: [{ league: 13 }] }] },
      {
        type: 'groups', rounds: [[{ day: 250, time: 1500, min: 1, max: 99 }]],
        groups: Array.from({ length: groups }, (_, g) => ({
          slots: size, games: 1, from: Array.from({ length: size }, (_, s): SlotSource => ({ stage: 0, group: 0, position: g * size + s + 1 })),
        })),
      },
      ...rest((group, position) => ({ stage: 1, group, position })),
    ],
  };
  addCompetition(model, idOf(model, 'UEFA/ENGL'), spec);
  renumber(model);
  return { model, path: 'UEFA/ENGL/C9300' };
}
const day = (n: number): { rounds: Round[] } => ({ rounds: [[{ day: n, time: 1500, min: 1, max: 99 }]] });
const winner = (stage: number, group: number): SlotSource => ({ stage, group, position: 1 });

/** Three groups, then quarter-finals of the top two and two clubs out of a pot of `from`, read at the places `read`. */
function withPot(from: (place: (group: number, position: number) => SlotSource) => SlotSource[], read: readonly [number, number], thirdsMeet = false): { model: Model; path: string } {
  return byHand(3, (place) => {
    const [one, two]: SlotSource[] = read.map((position) => ({ stage: 2, group: 0, position }));
    return [
      {
        type: 'setup', name: ' ',
        groups: [{ slots: 3, from: from(place), settings: [['advance_pointskeep', { stage: 1 }], ['standings_sort', 'POINTS'], ['standings_sort', 'GOALDIFF']] }],
      },
      {
        type: 'knockout', ...day(300),
        groups: thirdsMeet
          ? [{ from: [one!, two!] }, { from: [place(0, 1), place(1, 2)] }, { from: [place(1, 1), place(2, 2)] }, { from: [place(2, 1), place(0, 2)] }]
          : [{ from: [place(0, 1), one!] }, { from: [place(1, 1), two!] }, { from: [place(2, 1), place(0, 2)] }, { from: [place(1, 2), place(2, 2)] }],
      },
      { type: 'knockout', ...day(320), groups: [{ from: [winner(3, 0), winner(3, 1)] }, { from: [winner(3, 2), winner(3, 3)] }] },
      { type: 'knockout', ...day(340), groups: [{ from: [winner(4, 0), winner(4, 1)] }] },
    ];
  });
}
const thirdPlaces = (place: (group: number, position: number) => SlotSource): SlotSource[] => [place(0, 3), place(1, 3), place(2, 3)];

describe('[W] ko.collector-size: the best clubs of one place, in a size stock does not have (Samer, 7 Dec 2026: any size)', () => {
  it('three groups, the top two and the best two third-placed clubs', () => {
    const { model, path } = withPot(thirdPlaces, [1, 2]);
    const issues = validate(model);
    expect(serious(issues)).toEqual(['warn ko.collector-size']);
    expect(only(issues, 'ko.collector-size')[0]).toMatchObject({ id: idOf(model, `${path}/S3/G1`) });
    expect(only(issues, 'ko.collector-size')[0]!.msg).toBe(
      'C9300/S3/G1 hands on 2 of the 3 clubs it takes from the groups of C9300/S2. Stock picks the best clubs across groups in two sizes only: '
      + 'the best 4 of 6 (the EURO) and the best 8 of 12 (the World Cup). Nobody has seen the game play it this way, so try it in the game');
    // The same two notes as stock's EURO has.
    expect(added(issues).filter((i) => i.sev === 'info').map((i) => i.code)).toEqual(['ko.out', 'ko.rematch']);
  });

  it('the best eight of twelve without the stage of their own that the World Cup has', () => {
    const model = dropSetting(`${WORLD_CUP}/S5B/G1`, 'advance_2026_wc_third_place_setup');
    const issues = validate(model);
    expect(serious(issues)).toEqual(['warn ko.collector-size']);
    expect(only(issues, 'ko.collector-size')[0]!.msg).toBe(
      'C1991/S5/G1 hands on 8 of the 12 clubs it takes from the groups of C1991/S4. '
      + 'Stock hands the best 8 of 12 to a stage of their own that carries advance_2026_wc_third_place_setup (the World Cup). '
      + 'Nobody has seen the game play it this way, so try it in the game');
  });

  it('is not said of the two sizes stock has', () => {
    expect(only(validate(stock), 'ko.collector-size')).toEqual([]);
  });
});

describe('[E] ko.no-stock-format: clubs picked across groups in a way stock does not have', () => {
  it('not the best: the second and the third of the pot go on, the first does not', () => {
    const { model, path } = withPot(thirdPlaces, [2, 3]);
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.no-stock-format']);
    expect(only(issues, 'ko.no-stock-format')[0]).toMatchObject({ id: idOf(model, `${path}/S3/G1`) });
    expect(only(issues, 'ko.no-stock-format')[0]!.msg).toBe(
      'C9300/S3/G1 hands on 2 of the 3 clubs it takes from the groups of C9300/S2. Stock picks the best clubs of one place, one from each group. '
      + 'KNOCKOUT.md: pick the nearest stock format');
  });

  it('not one place: the third of two groups and the fourth of another', () => {
    const { model } = withPot((place) => [place(0, 3), place(1, 3), place(2, 4)], [1, 2]);
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.no-stock-format']);
    expect(only(issues, 'ko.no-stock-format')[0]!.msg).toContain('Stock picks the best clubs of one place, one from each group');
  });
});

describe('[I] ko.rematch: only where two clubs can be of one group', () => {
  it('is not said of two clubs that one pot ranked: they come from two groups, whatever their ranks', () => {
    // The two best third-placed clubs meet each other; every other tie is a winner against the runner-up of another group.
    const { model } = withPot(thirdPlaces, [1, 2], true);
    const issues = validate(model);
    expect(serious(issues)).toEqual(['warn ko.collector-size']);
    expect(added(issues).filter((i) => i.sev === 'info').map((i) => i.code)).toEqual(['ko.out']);
  });
});

describe('[E] ko.wc-key: the World Cup\'s key anywhere else', () => {
  it('on the pot of the EURO, which has 6 groups and 6 places', () => {
    const model = cloneModel(stock);
    addRows(model, 'settings', [[idOf(model, `${EURO}/S3/G1`), 'advance_2026_wc_third_place_setup', idOf(model, `${EURO}/S2`)]]);
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.wc-key']);
    expect(only(issues, 'ko.wc-key')[0]!.msg).toBe(
      "C980/S3/G1: advance_2026_wc_third_place_setup is the World Cup's key for the best 8 third-placed clubs of 12 groups, and here "
      + 'its pot has 6 places, not 8, and its clubs are not places 1 to 8 of one pot of 12, and the stage it names has 6 groups, not 12. '
      + 'Nobody has tried it on anything else (KNOCKOUT.md 5b)');
  });

  it('on a stage, or naming something that is not a stage', () => {
    const onStage = cloneModel(stock);
    addRows(onStage, 'settings', [[idOf(onStage, `${WORLD_CUP}/S5B`), 'advance_2026_wc_third_place_setup', idOf(onStage, `${WORLD_CUP}/S4`)]]);
    expect(only(validate(onStage), 'ko.wc-key').map((i) => i.msg)).toEqual([expect.stringContaining('and here it is not on a pot.')]);

    const noStage = setSetting(`${WORLD_CUP}/S5B/G1`, 'advance_2026_wc_third_place_setup', (m) => idOf(m, `${WORLD_CUP}/S4/G1`));
    expect(only(validate(noStage), 'ko.wc-key').map((i) => i.msg)).toEqual([expect.stringContaining('and here its value is not a stage.')]);
  });
});

describe('[E] ko.same-group: two clubs of one group in the first knockout round', () => {
  it('a winner against the runner-up of its own group', () => {
    const { model, path } = byHand(2, (place) => [
      { type: 'knockout', ...day(300), groups: [{ from: [place(0, 1), place(0, 2)] }, { from: [place(1, 1), place(1, 2)] }] },
      { type: 'knockout', ...day(320), groups: [{ from: [winner(2, 0), winner(2, 1)] }] },
    ]);
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.same-group']);
    expect(only(issues, 'ko.same-group')[0]).toMatchObject({ id: idOf(model, `${path}/S3`) });
    expect(only(issues, 'ko.same-group')[0]!.msg).toContain(
      'C9300/S3: 2 ties can only be between two clubs of one group (C9300/S3/G1: place 1 of C9300/S2/G1 v place 2 of C9300/S2/G1)');
  });

  it('is no matter in a later round, or across groups', () => {
    const { model } = byHand(2, (place) => [
      { type: 'knockout', ...day(300), groups: [{ from: [place(0, 1), place(1, 2)] }, { from: [place(1, 1), place(0, 2)] }] },
      // The final can be between the two clubs of group A.
      { type: 'knockout', ...day(320), groups: [{ from: [winner(2, 0), winner(2, 1)] }] },
    ]);
    expect(added(validate(model))).toEqual([]);
  });

  it('is not said of a league table, where a play-off is always between clubs of one table', () => {
    // Stock: the Championship's 5th v 8th, Liga MX's 7th v 8th, the MLS conferences.
    expect(only(validate(stock), 'ko.same-group')).toEqual([]);
  });
});

describe('[E] ko.draw-unprotected: a draw that can put two clubs of one group together', () => {
  it('the AFC Champions League without its row', () => {
    const model = dropSetting(`${AFC}/S4`, 'advance_maxteamsgroup');
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.draw-unprotected']);
    expect(only(issues, 'ko.draw-unprotected')[0]).toMatchObject({ id: idOf(model, `${AFC}/S4`) });
    expect(only(issues, 'ko.draw-unprotected')[0]!.msg).toBe(
      'C3005/S4: the draw can put two clubs of one group together in 4 ties (C3005/S4/G1: a club drawn from C3005/S3/G1 v a club drawn from C3005/S3/G2). '
      + 'Stock rules that out on such a round: advance_maxteamsgroup 1 with advance_maxteamsstageref naming C3005/S2 (KNOCKOUT.md)');
  });

  it('with the row naming another stage than the group stage', () => {
    const model = setSetting(`${LIBERTADORES}/S4`, 'advance_maxteamsstageref', (m) => idOf(m, `${LIBERTADORES}/S3`));
    expect(serious(validate(model))).toEqual(['error ko.draw-unprotected']);
  });

  it('reads the rows from a group the ties sit in, as the EFL Trophy has them', () => {
    const model = dropSetting(`${EFL_TROPHY}/S4/G1`, 'advance_maxteamsgroup');
    const issues = validate(model);
    expect(serious(issues)).toEqual(['error ko.draw-unprotected']);
    // The northern section's eight ties; the southern section still has its rows.
    expect(only(issues, 'ko.draw-unprotected')[0]!.msg).toContain('in 8 ties');
  });

  it('is not said of a draw between clubs of two competitions (the Sudamericana and the Libertadores)', () => {
    expect(only(validate(stock), 'ko.draw-unprotected')).toEqual([]);
  });
});

describe('[W] ko.pot-sizes: two pots drawn against each other', () => {
  it('that hold different numbers of clubs', () => {
    const model = cloneModel(stock);
    const winners = idOf(model, `${AFC}/S3/G1`);
    addRows(model, 'standings', [[winners, slotCount(model, winners)]]);
    const issues = validate(model);
    expect(serious(issues)).toEqual(['warn ko.pot-sizes']);
    expect(only(issues, 'ko.pot-sizes')[0]!.msg).toBe(
      'C3005/S4 draws C3005/S3/G1 against C3005/S3/G2, and they hold 5 and 4 clubs: 1 club of C3005/S3/G1 has nobody of C3005/S3/G2 to meet');
  });
});

describe('bad data', () => {
  it('never throws: rows that name nothing, or are not numbers', () => {
    const model = cloneModel(stock);
    addRows(model, 'advancement', [[999999, 1, 999998, 1], ['x', 'y', 'z', 'w']]);
    addRows(model, 'settings', [[999999, 'advance_2026_wc_third_place_setup', 'nothing']]);
    expect(() => validate(model)).not.toThrow();
  });
});
