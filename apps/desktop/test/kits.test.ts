/**
 * The kits of made clubs (src/project/kits.ts; CLAUDE.md section 10, KITS.md): a kit started
 * from a picture of the real kit, what it still needs, the rows that are written for it once it
 * is real, and the export.
 *
 * The clubs are made up (made-helpers.ts), and so is the kit library: places and file times
 * written here, with no picture behind them. The clubs they are made like, and the sample kit
 * a kit's row is made from, are the game's own.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDbOperations, columnIndex, CRESTS_FILE, exportTableFile, formatCrestManifest, formatKitManifest, KIT_NUMBER_LIGHT, KIT_SLOTS, KITS_FILE, KITS_FORMAT, kitSlotName, parseProject,
  projectCrests, projectKits, SAMPLE_KIT, serializeTable, toInt,
  type ClubKit, type Db,
} from '@compforge/engine';
import { madeClubsOf, parseProjectState, type ProjectState } from '../src/project/design.ts';
import { exportBlocker, exportFileCount, kitFilesBlocker, kitsToPaint, kitsWaiting, planExport, PROJECT_FILE, STRINGS_TO_ADD } from '../src/project/export.ts';
import {
  clearAllKits, clearKits, clubFolder, crestOf, kitRow, missingFiles, movedPicture, needsWords, pictureNameOf, planKits, previewDesign, previewKey, removeKit, setKit, slotOfPicture,
  slotPicture, sourceColors, startKit, withColor, withPattern, withPiece, withSponsors,
} from '../src/project/kits.ts';
import { KIT_PICTURE_NAMES, type KitLibrary, type PictureColor } from '../src/workspace/kits.ts';
import { decodeBytes } from '../src/workspace/load.ts';
import { clubWorkspace } from './helpers.ts';
import { at, clubOf, clubsOf, LEAGUE, madeProject } from './made-helpers.ts';

const base = clubWorkspace();
const state = madeProject();
const { ctx } = at(state);
const WHEN = new Date(2026, 11, 6, 10, 15, 0);
const [STARS, NILE, PORT, CANAL] = [20000, 20001, 20002, 20003];
const source = (teamId: number): string => clubOf(state, teamId).source;

const FOLDER = 'clubs/20001 Nile City';
const HOME = `${FOLDER}/home.jpg`;
const CREST = `${FOLDER}/crest.png`;
const PUMA = 'makers/Puma.png';
const BANK = 'sponsors/Nile Bank.png';
/** A made-up kit library: Nile City's folder with its crest and two pictures, a maker and a sponsor. */
const LIBRARY: KitLibrary = {
  root: 'C:/compforge/data/kits/library',
  clubs: [
    { team: STARS, folder: 'clubs/20000 Delta Stars', files: [] },
    { team: NILE, folder: FOLDER, files: [{ place: CREST, size: 900, at: 1 }, { place: HOME, size: 5000, at: 2 }, { place: `${FOLDER}/away-back.png`, size: 4000, at: 3 }] },
  ],
  makers: [{ place: PUMA, size: 700, at: 4 }],
  sponsors: [{ place: BANK, size: 800, at: 5 }],
};
/** What the kit maker read from the picture of the home kit: a red shirt with dark trim, photographed on white. */
const READ: PictureColor[] = [{ color: '#CC0000', share: 0.41 }, { color: '#111111', share: 0.08 }, { color: '#ffffff', share: 0.48, background: true }];

/** Nile City's home kit with every piece: real. */
const realHome = (): ClubKit => ({
  ...startKit(0, HOME, READ, CREST),
  colors: { body: '#cc0000', second: '#111111', trim: '#111111', number: KIT_NUMBER_LIGHT },
  pieces: { reference: HOME, crest: CREST, maker: PUMA, makerColor: '#ffffff', sponsors: [{ logo: BANK, on: 'front' }] },
});

/** What a row of teamkits.txt names for a team's kit: its three colours, each as #rrggbb. */
function rowColors(db: Db, team: number, slot: number): { prim: string; sec: string; tert: string } | undefined {
  const table = db.tables.get('teamkits')!;
  const at = (name: string): number => columnIndex(table, name);
  const row = table.rows.find((r) => toInt(r[at('teamtechid')]) === team && toInt(r[at('teamkittypetechid')]) === slot);
  if (!row) return undefined;
  const hex = (part: string): string => `#${['r', 'g', 'b'].map((c) => toInt(row[at(`teamcolor${part}${c}`)]).toString(16).padStart(2, '0')).join('')}`;
  return { prim: hex('prim'), sec: hex('sec'), tert: hex('tert') };
}

/** The rows of a team in a database's teamkits.txt, as "slot prim sec" lines. */
function kitLines(db: Db, team: number): string[] {
  const table = db.tables.get('teamkits')!;
  const at = (name: string): number => columnIndex(table, name);
  return table.rows.filter((r) => toInt(r[at('teamtechid')]) === team).map((r) => {
    const colors = rowColors(db, team, toInt(r[at('teamkittypetechid')]))!;
    return `${r[at('teamkittypetechid')]} ${colors.prim} ${colors.sec}`;
  });
}

describe('the kit library', () => {
  it('knows a picture of a kit by its name', () => {
    const slots = ['home.jpg', 'Home.PNG', 'away-back.png', 'away2.webp', 'goalkeeper.jpg', 'keeper.png', 'GK.webp', 'third.jpg', 'fourth kit.png', 'homeless.jpg', 'crest.png', 'kit.jpg']
      .map((name) => slotOfPicture(`${FOLDER}/${name}`));
    expect(slots).toEqual([0, 0, 1, 1, 2, 2, 2, 3, 4, null, null, null]);
  });

  it('finds a club\'s folder by its team id, and its crest in it', () => {
    expect(clubFolder(LIBRARY, NILE)?.folder).toBe(FOLDER);
    expect(clubFolder(LIBRARY, PORT)).toBeUndefined();
    expect(clubFolder(null, NILE)).toBeUndefined();
    expect(crestOf(clubFolder(LIBRARY, NILE))).toBe(CREST);
    expect(crestOf(clubFolder(LIBRARY, STARS))).toBeUndefined();
  });

  it('says which pictures a kit names that are not in it', () => {
    expect(missingFiles(realHome(), LIBRARY)).toEqual([]);
    expect(missingFiles(realHome(), null)).toBeNull();
    const gone = { ...LIBRARY, makers: [] };
    expect(missingFiles(realHome(), gone)).toEqual([PUMA]);
  });

  it('names a picture it puts into a club\'s folder by the engine\'s name of its kit, which it knows again', () => {
    expect(KIT_PICTURE_NAMES.map((_, slot) => kitSlotName(slot))).toEqual([...KIT_PICTURE_NAMES]);
    for (const [slot, name] of KIT_PICTURE_NAMES.entries()) {
      expect(KIT_SLOTS[name]).toBe(slot);
      expect(pictureNameOf(slot)).toBe(name);
      for (const end of ['png', 'jpg', 'webp']) expect(slotOfPicture(`${FOLDER}/${name}.${end}`)).toBe(slot);
    }
    expect(pictureNameOf(7)).toBeNull();
  });

  it('starts a kit from the picture of the front of it before one of the back', () => {
    expect(slotPicture([`${FOLDER}/away-back.png`, `${FOLDER}/away.jpg`, HOME], 1)).toBe(`${FOLDER}/away.jpg`);
    expect(slotPicture([`${FOLDER}/away-back.png`, HOME], 1)).toBe(`${FOLDER}/away-back.png`);
    expect(slotPicture([HOME, CREST], 2)).toBeUndefined();
  });

  it('has the kits that showed a picture show the one that went in its place under another name', () => {
    const home = realHome();
    const away: ClubKit = { ...startKit(1, `${FOLDER}/away.jpg`, READ, CREST), pieces: { reference: `${FOLDER}/away.jpg`, crest: CREST, sponsors: [{ logo: BANK, on: 'back', width: 0.4 }] } };
    const kitted = setKit(setKit(state, LEAGUE, source(NILE), home), LEAGUE, source(NILE), away);
    const moved = movedPicture(kitted, HOME, `${FOLDER}/home.png`);
    const kits = clubOf(moved, NILE).spec.kits!.kits;
    expect(kits.map((k) => k.pieces?.reference)).toEqual([`${FOLDER}/home.png`, `${FOLDER}/away.jpg`]);
    // Everything else of the kit is as it was.
    expect(kits[0]).toEqual({ ...home, pieces: { ...home.pieces, reference: `${FOLDER}/home.png` } });
    expect(kits[1]).toEqual(away);
    // A logo the same way, wherever a kit has it.
    const sponsor = clubOf(movedPicture(kitted, BANK, 'sponsors/Nile Bank 2.png'), NILE).spec.kits!.kits;
    expect(sponsor.map((k) => k.pieces?.sponsors)).toEqual([[{ logo: 'sponsors/Nile Bank 2.png', on: 'front' }], [{ logo: 'sponsors/Nile Bank 2.png', on: 'back', width: 0.4 }]]);
    // A picture no kit shows changes nothing: the very same project.
    expect(movedPicture(kitted, `${FOLDER}/third.jpg`, `${FOLDER}/third.png`)).toBe(kitted);
    expect(movedPicture(kitted, HOME, HOME)).toBe(kitted);
  });
});

describe('a kit started from a picture of the real kit', () => {
  it('is plain, in the picture\'s two first colours that are not its background, with the picture and the crest', () => {
    expect(startKit(0, HOME, READ, CREST)).toEqual({
      slot: 0, pattern: 'plain', colors: { body: '#cc0000', second: '#111111', trim: '#111111' }, pieces: { reference: HOME, crest: CREST },
    });
    // A picture of one colour gives a shirt of one colour; the background comes last, but it is a colour of the picture.
    expect(startKit(1, HOME, [{ color: '#ffffff', share: 0.9, background: true }])).toEqual({ slot: 1, pattern: 'plain', colors: { body: '#ffffff' }, pieces: { reference: HOME } });
    expect(startKit(1, HOME, [{ color: '#0044aa', share: 0.5 }, { color: '#ffffff', share: 0.5, background: true }]).colors).toEqual({ body: '#0044aa', second: '#ffffff', trim: '#ffffff' });
  });

  it('is a draft until it has all its pieces, and says what it still needs', () => {
    const row = kitRow(startKit(0, HOME, READ, CREST), LIBRARY);
    expect([row.real, row.needs, row.missing]).toEqual([false, ['maker', 'sponsors', 'number'], []]);
    expect(needsWords(row)).toBe("the maker's logo, its sponsors (or that it has none) and the colour of its numbers and names");
    const real = kitRow(realHome(), LIBRARY);
    expect([real.real, real.needs, real.missing]).toEqual([true, [], []]);
    // A kit with all its pieces whose pictures are not in the library is not real either.
    const gone = kitRow(realHome(), { ...LIBRARY, sponsors: [] });
    expect([gone.real, gone.needs, gone.missing]).toEqual([false, [], [BANK]]);
    expect(needsWords(gone)).toBe(`${BANK} in the kit library`);
  });

  it('can be changed: pieces, sponsors, pattern and colours', () => {
    const kit = startKit(0, HOME, READ, CREST);
    expect(withPiece(kit, 'maker', PUMA).pieces).toEqual({ reference: HOME, crest: CREST, maker: PUMA });
    expect(withPiece(withPiece(kit, 'maker', PUMA), 'makerColor', '#FFFFFF').pieces?.makerColor).toBe('#ffffff');
    // Without the maker, the maker's colour goes too; a place the library cannot have is not kept.
    expect(withPiece(withPiece(withPiece(kit, 'maker', PUMA), 'makerColor', '#ffffff'), 'maker', undefined).pieces).toEqual({ reference: HOME, crest: CREST });
    expect(withPiece(kit, 'crest', '../crest.png').pieces).toEqual({ reference: HOME });
    expect(withSponsors(kit, []).pieces?.sponsors).toEqual([]);
    expect('sponsors' in (withSponsors(withSponsors(kit, []), undefined).pieces ?? {})).toBe(false);
    // A pattern needs a second colour to be seen: the kit takes the colour of its collar and cuffs.
    const plain = { slot: 0, pattern: 'plain' as const, colors: { body: '#cc0000', trim: '#ffffff' } };
    expect(withPattern(plain, 'stripes').colors).toEqual({ body: '#cc0000', trim: '#ffffff', second: '#ffffff' });
    expect('mirror' in withPattern({ ...plain, pattern: 'sash', mirror: true }, 'hoops')).toBe(false);
    expect(withPattern({ ...plain, pattern: 'sash', mirror: true }, 'halves').mirror).toBe(true);
    expect(withColor(plain, 'shorts', '#00AA00').colors.shorts).toBe('#00aa00');
    expect('trim' in withColor(plain, 'trim', null).colors).toBe(false);
    expect(withColor(plain, 'body', null)).toBe(plain);
  });
});

describe('a made club with kits of its own', () => {
  const drafted = setKit(state, LEAGUE, source(NILE), startKit(0, HOME, READ, CREST));
  const real = setKit(state, LEAGUE, source(NILE), realHome());

  it('keeps a kit with the club whether it is real or not', () => {
    expect(clubsOf(state).every((c) => c.spec.kits === undefined)).toBe(true);
    expect(clubOf(drafted, NILE).spec.kits).toEqual({ like: SAMPLE_KIT, kits: [startKit(0, HOME, READ, CREST)] });
    // Everything else about the club, and every other club, is as it was.
    expect(clubsOf(drafted).map(({ spec: { kits: _kits, ...spec }, ...club }) => ({ ...club, spec }))).toEqual(clubsOf(state));
    // A club that is not there is not changed.
    expect(setKit(state, LEAGUE, 'test:nobody', realHome())).toBe(state);
    expect(parseProjectState(JSON.parse(JSON.stringify(real)))).toEqual(real);
  });

  it('writes nothing for a draft: the club keeps the like-club\'s kit rows', () => {
    const { working } = at(drafted);
    expect(working.clubs.map((c) => c.error)).toEqual([null, null, null, null]);
    expect(kitLines(working.db, NILE)).toEqual(kitLines(base.db, clubOf(state, NILE).spec.like));
    expect(kitsToPaint(working)).toEqual({ manifest: null, kits: 0, clubs: 0, error: null });
  });

  it('writes a real kit in place of the like-club\'s row for its slot, with the league on the right sleeve', () => {
    const { working } = at(real);
    expect(working.clubs.map((c) => c.error)).toEqual([null, null, null, null]);
    expect(exportBlocker(working)).toBeNull();
    const like = kitLines(base.db, clubOf(state, NILE).spec.like);
    expect(kitLines(working.db, NILE)).toEqual(['0 #cc0000 #111111', ...like.slice(1)]);
    const table = working.db.tables.get('teamkits')!;
    const cell = (team: number, slot: number, name: string): string | undefined =>
      table.rows.find((r) => toInt(r[columnIndex(table, 'teamtechid')]) === team && toInt(r[columnIndex(table, 'teamkittypetechid')]) === slot)?.[columnIndex(table, name)];
    expect(['teamcolorprimpercent', 'teamcolorsecpercent', 'year'].map((c) => cell(NILE, 0, c))).toEqual(['93', '6', '0']);
    expect(cell(NILE, 0, 'jerseyrightsleevebadge')).toBe(String(clubOf(state, NILE).spec.leagueId));
    expect(['jerseynumbercolorprimr', 'jerseynumbercolorprimg', 'jerseynumbercolorprimb'].map((c) => cell(NILE, 0, c))).toEqual(['220', '220', '220']);
    // The tables that were loaded are as they were, and the club has as many rows as its like-club.
    expect(base.db.tables.get('teamkits')!.rows.length).toBe(4054);
    expect(table.rows.length).toBe(4054 + clubsOf(state).reduce((n, c) => n + kitLines(base.db, c.spec.like).length, 0));
  });

  it('can lose a kit, or all of them, and has the like-club\'s rows again', () => {
    expect(removeKit(real, LEAGUE, source(NILE), 1)).toBe(real);
    const none = removeKit(real, LEAGUE, source(NILE), 0);
    expect(clubOf(none, NILE)).toEqual(clubOf(state, NILE));
    expect(clearKits(real, LEAGUE, source(NILE))).toEqual(state);
    const two = setKit(setKit(real, LEAGUE, source(PORT), startKit(1, HOME, READ)), LEAGUE, source(PORT), startKit(2, HOME, READ));
    expect(clubOf(two, PORT).spec.kits!.kits.map((k) => k.slot)).toEqual([1, 2]);
    expect(clearAllKits(two)).toEqual(state);
    expect(clearAllKits(state)).toBe(state);
  });

  it('a kit that cannot be read says so, and holds the export', () => {
    const broken: ProjectState = setKit(real, LEAGUE, source(NILE), { slot: 1, pattern: 'plain', colors: { body: 'red' } });
    const { working, ctx: now } = at(broken);
    const club = planKits(now, broken, working).clubs[1]!;
    expect(club.error).toBe('the away kit: the body colour "red" is not a colour; write it as #rrggbb');
    expect(club.kits).toEqual([]);
    expect(working.clubs[1]!.error).toBe('the away kit: the body colour "red" is not a colour; write it as #rrggbb');
    expect(exportBlocker(working)).toBe('One club cannot be written into the database yet. Open its league on the Import screen to see why.');
  });

  it('a kit painted by the rule of the morning of 6 Dec 2026 is a draft: it has no picture of the real kit', () => {
    const byRule = setKit(state, LEAGUE, source(NILE), { slot: 0, pattern: 'plain', colors: { body: '#cc0000', trim: '#ffffff', shorts: '#ffffff' } });
    const row = planKits(ctx, byRule, at(byRule).working, LIBRARY).clubs[1]!.kits[0]!;
    expect([row.real, row.needs]).toEqual([false, ['reference', 'crest', 'maker', 'sponsors', 'number']]);
    expect(kitLines(at(byRule).working.db, NILE)).toEqual(kitLines(base.db, clubOf(state, NILE).spec.like));
  });
});

describe('what the Kits screen is told', () => {
  it('lists every made club with its kits, real and drafts', () => {
    const plan = planKits(ctx, state, at(state).working, LIBRARY);
    expect(plan).toEqual({ clubs: plan.clubs, real: 0, generated: 0, drafts: 0, dressed: 0 });
    expect(plan.clubs.map((c) => [c.teamId, c.name, c.design, c.kits, c.free, c.colors, c.error])).toEqual([
      [STARS, 'Delta Stars', 'd1', [], [0, 1, 2, 3, 4], [], null],
      [NILE, 'Nile City', 'd1', [], [0, 1, 2, 3, 4], ['#cc0000', '#ffffff'], null],
      [PORT, 'Delta Port', 'd1', [], [0, 1, 2, 3, 4], ['#0044aa'], null],
      [CANAL, 'Canal Bank of Sinai', 'd1', [], [0, 1, 2, 3, 4], [], null],
    ]);
    expect(plan.clubs[1]!.league).toBe('Nile league');
    expect(plan.clubs[1]!.like.id).toBe(clubOf(state, NILE).spec.like);
    const both = setKit(setKit(state, LEAGUE, source(NILE), realHome()), LEAGUE, source(NILE), startKit(1, `${FOLDER}/away-back.png`, READ, CREST));
    const two = planKits(ctx, both, at(both).working, LIBRARY);
    expect([two.real, two.drafts, two.dressed]).toEqual([1, 1, 1]);
    expect(two.clubs[1]!.kits.map((k) => [k.name, k.real])).toEqual([['home', true], ['away', false]]);
    expect(two.clubs[1]!.free).toEqual([2, 3, 4]);
    // A colour of the source that is not one is passed over, and the same colour twice counts once.
    expect(sourceColors({ colors: ['red', '#CC0000', '#cc0000', '#fff', '#FFFFFF'] })).toEqual(['#cc0000', '#ffffff']);
  });

  it('asks the kit maker for a kit with the pieces that are in the library, keyed by what is on disk', () => {
    const design = previewDesign(realHome(), LIBRARY);
    expect(design).toEqual({
      pattern: 'plain', colors: { body: '#cc0000', second: '#111111', trim: '#111111' }, sleeves: 'body', panels: 'body', mirror: false,
      crest: CREST, maker: { logo: PUMA, color: '#ffffff' }, sponsors: [{ logo: BANK, on: 'front' }],
    });
    // A piece that is not in the library is left out of the picture.
    expect(previewDesign(realHome(), { ...LIBRARY, makers: [] })).not.toHaveProperty('maker');
    expect(previewDesign(realHome(), null)).toEqual({ pattern: 'plain', colors: design.colors, sleeves: 'body', panels: 'body', mirror: false });
    // The shorts and the numbers are not in the picture; a picture that changed on disk is another one.
    const key = previewKey(design, LIBRARY);
    expect(previewKey(previewDesign(withColor(withColor(realHome(), 'shorts', '#000000'), 'number', '#ffff00'), LIBRARY), LIBRARY)).toBe(key);
    const newer = { ...LIBRARY, makers: [{ place: PUMA, size: 700, at: 99 }] };
    expect(previewKey(previewDesign(realHome(), newer), newer)).not.toBe(key);
  });
});

describe('an export with kits of its own', () => {
  const project = setKit(setKit(state, LEAGUE, source(NILE), realHome()), LEAGUE, source(NILE), startKit(1, `${FOLDER}/away-back.png`, READ, CREST));
  const file = (files: { name: string; bytes: Uint8Array }[], name: string): Uint8Array => files.find((f) => f.name === name)!.bytes;

  it('lists its real kits in kits.json for the kit maker, and the command line builds the same files from its project', () => {
    const { working } = at(project);
    expect(kitsToPaint(working)).toMatchObject({ kits: 1, clubs: 1, error: null });
    const check = planExport(base, project, working, WHEN);
    if (!check.ok) throw new Error(check.reason);
    const { files } = check.plan;
    expect(check.plan).toMatchObject({ kits: 1, kitClubs: 1, crests: 4, folder: 'compforge-20261206-101500' });
    // One file more than without kits: the list. The textures are the kit maker's to write.
    expect(files).toHaveLength(exportFileCount(working));
    expect(exportFileCount(working)).toBe(exportFileCount(at(state).working) + 1);
    expect(files.map((f) => f.name).filter((n) => !n.includes('/'))).toEqual([STRINGS_TO_ADD, KITS_FILE, CRESTS_FILE, PROJECT_FILE]);
    // Every made club is listed for its crest, kits or not (Samer, 8 Dec 2026): the kit maker writes the ones the library has as l<team id>.png.
    expect(JSON.parse(decodeBytes(file(files, CRESTS_FILE)))).toEqual({
      format: 'compforge-crests/1', edge: 256,
      clubs: madeClubsOf(project).map((c) => ({ team: c.spec.teamId, name: c.spec.name })).sort((a, b) => a.team - b.team),
    });

    const listed = JSON.parse(decodeBytes(file(files, KITS_FILE))) as { format: string; sample: unknown; kits: Record<string, unknown>[] };
    expect(listed.format).toBe(KITS_FORMAT);
    expect(listed.sample).toEqual(SAMPLE_KIT);
    expect(listed.kits).toEqual([{
      team: NILE, slot: 0, year: 0, name: 'Nile City', pattern: 'plain',
      colors: { body: '#cc0000', second: '#111111', trim: '#111111', shorts: '#cc0000', number: KIT_NUMBER_LIGHT }, sleeves: 'body', panels: 'body', mirror: false,
      reference: HOME, crest: CREST, maker: { logo: PUMA, color: '#ffffff' }, sponsors: [{ logo: BANK, on: 'front', width: 0.5, at: 0.4 }],
    }]);

    // The project file carries the kits with their clubs, so `compforge export project.json` writes the same list and the same rows.
    const again = parseProject(JSON.parse(decodeBytes(file(files, PROJECT_FILE))));
    expect(again.builder).toEqual(JSON.parse(JSON.stringify(project)));
    expect(decodeBytes(file(files, KITS_FILE))).toBe(formatKitManifest(projectKits(again.operations)!));
    expect(decodeBytes(file(files, CRESTS_FILE))).toBe(formatCrestManifest(projectCrests(again.operations)!));
    const db = applyDbOperations(base.db, again.operations).db!;
    expect(decodeBytes(file(files, exportTableFile('teamkits'))) === serializeTable(db.tables.get('teamkits')!)).toBe(true);
  });

  it('says which kits it does not write and what they need, and which clubs have no real kit', () => {
    const { working } = at(project);
    expect(kitsWaiting(working)).toEqual({
      clubs: 4, bare: 3, drafts: 1,
      lines: ["Nile City: the away kit needs the maker's logo, its sponsors (or that it has none) and the colour of its numbers and names"],
    });
    expect(kitsWaiting(at(state).working)).toEqual({ clubs: 4, bare: 4, drafts: 0, lines: [] });
  });

  it('is held while a real kit names a picture that is not in the kit library', () => {
    const { working } = at(project);
    expect(kitFilesBlocker(working, LIBRARY)).toBeNull();
    expect(kitFilesBlocker(working, null)).toBeNull();
    expect(kitFilesBlocker(working, { ...LIBRARY, sponsors: [] })).toBe(
      `A picture that real kits are made from is not in the kit library (${LIBRARY.root}): ${BANK}. Put it back, or change the kits on the Kits screen.`,
    );
    // A draft names what it likes: it is not written.
    expect(kitFilesBlocker(at(setKit(state, LEAGUE, source(NILE), startKit(0, 'clubs/x/gone.png', READ))).working, LIBRARY)).toBeNull();
  });
});
