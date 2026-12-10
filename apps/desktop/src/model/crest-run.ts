/**
 * The button on the Kits screen that puts every team's crest from Wikipedia in (Samer, 10 Dec 2026: "make sure that
 * there is a button that uses every team['s] crest.png available ... instead of me having to click"). It does for every
 * team of the project what his click on "Use it as its crest" does for one: the crest the scraper read from the team's
 * Wikipedia page goes into its folder of the kit library as crest.png, with its white cleared where it sits on white.
 * His answers of that day:
 *
 *   - a team whose folder has a crest.png of another picture is passed over and listed, with one more button that
 *     replaces all of them on a second click ("One more button");
 *   - a badge whose white was cleared and that the kit maker says to look at is passed over, its cleared picture shown
 *     beside the others', with one button that puts them in on a second click ("Show them, one button");
 *   - every kit that names no crest, of every team whose folder has a crest.png once the run is done, gets it
 *     ("Yes, those kits too"; `crestOnKits` in project/kits.ts).
 *
 * What is Claude's: that every team the world database has a crest picture of is asked, whatever its folder holds, so
 * that each is listed where it stands; that one team is asked after the other; the groups of the summary and their words.
 *
 * Pure: the app runs it (App.tsx) and the Kits screen shows it (ui/Kits.tsx).
 */
import type { WorldClubCrest } from '@compforge/engine';
import type { CrestAllow, CrestPut } from '../workspace/kits.ts';

/** What came of one team, or that it is still to be asked (`waiting`). */
export type CrestOutcome =
  | 'waiting'
  /** Its crest went in as crest.png now. */
  | 'in'
  /** Its crest.png was this very picture already. */
  | 'same'
  /** Its folder has a crest.png of another picture: it waits for "Replace these". */
  | 'other'
  /** Its white was cleared, and the kit maker says to look at it: it waits for "Put these in too". */
  | 'look'
  /** The kit maker would refuse it. */
  | 'refused'
  /** Its Wikipedia page gave no crest, or the picture could not be had. */
  | 'none'
  /** Nobody has read its crest from Wikipedia yet. */
  | 'unread'
  /** The world database does not have the team. */
  | 'unknown'
  /** The call failed. */
  | 'failed';

/** A team the project makes, as the run sees it. */
export interface CrestTeam {
  /** Its design, or the Kits screen's design of national teams; and its id in the world database. */
  design: string;
  source: string;
  teamId: number;
  name: string;
}

export interface CrestRunTeam extends CrestTeam {
  outcome: CrestOutcome;
  /** Why it was passed over, in the words of whoever said so; or what failed. */
  why: string | null;
  /** Its country by its code (`EG`), as the world database has it: the crests of a country's clubs are read together. */
  country: string | null;
  /** True for a national team: its badge is read with its team's article. */
  national: boolean;
  /** It went in with its white cleared. */
  cleared?: boolean;
  /** It went in place of another crest.png. */
  replaced?: boolean;
  /** A crest to look at: what the kit maker says, and the cleared picture as an address an `<img>` can show. */
  warnings?: string[];
  picture?: string;
  /** What Samer has said yes to for it so far: a later batch passes it on. */
  allow: CrestAllow;
}

/** What is asked: every team, the teams whose folder has another crest.png ("Replace these"), the crests to look at ("Put these in too"). */
export type CrestBatch = 'all' | 'replace' | 'look';

export interface CrestRun {
  step: 'running' | 'done';
  batch: CrestBatch;
  /** How many teams this batch asks, how many have answered, and the one it asks now. */
  asked: number;
  answered: number;
  current: string | null;
  /** Every team the project makes, each with what came of it last. */
  teams: CrestRunTeam[];
  /** What the run did to kits once its crests were in: kits that named no crest and name their team's crest.png now. Null while it runs. */
  kits: { kits: number; teams: number } | null;
  /** Why the run could not be finished (the kit library could not be read again), or null. */
  error: string | null;
  /** When it started and ended, as ISO times. */
  started: string;
  ended: string | null;
}

const NOTHING: CrestAllow = { replace: false, look: false };

/**
 * Every team the project makes with what is known of its crest before anything is asked: the ones the world database has
 * a picture of are `waiting`; the others say why not. `national` says which teams are national teams.
 */
export function crestTeams(teams: readonly CrestTeam[], crests: ReadonlyMap<string, WorldClubCrest>, national: (team: CrestTeam) => boolean): CrestRunTeam[] {
  return teams.map((team): CrestRunTeam => {
    const entry = crests.get(team.source);
    const base = { design: team.design, source: team.source, teamId: team.teamId, name: team.name, country: entry?.country ?? null, national: national(team), allow: NOTHING };
    if (entry === undefined) {
      // A national team made while the world database had no article of it is kept under its team id (project/national.ts).
      const why = base.national && team.source.startsWith('team:')
        ? 'made before its team was read from Wikipedia, so no badge is tied to it; a crest.png of your own goes in on its tile'
        : 'the world database does not have it';
      return { ...base, outcome: 'unknown', why };
    }
    const crest = entry.crest;
    if (crest === null) return { ...base, outcome: 'unread', why: 'no crest has been read for it from Wikipedia yet' };
    if (crest.file === null) return { ...base, outcome: 'none', why: crest.note ?? 'its Wikipedia page gave none' };
    // A picture with a see-through background that the kit maker would refuse all the same; one with none is cleared first, which the dev server asks it about.
    if (crest.seeThrough === true && crest.note !== null) return { ...base, outcome: 'refused', why: crest.note };
    return { ...base, outcome: 'waiting', why: null };
  });
}

/**
 * A batch to run. `all` starts again from every team (`teams`, made by `crestTeams`). `replace` asks again the teams whose
 * folder has another crest.png, with Samer's yes to replacing it; `look` the crests to look at, with his yes to putting
 * them in. A later batch keeps what he said yes to before for a team.
 */
export function startBatch(run: CrestRun | null, batch: CrestBatch, teams: readonly CrestRunTeam[], now: Date): CrestRun {
  const list = batch === 'all' || run === null
    ? teams.map((t) => ({ ...t }))
    : run.teams.map((t): CrestRunTeam => {
      if (batch === 'replace' && t.outcome === 'other') return { ...t, outcome: 'waiting', why: null, allow: { ...t.allow, replace: true } };
      if (batch === 'look' && t.outcome === 'look') return { ...t, outcome: 'waiting', why: null, allow: { ...t.allow, look: true } };
      return t;
    });
  return {
    step: 'running', batch, asked: list.filter((t) => t.outcome === 'waiting').length, answered: 0, current: null,
    teams: list, kits: null, error: null, started: now.toISOString(), ended: null,
  };
}

/** What one team's answer comes to: the dev server's word, or why the call failed. */
export function answered(team: CrestRunTeam, put: CrestPut | { failed: string }): CrestRunTeam {
  const { cleared: _c, replaced: _r, warnings: _w, picture: _p, ...rest } = team;
  if ('failed' in put) return { ...rest, outcome: 'failed', why: put.failed };
  switch (put.outcome) {
    case 'in':
      return { ...rest, outcome: 'in', why: null, cleared: put.cleared, replaced: put.replaced };
    case 'same':
      return { ...rest, outcome: 'same', why: null };
    case 'other':
      return { ...rest, outcome: 'other', why: `${put.place} is another picture` };
    case 'look':
      return { ...rest, outcome: 'look', why: null, warnings: put.warnings, picture: `data:image/png;base64,${put.picture}` };
    case 'refused':
      return { ...rest, outcome: 'refused', why: put.why };
    case 'none':
      return { ...rest, outcome: 'none', why: put.why };
  }
}

/** The run with one team's answer in it, by its team id. */
export function withAnswer(run: CrestRun, teamId: number, put: CrestPut | { failed: string }): CrestRun {
  return {
    ...run,
    answered: run.answered + 1,
    teams: run.teams.map((t) => (t.teamId === teamId && t.outcome === 'waiting' ? answered(t, put) : t)),
  };
}

/** The groups of the summary, in the order it lists them. */
export const CREST_GROUPS: readonly Exclude<CrestOutcome, 'waiting'>[] = ['in', 'look', 'other', 'failed', 'refused', 'unread', 'none', 'unknown', 'same'];

/** The teams of each group, in the order of the project. A group with none is left out. */
export function crestGroups(run: CrestRun): { outcome: Exclude<CrestOutcome, 'waiting'>; teams: CrestRunTeam[] }[] {
  return CREST_GROUPS.map((outcome) => ({ outcome, teams: run.teams.filter((t) => t.outcome === outcome) })).filter((g) => g.teams.length > 0);
}

/**
 * The teams the button would put a crest in for now: the world database has a picture of their crest, and their folder
 * has no crest.png yet. A team the last run found the kit maker refuses, or that waits to be looked at, is not counted:
 * the button would pass it over again.
 */
export function crestsToPut(teams: readonly CrestRunTeam[], hasCrestPng: (teamId: number) => boolean, last: CrestRun | null = null): number {
  const passed = new Set((last?.step === 'done' ? last.teams : []).filter((t) => t.outcome === 'refused' || t.outcome === 'look').map((t) => t.teamId));
  return teams.filter((t) => t.outcome === 'waiting' && !hasCrestPng(t.teamId) && !passed.has(t.teamId)).length;
}

/** The teams of a group by why they were passed over, in the order they come: one line for each reason. */
export function byWhy(teams: readonly CrestRunTeam[]): { why: string; teams: CrestRunTeam[] }[] {
  const out: { why: string; teams: CrestRunTeam[] }[] = [];
  for (const team of teams) {
    const why = team.why ?? '';
    const same = out.find((g) => g.why === why);
    if (same) same.teams.push(team);
    else out.push({ why, teams: [team] });
  }
  return out;
}
