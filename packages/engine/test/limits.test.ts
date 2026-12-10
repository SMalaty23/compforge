/**
 * FC 27's compdata limits (limits.ts): Live Editor's numbers, what CompForge counts against each,
 * stock FC 27 against them, the LIVE_EDITOR_LIMITS.json an export writes, and the validator's rules.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  countFor, DEFAULT_LIMITS, FC27_LIMITS, formatLiveEditorLimits, GAME_LIMIT_INFO, GAME_LIMITS, limitLines, limitUses, liveEditorKey, parse,
  parseLimits, parseLiveEditorLimits, raisedLimits, raiseFor, validate, type GameLimit, type Issue, type Limits,
} from '../src/index.ts';
import { crlf, REPO, STOCK_DIR, stockModel, tinyFiles } from './helpers.ts';

/** Live Editor's template for FC 27 (its repository, templates/LIVE_EDITOR_LIMITS.json): the file Samer gave CompForge on 9 Dec 2026. */
const FC27_TEMPLATE = [
  '{',
  '  "MAX_FCEDATA_ACTIVETEAMS": 64,',
  '  "MAX_FCEDATA_ADVANCEMENT": 4500,',
  '  "MAX_FCEDATA_COMPAVGS": 115,',
  '  "MAX_FCEDATA_COMPOBJECTS": 2500,',
  '  "MAX_FCEDATA_COMPTEAMS": 500,',
  '  "MAX_FCEDATA_FIXTURES": 6300,',
  '  "MAX_FCEDATA_SCHEDULING": 8500,',
  '  "MAX_FCEDATA_SCRIPTFUNCS": 1020,',
  '  "MAX_FCEDATA_SETTINGS": 5500,',
  '  "MAX_FCEDATA_STAGEADVANCE": 115,',
  '  "MAX_FCEDATA_STANDINGS": 6000,',
  '  "MAX_FCEDATA_STATISTICS": 28000,',
  '  "MAX_FCEDATA_WEATHER": 420,',
  '  "MAX_FCEDATA_OBJECTIVES": 670,',
  '  "MAX_FCEDATA_STADIUM": 100,',
  '  "MAX_FCEDATA_DEEPSIM": 50',
  '}',
  '',
].join('\n');

const withGame = (game: Partial<Record<GameLimit, number | null>>): Limits => ({ ...DEFAULT_LIMITS, game: { ...DEFAULT_LIMITS.game, ...game } });
const tiny = () => parse(tinyFiles());
const ofLimit = (issues: readonly Issue[]): Issue[] => issues.filter((i) => i.code.startsWith('limit.game'));

describe("FC 27's limits: the numbers", () => {
  it("are Live Editor's template for FC 27, written back byte for byte", () => {
    expect(formatLiveEditorLimits(FC27_LIMITS)).toBe(FC27_TEMPLATE);
    expect(Buffer.byteLength(FC27_TEMPLATE)).toBe(527);
    expect(parseLiveEditorLimits(JSON.parse(FC27_TEMPLATE))).toEqual(FC27_LIMITS);
    expect(GAME_LIMITS.map(liveEditorKey)).toEqual(Object.keys(JSON.parse(FC27_TEMPLATE)));
  });

  it('limits.json has every one, with the reading the engine has', () => {
    const json = JSON.parse(readFileSync(path.join(REPO, 'limits.json'), 'utf8')) as { game: Record<string, { value: number; how: string }> };
    expect(Object.keys(json.game).filter((k) => !k.startsWith('_'))).toEqual(GAME_LIMITS.map(liveEditorKey));
    for (const limit of GAME_LIMITS) {
      expect(json.game[liveEditorKey(limit)]!.value, limit).toBe(FC27_LIMITS[limit]);
      expect(json.game[liveEditorKey(limit)]!.how, limit).toBe(GAME_LIMIT_INFO[limit].reading);
    }
    expect(parseLimits(json).game).toEqual(FC27_LIMITS);
  });

  it('eleven are counted as the wiki says, two by reading, three not at all', () => {
    const by = (reading: string): GameLimit[] => GAME_LIMITS.filter((l) => GAME_LIMIT_INFO[l].reading === reading);
    expect(by('wiki')).toEqual(['ACTIVETEAMS', 'ADVANCEMENT', 'COMPAVGS', 'COMPOBJECTS', 'COMPTEAMS', 'SCHEDULING', 'SCRIPTFUNCS', 'SETTINGS', 'STANDINGS', 'WEATHER', 'OBJECTIVES']);
    expect(by('reading')).toEqual(['STAGEADVANCE', 'STADIUM']);
    expect(by('unknown')).toEqual(['FIXTURES', 'STATISTICS', 'DEEPSIM']);
    for (const limit of by('unknown')) expect(GAME_LIMIT_INFO[limit].count).toEqual({ kind: 'none' });
  });

  it('a LIVE_EDITOR_LIMITS.json is read strictly', () => {
    expect(parseLiveEditorLimits({ MAX_FCEDATA_STANDINGS: 6500, SOMETHING_ELSE: 'x' })).toEqual({ STANDINGS: 6500 });
    expect(() => parseLiveEditorLimits([])).toThrow(/one JSON object/);
    expect(() => parseLiveEditorLimits({ MAX_FCEDATA_STANDINGS: 0 })).toThrow(/whole number above 0/);
    expect(() => parseLiveEditorLimits({ MAX_FCEDATA_STANDINGS: 6000.5 })).toThrow(/whole number above 0/);
    expect(() => parseLiveEditorLimits({ MAX_FCEDATA_STANDINGS: '6000' })).toThrow(/whole number above 0/);
  });
});

describe('FC 27 against its own limits', () => {
  const uses = limitUses(stockModel());
  const count = Object.fromEntries(uses.map((u) => [u.limit, u.count]));

  it('stock has these counts', () => {
    expect(count).toEqual({
      ACTIVETEAMS: 64, ADVANCEMENT: 3838, COMPAVGS: 104, COMPOBJECTS: 1925, COMPTEAMS: 286, FIXTURES: null, SCHEDULING: 7442, SCRIPTFUNCS: 900,
      SETTINGS: 4493, STAGEADVANCE: 104, STANDINGS: 5693, STATISTICS: null, WEATHER: 336, OBJECTIVES: 619, STADIUM: 1, DEEPSIM: null,
    });
  });

  it('a count of rows is the lines of the stock file', () => {
    for (const use of uses) {
      const counted = use.info.count;
      if (counted.kind !== 'rows') continue;
      const lines = readFileSync(path.join(STOCK_DIR, `${counted.file}.txt`), 'utf8').split('\r\n').filter((l) => l !== '').length;
      expect(use.count, counted.file).toBe(lines);
    }
  });

  it('stock passes none, and four have less than a tenth left', () => {
    expect(uses.filter((u) => u.over)).toEqual([]);
    expect(uses.filter((u) => u.close).map((u) => u.limit)).toEqual(['COMPAVGS', 'STAGEADVANCE', 'STANDINGS', 'OBJECTIVES']);
    expect(raisedLimits(uses)).toBeNull();
    // activeteams.txt is passed through untouched: full, and never amber.
    expect(uses.find((u) => u.limit === 'ACTIVETEAMS')).toMatchObject({ count: 64, own: 64, over: false, close: false });
  });

  it('the command line says so in a few lines', () => {
    expect(limitLines(uses)).toEqual([
      "less than a tenth left: compids.txt 104 of 115, competitions 104 of 115 (MAX_FCEDATA_STAGEADVANCE, by CompForge's reading), standings.txt 5,693 of 6,000, objectives.txt 619 of 670",
      'not counted, because nobody knows what they count: MAX_FCEDATA_FIXTURES, MAX_FCEDATA_STATISTICS, MAX_FCEDATA_DEEPSIM',
    ]);
  });

  it('the validator says nothing about them for stock', () => {
    expect(ofLimit(validate(stockModel()))).toEqual([]);
  });
});

describe('a project over a limit', () => {
  it('is raised to the next ten, with at least one to spare', () => {
    expect([raiseFor(9), raiseFor(10), raiseFor(116), raiseFor(6120), raiseFor(6123)]).toEqual([10, 20, 120, 6130, 6130]);
  });

  it("raises it in LIVE_EDITOR_LIMITS.json and keeps every other at FC 27's own number", () => {
    const uses = limitUses(tiny(), withGame({ STANDINGS: 5 }));
    expect(uses.find((u) => u.limit === 'STANDINGS')).toMatchObject({ count: 6, own: 5, over: true, close: false, raiseTo: 10 });
    expect(raisedLimits(uses)).toEqual({ ...FC27_LIMITS, STANDINGS: 10 });
    // A limit limits.json does not know is written at FC 27's own number.
    expect(raisedLimits(limitUses(tiny(), withGame({ STANDINGS: 5, FIXTURES: null })))).toEqual({ ...FC27_LIMITS, STANDINGS: 10 });
  });

  it('counts competitions and one key of settings.txt', () => {
    expect(countFor(tiny(), { kind: 'competitions' })).toBe(2);
    const files = tinyFiles();
    files.settings += crlf('4,match_stadium,155');
    expect(countFor(parse(files), { kind: 'setting', key: 'match_stadium' })).toBe(1);
    expect(countFor(tiny(), { kind: 'none' })).toBeNull();
  });

  it('[W] is a warning that the export raises it and the game needs Live Editor', () => {
    const issues = ofLimit(validate(tiny(), { limits: withGame({ STANDINGS: 5 }) }));
    expect(issues).toEqual([{
      sev: 'warn', code: 'limit.game', file: 'standings', id: null,
      msg: 'standings.txt has 6 rows; FC 27 holds 5 (MAX_FCEDATA_STANDINGS). An export raises it to 10 in LIVE_EDITOR_LIMITS.json, so the game needs Live Editor',
    }]);
  });

  it('[W] with a LIVE_EDITOR_LIMITS.json that raises it far enough, still a warning', () => {
    const issues = ofLimit(validate(tiny(), { limits: withGame({ STANDINGS: 5 }), raised: { STANDINGS: 6 } }));
    expect(issues).toMatchObject([{ sev: 'warn', code: 'limit.game', msg: expect.stringContaining('LIVE_EDITOR_LIMITS.json raises it to 6, so the game needs Live Editor') }]);
  });

  it('[E] with a LIVE_EDITOR_LIMITS.json that does not raise it far enough, or lowers it', () => {
    expect(ofLimit(validate(tiny(), { limits: withGame({ STANDINGS: 5 }), raised: { STANDINGS: 5 } }))).toMatchObject([{ sev: 'error', code: 'limit.game-raised' }]);
    const lowered = ofLimit(validate(tiny(), { raised: { STANDINGS: 4 } }));
    expect(lowered).toEqual([{
      sev: 'error', code: 'limit.game-raised', file: 'standings', id: null,
      msg: "standings.txt has 6 rows; LIVE_EDITOR_LIMITS.json raises MAX_FCEDATA_STANDINGS to 4 only, below FC 27's own 6,000, so the game cannot hold them even with Live Editor",
    }]);
  });

  it('[I] a count by reading is only a note, whatever goes with the files', () => {
    const files = tinyFiles();
    files.settings += crlf('4,match_stadium,155', '7,match_stadium,155');
    const model = parse(files);
    const notes = ofLimit(validate(model, { limits: withGame({ STADIUM: 1 }) }));
    expect(notes).toEqual([{
      sev: 'info', code: 'limit.game-reading', file: 'settings', id: null,
      msg: "settings.txt has 2 match_stadium rows; by CompForge's reading of what MAX_FCEDATA_STADIUM counts, FC 27 holds 1. Nobody knows what it counts, so nothing is held for it, and an export raises it to 10 in LIVE_EDITOR_LIMITS.json all the same.",
    }]);
    expect(ofLimit(validate(model, { limits: withGame({ STADIUM: 1 }), raised: { STADIUM: 1 } })).map((i) => i.sev)).toEqual(['info']);
    expect(raisedLimits(limitUses(model, withGame({ STADIUM: 1 })))).toEqual({ ...FC27_LIMITS, STADIUM: 10 });
  });
});
