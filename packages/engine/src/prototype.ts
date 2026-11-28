/**
 * The four competition shapes of the prototype (reference/compdata.js), ported as they are.
 *
 * They are NOT what FC 27 ships: fixtures are simply weekly, pairings are fixed where stock
 * draws, and the play-off sits inside the league competition. The real templates, copied
 * from stock competitions, are in src/templates. These stay because they are how the port
 * is checked against the prototype (test/parity.test.ts), and as a quick way to make a
 * structurally valid competition in a test.
 */
import { addNode, addRows } from './edit.ts';
import type { Model } from './model.ts';
import { LEVEL, levelName } from './schema.ts';
import type { CreatedCompetition } from './templates/common.ts';

export type PrototypeSpec =
  | { kind: 'league'; assetId: number; teams: number; legs: number; startDay?: number }
  | { kind: 'leagueplayoff'; assetId: number; teams: number; legs: number; startDay?: number }
  | { kind: 'cup'; assetId: number; teams: number; koLegs: 1 | 2; feedAsset?: number; startDay?: number }
  | {
      kind: 'groupsko'; assetId: number; groups: number; groupSize: number; legs: number; advance: number;
      koLegs: 1 | 2; feedAsset?: number; startDay?: number;
    };

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const isPowerOfTwo = (n: number): boolean => isInt(n) && n >= 2 && (n & (n - 1)) === 0;

/** Throws with a plain message when a spec cannot be built. */
export function checkPrototypeSpec(model: Model, parentId: number, spec: PrototypeSpec): void {
  const fail = (msg: string): never => {
    throw new Error(`addPrototypeCompetition: ${msg}`);
  };
  const parent = model.nodes.get(parentId);
  if (!parent) return fail(`parent ${parentId} does not exist`);
  if (parent.level !== LEVEL.ROOT && parent.level !== LEVEL.CONFED && parent.level !== LEVEL.NATION) {
    fail(`a competition goes under the root, a confederation or a nation, not under a ${levelName(parent.level)}`);
  }
  if (!isInt(spec.assetId) || spec.assetId <= 0) fail(`assetId must be a positive whole number, got ${spec.assetId}`);
  const taken = model.rows.settings.find((r) => r[1] === 'asset_id' && r[2] === String(spec.assetId));
  if (taken) fail(`asset id ${spec.assetId} is already used by object ${taken[0]}`);
  const legsOk = (legs: number): boolean => isInt(legs) && legs >= 1 && legs <= 4;

  switch (spec.kind) {
    case 'league':
    case 'leagueplayoff':
      if (!isInt(spec.teams) || spec.teams < 2) fail(`a league needs at least 2 teams, got ${spec.teams}`);
      if (!legsOk(spec.legs)) fail(`legs (times each pair meets) must be 1 to 4, got ${spec.legs}`);
      if (spec.kind === 'leagueplayoff' && spec.teams < 6) fail('the 3rd-6th play-off needs at least 6 teams');
      break;
    case 'cup':
      if (!isPowerOfTwo(spec.teams)) {
        fail(`the prototype cup needs 2, 4, 8, 16... teams, got ${spec.teams} (the real cup template handles byes)`);
      }
      if (spec.koLegs !== 1 && spec.koLegs !== 2) fail(`koLegs must be 1 or 2, got ${String(spec.koLegs)}`);
      break;
    case 'groupsko':
      if (!isInt(spec.groups) || spec.groups < 1 || spec.groups > 26) fail(`groups must be 1 to 26, got ${spec.groups}`);
      if (!isInt(spec.groupSize) || spec.groupSize < 2) fail(`groupSize must be at least 2, got ${spec.groupSize}`);
      if (!legsOk(spec.legs)) fail(`legs (times each pair meets) must be 1 to 4, got ${spec.legs}`);
      if (!isInt(spec.advance) || spec.advance < 1 || spec.advance > spec.groupSize) {
        fail(`advance must be 1 to groupSize (${spec.groupSize}), got ${spec.advance}`);
      }
      if (!isPowerOfTwo(spec.groups * spec.advance)) {
        fail(`groups x advance must be 2, 4, 8, 16... to fill a knockout, got ${spec.groups * spec.advance}`);
      }
      if (spec.koLegs !== 1 && spec.koLegs !== 2) fail(`koLegs must be 1 or 2, got ${String(spec.koLegs)}`);
      break;
    default:
      fail(`unknown kind ${JSON.stringify((spec as { kind?: unknown }).kind)}`);
  }
}

const KO_ROUND: Readonly<Record<number, readonly [string, string]>> = {
  2: ['FCE_Final', 'FINAL'],
  4: ['FCE_Semi_Finals', 'SEMI'],
  8: ['FCE_Quarter_Finals', 'QUARTER'],
  16: ['FCE_Round_of_16', 'ROUND16'],
  32: ['FCE_Round_of_32', 'ROUND32'],
  64: ['FCE_Round_of_64', 'ROUND64'],
};

/**
 * Add a competition built from a prototype shape under `parentId`.
 * The model is left with working ids; call `renumber` before writing files.
 */
export function addPrototypeCompetition(model: Model, parentId: number, spec: PrototypeSpec): CreatedCompetition {
  checkPrototypeSpec(model, parentId, spec);

  const mk = (level: number, short: string, long: string, parent: number): number => addNode(model, { level, short, long, parent });
  const S = (id: number, key: string, value: string | number): void => addRows(model, 'settings', [[id, key, value]]);
  const st = (group: number, n: number): void => {
    for (let i = 0; i < n; i++) addRows(model, 'standings', [[group, i]]);
  };
  const T = (...cells: (string | number)[]): void => addRows(model, 'tasks', [cells]);
  const adv = (...rows: number[][]): void => addRows(model, 'advancement', rows);
  const sched = (id: number, day: number, round: number, min: number, max: number, time: number): void =>
    addRows(model, 'schedule', [[id, day, round, min, max, time]]);

  const comp = mk(LEVEL.COMP, `C${spec.assetId}`, `TrophyName_Abbr15_${spec.assetId}`, parentId);
  const created: CreatedCompetition = { comp, stages: [] };
  S(comp, 'asset_id', spec.assetId);
  S(comp, 'comp_type', spec.kind === 'cup' || spec.kind === 'groupsko' ? 'CUP' : 'LEAGUE');
  addRows(model, 'compids', [[comp]]);
  let day = spec.startDay || 220;

  if (spec.kind === 'league' || spec.kind === 'leagueplayoff') {
    const stage = mk(LEVEL.STAGE, 'S1', 'FCE_League_Stage', comp);
    S(stage, 'match_matchsituation', 'LEAGUE');
    const g = mk(LEVEL.GROUP, 'G1', ' ', stage);
    S(g, 'num_games', spec.legs);
    st(g, spec.teams);
    S(g, 'info_slot_champ', 1);
    S(g, 'info_label_slot_champ', 1);
    T(comp, 'start', 'FillFromLeague', g, spec.assetId, 0, 0);
    T(comp, 'start', 'ClearLeagueStats', stage, spec.assetId, 0, 0);
    T(comp, 'end', 'UpdateLeagueStats', stage, spec.assetId, 0, 0);
    const rounds = (spec.teams - (spec.teams % 2 ? 0 : 1)) * spec.legs;
    const perRound = Math.floor(spec.teams / 2);
    for (let r = 1; r <= rounds; r++) {
      sched(stage, day, r, perRound, perRound, 1500);
      day += 7;
    }
    created.stages.push(stage);

    if (spec.kind === 'leagueplayoff') {
      const ps = mk(LEVEL.STAGE, 'S2', 'FCE_Playoffs', comp);
      S(ps, 'match_stagetype', 'KO1LEG');
      S(ps, 'match_matchsituation', 'SEMI');
      const p1 = mk(LEVEL.GROUP, 'G1', ' ', ps);
      const p2 = mk(LEVEL.GROUP, 'G2', ' ', ps);
      st(p1, 2);
      st(p2, 2);
      S(p1, 'num_games', 1);
      S(p2, 'num_games', 1);
      adv([g, 3, p1, 1], [g, 6, p1, 2], [g, 4, p2, 1], [g, 5, p2, 2]);
      sched(ps, day, 1, 2, 2, 1900);
      day += 7;
      const fs = mk(LEVEL.STAGE, 'S3', 'FCE_Final', comp);
      S(fs, 'match_stagetype', 'KO1LEG');
      S(fs, 'match_matchsituation', 'FINAL');
      const f = mk(LEVEL.GROUP, 'G1', ' ', fs);
      st(f, 2);
      S(f, 'num_games', 1);
      S(f, 'info_slot_promo', 1);
      adv([p1, 1, f, 1], [p2, 1, f, 2]);
      sched(fs, day, 1, 1, 1, 1900);
      created.stages.push(ps, fs);
    }
    return created;
  }

  // cup / groups + knockout
  let si = 1;
  let pool: [group: number, position: number][];
  const feed = spec.feedAsset || spec.assetId;
  if (spec.kind === 'groupsko') {
    const setup = mk(LEVEL.STAGE, `S${si++}`, 'FCE_Setup_Stage', comp);
    S(setup, 'match_stagetype', 'SETUP');
    const sg = mk(LEVEL.GROUP, 'G1', ' ', setup);
    st(sg, spec.groups * spec.groupSize);
    T(comp, 'start', 'FillFromLeague', sg, feed, 0, 0);
    const gs = mk(LEVEL.STAGE, `S${si++}`, 'FCE_Group_Stage', comp);
    S(gs, 'match_stagetype', 'LEAGUE');
    S(gs, 'match_matchsituation', 'GROUP');
    const groupIds: number[] = [];
    for (let i = 0; i < spec.groups; i++) {
      const gg = mk(LEVEL.GROUP, `G${i + 1}`, `FCE_Group_${String.fromCharCode(65 + i)}`, gs);
      st(gg, spec.groupSize);
      S(gg, 'num_games', spec.legs);
      groupIds.push(gg);
    }
    let k = 1;
    for (let i = 0; i < spec.groupSize; i++) for (const gg of groupIds) adv([sg, k++, gg, i + 1]);
    const perRound = spec.groups * Math.floor(spec.groupSize / 2);
    for (let r = 1; r <= (spec.groupSize - 1) * spec.legs; r++) {
      sched(gs, day, r, perRound, perRound, 2000);
      day += 7;
    }
    created.stages.push(setup, gs);
    pool = groupIds.flatMap((gg) => Array.from({ length: spec.advance }, (_, p): [number, number] => [gg, p + 1]));
  } else {
    const setup = mk(LEVEL.STAGE, `S${si++}`, 'FCE_Setup_Stage', comp);
    S(setup, 'match_stagetype', 'SETUP');
    const sg = mk(LEVEL.GROUP, 'G1', ' ', setup);
    st(sg, spec.teams);
    T(comp, 'start', 'FillFromLeague', sg, feed, 0, 0);
    created.stages.push(setup);
    pool = Array.from({ length: spec.teams }, (_, p): [number, number] => [sg, p + 1]);
  }

  while (pool.length >= 2) {
    const n = pool.length;
    const [label, situation] = KO_ROUND[n] ?? [`FCE_Round_${n}`, 'ROUNDX'];
    const legs = n === 2 ? 1 : spec.koLegs;
    const ks = mk(LEVEL.STAGE, `S${si++}`, label, comp);
    S(ks, 'match_stagetype', legs === 2 ? 'KO2LEGS' : 'KO1LEG');
    S(ks, 'match_matchsituation', situation);
    const next: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const kg = mk(LEVEL.GROUP, `G${i + 1}`, ' ', ks);
      st(kg, 2);
      S(kg, 'num_games', legs);
      const a = pool[i]!;
      const b = pool[n - 1 - i]!;
      adv([a[0], a[1], kg, 1], [b[0], b[1], kg, 2]);
      next.push([kg, 1]);
      if (n === 2) S(kg, 'info_slot_champ', 1);
    }
    sched(ks, day, 1, n / 2, n / 2, 2000);
    if (legs === 2) sched(ks, day + 7, 2, n / 2, n / 2, 2000);
    day += 21;
    created.stages.push(ks);
    if (n === 2) T(comp, 'end', 'UpdateTable', comp, next[0]![0], 1, 1);
    pool = next;
  }
  return created;
}
