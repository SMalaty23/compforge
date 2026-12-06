/**
 * Team entry in words (ENTRY.md, Samer's paper): what each fill row is, who it brings as the
 * files stand, and what it leaves over. The Builder's entry list and its entry blocks read
 * from here.
 *
 * The clubs are the engine's own seating of the files that are loaded (`resolveEntries`,
 * through `startSeating`): nothing here works out who comes. A row the engine cannot read
 * says why, and seats nobody.
 */
import {
  ENTRY_READING, fillCount, fillRows, groupFill, indexes, isEntryBlock, isEntryRow, isStageBlock, LEVEL, nodePath, OWN_TABLE, renderText, resolvePath, slotCount,
  tablePlaces, TASK_COL, toInt,
  type BlocksOptions, type EntryKind, type EntryOutcome, type FillSpec, type PassedWhy,
} from '@compforge/engine';
import type { Choice } from './builder.ts';
import type { Ctx } from './context.ts';
import { ordinal, plural } from './format.ts';
import { club, groupTitle, startSeating, type Club } from './members.ts';
import { compName, dbNationName, teamName } from './names.ts';
import { simNames } from './simulate.ts';
import { compsOfLeague, leagueLabel } from './structure.ts';

/** The ways in, as the Builder offers them: the engine's kinds, with the two league tasks apart and named clubs as one. */
export type FillKind =
  | 'league' | 'leagueInOrder' | 'teams' | 'table' | 'tableBackupLeague' | 'tableBackupOwnLeague' | 'leagueCapped' | 'nation' | 'coefficient' | 'coefficientSeason';

export function fillKind(fill: FillSpec): FillKind {
  if ('teams' in fill) return 'teams';
  if ('comp' in fill) return fill.backupLeague !== undefined ? 'tableBackupLeague' : fill.backupOwnLeague === true ? 'tableBackupOwnLeague' : 'table';
  if ('top' in fill) return 'leagueCapped';
  if ('nation' in fill) return 'nation';
  if ('coefficientRank' in fill) return 'coefficient';
  if ('seasonCoefficientRank' in fill) return 'coefficientSeason';
  return fill.inOrder === true ? 'leagueInOrder' : 'league';
}

export interface EntryKindInfo {
  kind: FillKind;
  /** As the paper's palette names it (ENTRY.md §5.2). */
  label: string;
  /** The task it writes. */
  action: string;
  about: string;
  /** Never added by hand: it comes with a copy of a stock competition's rows, and is shown read-only until "edit anyway". */
  cloneOnly?: true;
}

/** The entry palette of ENTRY.md §5.2, in the paper's order. The words under each are the Builder's. */
export const ENTRY_KINDS: readonly EntryKindInfo[] = [
  { kind: 'league', label: 'Whole league', action: 'FillFromLeague', about: 'Every club of a league of the database, in the order of its table as the season starts.' },
  { kind: 'leagueInOrder', label: 'League by tier → round', action: 'FillFromLeagueInOrder', about: 'Every club of a league, the way the FA Cup takes a tier into the round it joins at.' },
  { kind: 'teams', label: 'Pick teams', action: 'FillWithTeam', about: 'Teams you name, one row for each, into the places you give them.' },
  { kind: 'table', label: 'From another competition (top N)', action: 'FillFromCompTable', about: "The first clubs of a competition's final table of last season. Its own table gives the holder." },
  { kind: 'tableBackupLeague', label: 'Cup winner, fallback league', action: 'FillFromCompTableBackupLeague', about: "The first clubs of a cup's final table. A club that is in already gives its place to the best-placed club of the league that is not in." },
  { kind: 'tableBackupOwnLeague', label: 'Continental winner, fallback own league', action: 'FillFromCompTablePosBackupSameLeague', about: "The first clubs of a competition's final table. A club that is in already gives its place to the next club of its own league." },
  { kind: 'leagueCapped', label: 'Top N of league, cap per nation', action: 'FillFromLeagueMaxFromCountry', about: 'The next clubs of a league that are not in, while its country has fewer than the cap in the competition.' },
  { kind: 'nation', label: 'Clubs of a nation (no league)', action: 'FillFromSpecialTeamsWithNation', about: "Clubs of a nation that has no league in the game, out of the club lists of teamnationlinks: the men's lists for a men's competition, the women's list for a women's." },
  { kind: 'coefficient', label: 'UEFA coefficient allocation', action: 'FillFromTopCoefficientCountry', about: 'Clubs of the country that holds a coefficient rank. No file says which rank a country holds.', cloneOnly: true },
  { kind: 'coefficientSeason', label: 'UEFA coefficient allocation, one season', action: 'FillFromTopYear5CoefficientCountry', about: "Clubs of the country that holds a rank of one season's coefficient.", cloneOnly: true },
];

export const entryKindInfo = (kind: FillKind): EntryKindInfo => ENTRY_KINDS.find((k) => k.kind === kind)!;

/** The engine's kind of the rows a fill writes, for how sure its reading is. */
const RULE_OF: Readonly<Record<FillKind, EntryKind>> = {
  league: 'league', leagueInOrder: 'league', teams: 'team', table: 'table', tableBackupLeague: 'tableBackupLeague',
  tableBackupOwnLeague: 'tableBackupOwnLeague', leagueCapped: 'leagueCapped', nation: 'nation', coefficient: 'coefficient', coefficientSeason: 'coefficientSeason',
};

/** A fresh fill of a kind, with something sensible in it. */
export function newFill(kind: FillKind, defaults: { league: number; comp: string; nation: number }): FillSpec {
  switch (kind) {
    case 'league': return { league: defaults.league };
    case 'leagueInOrder': return { league: defaults.league, inOrder: true };
    case 'teams': return { teams: [] };
    case 'table': return { comp: defaults.comp, places: 1 };
    case 'tableBackupLeague': return { comp: defaults.comp, places: 1, backupLeague: defaults.league };
    case 'tableBackupOwnLeague': return { comp: defaults.comp, places: 1, backupOwnLeague: true };
    case 'leagueCapped': return { league: defaults.league, top: 2, cap: 2 };
    case 'nation': return { nation: defaults.nation, clubs: 1 };
    case 'coefficient': return { coefficientRank: 1, clubs: 1, cap: 1 };
    case 'coefficientSeason': return { seasonCoefficientRank: 1, clubs: 1 };
  }
}

function tableName(ctx: Ctx, path: string): string {
  if (path === OWN_TABLE) return 'its own table';
  if (path === '') return 'a competition that is not picked yet';
  const node = ctx.model.nodes.get(resolvePath(ctx.model, path) ?? -1);
  return node ? compName(ctx, node) : path;
}

/** What a fill brings, in one line. */
export function fillWords(ctx: Ctx, fill: FillSpec): string {
  const kind = fillKind(fill);
  if ('teams' in fill) {
    if (fill.teams.length === 0) return 'No team named yet';
    const names = fill.teams.slice(0, 3).map((t) => teamName(ctx, t));
    return fill.teams.length > 3 ? `${names.join(', ')} and ${fill.teams.length - 3} more` : names.join(', ');
  }
  if ('comp' in fill) {
    const from = fill.comp === OWN_TABLE && fill.places === 1
      ? 'The holder: 1st of its own table last season'
      : `${fill.places === 1 ? '1st' : `The first ${fill.places}`} of ${tableName(ctx, fill.comp)} last season`;
    if (kind === 'tableBackupLeague') return `${from}. For a club that is in already: the next of ${leagueLabel(ctx, fill.backupLeague!)}`;
    if (kind === 'tableBackupOwnLeague') return `${from}. For a club that is in already: the next of its own league`;
    return from;
  }
  if ('top' in fill) return `The next ${fill.top} of ${leagueLabel(ctx, fill.league)}, at most ${fill.cap} of its country`;
  if ('nation' in fill) return `${plural(fill.clubs, 'club')} of ${dbNationName(ctx, fill.nation)} out of the special teams`;
  if ('coefficientRank' in fill) return `${plural(fill.clubs, 'club')} of the country ranked ${ordinal(fill.coefficientRank)} by coefficient, at most ${fill.cap} of it`;
  if ('seasonCoefficientRank' in fill) return `${plural(fill.clubs, 'club')} of the country ranked ${ordinal(fill.seasonCoefficientRank)} by this season's coefficient`;
  return `Every club of ${leagueLabel(ctx, fill.league)}${fill.inOrder === true ? ', in order' : ''}${fill.part !== undefined && fill.part !== 0 ? ` (part ${fill.part})` : ''}`;
}

const PASSED: Readonly<Record<PassedWhy, string>> = {
  in: 'is in already',
  parent: 'plays in the competition this one waits for',
  cap: 'its country has its share',
};

export interface EntryRowVM {
  kind: FillKind;
  label: string;
  action: string;
  words: string;
  /** How many clubs it asks for. Null for a whole league. */
  asked: number | null;
  /**
   * `applied`: its clubs are seated. `unknown`: the engine cannot read it, and its competition
   * stops there. `unreached`: a row before it could not be read. `bad`: the validator reports
   * it. Null while the competition is not built, or the row writes nothing yet.
   */
  state: EntryOutcome['state'] | null;
  /**
   * `confirmed`: Samer has said what the game does. `paper`: ENTRY.md's reading, not proven in
   * the game. `own`: the dry run's own reading, where no file says (which of a nation's clubs
   * come first). It is what the engine says the row was applied by; for a row that is not
   * applied, what is known about its kind.
   */
  reading: 'confirmed' | 'paper' | 'own' | 'unknown';
  /** The clubs it seats as the files stand, with the place each takes. */
  clubs: (Club & { place: number })[];
  /** Clubs it passed over, with why. */
  passed: { club: Club; why: string }[];
  /** Clubs it still had to give, or still asked for, when the pot was full. */
  over: number;
  /** Nothing was left for it to fill: it only counts when the rows before it come up short. */
  fallback: boolean;
  /** Why the engine could not read it. */
  why: string | null;
  cloneOnly: boolean;
}

export interface EntryListVM {
  rows: EntryRowVM[];
  /** Places of the pot, when it is built. */
  places: number | null;
  /** Places that have a club as the files stand. */
  filled: number;
  /** False while the pot is not in the model as the list has it: then no club is shown. */
  live: boolean;
}

/**
 * An ordered list of fills against the pot it fills. `pot` is the pot's path once the
 * competition is built; without it (or when the model's rows are not this list's) every row
 * is described and nobody is seated.
 */
export function entryListView(ctx: Ctx, pot: string | null, fills: readonly FillSpec[]): EntryListVM {
  const id = pot === null ? undefined : resolvePath(ctx.model, pot);
  const outcomes = id === undefined ? [] : startSeating(ctx).rows.filter((o) => o.group === id);
  const live = id !== undefined && outcomes.length === fills.reduce((n, f) => n + fillRows(f), 0);
  const names = live ? simNames(ctx, 0) : null;
  let at = 0;
  const rows = fills.map((fill): EntryRowVM => {
    const kind = fillKind(fill);
    const info = entryKindInfo(kind);
    const mine = live ? outcomes.slice(at, at + fillRows(fill)) : [];
    at += fillRows(fill);
    const state: EntryRowVM['state'] = mine.length === 0 ? null
      : mine.some((o) => o.state === 'bad') ? 'bad'
        : mine.some((o) => o.state === 'unknown') ? 'unknown'
          : mine.some((o) => o.state === 'unreached') ? 'unreached' : 'applied';
    const clubs = mine.flatMap((o) => o.seated.map((s) => ({ ...club(ctx, s.team), place: s.place })));
    const why = mine.find((o) => o.why !== null)?.why ?? null;
    const readings = mine.map((o) => o.reading);
    return {
      kind, label: info.label, action: info.action, words: fillWords(ctx, fill), asked: fillCount(fill), state,
      reading: state !== 'applied' ? ENTRY_READING[RULE_OF[kind]] : readings.includes('own') ? 'own' : readings.includes('paper') ? 'paper' : 'confirmed',
      clubs,
      passed: mine.flatMap((o) => o.passed.map((p) => ({ club: club(ctx, p.team), why: PASSED[p.why] }))),
      over: mine.reduce((n, o) => n + o.over, 0),
      fallback: state === 'applied' && clubs.length === 0 && mine.every((o) => o.room === 0),
      why: why !== null && names ? renderText(why, names) : null,
      cloneOnly: info.cloneOnly === true,
    };
  });
  const seated = id === undefined ? undefined : startSeating(ctx).groups.get(id);
  return {
    rows, live,
    places: id === undefined ? null : slotCount(ctx.model, id),
    filled: live && seated ? seated.seats.filter((s) => s !== null).length : 0,
  };
}

/**
 * The competitions whose final table another competition can read, with how many places
 * each keeps (ENTRY.md §3). `self` is the competition whose entry is being edited: it reads
 * its own table as the holder does, so it is offered as that and not by its path.
 */
export function tableChoices(ctx: Ctx, self: string | null): (Choice & { places: number })[] {
  return cachedTables(ctx)
    .filter((c) => c.value !== self)
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));
}

function cachedTables(ctx: Ctx): (Choice & { places: number })[] {
  const key = 'entry-tables';
  if (ctx.cache.has(key)) return ctx.cache.get(key) as (Choice & { places: number })[];
  const out: (Choice & { places: number })[] = [];
  for (const node of ctx.model.nodeList) {
    if (node.level !== LEVEL.COMP) continue;
    const places = tablePlaces(ctx.model, node.id);
    if (places < 1) continue;
    out.push({ value: nodePath(ctx.model, node.id), label: `${compName(ctx, node)} · keeps ${plural(places, 'place')}`, places });
  }
  ctx.cache.set(key, out);
  return out;
}

/** How many places the table at `path` keeps. Null for a competition's own table, which is not built yet when it is asked. */
export function placesKept(ctx: Ctx, path: string): number | null {
  if (path === OWN_TABLE || path === '') return null;
  const id = resolvePath(ctx.model, path);
  return id === undefined ? 0 : tablePlaces(ctx.model, id);
}

/** Every nation of the database, by name. */
export function nationChoices(ctx: Ctx): Choice<number>[] {
  return [...ctx.nations.values()].map((n) => ({ value: n.id, label: n.name || `Nation ${n.id}` })).sort((a, b) => a.label.localeCompare(b.label, 'en'));
}

export interface CopySource {
  /** Path of the group whose fill rows can be copied. */
  path: string;
  label: string;
  rows: number;
  places: number;
}

/**
 * The pots of the model whose entry is more than one whole league: what "Copy the rows of..."
 * offers (ENTRY.md: a new competition clones a stock competition's entry rows). `skip` is the
 * design's own competitions.
 */
export function copySources(ctx: Ctx, skip: readonly string[]): CopySource[] {
  const idx = indexes(ctx.model);
  const out: CopySource[] = [];
  for (const [group, tasks] of idx.tasksTarget) {
    const rows = tasks.filter(isEntryRow);
    if (rows.length === 0) continue;
    if (rows.length === 1 && rows[0]![TASK_COL.action] === 'FillFromLeague') continue;
    const node = ctx.model.nodes.get(group);
    if (!node) continue;
    const path = nodePath(ctx.model, group);
    if (skip.some((own) => path === own || path.startsWith(`${own}/`))) continue;
    const comp = ctx.model.nodes.get(toInt(rows[0]![TASK_COL.comp]));
    if (!comp) continue;
    const places = slotCount(ctx.model, group);
    out.push({ path, label: `${compName(ctx, comp)} · ${groupTitle(ctx, node)} (${plural(rows.length, 'row')}, ${plural(places, 'place')})`, rows: rows.length, places });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, 'en'));
}

/** The fill rows of the group at `path`, as fills. Null when a row is an action nobody has read. */
export function copiedFill(ctx: Ctx, path: string): FillSpec[] | null {
  const id = resolvePath(ctx.model, path);
  return id === undefined ? null : groupFill(ctx.model, id);
}

/** The league a fill names first, when it names one: what a new row next to it starts from. */
export function leagueOfFill(fill: FillSpec): number | null {
  if ('league' in fill) return fill.league;
  if ('comp' in fill && fill.backupLeague !== undefined) return fill.backupLeague;
  return null;
}

/** The competition that is a league's own, by name: said under a league that is picked. */
export function leagueCompName(ctx: Ctx, league: number): string | null {
  const comp = compsOfLeague(ctx, league)[0];
  return comp ? compName(ctx, comp) : null;
}

/** A way in as a block of the board names it: what it reads, and how much of it. */
export function fillTitle(ctx: Ctx, fill: FillSpec): { title: string; sub: string } {
  if ('teams' in fill) {
    const names = fill.teams.slice(0, 3).map((t) => teamName(ctx, t));
    return { title: plural(fill.teams.length, 'named club'), sub: names.length > 0 ? `${names.join(', ')}${fill.teams.length > names.length ? '...' : ''}` : 'none yet' };
  }
  if ('comp' in fill) {
    const took = fill.places === 1 ? 'the winner' : `the first ${fill.places}`;
    const backup = fill.backupLeague !== undefined ? `, else ${leagueLabel(ctx, fill.backupLeague)}` : fill.backupOwnLeague === true ? ', else its own league' : '';
    const title = fill.comp === OWN_TABLE ? 'The holder' : tableName(ctx, fill.comp);
    return { title: title.charAt(0).toUpperCase() + title.slice(1), sub: `${took} last season${backup}` };
  }
  if ('top' in fill) return { title: leagueLabel(ctx, fill.league), sub: `the next ${fill.top}, at most ${fill.cap} of its country` };
  if ('nation' in fill) return { title: dbNationName(ctx, fill.nation), sub: plural(fill.clubs, 'special team') };
  if ('coefficientRank' in fill) return { title: `Country ranked ${ordinal(fill.coefficientRank)}`, sub: `${plural(fill.clubs, 'club')}, at most ${fill.cap}` };
  if ('seasonCoefficientRank' in fill) return { title: `Country ranked ${ordinal(fill.seasonCoefficientRank)} this season`, sub: plural(fill.clubs, 'club') };
  return { title: leagueLabel(ctx, fill.league), sub: 'every club' };
}

export interface BoardEntries {
  /** By entry block: who it brings as the files stand. */
  rows: ReadonlyMap<string, EntryRowVM>;
  /** By table or pot that entries fill: how many of its places have a club as the files stand. */
  pots: ReadonlyMap<string, { filled: number; places: number }>;
}

/**
 * The entries of a board of blocks against the competition that was built from it at `path`:
 * for every entry block, the clubs its rows seat. The rows of a table or a pot are its
 * entries in the order of their wires, which is how the engine writes them.
 */
export function boardEntries(ctx: Ctx, o: BlocksOptions | null, path: string | null): BoardEntries {
  const rows = new Map<string, EntryRowVM>();
  const pots = new Map<string, { filled: number; places: number }>();
  if (o === null || path === null) return { rows, pots };
  const byId = new Map(o.blocks.map((b) => [b.id, b]));
  o.blocks.filter(isStageBlock).forEach((stage, index) => {
    if (stage.type !== 'table' && stage.type !== 'pot') return;
    const entries = o.wires.filter((w) => w.to === stage.id).map((w) => byId.get(w.from)).filter((b) => b !== undefined && isEntryBlock(b));
    if (entries.length === 0) return;
    const fills = entries.map((b): FillSpec => (b.type === 'entryLeague' ? { league: b.league } : b.type === 'entryClubs' ? { teams: b.teams } : b.fill));
    const list = entryListView(ctx, `${path}/S${index + 1}/G1`, fills);
    if (!list.live) return;
    entries.forEach((b, i) => rows.set(b.id, list.rows[i]!));
    if (list.places !== null) pots.set(stage.id, { filled: list.filled, places: list.places });
  });
  return { rows, pots };
}
