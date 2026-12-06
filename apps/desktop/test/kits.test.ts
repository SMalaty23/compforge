/**
 * The painted kits of made clubs (src/project/kits.ts; CLAUDE.md section 10): what a club is
 * painted by rule, what can be changed, the rows that are written for it, and the export.
 *
 * The clubs are made up (made-helpers.ts). The clubs they are made like, and the sample kit
 * a painted kit's row is made from, are the game's own.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDbOperations, columnIndex, exportTableFile, formatKitManifest, KITS_FILE, KITS_FORMAT, parseProject, projectKits, SAMPLE_KIT, serializeTable, toInt,
  type ClubKit, type Db,
} from '@compforge/engine';
import { parseProjectState, type ProjectState } from '../src/project/design.ts';
import { exportBlocker, exportFileCount, kitsToPaint, planExport, PROJECT_FILE, STRINGS_TO_ADD } from '../src/project/export.ts';
import {
  defaultKits, kitRow, newKit, paintAll, paintClub, pictureDesign, pictureKey, planKits, removeKit, setKit, sourceColors, unpaintAll, unpaintClub, withColor, withPattern,
} from '../src/project/kits.ts';
import { decodeBytes } from '../src/workspace/load.ts';
import { clubWorkspace, stockCtx } from './helpers.ts';
import { at, clubOf, clubsOf, LEAGUE, madeProject } from './made-helpers.ts';

const base = clubWorkspace();
const state = madeProject();
const { ctx } = at(state);
const WHEN = new Date(2026, 11, 6, 10, 15, 0);
const [STARS, NILE, PORT, CANAL] = [20000, 20001, 20002, 20003];
const source = (teamId: number): string => clubOf(state, teamId).source;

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

describe('the kits a made club is painted by rule', () => {
  it('a club with colours of its own: the home kit in them, the away and the goalkeeper kit made up', () => {
    // Nile City: red and white. Collar, cuffs and shorts in the second colour.
    expect(defaultKits(ctx, clubOf(state, NILE).spec)).toEqual([
      { kit: { slot: 0, pattern: 'plain', colors: { body: '#cc0000', trim: '#ffffff', shorts: '#ffffff' } }, from: 'source' },
      { kit: { slot: 1, pattern: 'plain', colors: { body: '#ffffff', trim: '#cc0000' } }, from: 'made-up' },
      { kit: { slot: 2, pattern: 'plain', colors: { body: '#f2c200' } }, from: 'made-up' },
    ]);
    // Delta Port: one colour, so a shirt of one colour.
    expect(defaultKits(ctx, clubOf(state, PORT).spec)).toEqual([
      { kit: { slot: 0, pattern: 'plain', colors: { body: '#0044aa' } }, from: 'source' },
      { kit: { slot: 1, pattern: 'plain', colors: { body: '#ffffff', trim: '#0044aa' } }, from: 'made-up' },
      { kit: { slot: 2, pattern: 'plain', colors: { body: '#f2c200' } }, from: 'made-up' },
    ]);
    // Three colours: the third is the shorts'. Nothing of the like-club's is in a kit of a club with colours of its own.
    const three = defaultKits(ctx, { like: clubOf(state, NILE).spec.like, colors: ['#CC0000', '#ffffff', '#111111'] })!;
    expect(three[0]!.kit.colors).toEqual({ body: '#cc0000', trim: '#ffffff', shorts: '#111111' });
    expect(three.map((d) => d.from)).toEqual(['source', 'made-up', 'made-up']);
  });

  it('a light home shirt gets a dark away shirt: the club\'s own dark colour when it has one', () => {
    const like = clubOf(state, NILE).spec.like;
    const away = (colors: string[]): ClubKit['colors'] => defaultKits(ctx, { like, colors })![1]!.kit.colors;
    expect(away(['#f7d708', '#000000'])).toEqual({ body: '#000000', trim: '#f7d708' });
    // White alone: near-black, with white collar and cuffs.
    expect(away(['#ffffff'])).toEqual({ body: '#16181d', trim: '#ffffff' });
    // A dark shirt with a light colour of the club's: that colour, and not white.
    expect(away(['#0b1f4d', '#ffd700'])).toEqual({ body: '#ffd700', trim: '#0b1f4d' });
    // Two dark colours: white.
    expect(away(['#c21126', '#041a49'])).toEqual({ body: '#ffffff', trim: '#c21126' });
    // A second colour that is too near the first is not a kit to tell apart by.
    expect(away(['#cc0000', '#d01010'])).toEqual({ body: '#ffffff', trim: '#cc0000' });
  });

  it('the goalkeeper kit is the first of five colours that is far from both shirts', () => {
    const like = clubOf(state, NILE).spec.like;
    const keeper = (colors: string[]): string => defaultKits(ctx, { like, colors })![2]!.kit.colors.body;
    expect(keeper(['#cc0000', '#ffffff'])).toBe('#f2c200');
    // A yellow home shirt: green. A yellow home and a green away shirt: purple, because orange is too near the yellow.
    expect(keeper(['#f7d708', '#000000'])).toBe('#1f9d55');
    expect(keeper(['#f7d708', '#0a8a45'])).toBe('#7a3fc2');
  });

  it('a club the source has no colours for: each kit plain, in the colours the like-club\'s row names for that kit', () => {
    for (const teamId of [STARS, CANAL]) {
      const { spec } = clubOf(state, teamId);
      expect(sourceColors(spec)).toEqual([]);
      const kits = defaultKits(ctx, spec)!;
      expect(kits.map((d) => [d.kit.slot, d.kit.pattern, d.from])).toEqual([[0, 'plain', 'like-club'], [1, 'plain', 'like-club'], [2, 'plain', 'like-club']]);
      for (const { kit } of kits) {
        const row = rowColors(base.db, spec.like, kit.slot)!;
        const painted = kitRow(kit, kits).painted.colors;
        expect([painted.body, painted.trim, painted.shorts], `team ${teamId}, kit ${kit.slot}`).toEqual([row.prim, row.sec, row.tert]);
      }
    }
  });

  it('with nothing to paint from there is no rule: no colours, and no kit rows to read', () => {
    // The app before the squads are read: teamkits.txt is not loaded.
    expect(defaultKits(stockCtx(), { like: clubOf(state, STARS).spec.like })).toBeNull();
    // A club that has colours of its own needs no table.
    expect(defaultKits(stockCtx(), { like: 1, colors: ['#cc0000'] })!.map((d) => d.from)).toEqual(['source', 'made-up', 'made-up']);
    // A colour that is not one is passed over, and the same colour twice counts once.
    expect(sourceColors({ colors: ['red', '#CC0000', '#cc0000', '#fff', '#FFFFFF'] })).toEqual(['#cc0000', '#ffffff']);
  });
});

describe('painting the clubs', () => {
  const painted = paintAll(ctx, state);

  it('paints every club that has no painted kits, from the sample kit, and leaves a painted club as it is', () => {
    expect(clubsOf(state).every((c) => c.spec.kits === undefined)).toBe(true);
    for (const club of clubsOf(painted)) {
      expect(club.spec.kits!.like).toEqual(SAMPLE_KIT);
      expect(club.spec.kits!.kits).toEqual(defaultKits(ctx, club.spec)!.map((d) => d.kit));
    }
    // Everything else about a club is as it was.
    expect(clubsOf(painted).map(({ spec: { kits: _kits, ...spec }, ...club }) => ({ ...club, spec }))).toEqual(clubsOf(state));
    expect(paintAll(ctx, painted)).toBe(painted);
    // A club whose kit was changed keeps it when the others are painted.
    const striped = { ...defaultKits(ctx, clubOf(state, NILE).spec)![0]!.kit, pattern: 'stripes' as const };
    const one = setKit(paintClub(ctx, state, LEAGUE, source(NILE)), LEAGUE, source(NILE), striped);
    const all = paintAll(ctx, one);
    expect(clubOf(all, NILE).spec.kits!.kits[0]).toEqual(striped);
    expect(clubsOf(all).every((c) => c.spec.kits !== undefined)).toBe(true);
    // Nothing is painted for a club that is not there.
    expect(paintClub(ctx, state, LEAGUE, 'test:nobody')).toBe(state);
    expect(paintClub(ctx, state, 'd9', source(NILE))).toBe(state);
  });

  it('writes a row for each painted kit into teamkits.txt, and no other row of the club', () => {
    const before = at(state).working;
    const { working } = at(painted);
    expect(working.clubs.map((c) => c.error)).toEqual([null, null, null, null]);
    expect(working.counts.errors).toBe(0);
    expect(exportBlocker(working)).toBeNull();
    // Not painted: the kit rows of the like-club under the club's own id.
    expect(kitLines(before.db, NILE)).toEqual(kitLines(base.db, clubOf(state, NILE).spec.like));
    // Painted: its three kits. A plain shirt is 93% its colour; collar, cuffs and the label at the hem are the 6.
    expect(kitLines(working.db, NILE)).toEqual(['0 #cc0000 #ffffff', '1 #ffffff #cc0000', '2 #f2c200 #f2c200']);
    expect(kitLines(working.db, PORT)).toEqual(['0 #0044aa #0044aa', '1 #ffffff #0044aa', '2 #f2c200 #f2c200']);
    const table = working.db.tables.get('teamkits')!;
    const cell = (team: number, slot: number, name: string): string | undefined =>
      table.rows.find((r) => toInt(r[columnIndex(table, 'teamtechid')]) === team && toInt(r[columnIndex(table, 'teamkittypetechid')]) === slot)?.[columnIndex(table, name)];
    expect(['teamcolorprimpercent', 'teamcolorsecpercent', 'year'].map((c) => cell(NILE, 0, c))).toEqual(['93', '6', '0']);
    // The shorts of the home kit are white, and the number on a red shirt is light.
    expect(['teamcolortertr', 'teamcolortertg', 'teamcolortertb'].map((c) => cell(NILE, 0, c))).toEqual(['255', '255', '255']);
    expect(['jerseynumbercolorprimr', 'jerseynumbercolorprimg', 'jerseynumbercolorprimb'].map((c) => cell(NILE, 0, c))).toEqual(['220', '220', '220']);
    // The tables that were loaded are as they were.
    expect(base.db.tables.get('teamkits')!.rows.length).toBe(4054);
    expect(table.rows.length).toBe(4054 + 4 * 3);
  });

  it('a kit can be changed: pattern, colours, sleeves and side panels, and its row follows', () => {
    const home = clubOf(painted, NILE).spec.kits!.kits[0]!;
    // A pattern needs a second colour to be seen: the kit takes the colour of its collar and cuffs.
    const striped = withPattern(home, 'stripes');
    expect(striped).toEqual({ slot: 0, pattern: 'stripes', colors: { body: '#cc0000', trim: '#ffffff', shorts: '#ffffff', second: '#ffffff' } });
    // A kit that has a second colour keeps it, and a plain kit gains none.
    expect(withPattern(withColor(home, 'second', '#000000'), 'hoops').colors.second).toBe('#000000');
    expect(withPattern(striped, 'plain').colors.second).toBe('#ffffff');
    expect(withPattern(clubOf(painted, PORT).spec.kits!.kits[0]!, 'stripes').colors).toEqual({ body: '#0044aa' });
    // Only halves and a sash have a side to turn round.
    expect(withPattern({ ...home, pattern: 'sash', mirror: true }, 'halves').mirror).toBe(true);
    expect('mirror' in withPattern({ ...home, pattern: 'sash', mirror: true }, 'hoops')).toBe(false);
    // A colour is picked, or left to the shirt's colour again. The shirt's own colour cannot be left out.
    expect(withColor(home, 'shorts', '#00AA00').colors.shorts).toBe('#00aa00');
    expect('trim' in withColor(home, 'trim', null).colors).toBe(false);
    expect(withColor(home, 'body', null)).toBe(home);
    expect(withColor(home, 'number', '#ffff00').colors.number).toBe('#ffff00');

    const next = setKit(painted, LEAGUE, source(NILE), { ...striped, sleeves: 'second' });
    expect(clubOf(next, NILE).spec.kits!.kits.map((k) => [k.slot, k.pattern])).toEqual([[0, 'stripes'], [1, 'plain'], [2, 'plain']]);
    // The other clubs and the other kits are not touched.
    expect(clubsOf(next).filter((c) => c.spec.teamId !== NILE)).toEqual(clubsOf(painted).filter((c) => c.spec.teamId !== NILE));
    const { working } = at(next);
    expect(working.clubs.map((c) => c.error)).toEqual([null, null, null, null]);
    // Red is still the colour it has most of, with white stripes and sleeves now a good third of the shirt.
    const [line] = kitLines(working.db, NILE);
    expect(line).toBe('0 #cc0000 #ffffff');
    const row = planKits(at(next).ctx, next, working).clubs.find((c) => c.teamId === NILE)!.kits![0]!;
    expect(row.from).toBeNull();
    expect(row.row.primPercent + row.row.secPercent).toBe(99);
    expect(row.row.secPercent).toBeGreaterThan(33);
    // A club that is not painted has no kit to change.
    expect(setKit(state, LEAGUE, source(NILE), striped)).toBe(state);
  });

  it('a kit can be taken out and added again, a third and a fourth kit too; the home kit stays', () => {
    const club = clubOf(painted, NILE);
    expect(removeKit(painted, LEAGUE, source(NILE), 0)).toBe(painted);
    expect(removeKit(painted, LEAGUE, source(NILE), 3)).toBe(painted);
    const noAway = removeKit(painted, LEAGUE, source(NILE), 1);
    expect(clubOf(noAway, NILE).spec.kits!.kits.map((k) => k.slot)).toEqual([0, 2]);
    expect(planKits(ctx, noAway).clubs.find((c) => c.teamId === NILE)!.free).toEqual([1, 3, 4]);
    // Added again it is the rule's.
    expect(newKit(ctx, clubOf(noAway, NILE), 1)).toEqual(club.spec.kits!.kits[1]);
    // A kit the club has is not added twice, and an unpainted club is given none.
    expect(newKit(ctx, club, 1)).toBeNull();
    expect(newKit(ctx, clubOf(state, NILE), 3)).toBeNull();
    // A third kit: the home kit with shirt and collar the other way round, to change by hand.
    const third = newKit(ctx, club, 3)!;
    expect(third).toEqual({ slot: 3, pattern: 'plain', colors: { body: '#ffffff', trim: '#cc0000' } });
    expect(newKit(ctx, clubOf(painted, PORT), 4)).toEqual({ slot: 4, pattern: 'plain', colors: { body: '#ffffff', trim: '#0044aa' } });
    const four = setKit(painted, LEAGUE, source(NILE), third);
    expect(clubOf(four, NILE).spec.kits!.kits.map((k) => k.slot)).toEqual([0, 1, 2, 3]);
    expect(kitLines(at(four).working.db, NILE)).toEqual(['0 #cc0000 #ffffff', '1 #ffffff #cc0000', '2 #f2c200 #f2c200', '3 #ffffff #cc0000']);
  });

  it('taking the painted kits off gives a club the like-club\'s rows again', () => {
    const off = unpaintClub(painted, LEAGUE, source(NILE));
    expect(clubOf(off, NILE)).toEqual(clubOf(state, NILE));
    expect(clubOf(off, PORT).spec.kits).toBeDefined();
    expect(unpaintAll(painted)).toEqual(state);
    expect(unpaintAll(state)).toBe(state);
    expect(kitLines(at(off).working.db, NILE)).toEqual(kitLines(base.db, clubOf(state, NILE).spec.like));
  });

  it('is kept in a saved project', () => {
    const striped = setKit(painted, LEAGUE, source(NILE), { slot: 0, pattern: 'sash', colors: { body: '#cc0000', second: '#ffffff', number: '#ffff00' }, sleeves: 'second', mirror: true });
    expect(parseProjectState(JSON.parse(JSON.stringify(striped)))).toEqual(striped);
  });
});

describe('what the Kits screen is told', () => {
  it('lists every made club with its kits, or with what the rule would paint it', () => {
    const { working } = at(state);
    const plan = planKits(ctx, state, working);
    expect(plan).toMatchObject({ painted: 0, kits: 0, toPaint: 4 });
    expect(plan.clubs.map((c) => [c.teamId, c.name, c.design, c.kits, c.colors, c.error])).toEqual([
      [STARS, 'Delta Stars', 'd1', null, [], null],
      [NILE, 'Nile City', 'd1', null, ['#cc0000', '#ffffff'], null],
      [PORT, 'Delta Port', 'd1', null, ['#0044aa'], null],
      [CANAL, 'Canal Bank of Sinai', 'd1', null, [], null],
    ]);
    const nile = plan.clubs[1]!;
    expect(nile.league).toBe('Nile league');
    expect(nile.like.id).toBe(clubOf(state, NILE).spec.like);
    expect(nile.rule!.map((d) => d.from)).toEqual(['source', 'made-up', 'made-up']);
    expect(nile.free).toEqual([]);
  });

  it('says for each kit where its colours come from, until it is changed by hand', () => {
    const painted = paintAll(ctx, state);
    const plan = planKits(ctx, painted, at(painted).working);
    expect(plan).toMatchObject({ painted: 4, kits: 12, toPaint: 0 });
    expect(plan.clubs.map((c) => c.kits!.map((k) => `${k.name}: ${k.from}`))).toEqual([
      ['home: like-club', 'away: like-club', 'goalkeeper: like-club'],
      ['home: source', 'away: made-up', 'goalkeeper: made-up'],
      ['home: source', 'away: made-up', 'goalkeeper: made-up'],
      ['home: like-club', 'away: like-club', 'goalkeeper: like-club'],
    ]);
    const home = plan.clubs[1]!.kits![0]!;
    expect(home.painted).toEqual({ slot: 0, pattern: 'plain', colors: { body: '#cc0000', second: '#cc0000', trim: '#ffffff', shorts: '#ffffff', number: '#dcdcdc' }, sleeves: 'body', panels: 'body', mirror: false });
    expect(home.row).toEqual({ prim: '#cc0000', primPercent: 93, sec: '#ffffff', secPercent: 6, shorts: '#ffffff', number: '#dcdcdc', shortsNumber: '#0c0c0c' });
    expect(home.numberPicked).toBe(false);
    expect(plan.clubs[1]!.free).toEqual([3, 4]);
    // The shorts and the numbers are not in the picture: two kits that differ only there are one picture.
    expect(pictureKey(home.painted)).toBe('plain|#cc0000|#cc0000|#ffffff|body|body|');
    expect(pictureKey(kitRow({ ...home.kit, colors: { ...home.kit.colors, shorts: '#000000', number: '#ffff00' } }, null).painted)).toBe(pictureKey(home.painted));
    expect(pictureDesign(home.painted)).toEqual({ pattern: 'plain', colors: { body: '#cc0000', second: '#cc0000', trim: '#ffffff' }, sleeves: 'body', panels: 'body', mirror: false });
    // Changed by hand: nobody's rule any more.
    const changed = setKit(painted, LEAGUE, source(NILE), withColor(home.kit, 'trim', '#000000'));
    expect(planKits(ctx, changed).clubs[1]!.kits!.map((k) => k.from)).toEqual([null, 'made-up', 'made-up']);
  });

  it('a kit that cannot be painted says so, and holds the export', () => {
    const painted = paintClub(ctx, state, LEAGUE, source(NILE));
    const broken: ProjectState = setKit(painted, LEAGUE, source(NILE), { slot: 1, pattern: 'plain', colors: { body: 'red' } });
    const { working, ctx: now } = at(broken);
    const club = planKits(now, broken, working).clubs[1]!;
    expect(club.error).toBe('the away kit: the body colour "red" is not a colour; write it as #rrggbb');
    expect(club.kits).toEqual([]);
    expect(working.clubs[1]!.error).toBe('the away kit: the body colour "red" is not a colour; write it as #rrggbb');
    expect(exportBlocker(working)).toBe('One club cannot be written into the database yet. Open its league on the Import screen to see why.');
  });
});

describe('an export with painted kits', () => {
  const painted = paintAll(ctx, state);
  const file = (files: { name: string; bytes: Uint8Array }[], name: string): Uint8Array => files.find((f) => f.name === name)!.bytes;

  it('lists them in kits.json for the kit maker, and the command line builds the same files from its project', () => {
    const { working } = at(painted);
    expect(kitsToPaint(working)).toMatchObject({ kits: 12, clubs: 4, error: null });
    expect(kitsToPaint(at(state).working)).toEqual({ manifest: null, kits: 0, clubs: 0, error: null });
    const check = planExport(base, painted, working, WHEN);
    if (!check.ok) throw new Error(check.reason);
    const { files } = check.plan;
    expect(check.plan).toMatchObject({ kits: 12, kitClubs: 4, folder: 'compforge-20261206-101500' });
    // One file more than without kits: the list. The textures are the kit maker's to write.
    expect(files).toHaveLength(exportFileCount(working));
    expect(exportFileCount(working)).toBe(exportFileCount(at(state).working) + 1);
    expect(files.map((f) => f.name).filter((n) => !n.includes('/'))).toEqual([STRINGS_TO_ADD, KITS_FILE, PROJECT_FILE]);

    const listed = JSON.parse(decodeBytes(file(files, KITS_FILE))) as { format: string; sample: unknown; kits: { team: number; slot: number; year: number; name: string; pattern: string; colors: Record<string, string> }[] };
    expect(listed.format).toBe(KITS_FORMAT);
    expect(listed.sample).toEqual(SAMPLE_KIT);
    expect(listed.kits.map((k) => `${k.team}_${k.slot}_${k.year}`)).toEqual([STARS, NILE, PORT, CANAL].flatMap((team) => [0, 1, 2].map((slot) => `${team}_${slot}_0`)));
    expect(listed.kits[3]).toEqual({
      team: NILE, slot: 0, year: 0, name: 'Nile City', pattern: 'plain',
      colors: { body: '#cc0000', second: '#cc0000', trim: '#ffffff', shorts: '#ffffff', number: '#dcdcdc' }, sleeves: 'body', panels: 'body', mirror: false,
    });

    // The project file carries the kits with their clubs, so `compforge export project.json` writes the same list and the same rows.
    const project = parseProject(JSON.parse(decodeBytes(file(files, PROJECT_FILE))));
    expect(project.builder).toEqual(JSON.parse(JSON.stringify(painted)));
    expect(decodeBytes(file(files, KITS_FILE))).toBe(formatKitManifest(projectKits(project.operations)!));
    const again = applyDbOperations(base.db, project.operations).db!;
    expect(decodeBytes(file(files, exportTableFile('teamkits'))) === serializeTable(again.tables.get('teamkits')!)).toBe(true);
    // The rows of the list are in the table that goes out with it.
    const lines = decodeBytes(file(files, exportTableFile('teamkits'))).split('\r\n');
    const head = lines[0]!.split('\t');
    const [team, slot] = [head.indexOf('teamtechid'), head.indexOf('teamkittypetechid')];
    const rows = new Set(lines.slice(1).map((l) => l.split('\t')).map((cells) => `${cells[team]}_${cells[slot]}`));
    for (const kit of listed.kits) expect(rows.has(`${kit.team}_${kit.slot}`), `${kit.team}_${kit.slot}`).toBe(true);
  });
});
