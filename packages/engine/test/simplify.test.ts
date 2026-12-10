/**
 * The simplifier (SMART.md §2, Samer's paper; src/analyze/simplify.ts): what could be taken
 * out of a competition with nothing changing, and the check that has to pass first.
 *
 * The paper's test is stock: "the World Cup simplifies to 4 setup stages and passes
 * equivalence; UCL and the cups show their pass-throughs; the golden test still passes for
 * unsimplified stock". What is offered and what is only shown is Claude's (each with its
 * reason), and so is how the check is made; both are held here.
 */
import { describe, expect, it } from 'vitest';
import {
  analyzeCompetition, applyOperations, applySimplify, checkEquivalence, cloneModel, EQUIVALENCE_LABEL, formatRun, formatSetup, indexes, LEVEL, nodePath, parse,
  parseProject, prepareExport, removeNode, resolvePath, serialize, setting, simplified, simplifiedCopy, SIMPLIFY_RULE_LABEL, simplifyPlan, slotCount, toInt, touch,
  type CompdataFiles, type EquivalenceCheck, type EquivalenceWhat, type Model, type SimplifyCandidate, type SimplifyPlan,
} from '../src/index.ts';
import { crlf, loadEntryDb, stockFiles, stockModel } from './helpers.ts';

const stock = stockModel();
const db = loadEntryDb();
const WORLD_CUP = 'C1991';

const idOf = (model: Model, path: string): number => {
  const id = resolvePath(model, path);
  if (id === undefined) throw new Error(`nothing at ${path}`);
  return id;
};
/** A sentence with the paths of the objects it names put in. */
const say = (model: Model, text: string): string => text.replace(/\{obj:(-?\d+)\}/g, (_, id: string) => nodePath(model, Number(id)));
const plan = (model: Model, path: string, options: Parameters<typeof simplifyPlan>[2] = {}): SimplifyPlan => simplifyPlan(model, idOf(model, path), options);
const check = (result: { checks: EquivalenceCheck[] }, what: EquivalenceWhat): EquivalenceCheck => {
  const found = result.checks.find((c) => c.what === what);
  if (!found) throw new Error(`no check of ${what}`);
  return found;
};
const reasons = (model: Model, candidate: SimplifyCandidate): string => candidate.reasons.map((r) => say(model, r)).join(' | ');
/** The competitions of a model, as paths. */
const competitions = (model: Model): string[] =>
  model.nodeList.filter((n) => model.nodes.get(n.id) === n && (n.level === LEVEL.COMP || n.level === LEVEL.SPECIAL)).map((n) => nodePath(model, n.id));
/** The lines of each file, counted. */
const lineCounts = (files: CompdataFiles): Record<string, number> =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [name, text === '' ? 0 : text.split('\r\n').length - 1]));

/**
 * A pot collapsed by hand, the way SMART.md §2.2 says it: "incoming rows retarget to its
 * target, its outgoing rows are deleted". Written out here a second time, so the engine's own
 * way of doing it is held against another.
 */
function collapse(model: Model, potPath: string): void {
  const pot = idOf(model, potPath);
  const to = new Map((indexes(model).advFrom.get(pot) ?? []).map((row) => [row[1]!, [row[2]!, row[3]!] as const]));
  model.rows.advancement = model.rows.advancement.flatMap((row) => {
    if (toInt(row[0]) === pot) return [];
    if (toInt(row[2]) !== pot) return [row];
    const next = to.get(row[3]!)!;
    return [[row[0]!, row[1]!, next[0], next[1]]];
  });
  touch(model);
  removeNode(model, pot);
}

const POTS = Array.from({ length: 12 }, (_, i) => `${WORLD_CUP}/S3/G${i + 1}`);

describe('what the three rules find in stock', () => {
  const plans = new Map(competitions(stock).map((path) => [path, plan(stock, path)]));
  const withFinding = [...plans].filter(([, p]) => p.candidates.length > 0);

  it('finds something in eleven competitions, and offers to take one thing out', () => {
    expect(withFinding.map(([path]) => path)).toEqual([
      'C1991', 'UEFA/C981', 'UEFA/C223',
      'UEFA/ENGL/C414', 'UEFA/ENGL/C360', 'UEFA/ENGL/C361', 'UEFA/FRAN/C451', 'UEFA/GERM/C21', 'UEFA/GERM/C22', 'UEFA/ITAL/C33', 'UEFA/SPAN/C354',
    ]);
    const all = withFinding.flatMap(([, p]) => p.candidates);
    expect(all.filter((c) => c.offered).map((c) => c.stage)).toEqual(['C1991/S3']);
    expect(all.map((c) => c.rule).sort()).toEqual([...Array<string>(8).fill('dead'), ...Array<string>(3).fill('passThrough')]);
    // A finding that is not offered says why; one that is offered has nothing against it.
    for (const c of all) expect(c.reasons.length > 0, c.stage).toBe(!c.offered);
    // Only what is offered has an effect and a check.
    for (const [path, p] of plans) expect(p.effect !== null, path).toBe(path === WORLD_CUP);
    for (const [path, p] of plans) expect(p.check !== null, path).toBe(path === WORLD_CUP);
  });

  it('offers the twelve pots of the World Cup that only copy a drawn group into the group itself, and their stage', () => {
    const p = plan(stock, WORLD_CUP, { db, replays: 3 });
    expect(p.competition).toBe(WORLD_CUP);
    expect(p.candidates).toHaveLength(1);
    const [found] = p.candidates as [SimplifyCandidate];
    expect(found).toMatchObject({ rule: 'passThrough', stage: 'C1991/S3', offered: true, reasons: [] });
    expect(found.objects).toEqual(['C1991/S3', ...POTS]);
    expect(say(stock, found.text)).toBe(
      'The 12 pots of C1991/S3 only copy their teams 1:1 into the groups of C1991/S4. With the 48 rows that draw teams into them pointed straight at those groups, the stage and its pots can go.',
    );
    // SMART.md §2.2: "proof pattern: EURO draws pots straight into played groups". The EFL Trophy does too.
    expect(found.proof.map((line) => say(stock, line))).toEqual([
      'The files already have 72 rows that are a draw out of a pot straight into a table, in UEFA/C980 and UEFA/ENGL/C203.',
    ]);
    // 13 objects: the paper's "(-13 rows)" are the 13 lines of compobj.txt. 110 lines go in all.
    expect(p.effect).toEqual({
      objects: ['C1991/S3', ...POTS],
      lines: { compobj: 13, standings: 48, advancement: 48, settings: 1 },
      total: 110,
      retargeted: 48,
      setupStages: { before: 5, after: 4 },
    });
    expect(p.check!.equivalent).toBe(true);
    expect(p.check!.checks.map((c) => c.what)).toEqual(['files', 'entrants', 'pots', 'meet', 'paths', 'table', 'validator', 'replay']);
    expect(p.check!.checks.filter((c) => !c.ok || c.skipped)).toEqual([]);
    expect(check(p.check!, 'files').text).toBe(
      'What goes is 13 objects and the 97 lines that are theirs alone. 48 rows of advancement.txt name another group. Every other line of every file is as it was.',
    );
    expect(check(p.check!, 'table').text).toBe('The 8 places its table keeps at season end (UpdateTable) are read from the same places.');
    expect(check(p.check!, 'meet').text).toBe('The same in all 7 played stages, entry pool against entry pool (5 pools).');
    expect(check(p.check!, 'validator').text).toMatch(/^It says the same about the files before and after: no error, no warning and \d notes\.$/);
    expect(check(p.check!, 'replay').text).toMatch(/^3 times before and after, as the season 2030\/31: the same \d+ games with the same results, the same tables and the same findings\.$/);
  });

  it('without the database it says what was not compared, and still checks the rest', () => {
    const p = plan(stock, WORLD_CUP, { replays: 3 });
    expect(p.check!.equivalent).toBe(true);
    expect(p.check!.checks.filter((c) => c.skipped).map((c) => c.what)).toEqual(['entrants', 'replay']);
    expect(check(p.check!, 'entrants').text).toMatch(/^Not compared by the resolver: the database tables that say who is in which league are not loaded/);
    // No replays are asked for unless the caller says so.
    expect(plan(stock, WORLD_CUP, { db }).check!.checks.map((c) => c.what)).not.toContain('replay');
  });

  it('shows the pass-through of the Champions League and the one of the EURO qualifiers, and says why they stay', () => {
    const ucl = plan(stock, 'UEFA/C223').candidates;
    expect(ucl).toHaveLength(1);
    expect(ucl[0]).toMatchObject({ rule: 'passThrough', stage: 'UEFA/C223/S11', objects: ['UEFA/C223/S11/G1'], offered: false });
    expect(say(stock, ucl[0]!.text)).toBe(
      'UEFA/C223/S11/G1 only copies its one club 1:1 into UEFA/C223/S12/G1. With the one row that sends a club into it pointed straight at that group, the pot can go.',
    );
    expect(reasons(stock, ucl[0]!)).toBe(
      'The group that stays in UEFA/C223/S11 would be G2. Whether the game minds a stage whose groups are not numbered from G1 with no gap is not known, so CompForge leaves it.',
    );
    const qualifiers = plan(stock, 'UEFA/C981').candidates;
    expect(qualifiers).toHaveLength(1);
    expect(qualifiers[0]).toMatchObject({ rule: 'passThrough', stage: 'UEFA/C981/S2', objects: ['UEFA/C981/S2/G1'], offered: false });
    expect(reasons(stock, qualifiers[0]!)).toMatch(/^The groups that stay in UEFA\/C981\/S2 would be G2 and G3\./);
  });

  it('shows the empty first stage of eight play-offs, and takes none of them out', () => {
    const dead = withFinding.flatMap(([, p]) => p.candidates).filter((c) => c.rule === 'dead');
    expect(dead.map((c) => c.objects)).toEqual([
      ['UEFA/ENGL/C414/S1'], ['UEFA/ENGL/C360/S1'], ['UEFA/ENGL/C361/S1'], ['UEFA/FRAN/C451/S1'], ['UEFA/GERM/C21/S1'], ['UEFA/GERM/C22/S1'],
      ['UEFA/ITAL/C33/S1'], ['UEFA/SPAN/C354/S1'],
    ]);
    for (const c of dead) {
      expect(c.offered).toBe(false);
      expect(say(stock, c.text)).toBe(`${c.stage} holds no group: nothing enters it and nothing leaves it.`);
      expect(c.reasons).toEqual(['It is the first stage of its competition, and what the game does with an empty stage there is not known. It is shown and not taken out.']);
    }
  });

  it('has a name for every rule and every part of the check', () => {
    expect(Object.keys(SIMPLIFY_RULE_LABEL).sort()).toEqual(['dead', 'duplicateSorter', 'passThrough']);
    expect(Object.keys(EQUIVALENCE_LABEL)).toEqual(['files', 'entrants', 'pots', 'meet', 'paths', 'table', 'validator', 'replay']);
  });

  it('only reads the model: stock is byte for byte what it was', () => {
    expect(serialize(stock)).toEqual(stockFiles());
  });
});

describe('the World Cup, simplified', () => {
  const model = stockModel();
  const comp = idOf(model, WORLD_CUP);
  const effect = applySimplify(model, comp, { db });

  it('has four setup stages where it had five, and nothing more to take out', () => {
    expect(analyzeCompetition(stock, idOf(stock, WORLD_CUP))).toMatchObject({ setupStages: 5, passThroughs: 12 });
    expect(analyzeCompetition(model, comp)).toMatchObject({ setupStages: 4, passThroughs: 0, dead: 0 });
    expect(effect.setupStages).toEqual({ before: 5, after: 4 });
    expect(resolvePath(model, 'C1991/S3')).toBeUndefined();
    // No stage is renamed: stock's own stages have gaps too (the Champions League has no S7).
    expect(model.nodes.get(comp)!.children.map((id) => model.nodes.get(id)!.short)).toEqual(['S1', 'S2', 'S4', 'S5', 'S5B', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11']);
    expect(simplifyPlan(model, comp).candidates).toEqual([]);
    expect(() => applySimplify(model, comp)).toThrow(/simplify: there is nothing CompForge takes out of C1991/);
  });

  it('draws every team straight into its group', () => {
    const idx = indexes(model);
    for (let g = 1; g <= 12; g++) {
      const rows = idx.advTo.get(idOf(model, `C1991/S4/G${g}`)) ?? [];
      expect(rows.map((row) => row[3]).sort()).toEqual(['1', '2', '3', '4']);
      for (const row of rows) {
        expect(row[1]).toBe('0');
        expect(nodePath(model, toInt(row[0]))).toMatch(/^C1991\/S2\/G\d+$/);
      }
    }
  });

  it('is what the paper describes, done a second way by hand', () => {
    const byHand = stockModel();
    for (const pot of POTS) collapse(byHand, pot);
    removeNode(byHand, idOf(byHand, 'C1991/S3'));
    expect(prepareExport(byHand).files).toEqual(prepareExport(model).files);
  });

  it('exports with no error and no warning, 110 lines shorter and with nothing else changed', () => {
    const before = prepareExport(stock, { db });
    const after = prepareExport(model, { db });
    expect(after).toMatchObject({ ok: true, errors: 0, warnings: 0, infos: before.infos });
    const [was, now] = [lineCounts(before.files!), lineCounts(after.files!)];
    expect(Object.fromEntries(Object.keys(was).filter((file) => was[file] !== now[file]).map((file) => [file, was[file]! - now[file]!]))).toEqual({
      compobj: 13, standings: 48, advancement: 48, settings: 1,
    });
    expect(Object.values(effect.lines).reduce((sum, n) => sum + n, 0)).toBe(110);
    // The golden rule (CLAUDE.md §0.3) is about stock as it is: it still round-trips byte for byte.
    expect(serialize(stockModel())).toEqual(stockFiles());
  });

  it('is played as the same World Cup by the dry run, seed for seed', () => {
    const a = prepareExport(stock).model;
    const b = prepareExport(model).model;
    const [compA, compB] = [idOf(a, WORLD_CUP), idOf(b, WORLD_CUP)];
    const [setA, setB] = [formatSetup(a, db, compA)!, formatSetup(b, db, compB)!];
    for (const seed of [1, 7, 23]) {
      const [seasonA, seasonB] = [formatRun(a, setA, seed), formatRun(b, setB, seed)];
      expect(seasonB.comps.get(compB)).toMatchObject({ status: 'played', champion: seasonA.comps.get(compA)!.champion });
      expect(seasonB.matches.map((m) => [m.home, m.away, m.goals, m.day])).toEqual(seasonA.matches.map((m) => [m.home, m.away, m.goals, m.day]));
    }
  });

  it('leaves the model it is asked about alone when only a copy is wanted', () => {
    const fresh = stockModel();
    const result = simplified(fresh, idOf(fresh, WORLD_CUP));
    expect(serialize(fresh)).toEqual(stockFiles());
    expect(result.effect.total).toBe(110);
    expect(prepareExport(result.model).files).toEqual(prepareExport(model).files);
  });

  it('can be laid next to stock row by row: the copy keeps stock\'s ids, and says which rows name another group', () => {
    const found = plan(stock, WORLD_CUP, { db });
    const copy = simplifiedCopy(stock, found);
    expect(serialize(stock)).toEqual(stockFiles());
    // Not renumbered: what stays has the id it had.
    expect(copy.model.nodes.has(idOf(stock, 'C1991/S3'))).toBe(false);
    expect(idOf(copy.model, 'C1991/S4/G1')).toBe(idOf(stock, 'C1991/S4/G1'));
    expect(prepareExport(copy.model).files).toEqual(prepareExport(model).files);
    // The 48 draws, in the order of the file: each is a row of stock, and names the group its pot copied into.
    expect(copy.retargets).toHaveLength(found.effect!.retargeted);
    const at = new Map(stock.rows.advancement.map((row, i) => [row, i]));
    expect(copy.retargets.map((r) => at.get(r.before))).toEqual([...copy.retargets.map((r) => at.get(r.before)!)].sort((a, b) => a - b));
    const after = new Set(copy.model.rows.advancement);
    for (const { before, after: now } of copy.retargets) {
      expect(at.has(before)).toBe(true);
      expect(after.has(now)).toBe(true);
      expect(now.slice(0, 2)).toEqual(before.slice(0, 2));
      const [pot, group] = [nodePath(stock, toInt(before[2])), nodePath(stock, toInt(now[2]))];
      expect(pot).toMatch(/^C1991\/S3\/G\d+$/);
      expect(group).toBe(pot.replace('/S3/', '/S4/'));
    }
    // Every other row of the copy is the very row stock has.
    const moved = new Set(copy.retargets.map((r) => r.after));
    expect(copy.model.rows.advancement.filter((row) => !moved.has(row) && !at.has(row))).toEqual([]);
    expect(stock.rows.advancement.length - copy.model.rows.advancement.length).toBe(48);
  });
});

describe('when a pass-through is not offered', () => {
  /** A copy of stock with one more settings row. */
  const withSetting = (path: string, key: string, value: string): Model => {
    const model = cloneModel(stock);
    model.rows.settings = [...model.rows.settings, [String(idOf(model, path)), key, value]];
    touch(model);
    return model;
  };

  it('a draw would be made under a key: the group the pots copy into, or its stage, carries advance_...', () => {
    const model = withSetting('C1991/S4', 'advance_maxteamsassoc', '1');
    const found = plan(model, WORLD_CUP);
    expect(found.candidates[0]).toMatchObject({ rule: 'passThrough', offered: false });
    expect(found.candidates[0]!.reasons).toHaveLength(12);
    expect(say(model, found.candidates[0]!.reasons[0]!)).toBe(
      'Teams are drawn into C1991/S3/G1, and C1991/S4 carries advance_maxteamsassoc. A draw straight into C1991/S4/G1 would be made under that key, and a draw into the pot is not. Nobody knows that the two come to the same.',
    );
    expect(found.effect).toBeNull();
    expect(found.check).toBeNull();
  });

  it('another file names a pot', () => {
    const model = cloneModel(stock);
    model.rows.objectives = [...model.rows.objectives, [String(idOf(model, 'C1991/S3/G5')), 'CHAMPION', '1']];
    touch(model);
    const found = plan(model, WORLD_CUP).candidates[0]!;
    expect(found.offered).toBe(false);
    expect(reasons(model, found)).toBe('1 row of objectives.txt names C1991/S3/G5.');
  });

  it('the stage carries a row of its own that is not its type', () => {
    const model = withSetting('C1991/S3', 'info_prize_money', '500');
    const found = plan(model, WORLD_CUP).candidates[0]!;
    expect(found.offered).toBe(false);
    expect(reasons(model, found)).toBe('C1991/S3 carries info_prize_money, and what that does once the stage is gone is not known.');
  });

  it('the pots that would stay are not numbered from G1: the last eleven can go, the first eleven cannot', () => {
    // A row of its own makes a pot something else than a pass-through.
    const first = withSetting('C1991/S3/G1', 'info_prize_money', '500');
    const firstPlan = plan(first, WORLD_CUP, { db, replays: 2 });
    expect(firstPlan.candidates[0]).toMatchObject({ offered: true, reasons: [] });
    expect(firstPlan.candidates[0]!.objects).toEqual(POTS.slice(1));
    expect(say(first, firstPlan.candidates[0]!.text)).toMatch(/^11 pots of C1991\/S3 only copy their teams 1:1 into the groups of C1991\/S4\. .* the pots can go\.$/);
    // The stage stays, so the competition keeps its five setup stages.
    expect(firstPlan.effect).toMatchObject({ lines: { compobj: 11, standings: 44, advancement: 44 }, total: 99, retargeted: 44, setupStages: { before: 5, after: 5 } });
    expect(firstPlan.check!.equivalent).toBe(true);

    const last = withSetting('C1991/S3/G12', 'info_prize_money', '500');
    const lastPlan = plan(last, WORLD_CUP);
    expect(lastPlan.candidates[0]!.offered).toBe(false);
    expect(reasons(last, lastPlan.candidates[0]!)).toMatch(/^The group that stays in C1991\/S3 would be G12\. Whether the game minds/);
  });

  it('the stage stays, and carries a key the draws into its pots are made under', () => {
    const model = withSetting('C1991/S3/G1', 'info_prize_money', '500');
    model.rows.settings = [...model.rows.settings, [String(idOf(model, 'C1991/S3')), 'advance_random_draw_event', '1']];
    touch(model);
    const found = plan(model, WORLD_CUP).candidates[0]!;
    expect(found.objects).toEqual(POTS.slice(1));
    expect(found.offered).toBe(false);
    expect(reasons(model, found)).toBe(
      'Teams are drawn into 11 pots of C1991/S3 under advance_random_draw_event of C1991/S3. A draw straight into another group would not be made under that key, and nobody knows that the two come to the same.',
    );
  });

  it('the check finds a difference: the pots copy into the groups in another order than they are drawn in', () => {
    // S3/G1 copies into S4/G2 and S3/G2 into S4/G1. Every pot is still a pass-through, but with the pots
    // gone the rows of each draw would come in another order in the file, and with them who is drawn where.
    const model = cloneModel(stock);
    const [g1, g2] = [idOf(model, 'C1991/S3/G1'), idOf(model, 'C1991/S3/G2')];
    const [t1, t2] = [String(idOf(model, 'C1991/S4/G1')), String(idOf(model, 'C1991/S4/G2'))];
    model.rows.advancement = model.rows.advancement.map((row) => {
      if (toInt(row[0]) === g1) return [row[0]!, row[1]!, t2, row[3]!];
      if (toInt(row[0]) === g2) return [row[0]!, row[1]!, t1, row[3]!];
      return row;
    });
    touch(model);
    expect(analyzeCompetition(model, idOf(model, WORLD_CUP)).passThroughs).toBe(12);
    const found = plan(model, WORLD_CUP);
    expect(found.effect).toBeNull();
    expect(found.candidates[0]!.offered).toBe(false);
    expect(found.check!.equivalent).toBe(false);
    expect(found.check!.checks.filter((c) => !c.ok).map((c) => c.what)).toEqual(['paths']);
    expect(reasons(model, found.candidates[0]!)).toBe(
      'The check finds a difference. A team would come into a place another way. Place 1 of C1991/S4/G1 was "draw C1991/S2/G1#2" and would be "draw C1991/S2/G1#1".',
    );
    expect(() => applySimplify(model, idOf(model, WORLD_CUP))).toThrow(/there is nothing CompForge takes out of C1991 \(The check finds a difference/);
    // Nothing was taken out.
    expect(resolvePath(model, 'C1991/S3/G1')).toBe(g1);
  });
});

describe('the check on its own', () => {
  const after = simplified(stock, idOf(stock, WORLD_CUP)).model;

  it('two versions that are the same files are equivalent', () => {
    const same = checkEquivalence(stock, cloneModel(stock), WORLD_CUP, { db });
    expect(same.equivalent).toBe(true);
    expect(check(same, 'files').text).toBe('The two versions are the same files.');
  });

  it('refuses when two draws are pointed at each other\'s place', () => {
    const tampered = cloneModel(after);
    const group = idOf(tampered, 'C1991/S4/G1');
    const into = (indexes(tampered).advTo.get(group) ?? []).filter((row) => row[3] === '1' || row[3] === '2');
    expect(new Set(into.map((row) => row[0])).size).toBe(2);
    tampered.rows.advancement = tampered.rows.advancement.map((row) => (into.includes(row) ? [row[0]!, row[1]!, row[2]!, row[3] === '1' ? '2' : '1'] : row));
    touch(tampered);
    const result = checkEquivalence(stock, tampered, WORLD_CUP, { db });
    expect(result.equivalent).toBe(false);
    expect(result.checks.filter((c) => !c.ok).map((c) => c.what)).toEqual(['files', 'paths']);
    expect(check(result, 'files').text).toBe('More would change in the files than pots and empty setup stages going.');
    expect(check(result, 'files').differences.join(' | ')).toMatch(/advancement\.txt would gain the line .* advancement\.txt would lack the line/);
    expect(say(stock, check(result, 'paths').differences[0]!)).toMatch(/^place 1 of C1991\/S4\/G1 was "draw C1991\/S2\/G\d+#1" and would be "draw C1991\/S2\/G\d+#1"$/);
  });

  it('refuses when a pot that puts its clubs in order is taken out', () => {
    const tampered = cloneModel(stock);
    removeNode(tampered, idOf(tampered, 'UEFA/C223/S11/G2'));
    const result = checkEquivalence(stock, tampered, 'UEFA/C223', { db });
    expect(result.equivalent).toBe(false);
    expect(say(stock, check(result, 'files').differences[0]!)).toBe('UEFA/C223/S11/G2 would go, and it puts its clubs in an order of its own');
  });

  it('refuses when anything else in the files changes with it', () => {
    const tampered = cloneModel(after);
    const league = String(idOf(tampered, 'UEFA/ENGL/C13/S1/G1'));
    tampered.rows.settings = tampered.rows.settings.map((row) => (row[0] === league && row[1] === 'num_games' ? [row[0], row[1], '3'] : row));
    touch(tampered);
    const result = checkEquivalence(stock, tampered, WORLD_CUP);
    expect(result.equivalent).toBe(false);
    expect(check(result, 'files').differences).toEqual([
      'settings.txt would gain the line @UEFA/ENGL/C13/S1/G1,num_games,3',
      'settings.txt would lose the line @UEFA/ENGL/C13/S1/G1,num_games,2',
    ]);
  });

  it('refuses when a team is no longer sent on', () => {
    const tampered = cloneModel(after);
    const group = idOf(tampered, 'C1991/S4/G7');
    const dropped = (indexes(tampered).advTo.get(group) ?? [])[0]!;
    tampered.rows.advancement = tampered.rows.advancement.filter((row) => row !== dropped);
    touch(tampered);
    const result = checkEquivalence(stock, tampered, WORLD_CUP, { db, replays: 1 });
    expect(result.equivalent).toBe(false);
    expect(check(result, 'files').ok).toBe(false);
    expect(check(result, 'paths').ok).toBe(false);
    expect(check(result, 'validator').ok).toBe(false);
    expect(check(result, 'replay').ok).toBe(false);
  });

  it('reads the files as a project does: with its local names, a competition FET has no name for yet is a warning and not an error', () => {
    // The small cup is C9000, and the game has no TrophyName_Abbr15_9000.
    const model = tiny();
    const counts = (options: Parameters<typeof checkEquivalence>[3]): number[] => {
      const text = check(checkEquivalence(model, cloneModel(model), 'C9000', options), 'validator').text;
      const found = /: (no|\d+) errors?, (no|\d+) warnings? and /.exec(text);
      expect(found, text).not.toBeNull();
      return [found![1]!, found![2]!].map((n) => (n === 'no' ? 0 : Number(n)));
    };
    const [errors, warnings] = counts({ db }) as [number, number];
    expect(errors).toBeGreaterThan(0);
    expect(counts({ db, nameOverrides: { TrophyName_Abbr15_9000: 'Small Cup' } })).toEqual([errors - 1, warnings + 1]);
    expect(counts({ db, nameOverrides: new Map([['TrophyName_Abbr15_9000', 'Small Cup']]) })).toEqual([errors - 1, warnings + 1]);
  });

  it('would pass the two pots that are not offered: what holds them back is the rule about group names, or the order of a draw', () => {
    // The Champions League's pot of one: collapsed by hand, everything the check compares is the same.
    // The dry run cannot play the competition (CLAUDE.md §12 item 5), so no season is compared.
    const ucl = cloneModel(stock);
    collapse(ucl, 'UEFA/C223/S11/G1');
    const uclResult = checkEquivalence(stock, ucl, 'UEFA/C223', { db, replays: 2 });
    expect(uclResult.equivalent).toBe(true);
    expect(check(uclResult, 'replay')).toMatchObject({ ok: true, skipped: true });
    expect(say(stock, check(uclResult, 'replay').text)).toMatch(/^Not played: the dry run leaves UEFA\/C223 out\./);
    // The EURO qualifiers' pot: its five draws would come later in the file than the draws into the
    // two pots beside it, so each pot's first draw would be another one. The check refuses that.
    const qualifiers = cloneModel(stock);
    collapse(qualifiers, 'UEFA/C981/S2/G1');
    const result = checkEquivalence(stock, qualifiers, 'UEFA/C981', { db });
    expect(result.equivalent).toBe(false);
    expect(result.checks.filter((c) => !c.ok).map((c) => c.what)).toEqual(['pots', 'paths', 'table']);
    expect(say(stock, check(result, 'paths').differences[0]!)).toBe('place 1 of UEFA/C981/S2/G2 was "draw UEFA/C981/S1/G1#2" and would be "draw UEFA/C981/S1/G1#1"');
  });
});

/** A small cup: a pot filled from a league, a second pot, two semi-finals. */
function tiny(overrides: Partial<Record<'compobj' | 'settings' | 'standings' | 'advancement', string[]>> = {}): Model {
  const lines = {
    compobj: [
      '0,0,FIFA,FIFA,-1', '1,3,C9000,TrophyName_Abbr15_9000,0',
      '2,4,S1, ,1', '3,5,G1, ,2',
      '4,4,S2, ,1', '5,5,G1, ,4',
      '6,4,S3,FCE_Semi_Finals,1', '7,5,G1, ,6', '8,5,G2, ,6',
    ],
    settings: [
      '1,asset_id,9000', '1,comp_type,CUP',
      '2,match_stagetype,SETUP', '3,standings_sort,UEFACOEF',
      '4,match_stagetype,SETUP', '5,standings_sort,UEFACOEF',
      '6,match_stagetype,KO1LEG', '6,match_matchsituation,SEMI',
    ],
    standings: ['3,0', '3,1', '3,2', '3,3', '5,0', '5,1', '5,2', '5,3', '7,0', '7,1', '8,0', '8,1'],
    advancement: ['3,1,5,1', '3,2,5,2', '3,3,5,3', '3,4,5,4', '5,1,7,1', '5,4,7,2', '5,2,8,1', '5,3,8,2'],
    ...overrides,
  };
  return parse({
    compobj: crlf(...lines.compobj), settings: crlf(...lines.settings), standings: crlf(...lines.standings), advancement: crlf(...lines.advancement),
    schedule: crlf('6,300,1,2,2,1500'), tasks: crlf('1,start,FillFromLeague,3,13,0,0'), initteams: '', objectives: '', weather: '', compids: crlf('1'),
    activeteams: crlf('0', '1'),
  });
}

describe('a pot that copies into a pot that copies into a table', () => {
  // S1/G1 is filled; S2/G1 and S3/G1 each copy their four clubs on; S4/G1 is the table.
  const chain = (): Model => tiny({
    compobj: [
      '0,0,FIFA,FIFA,-1', '1,3,C9000,TrophyName_Abbr15_9000,0',
      '2,4,S1, ,1', '3,5,G1, ,2', '4,4,S2, ,1', '5,5,G1, ,4', '6,4,S3, ,1', '7,5,G1, ,6', '8,4,S4, ,1', '9,5,G1, ,8',
    ],
    settings: ['1,asset_id,9000', '1,comp_type,CUP', '2,match_stagetype,SETUP', '4,match_stagetype,SETUP', '6,match_stagetype,SETUP', '8,match_matchsituation,LEAGUE', '9,num_games,1'],
    standings: [3, 5, 7, 9].flatMap((group) => [0, 1, 2, 3].map((place) => `${group},${place}`)),
    advancement: [[3, 5], [5, 7], [7, 9]].flatMap(([from, to]) => [1, 2, 3, 4].map((place) => `${from},${place},${to},${place}`)),
  });
  /** A plan written by hand: both pots and their stages go, the pots in the order given. */
  const both = (pots: readonly string[]): SimplifyPlan => ({
    competition: 'C9000', effect: null, check: null,
    candidates: [{ rule: 'passThrough', stage: 'C9000/S2', objects: ['C9000/S2', 'C9000/S3', ...pots], offered: true, text: '', proof: [], reasons: [] }],
  });

  it.each([
    ['the first pot first', ['C9000/S2/G1', 'C9000/S3/G1']],
    ['the second pot first', ['C9000/S3/G1', 'C9000/S2/G1']],
  ])('leaves one row for each club, straight into the table, whichever pot goes first: %s', (_, pots) => {
    const model = chain();
    const copy = simplifiedCopy(model, both(pots));
    expect(copy.model.rows.advancement.map((row) => row.join(','))).toEqual(['3,1,9,1', '3,2,9,2', '3,3,9,3', '3,4,9,4']);
    // Each is still the row that sent the club into the first pot, however often it was pointed on.
    expect(copy.retargets.map((r) => `${r.before.join(',')} -> ${r.after.join(',')}`)).toEqual(['3,1,5,1 -> 3,1,9,1', '3,2,5,2 -> 3,2,9,2', '3,3,5,3 -> 3,3,9,3', '3,4,5,4 -> 3,4,9,4']);
    expect(copy.retargets.every((r) => model.rows.advancement.includes(r.before))).toBe(true);
    expect([...copy.model.nodes.keys()]).toEqual([0, 1, 2, 3, 8, 9]);
    expect(model.rows.advancement).toHaveLength(12);
  });
});

describe('two sorters in a row (SMART.md §2.2, rule S3): a suggestion only', () => {
  it('says so when the second pot puts the same clubs in order by the same keys, and takes nothing out', () => {
    const model = tiny();
    const found = simplifyPlan(model, 1);
    expect(found.candidates).toHaveLength(1);
    expect(found.candidates[0]).toMatchObject({ rule: 'duplicateSorter', stage: 'C9000/S1', objects: [], offered: false });
    expect(say(model, found.candidates[0]!.text)).toBe('C9000/S1/G1 and C9000/S2/G1 put the same 4 clubs in order by the same keys (UEFACOEF), one straight after the other.');
    expect(found.candidates[0]!.reasons).toEqual([
      'That the second order replaces the first is a reading of the files (INFERRED), not something the game has shown. SMART.md has this rule as a suggestion only, so nothing is taken out.',
    ]);
    expect(found.effect).toBeNull();
    expect(() => applySimplify(model, 1)).toThrow(/there is nothing CompForge takes out of C9000/);
  });

  it('says nothing when the keys differ, or when the second pot holds only some of the clubs', () => {
    const otherKeys = tiny({
      settings: [
        '1,asset_id,9000', '1,comp_type,CUP', '2,match_stagetype,SETUP', '3,standings_sort,UEFACOEF', '4,match_stagetype,SETUP', '5,standings_sort,TEAMRATING',
        '6,match_stagetype,KO1LEG', '6,match_matchsituation,SEMI',
      ],
    });
    expect(simplifyPlan(otherKeys, 1).candidates).toEqual([]);
    const some = tiny({
      standings: ['3,0', '3,1', '3,2', '3,3', '5,0', '5,1', '7,0', '7,1', '8,0', '8,1'],
      advancement: ['3,1,5,1', '3,2,5,2', '3,3,7,2', '3,4,8,2', '5,1,7,1', '5,2,8,1'],
    });
    expect(simplifyPlan(some, 1).candidates.filter((c) => c.rule === 'duplicateSorter')).toEqual([]);
  });
});

describe('dead pots and groups (SMART.md §2.2, rule S2): shown, each with why it stays', () => {
  // S2 holds three pots: one that clubs come into and nothing leaves, one that nothing enters and
  // that feeds a tie, and one that nothing enters or leaves. The second semi-final is fed by the pot nobody is in.
  const model = tiny({
    compobj: [
      '0,0,FIFA,FIFA,-1', '1,3,C9000,TrophyName_Abbr15_9000,0',
      '2,4,S1, ,1', '3,5,G1, ,2',
      '4,4,S2, ,1', '5,5,G1, ,4', '6,5,G2, ,4', '7,5,G3, ,4',
      '8,4,S3,FCE_Semi_Finals,1', '9,5,G1, ,8', '10,5,G2, ,8', '11,5,G3, ,8',
    ],
    settings: ['1,asset_id,9000', '1,comp_type,CUP', '2,match_stagetype,SETUP', '4,match_stagetype,SETUP', '8,match_stagetype,KO1LEG', '8,match_matchsituation,SEMI'],
    standings: ['3,0', '3,1', '3,2', '3,3', '5,0', '5,1', '6,0', '6,1', '7,0', '7,1', '9,0', '9,1', '10,0', '10,1', '11,0', '11,1'],
    advancement: ['3,3,5,1', '3,4,5,2', '3,1,9,1', '3,2,9,2', '6,1,10,1', '6,2,10,2'],
  });

  it('names each, and offers none', () => {
    const found = simplifyPlan(model, 1).candidates;
    expect(found.every((c) => c.rule === 'dead' && !c.offered)).toBe(true);
    expect(found.map((c) => `${c.objects.join()}: ${say(model, c.text)} ${c.reasons.join(' ')}`)).toEqual([
      'C9000/S2/G1: Clubs come into C9000/S2/G1 and nothing takes them on. Whether the game treats a club that is sent nowhere like one that ends in a pot is not known. It is shown and not taken out.',
      'C9000/S2/G2: Nothing enters C9000/S2/G2. The 2 places it feeds would stay empty with or without it. That is a mistake to repair, not waste to take out.',
      'C9000/S2/G3: Nothing enters C9000/S2/G3. The dry run stops at a place nobody fills, so taking it out would change what the dry run says. That is a repair, not a simplification.',
      'C9000/S3/G3: Games are meant to be played in C9000/S3/G3 and nothing fills it. That is a mistake to repair, not waste to take out.',
    ]);
  });
});

describe('a simplification in a project', () => {
  const removes = ['C1991/S3', ...POTS];

  it('is an operation of the project file', () => {
    const project = parseProject({ version: 2, compdata: 'stock', operations: [{ op: 'simplify', competition: 'C1991', removes }] });
    expect(project.operations).toEqual([{ op: 'simplify', competition: 'C1991', removes }]);
    const bad = (operation: unknown): (() => unknown) => () => parseProject({ version: 2, compdata: 'stock', operations: [operation] });
    expect(bad({ op: 'simplify', removes })).toThrow(/operations\[0\]: "competition" must be a path/);
    expect(bad({ op: 'simplify', competition: 'C1991' })).toThrow(/operations\[0\]: "removes" must be the list of paths/);
    expect(bad({ op: 'simplify', competition: 'C1991', removes: [] })).toThrow(/"removes" must be the list of paths/);
    expect(bad({ op: 'tidy' })).toThrow(/unknown op "tidy" \(known: addNation, addLeague, addClub, addPool, addNationalTeam, addCompetition, removeNode, simplify, replaceCompetition\)/);
  });

  it('is applied with its check, and says what it did', () => {
    const model = stockModel();
    const log = applyOperations(model, [{ op: 'simplify', competition: 'C1991', removes }], { db });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ objects: 13, collateral: [] });
    expect(log[0]!.text).toBe('simplified C1991: took out 13 objects and 110 lines, and pointed 48 rows of advancement.txt at another group');
    expect(analyzeCompetition(model, idOf(model, 'C1991')).setupStages).toBe(4);
    expect(prepareExport(model, { db })).toMatchObject({ ok: true, errors: 0, warnings: 0 });
  });

  it('fails when the competition would now lose something else than the project recorded', () => {
    const model = stockModel();
    expect(() => applyOperations(model, [{ op: 'simplify', competition: 'C1991', removes: removes.slice(0, 5) }])).toThrow(
      /^operation 1 \(simplify\): C1991 would now lose C1991\/S3, .* and C1991\/S3\/G12, and the project recorded C1991\/S3, .* and C1991\/S3\/G4\. Take the simplification off and make it again$/,
    );
    expect(serialize(model)).toEqual(stockFiles());
    expect(() => applyOperations(model, [{ op: 'simplify', competition: 'C1999', removes }])).toThrow(/^operation 1 \(simplify\): there is no object at "C1999"$/);
    expect(() => applyOperations(model, [{ op: 'simplify', competition: 'UEFA/C223', removes: ['UEFA/C223/S11/G1'] }])).toThrow(
      /^operation 1 \(simplify\): there is nothing CompForge takes out of UEFA\/C223 \(The group that stays in UEFA\/C223\/S11 would be G2\./,
    );
    // Applied twice, the second finds nothing left.
    const twice = [{ op: 'simplify', competition: 'C1991', removes }, { op: 'simplify', competition: 'C1991', removes }] as const;
    expect(() => applyOperations(stockModel(), twice)).toThrow(/^operation 2 \(simplify\): there is nothing CompForge takes out of C1991$/);
  });

  it('goes with the other operations of a project, before or after them', () => {
    const removal = { op: 'removeNode', node: 'UEFA/ENGL/C203' } as const;
    const simplification = { op: 'simplify', competition: 'C1991', removes } as const;
    const one = stockModel();
    applyOperations(one, [removal, simplification], { db });
    const other = stockModel();
    applyOperations(other, [simplification, removal], { db });
    expect(prepareExport(one).files).toEqual(prepareExport(other).files);
    expect(setting(one, idOf(one, 'C1991/S4'), 'match_stagetype')).toBe('LEAGUE');
    expect(slotCount(one, idOf(one, 'C1991/S4/G1'))).toBe(4);
  });
});
