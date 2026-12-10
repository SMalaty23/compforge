/**
 * Hard limits of the game (CLAUDE.md §5, §12; limits.json). `null` means "not known yet".
 *
 * Two kinds:
 *  - **FC 27's compdata limits** (`game`), as Live Editor names them (`MAX_FCEDATA_*`): the
 *    game holds that many rows of a compdata file, or that many of something else, at most.
 *    The numbers are Live Editor's "Default Limits for FC 27 v1.0.0": its template
 *    LIVE_EDITOR_LIMITS.json (Samer gave CompForge that very file on 9 Dec 2026) and its wiki
 *    page "Compdata Limits", which names the file 11 of the 16 count. Live Editor raises a
 *    limit at launch when a LIVE_EDITOR_LIMITS.json with a bigger number sits with the
 *    compdata (FET's legacy folder `dlc/dlc_FootballCompEng/dlc/FootballCompEng/data/compdata`);
 *    without Live Editor the game keeps its own numbers.
 *    Samer, 9 Dec 2026: a project over one of them is never held. Its export raises the limit
 *    in a LIVE_EDITOR_LIMITS.json of its own and warns that the game needs Live Editor.
 *  - **The others CompForge has always had:** 64 clubs in a league (activeteams.txt, Samer),
 *    and limits nobody knows yet.
 */
import type { Model } from './model.ts';
import { LEVEL, type FileName } from './schema.ts';
import { fmt } from './util.ts';

/** FC 27's compdata limits by Live Editor's names without `MAX_FCEDATA_`, in the order of its template. */
export const GAME_LIMITS = [
  'ACTIVETEAMS', 'ADVANCEMENT', 'COMPAVGS', 'COMPOBJECTS', 'COMPTEAMS', 'FIXTURES', 'SCHEDULING', 'SCRIPTFUNCS',
  'SETTINGS', 'STAGEADVANCE', 'STANDINGS', 'STATISTICS', 'WEATHER', 'OBJECTIVES', 'STADIUM', 'DEEPSIM',
] as const;

export type GameLimit = (typeof GAME_LIMITS)[number];

/** A limit's name in LIVE_EDITOR_LIMITS.json: `MAX_FCEDATA_STANDINGS`. */
export function liveEditorKey(limit: GameLimit): `MAX_FCEDATA_${GameLimit}` {
  return `MAX_FCEDATA_${limit}`;
}

/** The file Live Editor reads its limits from, next to the compdata files. */
export const LIVE_EDITOR_LIMITS_FILE = 'LIVE_EDITOR_LIMITS.json';

/** FC 27's own numbers: Live Editor's "Default Limits for FC 27 v1.0.0". */
export const FC27_LIMITS: Readonly<Record<GameLimit, number>> = {
  ACTIVETEAMS: 64, ADVANCEMENT: 4500, COMPAVGS: 115, COMPOBJECTS: 2500, COMPTEAMS: 500, FIXTURES: 6300, SCHEDULING: 8500, SCRIPTFUNCS: 1020,
  SETTINGS: 5500, STAGEADVANCE: 115, STANDINGS: 6000, STATISTICS: 28000, WEATHER: 420, OBJECTIVES: 670, STADIUM: 100, DEEPSIM: 50,
};

/** What CompForge counts against a limit. */
export type LimitCount =
  /** The rows of a compdata file. */
  | { kind: 'rows'; file: FileName }
  /** The competitions: objects of level 3 and level 6. */
  | { kind: 'competitions' }
  /** The rows of settings.txt with one key. */
  | { kind: 'setting'; key: string }
  /** Nothing: nobody knows what the game counts. */
  | { kind: 'none' };

/**
 * How sure the count is. `wiki`: Live Editor's wiki names the file. `reading`: CompForge's own
 * reading, which is shown and never holds anything (Samer, 9 Dec 2026). `unknown`: not counted.
 */
export type LimitReading = 'wiki' | 'reading' | 'unknown';

export interface GameLimitInfo {
  count: LimitCount;
  reading: LimitReading;
  /** Short words for a meter. */
  label: string;
  /** What it counts and how sure that is, in a sentence. */
  about: string;
}

const rows = (file: FileName): LimitCount => ({ kind: 'rows', file });
const WIKI = "Live Editor's wiki names the file.";

export const GAME_LIMIT_INFO: Readonly<Record<GameLimit, GameLimitInfo>> = {
  ACTIVETEAMS: {
    count: rows('activeteams'), reading: 'wiki', label: 'Rows of activeteams.txt',
    about: `Rows of activeteams.txt. ${WIKI} CompForge passes the file through untouched: its 64 rows are the 64 clubs a league can hold.`,
  },
  ADVANCEMENT: { count: rows('advancement'), reading: 'wiki', label: 'Moves between groups (advancement.txt)', about: `Rows of advancement.txt. ${WIKI}` },
  COMPAVGS: {
    count: rows('compids'), reading: 'wiki', label: 'Competitions (compids.txt)',
    about: `Rows of compids.txt, one for each competition and pre-season tournament. ${WIKI}`,
  },
  COMPOBJECTS: {
    count: rows('compobj'), reading: 'wiki', label: 'Objects (compobj.txt)',
    about: `Rows of compobj.txt: every confederation, nation, competition, stage and group. ${WIKI}`,
  },
  COMPTEAMS: {
    count: rows('initteams'), reading: 'wiki', label: "Last season's places (initteams.txt)",
    about: `Rows of initteams.txt: the places of last season's tables that are kept. ${WIKI}`,
  },
  FIXTURES: {
    count: { kind: 'none' }, reading: 'unknown', label: 'Fixtures',
    about: "Not counted: Live Editor's wiki does not say what it counts. It is not the games of a season, which are more than 10,000 in stock.",
  },
  SCHEDULING: { count: rows('schedule'), reading: 'wiki', label: 'Fixture days (schedule.txt)', about: `Rows of schedule.txt. ${WIKI}` },
  SCRIPTFUNCS: {
    count: rows('tasks'), reading: 'wiki', label: 'Tasks (tasks.txt)',
    about: `Rows of tasks.txt: what runs when a season starts and ends. ${WIKI}`,
  },
  SETTINGS: { count: rows('settings'), reading: 'wiki', label: 'Rules (settings.txt)', about: `Rows of settings.txt. ${WIKI}` },
  STAGEADVANCE: {
    count: { kind: 'competitions' }, reading: 'reading', label: 'Competitions, by reading',
    about: "Counted as competitions: CompForge's reading, because Live Editor's wiki does not say and the number is the same 115 as the competitions of compids.txt.",
  },
  STANDINGS: {
    count: rows('standings'), reading: 'wiki', label: 'Table places (standings.txt)',
    about: `Rows of standings.txt: one for each place of each table, pot and tie. ${WIKI}`,
  },
  STATISTICS: {
    count: { kind: 'none' }, reading: 'unknown', label: 'Statistics',
    about: "Not counted: Live Editor's wiki does not say what it counts.",
  },
  WEATHER: {
    count: rows('weather'), reading: 'wiki', label: 'Weather (weather.txt)',
    about: `Rows of weather.txt, 12 for each nation that has a competition. ${WIKI}`,
  },
  OBJECTIVES: { count: rows('objectives'), reading: 'wiki', label: 'Board objectives (objectives.txt)', about: `Rows of objectives.txt. ${WIKI}` },
  STADIUM: {
    count: { kind: 'setting', key: 'match_stadium' }, reading: 'reading', label: 'Stadiums of stages, by reading',
    about: "Counted as the match_stadium rows of settings.txt, a stage's own stadium (stock has one: the FA Cup's semi-finals). CompForge's reading: Live Editor's wiki does not say.",
  },
  DEEPSIM: {
    count: { kind: 'none' }, reading: 'unknown', label: 'Deep sim',
    about: "Not counted: Live Editor's wiki does not say what it counts. The career's competition menu has a list of deep-sim competitions, which may be it.",
  },
};

export interface Limits {
  /** Enforced: a league group with more slots than this is an error. */
  maxTeamsPerLeague: number | null;
  /** FC 27's compdata limits. A project over one is a warning: its export raises it for Live Editor. */
  game: Readonly<Record<GameLimit, number | null>>;
  /** Enforced when known: stages directly under one competition. */
  maxStagesPerCompetition: number | null;
  /** Enforced when known: groups directly under one stage. */
  maxGroupsPerStage: number | null;
  /** Not enforced yet: lives on the database side (leagues.txt). */
  maxLeagues: number | null;
  /** Not enforced yet: lives on the database side (teams.txt). */
  maxTeams: number | null;
  /** FET splits LanguageStrings exports at this many lines per file (CLAUDE.md §4.9). */
  languageStringsRowsPerFile: number | null;
}

/** The keys of limits.json that hold one number each. */
type PlainKey = Exclude<keyof Limits, 'game'>;

/** Must match limits.json at the repo root (a test checks that it does). */
export const DEFAULT_LIMITS: Readonly<Limits> = {
  maxTeamsPerLeague: 64,
  game: FC27_LIMITS,
  maxStagesPerCompetition: null,
  maxGroupsPerStage: null,
  maxLeagues: null,
  maxTeams: null,
  languageStringsRowsPerFile: 65536,
};

function entryValue(key: string, entry: unknown): number | null | undefined {
  if (typeof entry !== 'object' || entry === null || !('value' in entry)) return undefined;
  const value = (entry as { value: unknown }).value;
  if (value === null) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new Error(`limits: "${key}" must be a number or null, got ${JSON.stringify(value)}`);
}

/**
 * Read the limits.json shape: `{ "maxTeamsPerLeague": { "value": 64, "source": "..." }, ...,
 * "game": { "MAX_FCEDATA_STANDINGS": { "value": 6000, ... }, ... } }`.
 * Keys that are missing keep their default; keys this version does not know are ignored.
 */
export function parseLimits(json: unknown): Limits {
  const out: Limits = { ...DEFAULT_LIMITS };
  if (typeof json !== 'object' || json === null) return out;
  const record = json as Record<string, unknown>;
  for (const key of Object.keys(out).filter((k): k is PlainKey => k !== 'game')) {
    const value = entryValue(key, record[key]);
    if (value !== undefined) out[key] = value;
  }
  const game = record['game'];
  if (typeof game === 'object' && game !== null) {
    const own: Record<GameLimit, number | null> = { ...DEFAULT_LIMITS.game };
    for (const limit of GAME_LIMITS) {
      const value = entryValue(liveEditorKey(limit), (game as Record<string, unknown>)[liveEditorKey(limit)]);
      if (value !== undefined) own[limit] = value;
    }
    out.game = own;
  }
  return out;
}

/**
 * Read a LIVE_EDITOR_LIMITS.json: `{ "MAX_FCEDATA_STANDINGS": 6000, ... }`. The limits it does not
 * name are left out of what comes back; a name it gives must hold a whole number above nothing.
 */
export function parseLiveEditorLimits(json: unknown): Partial<Record<GameLimit, number>> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error(`${LIVE_EDITOR_LIMITS_FILE} must be one JSON object`);
  const record = json as Record<string, unknown>;
  const out: Partial<Record<GameLimit, number>> = {};
  for (const limit of GAME_LIMITS) {
    const value = record[liveEditorKey(limit)];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw new Error(`${LIVE_EDITOR_LIMITS_FILE}: "${liveEditorKey(limit)}" must be a whole number above 0, got ${JSON.stringify(value)}`);
    }
    out[limit] = value;
  }
  return out;
}

/** A LIVE_EDITOR_LIMITS.json in the form of Live Editor's own template: every limit in its order, two spaces in, one line each, LF. */
export function formatLiveEditorLimits(values: Readonly<Record<GameLimit, number>>): string {
  return `${JSON.stringify(Object.fromEntries(GAME_LIMITS.map((limit) => [liveEditorKey(limit), values[limit]])), null, 2)}\n`;
}

/** What a model counts against a limit, or null when nothing is counted for it. */
export function countFor(model: Model, count: LimitCount): number | null {
  switch (count.kind) {
    case 'rows':
      return count.file === 'compobj' ? model.nodeList.length : model.rows[count.file].length;
    case 'competitions': {
      let n = 0;
      for (const node of model.nodes.values()) if (node.level === LEVEL.COMP || node.level === LEVEL.SPECIAL) n++;
      return n;
    }
    case 'setting':
      return model.rows.settings.reduce((n, row) => (row[1] === count.key ? n + 1 : n), 0);
    case 'none':
      return null;
  }
}

/** A limit is close when less than this share of FC 27's own number is left: its meter turns amber (Samer, 9 Dec 2026). */
export const CLOSE_SHARE = 0.1;

/**
 * What an export raises a passed limit to: the count rounded up to the next ten, so there is at
 * least one to spare. Claude's choice: Live Editor publishes no safe upper bound, so a raise stays small.
 */
export function raiseFor(count: number): number {
  return (Math.floor(count / 10) + 1) * 10;
}

/** One of FC 27's limits against a model. */
export interface LimitUse {
  limit: GameLimit;
  /** Its name in LIVE_EDITOR_LIMITS.json. */
  key: string;
  info: GameLimitInfo;
  /** FC 27's own number, or null while limits.json does not know it. */
  own: number | null;
  /** What the model counts against it, or null when nothing is counted for it. */
  count: number | null;
  /** The count is over FC 27's own number. */
  over: boolean;
  /** Not over, and less than a tenth of FC 27's own number is left. Never for activeteams.txt, which CompForge passes through untouched. */
  close: boolean;
  /** What an export raises it to in LIVE_EDITOR_LIMITS.json, when it is over. */
  raiseTo: number | null;
}

/** Every one of FC 27's limits against a model, in the order of Live Editor's template. */
export function limitUses(model: Model, limits: Readonly<Limits> = DEFAULT_LIMITS): LimitUse[] {
  return GAME_LIMITS.map((limit) => {
    const info = GAME_LIMIT_INFO[limit];
    const own = limits.game[limit];
    const count = countFor(model, info.count);
    const over = own !== null && count !== null && count > own;
    const untouched = info.count.kind === 'rows' && info.count.file === 'activeteams';
    const close = !over && !untouched && own !== null && count !== null && own - count < own * CLOSE_SHARE;
    return { limit, key: liveEditorKey(limit), info, own, count, over, close, raiseTo: over ? raiseFor(count) : null };
  });
}

/**
 * The numbers of the LIVE_EDITOR_LIMITS.json an export writes, or null when the model passes none
 * of FC 27's limits and nothing needs raising. Every limit is there, as Live Editor's template has
 * them: a passed one at what the export needs, every other one at FC 27's own number.
 */
export function raisedLimits(uses: readonly LimitUse[]): Record<GameLimit, number> | null {
  if (!uses.some((u) => u.raiseTo !== null)) return null;
  const out = { ...FC27_LIMITS };
  for (const use of uses) {
    const own = use.own ?? FC27_LIMITS[use.limit];
    out[use.limit] = use.raiseTo !== null ? Math.max(own, use.raiseTo) : own;
  }
  return out;
}

/** "standings.txt has 6,123 rows", "6,123 competitions": what a count is, in words. */
export function countWords(use: Pick<LimitUse, 'info' | 'count'>): string {
  const n = fmt(use.count ?? 0);
  const count = use.info.count;
  switch (count.kind) {
    case 'rows':
      return `${count.file}.txt has ${n} ${use.count === 1 ? 'row' : 'rows'}`;
    case 'competitions':
      return `the files have ${n} ${use.count === 1 ? 'competition' : 'competitions'}`;
    case 'setting':
      return `settings.txt has ${n} ${count.key} ${use.count === 1 ? 'row' : 'rows'}`;
    case 'none':
      return 'nothing is counted';
  }
}

/** "standings.txt 5,693 of 6,000": a limit against a model, in short. */
export function useWords(use: Pick<LimitUse, 'info' | 'count' | 'own' | 'key'>): string {
  const count = use.info.count;
  const what = count.kind === 'rows' ? `${count.file}.txt` : count.kind === 'competitions' ? 'competitions' : count.kind === 'setting' ? `${count.key} rows` : use.key;
  const by = use.info.reading === 'reading' ? ` (${use.key}, by CompForge's reading)` : '';
  return `${what} ${fmt(use.count ?? 0)} of ${fmt(use.own ?? 0)}${by}`;
}

/**
 * Where a model stands against FC 27's limits, as lines for the command line. `raised` is a
 * LIVE_EDITOR_LIMITS.json that goes with the files, when there is one.
 */
export function limitLines(uses: readonly LimitUse[], raised?: Readonly<Partial<Record<GameLimit, number>>>): string[] {
  const lines: string[] = [];
  for (const use of uses) {
    if (!use.over) continue;
    const given = raised?.[use.limit];
    lines.push(given !== undefined
      ? `${useWords(use)}: ${LIVE_EDITOR_LIMITS_FILE} raises ${use.key} to ${fmt(given)}, and the game needs Live Editor`
      : `${useWords(use)}: an export raises ${use.key} to ${fmt(use.raiseTo ?? 0)} in ${LIVE_EDITOR_LIMITS_FILE}, and the game needs Live Editor`);
  }
  const close = uses.filter((u) => u.close);
  if (close.length > 0) lines.push(`less than a tenth left: ${close.map(useWords).join(', ')}`);
  if (lines.length === 0) lines.push('every one has more than a tenth left');
  const none = uses.filter((u) => u.count === null);
  if (none.length > 0) lines.push(`not counted, because nobody knows what they count: ${none.map((u) => u.key).join(', ')}`);
  return lines;
}

/** The file a limit's count is in, for an issue to point at. */
export function limitFile(info: GameLimitInfo): FileName {
  switch (info.count.kind) {
    case 'rows':
      return info.count.file;
    case 'competitions':
      return 'compids';
    case 'setting':
    case 'none':
      return 'settings';
  }
}
