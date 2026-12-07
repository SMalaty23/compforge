/**
 * Shared pieces of the competition templates (CLAUDE.md §4.8, §6).
 *
 * A template turns a typed spec into the objects and rows that a real FC 27 competition of
 * that shape has. Every template is copied from a stock competition, and a test removes that
 * stock competition, rebuilds it from its spec and compares the result with the stock files
 * (test/templates.test.ts). A template writes the rows that make the shape; anything else a
 * stock competition carries (prize money, a stadium, a rule) is passed through `settings`.
 *
 * Nothing here decides what a key means. Where the meaning of a stock detail is not
 * confirmed (the two empty setup stages of a play-off competition, for one), the template
 * simply writes what stock writes.
 */
import { addNode, addRows } from '../edit.ts';
import { LEVEL, levelName } from '../schema.ts';
import type { Model } from '../model.ts';

/** One line of schedule.txt: a day, a kick-off time (`HHMM`, written as a number) and how many games it takes. */
export interface Slot {
  day: number;
  time: number;
  min: number;
  max: number;
}

/** The slots of one round. */
export type Round = readonly Slot[];

/** A settings.txt row to write as it is. */
export type SettingRow = readonly [key: string, value: string | number];

/** A board objective (objectives.txt): what the board asks of the club that is in this place. */
export interface Objective {
  type: string;
  position: number;
}

/** Table places with a meaning, 1-based. They become `info_slot_*` rows on the group. */
export interface Zones {
  champion?: readonly number[];
  promotion?: readonly number[];
  /** Play-off places (`info_slot_promo_poss`). */
  promotionPlayoff?: readonly number[];
  relegation?: readonly number[];
  /** Places that may go down (`info_slot_releg_poss`). */
  relegationPlayoff?: readonly number[];
}

/** Where a knockout stage's fixtures are written: on the stage, or on each tie (stock does both). */
export interface KnockoutSchedule {
  stage?: readonly Round[];
  /** One list of rounds per tie, in tie order. */
  ties?: readonly (readonly Round[])[];
}

export interface CreatedCompetition {
  /** Working id of the competition (before renumbering). */
  comp: number;
  /** Working ids of its stages, in order. */
  stages: number[];
}

export function fail(msg: string): never {
  throw new Error(`addCompetition: ${msg}`);
}

export const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

const ZONE_KEYS: readonly (readonly [zone: keyof Zones, slot: string, label: string, word: string])[] = [
  ['champion', 'info_slot_champ', 'info_label_slot_champ', 'champion'],
  ['promotion', 'info_slot_promo', 'info_label_slot_promo', 'promotion'],
  ['promotionPlayoff', 'info_slot_promo_poss', 'info_label_slot_promo_playoff', 'promotion play-off'],
  ['relegation', 'info_slot_releg', 'info_label_slot_releg', 'relegation'],
  ['relegationPlayoff', 'info_slot_releg_poss', 'info_label_slot_releg_playoff', 'relegation play-off'],
];

/** The two settings keys a zone is written with: the place itself (`info_slot_*`) and its label (`info_label_slot_*`). */
export function zoneKeys(zone: keyof Zones): readonly [slot: string, label: string] {
  const [, slot, label] = ZONE_KEYS.find(([z]) => z === zone)!;
  return [slot, label];
}

/** A place can be in one zone only (the champion's place may also be a promotion place, as in stock). */
export function checkZones(zones: Zones | undefined, slots: number, what: string): void {
  if (!zones) return;
  const seen = new Map<number, string>();
  for (const [zone, , , word] of ZONE_KEYS) {
    for (const place of zones[zone] ?? []) {
      if (!isInt(place) || place < 1 || place > slots) fail(`${what}: ${word} place ${place} is not one of its ${slots} places`);
      if (zone === 'champion') continue;
      const other = seen.get(place);
      if (other !== undefined) fail(`${what}: place ${place} is both a ${other} and a ${word} place`);
      seen.set(place, word);
    }
  }
}

// ---------------------------------------------------------------------------
// writers: one row each, in the words of the files
// ---------------------------------------------------------------------------

export function node(model: Model, level: number, short: string, long: string | undefined, parent: number, index?: number): number {
  return addNode(model, index === undefined ? { level, short, long: long ?? ' ', parent } : { level, short, long: long ?? ' ', parent, index });
}

export function set(model: Model, id: number, key: string, value: string | number): void {
  addRows(model, 'settings', [[id, key, value]]);
}

export function setAll(model: Model, id: number, rows: readonly SettingRow[] | undefined): void {
  for (const [key, value] of rows ?? []) set(model, id, key, value);
}

/** `count` standings rows: the group holds that many teams. */
export function slots(model: Model, group: number, count: number): void {
  addRows(model, 'standings', Array.from({ length: count }, (_, i) => [group, i]));
}

export function task(
  model: Model, comp: number, when: 'start' | 'end', action: string, target: number,
  p1: string | number = 0, p2: string | number = 0, p3: string | number = 0,
): void {
  addRows(model, 'tasks', [[comp, when, action, target, p1, p2, p3]]);
}

/** `position` of `from` goes to `slot` of `to` (both 1-based; position 0 is a draw). */
export function advance(model: Model, from: number, position: number, to: number, slot: number): void {
  addRows(model, 'advancement', [[from, position, to, slot]]);
}

/** schedule.txt rows for a stage or a group, round 1 first. */
export function rounds(model: Model, id: number, list: readonly Round[] | undefined): void {
  (list ?? []).forEach((round, r) => {
    for (const slot of round) addRows(model, 'schedule', [[id, slot.day, r + 1, slot.min, slot.max, slot.time]]);
  });
}

export function objectives(model: Model, group: number, list: readonly Objective[] | undefined): void {
  for (const o of list ?? []) addRows(model, 'objectives', [[group, o.type, o.position]]);
}

/** `info_slot_*` rows for a table, and the matching `info_label_slot_*` rows when `labels` is set. */
export function zones(model: Model, group: number, z: Zones | undefined, labels: boolean): void {
  if (!z) return;
  for (const [zone, slotKey] of ZONE_KEYS) for (const place of z[zone] ?? []) set(model, group, slotKey, place);
  if (!labels) return;
  for (const [zone, , labelKey] of ZONE_KEYS) for (const place of z[zone] ?? []) set(model, group, labelKey, place);
}

/** Last season's final places for initteams.txt, champion first. `-1` is an empty place. */
export function lastSeason(model: Model, comp: number, teams: readonly number[] | undefined): void {
  (teams ?? []).forEach((team, i) => addRows(model, 'initteams', [[comp, i, team]]));
}

/** `UpdateTable` rows: the first `places` of `group` are written to the competition's table at season end. */
export function recordPlaces(model: Model, comp: number, group: number, places: number | undefined): void {
  for (let place = 1; place <= (places ?? 0); place++) task(model, comp, 'end', 'UpdateTable', comp, group, place, place);
}

// ---------------------------------------------------------------------------
// checks every template shares
// ---------------------------------------------------------------------------

/** A competition goes under the root, a confederation or a nation, and its asset id must be free. */
export function checkCompetitionHome(model: Model, parentId: number, assetId: number): void {
  const parent = model.nodes.get(parentId);
  if (!parent) return fail(`parent ${parentId} does not exist`);
  if (parent.level !== LEVEL.ROOT && parent.level !== LEVEL.CONFED && parent.level !== LEVEL.NATION) {
    fail(`a competition goes under the root, a confederation or a nation, not under a ${levelName(parent.level)}`);
  }
  if (!isInt(assetId) || assetId <= 0) fail(`assetId must be a positive whole number, got ${assetId}`);
  checkAssetFree(model, assetId);
  if ([...model.nodes.values()].some((n) => n.parent === parentId && n.short === `C${assetId}`)) {
    fail(`there is already a C${assetId} here`);
  }
}

/** An asset id names one competition (the validator's `asset.reused`). */
export function checkAssetFree(model: Model, assetId: number | string): void {
  const taken = model.rows.settings.find((r) => r[1] === 'asset_id' && r[2] === String(assetId));
  if (taken) fail(`asset id ${assetId} is already used by object ${taken[0]}`);
}

export function checkGames(games: number, what: string): void {
  // `num_games` is 1, 2, 3 or 4 in stock (CLAUDE.md §4.2).
  if (!isInt(games) || games < 1 || games > 4) fail(`${what}: times each pair meets must be 1 to 4, got ${games}`);
}

export function checkLegs(legs: unknown, what: string): asserts legs is 1 | 2 | undefined {
  if (legs !== undefined && legs !== 1 && legs !== 2) fail(`${what}: legs must be 1 or 2, got ${String(legs)}`);
}

/** Every slot of a schedule must be whole numbers, and a slot cannot ask for more games than it allows. */
export function checkRounds(list: readonly Round[] | undefined, what: string): void {
  (list ?? []).forEach((round, r) => {
    if (round.length === 0) fail(`${what}: round ${r + 1} has no day`);
    for (const s of round) {
      if (![s.day, s.time, s.min, s.max].every((n) => isInt(n) && n >= 0)) fail(`${what}: round ${r + 1} has a day, time or game count that is not a whole number`);
      if (s.min > s.max) fail(`${what}: round ${r + 1} asks for at least ${s.min} games in a slot that allows ${s.max}`);
    }
  });
}

// ---------------------------------------------------------------------------
// knockout stages
// ---------------------------------------------------------------------------

export function checkKnockoutSchedule(schedule: KnockoutSchedule | undefined, ties: number, what: string): void {
  if (!schedule || (schedule.stage === undefined && schedule.ties === undefined)) return fail(`${what}: no fixture dates given`);
  checkRounds(schedule.stage, what);
  if (schedule.ties !== undefined) {
    if (schedule.ties.length !== ties) fail(`${what}: dates for ${schedule.ties.length} ties given, it has ${ties}`);
    for (const tie of schedule.ties) checkRounds(tie, what);
  }
}

/** Write a knockout stage's fixture rows: on the stage, on each tie, or both, as the spec says. */
export function knockoutSchedule(model: Model, stage: number, ties: readonly number[], schedule: KnockoutSchedule): void {
  rounds(model, stage, schedule.stage);
  (schedule.ties ?? []).forEach((list, i) => rounds(model, ties[i]!, list));
}

/** A knockout stage with its type and its round. */
export function knockoutStage(
  model: Model, comp: number, short: string, name: string, legs: 1 | 2, situation: string, extra: readonly SettingRow[] | undefined,
): number {
  const stage = node(model, LEVEL.STAGE, short, name, comp);
  set(model, stage, 'match_stagetype', legs === 2 ? 'KO2LEGS' : 'KO1LEG');
  set(model, stage, 'match_matchsituation', situation);
  setAll(model, stage, extra);
  return stage;
}

/** A tie: a group of two slots that plays `legs` games. */
export function tie(model: Model, stage: number, short: string, name: string | undefined, legs: 1 | 2): number {
  const group = node(model, LEVEL.GROUP, short, name, stage);
  set(model, group, 'num_games', legs);
  slots(model, group, 2);
  return group;
}

/** The competition object with the two rows every competition has, and its line in compids.txt. */
export function competition(model: Model, parentId: number, assetId: number, compType: string, index?: number): number {
  const comp = node(model, LEVEL.COMP, `C${assetId}`, `TrophyName_Abbr15_${assetId}`, parentId, index);
  set(model, comp, 'asset_id', assetId);
  set(model, comp, 'comp_type', compType);
  addRows(model, 'compids', [[comp]]);
  return comp;
}
