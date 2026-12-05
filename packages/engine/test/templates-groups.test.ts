/**
 * From a group stage into a knockout: the ways stock has (KNOCKOUT.md, templates/groups.ts).
 *
 * Samer's decision is that CompForge only copies what stock ships, so each way is checked
 * against its stock original the way the other templates are: the competition is taken out
 * of the stock files and built again, and every row is compared.
 *
 * What comes before the group stage (the pots, their fills, who takes which place of a
 * group) is not the template's business, so the tests read it from stock as it is. Fixture
 * dates, board objectives, prize money and last season's clubs are data and are read from
 * stock too. Everything from the group stage on comes from the template.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, cloneModel, COLLECTOR_SORT, GROUP_COUNTS, groupFill, groupsCup, groupsKnockoutFromOptions, groupsShape, indexes, nodePath, prepareExport,
  resolvePath, SEASON, setting, settingsAll, slotCount, stockOriginal, TASK_COL, toInt,
  type CustomSettingRow, type CustomSpec, type CustomStageSpec, type FillSpec, type GroupsRound, type GroupsThrough, type Model, type SlotSource,
} from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';
import { expectRebuilt, rebuildIn, signature, stockLastSeason, stockObjectives, stockRounds, stockSeats } from './templates-helpers.ts';

const stock = stockModel();

/**
 * The first `count` stages of a stock competition, all of them setup stages, as stages of a
 * `custom` spec: read row by row, nothing worked out. And the seats of the stage after them.
 */
function stockEntry(model: Model, compPath: string, count: number): { entry: CustomStageSpec[]; seats: (SlotSource | null)[][] } {
  const comp = model.nodes.get(resolvePath(model, compPath)!)!;
  const idx = indexes(model);
  const passed = (id: number, skip: readonly string[]): CustomSettingRow[] =>
    (idx.settings.get(id) ?? []).filter((r) => !skip.includes(r[1]!)).map((r): CustomSettingRow => [r[1]!, r[2]!]);
  const entry = comp.children.slice(0, count).map((stageId): CustomStageSpec => {
    const stage = model.nodes.get(stageId)!;
    if (setting(model, stageId, 'match_stagetype') !== 'SETUP') throw new Error(`stockEntry: ${nodePath(model, stageId)} is not a setup stage`);
    return {
      type: 'setup', name: stage.long, settings: passed(stageId, ['match_stagetype']),
      groups: stage.children.map((groupId) => {
        const fill: FillSpec[] = [];
        for (const row of model.rows.tasks) {
          if (toInt(row[TASK_COL.target]) !== groupId || row[TASK_COL.when] !== 'start') continue;
          const [p1, p2] = [toInt(row[TASK_COL.p1]), toInt(row[TASK_COL.p2])];
          if (row[TASK_COL.action] === 'FillWithTeam') fill.push({ teams: [p2], firstSlot: p1 });
          else if (row[TASK_COL.action] === 'FillFromLeague') fill.push({ league: p1 });
          else if (row[TASK_COL.action] === 'FillFromCompTable') fill.push({ comp: nodePath(model, p1), places: p2 });
          else throw new Error(`stockEntry: ${row[TASK_COL.action]} is not a fill CompForge writes`);
        }
        return { slots: slotCount(model, groupId), from: stockSeats(model, compPath, nodePath(model, groupId)), fill, settings: passed(groupId, []) };
      }),
    };
  });
  const groupStage = model.nodes.get(comp.children[count]!)!;
  return { entry, seats: groupStage.children.map((groupId) => stockSeats(model, compPath, nodePath(model, groupId))) };
}

/** A knockout round whose dates stock writes on its ties, with the one rule all of them carry. */
const tieDated = (comp: string, stage: string, ties: number): GroupsRound => ({
  tieRounds: Array.from({ length: ties }, (_, i) => stockRounds(stock, `${comp}/${stage}/G${i + 1}`)),
  settings: [['rule_allowadditionalsub', 'on']],
});

describe('paired: the top two, neighbouring groups cross', () => {
  it("rebuilds the Women's Intl. Cup (C2136): A1 v B2, B1 v A2, C1 v D2, D1 v C2", () => {
    const P = 'C2136';
    const { entry, seats } = stockEntry(stock, P, 1);
    const spec = groupsCup({
      assetId: 2136, compType: 'INTERCUP', through: 'paired', entry, seats, groupSize: 4, games: 1,
      groupStage: { groupRounds: seats.map((_, g) => stockRounds(stock, `${P}/S2/G${g + 1}`)) },
      knockout: [tieDated(P, 'S3', 4), tieDated(P, 'S4', 2), tieDated(P, 'S5', 1)],
      // Stock gives this final no champion's place, and keeps only its winner.
      champion: false,
      lastSeason: stockLastSeason(stock, P),
      settings: {
        comp: [
          ['schedule_seasonstartmonth', 'JUN'], ['schedule_year_start', 2027], ['schedule_internationaldependency', 'NONE'],
          ['match_matchimportance', 100], ['nation_id', 0], ['is_women_competition', 'true'],
        ],
      },
    });
    expectRebuilt(stock, [P], [spec]);
  });
});

describe('draw: winners against runners-up, never two of one group', () => {
  const P = 'AFC/C3005';
  /** The AFC Champions League, with stock's own dates, objectives and prize money put in. */
  const afc = (): CustomSpec => {
    const round = (stage: string, money: number, drop: number): GroupsRound => ({
      rounds: stockRounds(stock, `${P}/${stage}`), objectives: stockObjectives(stock, `${P}/${stage}/G1`),
      settings: [['info_prize_money', money], ['info_prize_money_drop', drop], ['rule_allowadditionalsub', 'on']],
    });
    return groupsCup({
      assetId: 3005, through: 'draw',
      // Stock fills this pot with four FillFromLeagueMaxFromCountry tasks. What their numbers mean is not known
      // (CLAUDE.md section 4.5), so CompForge does not write that task: the leagues stand in as plain fills here.
      entry: [{ type: 'setup', name: ' ', groups: [{ slots: 16, fill: [{ league: 2012 }, { league: 350 }, { league: 83 }, { league: 351 }] }] }],
      seats: [1, 2, 3, 4].map((g) => stockSeats(stock, P, `${P}/S2/G${g}`)),
      groupSize: 4, games: 2,
      groupStage: { rounds: stockRounds(stock, `${P}/S2`), objectives: stockObjectives(stock, `${P}/S2/G1`) },
      knockout: [round('S4', 117000, 100), round('S5', 400000, 100), round('S6', 3230000, 50)],
      lastSeason: stockLastSeason(stock, P),
      settings: { comp: [['match_matchimportance', 80], ['schedule_seasonstartmonth', 'JUL']] },
    });
  };

  it('rebuilds the AFC Champions League (C3005) from its group stage on: two pots, a protected draw, a folded bracket', () => {
    const model = rebuildIn(stock, [P], [afc()]);
    const from = ['S2', 'S3', 'S4', 'S5', 'S6'].map((stage) => `${P}/${stage}`);
    expect(signature(model, from)).toEqual(signature(stock, from));
    // What is kept for next season, and the competition's own rows.
    const ends = (m: Model): string[] => (signature(m, [P]).tasks[P] ?? []).filter((row) => row.startsWith('end,'));
    expect(ends(model)).toEqual(ends(stock));
    expect(signature(model, [P]).settings[P]).toEqual(signature(stock, [P]).settings[P]);
    expect(signature(model, [P]).initteams).toEqual(signature(stock, [P]).initteams);
  });

  it('differs from stock only in the tasks that fill its pot', () => {
    const model = rebuildIn(stock, [P], [afc()]);
    const [built, original] = [signature(model, [P]), signature(stock, [P])];
    const starts = (rows: readonly string[] | undefined): string[] => (rows ?? []).filter((row) => row.startsWith('start,'));
    expect({ ...built, tasks: {} }).toEqual({ ...original, tasks: {} });
    expect(starts(original.tasks[P]).filter((row) => !row.includes('FillFromLeagueMaxFromCountry'))).toEqual([
      'start,FillFromCompTable,@AFC/C3005/S1/G1,@AFC/INDI/C2149,1,0', 'start,FillFromCompTable,@AFC/C3005/S1/G1,@AFC/INDI/C2149,2,0',
    ]);
    expect(starts(original.tasks[P]).filter((row) => row.includes('FillFromLeagueMaxFromCountry'))).toHaveLength(4);
  });

  it('writes the protection on the round that is drawn, pointing at the group stage', () => {
    const model = cloneModel(stock);
    const made = addCompetition(model, resolvePath(model, 'AFC')!, { ...afc(), assetId: 9301 });
    const [, groupStage, pots, quarterFinals, semiFinals] = made.stages as [number, number, number, number, number];
    expect(setting(model, quarterFinals, 'advance_maxteamsgroup')).toBe('1');
    expect(setting(model, quarterFinals, 'advance_maxteamsstageref')).toBe(String(groupStage));
    expect(setting(model, quarterFinals, 'advance_random_draw_event')).toBe('1');
    expect(setting(model, semiFinals, 'advance_maxteamsgroup')).toBeUndefined();
    // Two pots of four with no rows of their own, in a setup stage with a blank name.
    expect(model.nodes.get(pots)!.long).toBe(' ');
    expect(model.nodes.get(pots)!.children.map((pot) => slotCount(model, pot))).toEqual([4, 4]);
  });
});

describe('best thirds', () => {
  it('rebuilds the EURO (C980): six groups, the top two and the best four third-placed clubs into a fixed round of 16', () => {
    const P = 'UEFA/C980';
    const { entry, seats } = stockEntry(stock, P, 1);
    const spec = groupsCup({
      assetId: 980, compType: 'INTERCUP', through: 'bestThirds', entry, seats, groupSize: 4, games: 1,
      groupStage: { groupRounds: seats.map((_, g) => stockRounds(stock, `${P}/S2/G${g + 1}`)) },
      knockout: [tieDated(P, 'S4', 8), tieDated(P, 'S5', 4), tieDated(P, 'S6', 2), tieDated(P, 'S7', 1)],
      lastSeason: stockLastSeason(stock, P),
      settings: {
        comp: [
          ['match_matchimportance', 100], ['schedule_seasonstartmonth', 'MAY'], ['schedule_year_start', 2028], ['schedule_year_offset', 4],
          ['schedule_internationaldependency', 'NONE'],
        ],
      },
    });
    expectRebuilt(stock, [P], [spec]);
  });

  it('rebuilds the World Cup (C1991): twelve groups, the best eight thirds, a round of 32 and a game for third place', () => {
    const P = 'C1991';
    const { entry, seats } = stockEntry(stock, P, 3);
    const spec = groupsCup({
      assetId: 1991, compType: 'INTERCUP', through: 'bestThirds', entry, seats, groupSize: 4, games: 1,
      groupStage: { groupRounds: seats.map((_, g) => stockRounds(stock, `${P}/S4/G${g + 1}`)) },
      knockout: [tieDated(P, 'S6', 16), tieDated(P, 'S7', 8), tieDated(P, 'S8', 4), tieDated(P, 'S9', 2), tieDated(P, 'S11', 1)],
      thirdPlace: tieDated(P, 'S10', 1),
      lastSeason: stockLastSeason(stock, P),
      settings: {
        comp: [
          ['schedule_seasonstartmonth', 'MAY'], ['schedule_year_start', 2030], ['schedule_year_offset', 4], ['schedule_internationaldependency', 'NONE'],
          ['match_matchimportance', 100],
        ],
      },
    });
    expectRebuilt(stock, [P], [spec]);
  });

  it('ranks the thirds as the original does: points with six groups, the whole record with twelve', () => {
    const collector = (groups: number): readonly CustomSettingRow[] => {
      const spec = groupsKnockoutFromOptions({
        assetId: 9302, enter: [{ league: 13, clubs: groups * 4 }], groups, groupSize: 4, games: 1, season: SEASON.JUL, through: 'bestThirds',
      }) as CustomSpec;
      return spec.stages[2]!.groups[0]!.settings ?? [];
    };
    const sort = COLLECTOR_SORT.map((rule) => ['standings_sort', rule]);
    expect(collector(6)).toEqual([['advance_pointskeep', { stage: 1 }], ...sort]);
    expect(collector(12)).toEqual([['advance_standingskeep', { stage: 1 }], ...sort]);
  });

  it('has no other size: stock has six groups and twelve, and KNOCKOUT.md says to pick one of those', () => {
    expect(GROUP_COUNTS.bestThirds).toEqual([6, 12]);
    for (const groups of [2, 4, 8, 16]) {
      expect(() => groupsShape('bestThirds', groups)).toThrow(/stock has best third-placed clubs with 6 groups .* and with 12 .* pick the nearest stock format/);
    }
    expect(() => groupsKnockoutFromOptions({
      assetId: 9302, enter: [{ league: 13, clubs: 16 }], groups: 4, groupSize: 4, games: 1, season: SEASON.JUL, through: 'bestThirds',
    })).toThrow(/not with 4/);
  });
});

describe('the shape of every way', () => {
  it('says how many ties each round has, who plays for third place and what the original keeps', () => {
    expect(groupsShape('crossed', 4)).toEqual({ ties: [4, 2, 1], thirdPlace: false, bestThirds: 0, recordPlaces: 2 });
    expect(groupsShape('paired', 8)).toEqual({ ties: [8, 4, 2, 1], thirdPlace: false, bestThirds: 0, recordPlaces: 1 });
    expect(groupsShape('draw', 2)).toEqual({ ties: [2, 1], thirdPlace: false, bestThirds: 0, recordPlaces: 1 });
    expect(groupsShape('bestThirds', 6)).toEqual({ ties: [8, 4, 2, 1], thirdPlace: false, bestThirds: 4, recordPlaces: 2 });
    expect(groupsShape('bestThirds', 12)).toEqual({ ties: [16, 8, 4, 2, 1], thirdPlace: true, bestThirds: 8, recordPlaces: 8 });
    expect(() => groupsShape('draw', 6)).toThrow(/groups must be 2, 4, 8 or 16, got 6/);
    expect(() => groupsShape('sideways' as GroupsThrough, 4)).toThrow(/must be one of crossed, paired, draw, bestThirds/);
  });

  it('names the stock competition each way is copied from, and each of them is there', () => {
    const originals = [stockOriginal('crossed', 4), stockOriginal('paired', 4), stockOriginal('draw', 4), stockOriginal('bestThirds', 6), stockOriginal('bestThirds', 12)];
    expect(originals).toEqual(['UEFA/SWED/C220', 'C2136', 'AFC/C3005', 'UEFA/C980', 'C1991']);
    for (const path of originals) expect(resolvePath(stock, path), path).toBeDefined();
  });
});

/** First-round ties of a built competition, as "A1 v B2": a group's letter and the place taken from it. */
function firstRound(model: Model, comp: number, groupStage: number, round: number): string[] {
  const idx = indexes(model);
  const letters = new Map(model.nodes.get(groupStage)!.children.map((id, g) => [id, String.fromCharCode(65 + g)]));
  return model.nodes.get(round)!.children.map((tie) => {
    const sides: string[] = [];
    for (const row of idx.advTo.get(tie) ?? []) {
      const from = toInt(row[0]);
      sides[toInt(row[3]) - 1] = letters.has(from) ? `${letters.get(from)}${row[1]}` : `${nodePath(model, from).slice(nodePath(model, comp).length + 1)}#${row[1]}`;
    }
    return sides.join(' v ');
  });
}

describe('from the options the Builder gives', () => {
  const db = loadStockDb();
  /**
   * Clubs for `places` places, from leagues that have that many: a pot may not have a place nobody comes into
   * (ENTRY.md §7). The Premier League has 20 clubs; the Championship, League One and League Two have 24 each.
   */
  const enter = (places: number): { league: number; clubs: number }[] => {
    if (places <= 20) return [{ league: 13, clubs: places }];
    return [14, 60, 61].slice(0, Math.ceil(places / 24)).map((league, i) => ({ league, clubs: Math.min(24, places - 24 * i) }));
  };

  const build = (through: GroupsThrough, groups: number, groupSize = 4, twoLegged: number[] = []): { model: Model; comp: number; stages: number[] } => {
    const model = cloneModel(stock);
    const spec = groupsKnockoutFromOptions({
      assetId: 9300, enter: enter(groups * groupSize), groups, groupSize, games: 1, season: SEASON.JUL, through, twoLegged,
    });
    return { model, ...addCompetition(model, resolvePath(model, 'UEFA/ENGL')!, spec) };
  };

  it('leaves the crossed bracket to the Swedish cup template, exactly as before', () => {
    const base = { assetId: 9300, enter: [{ league: 13, clubs: 16 }], groups: 4, groupSize: 4, games: 1, season: SEASON.JUL };
    const spec = groupsKnockoutFromOptions(base);
    expect(spec.kind).toBe('groupsKnockout');
    expect(groupsKnockoutFromOptions({ ...base, through: 'crossed' })).toEqual(spec);
    const { model, comp, stages } = build('crossed', 4);
    expect(firstRound(model, comp, stages[1]!, stages[2]!)).toEqual(['A1 v D2', 'A2 v D1', 'B1 v C2', 'B2 v C1']);
  });

  it('pairs neighbouring groups, whatever their number', () => {
    const four = build('paired', 4);
    expect(firstRound(four.model, four.comp, four.stages[1]!, four.stages[2]!)).toEqual(['A1 v B2', 'B1 v A2', 'C1 v D2', 'D1 v C2']);
    const two = build('paired', 2);
    expect(firstRound(two.model, two.comp, two.stages[1]!, two.stages[2]!)).toEqual(['A1 v B2', 'B1 v A2']);
    const eight = build('paired', 8, 3);
    expect(firstRound(eight.model, eight.comp, eight.stages[1]!, eight.stages[2]!)).toEqual([
      'A1 v B2', 'B1 v A2', 'C1 v D2', 'D1 v C2', 'E1 v F2', 'F1 v E2', 'G1 v H2', 'H1 v G2',
    ]);
    // The winners of ties 1 and 2 meet next, as in the stock original: the two clubs of a group can meet again in that round.
    expect(firstRound(eight.model, eight.comp, eight.stages[1]!, eight.stages[3]!)).toEqual(['S3/G1#1 v S3/G2#1', 'S3/G3#1 v S3/G4#1', 'S3/G5#1 v S3/G6#1', 'S3/G7#1 v S3/G8#1']);
  });

  it('draws every tie of the first round out of the two pots, and folds the bracket after it', () => {
    const { model, comp, stages } = build('draw', 8);
    expect(firstRound(model, comp, stages[1]!, stages[3]!)).toEqual(Array.from({ length: 8 }, () => 'S3/G1#0 v S3/G2#0'));
    expect(firstRound(model, comp, stages[1]!, stages[4]!)).toEqual(['S4/G1#1 v S4/G8#1', 'S4/G2#1 v S4/G7#1', 'S4/G3#1 v S4/G6#1', 'S4/G4#1 v S4/G5#1']);
    expect(model.nodes.get(stages[2]!)!.children.map((pot) => slotCount(model, pot))).toEqual([8, 8]);
  });

  it('gives the EURO its round of 16 and the World Cup its round of 32', () => {
    const euro = build('bestThirds', 6);
    expect(firstRound(euro.model, euro.comp, euro.stages[1]!, euro.stages[3]!)).toEqual([
      'A2 v C2', 'B1 v S3/G1#1', 'D1 v S3/G1#2', 'A1 v S3/G1#3', 'B2 v F1', 'F2 v E2', 'C1 v S3/G1#4', 'E1 v D2',
    ]);
    const world = build('bestThirds', 12);
    expect(world.stages.map((id) => world.model.nodes.get(id)!.short)).toEqual(['S1', 'S2', 'S3', 'S3B', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9']);
    expect(firstRound(world.model, world.comp, world.stages[1]!, world.stages[4]!)).toEqual([
      'A2 v B2', 'E1 v S3B/G1#4', 'F1 v C2', 'C1 v F2', 'I1 v S3B/G1#6', 'E2 v I2', 'A1 v S3B/G1#1', 'L1 v S3B/G1#8',
      'D1 v S3B/G1#3', 'G1 v S3B/G1#5', 'K2 v L2', 'H1 v J2', 'B1 v S3B/G1#2', 'J1 v H2', 'K1 v S3B/G1#7', 'D2 v G2',
    ]);
    // The stage of the best eight carries the World Cup's own key, pointing at the group stage.
    expect(settingsAll(world.model, world.model.nodes.get(world.stages[3]!)!.children[0]!, 'advance_2026_wc_third_place_setup')).toEqual([String(world.stages[1]!)]);
  });

  it('deals the one pot into the groups as the Swedish cup does, whatever way the clubs go on by', () => {
    for (const through of ['paired', 'draw'] as const) {
      const { model, stages } = build(through, 4);
      const pot = model.nodes.get(stages[0]!)!.children[0]!;
      const deal = model.nodes.get(stages[1]!)!.children.map((group) =>
        (indexes(model).advTo.get(group) ?? []).filter((row) => toInt(row[0]) === pot).map((row) => toInt(row[1])));
      expect(deal, through).toEqual([[1, 8, 12, 16], [2, 7, 11, 15], [3, 6, 10, 14], [4, 5, 9, 13]]);
    }
  });

  it('exports with no error in every way and size, with only the name left to add', () => {
    const cases: [GroupsThrough, number, number][] = [
      ['paired', 2, 4], ['paired', 4, 4], ['paired', 8, 3], ['draw', 2, 4], ['draw', 4, 4], ['draw', 8, 3], ['draw', 16, 3],
      ['bestThirds', 6, 4], ['bestThirds', 6, 3], ['bestThirds', 12, 4],
    ];
    for (const [through, groups, groupSize] of cases) {
      for (const twoLegged of [[], [1]]) {
        const what = `${through}, ${groups} groups of ${groupSize}${twoLegged.length > 0 ? ', semi-finals over two legs' : ''}`;
        const { model } = build(through, groups, groupSize, twoLegged);
        const result = prepareExport(model, { db, nameOverrides: { TrophyName_Abbr15_9300: 'Test' } });
        expect(result.issues.filter((i) => i.sev === 'error'), what).toEqual([]);
        expect(result.issues.filter((i) => i.sev === 'warn').map((i) => i.code), what).toEqual(['name.missing']);
        expect(result.files, what).not.toBeNull();
      }
    }
  });

  it('says so when the clubs do not fill the groups', () => {
    expect(() => groupsKnockoutFromOptions({
      assetId: 9300, enter: [{ league: 13, clubs: 20 }], groups: 6, groupSize: 4, games: 1, season: SEASON.JUL, through: 'bestThirds',
    })).toThrow(/6 groups of 4 hold 24 clubs, but 20 enter/);
  });

  describe('with any entry rows in place of whole leagues (ENTRY.md §5.2)', () => {
    // The Asian Champions League's own rows: four leagues with a cap for their country, then India's champions asked for twice.
    const rows = groupFill(stock, resolvePath(stock, 'AFC/C3005/S1/G1')!)!;
    const cup = (through: GroupsThrough, fill: readonly FillSpec[]): { model: Model; pot: number } => {
      const model = cloneModel(stock);
      const spec = groupsKnockoutFromOptions({ assetId: 9300, enter: [], fill, groups: 4, groupSize: 4, games: 2, season: SEASON.JUL, through });
      const made = addCompetition(model, resolvePath(model, 'AFC')!, spec);
      return { model, pot: model.nodes.get(made.stages[0]!)!.children[0]! };
    };
    const errors = (model: Model): string[] =>
      prepareExport(model, { db, nameOverrides: { TrophyName_Abbr15_9300: 'Test' } }).issues.filter((i) => i.sev === 'error').map((i) => `${i.code}: ${i.msg}`);

    it('writes the rows in their order into a pot as big as the groups, whatever way the clubs go on by', () => {
      expect(rows.map((r) => Object.keys(r).join('+'))).toEqual(['league+top+cap', 'league+top+cap', 'league+top+cap', 'league+top+cap', 'comp+places', 'comp+places']);
      for (const through of ['crossed', 'paired', 'draw'] as const) {
        const { model, pot } = cup(through, rows);
        expect(slotCount(model, pot), through).toBe(16);
        expect(groupFill(model, pot), through).toEqual(rows);
        // 4 + 4 + 4 + 2 clubs of the four leagues and India's top two: every place has a club.
        expect(errors(model), through).toEqual([]);
      }
    });

    it('leaves it to the validator to say that the rows do not fill the pot', () => {
      expect(errors(cup('crossed', rows.slice(0, 3)).model)).toEqual([
        'entry.empty: C9300/S1/G1 has 16 places and its fill tasks bring 12 clubs: 4 places have nobody when the season starts',
      ]);
      expect(errors(cup('draw', []).model)).toEqual(['entry.empty: C9300/S1/G1 has 16 places and no fill task: nobody comes into it when the season starts']);
    });

    it('refuses a row that cannot be written', () => {
      for (const through of ['crossed', 'paired'] as const) {
        expect(() => cup(through, [{ teams: [1, 2], firstSlot: 16 }]), through).toThrow(/2 named clubs from place 16 do not fit its 16 places/);
        expect(() => cup(through, [{ comp: 'AFC/C1', places: 1 }]), through).toThrow(/there is no competition at "AFC\/C1" to read a table from/);
      }
    });
  });
});

describe('what a spec is refused for', () => {
  const base = {
    assetId: 9300, entry: [{ type: 'setup' as const, groups: [{ slots: 16, fill: [{ league: 13 }] }] }],
    seats: [0, 1, 2, 3].map((g) => [0, 1, 2, 3].map((s): SlotSource => ({ stage: 0, group: 0, position: s * 4 + g + 1 }))),
    groupSize: 4, games: 1,
  };
  const round: GroupsRound = { rounds: [[{ day: 300, time: 1500, min: 1, max: 4 }]] };

  it('the wrong number of rounds, a third-place game where the original has none, a group of two', () => {
    expect(() => groupsCup({ ...base, through: 'draw', knockout: [round, round] })).toThrow(/4 groups send 8 clubs on, which makes 3 knockout rounds, but 2 are given/);
    expect(() => groupsCup({ ...base, through: 'paired', knockout: [round, round, round], thirdPlace: round })).toThrow(/only the format with 12 groups has a game for third place/);
    expect(() => groupsCup({ ...base, through: 'paired', groupSize: 2, knockout: [round, round, round] })).toThrow(/at least 3 clubs/);
    expect(() => groupsCup({ ...base, through: 'paired', knockout: [round, round, round], recordPlaces: 3 })).toThrow(/recordPlaces must be 0 to 2/);
  });
});
