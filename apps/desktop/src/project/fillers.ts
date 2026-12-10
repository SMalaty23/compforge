/**
 * Filler players in a project (Samer, 10 Dec 2026: "also let it so if the teamm doesnt have a enough five it filler
 * players"). His answers that day (CLAUDE.md §12): a filler's name is mixed from real players of the team's country and
 * his country is the team's; a squad is filled up to 27 players for a club and 26 for a national team; a club made before
 * gets fillers only on a button; a national team's fillers are kept among the free agents, a club's are not.
 *
 * The engine knows the names (`fillerNames`, `fillerName`) and where fillers stand (`layOverSquad`, `fillSquad`,
 * `nationalSquad`). This file gives them the project: the world database's lists as names to draw on, and the names
 * every filler of the project has already, so that no two share one. Nothing here knows React or the disk.
 */
import { fillerKey, fillerName, fillerNames, namesByNation, type NameParts, type PlayerName, type WorldData } from '@compforge/engine';
import { cached, type Ctx } from '../model/context.ts';
import { madeClubsOf, type ProjectState } from './design.ts';

/** The names of real players by nation, the game's and the world database's lists, kept with the context for each world. */
export function realNames(ctx: Ctx, world: WorldData | null): ReadonlyMap<number, readonly NameParts[]> {
  const kept = cached(ctx, 'fillers:names', () => new Map<WorldData | null, Map<number, NameParts[]>>());
  let names = kept.get(world);
  if (!names) {
    names = namesByNation(ctx.db, world);
    kept.set(world, names);
  }
  return names;
}

/** The names of every filler the project has, folded as `fillerKey` folds them. */
export function fillerNamesInUse(state: ProjectState): Set<string> {
  const out = new Set<string>();
  const add = (squad: unknown): void => {
    for (const p of Array.isArray(squad) ? squad : []) if (p?.filler === true && p.name) out.add(fillerKey(p.name));
  };
  for (const club of madeClubsOf(state)) add(club.spec.squad);
  for (const team of state.nationalTeams ?? []) add(team.spec.squad);
  return out;
}

/**
 * Hands out fillers' names for players of a nation, one for each player id, each one no other filler of the project
 * has (`used`, which it adds to).
 */
export function fillerNamer(ctx: Ctx, world: WorldData | null, nation: number, used: Set<string>): (playerId: number) => PlayerName {
  const names = fillerNames(ctx.db, nation, { world, byNation: realNames(ctx, world) });
  return (playerId) => {
    const name = fillerName(names, playerId, used);
    used.add(fillerKey(name));
    return name;
  };
}
