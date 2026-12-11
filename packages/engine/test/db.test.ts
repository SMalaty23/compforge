/**
 * FET database exports (CLAUDE.md §4B). Same golden rule as compdata: load -> save
 * unchanged is byte-identical, for every one of the 18 tables.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addLeague, addPrototypeCompetition, buildDb, columnIndex, columnValues, leagueIdProblem, parseTable, prepareExport, resolvePath, serializeTable, stringText,
  toInt, validate,
} from '../src/index.ts';
import { decodeBytes, encodeText, isValidatorTable, loadDbDir } from '../src/node.ts';
import { beyondStock, DB_DIR, loadStockDb, stockModel } from './helpers.ts';

const tableFiles = readdirSync(DB_DIR).filter((f) => f.endsWith('.txt')).sort();

describe('golden: FET DB exports round-trip byte-identical', () => {
  it('has the 18 reference tables', () => {
    expect(tableFiles.length).toBe(18);
  });

  for (const file of tableFiles) {
    it(file, () => {
      const original = readFileSync(path.join(DB_DIR, file));
      const { text, encoding } = decodeBytes(original);
      const table = parseTable(file.slice(0, -4), text);
      const written = encodeText(serializeTable(table), encoding);
      expect(encoding).toBe('utf8');
      expect(table.meta).toEqual({ eol: '\r\n', trailing: true, bom: false, mixedEol: false });
      expect(table.rows.every((r) => r.length === table.header.length)).toBe(true);
      expect(written.length).toBe(original.length);
      expect(written.equals(original)).toBe(true);
    });
  }
});

describe('parseTable / serializeTable', () => {
  it('reads a header row and tab-separated cells, keeping every character', () => {
    const text = 'teamid\tteamname\r\n1\tArsenal\r\n2\tSay "hi", ok\r\n3\t\r\n';
    const t = parseTable('teams', text);
    expect(t.header).toEqual(['teamid', 'teamname']);
    expect(t.rows).toEqual([['1', 'Arsenal'], ['2', 'Say "hi", ok'], ['3', '']]);
    expect(columnIndex(t, 'teamname')).toBe(1);
    expect(columnValues(t, 'teamid')).toEqual(['1', '2', '3']);
    expect(() => columnValues(t, 'nope')).toThrow(/teams: no column "nope"/);
    expect(serializeTable(t)).toBe(text);
  });

  it('round-trips an empty file and a header-only file', () => {
    for (const text of ['', 'a\tb\r\n', 'a\tb', 'a\tb\n1\t2\n']) expect(serializeTable(parseTable('t', text))).toBe(text);
  });
});

describe('the reference database', () => {
  const db = loadStockDb();

  it('loads only what the validator needs when asked to', () => {
    expect([...db.tables.keys()].sort()).toEqual(['languagestrings1', 'languagestrings2', 'leagues', 'leagueteamlinks', 'teams']);
    expect(isValidatorTable('players')).toBe(false);
  });

  it('treats LanguageStrings1 and LanguageStrings2 as one table', () => {
    const one = db.tables.get('languagestrings1')!;
    const two = db.tables.get('languagestrings2')!;
    // file 1 is exactly at FET's 65,536-line cap (header + 65,535 rows)
    expect(one.rows.length + 1).toBe(65536);
    expect(db.strings!.size).toBe(one.rows.length + two.rows.length);
    expect(db.strings!.size).toBe(117094);
    expect(stringText(db, 'TrophyName_Abbr15_201')).toBe('Emirates FA Cup');
    expect(stringText(db, 'NationName_111')).toBe('Egypt');
    expect(stringText(db, 'TeamName_1')).toBe('Arsenal');
    expect(stringText(db, 'no_such_string')).toBeUndefined();
    expect([...db.strings!.keys()].filter((k) => k.startsWith('TrophyName_Abbr15_')).length).toBe(177);
  });

  it('language rows are sorted by hashid across both files, every hash unique (CLAUDE.md §4.9)', () => {
    const hashes = [db.tables.get('languagestrings1')!, db.tables.get('languagestrings2')!]
      .flatMap((t) => columnValues(t, 'hashid'))
      .map((h) => toInt(h));
    expect(hashes.some((h) => Number.isNaN(h))).toBe(false);
    for (let i = 1; i < hashes.length; i++) {
      if (hashes[i - 1]! >= hashes[i]!) throw new Error(`hash order broken at row ${i}: ${hashes[i - 1]} then ${hashes[i]}`);
    }
    expect(hashes[0]).toBeLessThan(0); // signed 32-bit
    expect(hashes.at(-1)).toBeLessThanOrEqual(2147483647);
  });

  it('the string Samer added by hand in FET is not in this export yet', () => {
    // asset id 9001 = Egyptian Premier League is reserved; FET gave it hashid 1126293094 (CLAUDE.md §4.9)
    expect(db.strings!.has('TrophyName_Abbr15_9001')).toBe(false);
  });

  it('knows the leagues and the teams', () => {
    expect(db.leagueIds!.size).toBe(57);
    expect(db.leagueIds!.has(13)).toBe(true);
    expect(db.teamIds!.size).toBe(870);
    expect(Math.min(...db.teamIds!)).toBe(1);
    expect(Math.max(...db.teamIds!)).toBe(132891);
  });

  it('Egypt is nation 111 in confederation 3 (CLAUDE.md §4.10)', () => {
    const nations = loadDbDir(DB_DIR, (n) => n === 'nations').db.tables.get('nations')!;
    const egypt = nations.rows.find((r) => r[columnIndex(nations, 'nationid')] === '111')!;
    expect(egypt[columnIndex(nations, 'nationname')]).toBe('Egypt');
    expect(egypt[columnIndex(nations, 'confederation')]).toBe('3');
  });

  it('buildDb leaves out lookups whose table was not loaded', () => {
    const partial = buildDb([parseTable('leagues', 'leagueid\tleaguename\r\n13\tPremier League\r\n')]);
    expect(partial.leagueIds).toEqual(new Set([13]));
    expect(partial.strings).toBeUndefined();
    expect(partial.teamIds).toBeUndefined();
  });
});

describe('validate: stock against the real database', () => {
  const db = loadStockDb();

  it('every stock competition has a name, every league and team it uses exists', () => {
    const issues = validate(stockModel(), { db });
    expect(issues.filter((i) => i.sev !== 'info')).toEqual([]);
  });

  it('the only notes about the database are three stale info_special_team_id values that ship with the game', () => {
    const issues = beyondStock(validate(stockModel(), { db }));
    expect(issues.map((i) => i.code)).toEqual(['team.missing-special', 'team.missing-special', 'team.missing-special']);
    expect(issues.map((i) => /info_special_team_id (\d+)/.exec(i.msg)![1])).toEqual(['315', '100765', '100767']);
    // both on the Europa League and Conference League entry groups
    for (const i of issues) expect(i.msg).toContain('On: C224/S1/G1 (settings line');
    for (const i of issues) expect(i.msg).toContain('C226/S1/G1 (settings line');
    expect(stringText(db, 'TeamName_315')).toBe('CSKA Moskva');
  });

  it('a new league needs its name string, its leagues.txt row and its clubs before it can be exported', () => {
    const m = stockModel();
    // asset id 9001 is reserved for the Egyptian Premier League; CAF has no nations in stock
    addPrototypeCompetition(m, resolvePath(m, 'CAF')!, { kind: 'league', assetId: 9001, teams: 18, legs: 2 });

    const blocked = prepareExport(m, { db });
    expect(blocked.ok).toBe(false);
    expect(blocked.files).toBeNull();
    expect(blocked.issues.filter((i) => i.sev === 'error').map((i) => i.code)).toEqual(['name.missing', 'league.missing']);
    expect(blocked.issues.find((i) => i.code === 'league.missing')!.msg).toContain('League 9001 is not in leagues.txt');

    // a local display name turns the missing string into a warning; the league row is still required
    const withName = prepareExport(m, { db, nameOverrides: { TrophyName_Abbr15_9001: 'Egyptian Premier League' } });
    expect(withName.issues.filter((i) => i.sev !== 'info').map((i) => `${i.sev} ${i.code}`)).toEqual(['warn name.missing', 'error league.missing']);

    // The row alone is not enough: a league with no clubs fills nothing.
    const errors = (from: typeof db): string[] => prepareExport(m, { db: from, nameOverrides: { TrophyName_Abbr15_9001: 'Egyptian Premier League' } })
      .issues.filter((i) => i.sev === 'error').map((i) => `${i.code}: ${i.msg}`);
    const row = { leagueId: 9001, like: 350, countryId: 111, level: 1, name: 'Egypt Premier League (1)' };
    const restOfWorld = columnValues(db.tables.get('leagueteamlinks')!, 'teamid')
      .filter((_, i) => db.tables.get('leagueteamlinks')!.rows[i]![columnIndex(db.tables.get('leagueteamlinks')!, 'leagueid')] === '76').map(toInt);
    const none = errors(addLeague(db, { ...row, clubs: [] }));
    expect(none.length).toBe(1);
    expect(none[0]).toContain('league.empty: League 9001 has no clubs in leagueteamlinks.txt, so there is nobody to fill from. Used by: FillFromLeague on C9001/S1/G1 (tasks line');
    // Nor are 16 clubs for a table of 18.
    const short = errors(addLeague(db, { ...row, clubs: restOfWorld.slice(0, 16) }));
    expect(short.length).toBe(1);
    expect(short[0]).toContain('league.clubs: C9001/S1/G1 has 18 places, and league 9001 has 16 clubs in leagueteamlinks.txt. FillFromLeague brings every club of the league, so the two must be the same');

    // once the string, the row and 18 clubs exist, the export goes through
    const written = addLeague(db, { ...row, clubs: restOfWorld.slice(0, 18) });
    const ready = { ...written, strings: new Map([...db.strings!, ['TrophyName_Abbr15_9001', 'Egyptian Premier League']]) };
    const ok = prepareExport(m, { db: ready });
    expect(ok.ok).toBe(true);
    expect(ok.warnings).toBe(0);
    expect(ok.files).not.toBeNull();
  });

  it('a league table and its league must be the same size, a cup takes what it has room for', () => {
    // Taking two clubs out of the Scottish Premiership leaves its table of 12 with 10 to fill it.
    const links = db.tables.get('leagueteamlinks')!;
    const scots = columnValues(links, 'teamid').filter((_, i) => links.rows[i]![columnIndex(links, 'leagueid')] === '50').map(toInt);
    const moved = addLeague(db, { leagueId: 9050, like: 50, countryId: 42, level: 2, name: 'Scotland Second (2)', clubs: scots.slice(0, 2) });
    const issues = validate(stockModel(), { db: moved }).filter((i) => i.sev !== 'info');
    const table = issues.filter((i) => i.code === 'league.clubs');
    expect(table.length).toBe(1);
    expect(table[0]!.msg).toContain('C50/S1/G1 has 12 places, and league 50 has 10 clubs');
    // The Scottish cups take the league's clubs too, and are not held to its size (the Belgian cup takes 16 of 18 in stock).
    expect(table[0]!.msg).not.toContain('C219');
    // What a cup may not have is a place nobody comes into (ENTRY.md §7): the Scottish Cup's pot of 12 now gets 10 clubs.
    const rest = issues.filter((i) => i.code !== 'league.clubs');
    expect(rest.map((i) => `${i.sev} ${i.code}: ${i.msg}`)).toEqual([
      'error entry.empty: C219/S1/G1 has 12 places and its fill tasks bring 10 clubs: 2 places have nobody when the season starts',
    ]);
  });
});

describe('FET league fields', () => {
  it.each([['leagues', 'leagueid'], ['leagueteamlinks', 'leagueid'], ['leagueteamlinks', 'prevleagueid']])('checks %s.%s before saving', (name, field) => {
    const check = (value: number) => leagueIdProblem([parseTable(name, [field, value].join('\n'))]);
    expect(check(-1)).toBeNull();
    expect(check(4094)).toBeNull();
    expect(check(-2)).toContain(field);
    expect(check(4095)).toContain(field);
    expect(check(9005)).toContain('4094');
  });
});
