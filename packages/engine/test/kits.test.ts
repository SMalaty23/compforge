/**
 * Painted kits (CLAUDE.md §10): the row of `teamkits` that goes with a kit the kit maker
 * paints, and the list of kits an export asks it to paint.
 *
 * Checked against the reference tables: the sample kit painted as itself is the sample's own
 * row again, and a club with painted kits adds its rows to the table and changes no other.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addClub, applyDbOperations, checkClub, CLUB_TABLES, clubSquad, columnIndex, formatKitManifest, KIT_CELLS_OF_LIKE_CLUB, KIT_COVERAGE, KIT_NUMBER_DARK, KIT_NUMBER_LIGHT,
  KIT_PATTERNS, KIT_SLOTS, KIT_YEAR, kitManifest, kitRowColors, kitShares, kitSlotName, KITS_DIR, KITS_FILE, KITS_FORMAT, layOverSquad, paintedKit, parseProject, SAMPLE_KIT,
  serializeTable, toInt, validate,
  type ClubKit, type ClubKits, type ClubSpec, type Db, type Table,
} from '../src/index.ts';
import { DB_DIR, loadClubDb, stockModel } from './helpers.ts';

const db = loadClubDb();
const table = (name: string, from: Db = db): Table => from.tables.get(name)!;
const kitsTable = table('teamkits');
const cell = (row: readonly string[], column: string): string => row[columnIndex(kitsTable, column)] ?? '';
const cells = (row: readonly string[], prefix: string): string[] => ['r', 'g', 'b'].map((c) => cell(row, `${prefix}${c}`));
const kitRows = (from: Db, team: number): string[][] => table('teamkits', from).rows.filter((r) => toInt(cell(r, 'teamtechid')) === team);
const differing = (a: readonly string[], b: readonly string[]): string[] => kitsTable.header.filter((_, i) => a[i] !== b[i]);
const onDisk = (name: string): string => readFileSync(path.join(DB_DIR, `${name}.txt`), 'utf8');

const AL_HILAL = 605;
const EGYPT = 111130;
const NEW_TEAM = 20000;
const sampleRow = kitRows(db, SAMPLE_KIT.team).find((r) => toInt(cell(r, 'teamkittypetechid')) === SAMPLE_KIT.slot)!;

/** A club made like `like`, every player under his own name. */
function again(like: number, kits?: ClubKits, teamId = NEW_TEAM, firstPlayer = 88151): ClubSpec {
  const links = table('leagueteamlinks');
  const link = links.rows.find((r) => toInt(r[columnIndex(links, 'teamid')]) === like)!;
  let next = firstPlayer;
  return {
    teamId,
    like,
    name: 'Painted FC',
    leagueId: toInt(link[columnIndex(links, 'leagueid')]),
    tablePosition: 1,
    squad: layOverSquad(clubSquad(db, like), [], { nextPlayerId: () => next++ }).players.map((p) => p.spec),
    ...(kits ? { kits } : {}),
  };
}

const RED = '#cc0000';
const WHITE = '#ffffff';
const BLACK = '#111111';
const kit = (slot: number, more: Partial<ClubKit> = {}): ClubKit => ({ slot, pattern: 'plain', colors: { body: RED, second: WHITE, trim: WHITE, shorts: WHITE }, ...more });
const three = (): ClubKits => ({
  like: SAMPLE_KIT,
  kits: [kit(0), kit(1, { pattern: 'stripes', colors: { body: WHITE, second: RED, trim: BLACK, shorts: BLACK } }), kit(2, { colors: { body: '#1c7a3c' } })],
});

describe('what the stock table says about kits', () => {
  it('has the sample kit once, and its row fits its texture', () => {
    expect(kitRows(db, SAMPLE_KIT.team).filter((r) => toInt(cell(r, 'teamkittypetechid')) === SAMPLE_KIT.slot).length).toBe(1);
    expect(cell(sampleRow, 'teamkitid')).toBe('4667');
    expect(cell(sampleRow, 'year')).toBe(String(SAMPLE_KIT.year));
    // The texture is 93.9% one light grey and 6.1% dark trim and label (the kit maker's measure).
    expect([...cells(sampleRow, 'teamcolorprim'), cell(sampleRow, 'teamcolorprimpercent')]).toEqual(['221', '221', '221', '93']);
    expect([...cells(sampleRow, 'teamcolorsec'), cell(sampleRow, 'teamcolorsecpercent')]).toEqual(['30', '30', '30', '6']);
    expect([...cells(sampleRow, 'teamcolortert'), cell(sampleRow, 'teamcolortertpercent')]).toEqual(['222', '222', '222', '99']);
    for (const prefix of ['jerseynumbercolorprim', 'jerseynumbercolorsec', 'jerseynumbercolorter', 'jerseynamecolor', 'jerseynameoutlinecolor', 'shortsnumbercolorprim', 'shortsnumbercolorsec', 'shortsnumbercolorter']) {
      expect(cells(sampleRow, prefix), prefix).toEqual(['12', '12', '12']);
    }
    expect(['jerseytemplateindex', 'jerseycollargeometrytype', 'jerseyrightsleevebadge', 'jerseyleftsleevebadge', 'chestbadge'].map((c) => cell(sampleRow, c))).toEqual(['0', '0', '0', '0', '0']);
  });

  it('has year 0 on every kit, a chest number on national teams and on next to no club', () => {
    expect(kitsTable.rows.every((r) => cell(r, 'year') === String(KIT_YEAR))).toBe(true);
    const links = table('leagueteamlinks');
    const leagueOf = new Map(links.rows.map((r) => [toInt(r[columnIndex(links, 'teamid')]), toInt(r[columnIndex(links, 'leagueid')])]));
    const national = (r: readonly string[]): boolean => [78, 2136].includes(leagueOf.get(toInt(cell(r, 'teamtechid'))) ?? -1);
    const ofTeams = kitsTable.rows.filter((r) => db.teamIds!.has(toInt(cell(r, 'teamtechid'))));
    const chest = (rows: string[][]): number => rows.filter((r) => cell(r, 'jerseyfrontnumberplacementcode') === '1').length;
    const nations = ofTeams.filter(national);
    const clubs = ofTeams.filter((r) => !national(r));
    expect([nations.length, chest(nations)]).toEqual([207, 207]);
    expect([clubs.length, chest(clubs)]).toEqual([2479, 3]);
    // A shirt of one colour has it as both of its colours.
    expect(ofTeams.filter((r) => cells(r, 'teamcolorprim').join() === cells(r, 'teamcolorsec').join()).length).toBe(440);
    // The two colours most numbers are written in.
    const numbers = ofTeams.map((r) => cells(r, 'jerseynumbercolorprim').join());
    expect([numbers.filter((n) => n === '220,220,220').length, numbers.filter((n) => n === '12,12,12').length]).toEqual([1153, 692]);
  });
});

describe('a design, spelled out', () => {
  it('fills in what a kit leaves out', () => {
    expect(paintedKit({ slot: 0, pattern: 'plain', colors: { body: '#CC0000' } })).toEqual({
      slot: 0, pattern: 'plain', colors: { body: RED, second: RED, trim: RED, shorts: RED, number: KIT_NUMBER_LIGHT }, sleeves: 'body', panels: 'body', mirror: false,
    });
    const full: ClubKit = { slot: 3, pattern: 'sash', colors: { body: WHITE, second: RED, trim: BLACK, shorts: BLACK, number: '#123456' }, sleeves: 'second', panels: 'second', mirror: true };
    expect(paintedKit(full)).toEqual(full);
  });

  it('writes numbers light on a dark shirt and dark on a light one', () => {
    const number = (colors: ClubKit['colors'], pattern: ClubKit['pattern'] = 'plain'): string => paintedKit({ slot: 0, pattern, colors }).colors.number;
    expect(number({ body: WHITE })).toBe(KIT_NUMBER_DARK);
    expect(number({ body: '#ffd700' })).toBe(KIT_NUMBER_DARK);
    expect(number({ body: RED })).toBe(KIT_NUMBER_LIGHT);
    expect(number({ body: '#0a1e5a' })).toBe(KIT_NUMBER_LIGHT);
    // A pattern that runs down the back: the number has to be read on both colours.
    expect(number({ body: RED, second: WHITE }, 'stripes')).toBe(KIT_NUMBER_DARK);
    expect(number({ body: RED, second: BLACK }, 'hoops')).toBe(KIT_NUMBER_LIGHT);
    // A chevron is on the front only.
    expect(number({ body: RED, second: WHITE }, 'chevron')).toBe(KIT_NUMBER_LIGHT);
    expect(kitRowColors(paintedKit(kit(0, { colors: { body: RED, shorts: WHITE } }))).shortsNumber).toBe(KIT_NUMBER_DARK);
    expect(kitRowColors(paintedKit(kit(0, { colors: { body: WHITE, shorts: BLACK } }))).shortsNumber).toBe(KIT_NUMBER_LIGHT);
  });

  it('says what is wrong with a kit', () => {
    const refuse = (change: object, pattern: RegExp): void => {
      expect(() => paintedKit({ ...kit(0), ...change } as ClubKit, 'the home kit')).toThrow(pattern);
    };
    refuse({ slot: 5 }, /the home kit: the kit slot must be 0 \(home\), 1 \(away\), 2 \(goalkeeper\), 3 \(third\) or 4 \(fourth\), got 5/);
    refuse({ pattern: 'tartan' }, /there is no pattern "tartan"; the patterns are plain, stripes, hoops, halves, sash, chevron/);
    refuse({ colors: { body: 'red' } }, /the body colour "red" is not a colour; write it as #rrggbb/);
    refuse({ colors: {} }, /it has no body colour/);
    refuse({ colors: { body: RED, shorts: '#fff' } }, /the colour of the shorts "#fff" is not a colour/);
    refuse({ colors: undefined }, /"colors" must hold its colours/);
    refuse({ sleeves: 'third' }, /the sleeves are painted in the body colour or the second/);
    refuse({ mirror: 'yes' }, /"mirror" is true or false/);
  });

  it('names the slots', () => {
    expect([0, 1, 2, 3, 4, 7].map(kitSlotName)).toEqual(['home', 'away', 'goalkeeper', 'third', 'fourth', 'kit 7']);
    expect(KIT_SLOTS).toEqual({ home: 0, away: 1, goalkeeper: 2, third: 3, fourth: 4 });
  });
});

describe('how much of a shirt is in each colour', () => {
  it('adds up to 100 whatever the design', () => {
    for (const pattern of KIT_PATTERNS) {
      for (const sleeves of ['body', 'second'] as const) {
        for (const panels of ['body', 'second'] as const) {
          const shares = kitShares({ pattern, sleeves, panels });
          expect(shares.body + shares.second + shares.trim + shares.label, `${pattern} ${sleeves} ${panels}`).toBeCloseTo(100, 9);
          expect(shares.body, `${pattern} ${sleeves} ${panels}`).toBeGreaterThan(50);
        }
      }
    }
    expect(kitShares({ pattern: 'plain', sleeves: 'body', panels: 'body' })).toEqual({ body: 93.92, second: 0, trim: 4.79, label: 1.29 });
    expect(kitShares({ pattern: 'hoops', sleeves: 'body', panels: 'body' }).second).toBeCloseTo(KIT_COVERAGE.pattern.hoops + KIT_COVERAGE.patternOnSleeves.hoops, 9);
    // Sleeves in the second colour are that colour whole: the rings of a hooped shirt are not counted twice.
    expect(kitShares({ pattern: 'hoops', sleeves: 'second', panels: 'second' }).second).toBeCloseTo(KIT_COVERAGE.pattern.hoops + KIT_COVERAGE.sleeves + KIT_COVERAGE.panels, 9);
  });

  it('gives the sample kit its own row back: 93 and 6', () => {
    const own = kitRowColors(paintedKit({ slot: 1, pattern: 'plain', colors: { body: '#dddddd', trim: '#1e1e1e', shorts: '#dedede' } }));
    expect(own).toEqual({ prim: '#dddddd', primPercent: 93, sec: '#1e1e1e', secPercent: 6, shorts: '#dedede', number: KIT_NUMBER_DARK, shortsNumber: KIT_NUMBER_DARK });
  });

  it('names the two colours a shirt has most of', () => {
    const colors = (more: Partial<ClubKit>): string => {
      const c = kitRowColors(paintedKit(kit(0, more)));
      return `${c.prim} ${c.primPercent}, ${c.sec} ${c.secPercent}`;
    };
    // One colour: it is both, as in stock.
    expect(colors({ colors: { body: RED } })).toBe(`${RED} 100, ${RED} 100`);
    // Stripes in white with black trim: the trim is the third colour and is not named.
    expect(colors({ pattern: 'stripes', colors: { body: RED, second: WHITE, trim: BLACK } })).toBe(`${RED} 80, ${WHITE} 13`);
    // The same with white trim: trim and label count with the stripes.
    expect(colors({ pattern: 'stripes', colors: { body: RED, second: WHITE, trim: WHITE } })).toBe(`${RED} 80, ${WHITE} 19`);
    // A plain shirt whose second colour is not used anywhere: the trim is its second colour.
    expect(colors({ colors: { body: RED, second: WHITE, trim: BLACK } })).toBe(`${RED} 93, ${BLACK} 6`);
    expect(colors({ pattern: 'hoops', sleeves: 'second', panels: 'second', colors: { body: RED, second: WHITE, trim: RED } })).toBe(`${RED} 58, ${WHITE} 41`);
  });
});

describe('addClub with painted kits', () => {
  it('writes the sample kit painted as itself as the sample kit\'s row again', () => {
    // Egypt made again like itself, in the colours of its own away kit.
    const own: ClubKit = { slot: 1, pattern: 'plain', colors: { body: '#dddddd', trim: '#1e1e1e', shorts: '#dedede' } };
    const made = addClub(db, again(EGYPT, { like: SAMPLE_KIT, kits: [{ ...own, slot: 0 }, own] }));
    const rows = kitRows(made, NEW_TEAM);
    expect(rows.map((r) => cell(r, 'teamkittypetechid'))).toEqual(['0', '1']);
    // The armband is the like-club's home kit's (78, type 0); the sample's own is 79, type 1. Both have a chest number.
    expect(differing(sampleRow, rows[1]!).sort()).toEqual(['armbandtype', 'captainarmband', 'teamkitid', 'teamtechid']);
    expect(differing(sampleRow, rows[0]!).sort()).toEqual(['armbandtype', 'captainarmband', 'teamkitid', 'teamkittypetechid', 'teamtechid']);
    expect(['teamkitid', 'teamtechid', 'captainarmband', 'armbandtype', 'jerseyfrontnumberplacementcode'].map((c) => cell(rows[1]!, c))).toEqual(['18986', '20000', '78', '0', '1']);
  });

  const spec = again(AL_HILAL, three());
  const made = addClub(db, spec);
  const rows = kitRows(made, NEW_TEAM);

  it('gives the club a row for each painted kit, in slot order, with the next ids', () => {
    expect(rows.map((r) => [cell(r, 'teamkitid'), cell(r, 'teamtechid'), cell(r, 'teamkittypetechid'), cell(r, 'year')])).toEqual([
      ['18985', '20000', '0', '0'], ['18986', '20000', '1', '0'], ['18987', '20000', '2', '0'],
    ]);
    // Whatever order they are given in.
    const shuffled = addClub(db, again(AL_HILAL, { like: SAMPLE_KIT, kits: [...three().kits].reverse() }));
    expect(kitRows(shuffled, NEW_TEAM)).toEqual(rows);
  });

  it('writes the colours of each design', () => {
    const [home, away, keeper] = rows as [string[], string[], string[]];
    expect([...cells(home, 'teamcolorprim'), cell(home, 'teamcolorprimpercent')]).toEqual(['204', '0', '0', '93']);
    expect([...cells(home, 'teamcolorsec'), cell(home, 'teamcolorsecpercent')]).toEqual(['255', '255', '255', '6']);
    expect(cells(home, 'teamcolortert')).toEqual(['255', '255', '255']);
    expect(cells(home, 'jerseynumbercolorprim')).toEqual(['220', '220', '220']);
    expect(cells(home, 'shortsnumbercolorprim')).toEqual(['12', '12', '12']);
    // Away: white with red stripes, black trim and shorts.
    expect([...cells(away, 'teamcolorprim'), cell(away, 'teamcolorprimpercent')]).toEqual(['255', '255', '255', '80']);
    expect([...cells(away, 'teamcolorsec'), cell(away, 'teamcolorsecpercent')]).toEqual(['204', '0', '0', '13']);
    expect(cells(away, 'teamcolortert')).toEqual(['17', '17', '17']);
    expect(cells(away, 'shortsnumbercolorter')).toEqual(['220', '220', '220']);
    for (const prefix of ['jerseynumbercolorprim', 'jerseynumbercolorsec', 'jerseynumbercolorter', 'jerseynamecolor', 'jerseynameoutlinecolor']) expect(cells(away, prefix), prefix).toEqual(['12', '12', '12']);
    // The goalkeeper's: one colour.
    expect([...cells(keeper, 'teamcolorprim'), cell(keeper, 'teamcolorprimpercent'), ...cells(keeper, 'teamcolorsec'), cell(keeper, 'teamcolorsecpercent')]).toEqual(['28', '122', '60', '100', '28', '122', '60', '100']);
    expect(cells(keeper, 'teamcolortert')).toEqual(['28', '122', '60']);
  });

  it('keeps every other cell the sample kit\'s, but for the chest number and the armband of the like-club', () => {
    const hilalHome = kitRows(db, AL_HILAL).find((r) => cell(r, 'teamkittypetechid') === '0')!;
    const colours = ['teamcolorprim', 'teamcolorsec', 'teamcolortert', 'jerseynumbercolorprim', 'jerseynumbercolorsec', 'jerseynumbercolorter', 'jerseynamecolor', 'jerseynameoutlinecolor', 'shortsnumbercolorprim', 'shortsnumbercolorsec', 'shortsnumbercolorter']
      .flatMap((p) => [`${p}r`, `${p}g`, `${p}b`]);
    const own = new Set(['teamkitid', 'teamtechid', 'teamkittypetechid', 'teamcolorprimpercent', 'teamcolorsecpercent', ...colours, ...KIT_CELLS_OF_LIKE_CLUB]);
    for (const row of rows) {
      expect(differing(sampleRow, row).filter((c) => !own.has(c))).toEqual([]);
      for (const c of KIT_CELLS_OF_LIKE_CLUB) expect(cell(row, c), c).toBe(cell(hilalHome, c));
      // What the sample's row says about the shorts' share stays: no shorts are painted.
      expect(cell(row, 'teamcolortertpercent')).toBe('99');
    }
    // A club kit: no number on the chest, and the armband Al Hilal has. The sample's own are 1, 79 and 1.
    expect(KIT_CELLS_OF_LIKE_CLUB.map((c) => cell(rows[0]!, c))).toEqual(['0', '100', '0']);
    expect(KIT_CELLS_OF_LIKE_CLUB.map((c) => cell(sampleRow, c))).toEqual(['1', '79', '1']);
    // Sewn like the sample, not like Al Hilal's shirt.
    expect(['jerseycollargeometrytype', 'numberfonttype', 'jerseyrightsleevebadge'].map((c) => cell(hilalHome, c))).not.toEqual(['0', '1', '0']);
    expect(['jerseycollargeometrytype', 'numberfonttype', 'jerseyrightsleevebadge'].map((c) => cell(rows[0]!, c))).toEqual(['0', '1', '0']);
  });

  it('has the painted kits and no other, whatever kits the like-club has', () => {
    // A club with a third kit.
    const withThird = db.teamIds!.has(1) && kitRows(db, 1).length > 3 ? 1 : [...db.teamIds!].find((id) => kitRows(db, id).length > 3)!;
    expect(kitRows(db, withThird).length).toBeGreaterThan(3);
    const two = addClub(db, again(withThird, { like: SAMPLE_KIT, kits: [kit(0), kit(1)] }));
    expect(kitRows(two, NEW_TEAM).map((r) => cell(r, 'teamkittypetechid'))).toEqual(['0', '1']);
    // Without painted kits it has the like-club's, as before.
    const plain = addClub(db, again(withThird));
    expect(kitRows(plain, NEW_TEAM).length).toBe(kitRows(db, withThird).length);
  });

  it('adds its rows where they belong and changes nothing else', () => {
    const after = table('teamkits', made);
    const keys = after.rows.map((r) => toInt(cell(r, 'teamtechid')) * 100 + toInt(cell(r, 'teamkittypetechid')));
    expect(keys.every((k, i) => i === 0 || keys[i - 1]! <= k)).toBe(true);
    const ids = after.rows.map((r) => cell(r, 'teamkitid'));
    expect(new Set(ids).size).toBe(ids.length);
    const before = new Set(kitsTable.rows);
    const kept = after.rows.filter((r) => before.has(r));
    expect(after.rows.length - kept.length).toBe(3);
    expect(serializeTable({ ...after, rows: kept })).toBe(onDisk('teamkits'));
    // The loaded table is as it was read.
    expect(serializeTable(kitsTable)).toBe(onDisk('teamkits'));
    // Every other table is what the club would be without painted kits.
    const plain = addClub(db, again(AL_HILAL));
    for (const name of CLUB_TABLES) if (name !== 'teamkits') expect(serializeTable(table(name, made)), name).toBe(serializeTable(table(name, plain)));
  });

  it('passes the validator\'s rules about the tables', () => {
    // (The club is a 19th in the Saudi league here, which the validator does report; that is the league's, not the kits'.)
    const issues = validate(stockModel(), { db: made });
    expect(issues.filter((i) => i.code.startsWith('db.') || i.code.startsWith('squad.'))).toEqual([]);
    expect(validate(stockModel(), { db }).filter((i) => i.code.startsWith('db.') || i.code.startsWith('squad.'))).toEqual([]);
  });

  it('gives a second club the ids after the first one\'s', () => {
    const both = addClub(made, again(112139, { like: SAMPLE_KIT, kits: [kit(0), kit(2)] }, 20001, 88300));
    expect(kitRows(both, 20001).map((r) => [cell(r, 'teamkitid'), cell(r, 'teamkittypetechid')])).toEqual([['18988', '0'], ['18989', '2']]);
    expect(kitRows(both, NEW_TEAM)).toEqual(rows);
  });

  it('says what is wrong with the kits', () => {
    const refuse = (kits: unknown, pattern: RegExp): void => {
      const bad = { ...again(AL_HILAL), kits } as ClubSpec;
      expect(() => checkClub(db, bad)).toThrow(pattern);
      expect(() => addClub(db, bad)).toThrow(pattern);
    };
    refuse({ like: SAMPLE_KIT, kits: [kit(1), kit(2)] }, /addClub: its painted kits have no home kit \(slot 0\), and every team has one/);
    refuse({ like: SAMPLE_KIT, kits: [kit(0), kit(0)] }, /addClub: it has two home kits; a club has one kit for a slot/);
    refuse({ like: SAMPLE_KIT, kits: [] }, /addClub: its painted kits must be a list with at least a home kit/);
    refuse({ like: SAMPLE_KIT, kits: [kit(0), kit(1, { colors: { body: 'white' } })] }, /addClub: the away kit: the body colour "white" is not a colour/);
    refuse({ like: SAMPLE_KIT, kits: [kit(0), { ...kit(1), slot: 9 }] }, /addClub: kit 2 of its painted kits: the kit slot must be 0 \(home\)/);
    refuse({ like: { team: 987654, slot: 1, year: 0 }, kits: [kit(0)] }, /addClub: the sample kit 987654_1_0 has no row in teamkits\.txt, so there is no row to make a painted kit's from/);
    refuse({ like: { team: 111130 }, kits: [kit(0)] }, /addClub: the sample kit of its painted kits must name a team, a kit slot and a year/);
    refuse([kit(0)], /addClub: "kits" must be an object/);
    // Nothing was changed by any of it.
    expect(db.tables.get('teamkits')).toBe(kitsTable);
  });
});

describe('a project that paints kits', () => {
  it('reads a club\'s kits from the project file and writes their rows', () => {
    const spec = again(AL_HILAL, three());
    const project = parseProject(JSON.parse(JSON.stringify({ version: 2, compdata: 'stock', operations: [{ op: 'addClub', spec }] })));
    const { db: next } = applyDbOperations(db, project.operations);
    expect(kitRows(next!, NEW_TEAM)).toEqual(kitRows(addClub(db, spec), NEW_TEAM));
    const bad = { ...spec, kits: { like: SAMPLE_KIT, kits: [kit(1)] } };
    expect(() => applyDbOperations(db, [{ op: 'addClub', spec: bad }])).toThrow(/operation 1 \(addClub\): its painted kits have no home kit/);
  });
});

describe('kits.json: what an export asks the kit maker to paint', () => {
  const clubs = [
    { teamId: 20001, name: 'Zamalek', kits: { like: SAMPLE_KIT, kits: [kit(2, { colors: { body: '#FFD700' } }), kit(0, { colors: { body: WHITE, trim: RED } })] } },
    { teamId: 20002, name: 'No painted kits' },
    { teamId: 20000, name: 'Al Ahly', kits: three() },
  ];

  it('lists every painted kit with nothing left out, the clubs in the order given', () => {
    const manifest = kitManifest(clubs)!;
    expect(manifest.format).toBe(KITS_FORMAT);
    expect(manifest.sample).toEqual(SAMPLE_KIT);
    expect(manifest.kits.map((k) => `${k.team}/${k.slot}/${k.year} ${k.name}`)).toEqual(['20001/0/0 Zamalek', '20001/2/0 Zamalek', '20000/0/0 Al Ahly', '20000/1/0 Al Ahly', '20000/2/0 Al Ahly']);
    expect(manifest.kits[0]).toEqual({
      team: 20001, slot: 0, year: 0, name: 'Zamalek', pattern: 'plain',
      colors: { body: WHITE, second: WHITE, trim: RED, shorts: WHITE, number: KIT_NUMBER_DARK }, sleeves: 'body', panels: 'body', mirror: false,
    });
    expect(manifest.kits[1]!.colors.body).toBe('#ffd700');
  });

  it('is nothing when no club has painted kits', () => {
    expect(kitManifest([])).toBeNull();
    expect(kitManifest([{ teamId: 20002, name: 'No painted kits' }])).toBeNull();
  });

  it('is painted from one sample kit', () => {
    const other = { teamId: 20003, name: 'Other', kits: { like: { team: 1, slot: 0, year: 0 }, kits: [kit(0)] } };
    expect(() => kitManifest([...clubs, other])).toThrow(/the kits of team 20003 \(Other\) are made from the sample kit 1_0_0, and the kits before it from 111130_1_0/);
  });

  it('is written as JSON the kit maker reads', () => {
    const text = formatKitManifest(kitManifest(clubs)!);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.includes('\r')).toBe(false);
    expect(JSON.parse(text)).toEqual(kitManifest(clubs));
    expect([KITS_FILE, KITS_DIR]).toEqual(['kits.json', 'kits']);
  });
});
