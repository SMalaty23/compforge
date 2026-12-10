/**
 * The working model: the stock data with the project's designs built into it.
 *
 * Every screen shows this model, so a competition that is being designed turns up in its
 * country's pyramid, has a Competition screen, a bracket and a Structure board like any
 * stock one. It is always in export form (renumbered and validated by the engine's export
 * gate), so the ids on screen and the ids in the validator's messages are the ones a real
 * export would write. The source model is never changed (CLAUDE.md section 0.2).
 */
import {
  addClub, addCompetition, addLeague, addNation, addNationalTeam, addPool, applySimplify, changedTables, cloneModel, columnIndex, DATA_FILES, deletionEffect, fitFriendlies, indexes, LEVEL, modelPool,
  limitUses, makesNationalTeams, nodePath, raisedLimits, setting,
  prepareExport, refreshModels, removeNode, replaceCompetition, replaceTables,
  resolvePath, serialize, stringsToAdd, teamNameStrings, toInt, totalLinesChanged,
  type ClubSpec, type CompdataFiles, type Db, type DeletionEffect, type FileName, type GameLimit, type Issue, type IssueCounts, type LeagueRowSpec, type LimitUse,
  type Model, type Operation,
  type PathRow, type PoolClub, type ReplacedModel, type SimplifyEffect, type Table,
} from '@compforge/engine';
import type { Workspace } from '../workspace/load.ts';
import {
  buildOrder, changesNothing, extraNamesOf, partsOf, pathsOf, replacementOf, specOf, type Deletion, type GroupDesign, type MadeClub, type MadeNationalTeam, type ProjectState,
  type Simplification,
} from './design.ts';
import { leagueIdOf, leagueRowOf } from './league.ts';
import { poolPlanOf } from './pool.ts';

export interface BuiltDesign {
  id: string;
  /** Path of the competition in the working model (the first one of a pair), or null when it could not be built. */
  path: string | null;
  /** Every competition the design made, in order: one, or the Apertura and the Clausura. Empty when it could not be built. */
  paths: string[];
  /** Why it could not be built, in the engine's words. */
  error: string | null;
}

export interface BuiltNation {
  id: string;
  /** Path of the nation in the working model (`CAF/EGYP`), or null when it could not be added. */
  path: string | null;
  error: string | null;
}

/** A league the project writes into FET's database tables (CLAUDE.md section 4B). */
export interface BuiltLeague {
  /** The design that is played in it. */
  design: string;
  leagueId: number;
  /** The row as it is written, or as it would be when `error` says why it is not. Null when it could not be worked out. */
  spec: LeagueRowSpec | null;
  /** The league each of its clubs is in now, in the database as loaded. */
  from: { team: number; league: number }[];
  error: string | null;
}

/** A club the project makes in FET's database tables (CLAUDE.md section 4B). */
export interface BuiltClub {
  /** The design whose league it plays in. */
  design: string;
  /** Its id in the world database. */
  source: string;
  teamId: number;
  name: string;
  /** `teamid` of the club of the game it is made like. */
  like: number;
  players: number;
  /** The league it was written into. */
  leagueId: number | null;
  /** Why it is not written, in the engine's words. */
  error: string | null;
  /**
   * Its players whose model player the files no longer have (a title update took him out), each
   * with the one picked in his place for this build (PLAYERS.md §4.4).
   */
  remodelled: ReplacedModel[];
}

/** A men's national team the project makes (Samer, 9 Dec 2026). */
export interface BuiltNationalTeam {
  /** Its id in the world database, as the project keeps it. */
  source: string;
  teamId: number;
  nation: number;
  name: string;
  players: number;
  /** Why it is not written, in the engine's words. */
  error: string | null;
}

/** The clubs one competition of a design adds to nations' pools (ENTRY.md §2.10): rows of teamnationlinks.txt under its own list. */
export interface BuiltPool {
  design: string;
  /** Which of the design's competitions, counted from 0. */
  part: number;
  /** The list they are under: the competition's asset id. */
  list: number;
  /** The list's row in leagues.txt, when this project writes it. */
  league: LeagueRowSpec | null;
  clubs: PoolClub[];
  /** Why they are not written, in the engine's words. */
  error: string | null;
}

/** A simplification of the project (SMART.md §2), as it came out when the project was built. */
export interface BuiltSimplification {
  /** The competition's path, as the project has it. */
  competition: string;
  /** What went: the simplifier looked again and made its check again. Null when it could not be made. */
  effect: SimplifyEffect | null;
  /** Why it is not made, in the engine's words. The competition is then as it was, and nothing is exported until it is taken off. */
  error: string | null;
}

/** A deletion of the project (Samer, 9 Dec 2026), as it came out when the project was built. */
export interface BuiltDeletion {
  /** The stock competition's path. */
  competition: string;
  /** The design that was built in its place, by id; null when it is only taken out. */
  replacedBy: string | null;
  /** What went with it, worked out on the files it was taken out of. Null when it could not be taken out. */
  effect: DeletionEffect | null;
  /** Its level (a competition, or a pre-season tournament), and last season's places of its table, champion first, `-1` where nobody is known: what a design in its place takes over. Null and empty when it could not be taken out. */
  level: number | null;
  lastSeason: number[];
  /** Its `comp_type` (`LEAGUE`, `CUP`...), '' when it had none: which format a design in its place starts as. */
  compType: string;
  /** The rows of other competitions the project asked to name the design in its place: */
  /** ...that name it now, */
  pointed: PathRow[];
  /** ...that it writes itself, so the old row went (a play-off's link to its league), */
  already: PathRow[];
  /** ...that it has nothing for at their address: they went, */
  failed: { row: PathRow; why: string }[];
  /** ...and that are not in the files. */
  missing: PathRow[];
  /** Why it is not as the project has it, in the engine's words. Nothing is exported until it is put right. */
  error: string | null;
}

export interface Working {
  model: Model;
  /** The database every screen reads and the export is checked against: the loaded one, with the project's leagues and clubs written in. */
  db: Db;
  /** The tables the project changed. An export writes them out for import in FET. */
  tables: Table[];
  issues: Issue[];
  counts: IssueCounts;
  designs: BuiltDesign[];
  /** The nations the project adds, in order. */
  nations: BuiltNation[];
  /** The leagues the project writes into the database, one per design that is played in a new league. */
  leagues: BuiltLeague[];
  /** The clubs the project makes, design by design. */
  clubs: BuiltClub[];
  /** The men's national teams the project makes, in its order. */
  nationalTeams: BuiltNationalTeam[];
  /** The groups of nations the project makes (the confederations and "Arab" are every project's). */
  groups: readonly GroupDesign[];
  /** The clubs the project adds to nations' pools, one entry for each competition that adds any. */
  pools: BuiltPool[];
  /** The project's simplifications, in its own order. */
  simplified: BuiltSimplification[];
  /** The stock competitions the project deletes, in its own order. */
  deleted: BuiltDeletion[];
  /** Local names of the designed competitions, by string id. */
  nameOverrides: ReadonlyMap<string, string>;
  /** What an export would write, or null while the validator has errors. */
  files: CompdataFiles | null;
  /**
   * Lines an export adds to each file; fewer than nothing where a simplification takes more out than the designs put in.
   * Lines that only change because ids move are counted in `renumbered`.
   */
  added: { file: FileName; lines: number }[];
  /** FC 27's compdata limits against what an export would write (the engine's `limitUses`), and against the loaded files. */
  limits: LimitUse[];
  stockLimits: LimitUse[];
  /**
   * The LIVE_EDITOR_LIMITS.json an export writes into its compdata folder, or null when the project passes none of
   * FC 27's limits (Samer, 9 Dec 2026: a passed limit is raised for Live Editor, never held).
   */
  liveEditor: Record<GameLimit, number> | null;
  renumbered: { objects: number; lines: number };
  /** The project as engine operations, for the project file. */
  operations: Operation[];
  /** Names the game does not have yet: `strings_to_add.txt` (CLAUDE.md section 4.9). */
  strings: [stringId: string, text: string][];
}

const clean = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^(addCompetition|addNation|addLeague|addClub|addPool|addNationalTeam|simplify): /, '');

/**
 * One simplification made in a model, in place. The simplifier looks again and makes its check
 * again (`applySimplify`): when the competition would now lose anything else than the project
 * recorded, or the check refuses, the model is left as it was and the error says why.
 */
function simplifyIn(model: Model, wanted: Simplification, db: Db): { built: BuiltSimplification; operation: Operation | null } {
  try {
    const comp = resolvePath(model, wanted.competition);
    if (comp === undefined) throw new Error(`there is no competition at "${wanted.competition}"`);
    const effect = applySimplify(model, comp, { expect: wanted.removes, db });
    return { built: { competition: wanted.competition, effect, error: null }, operation: { op: 'simplify', competition: wanted.competition, removes: [...wanted.removes] } };
  } catch (e) {
    return { built: { competition: wanted.competition, effect: null, error: clean(e) }, operation: null };
  }
}

/** A deletion that is not made, with why. */
const notDeleted = (competition: string, error: string): BuiltDeletion => ({
  competition, replacedBy: null, effect: null, level: null, lastSeason: [], compType: '', pointed: [], already: [], failed: [], missing: [], error,
});

/** Last season's places of a competition (initteams.txt), champion first, `-1` where nobody is known. */
function lastSeasonIn(model: Model, comp: number): number[] {
  const out: number[] = [];
  for (const row of indexes(model).initteams.get(comp) ?? []) {
    const place = toInt(row[1]);
    if (place >= 0) out[place] = toInt(row[2]);
  }
  return Array.from(out, (team) => (team === undefined || Number.isNaN(team) ? -1 : team));
}

/** What a deletion records about the competition before it goes. */
function recordOf(model: Model, comp: number): Pick<BuiltDeletion, 'effect' | 'level' | 'lastSeason' | 'compType'> {
  return { effect: deletionEffect(model, comp), level: model.nodes.get(comp)!.level, lastSeason: lastSeasonIn(model, comp), compType: setting(model, comp, 'comp_type') ?? '' };
}

/** A stock competition taken out of a model, in place, with the rows of other competitions that name it. */
function deleteIn(model: Model, path: string): { built: BuiltDeletion; operation: Operation | null } {
  const id = resolvePath(model, path);
  const node = id === undefined ? undefined : model.nodes.get(id);
  if (id === undefined || !node || (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL)) {
    return { built: notDeleted(path, `there is no competition at "${path}" in the files any more`), operation: null };
  }
  const was = recordOf(model, id);
  removeNode(model, id);
  return { built: { competition: path, replacedBy: null, ...was, pointed: [], already: [], failed: [], missing: [], error: null }, operation: { op: 'removeNode', node: path } };
}

/** The loaded model with the project's deletions of stock competitions and the simplifications of its own competitions made. */
interface StockStep {
  key: string;
  model: Model;
  deleted: BuiltDeletion[];
  built: BuiltSimplification[];
  operations: Operation[];
}

/**
 * The last such step per loaded model. The check of one simplification takes about a third of a
 * second and the working model is built again on every change of a design, so the step is done
 * again only when the deletions or the simplifications themselves have changed.
 */
const stockSteps = new WeakMap<Model, StockStep>();

/** Deletions first: a simplification is checked on the files as the project has them. */
function stockBase(base: Model, db: Db, deletions: readonly string[], wanted: readonly Simplification[]): StockStep {
  const key = JSON.stringify([deletions, wanted]);
  const done = stockSteps.get(base);
  if (done?.key === key) return done;
  const step: StockStep = { key, model: cloneModel(base), deleted: [], built: [], operations: [] };
  for (const path of deletions) {
    const made = deleteIn(step.model, path);
    step.deleted.push(made.built);
    if (made.operation) step.operations.push(made.operation);
  }
  for (const one of wanted) {
    const made = simplifyIn(step.model, one, db);
    step.built.push(made.built);
    if (made.operation) step.operations.push(made.operation);
  }
  stockSteps.set(base, step);
  return step;
}

/** The clubs of a project written into a database: the tables that changed, and what went wrong, club by club. */
interface ClubsStep {
  key: string;
  tables: Table[];
  errors: (string | null)[];
}

/**
 * The last clubs step per loaded database. Writing twenty clubs takes about half a second
 * and the working model is built again on every change of a design, so the step is done
 * again only when a club, or which clubs moved to which league, has changed.
 */
const clubSteps = new WeakMap<Db, ClubsStep>();

/**
 * `db` with the clubs written in. They come after every league row: a club's rows depend on
 * the loaded tables, on the clubs before it and on which clubs the leagues moved (`moves`),
 * never on what a league's own row says. So a step that was done for the same clubs and the
 * same moves is put on top of `db` as it is.
 */
function withClubs(loaded: Db, db: Db, specs: readonly ClubSpec[], moves: unknown): { db: Db; errors: (string | null)[] } {
  if (specs.length === 0) return { db, errors: [] };
  const key = JSON.stringify([moves, specs.map((spec) => [spec, db.leagueIds?.has(spec.leagueId) ?? null])]);
  const done = clubSteps.get(loaded);
  if (done?.key === key) return { db: replaceTables(db, done.tables), errors: done.errors };
  let next = db;
  const errors = specs.map((spec) => {
    try {
      next = addClub(next, spec);
      return null;
    } catch (e) {
      return clean(e);
    }
  });
  clubSteps.set(loaded, { key, tables: changedTables(db, next), errors });
  return { db: next, errors };
}

/** The national teams of a project written into a database, done again only when they or what is under them changed. */
const nationalSteps = new WeakMap<Db, ClubsStep>();

/**
 * `db` with the project's national teams written in, in order. Their rows depend on the loaded tables
 * and on the clubs written before them (their players can be players of made clubs), so a step done for
 * the same teams on the same tables is put on top of `db` as it is.
 */
function withNationalTeams(loaded: Db, db: Db, teams: readonly MadeNationalTeam[]): { db: Db; errors: (string | null)[] } {
  if (teams.length === 0) return { db, errors: [] };
  const key = JSON.stringify([teams.map((t) => t.spec), [...db.tables.values()].map((t) => t.rows.length)]);
  const done = nationalSteps.get(loaded);
  if (done?.key === key) return { db: replaceTables(db, done.tables), errors: done.errors };
  let next = db;
  const errors = teams.map((team) => {
    try {
      next = addNationalTeam(next, team.spec);
      return null;
    } catch (e) {
      return clean(e);
    }
  });
  nationalSteps.set(loaded, { key, tables: changedTables(db, next), errors });
  return { db: next, errors };
}

/** team id -> the league it is in, in a database's leagueteamlinks. */
function leagueOfTeam(db: Db): Map<number, number> {
  const out = new Map<number, number>();
  const t = db.tables.get('leagueteamlinks');
  if (!t) return out;
  const team = columnIndex(t, 'teamid');
  const league = columnIndex(t, 'leagueid');
  if (team === -1 || league === -1) return out;
  for (const row of t.rows) out.set(toInt(row[team]), toInt(row[league]));
  return out;
}

/** With nothing designed the working model is the loaded one. Kept per model, so asking again costs nothing. */
const untouched = new WeakMap<Model, Working>();

export function buildWorking(base: Pick<Workspace, 'model' | 'db' | 'issues' | 'counts'>, state: ProjectState): Working {
  if (changesNothing(state)) {
    let same = untouched.get(base.model);
    // The database of a workspace is another one once the squad tables are read (workspace/load.ts).
    if (!same || same.db !== base.db) {
      same = {
        model: base.model, db: base.db, tables: [], issues: base.issues, counts: base.counts, designs: [], nations: [], leagues: [], clubs: [], nationalTeams: [], groups: [],
        pools: [], simplified: [], deleted: [],
        nameOverrides: new Map(),
        files: base.counts.errors === 0 ? serialize(base.model) : null,
        added: [], renumbered: { objects: 0, lines: 0 }, operations: [], strings: [],
        ...(() => {
          const uses = limitUses(base.model);
          return { limits: uses, stockLimits: uses, liveEditor: raisedLimits(uses) };
        })(),
      };
      untouched.set(base.model, same);
    }
    // A group alone changes nothing in the files, and the screens still read it.
    return (state.groups ?? []).length > 0 ? { ...same, groups: state.groups! } : same;
  }

  // The stock competitions the project deletes (Samer, 9 Dec 2026). One that a design takes the place of is taken out when that
  // design is built, so the new one sits where the old one sat; every other one is taken out first.
  const deletions = state.deleted ?? [];
  const deletedPaths = new Set(deletions.map((d) => d.competition));
  const replaced = new Map<string, Deletion>(deletions.filter((d) => replacementOf(state, d.competition) !== null).map((d) => [d.competition, d]));
  const plain = deletions.filter((d) => !replaced.has(d.competition)).map((d) => d.competition);
  const builtDeletions = new Map<string, BuiltDeletion>();

  // Simplifications next, where the competition is one of the loaded files (SMART.md §2): the designs are built on what is
  // left. One of a competition the project builds itself, a design in a deleted one's place too, is made last, when that
  // competition and the database are whole.
  const wanted = state.simplified ?? [];
  const early = wanted.filter((s) => resolvePath(base.model, s.competition) !== undefined && !deletedPaths.has(s.competition));
  const late = wanted.filter((s) => !early.includes(s));
  const stock = early.length > 0 || plain.length > 0 ? stockBase(base.model, base.db, plain, early) : null;
  for (const one of stock?.deleted ?? []) builtDeletions.set(one.competition, one);

  let model = cloneModel(stock?.model ?? base.model);
  let db = base.db;
  const designs: BuiltDesign[] = [];
  const nations: BuiltNation[] = [];
  const leagues: BuiltLeague[] = [];
  const operations: Operation[] = [...(stock?.operations ?? [])];
  const names = new Map<string, string>();
  /** Where each club that moves was put: a club plays in one league. */
  const moved = new Map<number, number>();
  let homes: Map<number, number> | null = null;
  /** The clubs the designs make, with the league each plays in. They are written after every league row (`withClubs`). */
  const toMake: { design: string; club: MadeClub; leagueId: number | null }[] = [];
  // Nations first: competitions go under them.
  for (const nation of state.nations ?? []) {
    try {
      const confed = resolvePath(model, nation.confed);
      if (confed === undefined) throw new Error(`there is no confederation at "${nation.confed}"`);
      // addNation checks everything before it changes anything, so a nation that fails leaves nothing behind.
      const id = addNation(model, confed, nation.spec);
      nations.push({ id: nation.id, path: nodePath(model, id), error: null });
      operations.push({ op: 'addNation', parent: nation.confed, spec: nation.spec });
    } catch (e) {
      nations.push({ id: nation.id, path: null, error: clean(e) });
    }
  }
  // In the project's order, but a design that reads another design's competition after that one (`buildOrder`).
  for (const design of buildOrder(state.designs)) {
    // Built on a copy, so a design that fails half-way (the second of a pair, say) leaves nothing behind.
    const trial = cloneModel(model);
    try {
      const parent = resolvePath(trial, design.parent);
      if (parent === undefined) throw new Error(`there is nothing at "${design.parent}" to put it under`);
      const parts = partsOf(design);
      const at = pathsOf(design);
      const made: { comp: number; op: Operation }[] = [];
      /** The deletions this design takes the place of, as they came out. Kept only when the whole design is built. */
      const taken: BuiltDeletion[] = [];
      parts.forEach((_, i) => {
        const spec = specOf(trial, design, i);
        const deletion = replaced.get(at[i]!);
        // Only the one design the project has at that address takes the place (`replacementOf`); a second one there is refused as a duplicate.
        const takes = deletion !== undefined && !builtDeletions.has(deletion.competition) && replacementOf(state, deletion.competition)?.design.id === design.id;
        const old = takes ? resolvePath(trial, deletion.competition) : undefined;
        if (deletion && takes && old !== undefined) {
          // The design takes the stock competition's place: built where it sat, with the rows of other competitions the project points at it.
          const was = recordOf(trial, old);
          const result = replaceCompetition(trial, old, spec, { point: deletion.pointed ?? [], strict: false });
          const lost = result.failed.length + result.missing.length;
          taken.push({
            competition: deletion.competition, replacedBy: design.id, ...was, pointed: result.pointed, already: result.already, failed: result.failed, missing: result.missing,
            error: lost === 0 ? null : `${lost === 1 ? 'a row' : `${lost} rows`} of other competitions that the project points at it cannot be pointed at it any more`,
          });
          made.push({ comp: result.comp, op: { op: 'replaceCompetition', node: deletion.competition, spec, ...(result.pointed.length > 0 ? { point: result.pointed } : {}) } });
        } else {
          made.push({ comp: addCompetition(trial, parent, spec).comp, op: { op: 'addCompetition', parent: design.parent, spec } });
        }
      });
      model = trial;
      for (const one of taken) builtDeletions.set(one.competition, one);
      const paths = made.map((m) => nodePath(model, m.comp));
      designs.push({ id: design.id, path: paths[0] ?? null, paths, error: null });
      // The league it is played in, when the database does not have it: written before its competition is read.
      let written: number | null = null;
      const plan = leagueRowOf(base.db, model, state, design);
      // Two designs played in the same new league: it is written once, by the first.
      const row = plan !== null && db.leagueIds?.has(plan.leagueId) ? null : plan;
      if (row) {
        homes ??= leagueOfTeam(base.db);
        const from = (row.spec?.clubs ?? []).map((team) => ({ team, league: homes!.get(team) ?? NaN }));
        let error = row.error;
        if (row.spec) {
          try {
            for (const club of row.spec.clubs) {
              const taken = moved.get(club);
              if (taken !== undefined) throw new Error(`team ${club} is already put in league ${taken} of this project; a club plays in one league`);
            }
            db = addLeague(db, row.spec);
            for (const club of row.spec.clubs) moved.set(club, row.leagueId);
            operations.push({ op: 'addLeague', spec: row.spec });
            written = row.leagueId;
          } catch (e) {
            error = clean(e);
          }
        }
        leagues.push({ design: design.id, leagueId: row.leagueId, spec: row.spec, from, error });
      }
      operations.push(...made.map((m) => m.op));
      for (const part of parts) if (part.nameKey !== null && part.name !== '') names.set(part.nameKey, part.name);
      for (const [key, name] of extraNamesOf(design)) names.set(key, name);
      // A league has two name strings of its own in stock (CLAUDE.md section 4.9): a league CompForge writes needs them too.
      if (written !== null && design.name.trim() !== '') {
        for (const key of [`LeagueName_${written}`, `LeagueName_Abbr15_${written}`]) names.set(key, design.name.trim());
      }
      for (const club of design.clubs ?? []) toMake.push({ design: design.id, club, leagueId: leagueIdOf(design) });
    } catch (e) {
      designs.push({ id: design.id, path: null, paths: [], error: clean(e) });
      for (const club of design.clubs ?? []) toMake.push({ design: design.id, club, leagueId: null });
      // A stock competition this design was to take the place of is deleted all the same: it is only taken out.
      for (const deletion of replaced.values()) {
        if (builtDeletions.has(deletion.competition) || replacementOf(state, deletion.competition)?.design.id !== design.id) continue;
        const made = deleteIn(model, deletion.competition);
        builtDeletions.set(deletion.competition, made.built);
        if (made.operation) operations.push(made.operation);
      }
    }
  }
  // A design at the address of a deleted competition that the files no longer have is a competition of its own.
  for (const deletion of replaced.values()) {
    if (!builtDeletions.has(deletion.competition)) builtDeletions.set(deletion.competition, notDeleted(deletion.competition, `there is no competition at "${deletion.competition}" in the files any more`));
  }
  const deleted = deletions.map((d) => builtDeletions.get(d.competition) ?? notDeleted(d.competition, 'it was not taken out'));

  // What was built is listed in the project's own order, whatever order it was built in.
  const listed = new Map(state.designs.map((design, i) => [design.id, i]));
  designs.sort((a, b) => (listed.get(a.id) ?? 0) - (listed.get(b.id) ?? 0));

  // The clubs the project makes: into the league of their design, whatever their own spec says.
  const clubs: BuiltClub[] = [];
  // A club that came up or went down between two leagues of the project finished last season in the other one (`MadeClub.lastIn`).
  const leagueOfDesign = new Map(state.designs.map((d) => [d.id, leagueIdOf(d)]));
  const toWrite = toMake.flatMap((m) => {
    if (m.leagueId === null) return [];
    const { lastLeagueId: _was, ...spec } = m.club.spec;
    const last = m.club.lastIn === undefined ? null : leagueOfDesign.get(m.club.lastIn) ?? null;
    const written = last !== null && last !== m.leagueId && db.leagueIds?.has(last) !== false;
    return [{ ...spec, leagueId: m.leagueId, ...(written ? { lastLeagueId: last } : {}) }];
  });
  // A model player the files no longer have is replaced for this build, the same way he was picked (PLAYERS.md §4.4).
  const before = db;
  const refreshed = refreshModels(before, toWrite, () => modelPool(before, new Set(toWrite.map((s) => s.teamId))));
  const specs = refreshed.specs;
  const made = withClubs(base.db, db, specs, [...moved]);
  db = made.db;
  let at = 0;
  for (const { design, club, leagueId } of toMake) {
    const spec = leagueId === null ? null : specs[at]!;
    const error = spec === null ? 'its competition cannot be built yet, so there is no league to put it in' : (made.errors[at++] ?? null);
    clubs.push({
      design, source: club.source, teamId: club.spec.teamId, name: club.names.full, like: club.spec.like,
      players: Array.isArray(club.spec.squad) ? club.spec.squad.length : 0, leagueId, error,
      remodelled: refreshed.replaced.filter((r) => r.teamId === club.spec.teamId),
    });
    if (spec === null || error !== null) continue;
    operations.push({ op: 'addClub', spec });
    // Its four names: what the screens show for it, and what has to be added in FET (CLAUDE.md section 4.9).
    for (const [key, text] of teamNameStrings(spec.teamId, club.names)) names.set(key, text);
  }

  // The national teams (Samer, 9 Dec 2026): after the clubs, whose players they can take, each with its row in list 78.
  const made2 = withNationalTeams(base.db, db, state.nationalTeams ?? []);
  db = made2.db;
  const nationalTeams: BuiltNationalTeam[] = (state.nationalTeams ?? []).map((team, i) => {
    const error = made2.errors[i] ?? null;
    if (error === null) {
      operations.push({ op: 'addNationalTeam', spec: team.spec });
      // Names the game's strings do not have go to strings_to_add.txt; the others are the game's own.
      if (!team.inStrings) for (const [key, text] of teamNameStrings(team.spec.teamId, team.names)) names.set(key, text);
    }
    return { source: team.source, teamId: team.spec.teamId, nation: team.spec.nation, name: team.names.full, players: Array.isArray(team.spec.squad) ? team.spec.squad.length : 0, error };
  });

  // The pools: the clubs a competition adds for the nations its rows name (ENTRY.md §2.10). They come last, because
  // a pool can name a club the project makes. A list that is not a league of the database yet gets its row first.
  const pools: BuiltPool[] = [];
  for (const design of state.designs) {
    const built = designs.find((d) => d.id === design.id);
    if (!built || built.error !== null || !(design.pools ?? []).some((list) => list.length > 0)) continue;
    const parts = partsOf(design);
    built.paths.forEach((path, part) => {
      const comp = resolvePath(model, path);
      const plan = comp === undefined ? null : poolPlanOf(db, model, design, part, comp);
      if (!plan) return;
      let error = plan.error;
      if (plan.pool && error === null) {
        try {
          // Both are checked before either is kept: a pool that cannot be written leaves no league row behind.
          const listed = plan.league ? addLeague(db, plan.league) : db;
          db = addPool(listed, plan.pool);
          if (plan.league) {
            operations.push({ op: 'addLeague', spec: plan.league });
            // A list is a league, and a league has two name strings of its own in stock (CLAUDE.md section 4.9).
            const name = parts[part]?.name ?? '';
            if (name !== '') for (const key of [`LeagueName_${plan.list}`, `LeagueName_Abbr15_${plan.list}`]) names.set(key, name);
          }
          operations.push({ op: 'addPool', spec: plan.pool });
        } catch (e) {
          error = clean(e);
        }
      }
      pools.push({ design: design.id, part, list: plan.list, league: error === null ? plan.league : null, clubs: plan.pool ? [...plan.pool.clubs] : [], error });
    });
  }

  // The simplifications of competitions the project builds, in the project's own order with the others.
  const madeLate = late.map((one) => {
    const made = simplifyIn(model, one, db);
    if (made.operation) operations.push(made.operation);
    return made.built;
  });
  const simplified = wanted.map((one) => (early.includes(one) ? stock!.built[early.indexOf(one)]! : madeLate[late.indexOf(one)]!));

  // A place in the international friendly for each national team the project makes, as stock's 51 have one (Samer,
  // 9 Dec 2026). Last, as the command line's `applyOperations` does it, so an export is built the same both ways.
  if (makesNationalTeams(operations)) fitFriendlies(model, db);

  const overrides = Object.fromEntries(names);
  const result = prepareExport(model, { db, nameOverrides: overrides });
  const added: Working['added'] = [];
  const objects = result.model.nodes.size - base.model.nodes.size;
  if (objects !== 0) added.push({ file: 'compobj', lines: objects });
  for (const file of DATA_FILES) {
    const lines = result.model.rows[file].length - base.model.rows[file].length;
    if (lines !== 0) added.push({ file, lines });
  }
  const limits = limitUses(result.model);
  return {
    model: result.model,
    db,
    tables: changedTables(base.db, db),
    issues: result.issues,
    counts: { errors: result.errors, warnings: result.warnings, infos: result.infos },
    designs,
    nations,
    leagues,
    clubs,
    nationalTeams,
    groups: state.groups ?? [],
    pools,
    simplified,
    deleted,
    nameOverrides: names,
    files: result.files,
    added,
    limits,
    stockLimits: limitUses(base.model),
    // Written only with the files: while the validator has an error nothing is exported anyway.
    liveEditor: result.files === null ? null : raisedLimits(limits),
    renumbered: { objects: result.renumber.nodesRenumbered, lines: totalLinesChanged(result.renumber) },
    operations,
    strings: stringsToAdd(db, overrides),
  };
}
