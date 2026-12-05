/**
 * Two cups that hang together (KNOCKOUT.md, the fourth row of its table; templates/cuppair.ts):
 * the third-placed clubs of the upper cup's groups drop into the lower cup.
 *
 * Samer's decision is that CompForge only copies what stock ships. Stock has the pair once,
 * as the Copa Libertadores and the Copa Sudamericana, and both are taken out of the stock
 * files here and built again together, and every row from their group stages on is compared:
 * the eight rows that carry the third-placed clubs across with them.
 *
 * What comes before the group stages is not the template's business. In stock it also goes
 * round in a circle (the Libertadores takes the holder of the Sudamericana, which takes clubs
 * that drop out of the Libertadores), so the stages before them are stood in for by bare pots
 * with stock's names and places. The fills themselves are checked row by row in entry.test.ts.
 *
 * Fixture dates, board objectives, prize money and last season's clubs are data and are read
 * from stock.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, cloneModel, CUP_PAIR, CUP_PAIR_ROUNDS, cupPairFromOptions, indexes, lowerCup, nodePath, prepareExport, resolvePath, SEASON, setting, settingsAll,
  simFindings, simulate, slotCount, toInt, upperCup, upperThirdsPot,
  type CustomSpec, type FillSpec, type GroupsRound, type LowerCupInput, type Model, type UpperCupInput,
} from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';
import {
  expectRebuiltFrom, rebuildIn, signature, stagePaths, standIns, stockCompSettings, stockLastSeason, stockObjectives, stockRounds, stockSeats, stockSettings, stockValues,
} from './templates-helpers.ts';

const stock = stockModel();
const UPPER = 'CNBL/C1003';
const LOWER = 'CNBL/C1014';
/** The stages each has before its group stage, and the number in the group stage's short name (S2 and S6). */
const BEFORE = { [UPPER]: 4, [LOWER]: 3 } as const;
const STAGE_NUMBER = { [UPPER]: 2, [LOWER]: 6 } as const;

/** The rows the template writes on a group stage by itself; everything else there is data. */
const GROUP_STAGE_KEYS = [
  'match_stagetype', 'match_matchsituation', 'standings_sort', 'schedule_matchup_behavior', 'schedule_custom_matchup_behavior',
  'advance_maxteamsassoc', 'info_cup_advgroup_slot', 'info_cup_ko_othercomp_slot', 'info_cup_ko_slot',
];
/** The same for a knockout round. */
const ROUND_KEYS = ['match_stagetype', 'match_matchsituation', 'advance_random_draw_event', 'advance_maxteamsgroup', 'advance_maxteamsstageref'];
/** And for the competition itself. */
const COMP_KEYS = ['asset_id', 'comp_type', 'advance_teamcompdependency', 'info_label_slot_adv_group'];

/** One of the two stock competitions as what its template is given, with stock's data put in. */
function inputOf(path: typeof UPPER | typeof LOWER): UpperCupInput {
  const before = BEFORE[path];
  const stages = stagePaths(stock, path, 0);
  const groupStage = stages[before]!;
  const played = stages.slice(before + 1).filter((stage) => setting(stock, resolvePath(stock, stage)!, 'match_stagetype') !== 'SETUP');
  const round = (stage: string): GroupsRound => {
    const ties = stock.nodes.get(resolvePath(stock, stage)!)!.children.map((id) => nodePath(stock, id));
    const onStage = stockRounds(stock, stage);
    const objectives = stockObjectives(stock, ties[0]!);
    return {
      // Stock writes a round's dates on the stage or on every tie; both are data.
      ...(onStage.length > 0 ? { rounds: onStage } : { tieRounds: ties.map((tie) => stockRounds(stock, tie)) }),
      ...(objectives.length > 0 ? { objectives } : {}),
      settings: stockSettings(stock, stage, ROUND_KEYS),
    };
  };
  return {
    assetId: toInt(setting(stock, resolvePath(stock, path)!, 'asset_id')),
    entry: standIns(stock, path, before),
    seats: Array.from({ length: 8 }, (_, g) => stockSeats(stock, path, `${groupStage}/G${g + 1}`)),
    stageNumber: STAGE_NUMBER[path],
    groupStage: { sort: stockValues(stock, groupStage, 'standings_sort'), rounds: stockRounds(stock, groupStage), settings: stockSettings(stock, groupStage, GROUP_STAGE_KEYS) },
    knockout: played.map(round),
    lastSeason: stockLastSeason(stock, path),
    settings: { comp: stockCompSettings(stock, path, COMP_KEYS) },
  };
}

const upperSpec = (): CustomSpec => upperCup(inputOf(UPPER));
const lowerInput = (): LowerCupInput => ({ ...inputOf(LOWER), thirdsFrom: upperThirdsPot(UPPER, BEFORE[UPPER], STAGE_NUMBER[UPPER]), dependsOn: [UPPER] });
const lowerSpec = (): CustomSpec => lowerCup(lowerInput());

describe('the Copa Libertadores and the Copa Sudamericana', () => {
  it('rebuilds both from their group stages on, with the eight clubs that go down between them', () => {
    const model = rebuildIn(stock, [UPPER, LOWER], [upperSpec(), lowerSpec()]);
    // Before anything is renumbered: the rows that cross from one cup into the other.
    const across = (m: Model): string[] => signature(m, stagePaths(m, UPPER, BEFORE[UPPER])).advancement.filter((row) => row.includes(`@${LOWER}/`));
    expect(across(model)).toEqual(across(stock));
    expect(across(model)).toHaveLength(8);
    expect(across(model)[0]).toBe('@CNBL/C1003/S3/G3,1,@CNBL/C1014/S7/G2,1');
    expectRebuiltFrom(stock, model, UPPER, BEFORE[UPPER]);
    expectRebuiltFrom(stock, model, LOWER, BEFORE[LOWER]);
  });

  it('says where the third-placed clubs of an upper cup wait', () => {
    expect(upperThirdsPot(UPPER, 4, 2)).toBe('CNBL/C1003/S3/G3');
    // A cup with one pot in front of its groups: the groups are its second stage, the pots its third.
    expect(upperThirdsPot('CAF/C9320', 1)).toBe('CAF/C9320/S3/G3');
    const pot = resolvePath(stock, upperThirdsPot(UPPER, 4, 2))!;
    expect(setting(stock, pot, 'advance_does_not_adv_further')).toBe('1');
    expect(slotCount(stock, pot)).toBe(8);
  });

  it('is the only pair of its kind in stock: no other competition sends clubs on out of a pot that does not go further', () => {
    const pots = stock.nodeList.filter((n) => setting(stock, n.id, 'advance_does_not_adv_further') === '1');
    const leaving = pots.filter((n) => (indexes(stock).advFrom.get(n.id) ?? []).length > 0);
    // Two pots of the Libertadores: the losers of a qualifying round (before the groups, so not the template's), and the third-placed clubs.
    expect(leaving.map((n) => nodePath(stock, n.id))).toEqual(['CNBL/C1003/Q6/G2', 'CNBL/C1003/S3/G3']);
    const targets = new Set(leaving.flatMap((n) => (indexes(stock).advFrom.get(n.id) ?? []).map((row) => nodePath(stock, toInt(row[2])).split('/').slice(0, 2).join('/'))));
    expect([...targets]).toEqual([LOWER]);
    expect(settingsAll(stock, resolvePath(stock, `${UPPER}/S2`)!, 'info_cup_ko_othercomp_slot')).toEqual(['3']);
  });
});

describe('what the two templates take', () => {
  it('has one size: eight groups of four in each cup', () => {
    expect(CUP_PAIR).toEqual({ groups: 8, groupSize: 4, games: 2, upper: UPPER, lower: LOWER });
    expect(CUP_PAIR_ROUNDS).toEqual({ upper: 4, lower: 5 });
    const upper = inputOf(UPPER);
    expect(() => upperCup({ ...upper, seats: upper.seats.slice(0, 4) })).toThrow(/8 groups of 4 in each cup, and no other size.*pick the nearest stock format/);
    expect(() => upperCup({ ...upper, seats: upper.seats.map((group) => group.slice(0, 3)) })).toThrow(/8 groups of 4/);
    expect(() => lowerCup({ ...lowerInput(), seats: [] })).toThrow(/8 groups of 4/);
  });

  it('refuses a number of rounds a cup does not have, and dates for ties that are not there', () => {
    const upper = inputOf(UPPER);
    expect(() => upperCup({ ...upper, knockout: upper.knockout.slice(1) })).toThrow(/the upper cup has 4 knockout rounds after its groups, but 3 are given/);
    expect(() => lowerCup({ ...lowerInput(), knockout: upper.knockout })).toThrow(/the lower cup has 5 knockout rounds after its groups, but 4 are given/);
    expect(() => upperCup({ ...upper, knockout: [{ ...upper.knockout[0]!, tieRounds: [[]] }, ...upper.knockout.slice(1)] })).toThrow(/knockout round 1: dates for 1 ties given, it has 8/);
    expect(() => upperCup({ ...upper, recordPlaces: 5 })).toThrow(/recordPlaces must be 0 to 2/);
  });

  it('needs the upper cup in the model before the lower one is built', () => {
    const model = cloneModel(stock);
    const parent = resolvePath(model, 'CAF')!;
    const lower = lowerCup({ ...lowerInput(), assetId: 9321, thirdsFrom: upperThirdsPot('CAF/C9320', BEFORE[UPPER], STAGE_NUMBER[UPPER]), dependsOn: ['CAF/C9320'] });
    expect(() => addCompetition(model, parent, lower)).toThrow(/there is no competition at "CAF\/C9320"|there is no group at "CAF\/C9320\/S3\/G3"/);
    addCompetition(model, parent, { ...upperSpec(), assetId: 9320 });
    const made = addCompetition(model, parent, lower);
    expect(setting(model, made.comp, 'advance_teamcompdependency')).toBe(String(resolvePath(model, 'CAF/C9320')));
  });
});

describe('from the options the Builder gives', () => {
  const db = loadStockDb();
  /** A pair under UEFA: the upper cup from the Premier League and the Championship, the lower from the two leagues below. */
  const build = (fills: { upper?: readonly FillSpec[]; lower?: readonly FillSpec[] } = {}): { model: Model; upper: { comp: number; stages: number[] }; lower: { comp: number; stages: number[] } } => {
    const model = cloneModel(stock);
    const parent = resolvePath(model, 'UEFA')!;
    const specs = cupPairFromOptions({
      parent: 'UEFA', season: SEASON.JUL,
      upper: { assetId: 9320, fill: fills.upper ?? [{ league: 13 }, { league: 14 }] },
      lower: { assetId: 9321, fill: fills.lower ?? [{ league: 60 }, { league: 61 }] },
    });
    const upper = addCompetition(model, parent, specs.upper);
    const lower = addCompetition(model, parent, specs.lower);
    return { model, upper, lower };
  };

  /** What a cup says from its group stage on, without dates and money, its stages counted from the group stage. */
  const structure = (model: Model, compPath: string, from: number, other: string): unknown => {
    const later = stagePaths(model, compPath, from);
    const sig = signature(model, later);
    const stageOf = new Map(later.map((path, i) => [path.slice(compPath.length + 1), `stage${i}`]));
    const otherLater = stagePaths(model, other, 0);
    const text = JSON.stringify({
      objects: Object.fromEntries(Object.entries(sig.objects).map(([path, line]) => [path, line.replace(/^4 \w+ /, '4 ')])),
      settings: Object.fromEntries(Object.entries(sig.settings).map(([path, rows]) => [path, rows
        .filter((row) => !row.startsWith('info_prize_money'))
        .map((row) => (row.startsWith('schedule_stage_draw_date,') ? 'schedule_stage_draw_date,a day' : row))])),
      standings: sig.standings,
      // Who takes the places of a group is the entry's business. A row from the other cup is told apart by where it starts.
      advancement: sig.advancement
        .filter((row) => later.some((path) => row.startsWith(`@${path}/`)) || otherLater.some((path) => row.startsWith(`@${path}/`)))
        .map((row) => row.replace(new RegExp(`@${other.replace(/[/]/g, '\\/')}\\/\\w+\\/(\\w+)`, 'g'), '@other/$1')),
      objectives: sig.objectives,
      pointers: sig.pointers,
    });
    const escaped = compPath.replace(/[/]/g, '\\/');
    const out = JSON.parse(text.replace(new RegExp(`${escaped}\\/(\\w+)`, 'g'), (whole: string, short: string) => stageOf.get(short) ?? whole)) as { advancement: string[] };
    out.advancement.sort();
    return out;
  };

  it('makes the two cups copies of the originals from the group stages on, but for dates and money', () => {
    const { model } = build();
    expect(structure(model, 'UEFA/C9320', 1, 'UEFA/C9321')).toEqual(structure(stock, UPPER, BEFORE[UPPER], LOWER));
    expect(structure(model, 'UEFA/C9321', 1, 'UEFA/C9320')).toEqual(structure(stock, LOWER, BEFORE[LOWER], UPPER));
    // What is compared is the whole of it: nine stages of the upper cup with the rows that leave it.
    const upper = structure(stock, UPPER, BEFORE[UPPER], LOWER) as { objects: Record<string, string>; settings: Record<string, string[]>; advancement: string[] };
    expect(Object.keys(upper.objects)).toHaveLength(9 + 8 + 3 + 8 + 1 + 4 + 1 + 2 + 1 + 1);
    expect(upper.settings.stage1).toEqual(['advance_standingskeep,@stage0', 'match_stagetype,SETUP']);
    expect(upper.advancement).toContain('@stage1/G3,8,@other/G2,8');
    expect(upper.advancement).toHaveLength(24 + 16 + 8 + 8 + 8 + 4 + 4 + 2 + 2);
  });

  it("gives each cup its original's rules, without what says which real competition it is", () => {
    const own = (model: Model, path: string): string[] => (signature(model, [path]).settings[path] ?? [])
      .filter((row) => !/^(asset_id|nation_id|schedule_internationaldependency|schedule_seasonstartmonth|advance_teamcompdependency),/.test(row));
    const { model, upper, lower } = build();
    expect(own(model, 'UEFA/C9320')).toEqual(own(stock, UPPER));
    expect(own(model, 'UEFA/C9321')).toEqual(own(stock, LOWER));
    expect(setting(model, lower.comp, 'advance_teamcompdependency')).toBe(String(upper.comp));
    expect(setting(model, upper.comp, 'advance_teamcompdependency')).toBeUndefined();
  });

  it('deals each pot of 32 into its eight groups, and sends the third-placed clubs of the upper cup into the lower one', () => {
    const { model, upper, lower } = build();
    const pot = model.nodes.get(upper.stages[0]!)!.children[0]!;
    expect(slotCount(model, pot)).toBe(32);
    const deal = model.nodes.get(upper.stages[1]!)!.children.map((group) => (indexes(model).advTo.get(group) ?? []).map((row) => toInt(row[1])));
    expect(deal[0]).toEqual([1, 16, 24, 32]);
    expect(deal[7]).toEqual([8, 9, 17, 25]);
    expect(new Set(deal.flat()).size).toBe(32);
    const thirds = model.nodes.get(upper.stages[2]!)!.children[2]!;
    const waiting = model.nodes.get(lower.stages[2]!)!.children[1]!;
    expect(model.nodes.get(waiting)!.long).toBe('FCE_Group_Stage_3rd_Place_Teams');
    expect((indexes(model).advTo.get(waiting) ?? []).map((row) => `${row[0]}#${row[1]}>${row[3]}`)).toEqual(Array.from({ length: 8 }, (_, i) => `${thirds}#${i + 1}>${i + 1}`));
  });

  it('plays the groups on six Saturdays, and the lower final a week before the upper one', () => {
    const { model, upper, lower } = build();
    const days = (id: number): number[] => (indexes(model).schedule.get(id) ?? []).map((row) => toInt(row[1]));
    expect(days(upper.stages[1]!)).toEqual(days(lower.stages[1]!));
    expect(days(upper.stages[1]!)).toHaveLength(6);
    expect(days(upper.stages[1]!).every((day) => day % 7 === 6)).toBe(true);
    const upperFinal = days(upper.stages[upper.stages.length - 1]!);
    const lowerFinal = days(lower.stages[lower.stages.length - 1]!);
    expect(upperFinal).toHaveLength(1);
    expect(lowerFinal).toEqual([upperFinal[0]! - 7]);
    // The lower cup's play-off starts after the groups of both are over: the clubs that come down are known by then.
    expect(days(lower.stages[3]!)[0]!).toBeGreaterThan(days(upper.stages[1]!)[5]!);
    // A day for each draw where the originals have one: a Wednesday before the groups, a Monday before a knockout round.
    const drawDay = (id: number): number => toInt(setting(model, id, 'schedule_stage_draw_date'));
    expect(drawDay(upper.stages[1]!) % 7).toBe(3);
    expect(drawDay(upper.stages[1]!)).toBeLessThan(days(upper.stages[1]!)[0]!);
    for (const id of [upper.stages[3]!, upper.stages[5]!, upper.stages[7]!, lower.stages[3]!, lower.stages[5]!, lower.stages[7]!, lower.stages[9]!]) {
      expect(drawDay(id) % 7, nodePath(model, id)).toBe(1);
      expect(drawDay(id), nodePath(model, id)).toBeLessThan(days(id)[0]!);
    }
    expect(setting(model, upper.stages[9]!, 'schedule_stage_draw_date')).toBeUndefined();
    expect(setting(model, lower.stages[10]!, 'schedule_stage_draw_date')).toBeUndefined();
  });

  it('exports with no error, with only the two names left to add', () => {
    const { model } = build();
    const result = prepareExport(model, { db, nameOverrides: { TrophyName_Abbr15_9320: 'Upper', TrophyName_Abbr15_9321: 'Lower' } });
    expect(result.issues.filter((i) => i.sev === 'error')).toEqual([]);
    expect(result.issues.filter((i) => i.sev === 'warn').map((i) => i.code)).toEqual(['name.missing', 'name.missing']);
    expect(result.files).not.toBeNull();
  });

  it('is played to the end by the dry run, both cups, with the eight clubs that came down in the play-off', () => {
    const { model, upper, lower } = build();
    const sim = simulate(model, db, { seed: 1, seasons: 1 });
    const season = sim.seasons[0]!;
    expect(season.comps.get(upper.comp)!.status).toBe('played');
    expect(season.comps.get(lower.comp)!.status).toBe('played');
    // 96 group games; then two games a tie but for the final.
    expect(season.matches.filter((match) => match.comp === upper.comp)).toHaveLength(96 + 2 * (8 + 4 + 2) + 1);
    expect(season.matches.filter((match) => match.comp === lower.comp)).toHaveLength(96 + 2 * (8 + 8 + 4 + 2) + 1);
    // The clubs that finished third in the upper cup's groups, and where they are next: in the lower cup's play-off.
    const thirds = new Set(model.nodes.get(upper.stages[1]!)!.children.map((group) => season.groups.get(group)!.order[2]!));
    const playoff = new Set(model.nodes.get(lower.stages[3]!)!.children);
    const cameDown = new Set<number>();
    for (const match of season.matches) {
      if (!playoff.has(match.group)) continue;
      for (const team of [match.home, match.away]) if (thirds.has(team)) cameDown.add(team);
    }
    expect(thirds.size).toBe(8);
    expect(cameDown).toEqual(thirds);
    const codes = (comp: number): string[] => simFindings(sim).filter((finding) => finding.comp === comp && finding.sev !== 'info').map((finding) => finding.code);
    expect(codes(upper.comp)).toEqual([]);
    expect(codes(lower.comp)).toEqual([]);
  });

  it('refuses two cups with one asset id', () => {
    expect(() => cupPairFromOptions({ parent: 'UEFA', season: SEASON.JUL, upper: { assetId: 9320, fill: [] }, lower: { assetId: 9320, fill: [] } })).toThrow(/an asset id each/);
  });
});
