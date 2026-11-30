/**
 * Looking back into a season that was played: a table as it stood on a day. The screens use
 * it to step through the weeks; the season itself is always played to the end first.
 */
import type { Model } from '../model.ts';
import { rankTable, type Standing } from './standings.ts';
import { tableRulesOf } from './structure.ts';
import type { SimGroup, SimMatch } from './types.ts';

/**
 * The table of a group at the end of `day`: what its clubs brought along, plus `games` (the
 * group's own games) played by then. Once the group has played its last game this is its final
 * table. Null for a group that plays no table.
 *
 * Before the end, clubs that are level on every key the files give stay in the order they
 * were seated in; TEAMRATING, which a table almost never sorts by, is not applied.
 */
export function tableOn(model: Model, group: SimGroup, games: readonly SimMatch[], day: number): Standing[] | null {
  if (group.table === null) return null;
  if (group.lastDay === null || day >= group.lastDay) return group.table;
  const played = games.filter((m) => m.day !== null && m.day <= day).map((m) => ({ home: m.home, away: m.away, homeGoals: m.goals[0], awayGoals: m.goals[1] }));
  const start = group.start ? new Map(group.start.map((row) => [row.team, row])) : undefined;
  return rankTable(group.seats.filter((team): team is number => team !== null), played, tableRulesOf(model, group.id, () => null), start);
}

/** How many of a group's rounds have been played by the end of `day`, and how many there are. */
export function roundsOn(games: readonly SimMatch[], day: number): { played: number; total: number } {
  const all = new Set<number>();
  const done = new Set<number>();
  for (const m of games) {
    all.add(m.round);
    if (m.day !== null && m.day <= day) done.add(m.round);
  }
  return { played: done.size, total: all.size };
}
