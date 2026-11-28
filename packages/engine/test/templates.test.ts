/**
 * The templates rebuild real FC 27 competitions (CLAUDE.md §4.8, §6).
 *
 * Each test takes the stock files, removes one competition (or a league with its play-off),
 * builds it again from a template spec in the same place, and expects everything the files
 * say about it to be the same as in stock: objects, settings, slots, advancement, tasks,
 * fixture rows, objectives, last season's table. Fixture rows, objectives and last season's
 * clubs are read from stock, because they are data; where they go is the template's job.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, checkCompetitionSpec, cloneModel, planDrawCup, planSeededCup, removeNode, renumber, resolvePath, validate,
  type CompetitionSpec, type CupRoundSpec, type CupSpec, type GroupsKnockoutSpec, type LeagueSpec, type Model, type PlayoffSpec,
  type PreseasonSpec, type RelegationPlayoffSpec, type SplitLeagueSpec, type SuperCupSpec,
} from '../src/index.ts';
import { isCanonical, stockModel, unresolved } from './helpers.ts';
import { placeOf, signature, stockLastSeason, stockObjectives, stockRounds } from './templates-helpers.ts';

const stock = stockModel();

/** Remove the competitions at `paths` from a copy of stock and build them again, in the same places and the same order. */
function rebuild(paths: readonly string[], specs: readonly CompetitionSpec[]): Model {
  const places = paths.map((p) => placeOf(stock, p));
  const model = cloneModel(stock);
  // Last one first, so the earlier ones keep their place among their parent's children.
  for (const p of [...paths].reverse()) removeNode(model, resolvePath(model, p)!);
  specs.forEach((spec, i) => addCompetition(model, places[i]!.parent, spec, places[i]!.index));
  return model;
}

function expectSameAsStock(paths: readonly string[], specs: readonly CompetitionSpec[]): void {
  const model = rebuild(paths, specs);
  expect(signature(model, paths)).toEqual(signature(stock, paths));
  // And what was built is sound on its own terms: every id resolves and it renumbers into file order.
  expect(unresolved(model)).toEqual([]);
  renumber(model);
  expect(isCanonical(model)).toBe(true);
  expect(signature(model, paths)).toEqual(signature(stock, paths));
}

const PL_SORT = ['POINTS', 'GOALDIFF', 'GOALSFOR', 'H2HPOINTS', 'H2HGOALSFOR', 'H2HGOALSAWAY'];
const EFL_SORT = ['POINTS', 'GOALDIFF', 'GOALSFOR', 'H2HPOINTS'];

describe('league', () => {
  it('rebuilds the Premier League (C13)', () => {
    const spec: LeagueSpec = {
      kind: 'league', assetId: 13, teams: 20, games: 2,
      zones: { champion: [1], relegation: [18, 19, 20] },
      sort: PL_SORT, relegatesTo: 14, recordPlaces: 9, yearReal: 2026,
      rounds: stockRounds(stock, 'UEFA/ENGL/C13/S1'),
      objectives: stockObjectives(stock, 'UEFA/ENGL/C13/S1/G1'),
      lastSeason: stockLastSeason(stock, 'UEFA/ENGL/C13'),
      settings: {
        stage: [['info_prize_money', 179615623], ['info_prize_money_drop', 2]],
        group: [['info_override_slot_labels', 1], ['info_uecl_cup_slot', 1]],
      },
    };
    expectSameAsStock(['UEFA/ENGL/C13'], [spec]);
  });
});

/** The EFL Championship without its play-off: the play-off template adds the link and the advancement. */
const championship = (): LeagueSpec => ({
  kind: 'league', assetId: 14, teams: 24, games: 2,
  zones: { champion: [1], promotion: [1, 2], promotionPlayoff: [3, 4, 5, 6, 7, 8], relegation: [22, 23, 24] },
  sort: EFL_SORT, promotesTo: 13, relegatesTo: 60, yearReal: 2026,
  rounds: stockRounds(stock, 'UEFA/ENGL/C14/S1'),
  objectives: stockObjectives(stock, 'UEFA/ENGL/C14/S1/G1'),
  settings: {
    comp: [['info_prize_money_promo', 122360022], ['schedule_internationaldependency', 'NONE']],
    stage: [['info_prize_money', 8400000], ['info_prize_money_drop', 0]],
  },
});

describe('league with a play-off competition', () => {
  it('rebuilds the EFL Championship and its six-club play-off (C14 + C414)', () => {
    const playoff: PlayoffSpec = {
      kind: 'playoff', assetId: 414, table: 'UEFA/ENGL/C14/S1/G1', format: 'eliminator', first: 3, promotesTo: 13,
      schedule: {
        eliminator: { stage: stockRounds(stock, 'UEFA/ENGL/C414/S3') },
        semi: { stage: stockRounds(stock, 'UEFA/ENGL/C414/S4') },
        final: { ties: [stockRounds(stock, 'UEFA/ENGL/C414/S5/G1')] },
      },
      settings: {
        comp: [['info_prize_money_promo', 102000000], ['match_matchimportance', 100]],
        eliminator: [['rule_allowadditionalsub', 'on']],
        semi: [['rule_allowadditionalsub', 'on']],
        final: [['rule_allowadditionalsub', 'on']],
      },
    };
    expectSameAsStock(['UEFA/ENGL/C14', 'UEFA/ENGL/C414'], [championship(), playoff]);
  });

  it('rebuilds EFL League One and its four-club play-off (C60 + C360)', () => {
    const league: LeagueSpec = {
      kind: 'league', assetId: 60, teams: 24, games: 2,
      zones: { champion: [1], promotion: [1, 2], promotionPlayoff: [3, 4, 5, 6], relegation: [21, 22, 23, 24] },
      sort: EFL_SORT, promotesTo: 14, relegatesTo: 61, yearReal: 2026,
      rounds: stockRounds(stock, 'UEFA/ENGL/C60/S1'),
      objectives: stockObjectives(stock, 'UEFA/ENGL/C60/S1/G1'),
      settings: {
        comp: [['schedule_internationaldependency', 'NONE'], ['info_prize_money_promo', 8400000]],
        stage: [['info_prize_money', 1643095], ['info_prize_money_drop', 0]],
      },
    };
    const playoff: PlayoffSpec = {
      kind: 'playoff', assetId: 360, table: 'UEFA/ENGL/C60/S1/G1', format: 'semis', first: 3, promotesTo: 14,
      schedule: {
        semi: { ties: [stockRounds(stock, 'UEFA/ENGL/C360/S3/G1'), stockRounds(stock, 'UEFA/ENGL/C360/S3/G2')] },
        final: { stage: stockRounds(stock, 'UEFA/ENGL/C360/S4') },
      },
      settings: {
        comp: [['match_matchimportance', 100], ['info_prize_money_promo', 8400000], ['schedule_internationaldependency', 'NONE']],
        semi: [['rule_allowadditionalsub', 'on']],
        final: [['rule_allowadditionalsub', 'on']],
      },
    };
    expectSameAsStock(['UEFA/ENGL/C60', 'UEFA/ENGL/C360'], [league, playoff]);
  });
});

describe('split league', () => {
  it('rebuilds the Scottish Premiership (C50)', () => {
    const spec: SplitLeagueSpec = {
      kind: 'splitLeague', assetId: 50, teams: 12, games: 3, top: 6, secondGames: 1,
      carry: { points: 'stage', standings: 'tables' },
      first: { zones: { relegationPlayoff: [12] }, labels: false },
      upper: {
        zones: { champion: [1] },
        objectives: stockObjectives(stock, 'UEFA/SCOT/C50/S2/G1'),
        settings: [['info_prize_money', 3890077], ['info_prize_money_drop', 11], ['info_override_slot_labels', 1]],
      },
      lower: {
        objectives: stockObjectives(stock, 'UEFA/SCOT/C50/S2/G2'),
        settings: [['info_prize_money', 1669447], ['info_prize_money_drop', 5]],
      },
      recordPlaces: 6, yearReal: 2026,
      rounds: stockRounds(stock, 'UEFA/SCOT/C50/S1'),
      secondRounds: stockRounds(stock, 'UEFA/SCOT/C50/S2'),
      lastSeason: stockLastSeason(stock, 'UEFA/SCOT/C50'),
      settings: { comp: [['rule_numyellowstored', 6]] },
    };
    expectSameAsStock(['UEFA/SCOT/C50'], [spec]);
  });
});

/** Everything about a knockout round that is data in stock: its dates, and the objectives of its first tie. */
const koRound = (stage: string, more: Partial<CupRoundSpec> = {}): CupRoundSpec => ({
  schedule: { stage: stockRounds(stock, stage) },
  objectives: stockObjectives(stock, `${stage}/G1`),
  ...more,
});

describe('cup with a draw before every round', () => {
  const FA = 'UEFA/ENGL/C201';
  const faCup = (): CupSpec => ({
    kind: 'cup', assetId: 201, pairing: 'draw', fill: 'FillFromLeagueInOrder',
    rounds: [
      koRound(`${FA}/S3`, { enter: [{ league: 61, clubs: 24 }], settings: [['info_prize_money', 26409], ['info_prize_money_drop', 100]] }),
      koRound(`${FA}/S5`, { enter: [{ league: 60, clubs: 24 }], settings: [['info_prize_money', 39680], ['info_prize_money_drop', 100]] }),
      koRound(`${FA}/S7`, {
        enter: [{ league: 14, clubs: 24 }, { league: 13, clubs: 20 }],
        settings: [['info_prize_money', 95708], ['info_prize_money_drop', 100]],
      }),
      koRound(`${FA}/S9`, { settings: [['info_prize_money', 142978], ['info_prize_money_drop', 100]] }),
      koRound(`${FA}/S11`, { settings: [['info_prize_money', 210095], ['info_prize_money_drop', 100], ['rule_allowadditionalsub', 'on']] }),
      // Stock calls its quarter-finals "Round 6".
      koRound(`${FA}/S13`, { name: 'FCE_Round_6', settings: [['info_prize_money', 420191], ['info_prize_money_drop', 100], ['rule_allowadditionalsub', 'on']] }),
      koRound(`${FA}/S15`, {
        settings: [['info_prize_money', 1050451], ['info_prize_money_drop', 50], ['match_stadium', 155], ['rule_allowadditionalsub', 'on']],
      }),
      koRound(`${FA}/S16`, {
        settings: [['info_prize_money', 2100889], ['info_prize_money_drop', 50], ['match_canusefancards', 'on'], ['rule_allowadditionalsub', 'on']],
      }),
    ],
    recordPlaces: 2,
    lastSeason: stockLastSeason(stock, FA),
  });

  it('rebuilds the FA Cup (C201): 16 stages, 99 groups, 302 lines of advancement', () => {
    expectSameAsStock([FA], [faCup()]);
  });

  it('works out ties and byes from who enters where', () => {
    expect(planDrawCup(faCup())).toEqual([
      { pool: 24, enter: 24, ties: 8, byes: 8 },
      { pool: 40, enter: 24, ties: 20, byes: 0 },
      { pool: 64, enter: 44, ties: 32, byes: 0 },
      { pool: 32, enter: 0, ties: 16, byes: 0 },
      { pool: 16, enter: 0, ties: 8, byes: 0 },
      { pool: 8, enter: 0, ties: 4, byes: 0 },
      { pool: 4, enter: 0, ties: 2, byes: 0 },
      { pool: 2, enter: 0, ties: 1, byes: 0 },
    ]);
    // The Carabao Cup's numbers: 24, then 48, 11 and 9 more clubs. Stock has 2, 35, 23 and 16 ties there.
    const entering = (clubs: number): CupRoundSpec => ({ enter: clubs > 0 ? [{ league: 1, clubs }] : [], schedule: { stage: [] } });
    const carabao = planDrawCup({ rounds: [24, 48, 11, 9, 0, 0, 0, 0].map(entering) });
    expect(carabao.map((r) => r.ties)).toEqual([2, 35, 23, 16, 8, 4, 2, 1]);
    expect(carabao[0]).toMatchObject({ pool: 24, byes: 20 });
  });

  it('says what is wrong when the numbers cannot work', () => {
    const entering = (clubs: number): CupRoundSpec => ({ enter: clubs > 0 ? [{ league: 1, clubs }] : [], schedule: { stage: [] } });
    const plan = (clubs: number[]) => () => planDrawCup({ rounds: clubs.map(entering) });
    expect(plan([8])).toThrow(/at least two rounds/);
    expect(plan([4, 2])).toThrow(/no club can join at the final/);
    expect(plan([0, 0])).toThrow(/nobody enters the first round/);
    // Round 2 is the semi-finals (4 clubs): 4 new clubs leave no room for anyone from round 1.
    expect(plan([8, 4, 0])).toThrow(/round 2 takes 4 new clubs and has room for 4/);
    // Semi-finals need 4 from the first round: 3 are too few, 9 too many.
    expect(plan([3, 0, 0])).toThrow(/it needs 5 to 8 clubs/);
    expect(plan([9, 0, 0])).toThrow(/it needs 5 to 8 clubs/);
    expect(plan([6, 0, 0])()).toEqual([
      { pool: 6, enter: 6, ties: 2, byes: 2 }, { pool: 4, enter: 0, ties: 2, byes: 0 }, { pool: 2, enter: 0, ties: 1, byes: 0 },
    ]);
  });
});

describe('seeded cup', () => {
  const SC = 'UEFA/SCOT/C219';

  it('rebuilds the Scottish Cup (C219): four ties for places 5 to 12, places 1 to 4 wait in the quarter-finals', () => {
    const spec: CupSpec = {
      kind: 'cup', assetId: 219, pairing: 'seeded', fill: 'FillFromLeague',
      rounds: [
        koRound(`${SC}/S2`, { enter: [{ league: 50, clubs: 12 }], settings: [['rule_allowadditionalsub', 'on'], ['info_prize_money', 46511], ['info_prize_money_drop', 0]] }),
        koRound(`${SC}/S3`, { settings: [['rule_allowadditionalsub', 'on'], ['info_prize_money', 93012], ['info_prize_money_drop', 0]] }),
        koRound(`${SC}/S4`, { settings: [['rule_allowadditionalsub', 'on'], ['info_prize_money', 116251], ['info_prize_money_drop', 0]] }),
        koRound(`${SC}/S5`, { settings: [['info_prize_money', 348741], ['info_prize_money_drop', 50], ['rule_allowadditionalsub', 'on']] }),
      ],
      recordPlaces: 2,
      lastSeason: stockLastSeason(stock, SC),
      names: { setup: 'Setup Stage' },
      settings: { comp: [['rule_numsubsbench', 5]] },
    };
    expectSameAsStock([SC], [spec]);
  });

  /** Only the shape: objects, slots and who meets whom. Used for cups whose settings are not spelled out here. */
  const shape = (model: Model, path: string) => {
    const { objects, standings, advancement } = signature(model, [path]);
    return { objects, standings, advancement };
  };
  const seeded = (path: string, assetId: number, league: number, clubs: number, stages: string[], setup: string, fill: CupSpec['fill']): CupSpec => ({
    kind: 'cup', assetId, pairing: 'seeded', fill,
    rounds: stages.map((s, i) => ({ schedule: { stage: stockRounds(stock, `${path}/${s}`) }, ...(i === 0 ? { enter: [{ league, clubs }] } : {}) })),
    names: { setup },
  });

  it('pairs 18, 16 and 12 clubs the way the Dutch, Belgian and Austrian cups do', () => {
    const cases: [string, CupSpec][] = [
      ['UEFA/NETH/C314', seeded('UEFA/NETH/C314', 314, 10, 18, ['S2', 'S3', 'S4', 'S5', 'S6'], 'FCE_Setup_Stage', 'FillFromLeague')],
      ['UEFA/BELG/C213', seeded('UEFA/BELG/C213', 213, 4, 16, ['S2', 'S3', 'S4', 'S5'], 'Setup Stage', 'FillFromLeague')],
      ['UEFA/AUST/C212', seeded('UEFA/AUST/C212', 212, 80, 12, ['S2', 'S3', 'S4', 'S5'], 'FCE_Setup_Stage', 'FillFromLeagueInOrder')],
    ];
    for (const [path, spec] of cases) {
      const model = rebuild([path], [spec]);
      expect(shape(model, path), path).toEqual(shape(stock, path));
    }
  });

  it('knows how many rounds a number of clubs makes', () => {
    expect(planSeededCup(12)).toEqual({ clubs: 12, firstRoundTies: 4, bracket: 8, rounds: 4 });
    expect(planSeededCup(16)).toEqual({ clubs: 16, firstRoundTies: 0, bracket: 16, rounds: 4 });
    expect(planSeededCup(18)).toEqual({ clubs: 18, firstRoundTies: 2, bracket: 16, rounds: 5 });
    expect(planSeededCup(2)).toEqual({ clubs: 2, firstRoundTies: 0, bracket: 2, rounds: 1 });
    expect(() => planSeededCup(1)).toThrow(/at least 2 clubs/);
  });
});

describe('groups, then a knockout', () => {
  it('rebuilds the Swedish cup (C220): 16 clubs dealt into four groups, top two cross over', () => {
    const SW = 'UEFA/SWED/C220';
    const event: [string, number] = ['advance_random_draw_event', 1];
    const spec: GroupsKnockoutSpec = {
      kind: 'groupsKnockout', assetId: 220, enter: [{ league: 56, clubs: 16 }], fill: 'FillFromLeague',
      groups: 4, groupSize: 4, games: 1,
      sort: ['POINTS', 'GOALDIFF', 'GOALSFOR', 'H2HPOINTS', 'H2HGOALDIFF', 'H2HGOALSFOR', 'PREVRANK'],
      groupStage: {
        rounds: stockRounds(stock, `${SW}/S2`),
        objectives: stockObjectives(stock, `${SW}/S2/G1`),
        settings: [['info_prize_money', 7560], ['info_prize_money_drop', 0], event, ['info_label_slot_adv_group', 1], ['info_label_slot_adv_group', 2]],
      },
      knockout: [
        koRound(`${SW}/S3`, { tieName: 'FCE_Quarter_Finals', settings: [['info_prize_money', 52670], ['info_prize_money_drop', 0], event] }),
        koRound(`${SW}/S4`, { tieName: 'FCE_Semi_Finals', settings: [['info_prize_money', 84210], ['info_prize_money_drop', 0], event] }),
        koRound(`${SW}/S5`, { tieName: 'FCE_Final', settings: [['info_prize_money', 211301], ['info_prize_money_drop', 66], event] }),
      ],
      recordPlaces: 2,
      lastSeason: stockLastSeason(stock, SW),
    };
    expectSameAsStock([SW], [spec]);
  });
});

describe('super cup', () => {
  it('rebuilds the FA Community Shield (C228): the FA Cup winner v the league champion', () => {
    const spec: SuperCupSpec = {
      kind: 'superCup', assetId: 228,
      from: [{ comp: 'UEFA/ENGL/C201', places: 1 }, { comp: 'UEFA/ENGL/C13', places: 1 }],
      schedule: { stage: stockRounds(stock, 'UEFA/ENGL/C228/S1') },
      objectives: stockObjectives(stock, 'UEFA/ENGL/C228/S1/G1'),
      settings: {
        comp: [['match_endruleko1leg', 'PENS'], ['match_celebrationlevel', 'LOW'], ['match_canusefancards', 'on']],
        stage: [['match_canusefancards', 'on'], ['rule_numsubsmatch', 6], ['rule_numsubmatchinterruptions', 6]],
      },
    };
    expectSameAsStock(['UEFA/ENGL/C228'], [spec]);
  });
});

describe('pre-season tournament', () => {
  it('rebuilds C90010: a level-6 object with its one group straight under it', () => {
    const spec: PreseasonSpec = {
      kind: 'preseason', code: 90010, refLeagues: [2221], inviteDay: 48, teams: 8, limitedGames: 3,
      seasonStartMonth: 'JAN', women: true,
      sort: ['POINTS', 'H2HPOINTS', 'H2HGOALDIFF', 'H2HGOALSFOR', 'GOALDIFF', 'GOALSFOR', 'WINS'],
      rounds: stockRounds(stock, 'CCAF/C90010/G1'),
    };
    expectSameAsStock(['CCAF/C90010'], [spec]);
  });
});

describe('relegation play-off', () => {
  it('rebuilds the German one (C21): 16th of the Bundesliga v 3rd of the 2. Bundesliga over two legs', () => {
    const paths = ['UEFA/GERM/C21'];
    const spec: RelegationPlayoffSpec = {
      kind: 'relegationPlayoff', assetId: 21,
      upper: { table: 'UEFA/GERM/C19/S1/G1', place: 16 },
      lower: { table: 'UEFA/GERM/C20/S1/G1', place: 3 },
      promotesTo: 19, relegatesTo: 20,
      schedule: { stage: stockRounds(stock, 'UEFA/GERM/C21/S3') },
      settings: {
        comp: [['info_prize_money_promo', 29000000], ['match_matchimportance', 100], ['match_celebrationlevel', 'LOW']],
        stage: [['rule_allowadditionalsub', 'on']],
      },
    };
    const model = rebuild(paths, [spec]);
    const got = signature(model, paths);
    const want = signature(stock, paths);
    // Stock has a third league pointing at this play-off: the 3. Liga (C2076) names both this one and its
    // own (C22), although it has no club in this one. Why is not known. The template links the two leagues
    // that play in the tie, so that one row is the only difference.
    const liga3 = '@UEFA/GERM/C2076,schedule_forcecomp,@UEFA/GERM/C21';
    expect(want.pointers).toContain(liga3);
    expect({ ...got, pointers: [...got.pointers, liga3].sort() }).toEqual(want);
  });
});

describe('the comparison itself', () => {
  it('notices rows that are missing', () => {
    const spec: SuperCupSpec = {
      kind: 'superCup', assetId: 228,
      from: [{ comp: 'UEFA/ENGL/C201', places: 1 }, { comp: 'UEFA/ENGL/C13', places: 1 }],
      schedule: { stage: stockRounds(stock, 'UEFA/ENGL/C228/S1') },
    };
    const model = rebuild(['UEFA/ENGL/C228'], [spec]);
    const got = signature(model, ['UEFA/ENGL/C228']);
    const want = signature(stock, ['UEFA/ENGL/C228']);
    // Without its extra rules the rebuilt Shield has the stock shape but fewer settings rows.
    expect(got.objects).toEqual(want.objects);
    expect(got.tasks).toEqual(want.tasks);
    expect(got.settings).not.toEqual(want.settings);
  });
});

describe('every template', () => {
  it('checks a spec without changing the model', () => {
    const model = cloneModel(stock);
    const before = model.nodes.size;
    const england = resolvePath(model, 'UEFA/ENGL')!;
    expect(() => checkCompetitionSpec(model, england, { ...championship(), assetId: 9990 })).not.toThrow();
    expect(() => checkCompetitionSpec(model, england, championship())).toThrow(/asset id 14 is already used/);
    expect(model.nodes.size).toBe(before);
    expect(validate(model)).toEqual(validate(stock));
  });
});
