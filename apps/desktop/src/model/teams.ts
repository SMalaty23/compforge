/**
 * The teams of the database for the team picker (ENTRY.md §5.3, Samer's paper): what a team
 * can be found by (name, short names, id, nation, league), what a result shows, and how a
 * pasted list of names or ids is matched.
 *
 * Read from the tables that are loaded, so a club CompForge makes is here as soon as it is in
 * the project's database.
 */
import { columnIndex, toInt } from '@compforge/engine';
import { cached, type Ctx } from './context.ts';
import { fold } from './format.ts';
import { teamName, text } from './names.ts';
import { leagueLabel } from './structure.ts';

export interface TeamInfo {
  id: number;
  name: string;
  /** Its names without capitals or accents: the full one and the three short ones, where the strings exist. */
  keys: string[];
  /** The league it plays in now, by leagueteamlinks. */
  league: number | null;
  leagueName: string;
  nation: number | null;
  nationName: string;
  overall: number | null;
  /** A national team plays in one of the two international leagues of the database. */
  national: boolean;
  women: boolean;
}

export type TeamFilter = 'all' | 'clubs' | 'national' | 'women';

export const TEAM_FILTERS: readonly { value: TeamFilter; label: string }[] = [
  { value: 'all', label: 'Every team' },
  { value: 'clubs', label: 'Clubs' },
  { value: 'national', label: 'National teams' },
  { value: 'women', label: "Women's teams" },
];

/**
 * The row of teamnationlinks a team has, by team: its list and the nation it counts for there.
 * For where a team is from (`teamIndex`) only the teams of the lists themselves count
 * (national teams, special teams, the CONMEBOL placeholders): a club that has moved into a
 * real league gets its country from that league (CLAUDE.md section 4B).
 */
export function listedNations(ctx: Ctx): Map<number, { list: number; nation: number }> {
  return cached(ctx, 'listed-nations', () => readListedNations(ctx));
}

function readListedNations(ctx: Ctx): Map<number, { list: number; nation: number }> {
  const out = new Map<number, { list: number; nation: number }>();
  const links = ctx.db.tables.get('teamnationlinks');
  if (!links) return out;
  const listAt = columnIndex(links, 'leagueid');
  const teamAt = columnIndex(links, 'teamid');
  const nationAt = columnIndex(links, 'nationid');
  if (listAt === -1 || teamAt === -1 || nationAt === -1) return out;
  for (const row of links.rows) {
    const [list, team, nation] = [toInt(row[listAt]), toInt(row[teamAt]), toInt(row[nationAt])];
    if (!Number.isNaN(list) && !Number.isNaN(team) && !Number.isNaN(nation) && !out.has(team)) out.set(team, { list, nation });
  }
  return out;
}

/** Every team of the database, by name. */
export function teamIndex(ctx: Ctx): TeamInfo[] {
  return cached(ctx, 'team-index', () => {
    const home = new Map<number, number>();
    for (const [league, list] of ctx.links) for (const link of list) home.set(link.teamId, league);
    const listed = listedNations(ctx);
    const out: TeamInfo[] = [];
    for (const id of ctx.teams.keys()) {
      const name = teamName(ctx, id);
      const league = home.get(id) ?? null;
      const row = league === null ? undefined : ctx.leagues.get(league);
      const own = listed.get(id);
      const nation = own !== undefined && own.list === league ? own.nation : row && !Number.isNaN(row.countryId) ? row.countryId : (own?.nation ?? null);
      const keys = [name, text(ctx, `TeamName_Abbr15_${id}`), text(ctx, `TeamName_Abbr10_${id}`), text(ctx, `TeamName_Abbr3_${id}`), ctx.teams.get(id)?.name]
        .filter((k): k is string => typeof k === 'string' && k.trim() !== '').map((k) => fold(k.trim()));
      out.push({
        id, name, keys: [...new Set(keys)], league,
        leagueName: league === null ? '' : leagueLabel(ctx, league),
        nation, nationName: nation === null ? '' : (ctx.nations.get(nation)?.name ?? ''),
        overall: ctx.teams.get(id)?.overall ?? null,
        national: row?.international === true, women: row?.women === true,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id - b.id);
  });
}

export function teamInfo(ctx: Ctx, id: number): TeamInfo | null {
  return cached(ctx, 'team-index-by-id', () => new Map(teamIndex(ctx).map((t) => [t.id, t]))).get(id) ?? null;
}

const passes = (team: TeamInfo, filter: TeamFilter): boolean =>
  filter === 'all' || (filter === 'women' ? team.women : !team.women && (filter === 'national') === team.national);

/** How well a team answers a search: 0 is its own name or id, higher is further off; null is no answer. */
function rank(team: TeamInfo, needle: string): number | null {
  if (String(team.id) === needle) return 0;
  if (team.keys.includes(needle)) return 0;
  if (team.keys.some((k) => k.startsWith(needle))) return 1;
  if (team.keys.some((k) => k.includes(needle))) return 2;
  if (needle.length >= 3 && fold(team.leagueName).includes(needle)) return 3;
  if (needle.length >= 3 && fold(team.nationName).includes(needle)) return 4;
  return null;
}

/**
 * Teams found by name, short name, id, nation or league. Teams found by their own name come
 * first, then those of a league or a nation that was named, the stronger ones first.
 */
export function searchTeams(ctx: Ctx, query: string, filter: TeamFilter = 'all', limit = 12): { found: TeamInfo[]; more: number } {
  const needle = fold(query.trim());
  if (needle.length < 2 && !/^\d+$/.test(needle)) return { found: [], more: 0 };
  const hits: { team: TeamInfo; rank: number }[] = [];
  for (const team of teamIndex(ctx)) {
    if (!passes(team, filter)) continue;
    const r = rank(team, needle);
    if (r !== null) hits.push({ team, rank: r });
  }
  hits.sort((a, b) => a.rank - b.rank || (b.team.overall ?? 0) - (a.team.overall ?? 0) || a.team.name.localeCompare(b.team.name, 'en'));
  return { found: hits.slice(0, limit).map((h) => h.team), more: Math.max(0, hits.length - limit) };
}

/** The pairs of letters of a name, for telling how alike two names are. */
function pairs(text: string): Map<string, number> {
  const out = new Map<string, number>();
  const clean = text.replace(/[^a-z0-9]+/g, ' ').trim();
  for (let i = 0; i < clean.length - 1; i++) {
    const pair = clean.slice(i, i + 2);
    out.set(pair, (out.get(pair) ?? 0) + 1);
  }
  return out;
}

/** 0 to 1: how much of two names is the same pairs of letters (Dice's coefficient). */
export function alike(a: string, b: string): number {
  const [x, y] = [pairs(a), pairs(b)];
  let both = 0;
  let total = 0;
  for (const [pair, n] of x) {
    both += Math.min(n, y.get(pair) ?? 0);
    total += n;
  }
  for (const n of y.values()) total += n;
  return total === 0 ? 0 : (2 * both) / total;
}

export interface PastedLine {
  /** The line as it was pasted. */
  text: string;
  /** The team it is, when exactly one team of the filter has that name or id. */
  team: TeamInfo | null;
  /** Teams it might be, the most alike first. Empty for a line that was matched. */
  candidates: TeamInfo[];
}

/** How alike a pasted name and a team's name have to be for the team to be offered (0 to 1, `alike`). */
export const ALIKE_ENOUGH = 0.6;

/**
 * A pasted list, one name or team id per line. A line is a team when one team (of the filter)
 * has exactly that name, short name or id; any other line gets the teams whose names are most
 * like it, to pick from. Nothing is matched by likeness alone.
 */
export function matchPasted(ctx: Ctx, pasted: string, filter: TeamFilter = 'all'): PastedLine[] {
  const teams = teamIndex(ctx).filter((t) => passes(t, filter));
  const out: PastedLine[] = [];
  for (const raw of pasted.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const needle = fold(line);
    const exact = /^\d+$/.test(needle) ? teams.filter((t) => String(t.id) === needle) : teams.filter((t) => t.keys.includes(needle));
    if (exact.length === 1) {
      out.push({ text: line, team: exact[0]!, candidates: [] });
      continue;
    }
    const scored = (exact.length > 1 ? exact.map((team) => ({ team, score: 1 })) : teams.map((team) => ({ team, score: Math.max(...team.keys.map((k) => alike(k, needle))) })))
      .filter((s) => s.score >= ALIKE_ENOUGH)
      .sort((a, b) => b.score - a.score || (b.team.overall ?? 0) - (a.team.overall ?? 0) || a.team.name.localeCompare(b.team.name, 'en'));
    out.push({ text: line, team: null, candidates: scored.slice(0, 5).map((s) => s.team) });
  }
  return out;
}

/** The clubs of a league in table order: what "Seed from league" turns into a fixed list. */
export function leagueTeams(ctx: Ctx, league: number): number[] {
  return (ctx.links.get(league) ?? []).map((link) => link.teamId);
}
