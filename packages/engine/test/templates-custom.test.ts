/**
 * A competition spelled out stage by stage (`kind: 'custom'`), and the Apertura/Clausura
 * format written in it (CLAUDE.md §4.8, §6).
 *
 * Like the other templates it is checked against stock: a competition is taken out, built
 * again from a spec and every row compared. Liga MX's two tournaments are built from the
 * format's own options, with only stock's dates, last season's champion and one stock name
 * put in by hand; Argentina's two, the Premier League and the Community Shield are spelled
 * out here, so the stage kinds, both kinds of fill and a setting that points at a stage
 * are all covered by a real competition.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, checkCompetitionSpec, cloneModel, customSituation, fixtureSpan, HALF_SEASON, HALF_SEASON_CLUBS, HALF_SEASON_SORT,
  halfSeasonFromOptions, indexes, prepareExport, removeNode, resolvePath, setting, slotCount, toInt, validate, WEEKDAY,
  type CustomGroupSpec, type CustomSettingRow, type CustomSpec, type CustomStageSpec, type Half, type HalfSeasonFinals, type Model,
  type Objective, type Round, type SlotSource,
} from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';
import { expectRebuilt, stockLastSeason, stockNamedClubs, stockObjectives, stockRounds } from './templates-helpers.ts';

const stock = stockModel();

/** A spec that can be changed in place: the tests put stock's own dates into a generated one. */
interface Editable {
  lastSeason?: number[];
  stages: { name?: string; rounds?: Round[]; groups: { rounds?: Round[] }[] }[];
}

describe('Apertura and Clausura, from the format options', () => {
  /** Liga MX as the format makes it, with what is data in stock put in: dates, last season's champion. */
  const ligaMx = (half: Half): CustomSpec => {
    const comp = half === 'APERTURA' ? 'CCAF/MEXI/C85' : 'CCAF/MEXI/C84';
    const spec = structuredClone(halfSeasonFromOptions({
      assetId: half === 'APERTURA' ? 85 : 84, half, leagueId: 341, teams: 18, games: 1, finals: 'playIn', twoLegged: true,
      season: HALF_SEASON.JUL[half], yearReal: 2026,
    }));
    const edit = spec as unknown as Editable;
    edit.stages.forEach((stage, s) => { stage.rounds = stockRounds(stock, `${comp}/S${s + 1}`); });
    // Stock writes the final's two dates on its tie, not on the stage.
    delete edit.stages[5]!.rounds;
    edit.stages[5]!.groups[0]!.rounds = stockRounds(stock, `${comp}/S6/G1`);
    edit.lastSeason = stockLastSeason(stock, comp);
    // Stock gives the Clausura's semi-finals the name of the Apertura/Clausura finals.
    if (half === 'CLAUSURA') edit.stages[4]!.name = 'FCE_Apertura_Clausura_Finals';
    return spec;
  };

  it('rebuilds the Liga MX Apertura (C85): table, play-in, eighth seed, quarter-finals, semi-finals, final', () => {
    expectRebuilt(stock, ['CCAF/MEXI/C85'], [ligaMx('APERTURA')]);
  });

  it('rebuilds the Liga MX Clausura (C84)', () => {
    expectRebuilt(stock, ['CCAF/MEXI/C84'], [ligaMx('CLAUSURA')]);
  });

  it('rebuilds both in one go, as the Builder adds them', () => {
    expectRebuilt(stock, ['CCAF/MEXI/C85', 'CCAF/MEXI/C84'], [ligaMx('APERTURA'), ligaMx('CLAUSURA')]);
  });

  it('gives only the Apertura the league id as a second asset_id', () => {
    const rows = (half: Half): (readonly [string, string | number])[] =>
      [...(halfSeasonFromOptions({ assetId: 9100, half, leagueId: 341, teams: 18, games: 1, finals: 'top8', twoLegged: false, season: HALF_SEASON.JUL[half], yearReal: 2026 }).settings?.comp ?? [])];
    expect(rows('APERTURA')).toEqual([['asset_id', 341], ['league_type', 'APERTURA'], ['schedule_internationaldependency', 'NONE'], ['rule_numyellowstored', 3]]);
    expect(rows('CLAUSURA')).toEqual([['league_type', 'CLAUSURA'], ['schedule_internationaldependency', 'NONE'], ['rule_numyellowstored', 3]]);
  });

  it('pairs the smaller brackets the way the Liga MX bracket folds', () => {
    const pairs = (finals: HalfSeasonFinals): string[][] =>
      halfSeasonFromOptions({ assetId: 9100, half: 'APERTURA', leagueId: 341, teams: 18, games: 1, finals, twoLegged: false, season: HALF_SEASON.JUL.APERTURA, yearReal: 2026 })
        .stages.slice(1).map((stage) => stage.groups.map((tie) => (tie.from ?? []).map((s) => (s!.stage === 0 ? `${s!.position}` : `w${s!.stage}.${s!.group + 1}`)).join(' v ')));
    expect(pairs('top8')).toEqual([['1 v 8', '4 v 5', '2 v 7', '3 v 6'], ['w1.1 v w1.2', 'w1.3 v w1.4'], ['w2.1 v w2.2']]);
    expect(pairs('top4')).toEqual([['1 v 4', '2 v 3'], ['w1.1 v w1.2']]);
    expect(pairs('top2')).toEqual([['1 v 2']]);
  });

  it('dates the title rounds back from the last Sunday, and the table before them', () => {
    const spec = halfSeasonFromOptions({ assetId: 9100, half: 'APERTURA', leagueId: 341, teams: 18, games: 1, finals: 'playIn', twoLegged: true, season: HALF_SEASON.JUL.APERTURA, yearReal: 2026 });
    const days = spec.stages.map((stage) => (stage.rounds ?? []).map((round) => round[0]!.day));
    // Liga MX's own final phase: quarter-finals 340 and 343, semi-finals 347 and 350, final 354 and 357.
    expect(days.slice(3)).toEqual([[340, 343], [347, 350], [354, 357]]);
    expect(days[2]).toEqual([336]);
    expect(days[1]).toEqual([333]);
    // 17 rounds on Saturdays from the first day of the window, the last one before the play-in.
    expect(days[0]).toHaveLength(17);
    expect(days[0]!.every((d) => d % 7 === WEEKDAY.SAT)).toBe(true);
    expect(days[0]![0]).toBe(202);
    expect(days[0]![16]).toBe(328);
  });

  it('says so when the table is too small or the dates do not fit', () => {
    const base = { assetId: 9100, half: 'APERTURA' as const, leagueId: 341, games: 1, twoLegged: true, season: HALF_SEASON.JUL.APERTURA, yearReal: 2026 };
    expect(() => halfSeasonFromOptions({ ...base, teams: 8, finals: 'playIn' })).toThrow(/10 clubs play for the title, but the table has 8/);
    expect(() => halfSeasonFromOptions({ ...base, teams: 20, games: 4, finals: 'playIn' })).toThrow(/76 rounds do not fit/);
  });

  it('exports cleanly in every format, for both tournaments and both kinds of year', () => {
    const db = loadStockDb();
    const formats = Object.keys(HALF_SEASON_CLUBS) as HalfSeasonFinals[];
    for (const start of ['JUL', 'JAN'] as const) {
      for (const finals of formats) {
        for (const twoLegged of [true, false]) {
          // In Mexico's place: the league (341) must be one that has no competition of its own (see the next test).
          const model = cloneModel(stock);
          for (const path of ['CCAF/MEXI/C84', 'CCAF/MEXI/C85']) removeNode(model, resolvePath(model, path)!);
          const mexico = resolvePath(model, 'CCAF/MEXI')!;
          const made = (['APERTURA', 'CLAUSURA'] as const).map((half, i) => addCompetition(model, mexico, halfSeasonFromOptions({
            assetId: 9100 + i, half, leagueId: 341, teams: 18, games: 1, finals, twoLegged, season: HALF_SEASON[start][half], yearReal: 2026,
          })));
          const what = `${start} ${finals} ${twoLegged ? 'two legs' : 'one game'}`;
          const result = prepareExport(model, { db, nameOverrides: { TrophyName_Abbr15_9100: 'Test Apertura', TrophyName_Abbr15_9101: 'Test Clausura' } });
          expect(result.errors, what).toBe(0);
          // The only thing left to say: the two names are not in the game yet.
          expect(result.issues.filter((i) => i.sev === 'warn').map((i) => i.code), what).toEqual(['name.missing', 'name.missing']);
          expect(result.files, what).not.toBeNull();
          // Each tournament stays inside its own window, and the Apertura is over before the Clausura starts.
          const spans = made.map((m) => fixtureSpan(model, m.comp)!);
          expect(spans[0]!.firstDay, what).toBeGreaterThanOrEqual(HALF_SEASON[start].APERTURA.firstDay);
          expect(spans[0]!.lastDay, what).toBeLessThanOrEqual(HALF_SEASON[start].APERTURA.lastDay);
          expect(spans[1]!.firstDay, what).toBeGreaterThan(spans[0]!.lastDay);
          expect(spans[1]!.lastDay, what).toBeLessThanOrEqual(HALF_SEASON[start].CLAUSURA.lastDay);
        }
      }
    }
  });
});

describe('the league behind an Apertura and Clausura', () => {
  it('cannot be a league that already has a competition of its own', () => {
    // The Apertura carries the league's id as an asset id, and an asset id names one competition.
    const model = cloneModel(stock);
    const scotland = resolvePath(model, 'UEFA/SCOT')!;
    const spec = halfSeasonFromOptions({ assetId: 9100, half: 'APERTURA', leagueId: 50, teams: 12, games: 1, finals: 'top4', twoLegged: false, season: HALF_SEASON.JUL.APERTURA, yearReal: 2026 });
    expect(() => checkCompetitionSpec(model, scotland, spec)).toThrow(/asset id 50 is already used/);
    const clausura = halfSeasonFromOptions({ assetId: 9101, half: 'CLAUSURA', leagueId: 50, teams: 12, games: 1, finals: 'top4', twoLegged: false, season: HALF_SEASON.JUL.CLAUSURA, yearReal: 2026 });
    expect(() => checkCompetitionSpec(model, scotland, clausura)).not.toThrow();
  });
});

const QUARTER: Objective[] = [{ type: 'REACH_QUARTER_FINALS', position: 0 }];
const SEMI: Objective[] = [{ type: 'REACH_SEMI_FINALS', position: 0 }];
const FINAL: Objective[] = [{ type: 'CHAMPION', position: 1 }, { type: 'REACH_FINALS', position: 0 }];

describe('a competition spelled out stage by stage', () => {
  /** Argentina's tournaments: two zones of named clubs, the top eight of each cross over into a round of 16. */
  const argentina = (half: Half): CustomSpec => {
    const [asset, word] = half === 'APERTURA' ? [152, 'Apertura'] as const : [153, 'Clausura'] as const;
    const comp = `CNBL/ARGE/C${asset}`;
    const labels: CustomSettingRow[] = Array.from({ length: 8 }, (_, i): CustomSettingRow => ['info_label_slot_adv_group', i + 1]);
    const zone = (g: number): CustomGroupSpec => ({
      name: `FCE_Zone_${'AB'[g]}`, slots: 15, fill: [{ teams: stockNamedClubs(stock, `${comp}/S1/G${g + 1}`) }], settings: labels,
    });
    const A = (position: number): SlotSource => ({ stage: 0, group: 0, position });
    const B = (position: number): SlotSource => ({ stage: 0, group: 1, position });
    const winners = (stage: number, ties: number): [SlotSource, SlotSource][] =>
      Array.from({ length: ties }, (_, i) => [{ stage, group: 2 * i, position: 1 }, { stage, group: 2 * i + 1, position: 1 }]);
    const pens: CustomSettingRow = ['match_endruleko1leg', 'PENS'];
    const stages: CustomStageSpec[] = [
      { type: 'league', name: `FCE_${word}`, sort: HALF_SEASON_SORT, yearReal: 0, rounds: stockRounds(stock, `${comp}/S1`), groups: [zone(0), zone(1)] },
      {
        type: 'knockout', name: `FCE_${word}_Round_of_16`, rounds: stockRounds(stock, `${comp}/S2`),
        // The value of standings_checkrank is the first stage's id: it is filled in when the competition is built.
        settings: [['standings_checkrank', { stage: 0 }], pens],
        groups: [[A(1), B(8)], [B(4), A(5)], [B(2), A(7)], [A(3), B(6)], [B(1), A(8)], [A(4), B(5)], [A(2), B(7)], [B(3), A(6)]]
          .map((from) => ({ from, objectives: [{ type: 'REACH_PLAYOFFS', position: 0 }] })),
      },
      {
        type: 'knockout', name: `FCE_${word}_Quarter_Finals`, rounds: stockRounds(stock, `${comp}/S3`), settings: [pens],
        groups: winners(1, 4).map((from) => ({ from, objectives: QUARTER })),
      },
      {
        type: 'knockout', name: `FCE_${word}_Semi_Finals`, settings: [pens],
        groups: winners(2, 2).map((from, i) => ({
          from, objectives: SEMI, rounds: stockRounds(stock, `${comp}/S4/G${i + 1}`),
          // Stock names the Clausura's second semi-final "Group B".
          ...(half === 'CLAUSURA' && i === 1 ? { name: 'FCE_Group_B' } : {}),
        })),
      },
      {
        type: 'knockout', name: `FCE_${word}_Finals`, settings: [['match_endruleko1leg', 'ET'], pens, ['rule_allowadditionalsub', 'on']],
        // The final's date is on the tie in the Apertura and on the stage in the Clausura.
        ...(half === 'CLAUSURA' ? { rounds: stockRounds(stock, `${comp}/S5`) } : {}),
        groups: [{
          from: winners(3, 1)[0]!, zones: { champion: [1] }, objectives: FINAL,
          ...(half === 'APERTURA' ? { rounds: stockRounds(stock, `${comp}/S5/G1`) } : {}),
        }],
      },
    ];
    return {
      kind: 'custom', assetId: asset, compType: 'LEAGUE', leagueId: 353,
      // Stock clears the league's statistics before the Apertura only.
      ...(half === 'CLAUSURA' ? { keepStats: true } : {}),
      record: { stage: 4, group: 0, places: 1 }, lastSeason: stockLastSeason(stock, comp), stages,
      settings: {
        comp: [...(half === 'APERTURA' ? [['asset_id', 353] as const] : []), ['league_type', half], ['schedule_internationaldependency', 'NONE'], ['rule_numyellowstored', 3]],
      },
    };
  };

  it('rebuilds Argentina\'s Apertura (C152): two zones of named clubs and a crossed round of 16', () => {
    expectRebuilt(stock, ['CNBL/ARGE/C152'], [argentina('APERTURA')]);
  });

  it('rebuilds Argentina\'s Clausura (C153), which keeps the league statistics going', () => {
    expectRebuilt(stock, ['CNBL/ARGE/C153'], [argentina('CLAUSURA')]);
  });

  it('rebuilds the Premier League (C13) as one league stage', () => {
    const spec: CustomSpec = {
      kind: 'custom', assetId: 13, compType: 'LEAGUE', leagueId: 13, relegatesTo: 14,
      record: { stage: 0, group: 0, places: 9 }, lastSeason: stockLastSeason(stock, 'UEFA/ENGL/C13'),
      stages: [{
        type: 'league', sort: ['POINTS', 'GOALDIFF', 'GOALSFOR', 'H2HPOINTS', 'H2HGOALSFOR', 'H2HGOALSAWAY'], yearReal: 2026,
        rounds: stockRounds(stock, 'UEFA/ENGL/C13/S1'),
        settings: [['info_prize_money', 179615623], ['info_prize_money_drop', 2]],
        groups: [{
          slots: 20, games: 2, zones: { champion: [1], relegation: [18, 19, 20] }, fill: [{ league: 13 }],
          objectives: stockObjectives(stock, 'UEFA/ENGL/C13/S1/G1'),
          settings: [['info_override_slot_labels', 1], ['info_uecl_cup_slot', 1]],
        }],
      }],
    };
    expectRebuilt(stock, ['UEFA/ENGL/C13'], [spec]);
  });

  it('rebuilds the FA Community Shield (C228): one tie filled from two tables', () => {
    const spec: CustomSpec = {
      kind: 'custom', assetId: 228, compType: 'SUPERCUP',
      stages: [{
        type: 'knockout', rounds: stockRounds(stock, 'UEFA/ENGL/C228/S1'),
        settings: [['match_canusefancards', 'on'], ['rule_numsubsmatch', 6], ['rule_numsubmatchinterruptions', 6]],
        groups: [{
          zones: { champion: [1] }, objectives: stockObjectives(stock, 'UEFA/ENGL/C228/S1/G1'),
          fill: [{ comp: 'UEFA/ENGL/C201', places: 1 }, { comp: 'UEFA/ENGL/C13', places: 1 }],
        }],
      }],
      settings: { comp: [['match_endruleko1leg', 'PENS'], ['match_celebrationlevel', 'LOW'], ['match_canusefancards', 'on']] },
    };
    expectRebuilt(stock, ['UEFA/ENGL/C228'], [spec]);
  });

  /** A small cup in Scotland: a drawn pot of 8, quarter-finals, two-leg semi-finals, a final. */
  const cup = (change: (spec: { stages: CustomStageSpec[] } & Omit<CustomSpec, 'stages'>) => void = () => {}): CustomSpec => {
    const round = (day: number, games: number): Round => [{ day, time: 1500, min: games, max: games }];
    const pot = (position: number): SlotSource => ({ stage: 0, group: 0, position });
    const win = (stage: number, group: number): SlotSource => ({ stage, group, position: 1 });
    const spec = {
      kind: 'custom' as const, assetId: 9200, compType: 'CUP', record: { stage: 3, group: 0, places: 2 },
      stages: [
        { type: 'setup', drawn: true, groups: [{ slots: 8, fill: [{ league: 50, inOrder: true }] }] },
        { type: 'knockout', drawn: true, rounds: [round(300, 4)], groups: [0, 1, 2, 3].map((i) => ({ from: [pot(2 * i + 1), pot(2 * i + 2)] })) },
        { type: 'knockout', legs: 2, rounds: [round(330, 2), round(337, 2)], groups: [{ from: [win(1, 0), win(1, 1)] }, { from: [win(1, 2), win(1, 3)] }] },
        { type: 'knockout', rounds: [round(370, 1)], groups: [{ from: [win(2, 0), win(2, 1)], zones: { champion: [1] } }] },
      ] as CustomStageSpec[],
    };
    change(spec);
    return spec;
  };

  const built = (spec: CustomSpec): { model: Model; comp: number; stages: number[] } => {
    const model = cloneModel(stock);
    const made = addCompetition(model, resolvePath(model, 'UEFA/SCOT')!, spec);
    return { model, ...made };
  };

  it('writes each kind of stage the way stock does', () => {
    const { model, comp, stages } = built(cup());
    const get = (id: number, key: string): string | undefined => setting(model, id, key);
    expect(get(comp, 'comp_type')).toBe('CUP');
    expect(stages.map((s) => [get(s, 'match_stagetype'), get(s, 'match_matchsituation')])).toEqual([
      ['SETUP', undefined], ['KO1LEG', 'QUARTER'], ['KO2LEGS', 'SEMI'], ['KO1LEG', 'FINAL'],
    ]);
    // The pot is shuffled and the round it feeds is drawn, as the FA Cup's stages are.
    expect(get(stages[0]!, 'advance_randomdraw')).toBe('1');
    expect(get(stages[1]!, 'advance_random_draw_event')).toBe('1');
    expect(get(stages[2]!, 'advance_random_draw_event')).toBeUndefined();
    const names = stages.map((s) => model.nodes.get(s)!.long);
    expect(names).toEqual(['FCE_Setup_Stage', 'FCE_Quarter_Finals', 'FCE_Semi_Finals', 'FCE_Final']);
    const groupsOf = (stage: number): number[] => model.nodes.get(stage)!.children;
    expect(groupsOf(stages[0]!).map((g) => [slotCount(model, g), get(g, 'num_games')])).toEqual([[8, undefined]]);
    expect(groupsOf(stages[2]!).map((g) => [slotCount(model, g), get(g, 'num_games')])).toEqual([[2, '2'], [2, '2']]);
    // The final's winner is the champion; a tie gets no label row of its own.
    const final = groupsOf(stages[3]!)[0]!;
    expect(get(final, 'info_slot_champ')).toBe('1');
    expect(get(final, 'info_label_slot_champ')).toBeUndefined();
    const tasks = (indexes(model).tasks.get(comp) ?? []).map((r) => r.slice(1).join(','));
    expect(tasks).toEqual([
      `start,FillFromLeagueInOrder,${groupsOf(stages[0]!)[0]},50,0,0`,
      `end,UpdateTable,${comp},${final},1,1`,
      `end,UpdateTable,${comp},${final},2,2`,
    ]);
    expect(model.rows.advancement.filter((r) => toInt(r[2]) === final).map((r) => `${r[1]}>${r[3]}`)).toEqual(['1>1', '1>2']);
  });

  it('validates clean once it is renumbered', () => {
    const { model } = built(cup());
    const result = prepareExport(model, { db: loadStockDb(), nameOverrides: { TrophyName_Abbr15_9200: 'Test Cup' } });
    expect(result.errors).toBe(0);
    expect(result.issues.filter((i) => i.sev === 'warn').map((i) => i.code)).toEqual(['name.missing']);
  });

  it('names a round by its size unless told otherwise', () => {
    const ties = (n: number): CustomStageSpec => ({ type: 'knockout', groups: Array.from({ length: n }, () => ({})) });
    expect([1, 2, 4, 8, 16, 32, 3].map((n) => customSituation(ties(n)))).toEqual(['FINAL', 'SEMI', 'QUARTER', 'ROUND16', 'ROUND32', 'ROUND64', 'ROUNDX']);
    expect(customSituation({ ...ties(1), situation: 'THIRDPLACE' })).toBe('THIRDPLACE');
    // A round that is not one of the last ones is numbered among the knockout rounds.
    const { model, stages } = built(cup((spec) => { spec.stages[1] = { ...spec.stages[1]!, situation: 'ROUNDX' }; }));
    expect(model.nodes.get(stages[1]!)!.long).toBe('FCE_Round_1');
  });

  it('says what is wrong, in plain words, and changes nothing', () => {
    const model = cloneModel(stock);
    const scotland = resolvePath(model, 'UEFA/SCOT')!;
    const before = validate(model);
    const check = (change: Parameters<typeof cup>[0]) => () => checkCompetitionSpec(model, scotland, cup(change));
    expect(check((s) => { s.stages = []; })).toThrow(/needs at least one stage/);
    expect(check((s) => { s.stages[1] = { ...s.stages[1]!, groups: [] }; })).toThrow(/stage 2 has no tie/);
    expect(check((s) => { s.stages[0] = { type: 'setup', groups: [{ slots: 0 }] }; })).toThrow(/stage 1, group 1 needs at least 1 place/);
    expect(check((s) => { s.stages[0] = { type: 'league', groups: [{ slots: 1 }] }; })).toThrow(/stage 1, group 1 needs at least 2 places/);
    expect(check((s) => { s.stages[1] = { ...s.stages[1]!, groups: [{ slots: 3 }] }; })).toThrow(/a tie has 2 places, got 3/);
    expect(check((s) => { s.stages[3] = { ...s.stages[3]!, groups: [{ from: [{ stage: 2, group: 5, position: 1 }] }] }; })).toThrow(/there is no group 6 in stage 3/);
    expect(check((s) => { s.stages[3] = { ...s.stages[3]!, groups: [{ from: [{ stage: 2, group: 0, position: 3 }] }] }; })).toThrow(/asks for place 3 of stage 3, group 1, which has 2/);
    expect(check((s) => { s.stages[3] = { ...s.stages[3]!, groups: [{ from: [{ stage: 2, group: 0, position: 0 }] }] }; })).toThrow(/only a pot can be drawn from at random/);
    expect(check((s) => { s.stages[3] = { ...s.stages[3]!, groups: [{ from: [{ stage: 3, group: 0, position: 1 }] }] }; })).toThrow(/a group cannot fill itself/);
    expect(check((s) => { s.stages[0] = { type: 'setup', groups: [{ slots: 2, from: [null, null, null] }] }; })).toThrow(/has 2 places, but 3 are sent in/);
    expect(check((s) => { s.stages[0] = { type: 'setup', groups: [{ slots: 8, fill: [{ teams: [1, 2, 3], firstSlot: 7 }] }] }; })).toThrow(/3 named clubs from place 7 do not fit its 8 places/);
    expect(check((s) => { s.stages[0] = { type: 'setup', groups: [{ slots: 8, fill: [{ comp: 'UEFA/SCOT/C999', places: 1 }] }] }; })).toThrow(/no competition at "UEFA\/SCOT\/C999"/);
    expect(check((s) => { s.stages[2] = { ...s.stages[2]!, settings: [['standings_checkrank', { stage: 9 }]] }; })).toThrow(/standings_checkrank points at a stage or group that is not there/);
    expect(check((s) => { s.record = { stage: 3, group: 0, places: 3 }; })).toThrow(/record: places must be 0 to 2/);
    expect(check((s) => { s.leagueId = 50; })).toThrow(/needs a league stage for its statistics/);
    expect(check((s) => { s.assetId = 50; })).toThrow(/asset id 50 is already used/);
    expect(check(() => {})).not.toThrow();
    expect(validate(model)).toEqual(before);
  });
});
