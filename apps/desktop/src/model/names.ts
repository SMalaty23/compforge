/**
 * Display names. They come from the language strings (CLAUDE.md section 4.9), never from
 * a list in the code. Where a string is missing the raw text of the file is shown, so a
 * missing or wrong string is visible instead of being papered over.
 */
import { LEVEL, setting, stringText, toInt, type CompNode } from '@compforge/engine';
import type { Ctx } from './context.ts';

/** A language string by id, after local overrides. Stock strings sometimes end in a space, so the text is trimmed. */
export function text(ctx: Ctx, stringId: string): string | undefined {
  const value = ctx.nameOverrides.get(stringId) ?? stringText(ctx.db, stringId);
  return value === undefined ? undefined : value.trim();
}

/**
 * Name of a stage or group. The long name is usually a string key (`FCE_Round_of_16`),
 * in 97 stock rows plain text (`3 v 6`, `Setup Stage`), and often blank (a single space).
 */
export function objectName(ctx: Ctx, node: CompNode): string {
  const long = node.long.trim();
  if (long === '') return '';
  return text(ctx, long) ?? long;
}

/** The first asset id of a competition (`asset_id` can repeat: the Apertura competitions carry two). */
export function assetId(ctx: Ctx, comp: CompNode): number | null {
  const n = toInt(setting(ctx.model, comp.id, 'asset_id'));
  return Number.isNaN(n) ? null : n;
}

/** `TrophyName_Abbr15_<asset>`, then whatever the long name says, then the short name (`C13`). */
export function compName(ctx: Ctx, comp: CompNode): string {
  const asset = assetId(ctx, comp);
  if (asset !== null) {
    const trophy = text(ctx, `TrophyName_Abbr15_${asset}`);
    if (trophy) return trophy;
  }
  const viaLong = objectName(ctx, comp);
  return viaLong !== '' ? viaLong : comp.short;
}

/** `NationName_<id>` through the nation's long name, then nations.txt, then the 4-letter code. */
export function nationName(ctx: Ctx, nation: CompNode): string {
  const viaLong = text(ctx, nation.long.trim());
  if (viaLong) return viaLong;
  const id = toInt(setting(ctx.model, nation.id, 'nation_id'));
  return ctx.nations.get(id)?.name || nation.short;
}

/** Name of a nation that is only in the database (not in compdata yet). */
export function dbNationName(ctx: Ctx, nationId: number): string {
  return text(ctx, `NationName_${nationId}`) ?? ctx.nations.get(nationId)?.name ?? `Nation ${nationId}`;
}

/** The database's confederation number of a confederation object: its own setting, else what its nations say. */
export function confederationId(ctx: Ctx, confed: CompNode): number | null {
  const own = toInt(setting(ctx.model, confed.id, 'confederation_id'));
  if (!Number.isNaN(own)) return own;
  const votes = new Map<number, number>();
  for (const childId of confed.children) {
    const child = ctx.model.nodes.get(childId);
    if (child?.level !== LEVEL.NATION) continue;
    const nation = ctx.nations.get(toInt(setting(ctx.model, child.id, 'nation_id')));
    if (nation && !Number.isNaN(nation.confederation)) votes.set(nation.confederation, (votes.get(nation.confederation) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestVotes = 0;
  for (const [id, n] of votes) {
    if (n > bestVotes) {
      best = id;
      bestVotes = n;
    }
  }
  return best;
}

/** The region a confederation covers ("Europe"), from `TXT_CONFEDERATION_<n>`. Empty when there is no string. */
export function confederationRegion(ctx: Ctx, confed: CompNode): string {
  const id = confederationId(ctx, confed);
  return id === null ? '' : (text(ctx, `TXT_CONFEDERATION_${id}`) ?? '');
}

export function teamName(ctx: Ctx, teamId: number): string {
  return text(ctx, `TeamName_${teamId}`) || text(ctx, `TeamName_Abbr15_${teamId}`) || ctx.teams.get(teamId)?.name.trim() || `Team ${teamId}`;
}

/** Three-letter code for the kit badge. */
export function teamCode(ctx: Ctx, teamId: number): string {
  return text(ctx, `TeamName_Abbr3_${teamId}`) || teamName(ctx, teamId).slice(0, 3).toUpperCase();
}

/** A league by its league id: `LeagueName_<id>`, the trophy string, leagues.txt, then the bare id. */
export function leagueName(ctx: Ctx, leagueId: number): string {
  return text(ctx, `LeagueName_${leagueId}`)
    || text(ctx, `TrophyName_Abbr15_${leagueId}`)
    || ctx.leagues.get(leagueId)?.name.trim()
    || `League ${leagueId}`;
}
