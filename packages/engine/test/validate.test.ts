/**
 * The validator: stock must be clean, and every rule of CLAUDE.md §5 must fire on
 * a file that breaks it. Each case changes one thing in a small valid set.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addPrototypeCompetition, addNode, addRows, countIssues, DEFAULT_LIMITS, parse, parseLimits, prepareExport, removeNode,
  renumber, resolvePath, serialize, validate, type CompdataFiles, type DbLookup, type Issue, type IssueCode,
  type ValidateOptions,
} from '../src/index.ts';
import { beyondStock, crlf, REPO, stockFiles, stockModel, tinyFiles } from './helpers.ts';

type Tiny = ReturnType<typeof tinyFiles>;

/** Validate tiny after changing some of its files. */
function check(change: (files: Tiny) => void | CompdataFiles, opts: ValidateOptions = {}): Issue[] {
  const files = tinyFiles();
  const replaced = change(files);
  return validate(parse(replaced ?? files), opts);
}
const codes = (issues: Issue[]): IssueCode[] => issues.map((i) => i.code);
const only = (issues: Issue[], code: IssueCode): Issue[] => issues.filter((i) => i.code === code);
const replaceLine = (text: string, from: string, to: string): string => {
  expect(text.includes(from + '\r\n'), `fixture has no line "${from}"`).toBe(true);
  return text.replace(from + '\r\n', to === '' ? '' : to + '\r\n');
};

describe('validate: clean data', () => {
  it('stock FC 27 has no error and no warning, and four notes about its third-placed clubs', () => {
    // The notes are the EURO's and the World Cup's (KNOCKOUT.md, validate-knockout.test.ts): they are true of the game itself.
    expect(validate(stockModel()).map((i) => `${i.sev} ${i.code}`)).toEqual(['info ko.out', 'info ko.out', 'info ko.rematch', 'info ko.rematch']);
  });

  it('the small test set has no issues', () => {
    expect(check(() => {})).toEqual([]);
  });

  it('never changes the model', () => {
    const m = stockModel();
    validate(m);
    expect(serialize(m)).toEqual(stockFiles());
  });
});

describe('validate: files', () => {
  it('[E] a missing file', () => {
    const issues = check((f) => {
      const { weather: _w, ...rest } = f;
      return rest;
    });
    expect(issues).toEqual([{ sev: 'error', code: 'file.missing', file: 'weather', id: null, msg: 'weather.txt is missing (a compdata set is 11 files)' }]);
  });

  it('[E] no compobj.txt: one clear error instead of thousands', () => {
    const issues = check((f) => {
      const { compobj: _c, ...rest } = f;
      return rest;
    });
    expect(codes(issues)).toEqual(['file.missing', 'compobj.empty']);
  });

  it('[W] mixed line endings', () => {
    const issues = check((f) => { f.compids = '3\r\n6\n'; });
    expect(issues).toMatchObject([{ sev: 'warn', code: 'file.mixed-eol', file: 'compids' }]);
  });

  it('[E] a row that is too short, or blank', () => {
    const issues = check((f) => { f.standings += '5\r\n\r\n'; });
    expect(only(issues, 'row.too-short').map((i) => i.msg)).toEqual(['Line 7 has 1 column, expected 2', 'Line 8 is blank']);
    expect(issues.every((i) => i.sev === 'error')).toBe(true);
  });

  it('accepts extra columns: unknown columns are preserved, not flagged', () => {
    expect(check((f) => { f.standings = f.standings.replace('5,0\r\n', '5,0,extra\r\n'); })).toEqual([]);
  });
});

describe('validate: structure', () => {
  it('[E] ids not sequential (one issue, however many lines are affected)', () => {
    const issues = check((f) => {
      f.compobj = crlf('0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0', '5,2,ENGL,NationName_14,1');
      return { ...f, settings: '', standings: '', schedule: '', tasks: '', initteams: '', objectives: '', weather: '', compids: '' };
    });
    expect(only(issues, 'compobj.not-sequential')).toMatchObject([{ sev: 'error', line: 3, id: 5 }]);
  });

  it('[E] duplicate ids', () => {
    const issues = check((f) => { f.compobj += '3,3,C99, ,2\r\n'; });
    expect(only(issues, 'compobj.duplicate-id')).toMatchObject([{ sev: 'error', id: 3, line: 9, msg: 'Duplicate id 3 (lines 4 and 9)' }]);
  });

  it('[E] a row that is not a compobj row', () => {
    const issues = check((f) => { f.compobj += 'this is not a row\r\n\r\n'; });
    expect(only(issues, 'compobj.bad-row').map((i) => i.msg)).toEqual([
      'Line 9 is not a compobj row (id, level, short, long, parent): "this is not a row"',
      'Line 10 is blank',
    ]);
  });

  it('[E] parent does not exist', () => {
    const issues = check((f) => { f.compobj = replaceLine(f.compobj, '7,5,G1, ,6', '7,5,G1, ,66'); });
    expect(only(issues, 'compobj.parent-missing')).toMatchObject([{ sev: 'error', id: 7, msg: "G1: parent 66 doesn't exist" }]);
  });

  it('[E] stage whose parent is not a competition', () => {
    const issues = check((f) => { f.compobj = replaceLine(f.compobj, '4,4,S1,FCE_League_Stage,3', '4,4,S1,FCE_League_Stage,2'); });
    expect(only(issues, 'compobj.stage-parent')).toMatchObject([{ sev: 'error', id: 4 }]);
    expect(only(issues, 'compobj.stage-parent')[0]!.msg).toContain('sits under a nation');
  });

  it('[E] group whose parent is not a stage, a group or a pre-season tournament', () => {
    const issues = check((f) => { f.compobj = replaceLine(f.compobj, '5,5,G1, ,4', '5,5,G1, ,3'); });
    expect(only(issues, 'compobj.group-parent')).toMatchObject([{ sev: 'error', id: 5 }]);
    expect(only(issues, 'compobj.group-parent')[0]!.msg).toContain('sits under a competition');
  });

  it('allows a group under a group and under a pre-season tournament (nested sections, level 6)', () => {
    const m = parse(tinyFiles());
    const nested = addNode(m, { level: 5, short: 'NG1', parent: 5 });
    addRows(m, 'standings', [[nested, 0], [nested, 1]]);
    renumber(m);
    expect(m.nodes.get(6)).toMatchObject({ short: 'NG1', level: 5, parent: 5 });
    expect(m.nodes.get(8)).toMatchObject({ short: 'G1', level: 5, parent: 7 }); // the group under the level-6 tournament
    expect(validate(m)).toEqual([]);
  });

  it('[E] a parent loop', () => {
    const issues = check((f) => {
      f.compobj = replaceLine(f.compobj, '6,6,C90001, ,1', '6,6,C90001, ,7');
    });
    expect(only(issues, 'compobj.parent-loop').map((i) => i.id)).toEqual([6, 7]);
  });

  it('[W] file order is not tree order', () => {
    const m = parse(tinyFiles());
    addNode(m, { level: 3, short: 'C14', long: 'TrophyName_Abbr15_14', parent: 2 });
    const issues = validate(m);
    expect(only(issues, 'compobj.not-dfs')).toEqual([
      { sev: 'warn', code: 'compobj.not-dfs', file: 'compobj', id: null, msg: 'compobj.txt is not in tree order; export will renumber' },
    ]);
  });
});

describe('validate: references', () => {
  const cases: [file: keyof Tiny, line: string, code: IssueCode, id: number | null, msgPart: string][] = [
    ['settings', '99,num_games,2', 'ref.missing', 99, "Line 11: object 99 doesn't exist in compobj"],
    ['standings', '99,0', 'ref.missing', 99, "Line 7: group 99 doesn't exist in compobj"],
    ['advancement', '99,1,5,1', 'ref.missing', 99, "Line 1: from-group 99 doesn't exist in compobj"],
    ['advancement', '5,1,98,1', 'ref.missing', 98, "Line 1: to-group 98 doesn't exist in compobj"],
    ['schedule', '99,236,1,2,2,1500', 'ref.missing', 99, "Line 3: stage or group 99 doesn't exist in compobj"],
    ['tasks', '99,start,FillFromLeague,5,13,0,0', 'ref.missing', 99, "Line 5: competition 99 doesn't exist in compobj"],
    ['tasks', '3,start,FillFromLeague,99,13,0,0', 'ref.missing', 99, "Line 5: target 99 doesn't exist in compobj"],
    ['initteams', '99,0,1', 'ref.missing', 99, "Line 3: competition 99 doesn't exist in compobj"],
    ['objectives', '99,CHAMPION,1', 'ref.missing', 99, "Line 2: group 99 doesn't exist in compobj"],
    ['weather', '99,1,80,10,5,0,5,1600,1900', 'ref.missing', 99, "Line 2: nation 99 doesn't exist in compobj"],
    ['compids', '99', 'ref.missing', 99, "Line 3: competition 99 doesn't exist in compobj"],
    ['settings', '3,schedule_forcecomp,99', 'ref.setting-target', 3, "Line 11: schedule_forcecomp -> 99 doesn't exist in compobj"],
    ['tasks', '3,start,FillFromCompTable,5,99,1,0', 'ref.task-param', 3, "Line 5: FillFromCompTable parameter 1 -> 99 doesn't exist in compobj"],
    ['tasks', '3,end,UpdateTable,3,99,1,1', 'ref.task-param', 3, "Line 5: UpdateTable parameter 1 -> 99 doesn't exist in compobj"],
    ['standings', 'abc,0', 'ref.missing', null, 'Line 7: group "abc" is not an id'],
  ];
  for (const [file, line, code, id, msg] of cases) {
    it(`[E] ${file}: ${line}`, () => {
      const issues = check((f) => { f[file] += line + '\r\n'; });
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({ sev: 'error', code, file, id });
      expect(issues[0]!.msg).toBe(msg);
    });
  }

  it('does not treat league ids, team ids or positions as compobj ids', () => {
    // 9999 is nobody's compobj id; as an asset or a team it is none of the validator's structural business
    const issues = check((f) => {
      f.tasks += '3,start,FillWithTeam,5,4,9999,0\r\n3,start,FillFromLeague,5,9999,0,0\r\n';
      f.settings += '7,info_league_promo,9999\r\n7,info_special_team_id,9999\r\n';
    });
    expect(issues).toEqual([]);
    // As a place it is not a compobj id either. It is a place the group does not have, which is a rule of its own (ENTRY.md §7).
    const place = check((f) => { f.tasks += '3,start,FillWithTeam,5,9999,9999,0\r\n'; });
    expect(place.map((i) => `${i.code}: ${i.msg}`)).toEqual(['entry.slot: FillWithTeam puts team 9999 into place 9,999 of C13/S1/G1, which has 4 places']);
  });
});

describe('validate: advancement and standings', () => {
  it('[E] slot beyond the target group', () => {
    const issues = check((f) => { f.advancement = '7,1,5,5\r\n'; });
    expect(issues).toMatchObject([{ sev: 'error', code: 'adv.slot-overflow', id: 5, line: 1 }]);
    expect(issues[0]!.msg).toBe('Line 1: sends a team into slot 5 of C13/S1/G1, which only has 4 slots');
  });

  it('[E] position beyond the source group', () => {
    const issues = check((f) => { f.advancement = '7,3,5,1\r\n'; });
    expect(issues).toMatchObject([{ sev: 'error', code: 'adv.position-overflow', id: 7, line: 1 }]);
    expect(issues[0]!.msg).toBe('Line 1: takes position 3 from C90001/G1, which only has 2 teams');
  });

  it('accepts position 0: a random draw from the pot (CONFIRMED, Samer)', () => {
    expect(check((f) => { f.advancement = '7,0,5,1\r\n7,0,5,2\r\n'; })).toEqual([]);
  });

  it('[W] the same target slot filled twice', () => {
    const issues = check((f) => { f.advancement = '7,1,5,1\r\n7,2,5,1\r\n'; });
    expect(issues).toMatchObject([{ sev: 'warn', code: 'adv.slot-filled-twice', id: 5, line: 2 }]);
    expect(issues[0]!.msg).toBe('Slot 1 of C13/S1/G1 is filled twice (lines 1 and 2)');
  });

  it('[E] position or slot that is not a number', () => {
    expect(codes(check((f) => { f.advancement = '7,first,5,1\r\n'; }))).toEqual(['adv.bad-number']);
  });

  it('[W] standings positions not 0..n-1', () => {
    const issues = check((f) => { f.standings = crlf('5,0', '5,1', '5,3', '5,4', '7,0', '7,1'); });
    expect(issues).toMatchObject([{ sev: 'warn', code: 'standings.not-contiguous', id: 5 }]);
  });
});

describe('validate: competitions', () => {
  it('[I] competition missing from compids, for both level 3 and level 6', () => {
    const issues = check((f) => { f.compids = ''; });
    expect(issues).toMatchObject([
      { sev: 'info', code: 'compids.missing', id: 3, msg: 'C13 is not listed in compids.txt' },
      { sev: 'info', code: 'compids.missing', id: 6 },
    ]);
  });

  it('[W] a stage that is not a SETUP stage and has no schedule rows', () => {
    const issues = check((f) => { f.schedule = '7,190,1,1,1,2000\r\n'; });
    expect(issues).toMatchObject([{ sev: 'warn', code: 'schedule.missing', id: 4 }]);
    expect(issues[0]!.msg).toContain('C13/S1');
  });

  it('a SETUP stage needs no schedule; a schedule on the group counts for its stage', () => {
    expect(check((f) => {
      f.schedule = '7,190,1,1,1,2000\r\n';
      f.settings = replaceLine(f.settings, '4,match_matchsituation,LEAGUE', '4,match_stagetype,SETUP');
    })).toEqual([]);
    expect(check((f) => { f.schedule = '5,236,1,2,2,1500\r\n7,190,1,1,1,2000\r\n'; })).toEqual([]);
  });
});

describe('validate: limits', () => {
  const bigStandings = (group: number, n: number): string => crlf(...Array.from({ length: n }, (_, i) => `${group},${i}`));

  it('[E] a league group with more than 64 slots', () => {
    const issues = check((f) => { f.standings = bigStandings(5, 65) + crlf('7,0', '7,1'); });
    expect(issues).toMatchObject([{ sev: 'error', code: 'limit.league-size', id: 5 }]);
    expect(issues[0]!.msg).toBe('C13/S1/G1 has 65 slots; a league holds at most 64 teams (activeteams.txt)');
    expect(check((f) => { f.standings = bigStandings(5, 64) + crlf('7,0', '7,1'); })).toEqual([]);
  });

  it('a cup pot may be bigger than 64 (stock: Carabao Cup has a 70-team pot)', () => {
    const issues = check((f) => {
      f.standings = bigStandings(5, 70) + crlf('7,0', '7,1');
      f.settings = replaceLine(f.settings, '3,comp_type,LEAGUE', '3,comp_type,CUP');
    });
    expect(issues).toEqual([]);
  });

  it('uses the limits it is given, and ignores limits that are not known yet', () => {
    const limits = { ...DEFAULT_LIMITS, maxTeamsPerLeague: 3, game: { ...DEFAULT_LIMITS.game, COMPOBJECTS: 7 }, maxStagesPerCompetition: 0, maxGroupsPerStage: 0 };
    expect(codes(check(() => {}, { limits })).sort()).toEqual(['limit.game', 'limit.groups', 'limit.league-size', 'limit.stages']);
    expect(check(() => {}, { limits: { ...DEFAULT_LIMITS, maxTeamsPerLeague: null, game: { ...DEFAULT_LIMITS.game, COMPOBJECTS: null } } })).toEqual([]);
  });

  it('rejects a copied league asset even if the donor no longer plays', () => {
    const issues = check(f => { f.compobj = f.compobj.replace(',C13,', ',C1336,'); });
    expect(only(issues, 'asset.league')).toMatchObject([{ sev: 'error', id: 3 }]);
  });

  it('[E] an asset id used by two competitions', () => {
    const issues = check((f) => {
      f.compobj += '8,3,C13,TrophyName_Abbr15_13,2\r\n';
      f.settings += '8,asset_id,13\r\n';
      f.compids = crlf('3', '6', '8');
    });
    expect(only(issues, 'asset.reused')).toMatchObject([{ sev: 'error', id: 8 }]);
    expect(only(issues, 'asset.reused')[0]!.msg).toBe('Asset id 13 is used by 2 competitions: C13 (id 3), C13 (id 8)');
  });

  it('the engine defaults are exactly limits.json', () => {
    const json = JSON.parse(readFileSync(path.join(REPO, 'limits.json'), 'utf8')) as Record<string, unknown>;
    expect(parseLimits(json)).toEqual(DEFAULT_LIMITS);
    expect(Object.keys(json).filter((k) => !k.startsWith('_')).sort()).toEqual(Object.keys(DEFAULT_LIMITS).sort());
    expect(DEFAULT_LIMITS.maxTeamsPerLeague).toBe(64);
    expect(() => parseLimits({ maxTeams: { value: 'lots' } })).toThrow(/must be a number or null/);
    expect(() => parseLimits({ game: { MAX_FCEDATA_STANDINGS: { value: 'lots' } } })).toThrow(/"MAX_FCEDATA_STANDINGS" must be a number or null/);
  });
});

describe('validate: unknown keys and actions', () => {
  it('[W] an unknown settings key is kept and reported once', () => {
    const files = tinyFiles();
    files.settings += '5,brand_new_key,7\r\n7,brand_new_key,6\r\n';
    const m = parse(files);
    const issues = validate(m);
    expect(issues).toMatchObject([{ sev: 'warn', code: 'settings.unknown-key', line: 11 }]);
    expect(issues[0]!.msg).toContain('Unknown setting "brand_new_key" (2 rows, first on line 11)');
    expect(serialize(m).settings).toBe(files.settings);
  });

  it('[W] an unknown task action is kept and reported once', () => {
    const issues = check((f) => { f.tasks += '3,start,FillFromTheMoon,5,7,0,0\r\n'; });
    expect(issues).toMatchObject([{ sev: 'warn', code: 'tasks.unknown-action', line: 5 }]);
  });
});

describe('validate: database rules', () => {
  const db: DbLookup = {
    strings: new Set(['TrophyName_Abbr15_13']),
    leagueIds: new Set([13]),
    teamIds: new Set([1, 2]),
  };

  it('is clean when names, leagues and teams all exist', () => {
    expect(check(() => {}, { db })).toEqual([]);
  });

  it('skips a rule when that part of the database is not loaded', () => {
    expect(check((f) => { f.initteams = '3,0,777\r\n'; }, { db: { strings: db.strings } })).toEqual([]);
  });

  it('[E] competition with no TrophyName_Abbr15_<asset> string', () => {
    const issues = check(() => {}, { db: { ...db, strings: new Set<string>() } });
    expect(issues).toMatchObject([{ sev: 'error', code: 'name.missing', file: 'db', id: 3 }]);
    expect(issues[0]!.msg).toBe('C13: TrophyName_Abbr15_13 is not in the language database, so the competition has no name');
  });

  it('[W] the same, when the project has a local name for it', () => {
    const noStrings = { ...db, strings: new Set<string>() };
    for (const nameOverrides of [{ TrophyName_Abbr15_13: 'Premier League' }, new Map([['TrophyName_Abbr15_13', 'Premier League']])]) {
      const issues = check(() => {}, { db: noStrings, nameOverrides });
      expect(issues).toMatchObject([{ sev: 'warn', code: 'name.missing', id: 3 }]);
    }
    // an override for another competition does not help
    expect(check(() => {}, { db: noStrings, nameOverrides: { TrophyName_Abbr15_14: 'x' } })).toMatchObject([{ sev: 'error' }]);
  });

  it('[E] competition with no asset_id', () => {
    const issues = check((f) => { f.settings = replaceLine(f.settings, '3,asset_id,13', ''); }, { db });
    expect(only(issues, 'name.missing')).toMatchObject([{ sev: 'error', id: 3, msg: 'C13 has no asset_id, so it has no name string' }]);
  });

  it('[E] a league id that is not in leagues.txt, reported once per league', () => {
    const issues = check((f) => {
      f.tasks = f.tasks.replaceAll(',13,0,0', ',9001,0,0');
      f.settings += '7,info_league_promo,9001\r\n7,info_league_releg,0\r\n7,schedule_refcomp,13\r\n';
    }, { db });
    expect(issues).toMatchObject([{ sev: 'error', code: 'league.missing', file: 'tasks', id: 3, line: 1 }]);
    expect(issues[0]!.msg).toBe(
      'League 9001 is not in leagues.txt, so there is nothing to fill from or link to. Used by: ' +
      'FillFromLeague on C13/S1/G1 (tasks line 1); ClearLeagueStats on C13/S1 (tasks line 2); ' +
      'UpdateLeagueStats on C13/S1 (tasks line 3); info_league_promo on C90001/G1 (settings line 11)',
    );
  });

  it('[E] a team id that is not in teams.txt; -1 in initteams means empty', () => {
    const issues = check((f) => {
      f.tasks += '3,start,FillWithTeam,5,1,777,0\r\n';
      f.initteams = crlf('3,0,1', '3,1,-1', '3,2,888');
    }, { db });
    expect(issues).toMatchObject([
      { sev: 'error', code: 'team.missing', file: 'tasks', id: 3, line: 5 },
      { sev: 'error', code: 'team.missing', file: 'initteams', id: 3, line: 3 },
    ]);
    expect(issues[0]!.msg).toBe('Team 777 is not in teams.txt. Used by: FillWithTeam into C13/S1/G1 (tasks line 5)');
  });

  it('[I] info_special_team_id not in teams.txt is only a note (stock has stale ids there)', () => {
    const issues = check((f) => { f.settings += '7,info_special_team_id,315\r\n'; }, { db });
    expect(issues).toMatchObject([{ sev: 'info', code: 'team.missing-special', id: 7, line: 11 }]);
  });
});

describe('prepareExport', () => {
  it('stock: nothing to renumber, no issues, files identical', () => {
    const m = stockModel();
    const result = prepareExport(m);
    expect(result).toMatchObject({ ok: true, errors: 0, warnings: 0, infos: 4 });
    expect(beyondStock(result.issues)).toEqual([]);
    expect(result.renumber.changed).toBe(false);
    expect(result.files).toEqual(stockFiles());
  });

  it('validates the renumbered copy and leaves the working model alone', () => {
    const m = stockModel();
    addPrototypeCompetition(m, resolvePath(m, 'UEFA/ENGL')!, { kind: 'cup', assetId: 9992, teams: 16, koLegs: 2, feedAsset: 13 });
    const working = serialize(m);
    // the working model is flagged as out of tree order...
    expect(codes(beyondStock(validate(m)))).toEqual(['compobj.not-dfs']);
    // ...the export is not, because it is renumbered first
    const result = prepareExport(m);
    expect(beyondStock(result.issues)).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.renumber.refsChanged).toBeGreaterThan(5000);
    expect(parse(result.files!).nodes.size).toBe(1947);
    expect(serialize(m)).toEqual(working);
  });

  it('gives no files while there are errors', () => {
    const m = parse(tinyFiles());
    addRows(m, 'standings', [[4242, 0]]);
    const result = prepareExport(m);
    expect(result).toMatchObject({ ok: false, files: null, errors: 1 });
    expect(codes(result.issues)).toEqual(['ref.missing']);
  });

  it('gives files when there are only warnings', () => {
    const m = parse(tinyFiles());
    addRows(m, 'advancement', [[7, 1, 5, 1], [7, 2, 5, 1]]);
    const result = prepareExport(m);
    expect(result).toMatchObject({ ok: true, errors: 0, warnings: 1 });
    expect(result.files).not.toBeNull();
  });

  it('refuses a stale id that renumbering would turn into a real one', () => {
    const files = { ...tinyFiles(), objectives: crlf('5,CHAMPION,1', '8,CHAMPION,1') };
    const m = parse(files);
    // before: 8 points at nothing, a plain error
    expect(codes(validate(m))).toEqual(['ref.missing']);
    addNode(m, { level: 3, short: 'C14', long: 'TrophyName_Abbr15_14', parent: 2 });
    addRows(m, 'compids', [[9]]);
    addRows(m, 'settings', [[9, 'asset_id', 14]]);
    // after renumbering there are 9 objects (0..8), so "8" would silently become the tournament's group
    const result = prepareExport(m);
    expect(result.ok).toBe(false);
    expect(result.files).toBeNull();
    expect(result.issues).toMatchObject([{ sev: 'error', code: 'ref.captured', file: 'objectives', line: 2, id: 8 }]);
  });

  it('after removing a competition the export is clean again', () => {
    const m = stockModel();
    removeNode(m, resolvePath(m, 'UEFA/ENGL/C414')!);
    // working model: ids have a gap until it is renumbered
    expect(countIssues(validate(m)).errors).toBe(1);
    expect(codes(validate(m))).toContain('compobj.not-sequential');
    const result = prepareExport(m);
    expect(beyondStock(result.issues)).toEqual([]);
    const reparsed = parse(result.files!);
    expect(beyondStock(validate(reparsed))).toEqual([]);
    expect(renumber(reparsed).changed).toBe(false);
  });
});
