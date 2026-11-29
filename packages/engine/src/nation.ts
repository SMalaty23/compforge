/**
 * Adding a nation (CLAUDE.md §4.10). Samer's rule: look at the existing nations and copy
 * what they have. So a new nation is made *like* an existing one, and this file only
 * knows which of that nation's rows are its own and which carry over.
 *
 * What the 27 stock nations have, in every file:
 *  - compobj: a level-2 row `<4 letters>, NationName_<nation id>` under its confederation.
 *  - settings: `nation_id` and `rule_suspension` = the nation's own object id (all 27).
 *  - settings: `schedule_seasonstartmonth` on every nation outside UEFA; in UEFA only on the
 *    three that start in January, because the UEFA object itself says `JUL`.
 *  - settings: seeding rows (`uefa_seeded_slots`, `women_uefa_seeded_slots`,
 *    `conmebol_seeded_slots`) on UEFA and CONMEBOL nations only.
 *  - settings: a few rules on some (`rule_numyellowstored`, `schedule_internationaldependency`,
 *    Denmark's red-card bans).
 *  - weather: 12 rows, one per month (every nation that has a competition).
 *  - nothing in any other file.
 *
 * Its leagues must also exist in leagues.txt before anything can be filled from them
 * (CLAUDE.md §4.10 step 5); that is the database's side and is not done here.
 */
import { addNode, addRows } from './edit.ts';
import { indexes, resolvePath, setting, type CompNode, type Model } from './model.ts';
import { LEVEL, levelName } from './schema.ts';
import { toInt } from './util.ts';

export interface NationSpec {
  /** Short name in compobj: four capital letters (ENGL, MEXI, SARB). */
  code: string;
  /** `nationid` of nations.txt (Egypt: 111). The long name becomes `NationName_<nationId>`. */
  nationId: number;
  /** The existing nation whose rules it copies, by path ("AFC/SARB"). */
  like: string;
  /** The existing nation whose 12 weather rows it copies. Default: `like`. */
  weatherLike?: string;
  /** `schedule_seasonstartmonth`: JUL or JAN. Default: what `like` plays by. */
  seasonStart?: string;
  /**
   * Minutes to move sunset and dark by, for a country where the sun sets later (+) or
   * earlier (-) than in `weatherLike`. The two times are the last two columns of a weather
   * row (CLAUDE.md §4.7); nothing else in the row is touched.
   */
  sunsetShift?: number;
}

/** Rows that belong to the nation itself and are written fresh. */
const OWN_KEYS = new Set(['nation_id', 'rule_suspension', 'schedule_seasonstartmonth']);
/** Seeding rows are a confederation's own business: they carry over only inside one confederation. */
const isSeeding = (key: string): boolean => /^(women_)?(uefa|conmebol)_seeded_slots/.test(key);

function fail(msg: string): never {
  throw new Error(`addNation: ${msg}`);
}

function nationAt(model: Model, path: string, what: string): CompNode {
  const id = resolvePath(model, path);
  const node = id === undefined ? undefined : model.nodes.get(id);
  if (!node || node.level !== LEVEL.NATION) return fail(`${what}: there is no nation at "${path}"`);
  return node;
}

/** The month a nation's season starts in: its own row, or its confederation's (UEFA says JUL for all of its nations). */
export function seasonStartOf(model: Model, nationId: number): string | undefined {
  const nation = model.nodes.get(nationId);
  if (!nation) return undefined;
  return setting(model, nation.id, 'schedule_seasonstartmonth') ?? setting(model, nation.parent, 'schedule_seasonstartmonth');
}

/** `HHMM` written as a number (stock: 45 is 00:45, 2345 is 23:45), moved by `minutes` around the clock. */
export function shiftClock(time: string, minutes: number): string {
  const value = toInt(time);
  if (Number.isNaN(value) || minutes === 0) return time;
  const total = (((Math.floor(value / 100) * 60 + (value % 100) + minutes) % 1440) + 1440) % 1440;
  return String(Math.floor(total / 60) * 100 + (total % 60));
}

interface Plan {
  like: CompNode;
  weatherRows: readonly (readonly string[])[];
  seasonStart: string;
  /** Whether the nation needs a `schedule_seasonstartmonth` row of its own. */
  writeSeasonStart: boolean;
  carried: [key: string, value: string][];
}

function plan(model: Model, confedId: number, spec: NationSpec): Plan {
  const confed = model.nodes.get(confedId);
  if (!confed) return fail(`parent ${confedId} does not exist`);
  if (confed.level !== LEVEL.CONFED) fail(`a nation goes under a confederation, not under a ${levelName(confed.level)}`);
  if (typeof spec.code !== 'string' || !/^[A-Z]{4}$/.test(spec.code)) fail(`the code must be four capital letters like ENGL, got ${JSON.stringify(spec.code)}`);
  if (!Number.isInteger(spec.nationId) || spec.nationId <= 0) fail(`nationId must be the nation's id in nations.txt, got ${String(spec.nationId)}`);
  for (const node of model.nodes.values()) {
    if (node.level !== LEVEL.NATION) continue;
    if (node.short === spec.code) fail(`there is already a nation called ${spec.code}`);
    if (setting(model, node.id, 'nation_id') === String(spec.nationId)) fail(`nation ${spec.nationId} is already in compdata, as ${node.short}`);
  }

  const like = nationAt(model, spec.like, 'like');
  const weatherFrom = spec.weatherLike === undefined ? like : nationAt(model, spec.weatherLike, 'weatherLike');
  const weatherRows = indexes(model).weather.get(weatherFrom.id) ?? [];
  if (weatherRows.length === 0) fail(`${weatherFrom.short} has no weather rows to copy`);
  if (spec.sunsetShift !== undefined && !Number.isInteger(spec.sunsetShift)) fail(`sunsetShift must be whole minutes, got ${String(spec.sunsetShift)}`);

  const seasonStart = spec.seasonStart ?? seasonStartOf(model, like.id);
  if (seasonStart !== 'JUL' && seasonStart !== 'JAN') {
    return fail(spec.seasonStart === undefined
      ? `${like.short} does not say when its season starts, so seasonStart must be given (JUL or JAN)`
      : `seasonStart must be JUL or JAN, got ${JSON.stringify(spec.seasonStart)}`);
  }
  const sameConfed = like.parent === confed.id;
  const carried: [string, string][] = [];
  for (const row of indexes(model).settings.get(like.id) ?? []) {
    const key = row[1] ?? '';
    if (OWN_KEYS.has(key) || (isSeeding(key) && !sameConfed)) continue;
    carried.push([key, row[2] ?? '']);
  }
  return { like, weatherRows, seasonStart, writeSeasonStart: setting(model, confed.id, 'schedule_seasonstartmonth') !== seasonStart, carried };
}

/** Throws with a plain message when the nation cannot be added under `confedId`. Changes nothing. */
export function checkNation(model: Model, confedId: number, spec: NationSpec): void {
  plan(model, confedId, spec);
}

/**
 * Where a new nation goes among a confederation's children. Stock keeps one order under
 * every confederation: its own competitions, then its nations, then its pre-season
 * tournaments. So: after the last nation, or before the first pre-season tournament.
 */
function nationIndex(model: Model, confedId: number): number {
  const levels = (model.nodes.get(confedId)?.children ?? []).map((id) => model.nodes.get(id)?.level);
  const lastNation = levels.lastIndexOf(LEVEL.NATION);
  if (lastNation !== -1) return lastNation + 1;
  const firstPreseason = levels.indexOf(LEVEL.SPECIAL);
  return firstPreseason === -1 ? levels.length : firstPreseason;
}

/**
 * Add a nation under a confederation, at `index` among its children (default: after the
 * confederation's last nation, as stock orders them). Returns its working id; `renumber`
 * puts ids in file order before anything is written.
 */
export function addNation(model: Model, confedId: number, spec: NationSpec, index?: number): number {
  const p = plan(model, confedId, spec);
  const id = addNode(model, { level: LEVEL.NATION, short: spec.code, long: `NationName_${spec.nationId}`, parent: confedId, index: index ?? nationIndex(model, confedId) });
  const rows: (string | number)[][] = [[id, 'nation_id', spec.nationId], [id, 'rule_suspension', id]];
  if (p.writeSeasonStart) rows.push([id, 'schedule_seasonstartmonth', p.seasonStart]);
  for (const [key, value] of p.carried) rows.push([id, key, value]);
  addRows(model, 'settings', rows);
  // The whole row is copied as it is, whatever its columns mean; only the two times at the end may be moved.
  addRows(model, 'weather', p.weatherRows.map((row) => {
    const copy: (string | number)[] = [id, ...row.slice(1)];
    const shift = spec.sunsetShift ?? 0;
    if (shift !== 0 && copy.length >= 2) {
      copy[copy.length - 2] = shiftClock(String(copy[copy.length - 2]), shift);
      copy[copy.length - 1] = shiftClock(String(copy[copy.length - 1]), shift);
    }
    return copy;
  }));
  return id;
}
