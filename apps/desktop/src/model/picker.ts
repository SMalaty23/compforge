/**
 * The career's competition picker and a competition of national teams (Samer, 9 Dec 2026, on
 * the archive "international menus": "Note it, build nothing").
 *
 * The archive holds two Live Editor scripts for FC 27 (build 0x6AD922D1) that rewrite the game's
 * code in memory so that the career's competition picker lists every national and confederation
 * tournament. By their own notes the game lists an international competition only under the
 * asset ids 999, 1991, 980 and 970, and a confederation qualifier only under 981 and only for a
 * UEFA manager. CompForge ships no script and writes no patch: it only says so on a competition
 * of national teams that the picker would not list. That the notes are right is the scripts'
 * author's reading of the game's code, not something CompForge has seen.
 */
import { resolvePath, setting, toInt } from '@compforge/engine';
import type { Ctx } from './context.ts';
import { teamInfo } from './teams.ts';

/** The asset ids under which the career's competition picker lists an international competition, by the scripts' notes. */
export const PICKER_INTERNATIONAL_IDS: readonly number[] = [999, 1991, 980, 970];

export interface PickerNote {
  /** National teams the competition names by `FillWithTeam`. */
  teams: number;
  /** Its `comp_type` is one of the international ones (INTERCUP, INTERQUAL). */
  international: boolean;
  assetId: number | null;
}

/**
 * Whether the career's picker would leave a competition out: one that takes national teams, or
 * is of an international type, under an asset id the picker does not list. Null otherwise.
 */
export function pickerNote(ctx: Ctx, path: string): PickerNote | null {
  const comp = resolvePath(ctx.model, path);
  if (comp === undefined) return null;
  const type = setting(ctx.model, comp, 'comp_type');
  const international = type === 'INTERCUP' || type === 'INTERQUAL';
  const teams = new Set<number>();
  for (const row of ctx.model.rows.tasks) {
    // comp_id, when, action, target, slot, team id, 0 (CLAUDE.md section 4.5)
    if (toInt(row[0]) !== comp || row[2] !== 'FillWithTeam') continue;
    const team = toInt(row[5]);
    if (teamInfo(ctx, team)?.national === true) teams.add(team);
  }
  if (teams.size === 0 && !international) return null;
  const asset = toInt(setting(ctx.model, comp, 'asset_id'));
  if (PICKER_INTERNATIONAL_IDS.includes(asset)) return null;
  return { teams: teams.size, international, assetId: Number.isNaN(asset) ? null : asset };
}
