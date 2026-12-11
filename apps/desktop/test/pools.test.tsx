/**
 * A nation's pool in a project (ENTRY.md §2.10, Samer's paper; CLAUDE.md §4B): the clubs a
 * competition adds for the nations its rows take clubs of. Samer, 5 Dec 2026: CompForge writes
 * teamnationlinks.txt whole, "so that a CAF pool is a new league row plus a row for each of
 * its clubs".
 *
 * What the design keeps, what the working model and an export write, who the dry run then
 * seats, and what the Builder shows on a "clubs of a nation" row.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { applyDbOperations, exportTableFile, parseProject, serializeTable, type FillSpec } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { builderView } from '../src/model/builder.ts';
import { entryListView } from '../src/model/entries.ts';
import { nationPoolView, poolBlocker } from '../src/model/pools.ts';
import { nationsNamed, parseProjectState, partsOf, poolOf, withPool, type Design } from '../src/project/design.ts';
import { exportBlocker, planExport, PROJECT_FILE, STRINGS_TO_ADD } from '../src/project/export.ts';
import { buildWorking } from '../src/project/working.ts';
import { EntryList, FillForm, type PoolEdit } from '../src/ui/EntryList.tsx';
import { TeamPicker } from '../src/ui/TeamPicker.tsx';
import { decodeBytes } from '../src/workspace/load.ts';
import { DB_DIR, stockCtx, stockWorkspace } from './helpers.ts';
import { built, named, options, workingCtx, type Step } from './project-helpers.ts';
import { visibleText } from './render.ts';

const ws = stockWorkspace();
const stock = stockCtx();
const WHEN = new Date(2026, 11, 5, 18, 0, 0);
const MOROCCO = 129;
const SOUTH_AFRICA = 140;
const GREECE = 22;
/** A nation of CAF that no list has a club of. */
const TOGO = 144;
const OLYMPIACOS = 280;
/** Clubs of the game that no list has: the Saudi league's stand in for clubs of Morocco and South Africa. */
const saudi = stock.links.get(350)!.map((l) => l.teamId);
const [a, b, c] = [...saudi].sort((x, y) => x - y) as [number, number, number];
const name = (team: number): string => stock.teams.get(team)!.name;

/** Two clubs of Morocco, one of South Africa and two of Greece, then two whole leagues. */
const FILL: FillSpec[] = [{ nation: MOROCCO, clubs: 2 }, { nation: SOUTH_AFRICA, clubs: 1 }, { nation: GREECE, clubs: 2 }, { league: 13 }, { league: 53 }];
/** A league-phase cup under CAF that adds clubs to the pools of Morocco and South Africa. */
const cup = (change: (d: Design) => Design = (d) => d): Step => ['leaguePhase', 'CAF', (d) => change(withPool(withPool(named('CAF Champions League', { fill: FILL })(d), 0, MOROCCO, [b, a]), 0, SOUTH_AFRICA, [c]))];
const onDisk = (table: string): string => readFileSync(path.join(DB_DIR, `${table}.txt`), 'utf8');

describe('the clubs a design adds to nations\' pools', () => {
  const design = built([cup()]).state.designs[0]!;

  it('are kept for each competition, nation by nation, and a team is there once', () => {
    expect(nationsNamed(design)).toEqual([MOROCCO, SOUTH_AFRICA, GREECE]);
    expect(poolOf(design)).toEqual([{ team: b, nation: MOROCCO }, { team: a, nation: MOROCCO }, { team: c, nation: SOUTH_AFRICA }]);
    // Setting a nation's clubs leaves the other nations' alone; no clubs at all takes the list away.
    const fewer = withPool(design, 0, MOROCCO, [a, a]);
    expect(poolOf(fewer)).toEqual([{ team: c, nation: SOUTH_AFRICA }, { team: a, nation: MOROCCO }]);
    expect(withPool(fewer, 0, SOUTH_AFRICA, [])).toMatchObject({ pools: [[{ team: a, nation: MOROCCO }]] });
    expect('pools' in withPool(withPool(fewer, 0, SOUTH_AFRICA, []), 0, MOROCCO, [])).toBe(false);
  });

  it('count only for a nation one of the competition\'s rows names, and are there again when the row is', () => {
    const togo = options({ fill: [{ nation: TOGO, clubs: 2 }, ...FILL.slice(1)] })(design);
    expect(poolOf(togo)).toEqual([{ team: c, nation: SOUTH_AFRICA }]);
    expect(togo.pools).toEqual(design.pools);
    expect(poolOf(options({ fill: FILL })(togo))).toEqual(poolOf(design));
    // A design with no such row adds nothing.
    expect(poolOf(options({ fill: [{ league: 13 }] })(design))).toEqual([]);
  });

  it('belong to the competition they were added to: each cup of a pair has its own', () => {
    const { state, working } = built([['cupPair', 'CAF', (d) => withPool(options({ lowerFill: [{ nation: MOROCCO, clubs: 1 }, { league: 13 }, { league: 53 }] })(d), 1, MOROCCO, [a])]]);
    const pair = state.designs[0]!;
    expect(nationsNamed(pair, 0)).toEqual([]);
    expect(nationsNamed(pair, 1)).toEqual([MOROCCO]);
    expect(poolOf(pair, 0)).toEqual([]);
    expect(poolOf(pair, 1)).toEqual([{ team: a, nation: MOROCCO }]);
    // The lower cup's clubs go under the lower cup's own list, which gets the lower cup's name.
    const lower = partsOf(pair)[1]!;
    expect(working.pools).toEqual([{
      design: 'd1', part: 1, list: lower.number, error: null, clubs: [{ team: a, nation: MOROCCO }],
      league: { leagueId: lower.number, like: 1003, countryId: 211, level: 1, name: lower.name, clubs: [] },
    }]);
    expect(working.operations.map((op) => op.op)).toEqual(['addCompetition', 'addCompetition', 'addLeague', 'addPool']);
    expect(working.strings.map(([key]) => key)).toContain(`LeagueName_${lower.number}`);
  });

  it('come back from a saved project in the shape they were kept in, and nothing else does', () => {
    const saved = JSON.parse(JSON.stringify({ version: 1, designs: [design] })) as { designs: { pools: unknown }[] };
    expect(parseProjectState(saved).designs[0]!.pools).toEqual(design.pools);
    saved.designs[0]!.pools = [[{ team: a, nation: MOROCCO }, { team: a, nation: GREECE }, { team: 'x', nation: 1 }, { team: b }, 7], 'no list'];
    expect(parseProjectState(saved).designs[0]!.pools).toEqual([[{ team: a, nation: MOROCCO }], []]);
    saved.designs[0]!.pools = [[]];
    expect('pools' in parseProjectState(saved).designs[0]!).toBe(false);
  });
});

describe('what a pool writes', () => {
  const { state, working, ctx } = built([cup()]);
  const pot = `${working.designs[0]!.path}/S1/G1`;

  it('is a league row for the competition\'s own list and a row for each club', () => {
    expect(working.designs[0]!.path).toBe('CAF/C9005');
    expect(working.pools).toEqual([{
      design: 'd1', part: 0, list: 9005, error: null,
      // Made like the Libertadores' list, under Rest of World: CAF has no nation of its own in nations.txt.
      league: { leagueId: 9005, like: 1003, countryId: 211, level: 1, name: 'CAF Champions League', clubs: [] },
      clubs: [{ team: b, nation: MOROCCO }, { team: a, nation: MOROCCO }, { team: c, nation: SOUTH_AFRICA }],
    }]);
    expect(working.tables.map((t) => t.name).sort()).toEqual(['leagues', 'teamnationlinks']);
    expect(working.operations.map((op) => op.op)).toEqual(['addCompetition', 'addLeague', 'addPool']);
    const added = serializeTable(working.db.tables.get('teamnationlinks')!).split('\r\n').filter((line) => line.startsWith('9005\t'));
    expect(added).toEqual([`9005\t${a}\t${MOROCCO}`, `9005\t${b}\t${MOROCCO}`, `9005\t${c}\t${SOUTH_AFRICA}`]);
    // The loaded database is not touched.
    expect(serializeTable(ws.db.tables.get('teamnationlinks')!)).toBe(onDisk('teamnationlinks'));
    // A list is a league, so it needs a league's two names besides the competition's own.
    expect(working.strings).toEqual([
      ['TrophyName_Abbr15_9005', 'CAF Champions League'], ['LeagueName_9005', 'CAF Champions League'], ['LeagueName_Abbr15_9005', 'CAF Champions League'],
    ]);
    expect(working.counts.errors).toBe(0);
  });

  it('gives a list the country that stands for its confederation, where nations.txt has one', () => {
    const under = (parent: string) => built([['leaguePhase', parent, (d) => withPool(options({ fill: FILL })(d), 0, MOROCCO, [a])]]).working.pools[0]!.league;
    // CONMEBOL is nation 225, the country of the two CONMEBOL lists.
    expect(under('CNBL')).toMatchObject({ like: 1003, countryId: 225, level: 1, name: 'New league-phase cup' });
    // AFC is nation 226. Its object in compdata carries no confederation_id, so its number is its nations'.
    expect(under('AFC')).toMatchObject({ like: 1003, countryId: 226 });
    // No nation stands for UEFA, CONCACAF or OFC, as none does for CAF: Rest of World, the country of list 76.
    for (const parent of ['UEFA', 'CCAF', 'OFC', 'UEFA/ENGL']) expect(under(parent)).toMatchObject({ countryId: 211 });
    // A competition of the root sits under no confederation.
    expect(under('')).toMatchObject({ countryId: 211 });
  });

  it('seats the clubs of the competition\'s own list in the dry run, in the order of the file', () => {
    const rows = entryListView(ctx, pot, FILL).rows;
    expect(rows.slice(0, 3).map((row) => ({ state: row.state, reading: row.reading, clubs: row.clubs.map((club) => club.name), over: row.over }))).toEqual([
      { state: 'applied', reading: 'confirmed', clubs: [name(a), name(b)], over: 0 },
      { state: 'applied', reading: 'confirmed', clubs: [name(c)], over: 0 },
      // Four Greek clubs are in the game's own Rest of World list, and the row takes two: which two is the dry run's own reading.
      { state: 'applied', reading: 'own', clubs: ['AEK Athens', 'Olympiacos FC'], over: 0 },
    ]);
    // Without the pool the first two rows bring nobody.
    const bare = built([['leaguePhase', 'CAF', named('CAF Champions League', { fill: FILL })]]);
    expect(bare.working.pools).toEqual([]);
    expect(entryListView(bare.ctx, pot, FILL).rows.slice(0, 2).map((row) => row.clubs)).toEqual([[], []]);
  });

  it('blocks an out-of-range pool league before writing any tables', () => {
    expect(exportBlocker(working)).toContain('leagues.leagueid = "9005"');
    expect(planExport(ws, state, working, WHEN).ok).toBe(false);
  });

  it('goes out with an export: both tables whole, and a project the command line builds the same tables from', () => {
    const { state, working } = built([cup(named('CAF Champions League', { assetId: 4000 }))]);
    expect(exportBlocker(working)).toBeNull();
    const check = planExport(ws, state, working, WHEN);
    if (!check.ok) throw new Error(check.reason);
    const file = (wanted: string): string => decodeBytes(check.plan.files.find((f) => f.name === wanted)!.bytes);
    expect(check.plan.tables.sort()).toEqual(['leagues.txt', 'teamnationlinks.txt']);
    // Every row the project did not write is the file's own, byte for byte.
    let links = file(exportTableFile('teamnationlinks'));
    for (const [team, nation] of [[a, MOROCCO], [b, MOROCCO], [c, SOUTH_AFRICA]]) links = links.replace(`4000\t${team}\t${nation}\r\n`, '');
    expect(links).toBe(onDisk('teamnationlinks'));
    expect(file(exportTableFile('leagues')).replace('0\t1\t211\t2\t2\t4000\t2\t2\tCAF Champions League\t0\t0\t0\t0\r\n', '')).toBe(onDisk('leagues'));
    expect(file(STRINGS_TO_ADD)).toContain('LeagueName_4000\tCAF Champions League\t0\r\n');
    const project = parseProject(JSON.parse(file(PROJECT_FILE)));
    const again = applyDbOperations(ws.db, project.operations).db!;
    for (const table of ['leagues', 'teamnationlinks']) expect(serializeTable(again.tables.get(table)!)).toBe(file(exportTableFile(table)));
  });
});

describe('a pool that cannot be written', () => {
  it('says why, holds the export, and leaves no league row behind', () => {
    // Olympiacos are listed for Greece in the game's own Rest of World list: a team has one row.
    const { working } = built([cup((d) => withPool(d, 0, GREECE, [OLYMPIACOS]))]);
    expect(working.pools.map((p) => ({ list: p.list, league: p.league, error: p.error }))).toEqual([
      { list: 9005, league: null, error: 'team 280 already has a row in teamnationlinks.txt (list 76, nation 22); a team has one row' },
    ]);
    expect(working.tables).toEqual([]);
    expect(working.operations.map((op) => op.op)).toEqual(['addCompetition']);
    expect(working.strings.map(([key]) => key)).toEqual(['TrophyName_Abbr15_9005']);
    expect(exportBlocker(working)).toBe("The clubs one competition adds to a nation's pool cannot be written into the database yet. Open it in the Builder to see why.");
  });

  it('is a club another competition of the project has added already', () => {
    const second: Step = ['leaguePhase', 'CAF', (d) => withPool(options({ fill: [{ nation: MOROCCO, clubs: 1 }, { league: 13 }, { league: 53 }] })(d), 0, MOROCCO, [a])];
    const { working } = built([cup(), second]);
    expect(working.pools.map((p) => p.error)).toEqual([null, `team ${a} already has a row in teamnationlinks.txt (list 9005, nation ${MOROCCO}); a team has one row`]);
    // The first competition's pool is written all the same.
    expect(working.operations.map((op) => op.op)).toEqual(['addCompetition', 'addCompetition', 'addLeague', 'addPool']);
  });
});

describe('a nation\'s pool, as a row shows it', () => {
  const { state, working, ctx } = built([cup()]);
  const comp = working.designs[0]!.path!;
  const added = poolOf(state.designs[0]!);

  it('is every club the row can take, the competition\'s own list first', () => {
    const morocco = nationPoolView(ctx, comp, MOROCCO, added);
    expect(morocco).toMatchObject({ nation: MOROCCO, nationName: 'Morocco', women: false, live: true, added: [a, b] });
    expect(morocco.entries.map((e) => [e.club.name, e.list, e.own, e.added])).toEqual([
      [name(a), "this competition's own list", true, true], [name(b), "this competition's own list", true, true],
    ]);
    const greece = nationPoolView(ctx, comp, GREECE, added);
    expect(greece.added).toEqual([]);
    expect(greece.entries.map((e) => [e.club.name, e.list, e.added])).toEqual([
      ['AEK Athens', 'Rest of World Men', false], ['Olympiacos FC', 'Rest of World Men', false], ['PAOK FC', 'Rest of World Men', false], ['Panathinaikos FC', 'Rest of World Men', false],
    ]);
    // A nation no list has a club of.
    expect(nationPoolView(ctx, comp, TOGO, added)).toMatchObject({ nationName: 'Togo', live: true, entries: [], added: [] });
  });

  it('is not read while the competition is not built', () => {
    expect(nationPoolView(ctx, null, MOROCCO, added)).toMatchObject({ live: false, entries: [], added: [a, b] });
    expect(nationPoolView(ctx, 'CAF/C9999', MOROCCO, added)).toMatchObject({ live: false, entries: [] });
  });

  it('takes a club of the game or a made one, once: not a listed team, and not a team of the other kind', () => {
    const blocked = poolBlocker(ctx, false, [a, b]);
    expect(blocked(saudi[5]!)).toBeNull();
    // The clubs the pool holds are not in its own way.
    expect(blocked(a)).toBeNull();
    expect(blocked(OLYMPIACOS)).toBe('listed for Greece in Rest of World Men');
    expect(blocked(c)).toBe('listed for South Africa in CAF Champions League');
    const women = ctx.links.get(2216)![0]!.teamId;
    expect(blocked(women)).toBe("a women's team");
    expect(poolBlocker(ctx, true, [])(saudi[5]!)).toBe("a men's team");
    // A national team is in the list of national teams.
    const egypt = ctx.links.get(78)!.find((l) => ctx.teams.get(l.teamId)?.name === 'Egypt')!.teamId;
    expect(blocked(egypt)).toMatch(/^listed for Egypt in /);
  });
});

describe('the pool on a "clubs of a nation" row', () => {
  const { state, working, ctx } = built([cup()]);
  const vm = builderView(ctx, state, working, 'd1');
  const comp = working.designs[0]!.path!;
  const never = (): void => {};
  const pool = (error: string | null = null): PoolEdit => ({ list: 9005, clubs: vm.open!.pools[0]!.clubs, error, onChange: never });
  const form = (fill: FillSpec, edit: PoolEdit | undefined, self: string | null = comp): string =>
    visibleText(renderToString(<FillForm ctx={ctx} fill={fill} leagues={vm.leagues} self={self} pool={edit} onChange={never} />));

  it('is in the Builder\'s view of the design, one for each competition it makes', () => {
    expect(vm.open!.pools).toEqual([{ part: 0, list: 9005, error: null, clubs: [{ team: b, nation: MOROCCO }, { team: a, nation: MOROCCO }, { team: c, nation: SOUTH_AFRICA }] }]);
  });

  it('shows who the row can take, the clubs added here, and what an added club writes', () => {
    const page = form({ nation: MOROCCO, clubs: 2 }, pool());
    expect(page).toContain('The pool of Morocco: the clubs a row can take, in the order the dry run takes them');
    expect(page).toContain(`1 ${name(a)} this competition's own list · added here`);
    expect(page).toContain(`2 ${name(b)} this competition's own list · added here`);
    expect(page).toContain('Clubs you add to the pool of Morocco');
    expect(page).toContain("A club you add gets a row in teamnationlinks.txt under this competition's own list (league 9005 of leagues.txt, written like the game's own lists).");
    expect(page).toContain("A team has one row, so a club of the game's own lists stays where it is.");
    // The clubs of the game's own lists are shown and cannot be taken out here.
    const greece = form({ nation: GREECE, clubs: 2 }, pool());
    expect(greece).toContain('1 AEK Athens Rest of World Men 2 Olympiacos FC Rest of World Men 3 PAOK FC Rest of World Men 4 Panathinaikos FC Rest of World Men');
    expect(greece).toContain('Clubs you add to the pool of Greece None yet.');
  });

  it('says so when a nation has no club in the lists, when the competition is not built, and when the clubs cannot be written', () => {
    expect(form({ nation: TOGO, clubs: 1 }, pool())).toContain("No club of Togo is in the men's club lists of teamnationlinks.txt, so a row for it brings nobody. Add its clubs below.");
    expect(form({ nation: MOROCCO, clubs: 2 }, pool(), null)).toContain('Read from the files once the competition is built.');
    expect(form({ nation: MOROCCO, clubs: 2 }, pool('team 280 already has a row'))).toContain('The clubs added here cannot be written yet: team 280 already has a row');
    // A form that is given no pool shows the row's two settings and nothing more.
    expect(form({ nation: MOROCCO, clubs: 2 }, undefined)).not.toContain('The pool of');
  });

  it('lists the added clubs without an order of their own: the file is in team id order', () => {
    const html = renderToString(<TeamPicker ctx={ctx} teams={[a, b]} leagues={vm.leagues} ordered={false} label="Clubs you add" onChange={never} />);
    expect(html).not.toContain('class="bstep"');
    expect(html).not.toContain('class="tpick-n"');
    expect(html).toContain(`aria-label="Take ${name(a)} out"`);
    // The same list with an order has both.
    const numbered = renderToString(<TeamPicker ctx={ctx} teams={[a, b]} leagues={vm.leagues} onChange={never} />);
    expect(numbered).toContain('class="bstep"');
    expect(numbered).toContain('class="tpick-n"');
  });

  it('is on the row of the entry list that is open, and nowhere while no row is', () => {
    const html = renderToString(<EntryList ctx={ctx} legend="Who enters" pot={`${comp}/S1/G1`} places={36} fills={FILL} leagues={vm.leagues} own={[comp]} pool={pool()} onChange={never} />);
    const page = visibleText(html);
    // The rows say who they bring; the pool itself is behind the row.
    expect(page).toContain(name(a));
    expect(page).toContain('36 of 36 places');
    expect(page).not.toContain('The pool of Morocco');
  });
});
