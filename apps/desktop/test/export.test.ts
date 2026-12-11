/**
 * What an export writes (CLAUDE.md sections 0.2, 4.9, 7): the compdata of the working
 * model, the names to add in FET and the project, and what stands in its way. The files
 * are sorted: the compdata in the export's `compdata` folder (and the database tables in
 * its `squadfiles` folder: league-row.test.tsx and clubs.test.ts), the rest at the top.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { applyOperations, cloneModel, exportCompdataFile, FILES, parse, parseProject, prepareExport, removeNode, resolvePath } from '@compforge/engine';
import { loadCompdataDir } from '@compforge/engine/node';
import { describe, expect, it } from 'vitest';
import { EMPTY_PROJECT, type NationDesign, type ProjectState } from '../src/project/design.ts';
import { exportDryRun } from '../src/model/simulate.ts';
import { exportBlocker, exportDirOf, exportFileCount, exportFolder, planExport, PROJECT_FILE, STRINGS_TO_ADD } from '../src/project/export.ts';
import { buildWorking } from '../src/project/working.ts';
import { decodeBytes } from '../src/workspace/load.ts';
import { STOCK_DIR, stockWorkspace } from './helpers.ts';
import { built, named, options, projectOf } from './project-helpers.ts';

const ws = stockWorkspace();
const WHEN = new Date(2026, 10, 28, 15, 42, 10);

describe('what stands in the way of an export', () => {
  it('is a design that cannot be built', () => {
    // A confederation has no league table of its own for a play-off to take clubs from.
    const { state, working } = built([['league', 'UEFA/ENGL'], ['playoff', 'UEFA'], ['playoff', 'CAF']]);
    expect(exportBlocker(working)).toMatch(/^2 competitions cannot be built yet\. Open them in the Builder to see why\.$/);
    expect(planExport(ws, state, working, WHEN)).toEqual({ ok: false, reason: exportBlocker(working) });

    const one = built([['league', 'UEFA/ENGL'], ['playoff', 'UEFA']]);
    expect(exportBlocker(one.working)).toMatch(/^One competition cannot be built yet\. Open it in the Builder to see why\.$/);
  });

  it('is a validator error', () => {
    // A league of its own id that the database does not have: FillFromLeague would have nothing to fill from.
    const { state, working } = built([['league', 'UEFA/ENGL', options({ leagueId: undefined })]]);
    expect(working.counts.errors).toBeGreaterThan(0);
    expect(exportBlocker(working)).toMatch(/^The validator has (an error|\d+ errors)\. Nothing is exported until (it is|they are) fixed\.$/);
    expect(planExport(ws, state, working, WHEN)).toMatchObject({ ok: false });
  });

  it('is nothing at all for the stock data, and warnings only ask first', () => {
    expect(exportBlocker(buildWorking(ws, EMPTY_PROJECT))).toBeNull();
    const { working } = built([['cup', 'UEFA/SCOT']]);
    expect(working.counts).toMatchObject({ errors: 0, warnings: 1 });
    expect(exportBlocker(working)).toBeNull();
  });

  it('is never the dry run: what it finds is shown and asked about, and the export can still be made (Samer)', () => {
    // A second league competition for the Championship's clubs, with promotion and relegation of
    // its own. Every rule of the validator passes. Played through, two tables move clubs of one league.
    const zones = { champion: true, promotion: 2, promotionPlayoff: 4, relegation: 3, relegationPlayoff: 0 };
    const { state, working, ctx } = built([['league', 'UEFA/ENGL', options({ leagueId: 14, teams: 24, zones, promotesTo: 13, relegatesTo: 60 })]]);
    expect(working.counts.errors).toBe(0);
    const found = exportDryRun(ctx);
    expect(found.problems).toBeGreaterThan(0);
    expect(found.lines.length).toBe(found.problems + found.warnings);
    expect(found.lines[0]).toEqual({
      state: 'bad',
      text: '2026/27: EFL Championship has 24 clubs this season and would have 21 next season: 3 come up, 3 come down, 3 go up and 6 go down.',
    });
    // Problems first, and every name put in.
    expect(found.lines.map((l) => l.state)).toEqual([...found.lines.map((l) => l.state)].sort());
    expect(found.lines.every((l) => /^202[67]\/2[78]: /.test(l.text) && !/\{(team|obj|league|day):/.test(l.text))).toBe(true);
    // It does not stand in the way.
    expect(exportBlocker(working)).toBeNull();
    expect(planExport(ws, state, working, WHEN).ok).toBe(true);

    // The same league with nobody going up or down has nothing for the dry run to find.
    const still = built([['league', 'UEFA/ENGL', options({ leagueId: 14, teams: 24, zones: { champion: true, promotion: 0, promotionPlayoff: 0, relegation: 0, relegationPlayoff: 0 } })]]);
    expect(exportDryRun(still.ctx)).toEqual({ problems: 0, warnings: 0, lines: [] });
  });

  it.each(['league', 'splitLeague', 'playoff', 'cup', 'groupsKnockout', 'superCup', 'blocks'] as const)('a new %s, as the Builder first makes it, gives the dry run nothing to find', (kind) => {
    const parent = kind === 'groupsKnockout' ? 'UEFA/SWED' : kind === 'playoff' ? 'UEFA/ENGL' : 'UEFA/SCOT';
    const { working, ctx } = built([[kind, parent]]);
    expect(exportBlocker(working)).toBeNull();
    expect(exportDryRun(ctx)).toEqual({ problems: 0, warnings: 0, lines: [] });
  });

  // The ways from a group stage into a knockout that stock has (KNOCKOUT.md): each as the Builder makes it.
  it.each([
    ['crossed', 4, [{ league: 14, clubs: 16 }]],
    ['paired', 4, [{ league: 14, clubs: 16 }]],
    ['paired', 2, [{ league: 14, clubs: 8 }]],
    ['draw', 4, [{ league: 14, clubs: 16 }]],
    ['draw', 8, [{ league: 14, clubs: 24 }, { league: 60, clubs: 8 }]],
    ['bestThirds', 6, [{ league: 14, clubs: 24 }]],
    ['bestThirds', 12, [{ league: 14, clubs: 24 }, { league: 60, clubs: 24 }]],
  ] as const)('a group cup whose clubs go on "%s" from %i groups gives the validator and the dry run nothing to fix', (through, groups, enter) => {
    const { working, ctx } = built([['groupsKnockout', 'UEFA/ENGL', options({ enter, groups, groupSize: 4, through })]]);
    expect(working.designs[0]!.error).toBeNull();
    expect(exportBlocker(working)).toBeNull();
    // One warning: its name is not in FET yet. Nothing else.
    expect(working.issues.filter((i) => i.sev !== 'info').map((i) => i.code)).toEqual(['name.missing']);
    expect(exportDryRun(ctx)).toEqual({ problems: 0, warnings: 0, lines: [] });
  });
});

describe('an export', () => {
  const file = (files: { name: string; bytes: Uint8Array }[], name: string): Uint8Array => files.find((f) => f.name === name)!.bytes;

  it('goes to a folder named after the moment it was made', () => {
    expect(exportFolder(WHEN)).toBe('compforge-20261128-154210');
    expect(exportFolder(new Date(2027, 0, 5, 7, 3, 9))).toBe('compforge-20270105-070309');
  });

  it('of an untouched project is the stock compdata byte for byte, and the project file', () => {
    const working = buildWorking(ws, EMPTY_PROJECT);
    expect(exportBlocker(working)).toBeNull();
    expect(exportFileCount(working)).toBe(12);
    const check = planExport(ws, EMPTY_PROJECT, working, WHEN);
    if (!check.ok) throw new Error(check.reason);
    expect(check.plan.folder).toBe('compforge-20261128-154210');
    // Sorted: the 11 compdata files in the export's compdata folder, the project file at the top. No table changed, so none goes out.
    expect(check.plan.files.map((f) => f.name)).toEqual([...FILES.map((f) => `compdata/${f}.txt`), 'project.json']);
    expect(check.plan.files.map((f) => f.name)).toEqual([...FILES.map(exportCompdataFile), PROJECT_FILE]);
    expect(check.plan.tables).toEqual([]);
    for (const f of FILES) {
      expect(Buffer.from(file(check.plan.files, exportCompdataFile(f))).equals(readFileSync(path.join(STOCK_DIR, `${f}.txt`))), `${f}.txt`).toBe(true);
    }
    expect(check.plan).toMatchObject({ strings: 0, warnings: 0 });
  });

  it('writes the compdata, the names to add in FET, and a project the command line builds the same files from', () => {
    const { state, working } = built([
      ['league', 'UEFA/ENGL', named('Northern League', { leagueId: 14, teams: 24 })],
      ['cup', 'UEFA/SCOT', named('  Thistle Cup ')],
    ]);
    expect(exportBlocker(working)).toBeNull();
    expect(exportFileCount(working)).toBe(13);
    const check = planExport(ws, state, working, WHEN);
    if (!check.ok) throw new Error(check.reason);
    const { files } = check.plan;
    // The names to add are neither compdata nor a table: they stay at the top of the export, like the project file.
    expect(files.map((f) => f.name)).toEqual([...FILES.map(exportCompdataFile), STRINGS_TO_ADD, PROJECT_FILE]);
    expect(files.map((f) => f.name).slice(-2)).toEqual(['strings_to_add.txt', 'project.json']);
    expect(check.plan).toMatchObject({ strings: 2, warnings: 2 });

    // The compdata is what the working model serialises to, in the stock files' own line endings.
    for (const f of FILES) expect(decodeBytes(file(files, exportCompdataFile(f))), f).toBe(working.files![f]);
    expect(decodeBytes(file(files, 'compdata/compobj.txt'))).toMatch(/\r\n$/);

    // The FET import table includes the header, a zero hashid per name and the final blank line.
    expect(decodeBytes(file(files, STRINGS_TO_ADD))).toBe('stringid\tsourcetext\thashid\r\nTrophyName_Abbr15_9005\tNorthern League\t0\r\nTrophyName_Abbr15_9006\tThistle Cup\t0\r\n\r\n');

    const project = parseProject(JSON.parse(decodeBytes(file(files, PROJECT_FILE))));
    expect(project).toMatchObject({ version: 2, compdata: STOCK_DIR, nameOverrides: { TrophyName_Abbr15_9005: 'Northern League', TrophyName_Abbr15_9006: 'Thistle Cup' } });
    expect(project.builder).toEqual(JSON.parse(JSON.stringify(state)));
    const model = parse(loadCompdataDir(project.compdata).files);
    applyOperations(model, project.operations);
    expect(prepareExport(model, { db: ws.db, nameOverrides: project.nameOverrides }).files).toEqual(working.files);
  });

  it('holds everything the Builder can make: a new country, a hand-built competition, a pair of tournaments', () => {
    // In Mexico's place, where the league of an Apertura and Clausura (341) is in the database: the stock pair is taken out first.
    const model = cloneModel(ws.model);
    for (const p of ['CCAF/MEXI/C84', 'CCAF/MEXI/C85']) removeNode(model, resolvePath(model, p)!);
    const base = { ...ws, model };
    const egypt: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB', sunsetShift: 60 } };
    const designs = projectOf([
      ['aperturaClausura', 'CCAF/MEXI', named('Liga Nueva', { finals: 'playIn' })],
      ['blocks', 'UEFA/SCOT', named('Hand-built league')],
    ], base).designs;
    const state: ProjectState = { version: 1, designs, nations: [egypt] };
    const working = buildWorking(base, state);
    expect(working.designs.map((d) => d.error)).toEqual([null, null]);
    expect(working.nations.map((n) => n.error)).toEqual([null]);
    expect(exportBlocker(working)).toBeNull();
    const check = planExport(base, state, working, WHEN);
    if (!check.ok) throw new Error(check.reason);

    const project = parseProject(JSON.parse(decodeBytes(file(check.plan.files, PROJECT_FILE))));
    expect(project.operations.map((op) => (op.op === 'addCompetition' ? `${op.op} ${op.spec.kind}` : op.op))).toEqual([
      'addNation', 'addCompetition custom', 'addCompetition custom', 'addCompetition custom',
    ]);
    expect(project.builder).toEqual(JSON.parse(JSON.stringify(state)));
    // The league's own name is in the game already; the two tournaments and the hand-built league are to be added.
    expect(decodeBytes(file(check.plan.files, STRINGS_TO_ADD))).toBe(
      'stringid\tsourcetext\thashid\r\nTrophyName_Abbr15_9005\tLiga Nueva Apertura\t0\r\nTrophyName_Abbr15_9006\tLiga Nueva Clausura\t0\r\nTrophyName_Abbr15_9007\tHand-built league\t0\r\n\r\n',
    );
    // Applied again to the same starting files, the operations give the same compdata, line for line.
    const again = cloneModel(model);
    applyOperations(again, project.operations);
    expect(prepareExport(again, { db: ws.db, nameOverrides: project.nameOverrides }).files).toEqual(working.files);
    // Egypt's weather is Saudi Arabia's, an hour later.
    const egyptId = resolvePath(working.model, 'CAF/EGYP')!;
    expect(decodeBytes(file(check.plan.files, 'compdata/weather.txt'))).toContain(`${egyptId},1,70,10,10,0,10,1515,1615\r\n`);
  });

  it('knows its own folder from the path a writer gives back, whatever the system puts between folders', () => {
    expect(exportDirOf('C:\\repo\\exports\\compforge-1\\compdata\\compobj.txt', 'compdata/compobj.txt')).toBe('C:\\repo\\exports\\compforge-1');
    expect(exportDirOf('/repo/exports/compforge-1/squadfiles/teams.txt', 'squadfiles/teams.txt')).toBe('/repo/exports/compforge-1');
    expect(exportDirOf('C:\\repo\\exports\\compforge-1\\project.json', 'project.json')).toBe('C:\\repo\\exports\\compforge-1');
    // A writer that answers with another path: the folder that file is in.
    expect(exportDirOf('/somewhere/else/file.txt', 'compdata/compobj.txt')).toBe('/somewhere/else');
  });
});
