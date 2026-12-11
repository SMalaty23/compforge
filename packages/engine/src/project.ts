/**
 * The project file: where the source compdata is, plus what to change in it.
 * The originals are never edited (CLAUDE.md §0.2); a project is "stock + these
 * changes", applied to a copy and written to a new folder on export.
 *
 * Version 2 holds template specs (src/templates). Version 1 held the prototype's
 * shapes and is no longer read.
 */
import { applySimplify } from './analyze/simplify.ts';
import { addClub, type ClubSpec } from './club.ts';
import type { Db } from './db.ts';
import { replaceCompetition, type PathRow } from './delete.ts';
import { removeNode } from './edit.ts';
import { crestManifest, kitManifest, kitsReport, type ClubKitsReport, type CrestManifest, type KitClubRef, type KitManifest } from './kits.ts';
import { addLeague, type LeagueRowSpec } from './league.ts';
import { addNation, type NationSpec } from './nation.ts';
import { addNationalTeam, fitFriendlies, type NationalTeamSpec } from './national.ts';
import { addPool, type PoolSpec } from './pool.ts';
import { addCompetition, type CompetitionSpec } from './templates/index.ts';
import { nodePath, resolvePath, type Model, type Row } from './model.ts';
import { DATA_FILES, type DataFile } from './schema.ts';
import { plural } from './util.ts';
import type { DbLookup } from './validate-db.ts';

export const PROJECT_VERSION = 2;

export type Operation =
  /** Add a nation under the confederation at `parent` ("CAF"), made like an existing nation (CLAUDE.md §4.10). */
  | { op: 'addNation'; parent: string; spec: NationSpec }
  /**
   * Write a league into FET's database tables (CLAUDE.md §4B): its `leagues` row, made like an
   * existing league's, and its clubs moved to it in `leagueteamlinks`. It changes the database,
   * not compdata, so it is applied by `applyDbOperations`.
   */
  | { op: 'addLeague'; spec: LeagueRowSpec }
  /**
   * Make a club the game does not have (CLAUDE.md §4B): its rows in eleven tables, made like an
   * existing club's, with its squad spelled out. It changes the database, like `addLeague`, and
   * comes after the operation that writes its league.
   */
  | { op: 'addClub'; spec: ClubSpec }
  /**
   * The clubs of a nation's pool (ENTRY.md §2.10; CLAUDE.md §4B): a row in `teamnationlinks` for
   * each, under a list that is a league of `leagues`. It changes the database, and comes after
   * the operation that writes its list's league row and after the ones that make its clubs.
   */
  | { op: 'addPool'; spec: PoolSpec }
  /**
   * Make a men's national team the game does not have (Samer, 9 Dec 2026): its rows made like a
   * national team of the game, in league 78 and its list of teamnationlinks, its players of the
   * tables and the players made for it, who are kept in the free agents too (national.ts). It
   * changes the database, and comes after the operations that make clubs whose players it takes.
   */
  | { op: 'addNationalTeam'; spec: NationalTeamSpec }
  /** Add a competition from a template under `parent`, a path such as "UEFA/ENGL" ("" is the root). */
  | { op: 'addCompetition'; parent: string; spec: CompetitionSpec }
  /** Remove an object and its whole branch. `node` is a path such as "UEFA/ENGL/C202". */
  | { op: 'removeNode'; node: string }
  /**
   * Take the competition at `node` out and build one from a template in its place: under the same
   * parent, at the same place among its children (Samer, 9 Dec 2026: a stock competition can be
   * rebuilt with something else). `point` are rows of other competitions that named the old one and
   * are to name the new one, with their ids written as paths (`pathRow`); every other row that named
   * it goes, as with `removeNode`. A row of `point` that is not in the files, or that the new one has
   * nothing for at its address, makes the operation fail.
   */
  | { op: 'replaceCompetition'; node: string; spec: CompetitionSpec; point?: PathRow[] }
  /**
   * Take out of a competition what the simplifier offers (SMART.md §2): pots that only copy
   * their clubs 1:1 into another group, and a setup stage they leave empty. `removes` is what
   * went when the simplification was made, as paths in tree order. Nothing is taken on trust:
   * every time the operation is applied the simplifier looks again and its check is made again,
   * and it fails when the competition would now lose anything else or the check refuses.
   */
  | { op: 'simplify'; competition: string; removes: string[] };

export interface Project {
  version: typeof PROJECT_VERSION;
  /** Folder with the 11 source compdata files. Read only. Relative paths are relative to the project file. */
  compdata: string;
  /** Folder with the FET database exports. Optional; without it the name, league and team checks are skipped. */
  db?: string;
  /**
   * Local display names by string id, e.g. { "TrophyName_Abbr15_1336": "Egyptian Premier League" }.
   * Display only: the game shows a name only once the string exists in FET (CLAUDE.md §4.9).
   */
  nameOverrides: Record<string, string>;
  /** Changes applied to the source compdata, in order. */
  operations: Operation[];
  /**
   * Whatever the Builder keeps about how the operations were made (its own choices, in its own
   * shape). The engine does not read it; it is carried along so a project file opens as it was left.
   */
  builder?: unknown;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Rows written as `PathRow`s, or null when something in the list is not one. */
export function readPathRows(raw: unknown): PathRow[] | null {
  if (!Array.isArray(raw)) return null;
  const out: PathRow[] = [];
  for (const item of raw as unknown[]) {
    if (!isRecord(item) || typeof item.file !== 'string' || !(DATA_FILES as readonly string[]).includes(item.file)) return null;
    if (!Array.isArray(item.cells) || item.cells.length === 0 || !item.cells.every((cell: unknown) => typeof cell === 'string')) return null;
    out.push({ file: item.file as DataFile, cells: [...(item.cells as string[])] });
  }
  return out;
}

/** Check the shape of a parsed project file. Throws with a message that says what to fix. */
export function parseProject(json: unknown): Project {
  const fail = (msg: string): never => {
    throw new Error(`project file: ${msg}`);
  };
  if (!isRecord(json)) return fail('must be a JSON object');
  if (json.version === 1) fail('this is a version 1 project, written for the prototype templates. Make it again with the Builder');
  if (json.version !== PROJECT_VERSION) fail(`"version" must be ${PROJECT_VERSION}, got ${JSON.stringify(json.version)}`);
  if (typeof json.compdata !== 'string' || json.compdata === '') fail('"compdata" must be the path of the folder with the 11 compdata files');
  if (json.db !== undefined && typeof json.db !== 'string') fail('"db" must be a folder path');

  const nameOverrides: Record<string, string> = {};
  if (json.nameOverrides !== undefined) {
    if (!isRecord(json.nameOverrides)) return fail('"nameOverrides" must be an object of string id -> name');
    for (const [key, value] of Object.entries(json.nameOverrides)) {
      if (typeof value !== 'string') fail(`nameOverrides["${key}"] must be text`);
      nameOverrides[key] = value as string;
    }
  }

  const operations: Operation[] = [];
  if (json.operations !== undefined) {
    if (!Array.isArray(json.operations)) return fail('"operations" must be a list');
    json.operations.forEach((raw: unknown, i: number) => {
      const at = `operations[${i}]`;
      if (!isRecord(raw)) return fail(`${at} must be an object`);
      if (raw.op === 'addCompetition') {
        if (typeof raw.parent !== 'string') fail(`${at}: "parent" must be a path such as "UEFA/ENGL" ("" for the root)`);
        if (!isRecord(raw.spec)) fail(`${at}: "spec" must be an object`);
        operations.push({ op: 'addCompetition', parent: raw.parent as string, spec: raw.spec as CompetitionSpec });
      } else if (raw.op === 'addNation') {
        if (typeof raw.parent !== 'string' || raw.parent === '') fail(`${at}: "parent" must be the path of a confederation such as "CAF"`);
        if (!isRecord(raw.spec)) fail(`${at}: "spec" must be an object`);
        operations.push({ op: 'addNation', parent: raw.parent as string, spec: raw.spec as unknown as NationSpec });
      } else if (raw.op === 'addLeague') {
        if (!isRecord(raw.spec)) fail(`${at}: "spec" must be an object`);
        operations.push({ op: 'addLeague', spec: raw.spec as unknown as LeagueRowSpec });
      } else if (raw.op === 'addClub') {
        if (!isRecord(raw.spec)) fail(`${at}: "spec" must be an object`);
        operations.push({ op: 'addClub', spec: raw.spec as unknown as ClubSpec });
      } else if (raw.op === 'addPool') {
        if (!isRecord(raw.spec)) fail(`${at}: "spec" must be an object`);
        operations.push({ op: 'addPool', spec: raw.spec as unknown as PoolSpec });
      } else if (raw.op === 'addNationalTeam') {
        if (!isRecord(raw.spec)) fail(`${at}: "spec" must be an object`);
        operations.push({ op: 'addNationalTeam', spec: raw.spec as unknown as NationalTeamSpec });
      } else if (raw.op === 'removeNode') {
        if (typeof raw.node !== 'string' || raw.node === '') fail(`${at}: "node" must be a path such as "UEFA/ENGL/C202"`);
        operations.push({ op: 'removeNode', node: raw.node as string });
      } else if (raw.op === 'replaceCompetition') {
        if (typeof raw.node !== 'string' || raw.node === '') fail(`${at}: "node" must be the path of the competition it replaces, such as "UEFA/ENGL/C201"`);
        if (!isRecord(raw.spec)) fail(`${at}: "spec" must be an object`);
        const point = raw.point === undefined ? [] : readPathRows(raw.point);
        if (point === null) fail(`${at}: "point" must be a list of rows of other competitions, each { "file": "tasks", "cells": [...] } with its ids written as paths`);
        operations.push({ op: 'replaceCompetition', node: raw.node as string, spec: raw.spec as CompetitionSpec, ...(point!.length > 0 ? { point: point! } : {}) });
      } else if (raw.op === 'simplify') {
        if (typeof raw.competition !== 'string' || raw.competition === '') fail(`${at}: "competition" must be a path such as "C1991" or "UEFA/ENGL/C202"`);
        if (!Array.isArray(raw.removes) || raw.removes.length === 0 || raw.removes.some((item: unknown) => typeof item !== 'string' || item === '')) {
          fail(`${at}: "removes" must be the list of paths the simplification takes out, such as ["C1991/S3", "C1991/S3/G1"]`);
        }
        operations.push({ op: 'simplify', competition: raw.competition as string, removes: [...(raw.removes as string[])] });
      } else {
        fail(`${at}: unknown op ${JSON.stringify(raw.op)} (known: addNation, addLeague, addClub, addPool, addNationalTeam, addCompetition, removeNode, simplify, replaceCompetition)`);
      }
      return undefined;
    });
  }

  const project: Project = { version: PROJECT_VERSION, compdata: json.compdata as string, nameOverrides, operations };
  if (typeof json.db === 'string') project.db = json.db;
  if (json.builder !== undefined) project.builder = json.builder;
  return project;
}

export interface AppliedOperation {
  op: Operation;
  /** One line for a log: what was done. */
  text: string;
  /** Objects added or removed. */
  objects: number;
  /** For removals: rows of other objects that had to go too (see RemoveResult.collateral). */
  collateral: { file: DataFile; row: Row }[];
}

/** True for an operation that writes FET's tables and leaves compdata alone. */
export function isDbOperation(op: Operation): op is Extract<Operation, { op: 'addLeague' | 'addClub' | 'addPool' | 'addNationalTeam' }> {
  return op.op === 'addLeague' || op.op === 'addClub' || op.op === 'addPool' || op.op === 'addNationalTeam';
}

/**
 * Apply the compdata operations to a model, in place and in order. Throws on the first one
 * that cannot be applied. An operation that writes the database (`addLeague`, `addClub`,
 * `addPool`) is not compdata's and is skipped: `applyDbOperations` applies those.
 *
 * `db` is the project's own database (what `applyDbOperations` gives back). Only `simplify`
 * reads it: with it, its check also has the resolver seat every competition before and after.
 */
export function applyOperations(model: Model, operations: readonly Operation[], options: { db?: Db | undefined } = {}): AppliedOperation[] {
  const log: AppliedOperation[] = [];
  operations.forEach((op, i) => {
    try {
      if (isDbOperation(op)) return;
      if (op.op === 'simplify') {
        const comp = resolvePath(model, op.competition);
        if (comp === undefined) throw new Error(`there is no object at "${op.competition}"`);
        const effect = applySimplify(model, comp, { expect: op.removes, ...(options.db ? { db: options.db } : {}) });
        log.push({
          op,
          objects: effect.objects.length,
          collateral: [],
          text: `simplified ${op.competition}: took out ${plural(effect.objects.length, 'object')} and ${plural(effect.total, 'line')}, and pointed ${plural(effect.retargeted, 'row')} of advancement.txt at another group`,
        });
      } else if (op.op === 'addCompetition') {
        const parent = resolvePath(model, op.parent);
        if (parent === undefined) throw new Error(`there is no object at "${op.parent}"`);
        const before = model.nodes.size;
        const created = addCompetition(model, parent, op.spec);
        const objects = model.nodes.size - before;
        log.push({
          op,
          objects,
          collateral: [],
          text: `added ${op.spec.kind} ${nodePath(model, created.comp)} (${plural(objects, 'object')})`,
        });
      } else if (op.op === 'addNation') {
        const parent = resolvePath(model, op.parent);
        if (parent === undefined) throw new Error(`there is no object at "${op.parent}"`);
        const nation = addNation(model, parent, op.spec);
        log.push({ op, objects: 1, collateral: [], text: `added nation ${nodePath(model, nation)}, made like ${op.spec.like}` });
      } else if (op.op === 'replaceCompetition') {
        const id = resolvePath(model, op.node);
        if (id === undefined) throw new Error(`there is no competition at "${op.node}"`);
        const result = replaceCompetition(model, id, op.spec, { point: op.point ?? [] });
        const pointed = result.pointed.length > 0 ? `, and pointed ${plural(result.pointed.length, 'row')} of other competitions at it` : '';
        const also = result.dropped.length > 0 ? `; also removed ${plural(result.dropped.length, 'row')} of other competitions that named the old one` : '';
        log.push({
          op,
          objects: result.removed,
          collateral: result.dropped,
          text: `replaced ${op.node} (${plural(result.removed, 'object')}) with a ${op.spec.kind} built in its place${pointed}${also}`,
        });
      } else {
        const id = resolvePath(model, op.node);
        if (id === undefined) throw new Error(`there is no object at "${op.node}"`);
        const result = removeNode(model, id);
        const also = result.collateral.length > 0 ? `; also removed ${plural(result.collateral.length, 'row')} of other objects that pointed at it` : '';
        log.push({
          op,
          objects: result.removedIds.length,
          collateral: result.collateral,
          text: `removed ${op.node} (${plural(result.removedIds.length, 'object')}${also})`,
        });
      }
    } catch (e) {
      throw new Error(`operation ${i + 1} (${op.op}): ${e instanceof Error ? e.message.replace(/^(addCompetition|addNation|removeNode|simplify|replaceCompetition): /, '') : String(e)}`);
    }
  });
  // The compdata side of a national team the project makes: a place in the international friendly of its kind, as
  // each of stock's has one (Samer, 9 Dec 2026). Last, on what every operation left; the app does the same (`fitFriendlies`).
  if (options.db && makesNationalTeams(operations)) fitFriendlies(model, options.db);
  return log;
}

/** True when a project makes a national team (`addNationalTeam`): then its international friendlies are fitted to the teams. */
export function makesNationalTeams(operations: readonly Operation[]): boolean {
  return operations.some((op) => op.op === 'addNationalTeam');
}

/**
 * The database side of a project: the operations that write FET's tables, in order. Returns
 * the database an export is checked against and written from (`changedTables` says which
 * tables that is). The one passed in is not changed. Throws on the first operation that
 * cannot be applied, and when there is one but no database to apply it to.
 */
export function applyDbOperations(db: Db | undefined, operations: readonly Operation[]): { db: Db | undefined; applied: AppliedOperation[] } {
  const applied: AppliedOperation[] = [];
  /** Where each club was put: a club plays in one league. */
  const moved = new Map<number, number>();
  let next = db;
  operations.forEach((op, i) => {
    if (op.op === 'addClub') {
      try {
        if (next === undefined) throw new Error('it writes the teams and players tables, and no database tables are loaded');
        next = addClub(next, op.spec);
        const players = Array.isArray(op.spec.squad) ? op.spec.squad.length : 0;
        applied.push({
          op,
          objects: 0,
          collateral: [],
          text: `made club ${op.spec.teamId} "${op.spec.name.trim()}" like team ${op.spec.like}, with ${plural(players, 'player')}, in league ${op.spec.leagueId}`,
        });
      } catch (e) {
        throw new Error(`operation ${i + 1} (addClub): ${e instanceof Error ? e.message.replace(/^addClub: /, '') : String(e)}`);
      }
      return;
    }
    if (op.op === 'addNationalTeam') {
      try {
        if (next === undefined) throw new Error('it writes the teams and players tables, and no database tables are loaded');
        next = addNationalTeam(next, op.spec);
        const squad = Array.isArray(op.spec.squad) ? op.spec.squad : [];
        const made = squad.filter((p) => !p.existing).length;
        applied.push({
          op,
          objects: 0,
          collateral: [],
          text: `made national team ${op.spec.teamId} "${op.spec.name.trim()}" of nation ${op.spec.nation} like team ${op.spec.like}, with ${plural(squad.length, 'player')}${made > 0 ? `, ${made} of them made for it` : ''}`,
        });
      } catch (e) {
        throw new Error(`operation ${i + 1} (addNationalTeam): ${e instanceof Error ? e.message.replace(/^addNationalTeam: /, '') : String(e)}`);
      }
      return;
    }
    if (op.op === 'addPool') {
      try {
        if (next === undefined) throw new Error('it writes the teamnationlinks table, and no database tables are loaded');
        next = addPool(next, op.spec);
        const clubs = Array.isArray(op.spec.clubs) ? op.spec.clubs.length : 0;
        applied.push({ op, objects: 0, collateral: [], text: `wrote ${plural(clubs, 'club')} into teamnationlinks.txt under list ${op.spec.list}` });
      } catch (e) {
        throw new Error(`operation ${i + 1} (addPool): ${e instanceof Error ? e.message.replace(/^addPool: /, '') : String(e)}`);
      }
      return;
    }
    if (op.op !== 'addLeague') return;
    try {
      if (next === undefined) throw new Error('it writes the leagues table, and no database tables are loaded');
      const clubs = Array.isArray(op.spec.clubs) ? op.spec.clubs : [];
      for (const club of clubs) {
        const taken = moved.get(club);
        if (taken !== undefined) throw new Error(`team ${club} is already put in league ${taken} by an earlier operation; a club plays in one league`);
      }
      next = addLeague(next, op.spec);
      for (const club of clubs) moved.set(club, op.spec.leagueId);
      applied.push({
        op,
        objects: 0,
        collateral: [],
        text: `wrote league ${op.spec.leagueId} "${op.spec.name.trim()}" into leagues.txt, made like league ${op.spec.like}${clubs.length > 0 ? `, and moved ${plural(clubs.length, 'club')} to it in leagueteamlinks.txt` : ''}`,
      });
    } catch (e) {
      throw new Error(`operation ${i + 1} (addLeague): ${e instanceof Error ? e.message.replace(/^addLeague: /, '') : String(e)}`);
    }
  });
  return { db: next, applied };
}

/**
 * The kits a project has painted (CLAUDE.md §10): the kits of every club it makes that has
 * painted kits, as the list an export hands the kit maker (kits.json). Null when no club has
 * any. `addClub` writes the rows of these kits into teamkits.txt from the same designs, so
 * the textures the kit maker paints from this list agree with the rows. Throws when the
 * clubs' kits are made from different sample kits, or a kit's design does not work.
 */
export function projectKits(operations: readonly Operation[]): KitManifest | null {
  return kitManifest(teamsMade(operations));
}

/**
 * The teams a project makes, clubs and national teams, as the kit maker knows them: an id, a name and
 * their kits of their own. A national team wears kits like a made club (Samer, 9 Dec 2026: "Like made clubs").
 */
export function teamsMade(operations: readonly Operation[]): KitClubRef[] {
  return operations.flatMap((op): KitClubRef[] => {
    if (op.op === 'addClub') return [op.spec];
    if (op.op === 'addNationalTeam') return [{ teamId: op.spec.teamId, name: op.spec.name, ...(op.spec.kits !== undefined ? { kits: op.spec.kits } : {}) }];
    return [];
  });
}

/** The teams a project makes, for the kit maker to write their crests (`crests.json`); null when it makes none. */
export function projectCrests(operations: readonly Operation[]): CrestManifest | null {
  return crestManifest(teamsMade(operations));
}

/** The teams a project makes, in words: "20 made clubs", "48 national teams", "20 made clubs and 48 national teams". */
export function madeTeamsWords(clubs: number, national: number): string {
  return [clubs > 0 && plural(clubs, 'made club'), national > 0 && plural(national, 'national team')]
    .filter((part): part is string => typeof part === 'string')
    .join(' and ');
}

/** How many national teams a project makes (`addNationalTeam`). */
export function nationalTeamsMade(operations: readonly Operation[]): number {
  return operations.filter((op) => op.op === 'addNationalTeam').length;
}

/**
 * The kits of every club a project makes that has kits of its own, against Samer's rule
 * (KITS.md): which are written, and what the others still need. A kit that is not written
 * leaves its slot with the like-club's row. Clubs with no kits of their own are left out.
 */
export function projectKitsReport(operations: readonly Operation[]): ClubKitsReport[] {
  return kitsReport(teamsMade(operations).filter((team) => team.kits !== undefined));
}

/**
 * Strings the game still needs (CLAUDE.md §4.9): every local name whose string id is
 * not in the language database yet. New rows use hashid 0 in the FET import file.
 */
export function stringsToAdd(db: DbLookup | undefined, nameOverrides: Readonly<Record<string, string>>): [stringId: string, text: string][] {
  const known = db?.strings;
  if (!known) return [];
  return Object.entries(nameOverrides).filter(([key]) => !known.has(key));
}

/** FET LanguageStrings2 import layout. Keep the zero as a literal field, including in change previews. */
export const LANGUAGE_STRING_COLUMNS = ['stringid', 'sourcetext', 'hashid'] as const;
export function languageStringRow([key, text]: readonly [string, string]): [string, string, string] {
  return [key, text, '0'];
}

export function formatStringsToAdd(entries: readonly (readonly [string, string])[]): string {
  const lines = [LANGUAGE_STRING_COLUMNS.join('\t')];
  for (const entry of entries) {
    const [key, text] = entry;
    if (!key.trim() || !text.trim()) throw new Error('A language string needs both a stringid and sourcetext.');
    if (/[\t\r\n]/.test(key) || /[\t\r\n]/.test(text)) throw new Error(`string "${key}" contains a tab or a line break, which the language tables cannot hold`);
    lines.push(languageStringRow(entry).join('\t'));
  }
  return lines.join('\r\n') + '\r\n\r\n';
}
