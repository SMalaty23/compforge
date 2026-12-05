/**
 * A league phase, then a knockout (KNOCKOUT.md, the last row of its table; templates/leaguephase.ts).
 *
 * Samer's decision is that CompForge only copies what stock ships. Stock has four such
 * competitions, the three UEFA cups and the women's Champions League, and each is checked
 * here the way the other templates are: the competition is taken out of the stock files and
 * built again, and every row from its league stage on is compared.
 *
 * What comes before the league stage is not the template's business. In stock it also goes
 * round in a circle (the Europa League takes the winner of the Conference League, which takes
 * the clubs that drop out of the Europa League), so the stages before it are stood in for by
 * bare pots with stock's names and places. The fills themselves are checked row by row in
 * entry.test.ts.
 *
 * Fixture dates, board objectives, prize money and last season's clubs are data and are read
 * from stock. What a test spells out by hand is what the four competitions do differently
 * from each other.
 */
import { describe, expect, it } from 'vitest';
import {
  addCompetition, cloneModel, indexes, LEAGUE_PHASE_POT_SORTS, LEAGUE_PHASE_SIZES, leaguePhase, leaguePhaseFromOptions, leaguePhasePotSort, leaguePhaseShape,
  nodePath, prepareExport, resolvePath, SEASON, setting, settingsAll, simFindings, simulate, slotCount, toInt,
  type CustomSpec, type FillSpec, type LeaguePhaseInput, type LeaguePhaseRound, type Model,
} from '../src/index.ts';
import { loadStockDb, stockModel } from './helpers.ts';
import {
  expectRebuiltFrom, rebuildIn, signature, stagePaths, standIns, stockCompSettings, stockLastSeason, stockObjectives, stockRounds, stockSeats, stockSettings,
  stockValues,
} from './templates-helpers.ts';

const stock = stockModel();

/** The rows the template writes on the league stage by itself; everything else there is data. */
const LEAGUE_STAGE_KEYS = [
  'match_stagetype', 'match_matchsituation', 'standings_sort', 'schedule_redo_matchups',
  'info_label_slot_adv_group', 'info_label_slot_adv_playoff', 'info_cup_advgroup_slot', 'info_cup_ko_playoff_slot', 'info_cup_ko_slot',
  'advance_lsp_force_stage_logic',
];
/** The same for a knockout round. */
const ROUND_KEYS = ['match_stagetype', 'match_matchsituation', 'advance_random_draw_event'];
/** And for the competition itself. */
const COMP_KEYS = ['asset_id', 'comp_type', 'advance_teamcompdependency'];

/** What one stock competition does its own way: only this is written by hand. */
interface Original {
  path: string;
  assetId: number;
  /** How many stages it has before its league stage. */
  before: number;
  games: number;
  stageNumber?: number;
  /** The play-off, then the rounds after it. */
  rounds: readonly Pick<LeaguePhaseRound, 'drawn' | 'pots' | 'name'>[];
  dependsOn?: readonly string[];
  recordPlaces?: number;
}

/** A stock competition as what the template is given: its own switches, and stock's data. */
function inputOf(o: Original): LeaguePhaseInput {
  const stages = stagePaths(stock, o.path, 0);
  const league = stages[o.before]!;
  const table = `${league}/G1`;
  const played = stages.slice(o.before + 1).filter((path) => setting(stock, resolvePath(stock, path)!, 'match_stagetype') !== 'SETUP');
  if (played.length !== o.rounds.length) throw new Error(`${o.path} has ${played.length} knockout stages after its league stage, ${o.rounds.length} are described`);
  const round = (path: string, own: Original['rounds'][number]): LeaguePhaseRound => {
    const ties = stock.nodes.get(resolvePath(stock, path)!)!.children.map((id) => nodePath(stock, id));
    const onStage = stockRounds(stock, path);
    const objectives = stockObjectives(stock, ties[0]!);
    return {
      ...own,
      // Stock writes a round's dates on the stage or on every tie; both are data.
      ...(onStage.length > 0 ? { rounds: onStage } : { tieRounds: ties.map((tie) => stockRounds(stock, tie)) }),
      ...(objectives.length > 0 ? { objectives } : {}),
      settings: stockSettings(stock, path, ROUND_KEYS),
    };
  };
  const [playoff, ...knockout] = played.map((path, r) => round(path, o.rounds[r]!));
  return {
    assetId: o.assetId, entry: standIns(stock, o.path, o.before), seats: stockSeats(stock, o.path, table), games: o.games,
    ...(o.stageNumber !== undefined ? { stageNumber: o.stageNumber } : {}),
    league: {
      sort: stockValues(stock, league, 'standings_sort'), rounds: stockRounds(stock, table), objectives: stockObjectives(stock, table),
      settings: stockSettings(stock, league, LEAGUE_STAGE_KEYS),
    },
    playoff: playoff!, knockout,
    ...(o.dependsOn ? { dependsOn: o.dependsOn } : {}),
    ...(o.recordPlaces !== undefined ? { recordPlaces: o.recordPlaces } : {}),
    lastSeason: stockLastSeason(stock, o.path),
    settings: { comp: stockCompSettings(stock, o.path, COMP_KEYS) },
  };
}

const CHAMPIONS_LEAGUE: Original = {
  path: 'UEFA/C223', assetId: 223, before: 10, games: 8,
  // Its stages are S1 to S6 and S8 to S21: the league stage is S12 and its eleventh stage.
  stageNumber: 12,
  // Every round but the final comes out of a draw; no stage of pots is shuffled until the quarter-finals.
  rounds: [{ drawn: true }, { drawn: true }, { drawn: true }, { drawn: true }, {}],
};
/** The Europa League and the Conference League do the same things their own way. */
const SECOND_AND_THIRD: Original['rounds'] = [
  // The play-off is not marked as drawn...
  {},
  // ...and the pots of the round of 16 have another name and are shuffled.
  { drawn: true, pots: { name: 'FCE_Round_of_16_Draw', shuffled: true } },
  { drawn: true },
  { drawn: true, pots: { name: 'FCE_Semi-Finals_Draw' } },
  {},
];
const EUROPA_LEAGUE: Original = { path: 'UEFA/C224', assetId: 224, before: 5, games: 8, rounds: SECOND_AND_THIRD, dependsOn: ['UEFA/C223'], recordPlaces: 2 };
const CONFERENCE_LEAGUE: Original = { path: 'UEFA/C226', assetId: 226, before: 5, games: 6, rounds: SECOND_AND_THIRD, dependsOn: ['UEFA/C223', 'UEFA/C224'] };
const WOMENS_CHAMPIONS_LEAGUE: Original = {
  path: 'UEFA/C227', assetId: 227, before: 3, games: 6,
  // Nothing is marked as drawn, and its last three rounds have names of their own.
  rounds: [{}, { name: 'UWCL_Quarter_Finals' }, { name: 'UWCL_Semi_Finals' }, { name: 'UWCL_Final' }],
};

const rebuilt = (o: Original): Model => rebuildIn(stock, [o.path], [leaguePhase(inputOf(o))]);

describe('36 clubs: eight wait, sixteen play off, twelve are out', () => {
  it('rebuilds the Champions League (C223) from its league stage on', () => {
    expectRebuiltFrom(stock, rebuilt(CHAMPIONS_LEAGUE), CHAMPIONS_LEAGUE.path, CHAMPIONS_LEAGUE.before);
  });

  it('rebuilds the Europa League (C224): the same size, with its own switches', () => {
    expectRebuiltFrom(stock, rebuilt(EUROPA_LEAGUE), EUROPA_LEAGUE.path, EUROPA_LEAGUE.before);
  });

  it('rebuilds the Conference League (C226): six games each in the table', () => {
    expectRebuiltFrom(stock, rebuilt(CONFERENCE_LEAGUE), CONFERENCE_LEAGUE.path, CONFERENCE_LEAGUE.before);
  });

  it('pairs the play-off from the outside in, and puts each winner against one of two clubs that waited', () => {
    const model = cloneModel(stock);
    const made = addCompetition(model, resolvePath(model, 'UEFA')!, { ...leaguePhase(inputOf(CONFERENCE_LEAGUE)), assetId: 9310, dependsOn: [] });
    const at = CONFERENCE_LEAGUE.before;
    const [league, playoffPots, playoff, waitingPots, roundOf16] = made.stages.slice(at) as [number, number, number, number, number];
    const names = (stage: number): string[] => model.nodes.get(stage)!.children.map((id) => model.nodes.get(id)!.long.replace('FCE_Group_Stage_', ''));
    const sides = (stage: number, pots: number): string[] => {
      const potNames = new Map(model.nodes.get(pots)!.children.map((id, i) => [id, names(pots)[i]!]));
      return model.nodes.get(stage)!.children.map((tie) => {
        const out: string[] = [];
        for (const row of indexes(model).advTo.get(tie) ?? []) out[toInt(row[3]) - 1] = `${potNames.get(toInt(row[0]))}${row[1] === '0' ? '' : `#${row[1]}`}`;
        return out.join(' v ');
      });
    };
    expect(names(playoffPots)).toEqual(['9-10', '11-12', '13-14', '15-16', '17-18', '19-20', '21-22', '23-24']);
    // The lower club is in slot 1 (at home in the return): 17th or 18th against 15th or 16th, 23rd or 24th against 9th or 10th.
    expect(sides(playoff, playoffPots)).toEqual([
      '17-18 v 15-16', '23-24 v 9-10', '21-22 v 11-12', '19-20 v 13-14', '17-18 v 15-16', '23-24 v 9-10', '21-22 v 11-12', '19-20 v 13-14',
    ]);
    expect(names(waitingPots)).toEqual(['1-2', '3-4', '5-6', '7-8', '15-16-17-18', '9-10-23-24', '11-12-21-22', '13-14-19-20']);
    expect(sides(roundOf16, waitingPots)).toEqual([
      '15-16-17-18 v 1-2', '9-10-23-24 v 7-8', '11-12-21-22 v 5-6', '13-14-19-20 v 3-4',
      '15-16-17-18 v 1-2', '9-10-23-24 v 7-8', '11-12-21-22 v 5-6', '13-14-19-20 v 3-4',
    ]);
    // The table says where each place leads, and names the stage its top eight wait in.
    expect(settingsAll(model, league, 'info_label_slot_adv_group')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(settingsAll(model, league, 'info_cup_ko_playoff_slot')).toHaveLength(16);
    expect(settingsAll(model, league, 'info_cup_ko_slot')).toEqual(['25', '26', '27', '28', '29', '30', '31', '32', '33', '34', '35', '36']);
    expect(setting(model, league, 'advance_lsp_force_stage_logic')).toBe(String(waitingPots));
  });
});

describe('18 clubs: four wait, eight play off, six are out', () => {
  it("rebuilds the women's Champions League (C227) from its league stage on", () => {
    expectRebuiltFrom(stock, rebuilt(WOMENS_CHAMPIONS_LEAGUE), WOMENS_CHAMPIONS_LEAGUE.path, WOMENS_CHAMPIONS_LEAGUE.before);
  });

  it('draws the play-off out of two pots of four, and the quarter-finals out of the winners and the top four', () => {
    const model = cloneModel(stock);
    const made = addCompetition(model, resolvePath(model, 'UEFA')!, { ...leaguePhase(inputOf(WOMENS_CHAMPIONS_LEAGUE)), assetId: 9311 });
    const [league, playoffPots, playoff, waitingPots, quarterFinals, semiFinals, final] = made.stages.slice(WOMENS_CHAMPIONS_LEAGUE.before) as number[];
    expect(model.nodes.get(playoffPots!)!.children.map((pot) => slotCount(model, pot))).toEqual([4, 4]);
    expect(model.nodes.get(waitingPots!)!.children.map((pot) => slotCount(model, pot))).toEqual([4, 4]);
    expect(setting(model, waitingPots!, 'advance_randomdraw')).toBe('1');
    expect(setting(model, playoffPots!, 'advance_randomdraw')).toBeUndefined();
    // The play-off is a round of its own kind: the round it leads into, and PLAYOFF.
    expect(settingsAll(model, playoff!, 'match_matchsituation')).toEqual(['QUARTER', 'PLAYOFF']);
    expect(setting(model, league!, 'advance_lsp_force_stage_logic')).toBe(String(waitingPots));
    expect([quarterFinals, semiFinals, final].map((stage) => model.nodes.get(stage!)!.children.length)).toEqual([4, 2, 1]);
    expect(setting(model, model.nodes.get(final!)!.children[0]!, 'info_slot_champ')).toBe('1');
  });
});

describe('the sizes stock has, and no other', () => {
  it('names the stock competition each size is copied from, and each of them is there', () => {
    expect(LEAGUE_PHASE_SIZES.map((s) => [s.clubs, s.games, s.direct, s.playoff, s.original])).toEqual([
      [36, 8, 8, 16, 'UEFA/C223'], [36, 6, 8, 16, 'UEFA/C226'], [18, 6, 4, 8, 'UEFA/C227'],
    ]);
    for (const size of LEAGUE_PHASE_SIZES) {
      const table = resolvePath(stock, stagePaths(stock, size.original, 0).find((path) => path.endsWith(size.original === 'UEFA/C223' ? '/S12' : size.original === 'UEFA/C227' ? '/S4' : '/S6'))! + '/G1')!;
      expect(slotCount(stock, table), size.original).toBe(size.clubs);
      expect(setting(stock, table, 'num_limited_games'), size.original).toBe(String(size.games));
      expect(setting(stock, table, 'schedule_matchup_behavior'), size.original).toBe('UEFA');
    }
  });

  it('are the only tables of that kind in stock', () => {
    const tables = stock.nodeList.filter((n) => setting(stock, n.id, 'schedule_matchup_behavior') === 'UEFA').map((n) => nodePath(stock, n.id));
    expect(tables).toEqual(['UEFA/C223/S12/G1', 'UEFA/C224/S6/G1', 'UEFA/C226/S6/G1', 'UEFA/C227/S4/G1']);
  });

  it('refuses any other size, as KNOCKOUT.md says: pick the nearest stock format', () => {
    for (const [clubs, games] of [[32, 8], [36, 7], [24, 6], [18, 8], [20, 6]] as const) {
      expect(() => leaguePhaseShape(clubs, games), `${clubs} clubs, ${games} games`).toThrow(/stock has a league phase of 36 clubs with 8 games each, 36 clubs with 6 games each and 18 clubs with 6 games each, not of .* pick the nearest stock format/);
    }
    const input = inputOf(WOMENS_CHAMPIONS_LEAGUE);
    expect(() => leaguePhase({ ...input, seats: input.seats.slice(0, 16) })).toThrow(/not of 16 clubs with 6/);
  });

  it('refuses a number of rounds the size does not have, and dates for ties that are not there', () => {
    const input = inputOf(WOMENS_CHAMPIONS_LEAGUE);
    expect(() => leaguePhase({ ...input, knockout: input.knockout.slice(1) })).toThrow(/has 3 knockout rounds after its play-off, but 2 are given/);
    expect(() => leaguePhase({ ...input, playoff: { ...input.playoff, tieRounds: input.playoff.tieRounds!.slice(1) } })).toThrow(/the play-off: dates for 3 ties given, it has 4/);
    expect(() => leaguePhase({ ...input, recordPlaces: 3 })).toThrow(/recordPlaces must be 0 to 2/);
  });

  it('keeps as many final places as the original, unless it is told otherwise', () => {
    const record = (spec: CustomSpec): number => spec.record?.places ?? 0;
    expect(record(leaguePhase(inputOf(CHAMPIONS_LEAGUE)))).toBe(1);
    expect(record(leaguePhase(inputOf(CONFERENCE_LEAGUE)))).toBe(2);
    expect(record(leaguePhase(inputOf(WOMENS_CHAMPIONS_LEAGUE)))).toBe(1);
    expect(record(leaguePhase({ ...inputOf(WOMENS_CHAMPIONS_LEAGUE), recordPlaces: 0 }))).toBe(0);
  });
});

/**
 * What a competition says from its `from`-th stage on, without what a copy does not take
 * from its original: dates, money and names of its own. Stages are counted from the league
 * stage, so that a copy with one pot in front of it compares with an original that has ten.
 */
function structure(model: Model, compPath: string, from: number): unknown {
  const later = stagePaths(model, compPath, from);
  const sig = signature(model, later);
  const stageOf = new Map(later.map((path, i) => [path.slice(compPath.length + 1), `stage${i}`]));
  const text = JSON.stringify({
    objects: Object.fromEntries(Object.entries(sig.objects).map(([path, line]) => [path, line.replace(/^4 \w+ /, '4 ').replace('"UWCL_', '"FCE_')])),
    settings: Object.fromEntries(Object.entries(sig.settings).map(([path, rows]) => [path, rows
      .filter((row) => !row.startsWith('info_prize_money'))
      .map((row) => (row.startsWith('schedule_stage_draw_date,') ? 'schedule_stage_draw_date,a day' : row))])),
    standings: sig.standings,
    // Who takes the table's places is the entry's business: only what happens from the table on is compared.
    advancement: sig.advancement.filter((row) => later.some((path) => row.startsWith(`@${path}/`))),
    objectives: sig.objectives,
    pointers: sig.pointers,
  });
  const escaped = compPath.replace(/[/]/g, '\\/');
  const out = JSON.parse(text.replace(new RegExp(`${escaped}\\/(\\w+)`, 'g'), (whole: string, short: string) => stageOf.get(short) ?? whole)) as { advancement: string[] };
  out.advancement.sort();
  return out;
}

describe('from the options the Builder gives', () => {
  const db = loadStockDb();
  /** A copy under UEFA, filled from the Premier League and the Championship (44 clubs for 36 places, or 18). */
  const build = (clubs: number, games: number, more: { fill?: readonly FillSpec[]; potSort?: string } = {}): { model: Model; comp: number; stages: number[] } => {
    const model = cloneModel(stock);
    const spec = leaguePhaseFromOptions({ assetId: 9310, clubs, games, fill: more.fill ?? [{ league: 13 }, { league: 14 }], season: SEASON.JUL, ...(more.potSort ? { potSort: more.potSort } : {}) });
    return { model, ...addCompetition(model, resolvePath(model, 'UEFA')!, spec) };
  };
  /** The stages an original has before its league stage. */
  const BEFORE: Readonly<Record<string, number>> = { 'UEFA/C223': 10, 'UEFA/C226': 5, 'UEFA/C227': 3 };

  it('makes each size a copy of its original from the league stage on, but for dates, money and names', () => {
    for (const size of LEAGUE_PHASE_SIZES) {
      const { model } = build(size.clubs, size.games);
      expect(structure(model, 'UEFA/C9310', 1), size.original).toEqual(structure(stock, size.original, BEFORE[size.original]!));
    }
    // What is compared is the whole of it: seven stages and their sixteen pots and ties, every row that is not a date or money.
    const womens = structure(stock, 'UEFA/C227', 3) as { objects: Record<string, string>; settings: Record<string, string[]>; advancement: string[]; objectives: Record<string, string[]> };
    expect(Object.keys(womens.objects)).toHaveLength(23);
    expect(womens.objects.stage4).toBe('4 "FCE_Quarter_Finals"');
    expect(womens.settings.stage0).toContain('advance_lsp_force_stage_logic,@stage3');
    expect(womens.settings.stage0!.some((row) => row.startsWith('info_prize_money'))).toBe(false);
    expect(womens.advancement).toContain('@stage0/G1,5,@stage1/G1,1');
    expect(womens.advancement).toHaveLength(12 + 8 + 4 + 8 + 4 + 2);
    expect(womens.objectives['stage6/G1']).toEqual(['CHAMPION,1', 'REACH_FINALS,0']);
  });

  it("gives the competition its original's rules, without what says which real competition it is", () => {
    const own = (model: Model, path: string): string[] => (signature(model, [path]).settings[path] ?? [])
      .filter((row) => !/^(asset_id|nation_id|is_women_competition|schedule_internationaldependency|schedule_seasonstartmonth|advance_teamcompdependency),/.test(row));
    for (const size of LEAGUE_PHASE_SIZES) {
      const { model } = build(size.clubs, size.games);
      expect(own(model, 'UEFA/C9310'), size.original).toEqual(own(stock, size.original));
    }
    // The women's Champions League is a women's competition; a copy of its shape is not.
    expect(setting(stock, resolvePath(stock, 'UEFA/C227')!, 'is_women_competition')).toBe('true');
    const { model, comp } = build(18, 6);
    expect(setting(model, comp, 'is_women_competition')).toBeUndefined();
    expect(setting(model, comp, 'schedule_internationaldependency')).toBeUndefined();
  });

  it('seats the table from one pot, ranked as the original ranks its own unless it is told otherwise', () => {
    expect(LEAGUE_PHASE_POT_SORTS).toEqual(['UEFACOEF', 'TEAMRATING']);
    expect([leaguePhasePotSort(36, 8), leaguePhasePotSort(36, 6), leaguePhasePotSort(18, 6)]).toEqual(['UEFACOEF', 'UEFACOEF', 'TEAMRATING']);
    // The originals: the pot of the 35 clubs that are not the holder, the one pot of 36, the one pot of 18.
    for (const [pot, sort] of [['UEFA/C223/S11/G2', 'UEFACOEF'], ['UEFA/C226/S5/G1', 'UEFACOEF'], ['UEFA/C227/S3/G1', 'TEAMRATING']] as const) {
      expect(settingsAll(stock, resolvePath(stock, pot)!, 'standings_sort'), pot).toEqual([sort]);
    }
    const copy = build(36, 8);
    const pot = copy.model.nodes.get(copy.stages[0]!)!.children[0]!;
    const table = copy.model.nodes.get(copy.stages[1]!)!.children[0]!;
    expect(settingsAll(copy.model, pot, 'standings_sort')).toEqual(['UEFACOEF']);
    expect(slotCount(copy.model, pot)).toBe(36);
    expect((indexes(copy.model).advTo.get(table) ?? []).map((row) => `${row[1]}>${row[3]}`)).toEqual(Array.from({ length: 36 }, (_, i) => `${i + 1}>${i + 1}`));
    const rated = build(36, 8, { potSort: 'TEAMRATING' });
    expect(settingsAll(rated.model, rated.model.nodes.get(rated.stages[0]!)!.children[0]!, 'standings_sort')).toEqual(['TEAMRATING']);
    // The table's own tie-breakers are the original's whatever the pot is ranked by.
    expect(settingsAll(rated.model, rated.stages[1]!, 'standings_sort')).toEqual(['POINTS', 'GOALDIFF', 'GOALSFOR', 'GOALSAWAY', 'WINS', 'UEFACOEF']);
    expect(() => build(36, 8, { potSort: 'POINTS' })).toThrow(/potSort must be one of UEFACOEF, TEAMRATING/);
  });

  it('writes every way of entry into the pot, in the order given', () => {
    const fill: FillSpec[] = [
      { comp: '.', places: 1 }, { comp: 'UEFA/ENGL/C201', places: 1, backupLeague: 13 }, { league: 13, top: 4, cap: 4 }, { teams: [1, 9], firstSlot: 17 }, { league: 14 },
    ];
    const { model, comp, stages } = build(18, 6, { fill });
    const pot = model.nodes.get(stages[0]!)!.children[0]!;
    const cup = resolvePath(model, 'UEFA/ENGL/C201')!;
    expect(model.rows.tasks.filter((row) => toInt(row[0]) === comp && row[1] === 'start').map((row) => row.slice(2).join(','))).toEqual([
      `FillFromCompTable,${pot},${comp},1,0`, `FillFromCompTableBackupLeague,${pot},${cup},13,1`, `FillFromLeagueMaxFromCountry,${pot},13,4,4`,
      `FillWithTeam,${pot},17,1,0`, `FillWithTeam,${pot},18,9,0`, `FillFromLeague,${pot},14,0,0`,
    ]);
  });

  it('puts the table on Saturdays a week apart, the knockout like a cup, and each draw on the Friday after the round before', () => {
    const { model, stages } = build(36, 8);
    const [, league, , playoff, , roundOf16, , quarterFinals, , semiFinals, final] = stages as number[];
    const days = (id: number): number[] => (indexes(model).schedule.get(id) ?? []).map((row) => toInt(row[1]));
    const table = model.nodes.get(league!)!.children[0]!;
    expect(days(table)).toEqual([230, 237, 244, 251, 258, 265, 272, 279].map((day) => day + 6 - (230 % 7)));
    expect(days(table).every((day) => day % 7 === 6)).toBe(true);
    expect((indexes(model).schedule.get(table) ?? []).every((row) => row[3] === '18' && row[4] === '18')).toBe(true);
    const rounds = [playoff!, roundOf16!, quarterFinals!, semiFinals!, final!];
    // First game on a Saturday, the return on the Wednesday after next; one game in the final, on the last Saturday of the window.
    expect(rounds.map((id) => days(id).map((day) => day % 7))).toEqual([[6, 3], [6, 3], [6, 3], [6, 3], [6]]);
    expect(days(final!)).toEqual([510 - ((510 % 7) + 1) % 7]);
    const drawDay = (id: number): number => toInt(setting(model, id, 'schedule_stage_draw_date'));
    expect(drawDay(league!)).toBe(days(table)[0]! - 1);
    expect(drawDay(playoff!)).toBe(days(table)[7]! + 6);
    [roundOf16!, quarterFinals!, semiFinals!].forEach((id, r) => {
      const before = rounds[r]!;
      expect(drawDay(id), `round ${r + 1}`).toBe(days(before)[1]! + 2);
      expect(drawDay(id) % 7).toBe(5);
      expect(drawDay(id)).toBeLessThan(days(id)[0]!);
    });
    expect(setting(model, final!, 'schedule_stage_draw_date')).toBeUndefined();
    // The women's Champions League names no day for a draw, so a copy of it does not either.
    const small = build(18, 6);
    expect(small.stages.filter((id) => setting(small.model, id, 'schedule_stage_draw_date') !== undefined)).toEqual([]);
  });

  it('exports with no error in every size, with only the name left to add', () => {
    for (const size of LEAGUE_PHASE_SIZES) {
      const what = `${size.clubs} clubs, ${size.games} games`;
      const { model } = build(size.clubs, size.games);
      const result = prepareExport(model, { db, nameOverrides: { TrophyName_Abbr15_9310: 'Test' } });
      expect(result.issues.filter((i) => i.sev === 'error'), what).toEqual([]);
      expect(result.issues.filter((i) => i.sev === 'warn').map((i) => i.code), what).toEqual(['name.missing']);
      expect(result.files, what).not.toBeNull();
    }
  });

  it('is played to the end by the dry run in every size, with one note: a key the dry run does not apply', () => {
    for (const size of LEAGUE_PHASE_SIZES) {
      const what = `${size.clubs} clubs, ${size.games} games`;
      const { model, comp } = build(size.clubs, size.games);
      const sim = simulate(model, db, { seed: 1, seasons: 1 });
      const season = sim.seasons[0]!;
      expect(season.comps.get(comp)!.status, what).toBe('played');
      expect(season.comps.get(comp)!.champion, what).not.toBeNull();
      // Every club's games in the table, then two games a tie in every round but the final.
      const twoLegTies = size.playoff / 2 + size.ties.slice(0, -1).reduce((sum, ties) => sum + ties, 0);
      expect(season.matches.filter((match) => match.comp === comp), what).toHaveLength((size.clubs * size.games) / 2 + 2 * twoLegTies + 1);
      expect(simFindings(sim).filter((finding) => finding.comp === comp).map((finding) => finding.code), what).toEqual(['rule.ignored']);
    }
  });

  it('has no other size', () => {
    expect(() => build(32, 8)).toThrow(/pick the nearest stock format/);
    expect(() => build(36, 10)).toThrow(/pick the nearest stock format/);
  });
});
