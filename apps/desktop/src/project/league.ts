/**
 * The league a designed competition is played in, when FET's database does not have it
 * yet (CLAUDE.md section 4B). Samer decided that CompForge writes it: one row in `leagues`,
 * made like an existing league's, and its clubs moved to it in `leagueteamlinks`.
 *
 * This file works out the row from the design: which league, which country, and what to
 * use where Samer has not chosen (which league it is made like, its level, its name in
 * FET's table). The engine's `addLeague` writes it. Nothing here knows React or the disk.
 */
import {
  columnIndex, LEVEL, resolvePath, setting, stringText, toInt,
  type Db, type LeagueRowSpec, type Model,
} from '@compforge/engine';
import type { Design, LeagueChoices, ProjectState } from './design.ts';

/** The league a design is played in: where its table's clubs come from. Null for a cup, a play-off and the like. */
export function leagueIdOf(design: Design): number | null {
  switch (design.kind) {
    case 'league':
    case 'splitLeague':
      return design.options.leagueId ?? design.options.assetId;
    case 'aperturaClausura':
      return design.options.leagueId;
    case 'blocks':
      return design.options.compType === 'LEAGUE' ? (design.options.leagueId ?? null) : null;
    default:
      return null;
  }
}

/** How many clubs the league's table has places for, or null when the design does not say. */
export function leaguePlacesOf(design: Design): number | null {
  switch (design.kind) {
    case 'league':
    case 'splitLeague':
    case 'aperturaClausura':
      return design.options.teams;
    case 'blocks': {
      const league = leagueIdOf(design);
      const entry = design.options.blocks.find((b) => b.type === 'entryLeague' && b.league === league);
      return entry?.type === 'entryLeague' ? entry.clubs : null;
    }
    default:
      return null;
  }
}

/** The league above, when the design names one: its level is one more. */
function leagueAbove(design: Design): number | null {
  if (design.kind === 'league') return design.options.promotesTo ?? null;
  if (design.kind === 'blocks') {
    const up = design.options.blocks.find((b) => b.type === 'exit' && (b.exit === 'promotion' || b.exit === 'promotionPlayoff') && b.league !== undefined);
    return up?.type === 'exit' ? (up.league ?? null) : null;
  }
  return null;
}

interface LeagueLine {
  id: number;
  level: number;
  country: number;
  women: boolean;
  international: boolean;
}

/** The rows of leagues.txt, as far as a new league needs them. */
export function leagueLines(db: Db): LeagueLine[] {
  const t = db.tables.get('leagues');
  if (!t) return [];
  const at = (name: string): number => columnIndex(t, name);
  const [id, level, country, women, international] = [at('leagueid'), at('level'), at('countryid'), at('iswomencompetition'), at('isinternationalleague')];
  return t.rows.map((r) => ({
    id: toInt(r[id]), level: toInt(r[level]), country: toInt(r[country]), women: r[women] === '1', international: r[international] === '1',
  })).filter((l) => !Number.isNaN(l.id));
}

/** The nation a path sits under, as its `nation_id`, or null when it is not under a nation. */
function nationIdAt(model: Model, path: string): number | null {
  let node = model.nodes.get(resolvePath(model, path) ?? -1);
  for (let guard = 0; node && guard < 8; guard++) {
    if (node.level === LEVEL.NATION) {
      const id = toInt(setting(model, node.id, 'nation_id'));
      return Number.isNaN(id) ? null : id;
    }
    node = model.nodes.get(node.parent);
  }
  return null;
}

/** A country's name as the database has it: nations.txt, else its language string. */
function countryName(db: Db, nationId: number): string {
  const t = db.tables.get('nations');
  if (t) {
    const id = columnIndex(t, 'nationid');
    const name = columnIndex(t, 'nationname');
    const row = id === -1 || name === -1 ? undefined : t.rows.find((r) => toInt(r[id]) === nationId);
    if (row && (row[name] ?? '') !== '') return row[name]!;
  }
  return stringText(db, `NationName_${nationId}`) ?? '';
}

/** The top men's league of a country in the database, or the one of `level` when it has one. */
function leagueOfCountry(lines: readonly LeagueLine[], country: number, level: number): number | null {
  const own = lines.filter((l) => l.country === country && !l.women && !l.international).sort((a, b) => a.level - b.level || a.id - b.id);
  return (own.find((l) => l.level === level) ?? own[0])?.id ?? null;
}

/**
 * The league a new one is made like when Samer has not said: a league of its own country
 * (the same level when there is one), else the top league of the country its nation was
 * made like, else the first top-flight league of the table.
 */
function defaultLike(lines: readonly LeagueLine[], model: Model, state: ProjectState, design: Design, country: number, level: number): number | null {
  const own = leagueOfCountry(lines, country, level);
  if (own !== null) return own;
  const nation = (state.nations ?? []).find((n) => design.parent === `${n.confed}/${n.spec.code}` || design.parent.startsWith(`${n.confed}/${n.spec.code}/`));
  if (nation) {
    const likeCountry = nationIdAt(model, nation.spec.like);
    const like = likeCountry === null ? null : leagueOfCountry(lines, likeCountry, level);
    if (like !== null) return like;
  }
  return lines.find((l) => l.level === 1 && !l.women && !l.international && l.country > 0)?.id ?? null;
}

export interface LeagueRowPlan {
  leagueId: number;
  /** The row to write, or null when it cannot be worked out (`error` says why). */
  spec: LeagueRowSpec | null;
  error: string | null;
}

/**
 * The name FET's leagues table gets, the way stock names its leagues: the country, the
 * league, its level ("England Premier League (1)"). A name that already starts with the
 * country is not given it twice ("Saudi Pro League (1)", as stock has it).
 */
export function leagueTableName(country: string, name: string, leagueId: number, level: number): string {
  const league = name.trim() === '' ? `League ${leagueId}` : name.trim();
  const first = country.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const said = first !== '' && league.toLowerCase().startsWith(first);
  return `${said ? '' : `${country.trim()} `}${league} (${level})`.trim();
}

/**
 * The row a design's league needs written into the database, or null: the design is not
 * played in a league, or the database already has that league. `db` is the database as
 * loaded; `model` is the model with the design's parent in it.
 */
export function leagueRowOf(db: Db, model: Model, state: ProjectState, design: Design): LeagueRowPlan | null {
  const leagueId = leagueIdOf(design);
  if (leagueId === null || !db.leagueIds || db.leagueIds.has(leagueId)) return null;
  const chosen: LeagueChoices = design.league ?? {};
  const country = nationIdAt(model, design.parent);
  if (country === null) {
    return { leagueId, spec: null, error: `League ${leagueId} is not in the database, and a league needs a country: put the competition under a country to have its row written.` };
  }
  const lines = leagueLines(db);
  const above = leagueAbove(design);
  const aboveLevel = above === null ? undefined : lines.find((l) => l.id === above)?.level;
  const level = chosen.level ?? (aboveLevel === undefined ? 1 : aboveLevel + 1);
  const like = chosen.like ?? defaultLike(lines, model, state, design, country, level);
  if (like === null) return { leagueId, spec: null, error: 'There is no league in the database to copy a row from.' };
  const name = (chosen.tableName ?? '').trim() !== '' ? chosen.tableName!.trim() : leagueTableName(countryName(db, country), design.name, leagueId, level);
  return { leagueId, spec: { leagueId, like, countryId: country, level, name, clubs: chosen.clubs ?? [] }, error: null };
}
