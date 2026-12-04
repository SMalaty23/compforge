/**
 * The real world next to the game (CLAUDE.md section 9): what `data/world.db` holds, and
 * which club of the game each real club is. Pure: reading and writing the file itself is
 * in `store.ts`, which only Node can run (`@compforge/engine/node`).
 */
export * from './types.ts';
export { compareNames, editDistance, fold, nameForms, similarity, type NameForms, type NameKind, type NameScore } from './names.ts';
export { fcIndex, nationFor, type FcClub, type FcIndex, type FcNation } from './fc.ts';
export { countMatches, matchWorld, withMatches, type ClubResult, type MatchCounts, type MatchOptions, type MatchRun } from './match.ts';
