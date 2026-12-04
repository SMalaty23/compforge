/**
 * "Import a league" (CLAUDE.md section 9): a league of the world database becomes a league
 * design in the Builder, played in a league CompForge writes into FET's tables (section 4B).
 *
 * Only what is known goes in:
 *   - its clubs that are in the game (the matcher is sure, or Samer said so) are put into
 *     its league; every other club is flagged on the design, never invented. A club that
 *     is not in the game can then be made (`project/clubs.ts`): a made club is in its league
 *     and is not flagged;
 *   - last season's first places go to initteams, a club that is not in the game as an
 *     empty place (-1);
 *   - no place goes up or down: that takes a league above or below in the game that gives
 *     or takes as many clubs, and it is set in the Builder.
 *
 * Pure: the world arrives as data and the game is the context every screen reads. Nothing
 * here decides which club is which.
 */
import {
  DEFAULT_LIMITS, latestSeason, mappedTeam, NO_ZONES,
  type Limits, type SeasonWindow, type WorldClub, type WorldData,
} from '@compforge/engine';
import { cached, type Ctx } from '../model/context.ts';
import { gameNation, lastTable } from '../model/import.ts';
import { leagueName } from '../model/names.ts';
import { FIRST_ASSET_ID, freeNumber, RESERVED_ASSET_IDS, seasonAt, seasonYear, usedNumbers } from './defaults.ts';
import { nextDesignId, numberOf, updateDesign, type Design, type FlaggedClub, type ImportedFrom, type ProjectState } from './design.ts';
import { leagueIdOf, leagueLines } from './league.ts';

/** Final places a new league keeps for next season: what a league made in the Builder starts with. */
const KEPT_PLACES = 4;
/** Times each pair of clubs meets when the source does not say. */
const DEFAULT_GAMES = 2;

export interface ImportBlocker {
  code: 'kind' | 'women' | 'nation-missing' | 'nation-unbuilt' | 'clubs' | 'too-many' | 'tier-taken';
  text: string;
  /** `nation-unbuilt`: the nation to build on the World screen first. */
  nationId?: number;
}

/** What importing makes. Nothing in it is a guess about a club. */
export interface ImportDraft {
  /** Path of the country it goes under (`CAF/EGYP`), and the country's name. */
  parent: string;
  country: string;
  assetId: number;
  /** The asset id is one that is kept for this league (CLAUDE.md section 4.9). */
  reserved: boolean;
  /** Its tier inside the country. */
  level: number;
  /** Places in its table: the clubs the source lists for the season. */
  teams: number;
  /** Times each pair of clubs meets. */
  games: number;
  /** The season its clubs are of ("2026/27"). */
  season: string;
  window: SeasonWindow;
  yearReal: number;
  /** Team ids of the clubs that go in, in the source's order. */
  clubs: number[];
  /** Clubs of it that CompForge makes for the design it already is (CLAUDE.md section 4B). They are in its league too. */
  made: number;
  /** The clubs that are left out, with why. */
  flagged: FlaggedClub[];
  /** The leagues the clubs that go in play in now, by name: each club leaves its league. */
  leaves: { league: string; clubs: number }[];
  /**
   * Last season's first places as initteams gets them: a team id, or -1 for a place whose
   * club is not in the game. `season` is null when the file has no final table to read.
   */
  lastSeason: { season: string | null; places: number[] };
  /** What the import takes without the source saying so, or leaves to the Builder. */
  notes: string[];
}

/** The design a competition of the world database already is in this project. */
export interface ImportedDesign {
  id: string;
  name: string;
  /** How many of its clubs were in the game when it was imported. */
  was: number;
  /** The world database says something else about its clubs today than when it was imported. */
  changed: boolean;
}

export interface ImportPlan {
  /** The competition's id in the world database, and its name there. */
  competition: string;
  name: string;
  /** Why it cannot be imported, or null. */
  blocker: ImportBlocker | null;
  existing: ImportedDesign | null;
  /** Null when it cannot be imported. */
  draft: ImportDraft | null;
}

/** team id -> the league it plays in now. */
function homes(ctx: Ctx): Map<number, number> {
  return cached(ctx, 'import:homes', () => {
    const out = new Map<number, number>();
    for (const [league, links] of ctx.links) for (const link of links) out.set(link.teamId, league);
    return out;
  });
}

const sameList = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
/** The same clubs flagged for the same reasons, in whatever order. */
const sameFlags = (a: readonly FlaggedClub[], b: readonly FlaggedClub[]): boolean =>
  a.length === b.length && a.every((v) => b.some((w) => w.id === v.id && w.why === v.why));

/**
 * What importing a competition of the world database would make, or why it cannot be
 * imported. Null when the world database has no such competition. `ctx` is the working
 * data: the game with the project in it.
 */
export function planImport(
  ctx: Ctx, state: ProjectState, world: WorldData, competitionId: string, limits: Readonly<Limits> = DEFAULT_LIMITS,
): ImportPlan | null {
  const comp = world.competitions.find((c) => c.id === competitionId);
  if (!comp) return null;
  const mine = state.designs.find((d) => d.imported?.competition === comp.id);
  const existingOf = (changed: boolean): ImportedDesign | null =>
    (mine?.imported ? { id: mine.id, name: mine.name, was: mine.imported.teams.length, changed } : null);
  const blocked = (code: ImportBlocker['code'], text: string, nationId?: number): ImportPlan => ({
    competition: comp.id, name: comp.name, existing: existingOf(false), draft: null,
    blocker: { code, text, ...(nationId === undefined ? {} : { nationId }) },
  });

  if (comp.kind !== 'league') return blocked('kind', 'Only a league can be imported. Anything else is put together in the Builder.');
  if (comp.women) return blocked('women', "A women's league cannot be imported yet: the league CompForge writes is a men's league.");
  const country = world.countries.find((c) => c.id === comp.countryId);
  const nation = country ? gameNation(ctx, country) : ({ state: 'missing' } as const);
  if (nation.state === 'missing') {
    return blocked('nation-missing', country
      ? `The game's database has no nation for ${country.name}, so there is nowhere to put it.`
      : 'The file does not say which country it is played in.');
  }
  if (nation.state === 'database') {
    return blocked('nation-unbuilt', `${nation.name} is not in compdata yet. Build it on the World screen first: the league goes under it.`, nation.nationId);
  }

  const season = latestSeason(comp);
  const byId = new Map(world.clubs.map((c) => [c.id, c]));
  const clubs = (season?.clubs ?? []).map((id) => byId.get(id)).filter((c): c is WorldClub => c !== undefined);
  if (!season || clubs.length < 2) {
    return blocked('clubs', clubs.length === 1 ? 'The file lists 1 club for it, and a league needs at least 2.' : 'The file lists no clubs for it.');
  }
  const limit = limits.maxTeamsPerLeague;
  if (limit !== null && clubs.length > limit) return blocked('too-many', `It has ${clubs.length} clubs, and a league of the game holds ${limit} at most.`);

  const level = comp.tier ?? 1;
  const ownLeague = mine ? leagueIdOf(mine) : null;
  const there = leagueLines(ctx.db).find((l) => l.country === nation.nationId && !l.women && !l.international && l.level === level && l.id !== ownLeague);
  if (there) {
    return blocked('tier-taken',
      `${nation.name} already has a league at tier ${level} in the game: ${leagueName(ctx, there.id)} (league ${there.id}). `
      + 'CompForge adds leagues; changing the clubs of one that is already there is not built yet.'
      + (comp.tier === null ? ' The source does not say which tier this one is, so 1 was taken.' : ''));
  }

  // Its number: the design's own, the one kept for this league, or the next free one.
  const kept = comp.tier === null ? undefined : RESERVED_ASSET_IDS.find((r) => r.nationId === nation.nationId && r.tier === comp.tier);
  const assetId = mine ? numberOf(mine) : kept && !usedNumbers(ctx, state).has(kept.assetId) ? kept.assetId : freeNumber(ctx, state, FIRST_ASSET_ID);

  // Its clubs: in the game, made for this design, or flagged with why.
  const made = new Map((mine?.clubs ?? []).map((c) => [c.source, c.spec.teamId]));
  const inGame: number[] = [];
  const flagged: FlaggedClub[] = [];
  let madeHere = 0;
  for (const club of clubs) {
    // A club that was made stays made, whatever is said about it afterwards: taking it out is done by hand.
    if (made.has(club.id)) {
      madeHere++;
      continue;
    }
    const team = mappedTeam(club);
    if (team !== null && ctx.teams.has(team)) {
      if (inGame.includes(team)) flagged.push({ id: club.id, name: club.name, why: 'taken' });
      else inGame.push(team);
      continue;
    }
    const status = club.match?.status;
    flagged.push({ id: club.id, name: club.name, why: status === 'none' || status === 'rejected' ? 'missing' : 'review' });
  }

  const home = homes(ctx);
  const leaving = new Map<number, number>();
  for (const team of inGame) {
    const league = home.get(team);
    if (league !== undefined && league !== ownLeague) leaving.set(league, (leaving.get(league) ?? 0) + 1);
  }

  // Last season: the first places of the final table, a club of the game or an empty place.
  const table = lastTable(comp);
  const places: number[] = Array.from({ length: Math.min(KEPT_PLACES, clubs.length) }, () => -1);
  for (const row of table?.rows ?? []) {
    const at = row.position - 1;
    if (!Number.isInteger(at) || at < 0 || at >= places.length || places[at] !== -1) continue;
    const club = byId.get(row.clubId);
    const own = club ? made.get(club.id) : undefined;
    const team = own ?? (club ? mappedTeam(club) : null);
    if (team !== null && (own !== undefined || ctx.teams.has(team)) && !places.includes(team)) places[at] = team;
  }

  const said = season.format?.games;
  const games = typeof said === 'number' && Number.isInteger(said) && said >= 1 && said <= 4 ? said : null;
  const year = seasonYear(ctx);
  const finished = comp.seasons.find((s) => s.finished && s.tables.some((t) => t.rows.length > 0));
  const notes: string[] = [];
  if (comp.tier === null) notes.push('The source does not say which tier it is, so level 1 is used.');
  if (games === null) notes.push('The source does not say how often the clubs meet, so twice is used.');
  if (season.season !== year) notes.push(`Its clubs are those of ${season.label}, the newest season in the file. The game's season starts in ${year}.`);
  if (table === null && finished) {
    const names = finished.tables.map((t) => t.stage).filter((n) => n !== '');
    notes.push(`${finished.label} ended with ${finished.tables.length} tables (${names.join(', ')}), so there is no one order of places to read last season from.`);
  }
  notes.push('No place goes up or down: that takes a league above or below in the game that gives or takes as many clubs. It is set in the Builder.');

  const draft: ImportDraft = {
    parent: nation.path, country: nation.name, assetId, reserved: kept?.assetId === assetId, level,
    teams: clubs.length, games: games ?? DEFAULT_GAMES, season: season.label, window: seasonAt(ctx, nation.path), yearReal: year,
    clubs: inGame, made: madeHere, flagged,
    leaves: [...leaving].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([league, n]) => ({ league: leagueName(ctx, league), clubs: n })),
    lastSeason: { season: table?.season.label ?? null, places },
    notes,
  };

  let changed = false;
  if (mine?.imported && mine.kind === 'league') {
    const was = mine.imported;
    changed = !sameList(was.teams, inGame) || !sameFlags(was.flagged, flagged) || was.season !== season.label || was.clubs !== clubs.length
      || !sameList(mine.options.lastSeason ?? [], places);
  }
  return { competition: comp.id, name: comp.name, blocker: null, existing: existingOf(changed), draft };
}

function importedFrom(world: WorldData, plan: ImportPlan, draft: ImportDraft): ImportedFrom {
  const comp = world.competitions.find((c) => c.id === plan.competition);
  return {
    competition: plan.competition, country: comp?.countryId ?? '', source: comp?.source ?? '', season: draft.season, clubs: draft.teams,
    teams: draft.clubs, flagged: draft.flagged, lastSeason: draft.lastSeason.season,
  };
}

/**
 * A design that was imported earlier, with what the world database says today. What was
 * changed in the Builder since stays: a club that was put in by hand, the format, the name.
 */
function refreshed(design: Design, draft: ImportDraft, imported: ImportedFrom): Design {
  if (design.kind !== 'league' || !design.imported) return design;
  const before = design.imported.teams;
  const gone = new Set(before.filter((t) => !draft.clubs.includes(t)));
  const kept = (design.league?.clubs ?? []).filter((t) => !gone.has(t));
  const clubs = [...kept, ...draft.clubs.filter((t) => !before.includes(t) && !kept.includes(t))];
  // The table follows the source's club count for as long as nobody has changed it.
  const teams = design.options.teams === design.imported.clubs ? draft.teams : design.options.teams;
  return {
    ...design,
    options: { ...design.options, teams, recordPlaces: Math.min(design.options.recordPlaces, teams), lastSeason: draft.lastSeason.places },
    league: { ...design.league, clubs },
    imported,
  };
}

/**
 * Carry a plan out: a new league design at the end of the project, or, for a competition
 * that is already in it, that design brought up to date. Null when the plan cannot be
 * carried out.
 */
export function applyImport(state: ProjectState, world: WorldData, plan: ImportPlan): { state: ProjectState; id: string } | null {
  const { draft } = plan;
  if (plan.blocker !== null || draft === null) return null;
  const imported = importedFrom(world, plan, draft);
  if (plan.existing) {
    const { id } = plan.existing;
    return { id, state: updateDesign(state, id, (d) => refreshed(d, draft, imported)) };
  }
  const design: Design = {
    id: nextDesignId(state), kind: 'league', parent: draft.parent, name: plan.name,
    options: {
      assetId: draft.assetId, teams: draft.teams, games: draft.games, zones: NO_ZONES,
      recordPlaces: draft.lastSeason.places.length, season: draft.window, yearReal: draft.yearReal, lastSeason: draft.lastSeason.places,
    },
    // The league it is played in is its own: CompForge writes it, with the clubs that are in the game.
    league: { level: draft.level, clubs: draft.clubs },
    imported,
  };
  return { id: design.id, state: { ...state, designs: [...state.designs, design] } };
}
