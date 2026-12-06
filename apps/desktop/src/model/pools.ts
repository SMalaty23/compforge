/**
 * A nation's pool as the Builder shows it on a "clubs of a nation" row (ENTRY.md §2.10,
 * Samer's paper): the clubs the row can take, in the order the dry run takes them, the clubs
 * this competition adds, and why a team cannot be added.
 *
 * Which clubs a row can take is the engine's own reading of the files that are loaded
 * (`nationPool`): every list of teamnationlinks of the competition's kind, its own list first.
 */
import { nationPool, readNations, resolvePath, setting, toInt, type PoolClub } from '@compforge/engine';
import { cached, type Ctx } from './context.ts';
import { club, type Club } from './members.ts';
import { dbNationName } from './names.ts';
import { leagueLabel } from './structure.ts';
import { listedNations, teamInfo } from './teams.ts';

export interface PoolEntryVM {
  club: Club;
  /** The list its row is under, in words: "this competition's own list", "Rest of World Men". */
  list: string;
  /** Under the competition's own list: taken before the clubs of the other lists. */
  own: boolean;
  /** A club this competition adds. It is taken out again where it was added. */
  added: boolean;
}

export interface NationPoolVM {
  nation: number;
  nationName: string;
  /** Which club lists of teamnationlinks the competition searches: the men's or the women's. */
  women: boolean;
  /** False while the competition is not built or the tables are not loaded: the pool is then not read. */
  live: boolean;
  /** The clubs a row can take, in the order the dry run takes them. */
  entries: PoolEntryVM[];
  /** Team ids of the clubs this competition adds for the nation, in team id order: the order of the file. */
  added: number[];
}

/** The pool of `nation` as the competition at `comp` reads it. `added` is what the competition's design adds, for every nation. */
export function nationPoolView(ctx: Ctx, comp: string | null, nation: number, added: readonly PoolClub[]): NationPoolVM {
  const mine = added.filter((c) => c.nation === nation).map((c) => c.team).sort((a, b) => a - b);
  const id = comp === null ? undefined : resolvePath(ctx.model, comp);
  const book = cached(ctx, 'nation-book', () => readNations(ctx.db) ?? null);
  const base = { nation, nationName: dbNationName(ctx, nation), added: mine };
  if (id === undefined || book === null || book.pool === null) return { ...base, women: false, live: false, entries: [] };
  const women = setting(ctx.model, id, 'is_women_competition') === 'true';
  const ownList = toInt(setting(ctx.model, id, 'asset_id'));
  const entries = nationPool(ctx.model, book, id, nation).map((row): PoolEntryVM => {
    const own = row.list === ownList;
    return { club: club(ctx, row.team), list: own ? "this competition's own list" : leagueLabel(ctx, row.list), own, added: own && mine.includes(row.team) };
  });
  return { ...base, women, live: true, entries };
}

/**
 * Why a team cannot be added to a pool, or null when it can: a team has one row in
 * teamnationlinks, and a pool of clubs takes neither a national team nor a team of the other
 * kind. `mine` are the teams the pool that is being changed already holds.
 */
export function poolBlocker(ctx: Ctx, women: boolean, mine: readonly number[]): (team: number) => string | null {
  const listed = listedNations(ctx);
  return (team) => {
    if (mine.includes(team)) return null;
    const row = listed.get(team);
    if (row) return `listed for ${dbNationName(ctx, row.nation)} in ${leagueLabel(ctx, row.list)}`;
    const info = teamInfo(ctx, team);
    if (info?.national) return 'a national team';
    if (info && info.women !== women) return women ? "a men's team" : "a women's team";
    return null;
  };
}
