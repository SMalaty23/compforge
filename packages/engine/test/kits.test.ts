/**
 * Painted kits (CLAUDE.md §10, KITS.md): what a kit has to name before it is written, the row of
 * `teamkits` that goes with a kit the kit maker paints, and the list of kits an export asks it
 * to paint.
 *
 * Samer's rule (KITS.md): every kit must look like the club's real kit, so a kit is written only
 * when it has all its pieces. Checked against the reference tables: the sample kit painted as
 * itself is the sample's own row again, a real kit takes the place of the like-club's row for
 * its slot and changes no other row, and a kit that still needs a piece writes nothing.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addClub, applyDbOperations, checkClub, CLUB_TABLES, clubSquad, columnIndex, CREST_EDGE, crestFileName, crestManifest, CRESTS_DIR, CRESTS_FILE, CRESTS_FORMAT, describeKitNeed,
  describeKitsWaiting, formatCrestManifest, formatKitManifest, isLibraryPath, KIT_CELLS_OF_LIKE_CLUB, KIT_COVERAGE, projectCrests,
  KIT_LEAGUE_PATCH_COLUMN, KIT_NEEDS, KIT_NUMBER_DARK, KIT_NUMBER_LIGHT, KIT_PATTERNS, KIT_SLOTS, KIT_SPONSOR_DEFAULTS, KIT_YEAR, kitManifest, kitNeeds, kitRowColors, kitShares,
  kitSlotName, kitsReport, KITS_DIR, KITS_FILE, KITS_FORMAT, layOverSquad, paintedKit, parseProject, realKit, SAMPLE_KIT, serializeTable, toInt, validate,
  type ClubKit, type ClubKits, type ClubSpec, type Db, type KitPieces, type Table,
} from '../src/index.ts';
import { DB_DIR, loadClubDb, stockModel } from './helpers.ts';

const db = loadClubDb();
const table = (name: string, from: Db = db): Table => from.tables.get(name)!;
const kitsTable = table('teamkits');
const cell = (row: readonly string[], column: string): string => row[columnIndex(kitsTable, column)] ?? '';
const cells = (row: readonly string[], prefix: string): string[] => ['r', 'g', 'b'].map((c) => cell(row, `${prefix}${c}`));
const kitRows = (from: Db, team: number): string[][] => table('teamkits', from).rows.filter((r) => toInt(cell(r, 'teamtechid')) === team);
const slotsOf = (rows: readonly string[][]): string[] => rows.map((r) => cell(r, 'teamkittypetechid'));
const differing = (a: readonly string[], b: readonly string[]): string[] => kitsTable.header.filter((_, i) => a[i] !== b[i]);
const onDisk = (name: string): string => readFileSync(path.join(DB_DIR, `${name}.txt`), 'utf8');

const AL_HILAL = 605;
const SAUDI_LEAGUE = 350;
const EGYPT = 111130;
const ARSENAL = 1;
const NEW_TEAM = 20000;
const FIRST_KIT_ID = 18985;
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
const PIECES: KitPieces = {
  reference: 'clubs/20000 Painted FC/home.jpg',
  crest: 'clubs/20000 Painted FC/crest.png',
  maker: 'makers/Puma.png',
  sponsors: [],
};
/** A design that names nothing but its colours: a draft, which is not written. */
const kit = (slot: number, more: Partial<ClubKit> = {}): ClubKit => ({ slot, pattern: 'plain', colors: { body: RED, second: WHITE, trim: WHITE, shorts: WHITE }, ...more });
/** A kit with all its pieces, which is written. */
const real = (slot: number, more: Partial<ClubKit> = {}): ClubKit => {
  const draft = kit(slot, more);
  return { ...draft, colors: { number: KIT_NUMBER_LIGHT, ...draft.colors }, pieces: { ...PIECES, ...more.pieces } };
};
const three = (): ClubKits => ({
  like: SAMPLE_KIT,
  kits: [
    real(0),
    real(1, { pattern: 'stripes', colors: { body: WHITE, second: RED, trim: BLACK, shorts: BLACK, number: KIT_NUMBER_DARK } }),
    real(2, { colors: { body: '#1c7a3c', number: KIT_NUMBER_LIGHT } }),
  ],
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

  it('has a team\'s kits in slot order, one row for a slot, and the right sleeve the team\'s own league in most rows', () => {
    const seen = new Set<string>();
    for (const r of kitsTable.rows) {
      const key = `${cell(r, 'teamtechid')}/${cell(r, 'teamkittypetechid')}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
    const keys = kitsTable.rows.map((r) => toInt(cell(r, 'teamtechid')) * 100 + toInt(cell(r, 'teamkittypetechid')));
    expect(keys.every((k, i) => i === 0 || keys[i - 1]! < k)).toBe(true);
    const links = table('leagueteamlinks');
    const leagueOf = new Map(links.rows.map((r) => [r[columnIndex(links, 'teamid')]!, r[columnIndex(links, 'leagueid')]!]));
    const ofTeams = kitsTable.rows.filter((r) => db.teamIds!.has(toInt(cell(r, 'teamtechid'))));
    const own = ofTeams.filter((r) => cell(r, KIT_LEAGUE_PATCH_COLUMN) === leagueOf.get(cell(r, 'teamtechid')));
    expect([ofTeams.length, own.length]).toEqual([2686, 1621]);
  });
});

describe('a design, spelled out', () => {
  it('keeps the lower kit colours through export and validates them', () => {
    const colors = { body: RED, number: WHITE, shorts: WHITE, shortsTrim: RED, socks: BLACK, socksTrim: WHITE };
    const design = kit(2, { pattern: 'checks', generated: true, colors });
    const manifest = kitManifest([{ teamId: 20000, name: 'Test', kits: { like: { team: 111130, slot: 1, year: 0 }, kits: [design] } }]);
    expect(manifest?.kits[0]?.colors).toMatchObject(colors);
    expect(() => paintedKit({ ...design, colors: { ...colors, socks: 'bad' } })).toThrow(/sock colour/);
  });

  it('fills in what a kit leaves out', () => {
    expect(paintedKit({ slot: 0, pattern: 'plain', colors: { body: '#CC0000' } })).toEqual({
      slot: 0, pattern: 'plain', colors: { body: RED, second: RED, trim: RED, shorts: RED, number: KIT_NUMBER_LIGHT }, sleeves: 'body', panels: 'body', mirror: false,
    });
    const full: ClubKit = { slot: 3, pattern: 'sash', colors: { body: WHITE, second: RED, trim: BLACK, shorts: BLACK, number: '#123456' }, sleeves: 'second', panels: 'second', mirror: true };
    expect(paintedKit(full)).toEqual(full);
    // The pieces are not part of the design.
    expect(paintedKit({ ...full, pieces: PIECES })).toEqual(full);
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

  it('says what is wrong with its pieces', () => {
    const refuse = (pieces: unknown, pattern: RegExp): void => {
      expect(() => paintedKit({ ...kit(0), pieces } as ClubKit, 'the home kit')).toThrow(pattern);
      expect(() => kitNeeds({ ...kit(0), pieces } as ClubKit, 'the home kit')).toThrow(pattern);
    };
    refuse('crest.png', /the home kit: "pieces" must be an object/);
    refuse({ reference: 'home.jpg' }, /the picture of the real kit "home\.jpg" is not a place in the kit library; write it as clubs\/<the club's folder>\/<a png, jpg, jpeg or webp>/);
    refuse({ crest: 'clubs/20000 Painted FC/crest.jpg' }, /the crest "clubs\/20000 Painted FC\/crest\.jpg" is not a place in the kit library; write it as clubs\/<the club's folder>\/<a png>/);
    refuse({ crest: 'clubs/../crest.png' }, /the crest "clubs\/\.\.\/crest\.png" is not a place/);
    refuse({ maker: 'clubs/20000 Painted FC/puma.png' }, /the maker's logo .* write it as makers\/<a png>/);
    refuse({ maker: 'makers/Puma.png', makerColor: 'gold' }, /the colour of the maker's logo "gold" is not a colour/);
    refuse({ sponsors: 'none' }, /"sponsors" must be a list; an empty one says that the kit has no sponsor/);
    refuse({ sponsors: [{ logo: 'sponsors/WE.png', on: 'chest' }] }, /sponsor 1 is on "chest"; a sponsor is on one of front, back, sleeve_left, sleeve_right/);
    refuse({ sponsors: [{ logo: 'WE.png', on: 'front' }] }, /the logo of sponsor 1 "WE\.png" is not a place in the kit library; write it as sponsors\/<a png>/);
    refuse({ sponsors: [{ logo: 'sponsors/WE.png', on: 'front', width: 2 }] }, /the width of sponsor 1 is a number from 0\.05 to 1, got 2/);
    refuse({ sponsors: [{ logo: 'sponsors/WE.png', on: 'back', at: -0.1 }] }, /the place \("at"\) of sponsor 1 is a number from 0 to 1, got -0\.1/);
    refuse({ sponsors: [{ logo: 'sponsors/WE.png', on: 'front', color: 'white' }] }, /the colour of sponsor 1 "white" is not a colour/);
  });

  it('names the slots', () => {
    expect([0, 1, 2, 3, 4, 7].map(kitSlotName)).toEqual(['home', 'away', 'goalkeeper', 'third', 'fourth', 'kit 7']);
    expect(KIT_SLOTS).toEqual({ home: 0, away: 1, goalkeeper: 2, third: 3, fourth: 4 });
  });
});

describe('what a kit still needs before it is written', () => {
  it('needs a picture of the real kit, the crest, the maker\'s logo, its sponsors and the colour of its numbers', () => {
    expect(kitNeeds(kit(0))).toEqual(['reference', 'crest', 'maker', 'sponsors', 'number']);
    expect(KIT_NEEDS).toEqual(['reference', 'crest', 'maker', 'sponsors', 'number']);
    expect(kitNeeds(real(0))).toEqual([]);
    expect(kitNeeds(real(0, { pieces: { sponsors: undefined } }))).toEqual(['sponsors']);
    expect(kitNeeds({ ...real(0), colors: { body: RED } })).toEqual(['number']);
    expect(kitNeeds({ ...real(0), pieces: { crest: PIECES.crest! } })).toEqual(['reference', 'maker', 'sponsors']);
    expect(KIT_NEEDS.map(describeKitNeed)).toEqual([
      'a picture of the real kit', "the club's crest", "the maker's logo", 'its sponsors (or that it has none)', 'the colour of its numbers and names',
    ]);
  });

  it('says what a club\'s kits still need, kits that need the same once', () => {
    const all = ['reference', 'crest', 'maker', 'sponsors', 'number'] as const;
    expect(describeKitsWaiting([{ slot: 0, needs: [...all] }, { slot: 1, needs: [...all] }, { slot: 2, needs: [...all] }, { slot: 3, needs: ['maker'] }])).toBe(
      "the home, away and goalkeeper kits need a picture of the real kit, the club's crest, the maker's logo, its sponsors (or that it has none) and the colour of its numbers and names; the third kit needs the maker's logo",
    );
    expect(describeKitsWaiting([{ slot: 1, needs: ['crest', 'number'] }])).toBe("the away kit needs the club's crest and the colour of its numbers and names");
    expect(describeKitsWaiting([])).toBe('');
  });

  it('spells a real kit out with its pieces, and gives nothing for a draft', () => {
    expect(realKit(kit(0))).toBeNull();
    const sponsored = real(0, { pieces: { makerColor: '#FFFFFF', sponsors: [{ logo: 'sponsors/WE.png', on: 'front' }, { logo: 'sponsors/Fawry.png', on: 'sleeve_left', width: 0.25, color: '#FFD700' }] } });
    expect(realKit(sponsored)).toEqual({
      ...paintedKit(sponsored),
      reference: PIECES.reference,
      crest: PIECES.crest,
      maker: { logo: PIECES.maker, color: WHITE },
      sponsors: [
        { logo: 'sponsors/WE.png', on: 'front', ...KIT_SPONSOR_DEFAULTS.front },
        { logo: 'sponsors/Fawry.png', on: 'sleeve_left', width: 0.25, at: KIT_SPONSOR_DEFAULTS.sleeve_left.at, color: '#ffd700' },
      ],
    });
  });

  it('knows the places of the kit library', () => {
    expect(isLibraryPath('clubs/20000 Al Ahly/home.webp', 'reference')).toBe(true);
    expect(isLibraryPath('clubs/20000 Al Ahly/home.JPG', 'reference')).toBe(true);
    expect(isLibraryPath('clubs/20000 Al Ahly/crest.png', 'crest')).toBe(true);
    expect(isLibraryPath('makers/Puma.png', 'maker')).toBe(true);
    expect(isLibraryPath('sponsors/WE.png', 'sponsor')).toBe(true);
    for (const bad of ['clubs/20000 Al Ahly/home.gif', 'clubs/home.png', 'clubs/a/b/home.png', 'clubs//home.png', 'clubs/../home.png', 'clubs/a\\b/home.png', 'clubs/a:b/home.png',
      'clubs/a./home.png', 'clubs/ a/home.png', 'clubs/a/.png', '/clubs/a/home.png', 'makers/a/home.png']) {
      expect(isLibraryPath(bad, 'reference'), bad).toBe(false);
    }
    expect(isLibraryPath('makers/Puma.jpg', 'maker')).toBe(false);
    expect(isLibraryPath('sponsors/WE.png', 'maker')).toBe(false);
    expect(isLibraryPath(7, 'crest')).toBe(false);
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

describe('addClub with kits of its own', () => {
  it('writes the sample kit painted as itself as the sample kit\'s row again', () => {
    // Egypt made again like itself, in the colours of its own away kit.
    const own = real(1, { colors: { body: '#dddddd', trim: '#1e1e1e', shorts: '#dedede', number: KIT_NUMBER_DARK } });
    const made = addClub(db, again(EGYPT, { like: SAMPLE_KIT, kits: [{ ...own, slot: 0 }, own] }));
    const rows = kitRows(made, NEW_TEAM);
    // Home and away are its own; the goalkeeper's is Egypt's row.
    expect(slotsOf(rows)).toEqual(['0', '1', '2']);
    // The armband is the like-club's home kit's (78, type 0); the sample's own is 79, type 1. Both have a chest number.
    // The right sleeve names the club's league: the national teams' list, 78.
    expect(differing(sampleRow, rows[1]!).sort()).toEqual(['armbandtype', 'captainarmband', 'jerseyrightsleevebadge', 'teamkitid', 'teamtechid']);
    expect(differing(sampleRow, rows[0]!).sort()).toEqual(['armbandtype', 'captainarmband', 'jerseyrightsleevebadge', 'teamkitid', 'teamkittypetechid', 'teamtechid']);
    expect(['teamkitid', 'teamtechid', 'captainarmband', 'armbandtype', 'jerseyfrontnumberplacementcode', 'jerseyrightsleevebadge'].map((c) => cell(rows[1]!, c))).toEqual(['18986', '20000', '78', '0', '1', '78']);
    const egyptKeeper = kitRows(db, EGYPT).find((r) => cell(r, 'teamkittypetechid') === '2')!;
    expect(differing(egyptKeeper, rows[2]!).sort()).toEqual(['teamkitid', 'teamtechid']);
  });

  const spec = again(AL_HILAL, three());
  const made = addClub(db, spec);
  const rows = kitRows(made, NEW_TEAM);

  it('gives the club a row for each real kit, in slot order, with the next ids', () => {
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

  it('keeps every other cell the sample kit\'s, but for the league\'s patch and the chest number and armband of the like-club', () => {
    const hilalHome = kitRows(db, AL_HILAL).find((r) => cell(r, 'teamkittypetechid') === '0')!;
    const colours = ['teamcolorprim', 'teamcolorsec', 'teamcolortert', 'jerseynumbercolorprim', 'jerseynumbercolorsec', 'jerseynumbercolorter', 'jerseynamecolor', 'jerseynameoutlinecolor', 'shortsnumbercolorprim', 'shortsnumbercolorsec', 'shortsnumbercolorter']
      .flatMap((p) => [`${p}r`, `${p}g`, `${p}b`]);
    const own = new Set(['teamkitid', 'teamtechid', 'teamkittypetechid', 'teamcolorprimpercent', 'teamcolorsecpercent', KIT_LEAGUE_PATCH_COLUMN, ...colours, ...KIT_CELLS_OF_LIKE_CLUB]);
    for (const row of rows) {
      expect(differing(sampleRow, row).filter((c) => !own.has(c))).toEqual([]);
      for (const c of KIT_CELLS_OF_LIKE_CLUB) expect(cell(row, c), c).toBe(cell(hilalHome, c));
      // What the sample's row says about the shorts' share stays: no shorts are painted.
      expect(cell(row, 'teamcolortertpercent')).toBe('99');
      // The club's league on the right sleeve (Samer, 6 Dec 2026); the left stays the sample's 0.
      expect([cell(row, KIT_LEAGUE_PATCH_COLUMN), cell(row, 'jerseyleftsleevebadge')]).toEqual([String(SAUDI_LEAGUE), '0']);
    }
    // A club kit: no number on the chest, and the armband Al Hilal has. The sample's own are 1, 79 and 1.
    expect(KIT_CELLS_OF_LIKE_CLUB.map((c) => cell(rows[0]!, c))).toEqual(['0', '100', '0']);
    expect(KIT_CELLS_OF_LIKE_CLUB.map((c) => cell(sampleRow, c))).toEqual(['1', '79', '1']);
    // Sewn like the sample, not like Al Hilal's shirt, which wears the league on its left sleeve.
    expect(['jerseycollargeometrytype', 'numberfonttype', 'jerseyleftsleevebadge'].map((c) => cell(hilalHome, c))).not.toEqual(['0', '1', '0']);
    expect(['jerseycollargeometrytype', 'numberfonttype', 'jerseyleftsleevebadge'].map((c) => cell(rows[0]!, c))).toEqual(['0', '1', '0']);
  });

  it('keeps the like-club\'s row for every slot that has no real kit', () => {
    // Arsenal has a third kit.
    expect(slotsOf(kitRows(db, ARSENAL))).toEqual(['0', '1', '2', '3']);
    const plain = kitRows(addClub(db, again(ARSENAL)), NEW_TEAM);
    expect(plain.map((r) => cell(r, 'teamkitid'))).toEqual(['18985', '18986', '18987', '18988']);
    // Home and away of its own: goalkeeper and third kit stay Arsenal's.
    const two = kitRows(addClub(db, again(ARSENAL, { like: SAMPLE_KIT, kits: [real(0), real(1)] })), NEW_TEAM);
    expect(slotsOf(two)).toEqual(['0', '1', '2', '3']);
    expect(two.slice(2)).toEqual(plain.slice(2));
    expect(differing(sampleRow, two[0]!)).toContain('teamtechid');
    expect(cell(two[0]!, KIT_LEAGUE_PATCH_COLUMN)).toBe('13');
    // A kit that still needs a piece writes nothing: its slot keeps Arsenal's row.
    const draft = kitRows(addClub(db, again(ARSENAL, { like: SAMPLE_KIT, kits: [real(0), kit(1), { ...real(2), pieces: { ...PIECES, crest: undefined } }] })), NEW_TEAM);
    expect(draft.slice(1)).toEqual(plain.slice(1));
    expect(draft[0]).toEqual(two[0]);
    // No real kit at all, or no kit: the like-club's rows, as for a club that has no kits of its own.
    expect(kitRows(addClub(db, again(ARSENAL, { like: SAMPLE_KIT, kits: [kit(0), kit(1)] })), NEW_TEAM)).toEqual(plain);
    expect(kitRows(addClub(db, again(ARSENAL, { like: SAMPLE_KIT, kits: [] })), NEW_TEAM)).toEqual(plain);
    // A real fourth kit, which Arsenal has none for, is one more row.
    const four = kitRows(addClub(db, again(ARSENAL, { like: SAMPLE_KIT, kits: [real(4)] })), NEW_TEAM);
    expect(slotsOf(four)).toEqual(['0', '1', '2', '3', '4']);
    expect(four.slice(0, 4)).toEqual(plain);
    // A real away kit and no home kit of its own: the home kit is Arsenal's.
    expect(slotsOf(kitRows(addClub(db, again(ARSENAL, { like: SAMPLE_KIT, kits: [real(1)] })), NEW_TEAM))).toEqual(['0', '1', '2', '3']);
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
    // Every other table is what the club would be without kits of its own.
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
    const both = addClub(made, again(112139, { like: SAMPLE_KIT, kits: [real(0), real(2)] }, 20001, 88300));
    expect(kitRows(both, 20001).map((r) => [cell(r, 'teamkitid'), cell(r, 'teamkittypetechid')])).toEqual([['18988', '0'], ['18989', '1'], ['18990', '2']]);
    // Its away kit is the like-club's row.
    expect(differing(kitRows(db, 112139)[1]!, kitRows(both, 20001)[1]!).sort()).toEqual(['teamkitid', 'teamtechid']);
    expect(kitRows(both, NEW_TEAM)).toEqual(rows);
    expect(FIRST_KIT_ID).toBe(18985);
  });

  it('says what is wrong with the kits', () => {
    const refuse = (kits: unknown, pattern: RegExp): void => {
      const bad = { ...again(AL_HILAL), kits } as ClubSpec;
      expect(() => checkClub(db, bad)).toThrow(pattern);
      expect(() => addClub(db, bad)).toThrow(pattern);
    };
    refuse({ like: SAMPLE_KIT, kits: [real(0), real(0)] }, /addClub: it has two home kits; a club has one kit for a slot/);
    // Two kits for a slot are refused whether they are real or not.
    refuse({ like: SAMPLE_KIT, kits: [kit(2), kit(2)] }, /addClub: it has two goalkeeper kits/);
    refuse({ like: SAMPLE_KIT, kits: 'all of them' }, /addClub: its kits must be a list/);
    refuse({ like: SAMPLE_KIT, kits: [kit(0), kit(1, { colors: { body: 'white' } })] }, /addClub: the away kit: the body colour "white" is not a colour/);
    refuse({ like: SAMPLE_KIT, kits: [kit(0), { ...kit(1), slot: 9 }] }, /addClub: kit 2 of its kits: the kit slot must be 0 \(home\)/);
    refuse({ like: SAMPLE_KIT, kits: [kit(0, { pieces: { maker: 'Puma.png' } })] }, /addClub: the home kit: the maker's logo "Puma\.png" is not a place in the kit library/);
    refuse({ like: { team: 987654, slot: 1, year: 0 }, kits: [real(0)] }, /addClub: the sample kit 987654_1_0 has no row in teamkits\.txt, so there is no row to make a painted kit's from/);
    refuse({ like: { team: 111130 }, kits: [kit(0)] }, /addClub: the sample kit of its painted kits must name a team, a kit slot and a year/);
    refuse([kit(0)], /addClub: "kits" must be an object/);
    // Nothing was changed by any of it.
    expect(db.tables.get('teamkits')).toBe(kitsTable);
  });
});

describe('a project with kits of its own', () => {
  it('reads a club\'s kits from the project file and writes their rows', () => {
    const spec = again(AL_HILAL, three());
    const project = parseProject(JSON.parse(JSON.stringify({ version: 2, compdata: 'stock', operations: [{ op: 'addClub', spec }] })));
    const { db: next } = applyDbOperations(db, project.operations);
    expect(kitRows(next!, NEW_TEAM)).toEqual(kitRows(addClub(db, spec), NEW_TEAM));
    const bad = { ...spec, kits: { like: SAMPLE_KIT, kits: [real(1, { pieces: { crest: '../crest.png' } })] } };
    expect(() => applyDbOperations(db, [{ op: 'addClub', spec: bad }])).toThrow(/operation 1 \(addClub\): the away kit: the crest "\.\.\/crest\.png" is not a place in the kit library/);
  });
});

describe('kits.json: what an export asks the kit maker to paint', () => {
  const zamalek: ClubKits = {
    like: SAMPLE_KIT,
    kits: [
      real(2, { colors: { body: '#FFD700', number: KIT_NUMBER_DARK } }),
      real(0, { colors: { body: WHITE, trim: RED, number: '#CC0000' }, pieces: { sponsors: [{ logo: 'sponsors/Hyundai.png', on: 'front', color: '#CC0000' }] } }),
      // A draft: not painted.
      kit(1),
    ],
  };
  const clubs = [
    { teamId: 20001, name: 'Zamalek', kits: zamalek },
    { teamId: 20002, name: 'No kits of its own' },
    { teamId: 20003, name: 'Drafts only', kits: { like: SAMPLE_KIT, kits: [kit(0), kit(1)] } },
    { teamId: 20000, name: 'Al Ahly', kits: three() },
  ];

  it('lists every real kit with nothing left out, the clubs in the order given', () => {
    const manifest = kitManifest(clubs)!;
    expect(manifest.format).toBe(KITS_FORMAT);
    expect(KITS_FORMAT).toBe('compforge-kits/2');
    expect(manifest.sample).toEqual(SAMPLE_KIT);
    expect(manifest.kits.map((k) => `${k.team}/${k.slot}/${k.year} ${k.name}`)).toEqual(['20001/0/0 Zamalek', '20001/2/0 Zamalek', '20000/0/0 Al Ahly', '20000/1/0 Al Ahly', '20000/2/0 Al Ahly']);
    expect(manifest.kits[0]).toEqual({
      team: 20001, slot: 0, year: 0, name: 'Zamalek', pattern: 'plain',
      colors: { body: WHITE, second: WHITE, trim: RED, shorts: WHITE, number: RED }, sleeves: 'body', panels: 'body', mirror: false,
      reference: PIECES.reference, crest: PIECES.crest, maker: { logo: PIECES.maker },
      sponsors: [{ logo: 'sponsors/Hyundai.png', on: 'front', ...KIT_SPONSOR_DEFAULTS.front, color: RED }],
    });
    expect(manifest.kits[1]!.colors.body).toBe('#ffd700');
  });

  it('is nothing when no club has a real kit', () => {
    expect(kitManifest([])).toBeNull();
    expect(kitManifest([{ teamId: 20002, name: 'No kits of its own' }])).toBeNull();
    expect(kitManifest([clubs[2]!])).toBeNull();
  });

  it('is painted from one sample kit', () => {
    const other = { teamId: 20004, name: 'Other', kits: { like: { team: 1, slot: 0, year: 0 }, kits: [real(0)] } };
    expect(() => kitManifest([...clubs, other])).toThrow(/the kits of team 20004 \(Other\) are made from the sample kit 1_0_0, and the kits before it from 111130_1_0/);
    // A club whose kits are drafts only is not painted, so its sample kit does not count.
    expect(kitManifest([...clubs, { ...other, kits: { ...other.kits, kits: [kit(0)] } }])).toEqual(kitManifest(clubs));
  });

  it('is written as JSON the kit maker reads', () => {
    const text = formatKitManifest(kitManifest(clubs)!);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.includes('\r')).toBe(false);
    expect(JSON.parse(text)).toEqual(kitManifest(clubs));
    expect([KITS_FILE, KITS_DIR]).toEqual(['kits.json', 'kits']);
  });

  it('says for every club which kits are written and what the others still need', () => {
    expect(kitsReport(clubs)).toEqual([
      { team: 20001, name: 'Zamalek', real: [0, 2], generated: [], waiting: [{ slot: 1, needs: ['reference', 'crest', 'maker', 'sponsors', 'number'] }] },
      { team: 20002, name: 'No kits of its own', real: [], generated: [], waiting: [] },
      { team: 20003, name: 'Drafts only', real: [], generated: [], waiting: [{ slot: 0, needs: ['reference', 'crest', 'maker', 'sponsors', 'number'] }, { slot: 1, needs: ['reference', 'crest', 'maker', 'sponsors', 'number'] }] },
      { team: 20000, name: 'Al Ahly', real: [0, 1, 2], generated: [], waiting: [] },
    ]);
  });
});

describe('crests.json: the made clubs, for the kit maker to write their crests', () => {
  it('lists every made club in team id order, kits or not, with the edge of the square (Samer, 8 Dec 2026)', () => {
    const clubs = [{ teamId: 20003, name: 'Drafts only', kits: { like: SAMPLE_KIT, kits: [kit(0)] } }, { teamId: 20001, name: 'Zamalek' }, { teamId: 20002, name: 'No kits of its own' }];
    const manifest = crestManifest(clubs)!;
    expect(manifest).toEqual({
      format: 'compforge-crests/1', edge: 256,
      clubs: [{ team: 20001, name: 'Zamalek' }, { team: 20002, name: 'No kits of its own' }, { team: 20003, name: 'Drafts only' }],
    });
    expect([CRESTS_FORMAT, CREST_EDGE, CRESTS_FILE, CRESTS_DIR]).toEqual(['compforge-crests/1', 256, 'crests.json', 'crests']);
    expect(crestManifest([])).toBeNull();
  });

  it('names a crest as the game names a club\'s badge: l and the team id', () => {
    expect(crestFileName(20001)).toBe('l20001.png');
  });

  it('is written as JSON the kit maker reads, from a project\'s made clubs', () => {
    const text = formatCrestManifest(crestManifest([{ teamId: 20000, name: 'Al Ahly' }])!);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.includes('\r')).toBe(false);
    const project = parseProject(JSON.parse(JSON.stringify({ version: 2, compdata: 'stock', operations: [{ op: 'addClub', spec: { teamId: 20000, like: 605, name: 'Al Ahly', leagueId: 9001 } }] })));
    expect(projectCrests(project.operations)).toEqual(crestManifest([{ teamId: 20000, name: 'Al Ahly' }]));
    expect(projectCrests([])).toBeNull();
  });
});

describe('generated kits (Samer, 9 Dec 2026: exported as kits)', () => {
  /** A generated kit: a design with its number colour, and no picture of the real kit. */
  const generated = (slot: number, more: Partial<ClubKit> = {}): ClubKit => {
    const draft = kit(slot, more);
    return { ...draft, colors: { number: KIT_NUMBER_LIGHT, ...draft.colors }, generated: true };
  };

  it('needs nothing but the colour of its numbers', () => {
    expect(kitNeeds(generated(0))).toEqual([]);
    expect(kitNeeds({ ...generated(0), colors: { body: RED } })).toEqual(['number']);
    // A kit that is not generated still needs every piece.
    expect(kitNeeds({ ...generated(0), generated: false })).toEqual(['reference', 'crest', 'maker', 'sponsors']);
    expect(() => paintedKit({ ...generated(0), generated: 'yes' } as unknown as ClubKit)).toThrow(/"generated" is true or false/);
  });

  it('is spelled out with the pieces it names, and no sponsor', () => {
    expect(realKit(generated(1))).toEqual({ ...paintedKit(generated(1)), sponsors: [], generated: true });
    expect(realKit(generated(1, { pieces: { crest: PIECES.crest! } }))).toEqual({ ...paintedKit(generated(1)), crest: PIECES.crest, sponsors: [], generated: true });
  });

  it('is written into its own slot like a real kit: home, away and goalkeeper each in theirs', () => {
    const made = addClub(db, again(ARSENAL, { like: SAMPLE_KIT, kits: [generated(0), generated(1, { pattern: 'hoops', colors: { body: WHITE, second: BLACK } }), generated(2, { colors: { body: '#1c7a3c' } })] }));
    const rows = kitRows(made, NEW_TEAM);
    // Arsenal has a third kit: its row stays, the three generated kits take slots 0 to 2.
    expect(slotsOf(rows)).toEqual(['0', '1', '2', '3']);
    expect(rows.slice(0, 3).map((r) => cells(r, 'teamcolorprim').join(','))).toEqual(['204,0,0', '255,255,255', '28,122,60']);
    expect(rows.slice(0, 3).every((r) => cell(r, KIT_LEAGUE_PATCH_COLUMN) === '13')).toBe(true);
    const plain = kitRows(addClub(db, again(ARSENAL)), NEW_TEAM);
    expect(rows[3]).toEqual(plain[3]);
  });

  it('is listed in kits.json as generated, with the pieces it has and no others', () => {
    const manifest = kitManifest([{ teamId: 20001, name: 'Zamalek', kits: { like: SAMPLE_KIT, kits: [generated(0, { pieces: { crest: PIECES.crest! } }), generated(1), kit(2)] } }])!;
    expect(manifest.kits.map((k) => [k.slot, k.generated, k.reference, k.crest, k.maker, k.sponsors])).toEqual([
      [0, true, undefined, PIECES.crest, undefined, []],
      [1, true, undefined, undefined, undefined, []],
    ]);
    expect(JSON.parse(formatKitManifest(manifest)).kits[1]).not.toHaveProperty('reference');
    expect(kitsReport([{ teamId: 20001, name: 'Zamalek', kits: { like: SAMPLE_KIT, kits: [generated(0), real(1), kit(2)] } }])).toEqual([
      { team: 20001, name: 'Zamalek', real: [1], generated: [0], waiting: [{ slot: 2, needs: ['reference', 'crest', 'maker', 'sponsors', 'number'] }] },
    ]);
  });
});
