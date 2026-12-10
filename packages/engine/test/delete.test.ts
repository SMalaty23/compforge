/**
 * Deleting a stock competition, and building another in its place (Samer, 9 Dec 2026: "make it
 * so we can delete pre existing comps and rebuild them with other stuff, or just delete them").
 *
 * What goes with a competition is worked out before anything changes (`deletionEffect`), and has
 * to be exactly what `removeNode` then takes. A new competition built in an old one's place
 * (`replaceCompetition`) sits where the old one sat, and the rows of other competitions that are
 * pointed at it stay on their own lines.
 */
import { describe, expect, it } from 'vitest';
import {
  applyOperations, cloneModel, compOf, deletionEffect, FILES, isLiveNode, LEVEL, nodePath, parseProject, pathRow, pathRowText, prepareExport, removeNode,
  replaceCompetition, resolvePath, samePathRow, serialize, setting, TASK_COL, toInt,
  type CupRoundSpec, type CupSpec, type Model, type PathRow, type PlayoffSpec,
} from '../src/index.ts';
import { loadEntryDb, stockModel } from './helpers.ts';
import { stockLastSeason, stockObjectives, stockRounds } from './templates-helpers.ts';

const stock = stockModel();
const db = loadEntryDb();
const stockText = serialize(stock);

const FA_CUP = 'UEFA/ENGL/C201';
const PREMIER_LEAGUE = 'UEFA/ENGL/C13';
const COMMUNITY_SHIELD = 'UEFA/ENGL/C228';
const CHAMPIONSHIP = 'UEFA/ENGL/C14';
const PLAY_OFFS = 'UEFA/ENGL/C414';
const CHAMPIONS_LEAGUE = 'UEFA/C223';
const EUROPA_LEAGUE = 'UEFA/C224';

const idOf = (model: Model, path: string): number => {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`nothing at ${path}`);
  return id;
};
const effectOf = (path: string) => deletionEffect(stock, idOf(stock, path));
const competitions = stock.nodeList.filter((n) => isLiveNode(stock, n) && (n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL)).map((n) => nodePath(stock, n.id));

describe('what goes with a stock competition', () => {
  it('the FA Cup: its 116 objects and their lines, and the two rows of other competitions that take its winner', () => {
    const effect = effectOf(FA_CUP);
    expect(effect.competition).toBe(FA_CUP);
    expect(effect.assetId).toBe(201);
    expect(effect.objects).toHaveLength(116);
    expect(effect.objects[0]).toBe(FA_CUP);
    // Its own lines: removeNode takes two more of tasks.txt, the two rows of other competitions below.
    expect(effect.lines).toEqual({ compobj: 116, settings: 154, standings: 394, advancement: 302, schedule: 26, tasks: 6, initteams: 2, objectives: 16, compids: 1 });
    expect(effect.own).toBe(116 + 154 + 394 + 302 + 26 + 6 + 2 + 16 + 1);
    expect(effect.links.map(({ file, kind, reader, at, names, places, backupLeague, what }) => ({ file, kind, reader, at, names, places, backupLeague, what }))).toEqual([
      { file: 'tasks', kind: 'table', reader: EUROPA_LEAGUE, at: `${EUROPA_LEAGUE}/S1/G1`, names: '', places: 1, backupLeague: 13, what: 'FillFromCompTableBackupLeague' },
      { file: 'tasks', kind: 'table', reader: COMMUNITY_SHIELD, at: `${COMMUNITY_SHIELD}/S1/G1`, names: '', places: 1, backupLeague: undefined, what: 'FillFromCompTable' },
    ]);
    // Each link is the row as the files have it, and the same row with its ids as paths.
    for (const link of effect.links) {
      expect(stock.rows.tasks[link.line - 1]).toBe(link.row);
      expect(link.path).toEqual(pathRow(stock, 'tasks', link.row));
    }
    expect(effect.links[1]!.path.cells).toEqual([COMMUNITY_SHIELD, 'start', 'FillFromCompTable', `${COMMUNITY_SHIELD}/S1/G1`, FA_CUP, '1', '0']);
    // No row names 201 as a league: the FA Cup is no league's competition.
    expect(effect.mentions).toEqual([]);
  });

  it("the Premier League: the Community Shield's row goes, and the rows that name league 13 by its id stay", () => {
    const effect = effectOf(PREMIER_LEAGUE);
    expect(effect.links.map((l) => `${l.reader} ${l.what} ${l.places}`)).toEqual([`${COMMUNITY_SHIELD} FillFromCompTable 1`]);
    const said = effect.mentions.map((m) => `${m.reader} ${m.what}`);
    // The Championship promotes into it, the two cups take its clubs, and the Europa League falls back on it.
    expect(said).toContain(`${CHAMPIONSHIP} info_league_promo`);
    expect(said).toContain(`${FA_CUP} FillFromLeagueInOrder`);
    expect(said).toContain(`${EUROPA_LEAGUE} FillFromCompTableBackupLeague`);
    for (const m of effect.mentions) {
      expect(m.row).toBe(stock.rows[m.file][m.line - 1]);
      expect(m.reader).not.toBe(PREMIER_LEAGUE);
      expect(m.row.join(',')).toMatch(/(^|,)13(,|$)/);
    }
  });

  it("the Championship's play-offs: the link of their league, and the six places of its table that lead into them", () => {
    const effect = effectOf(PLAY_OFFS);
    expect(effect.links.map((l) => l.level)).toEqual([LEVEL.COMP, ...Array.from({ length: 6 }, () => LEVEL.GROUP)]);
    expect(effect.links.map((l) => `${l.kind} ${l.reader} ${l.at} -> ${l.names}${l.position === undefined ? '' : ` ${l.position}:${l.slot}`}`)).toEqual([
      `forcecomp ${CHAMPIONSHIP} ${CHAMPIONSHIP} -> `,
      `into ${CHAMPIONSHIP} ${CHAMPIONSHIP}/S1/G1 -> S3/G1 5:1`,
      `into ${CHAMPIONSHIP} ${CHAMPIONSHIP}/S1/G1 -> S3/G1 8:2`,
      `into ${CHAMPIONSHIP} ${CHAMPIONSHIP}/S1/G1 -> S3/G2 6:1`,
      `into ${CHAMPIONSHIP} ${CHAMPIONSHIP}/S1/G1 -> S3/G2 7:2`,
      `into ${CHAMPIONSHIP} ${CHAMPIONSHIP}/S1/G1 -> S4/G1 3:1`,
      `into ${CHAMPIONSHIP} ${CHAMPIONSHIP}/S1/G1 -> S4/G2 4:1`,
    ]);
  });

  it('the Champions League: the two cups that leave its clubs out, the clubs that drop into the Europa League, and the UEFA Super Cup', () => {
    const kinds = effectOf(CHAMPIONS_LEAGUE).links.map((l) => `${l.kind} ${l.reader}`);
    expect(kinds.filter((k) => k.startsWith('dependency'))).toEqual(['dependency UEFA/C224', 'dependency UEFA/C226']);
    expect(kinds.filter((k) => k === `from ${EUROPA_LEAGUE}`)).toHaveLength(17);
    expect(kinds.filter((k) => k.startsWith('table'))).toEqual(['table UEFA/C232']);
  });

  it('is what removeNode then takes, for every stock competition', () => {
    for (const path of competitions) {
      const effect = effectOf(path);
      const model = cloneModel(stock);
      const removed = removeNode(model, idOf(model, path));
      expect(removed.removedIds.map((id) => nodePath(stock, id)), path).toEqual(effect.objects);
      const { compobj, ...rows } = effect.lines;
      const taken = Object.fromEntries(Object.entries(removed.removedRows).map(([file, n]) => [file, n! - effect.links.filter((l) => l.file === file).length]).filter(([, n]) => n !== 0));
      expect(taken, path).toEqual(rows);
      expect(compobj).toBe(effect.objects.length);
      expect(removed.collateral.map((c) => c.row), path).toEqual(effect.links.map((l) => l.row));
    }
  });

  it('refuses what is not a competition', () => {
    expect(() => deletionEffect(stock, idOf(stock, `${FA_CUP}/S3`))).toThrow(/is not a competition/);
    expect(() => deletionEffect(stock, idOf(stock, 'UEFA/ENGL'))).toThrow(/is not a competition/);
  });
});

describe('every stock competition, deleted on its own', () => {
  it('validates, or what breaks is in a competition that named it; and the stock files are as they were', () => {
    const broken: string[] = [];
    for (const path of competitions) {
      const effect = effectOf(path);
      const model = cloneModel(stock);
      applyOperations(model, [{ op: 'removeNode', node: path }]);
      const result = prepareExport(model, { db });
      const readers = new Set(effect.links.map((l) => l.reader));
      expect(result.warnings, path).toBe(0);
      for (const issue of result.issues) {
        if (issue.sev !== 'error') continue;
        const comp = issue.id === null ? undefined : compOf(result.model, issue.id);
        const where = comp ? nodePath(result.model, comp.id) : '(no competition)';
        // An error is about a competition that lost a row to the deletion, and only such a deletion has one.
        expect(readers.has(where), `${path}: ${issue.msg}`).toBe(true);
        broken.push(path);
      }
      expect(resolvePath(result.model, path)).toBeUndefined();
    }
    // The stock model itself was never changed.
    expect(serialize(stock)).toEqual(stockText);
    // 75 of the 104 leave no error and no warning. The other 29 leave places of a competition that read them empty
    // (entry.empty), or a knockout round with fewer clubs than places (ko.teams).
    expect(competitions).toHaveLength(104);
    expect(new Set(broken).size).toBe(29);
    expect(new Set(broken).has(FA_CUP)).toBe(true);
  });

  it('the FA Cup: the Community Shield is left with one club for two places', () => {
    const model = cloneModel(stock);
    applyOperations(model, [{ op: 'removeNode', node: FA_CUP }]);
    const result = prepareExport(model, { db });
    const errors = result.issues.filter((i) => i.sev === 'error');
    expect(errors.map((i) => i.code)).toEqual(['entry.empty']);
    expect(errors[0]!.msg).toMatch(/^C228\/S1\/G1 has 2 places and its fill tasks bring 1 club/);
  });
});

// ---------------------------------------------------------------------------
// a new competition in an old one's place
// ---------------------------------------------------------------------------

const koRound = (stage: string, more: Partial<CupRoundSpec> = {}): CupRoundSpec => ({
  schedule: { stage: stockRounds(stock, stage) },
  objectives: stockObjectives(stock, `${stage}/G1`),
  ...more,
});

/** The FA Cup as the cup template builds it again (templates.test.ts). */
const faCup = (): CupSpec => ({
  kind: 'cup', assetId: 201, pairing: 'draw', fill: 'FillFromLeagueInOrder',
  rounds: [
    koRound(`${FA_CUP}/S3`, { enter: [{ league: 61, clubs: 24 }], settings: [['info_prize_money', 26409], ['info_prize_money_drop', 100]] }),
    koRound(`${FA_CUP}/S5`, { enter: [{ league: 60, clubs: 24 }], settings: [['info_prize_money', 39680], ['info_prize_money_drop', 100]] }),
    koRound(`${FA_CUP}/S7`, { enter: [{ league: 14, clubs: 24 }, { league: 13, clubs: 20 }], settings: [['info_prize_money', 95708], ['info_prize_money_drop', 100]] }),
    koRound(`${FA_CUP}/S9`, { settings: [['info_prize_money', 142978], ['info_prize_money_drop', 100]] }),
    koRound(`${FA_CUP}/S11`, { settings: [['info_prize_money', 210095], ['info_prize_money_drop', 100], ['rule_allowadditionalsub', 'on']] }),
    koRound(`${FA_CUP}/S13`, { name: 'FCE_Round_6', settings: [['info_prize_money', 420191], ['info_prize_money_drop', 100], ['rule_allowadditionalsub', 'on']] }),
    koRound(`${FA_CUP}/S15`, { settings: [['info_prize_money', 1050451], ['info_prize_money_drop', 50], ['match_stadium', 155], ['rule_allowadditionalsub', 'on']] }),
    koRound(`${FA_CUP}/S16`, { settings: [['info_prize_money', 2100889], ['info_prize_money_drop', 50], ['match_canusefancards', 'on'], ['rule_allowadditionalsub', 'on']] }),
  ],
  recordPlaces: 2,
  lastSeason: stockLastSeason(stock, FA_CUP),
});

/** A small cup in the FA Cup's place: the Premier League's 20 clubs, seeded with byes, its winner and runner-up kept. */
const smallCup = (lastSeason: readonly number[] = stockLastSeason(stock, FA_CUP)): CupSpec => ({
  kind: 'cup', assetId: 201, pairing: 'seeded', fill: 'FillFromLeague',
  rounds: [0, 1, 2, 3, 4].map((i): CupRoundSpec => ({ ...(i === 0 ? { enter: [{ league: 13, clubs: 20 }] } : {}), schedule: { stage: [[{ day: 300 + 28 * i, time: 1500, min: 1, max: 8 }]] } })),
  recordPlaces: 2,
  lastSeason: [...lastSeason],
});

const linksOf = (model: Model, path: string): PathRow[] => deletionEffect(model, idOf(model, path)).links.map((l) => l.path);

describe('a new competition in the place of a stock one', () => {
  it('the FA Cup built again in its place, with the two rows pointed at it: every file as it was, but four settings in another order', () => {
    const model = cloneModel(stock);
    const result = replaceCompetition(model, idOf(model, FA_CUP), faCup(), { point: linksOf(model, FA_CUP) });
    expect(result.pointed).toHaveLength(2);
    expect([result.already, result.missing, result.failed, result.dropped]).toEqual([[], [], [], []]);
    expect(result.removed).toBe(116);
    const out = prepareExport(model, { db });
    expect(out.errors).toBe(0);
    for (const file of FILES) {
      if (file === 'settings') continue;
      expect(out.files![file], file).toBe(stockText[file]);
    }
    // The template writes the keys of an object in its own order (templates-helpers.ts compares them sorted by key).
    const before = stockText.settings!.split('\r\n');
    const after = out.files!.settings!.split('\r\n');
    expect([...after].sort()).toEqual([...before].sort());
    const moved = before.flatMap((line, i) => (line === after[i] ? [] : [line.split(',')[0]]));
    expect(moved).toHaveLength(4);
    expect(new Set(moved).size).toBe(1);
  });

  it('sits where the old one sat among its parent\'s children', () => {
    const model = cloneModel(stock);
    const england = model.nodes.get(idOf(model, 'UEFA/ENGL'))!;
    const order = england.children.map((c) => model.nodes.get(c)!.short);
    const result = replaceCompetition(model, idOf(model, FA_CUP), smallCup());
    expect(england.children.map((c) => model.nodes.get(c)!.short)).toEqual(order);
    expect(nodePath(model, result.comp)).toBe(FA_CUP);
  });

  it('points the rows it is given at the new competition, on the lines they had; the others go', () => {
    const model = cloneModel(stock);
    const links = linksOf(model, FA_CUP);
    const shieldRow = links.find((l) => l.cells[0] === COMMUNITY_SHIELD)!;
    /** The Community Shield's tasks in file order, with their ids as paths. */
    const shieldTasks = (m: Model): string[] => m.rows.tasks.filter((r) => nodePath(m, toInt(r[0])) === COMMUNITY_SHIELD).map((r) => pathRow(m, 'tasks', r).cells.join(','));
    const result = replaceCompetition(model, idOf(model, FA_CUP), smallCup(), { point: [shieldRow] });
    expect(result.pointed).toEqual([shieldRow]);
    // The Europa League's row was not asked for: it goes, as with a deletion.
    expect(result.dropped.map((d) => pathRow(stock, d.file, d.row).cells[0])).toEqual([EUROPA_LEAGUE]);
    // The new cup has the old one's address, so the row reads as it did, in its old place among the Community Shield's tasks.
    expect(shieldTasks(model)).toEqual(shieldTasks(stock));
    const row = model.rows.tasks.find((r) => samePathRow(pathRow(model, 'tasks', r), shieldRow))!;
    expect(toInt(row[TASK_COL.p1])).toBe(result.comp);
    // The Community Shield has its two clubs again: the small cup keeps its winner, and its last season is the FA Cup's.
    const out = prepareExport(model, { db });
    expect(out.issues.filter((i) => i.sev === 'error')).toEqual([]);
    expect(setting(out.model, resolvePath(out.model, FA_CUP)!, 'asset_id')).toBe('201');
  });

  it("does not write a row twice: a play-off built from the template writes its league's link and advancement itself", () => {
    const model = cloneModel(stock);
    const links = linksOf(model, PLAY_OFFS);
    // The Championship's play-offs as templates.test.ts builds them again.
    const spec: PlayoffSpec = {
      kind: 'playoff', assetId: 414, table: `${CHAMPIONSHIP}/S1/G1`, format: 'eliminator', first: 3, promotesTo: 13,
      schedule: {
        eliminator: { stage: stockRounds(stock, `${PLAY_OFFS}/S3`) },
        semi: { stage: stockRounds(stock, `${PLAY_OFFS}/S4`) },
        final: { ties: [stockRounds(stock, `${PLAY_OFFS}/S5/G1`)] },
      },
    };
    const result = replaceCompetition(model, idOf(model, PLAY_OFFS), spec, { point: links });
    expect(result.already).toEqual(links);
    expect(result.pointed).toEqual([]);
    const out = prepareExport(model, { db });
    expect(out.errors).toBe(0);
    const forced = out.model.rows.settings.filter((r) => r[1] === 'schedule_forcecomp' && nodePath(out.model, toInt(r[0])) === CHAMPIONSHIP);
    expect(forced.map((r) => nodePath(out.model, toInt(r[2])))).toEqual([PLAY_OFFS]);
  });

  it('says which rows it could not point, and throws for them unless told not to', () => {
    const links = linksOf(stock, PLAY_OFFS);
    // A final of two clubs has no S3 and no S4, where the play-off had its eliminators and its semi-finals.
    const final: CupSpec = { ...smallCup([]), assetId: 414, rounds: [{ enter: [{ league: 14, clubs: 2 }], schedule: { stage: [[{ day: 500, time: 1500, min: 1, max: 1 }]] } }] };
    const loose = cloneModel(stock);
    const result = replaceCompetition(loose, idOf(loose, PLAY_OFFS), final, { point: links, strict: false });
    expect(result.pointed.map((r) => r.cells[1])).toEqual(['schedule_forcecomp']);
    expect(result.failed.map((f) => f.why)).toEqual(['S3/G1', 'S3/G1', 'S3/G2', 'S3/G2', 'S4/G1', 'S4/G2'].map((at) => `the new competition has no ${at}`));
    expect(result.failed.map((f) => f.row)).toEqual(links.slice(1));
    expect(() => replaceCompetition(cloneModel(stock), idOf(stock, PLAY_OFFS), final, { point: links })).toThrow(/^replaceCompetition: 6 rows of other competitions cannot be pointed at the new UEFA\/ENGL\/C414: advancement\.txt: /);
  });

  it('says which rows it was given that are not in the files', () => {
    const ghost: PathRow = { file: 'tasks', cells: [COMMUNITY_SHIELD, 'start', 'FillFromCompTable', `${COMMUNITY_SHIELD}/S1/G1`, FA_CUP, '2', '0'] };
    const result = replaceCompetition(cloneModel(stock), idOf(stock, FA_CUP), smallCup(), { point: [ghost], strict: false });
    expect(result.missing).toEqual([ghost]);
    expect(() => replaceCompetition(cloneModel(stock), idOf(stock, FA_CUP), smallCup(), { point: [ghost] })).toThrow(
      `1 row of other competitions cannot be pointed at the new ${FA_CUP}: ${pathRowText(ghost)} is not in the files`,
    );
  });

  it('refuses what is not a competition, and a spec that cannot be built there', () => {
    expect(() => replaceCompetition(cloneModel(stock), idOf(stock, `${FA_CUP}/S3`), smallCup())).toThrow(/is not a competition/);
    // Another competition's asset id is not free.
    expect(() => replaceCompetition(cloneModel(stock), idOf(stock, FA_CUP), { ...smallCup(), assetId: 13 })).toThrow(/asset id 13 is already used/);
  });
});

describe('the project operation', () => {
  const point = linksOf(stock, FA_CUP);

  it('is read from a project file, and its rows must be rows', () => {
    const project = parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'replaceCompetition', node: FA_CUP, spec: smallCup(), point }] });
    expect(project.operations).toEqual([{ op: 'replaceCompetition', node: FA_CUP, spec: smallCup(), point }]);
    const bare = parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'replaceCompetition', node: FA_CUP, spec: smallCup() }] });
    expect(bare.operations[0]).toEqual({ op: 'replaceCompetition', node: FA_CUP, spec: smallCup() });
    const bad = (operation: unknown): (() => unknown) => () => parseProject({ version: 2, compdata: 'stock', operations: [operation] });
    expect(bad({ op: 'replaceCompetition', spec: smallCup() })).toThrow(/"node" must be the path of the competition it replaces/);
    expect(bad({ op: 'replaceCompetition', node: FA_CUP })).toThrow(/"spec" must be an object/);
    expect(bad({ op: 'replaceCompetition', node: FA_CUP, spec: smallCup(), point: [{ file: 'nope', cells: ['x'] }] })).toThrow(/"point" must be a list of rows/);
    expect(bad({ op: 'replaceCompetition', node: FA_CUP, spec: smallCup(), point: [{ file: 'tasks', cells: [1] }] })).toThrow(/"point" must be a list of rows/);
  });

  it('is applied in its place among the operations, and says what it did', () => {
    const model = cloneModel(stock);
    const log = applyOperations(model, [{ op: 'replaceCompetition', node: FA_CUP, spec: smallCup(), point }]);
    expect(log).toHaveLength(1);
    expect(log[0]!.text).toBe(`replaced ${FA_CUP} (116 objects) with a cup built in its place, and pointed 2 rows of other competitions at it`);
    expect(log[0]!.collateral).toEqual([]);
    expect(prepareExport(model, { db }).errors).toBe(0);
    expect(() => applyOperations(cloneModel(stock), [{ op: 'replaceCompetition', node: 'UEFA/ENGL/C9999', spec: smallCup() }])).toThrow(
      'operation 1 (replaceCompetition): there is no competition at "UEFA/ENGL/C9999"',
    );
    // A deletion first: then nothing is there to replace.
    expect(() => applyOperations(cloneModel(stock), [{ op: 'removeNode', node: FA_CUP }, { op: 'replaceCompetition', node: FA_CUP, spec: smallCup() }])).toThrow(/operation 2 \(replaceCompetition\): there is no competition at/);
  });
});
