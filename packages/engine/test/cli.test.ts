/**
 * The command line, run in-process against the real stock files. Exports go to a
 * fresh temp folder each time; the reference fixtures are only ever read.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXIT, runCli, STRINGS_TO_ADD, VERSION } from '../src/cli.ts';
import {
  clubNames, clubSquad, columnIndex, CRESTS_FILE, cupFromOptions, EXPORT_DIRS, FILES, FIRST_NEW_PLAYER_ID, KITS_FILE, layOverSquad, leagueFromOptions, NO_ZONES, parse, resolvePath,
  SAMPLE_KIT, SEASON, subtreeIds, teamNameStrings, validate, type ClubSpec, type CupSpec, type ListedPlayer,
} from '../src/index.ts';
import { loadCompdataDir } from '../src/node.ts';
import { beyondStock, crlf, DB_DIR, loadClubDb, loadStockDb, REPO, STOCK_DIR, tinyFiles } from './helpers.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'compforge-cli-'));
beforeEach(() => {
  vi.stubEnv('COMPFORGE_WORLD', path.join(scratch, 'world.db'));
  vi.stubEnv('COMPFORGE_REFRESH_OFFLINE', '1');
});
const languageFiles = ['LanguageStrings1.txt', 'LanguageStrings2.txt', 'competition-assets.json'];
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

afterEach(() => vi.unstubAllEnvs());

let counter = 0;
const freshDir = (): string => path.join(scratch, `out-${++counter}`);

function run(...argv: string[]): { code: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = runCli(argv, { out: (l) => out.push(l), err: (l) => err.push(l), cwd: REPO });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function writeProject(project: unknown): string {
  const file = path.join(scratch, `project-${++counter}.json`);
  writeFileSync(file, JSON.stringify(project, null, 2));
  return file;
}

/** A seeded cup for the 20 Premier League clubs: a first round of 4 ties, then 16 clubs. 27 objects. */
const testCup = (assetId: number): CupSpec =>
  cupFromOptions({ assetId, pairing: 'seeded', enter: [[{ league: 13, clubs: 20 }]], season: SEASON.JUL });

function writeCompdata(files: Record<string, string>): string {
  const dir = freshDir();
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, `${name}.txt`), text);
  return dir;
}

const sameBytes = (a: string, b: string): boolean => readFileSync(a).equals(readFileSync(b));

/** An export is sorted: the compdata files are in one folder of it, the database tables in another. */
const compdataOf = (out: string): string => path.join(out, EXPORT_DIRS.compdata);
const tablesOf = (out: string): string => path.join(out, EXPORT_DIRS.tables);
const COMPDATA_NAMES = FILES.map((f) => `${f}.txt`).sort();

describe('compforge validate', () => {
  it('stock with its database: no errors, no warnings, seven notes', () => {
    const r = run('validate', 'reference/stock');
    expect(r.code).toBe(EXIT.OK);
    expect(r.err).toBe('');
    expect(r.out).toContain('CompForge validate: reference');
    expect(r.out).toContain('11 files, 1,925 objects, 93 competitions + 11 pre-season tournaments');
    expect(r.out).toContain('(found next to the compdata folder): 117,094 strings, 57 leagues, 870 teams');
    expect(r.out).toContain('Limits: limits.json');
    expect(r.out).toContain('0 errors, 0 warnings, 7 notes');
    expect(r.out.match(/NOTE {3}\[settings\]/g)?.length).toBe(3);
  });

  it('--clubs reads the squad tables too and checks them', () => {
    const r = run('validate', 'reference/stock', '--clubs');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('117,094 strings, 57 leagues, 870 teams, 21,623 players');
    expect(r.out).toContain('0 errors, 0 warnings, 7 notes');
  });

  it('--no-db skips the database checks and says so', () => {
    const r = run('validate', 'reference/stock', '--no-db');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Database: skipped (--no-db)');
    expect(r.out).toContain('0 errors, 0 warnings, 4 notes');
  });

  it('--json gives the same result for tools', () => {
    const r = run('validate', 'reference/stock', '--json', '--db', 'reference/db');
    const json = JSON.parse(r.out) as { errors: number; warnings: number; infos: number; issues: { code: string }[] };
    expect(json).toMatchObject({ command: 'validate', errors: 0, warnings: 0, infos: 7 });
    // Four about the third-placed clubs of the EURO and the World Cup (KNOCKOUT.md), three about the database.
    expect(json.issues.map((i) => i.code)).toEqual(['ko.out', 'ko.out', 'ko.rematch', 'ko.rematch', 'team.missing-special', 'team.missing-special', 'team.missing-special']);
  });

  it('exits 1 and lists the problems when there are errors', () => {
    const files = tinyFiles();
    files.standings += '99,0\r\n';
    files.advancement = '7,1,5,1\r\n7,2,5,1\r\n';
    const dir = writeCompdata(files);
    const r = run('validate', dir);
    expect(r.code).toBe(EXIT.ERRORS);
    expect(r.out).toContain('1 error, 1 warning, 0 notes');
    expect(r.out).toContain("ERROR  [standings]    Line 7: group 99 doesn't exist in compobj");
    expect(r.out).toContain('WARN   [advancement]  Slot 1 of C13/S1/G1 is filled twice (lines 1 and 2)');
    expect(r.out).toContain('Database: none given');
  });

  it('shows 15 issues of a kind unless --all is given', () => {
    const files = tinyFiles();
    files.standings += Array.from({ length: 40 }, (_, i) => `${100 + i},0\r\n`).join('');
    const dir = writeCompdata(files);
    const short = run('validate', dir);
    expect(short.out.match(/ERROR/g)?.length).toBe(15);
    expect(short.out).toContain('... and 25 more like this (--all shows every one)');
    expect(run('validate', dir, '--all').out.match(/ERROR/g)?.length).toBe(40);
  });

  it('explains wrong usage and exits 2', () => {
    expect(run('validate').code).toBe(EXIT.USAGE);
    expect(run('validate', 'no/such/folder').err).toContain('compdata folder not found');
    expect(run('frobnicate').err).toContain('unknown command "frobnicate"');
    expect(run('validate', 'reference/stock', '--wat').err).toContain('unknown option --wat');
    expect(run('validate', 'reference/stock', '--db').err).toContain('--db needs a value');
    expect(run('--help').out).toContain('compforge export <project> <out-dir>');
    expect(run('--version').out).toBe(VERSION);
  });
});

describe('compforge export', () => {
  it('a compdata folder with no changes exports as a byte-identical copy', () => {
    const out = freshDir();
    const r = run('export', 'reference/stock', out);
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Result: byte-for-byte the same lines as the source');
    expect(r.out).toContain('Wrote 11 files');
    expect(r.out).toContain(': 11 compdata files in compdata');
    // The compdata has a folder of its own. No table was changed, so there is no folder for tables.
    expect(readdirSync(out)).toEqual(['compdata']);
    expect(readdirSync(compdataOf(out)).sort()).toEqual(COMPDATA_NAMES);
    for (const f of FILES) expect(sameBytes(path.join(compdataOf(out), `${f}.txt`), path.join(STOCK_DIR, `${f}.txt`)), f).toBe(true);
  });

  it('applies project operations, renumbers and writes a set that validates clean', () => {
    const project = writeProject({
      version: 2,
      compdata: STOCK_DIR,
      db: DB_DIR,
      operations: [
        { op: 'addCompetition', parent: 'UEFA/ENGL', spec: testCup(201) },
      ],
    });
    // asset id 201 is the FA Cup: refused before anything is built
    const clash = run('export', project, freshDir());
    expect(clash.code).toBe(EXIT.USAGE);
    expect(clash.err).toContain('operation 1 (addCompetition): asset id 201 is already used');

    const good = writeProject({
      version: 2,
      compdata: STOCK_DIR,
      db: DB_DIR,
      nameOverrides: { TrophyName_Abbr15_9992: 'Test Cup' },
      operations: [
        { op: 'addCompetition', parent: 'UEFA/ENGL', spec: testCup(9992) },
        { op: 'removeNode', node: 'UEFA/ENGL/C414' },
      ],
    });
    const out = freshDir();

    // the new cup has no string in the language DB, only a local name: a warning, so the export waits
    const held = run('export', good, out);
    expect(held.code).toBe(EXIT.WARNINGS_HELD);
    expect(held.out).toContain('Export held: 1 warning');
    expect(existsSync(out)).toBe(false);

    const r = run('export', good, out, '--accept-warnings');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('added cup UEFA/ENGL/C9992 (27 objects)');
    expect(r.out).toContain('removed UEFA/ENGL/C414');
    expect(r.out).toContain('rows of other objects that pointed at it');
    expect(r.out).toMatch(/Renumbered [\d,]+ objects: [\d,]+ lines rewritten in 10 files/);
    expect(r.out).toContain('0 errors, 1 warning, 7 notes');
    expect(r.out).toContain(`1 string to add in FET (${STRINGS_TO_ADD}; hashid 0): TrophyName_Abbr15_9992`);
    expect(r.out).toContain('Wrote 12 files');
    expect(r.out).toContain(`: 11 compdata files in compdata, ${STRINGS_TO_ADD}`);
    // The names to add are neither compdata nor a table: they stay at the top.
    expect(readdirSync(out).sort()).toEqual([...languageFiles, 'compdata', STRINGS_TO_ADD].sort());
    expect(readFileSync(path.join(out, 'LanguageStrings2.txt'), 'utf8')).toContain('TrophyName_9992\tTest Cup\t0\r\n');

    // what was written is a complete, canonical, clean set: it says nothing stock does not say
    const written = parse(loadCompdataDir(compdataOf(out)).files);
    expect(beyondStock(validate(written))).toEqual([]);
    const stock = parse(loadCompdataDir(STOCK_DIR).files);
    const playoffObjects = subtreeIds(stock, resolvePath(stock, 'UEFA/ENGL/C414')!).length;
    expect(playoffObjects).toBe(11);
    expect(written.nodes.size).toBe(1925 + 27 - playoffObjects);
    expect(resolvePath(written, 'UEFA/ENGL/C9992/S6/G1')).toBeDefined();
    expect(resolvePath(written, 'UEFA/ENGL/C414')).toBeUndefined();
    expect(readFileSync(path.join(out, STRINGS_TO_ADD), 'utf8')).toBe('stringid\tsourcetext\thashid\r\nTrophyName_Abbr15_9992\tTest Cup\t0\r\n\r\n');
    expect(readFileSync(path.join(compdataOf(out), 'compobj.txt'), 'latin1').endsWith('\r\n')).toBe(true);
    // activeteams is passed through untouched
    expect(sameBytes(path.join(compdataOf(out), 'activeteams.txt'), path.join(STOCK_DIR, 'activeteams.txt'))).toBe(true);

    // a second run into the same folder needs --overwrite
    const again = run('export', good, out, '--accept-warnings');
    expect(again.code).toBe(EXIT.USAGE);
    expect(again.out).toContain('already has compdata/compobj.txt, ');
    expect(again.out).toContain(`, ${STRINGS_TO_ADD}. Pick an empty folder or pass --overwrite. Nothing was written.`);
    expect(run('export', good, out, '--accept-warnings', '--overwrite').code).toBe(EXIT.OK);
  });

  it('writes a new country with its league: compdata, and the two database tables with the league in them', () => {
    const links = loadStockDb().tables.get('leagueteamlinks')!;
    const restOfWorld = links.rows.filter((r) => r[columnIndex(links, 'leagueid')] === '76').map((r) => Number(r[columnIndex(links, 'teamid')]));
    const league = { op: 'addLeague', spec: { leagueId: 4000, like: 350, countryId: 111, level: 1, name: 'Egypt Premier League (1)', clubs: restOfWorld.slice(0, 18) } };
    const egypt = (operations: unknown[]): string => writeProject({
      version: 2,
      compdata: STOCK_DIR,
      db: DB_DIR,
      nameOverrides: { TrophyName_Abbr15_4000: 'Egyptian Premier League' },
      operations: [
        { op: 'addNation', parent: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } },
        ...operations,
        { op: 'addCompetition', parent: 'CAF/EGYP', spec: leagueFromOptions({ assetId: 4000, teams: 18, games: 2, zones: NO_ZONES, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026 }) },
      ],
    });

    // Without its row the league is not in the database, and nothing is written.
    const without = freshDir();
    const refused = run('export', egypt([]), without, '--accept-warnings');
    expect(refused.code).toBe(EXIT.ERRORS);
    expect(refused.out).toContain('League 4000 is not in leagues.txt');
    expect(existsSync(without)).toBe(false);

    const out = freshDir();
    const r = run('export', egypt([league]), out, '--accept-warnings');
    expect(r.err).toBe('');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain('Changes: 3 operations');
    expect(r.out).toContain('- wrote league 4000 "Egypt Premier League (1)" into leagues.txt, made like league 350, and moved 18 clubs to it in leagueteamlinks.txt');
    expect(r.out).toContain('0 errors, 1 warning, 7 notes');
    expect(r.out).toContain("2 database tables to import in FET (folder squadfiles), with the project's rows in them: leagues.txt, leagueteamlinks.txt");
    expect(r.out).toContain('Wrote 14 files');
    expect(r.out).toContain(`: 11 compdata files in compdata, 2 database tables in squadfiles, ${STRINGS_TO_ADD}`);
    // Sorted: the compdata in one folder, the two tables in the other, the names to add at the top.
    expect(readdirSync(out).sort()).toEqual([...languageFiles, 'compdata', 'squadfiles', STRINGS_TO_ADD].sort());
    expect(readdirSync(compdataOf(out)).sort()).toEqual(COMPDATA_NAMES);
    expect(readdirSync(tablesOf(out)).sort()).toEqual(['leagues.txt', 'leagueteamlinks.txt']);

    // leagues.txt is the reference file with one line more; leagueteamlinks.txt the reference file with 18 cells changed.
    const linesOf = (file: string): string[] => readFileSync(file, 'utf8').split('\r\n');
    const leaguesOut = linesOf(path.join(tablesOf(out), 'leagues.txt'));
    const leaguesIn = linesOf(path.join(DB_DIR, 'leagues.txt'));
    expect(leaguesOut.filter((l) => !leaguesIn.includes(l))).toEqual(['0\t1\t111\t2\t2\t4000\t2\t2\tEgypt Premier League (1)\t7\t0\t0\t0']);
    expect(leaguesOut.length).toBe(leaguesIn.length + 1);
    const linksOut = linesOf(path.join(tablesOf(out), 'leagueteamlinks.txt'));
    const linksIn = linesOf(path.join(DB_DIR, 'leagueteamlinks.txt'));
    expect(linksOut.length).toBe(linksIn.length);
    expect(linksOut.filter((l, i) => l !== linksIn[i]).length).toBe(18);
    // The reference tables themselves are as they were.
    expect(readFileSync(path.join(DB_DIR, 'leagues.txt'), 'utf8')).not.toContain('4000');

    // What was written checks out against the tables that were written with it.
    const again = run('validate', compdataOf(out), '--db', tablesOf(out));
    expect(again.out).toContain('0 errors');
    expect(again.code).toBe(EXIT.OK);

    // A second run into the same folder is stopped by the tables too.
    const stopped = run('export', egypt([league]), out, '--accept-warnings');
    expect(stopped.code).toBe(EXIT.USAGE);
    expect(stopped.out).toContain('squadfiles/leagues.txt, squadfiles/leagueteamlinks.txt');

    // The rows cannot be written without the tables.
    const blind = run('export', egypt([league]), freshDir(), '--no-db');
    expect(blind.code).toBe(EXIT.USAGE);
    expect(blind.err).toContain('operation 2 (addLeague): it writes the leagues table, and no database tables are loaded');
  });

  it('writes clubs that are not in the game: every table a club has rows in', () => {
    const db = loadClubDb();
    const links = db.tables.get('leagueteamlinks')!;
    const restOfWorld = links.rows.filter((r) => r[columnIndex(links, 'leagueid')] === '76').map((r) => Number(r[columnIndex(links, 'teamid')]));
    let nextPlayer = FIRST_NEW_PLAYER_ID;
    const made = (teamId: number, like: number, name: string, tablePosition: number, list: ListedPlayer[]): ClubSpec => {
      const laid = layOverSquad(clubSquad(db, like), list, { nextPlayerId: () => nextPlayer++ });
      return { teamId, like, name, leagueId: 4000, tablePosition, squad: laid.players.map((p) => p.spec) };
    };
    // Made-up clubs. One player has a name the game does not have, so playernames.txt gets a row.
    const first = made(20000, 605, 'Nile City', 17, [{ name: 'Karim Qxzyvarro', number: 1, position: 'GK', nation: null }]);
    const second = made(20001, 112139, 'Delta Stars', 18, []);
    const players = first.squad.length + second.squad.length;
    const names = Object.fromEntries([first, second].flatMap((club) => teamNameStrings(club.teamId, clubNames(club.name, null))));
    const project = (operations: unknown[]): string => writeProject({
      version: 2,
      compdata: STOCK_DIR,
      db: DB_DIR,
      nameOverrides: { TrophyName_Abbr15_4000: 'Egyptian Premier League', ...names },
      operations: [
        { op: 'addNation', parent: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } },
        { op: 'addLeague', spec: { leagueId: 4000, like: 350, countryId: 111, level: 1, name: 'Egypt Premier League (1)', clubs: restOfWorld.slice(0, 16) } },
        ...operations,
        { op: 'addCompetition', parent: 'CAF/EGYP', spec: leagueFromOptions({ assetId: 4000, teams: 18, games: 2, zones: NO_ZONES, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026 }) },
      ],
    });

    // 16 clubs for a table of 18: refused, and nothing is written.
    const short = freshDir();
    const refused = run('export', project([]), short, '--accept-warnings');
    expect(refused.code).toBe(EXIT.ERRORS);
    expect(existsSync(short)).toBe(false);

    const out = freshDir();
    vi.stubEnv('COMPFORGE_KITS_LIBRARY', freshDir());
    const r = run('export', project([{ op: 'addClub', spec: first }, { op: 'addClub', spec: second }]), out, '--accept-warnings');
    expect(r.err).toBe('');
    expect(r.code).toBe(EXIT.OK);
    // The squad tables are read because the project makes clubs.
    expect(r.out).toContain('870 teams, 21,623 players');
    expect(r.out).toContain('Changes: 5 operations');
    expect(r.out).toContain(`- made club 20000 "Nile City" like team 605, with ${first.squad.length} players, in league 4000`);
    expect(r.out).toContain(`- made club 20001 "Delta Stars" like team 112139, with ${second.squad.length} players, in league 4000`);
    expect(r.out).toContain('0 errors, 1 warning, 7 notes');
    expect(r.out).toContain('9 strings to add in FET');
    expect(r.out).toContain("12 database tables to import in FET (folder squadfiles), with the project's rows in them");
    expect(r.out).toContain('Wrote 25 files');
    expect(r.out).toContain(`: 11 compdata files in compdata, 12 database tables in squadfiles, ${STRINGS_TO_ADD}, ${CRESTS_FILE}`);
    // The made clubs are listed for the kit maker, which writes the crest.png of each that the kit library has as l<team id>.png.
    expect(r.out).toContain('No crest.png in the kit library');
    expect(JSON.parse(readFileSync(path.join(out, CRESTS_FILE), 'utf8'))).toEqual({
      format: 'compforge-crests/1', edge: 256, clubs: [{ team: 20000, name: 'Nile City' }, { team: 20001, name: 'Delta Stars' }],
    });
    const tables = [
      'default_mentalities', 'default_teamsheets', 'defaultteamdata', 'formations', 'leagues', 'leagueteamlinks', 'playernames', 'players', 'teamkits', 'teamplayerlinks',
      'teams', 'teamstadiumlinks',
    ];
    expect(readdirSync(out).sort()).toEqual([...languageFiles, 'compdata', CRESTS_FILE, 'squadfiles', STRINGS_TO_ADD].sort());
    expect(readdirSync(compdataOf(out)).sort()).toEqual(COMPDATA_NAMES);
    expect(readdirSync(tablesOf(out)).sort()).toEqual(tables.map((t) => `${t}.txt`).sort());
    expect(readFileSync(path.join(out, STRINGS_TO_ADD), 'utf8').split('\r\n')).toEqual([
      'stringid\tsourcetext\thashid',
      'TrophyName_Abbr15_4000\tEgyptian Premier League\t0',
      'TeamName_20000\tNile City\t0', 'TeamName_Abbr15_20000\tNile City\t0', 'TeamName_Abbr10_20000\tNile City\t0', 'TeamName_Abbr3_20000\tNIL\t0',
      'TeamName_20001\tDelta Stars\t0', 'TeamName_Abbr15_20001\tDelta Stars\t0', 'TeamName_Abbr10_20001\tDelta\t0', 'TeamName_Abbr3_20001\tDEL\t0',
      '', '',
    ]);

    // Every table is the reference file with the clubs' rows more: no line of FET's is gone or changed,
    // but for the 16 clubs that moved to the league.
    const linesOf = (file: string): string[] => readFileSync(file, 'utf8').split('\r\n');
    const more = (table: string): number => {
      const before = new Set(linesOf(path.join(DB_DIR, `${table}.txt`)));
      const after = linesOf(path.join(tablesOf(out), `${table}.txt`));
      expect(after.length - before.size, table).toBeGreaterThan(0);
      return after.filter((l) => !before.has(l)).length;
    };
    expect(more('teams')).toBe(2);
    expect(more('players')).toBe(players);
    expect(more('teamplayerlinks')).toBe(players);
    expect(more('playernames')).toBe(1);
    expect(more('leagueteamlinks')).toBe(2 + 16);
    for (const table of ['teamstadiumlinks', 'formations', 'default_mentalities', 'default_teamsheets', 'defaultteamdata']) expect(more(table), table).toBe(2);
    expect(linesOf(path.join(tablesOf(out), 'teams.txt')).length).toBe(linesOf(path.join(DB_DIR, 'teams.txt')).length + 2);
    // The reference tables themselves are as they were.
    expect(readFileSync(path.join(DB_DIR, 'teams.txt'), 'utf8')).not.toContain('Nile City');
    expect(readFileSync(path.join(DB_DIR, 'playernames.txt'), 'utf8')).not.toContain('Qxzyvarro');

    // What was written checks out against the tables that were written with it, the squads included.
    const again = run('validate', compdataOf(out), '--db', tablesOf(out), '--clubs');
    expect(again.out).toContain(`872 teams, ${(21623 + players).toLocaleString('en-US')} players`);
    expect(again.out).toContain('0 errors');
    expect(again.code).toBe(EXIT.OK);

    // A club cannot be made without the tables.
    const blind = run('export', project([{ op: 'addClub', spec: first }]), freshDir(), '--no-db');
    expect(blind.code).toBe(EXIT.USAGE);
    expect(blind.err).toContain('operation 2 (addLeague): it writes the leagues table, and no database tables are loaded');
  });

  it('lists the real kits of a made club for the kit maker: kits.json, with their rows in teamkits.txt, and says what the others need', () => {
    const db = loadClubDb();
    const links = db.tables.get('leagueteamlinks')!;
    const restOfWorld = links.rows.filter((r) => r[columnIndex(links, 'leagueid')] === '76').map((r) => Number(r[columnIndex(links, 'teamid')]));
    let nextPlayer = FIRST_NEW_PLAYER_ID;
    const laid = layOverSquad(clubSquad(db, 605), [], { nextPlayerId: () => nextPlayer++ });
    // A made-up club with two kits, written the way a project file may have them: away first, capitals in a colour.
    // The home kit has all its pieces; the away kit is a design with nothing else, which is not written.
    const pieces = { reference: 'clubs/20000 Nile City/home.jpg', crest: 'clubs/20000 Nile City/crest.png', maker: 'makers/Puma.png', sponsors: [{ logo: 'sponsors/Nile.png', on: 'front' as const }] };
    const club: ClubSpec = {
      teamId: 20000, like: 605, name: 'Nile City', leagueId: 4000, tablePosition: 18, squad: laid.players.map((p) => p.spec),
      kits: {
        like: SAMPLE_KIT,
        kits: [
          { slot: 1, pattern: 'plain', colors: { body: '#FFFFFF', trim: '#cc0000' } },
          { slot: 0, pattern: 'stripes', colors: { body: '#cc0000', second: '#ffffff', shorts: '#ffffff', number: '#0C0C0C' }, pieces },
        ],
      },
    };
    const project = writeProject({
      version: 2,
      compdata: STOCK_DIR,
      db: DB_DIR,
      nameOverrides: { TrophyName_Abbr15_4000: 'Egyptian Premier League', ...Object.fromEntries(teamNameStrings(club.teamId, clubNames(club.name, null))) },
      operations: [
        { op: 'addNation', parent: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } },
        { op: 'addLeague', spec: { leagueId: 4000, like: 350, countryId: 111, level: 1, name: 'Egypt Premier League (1)', clubs: restOfWorld.slice(0, 17) } },
        { op: 'addClub', spec: club },
        { op: 'addCompetition', parent: 'CAF/EGYP', spec: leagueFromOptions({ assetId: 4000, teams: 18, games: 2, zones: NO_ZONES, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026 }) },
      ],
    });

    const out = freshDir();
    const library = freshDir();
    vi.stubEnv('COMPFORGE_KITS_LIBRARY', library);
    const r = run('export', project, out, '--accept-warnings');
    expect(r.code).toBe(EXIT.ERRORS);
    expect(r.out).toContain('Export incomplete');
    expect(r.out).toContain("1 kit of 1 club not written: a kit is written only when it has all its pieces (KITS.md), so its slot keeps the like-club's kit row.");
    expect(r.out).toContain("    - Nile City (20000): the away kit needs a picture of the real kit, the club's crest, the maker's logo, its sponsors (or that it has none) and the colour of its numbers and names");
    // Eleven tables: every player keeps a name the game has, so playernames.txt is as it was.
    expect(r.out).toContain(`: 11 compdata files in compdata, 11 database tables in squadfiles, ${STRINGS_TO_ADD}, ${KITS_FILE}`);
    // The missing pictures stop the painter, leaving the lists for diagnosis.
    expect(readdirSync(out).sort()).toEqual([...languageFiles, 'compdata', CRESTS_FILE, KITS_FILE, 'squadfiles', STRINGS_TO_ADD].sort());
    const text = readFileSync(path.join(out, KITS_FILE), 'utf8');
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).not.toContain('\r');
    expect(JSON.parse(text)).toEqual({
      format: 'compforge-kits/2',
      sample: { team: 111130, slot: 1, year: 0 },
      // The real kit alone, with everything spelled out: a colour that was left out is the body colour, a sponsor is where most are.
      kits: [
        {
          team: 20000, slot: 0, year: 0, name: 'Nile City', pattern: 'stripes',
          colors: { body: '#cc0000', second: '#ffffff', trim: '#cc0000', shorts: '#ffffff', number: '#0c0c0c' }, sleeves: 'body', panels: 'body', mirror: false,
          reference: pieces.reference, crest: pieces.crest, maker: { logo: 'makers/Puma.png' },
          sponsors: [{ logo: 'sponsors/Nile.png', on: 'front', width: 0.5, at: 0.4 }],
        },
      ],
    });

    // The row that goes with the textures is in the table that goes out with the list. Away and goalkeeper are Al Hilal's rows.
    const [header, ...rows] = readFileSync(path.join(tablesOf(out), 'teamkits.txt'), 'utf8').split('\r\n').map((line) => line.split('\t'));
    const cell = (row: string[], name: string): string => row[header!.indexOf(name)]!;
    const mine = rows.filter((row) => cell(row, 'teamtechid') === '20000');
    const hilal = rows.filter((row) => cell(row, 'teamtechid') === '605');
    expect(mine.map((row) => cell(row, 'teamkittypetechid'))).toEqual(['0', '1', '2']);
    expect(['r', 'g', 'b'].map((c) => cell(mine[0]!, `teamcolorprim${c}`)).join(',')).toBe('204,0,0');
    expect(['r', 'g', 'b'].map((c) => cell(mine[0]!, `teamcolorsec${c}`)).join(',')).toBe('255,255,255');
    expect(cell(mine[0]!, 'jerseyrightsleevebadge')).toBe('4000');
    const apart = (a: string[], b: string[]): string[] => header!.filter((_, i) => a[i] !== b[i]);
    expect(apart(hilal[1]!, mine[1]!)).toEqual(['teamkitid', 'teamtechid']);
    expect(apart(hilal[2]!, mine[2]!)).toEqual(['teamkitid', 'teamtechid']);

    // A second run into the same folder is stopped by the list too.
    const stopped = run('export', project, out, '--accept-warnings');
    expect(stopped.code).toBe(EXIT.USAGE);
    expect(stopped.out).toContain(`, ${STRINGS_TO_ADD}, ${KITS_FILE}, ${CRESTS_FILE}. Pick an empty folder or pass --overwrite. Nothing was written.`);

    // A generated design and a library crest must produce actual PNGs without another command.
    const generated = JSON.parse(readFileSync(project, 'utf8'));
    const kit = generated.operations[2].spec.kits.kits[1];
    kit.generated = true;
    kit.pieces = { crest: pieces.crest };
    // The project-local library wins over unrelated teams with the same IDs in the default library.
    vi.stubEnv('COMPFORGE_KITS_LIBRARY', '');
    const saved = path.join(freshDir(), 'project.json');
    const png = path.join(path.dirname(saved), 'kit-library', pieces.crest);
    mkdirSync(path.dirname(png), { recursive: true });
    const picture = spawnSync(process.env.COMPFORGE_PYTHON || 'python', ['-c',
      'import sys; from PIL import Image, ImageDraw; im=Image.new("RGBA",(256,256)); ImageDraw.Draw(im).ellipse((20,20,236,236),fill="red"); im.save(sys.argv[1])', png]);
    expect(picture.status).toBe(0);
    const dest = freshDir();
    writeFileSync(saved, JSON.stringify(generated));
    const painted = run('export', saved, dest, '--accept-warnings', '--json');
    const report = JSON.parse(painted.out);
    expect(report.exit, report.outcome).toBe(EXIT.OK);
    expect(report.paintReport).toContain('Painted 1 kit');
    for (const file of ['kits/nile city_20000/j0_20000_0.png', 'kits/nile city_20000/home_0_0/jersey/jersey_20000_0_0_color.png', 'crests/l20000.png']) {
      expect(readFileSync(path.join(dest, file)).subarray(1, 4).toString()).toBe('PNG');
    }
  });

  it('refuses to export while there are errors, and writes nothing', () => {
    const files = tinyFiles();
    files.standings += '99,0\r\n';
    const src = writeCompdata(files);
    const out = freshDir();
    const r = run('export', src, out);
    expect(r.code).toBe(EXIT.ERRORS);
    expect(r.out).toContain('Export refused: 1 error to fix first. Nothing was written.');
    expect(existsSync(out)).toBe(false);
  });

  it('never writes into the source or database folder', () => {
    const stock = run('export', 'reference/stock', 'reference/stock', '--overwrite');
    expect(stock.code).toBe(EXIT.USAGE);
    expect(stock.err).toContain('refusing to export into the source folder');
    const db = run('export', 'reference/stock', 'reference/db', '--overwrite');
    expect(db.code).toBe(EXIT.USAGE);
    expect(db.err).toContain('refusing to export into the database folder');
    // same folder through another spelling
    expect(run('export', 'reference/stock', path.join('reference', 'db', '..', 'STOCK')).code).toBe(EXIT.USAGE);
  });

  it('never writes into the source or database folder through one of its own two folders either', () => {
    // An export that was sorted before, read again as the source: its compdata folder is not written over.
    const parent = freshDir();
    const src = path.join(parent, 'compdata');
    mkdirSync(src, { recursive: true });
    const files = tinyFiles();
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(src, `${name}.txt`), text);
    const over = run('export', src, parent, '--no-db', '--overwrite');
    expect(over.code).toBe(EXIT.USAGE);
    expect(over.err).toContain('refusing to export into the source folder');
    for (const [name, text] of Object.entries(files)) expect(readFileSync(path.join(src, `${name}.txt`), 'utf8'), name).toBe(text);
    expect(readdirSync(parent)).toEqual(['compdata']);

    // The same for the tables: the database folder is never the export's folder for tables.
    const tables = path.join(parent, 'squadfiles');
    mkdirSync(tables);
    const db = run('export', 'reference/stock', parent, '--db', tables, '--overwrite');
    expect(db.code).toBe(EXIT.USAGE);
    expect(db.err).toContain('refusing to export into the database folder');
    expect(readdirSync(tables)).toEqual([]);
  });

  it('keeps LF line endings and files without a trailing newline as they were', () => {
    const files = tinyFiles();
    const lf: Record<string, string> = {};
    for (const [name, text] of Object.entries(files)) lf[name] = text.replaceAll('\r\n', '\n').replace(/\n$/, '');
    lf.compids = crlf('3', '6');
    const src = writeCompdata(lf);
    const out = freshDir();
    expect(run('export', src, out, '--no-db').code).toBe(EXIT.OK);
    for (const name of Object.keys(lf)) expect(sameBytes(path.join(compdataOf(out), `${name}.txt`), path.join(src, `${name}.txt`)), name).toBe(true);
  });

  it('reports a broken project file plainly', () => {
    expect(run('export', writeProject({ version: 7, compdata: 'x' }), freshDir()).err).toContain('"version" must be 2');
    expect(run('export', writeProject({ version: 1, compdata: 'x' }), freshDir()).err).toContain('version 1 project, written for the prototype templates');
    expect(run('export', writeProject({ version: 2 }), freshDir()).err).toContain('"compdata" must be the path');
    expect(run('export', writeProject({ version: 2, compdata: STOCK_DIR, operations: [{ op: 'explode' }] }), freshDir()).err)
      .toContain('unknown op "explode"');
    expect(run('export', writeProject({ version: 2, compdata: STOCK_DIR, operations: [{ op: 'removeNode', node: 'UEFA/NOPE' }] }), freshDir()).err)
      .toContain('operation 1 (removeNode): there is no object at "UEFA/NOPE"');
    expect(run('export', 'no-such-project.json', freshDir()).err).toContain('project not found');
  });
});

describe("FC 27's limits on the command line", () => {
  /** A limits.json in which FC 27 holds 5,000 table places in place of 6,000, so stock passes one limit. */
  const lowStandings = (): string => {
    const file = path.join(scratch, `limits-${++counter}.json`);
    writeFileSync(file, JSON.stringify({ game: { MAX_FCEDATA_STANDINGS: { value: 5000 } } }));
    return file;
  };
  const stockCopy = (): string => writeCompdata(Object.fromEntries(FILES.map((f) => [f, readFileSync(path.join(STOCK_DIR, `${f}.txt`), 'utf8')])));

  it('validate says where stock stands against them', () => {
    const r = run('validate', 'reference/stock');
    expect(r.out).toContain("FC 27's limits (Live Editor's names, FC 27's own numbers):");
    expect(r.out).toContain('    less than a tenth left: compids.txt 104 of 115, competitions 104 of 115');
    expect(r.out).toContain('    not counted, because nobody knows what they count: MAX_FCEDATA_FIXTURES, MAX_FCEDATA_STATISTICS, MAX_FCEDATA_DEEPSIM');
    const json = JSON.parse(run('validate', 'reference/stock', '--json').out) as { limits: { key: string; count: number | null; limit: number }[]; liveEditorLimits: unknown };
    expect(json.limits.find((l) => l.key === 'MAX_FCEDATA_STANDINGS')).toMatchObject({ count: 5693, limit: 6000, over: false, close: true });
    expect(json.liveEditorLimits).toBeNull();
  });

  it('validate reads a LIVE_EDITOR_LIMITS.json in the folder as the numbers Live Editor gives the game', () => {
    const dir = stockCopy();
    writeFileSync(path.join(dir, 'LIVE_EDITOR_LIMITS.json'), JSON.stringify({ MAX_FCEDATA_STANDINGS: 5000 }));
    const r = run('validate', dir);
    expect(r.code).toBe(EXIT.ERRORS);
    expect(r.out).toContain('LIVE_EDITOR_LIMITS.json: 1 limit, read as the numbers Live Editor gives the game');
    expect(r.out).toContain("ERROR  [standings]    standings.txt has 5,693 rows; LIVE_EDITOR_LIMITS.json raises MAX_FCEDATA_STANDINGS to 5,000 only, below FC 27's own 6,000");
    writeFileSync(path.join(dir, 'LIVE_EDITOR_LIMITS.json'), '{ not json');
    expect(run('validate', dir).err).toContain('LIVE_EDITOR_LIMITS.json cannot be read');
  });

  it('export holds a project over a limit for its warning, then raises the limit in compdata/LIVE_EDITOR_LIMITS.json', () => {
    const limits = lowStandings();
    const held = run('export', 'reference/stock', freshDir(), '--limits', limits);
    expect(held.code).toBe(EXIT.WARNINGS_HELD);
    expect(held.out).toContain('WARN   [standings]    standings.txt has 5,693 rows; FC 27 holds 5,000 (MAX_FCEDATA_STANDINGS). An export raises it to 5,700 in LIVE_EDITOR_LIMITS.json, so the game needs Live Editor');
    expect(held.out).toContain('    standings.txt 5,693 of 5,000: an export raises MAX_FCEDATA_STANDINGS to 5,700 in LIVE_EDITOR_LIMITS.json, and the game needs Live Editor');

    const out = freshDir();
    const r = run('export', 'reference/stock', out, '--limits', limits, '--accept-warnings');
    expect(r.code).toBe(EXIT.OK);
    expect(r.out).toContain("Wrote 12 files");
    expect(r.out).toContain("LIVE_EDITOR_LIMITS.json in compdata, which raises 1 of FC 27's limits for Live Editor");
    expect(readdirSync(compdataOf(out)).sort()).toEqual(['LIVE_EDITOR_LIMITS.json', ...COMPDATA_NAMES].sort());
    const written = JSON.parse(readFileSync(path.join(compdataOf(out), 'LIVE_EDITOR_LIMITS.json'), 'utf8')) as Record<string, number>;
    expect(written).toMatchObject({ MAX_FCEDATA_STANDINGS: 5700, MAX_FCEDATA_COMPAVGS: 115, MAX_FCEDATA_FIXTURES: 6300 });
    expect(Object.keys(written)).toHaveLength(16);
    // The file is read back as it was meant: the folder validates with the raise, as a warning that the game needs Live Editor.
    const again = run('validate', compdataOf(out), '--limits', limits);
    expect(again.code).toBe(EXIT.OK);
    expect(again.out).toContain('LIVE_EDITOR_LIMITS.json raises it to 5,700, so the game needs Live Editor');
    // A second export into the same folder sees the file there.
    expect(run('export', 'reference/stock', out, '--limits', limits, '--accept-warnings').out).toContain('compdata/LIVE_EDITOR_LIMITS.json');
  });

  it("export writes no LIVE_EDITOR_LIMITS.json while the project is within FC 27's own numbers", () => {
    const out = freshDir();
    const r = run('export', 'reference/stock', out, '--json');
    expect(JSON.parse(r.out)).toMatchObject({ liveEditorLimits: null });
    expect(readdirSync(compdataOf(out))).not.toContain('LIVE_EDITOR_LIMITS.json');
  });
});

describe('the compforge command itself', () => {
  it('runs from the command line through bin/compforge.mjs', () => {
    const bin = path.join(REPO, 'packages', 'engine', 'bin', 'compforge.mjs');
    const r = spawnSync(process.execPath, [bin, 'validate', 'reference/stock', '--no-db'], { cwd: REPO, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('0 errors, 0 warnings, 4 notes');
  });
});
