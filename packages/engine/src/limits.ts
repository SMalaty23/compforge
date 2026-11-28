/**
 * Hard limits of the game (CLAUDE.md §12, limits.json). `null` means "not known yet".
 * The only confirmed one is 64 teams per league (activeteams.txt rows 0..63, Samer).
 * When testing finds another, put it in limits.json: the validator picks it up from there.
 */
export interface Limits {
  /** Enforced: a league group with more slots than this is an error. */
  maxTeamsPerLeague: number | null;
  /** Enforced when known: rows in compobj.txt. */
  maxCompobjRows: number | null;
  /** Enforced when known: stages directly under one competition. */
  maxStagesPerCompetition: number | null;
  /** Enforced when known: groups directly under one stage. */
  maxGroupsPerStage: number | null;
  /** Not enforced yet: it is not known what exactly the game counts. */
  maxCompetitions: number | null;
  /** Not enforced yet: lives on the database side (leagues.txt). */
  maxLeagues: number | null;
  /** Not enforced yet: lives on the database side (teams.txt). */
  maxTeams: number | null;
  /** FET splits LanguageStrings exports at this many lines per file (CLAUDE.md §4.9). */
  languageStringsRowsPerFile: number | null;
}

/** Must match limits.json at the repo root (a test checks that it does). */
export const DEFAULT_LIMITS: Readonly<Limits> = {
  maxTeamsPerLeague: 64,
  maxCompobjRows: null,
  maxStagesPerCompetition: null,
  maxGroupsPerStage: null,
  maxCompetitions: null,
  maxLeagues: null,
  maxTeams: null,
  languageStringsRowsPerFile: 65536,
};

/**
 * Read the limits.json shape: `{ "maxTeamsPerLeague": { "value": 64, "source": "..." }, ... }`.
 * Keys that are missing keep their default; keys this version does not know are ignored.
 */
export function parseLimits(json: unknown): Limits {
  const out: Limits = { ...DEFAULT_LIMITS };
  if (typeof json !== 'object' || json === null) return out;
  const record = json as Record<string, unknown>;
  for (const key of Object.keys(out) as (keyof Limits)[]) {
    const entry = record[key];
    if (typeof entry !== 'object' || entry === null || !('value' in entry)) continue;
    const value = (entry as { value: unknown }).value;
    if (value === null) out[key] = null;
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else throw new Error(`limits: "${key}" must be a number or null, got ${JSON.stringify(value)}`);
  }
  return out;
}
