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
 *     empty place (-1). They are read from the final order of the newest finished season:
 *     its table, or, for a season that was split, the championship group's places and then
 *     the relegation group's (Samer, 4 Dec 2026). A made club that takes the place of a club
 *     that has left the league (`lastOfMade`) has that club's place, a kept place too;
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
import { plural } from '../model/format.ts';
import { gameNation, groupsInWords, lastTable } from '../model/import.ts';
import { leagueName, teamName } from '../model/names.ts';
import { hasLastPlace, lastOfMade, withLastPlace } from './clubs.ts';
import { FIRST_ASSET_ID, freeNumber, keptAssetId, keptIdOf, seasonAt, seasonYear } from './defaults.ts';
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
  /**
   * Clubs of it that CompForge makes for another league of the project, by their ids in the world
   * database: they went up or down. They are neither put in nor flagged: an update moves them (M5d).
   */
  elsewhere: string[];
  /** The clubs that are left out, with why. */
  flagged: FlaggedClub[];
  /** The leagues the clubs that go in play in now, by name: each club leaves its league. */
  leaves: { league: string; clubs: number }[];
  /**
   * Last season's first places as initteams gets them: a team id, or -1 for a place whose
   * club is not in the game. `season` is null when the file has no final order to read.
   */
  lastSeason: { season: string | null; places: number[] };
  /**
   * Where each club the design makes finished last season, by its id in the world database:
   * its place in that final order, the place of the club it takes over from, or null when it
   * has neither (the like-club's place stays). `in` is the design of the league the place is in,
   * when that is another league of the project: the club came up or went down. Only clubs the
   * world database still has are listed.
   */
  madeLast: { club: string; place: number | null; in?: string }[];
  /** What the import takes without the source saying so, or leaves to the Builder. */
  notes: string[];
}

/** The design a competition of the world database already is in this project. */
export interface ImportedDesign {
  id: string;
  name: string;
  /** How many of its clubs were in the game when it was imported. */
  was: number;
  /** It is not as the world database has it today: bringing it up to date changes something. */
  changed: boolean;
  /** What that is, as sentences. Empty when nothing would change. */
  changes: string[];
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
  const existingOf = (changes: string[]): ImportedDesign | null =>
    (mine?.imported ? { id: mine.id, name: mine.name, was: mine.imported.teams.length, changed: changes.length > 0, changes } : null);
  const blocked = (code: ImportBlocker['code'], text: string, nationId?: number): ImportPlan => ({
    competition: comp.id, name: comp.name, existing: existingOf([]), draft: null,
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
  const kept = comp.tier === null ? null : keptIdOf(nation.nationId, { tier: comp.tier });
  const assetId = mine ? numberOf(mine)
    : (comp.tier === null ? null : keptAssetId(ctx, state, nation.nationId, { tier: comp.tier })) ?? freeNumber(ctx, state, FIRST_ASSET_ID);

  // Its clubs: in the game, made for this design, or flagged with why.
  const made = new Map((mine?.clubs ?? []).map((c) => [c.source, c.spec.teamId]));
  // A club CompForge makes for another league of the project is a club of the game wherever it is named.
  const madeElsewhere = new Map(state.designs.filter((d) => d !== mine).flatMap((d) => (d.clubs ?? []).map((c) => [c.source, c.spec.teamId] as const)));
  const inGame: number[] = [];
  const flagged: FlaggedClub[] = [];
  const elsewhere: string[] = [];
  let madeHere = 0;
  for (const club of clubs) {
    // A club that was made stays made, whatever is said about it afterwards: taking it out is done by hand.
    if (made.has(club.id)) {
      madeHere++;
      continue;
    }
    if (madeElsewhere.has(club.id)) {
      elsewhere.push(club.id);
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

  // Last season: the first places of the final order, a club of the game or an empty place.
  // A made club has its own place, or the place of the club that has left the league it takes over from.
  const table = lastTable(comp);
  const lastOf = lastOfMade(ctx, world, comp, mine?.clubs ?? [], { state, design: mine?.id });
  const places: number[] = Array.from({ length: Math.min(KEPT_PLACES, clubs.length) }, () => -1);
  for (const row of table?.rows ?? []) {
    const at = row.position - 1;
    if (!Number.isInteger(at) || at < 0 || at >= places.length || places[at] !== -1) continue;
    const club = byId.get(row.clubId);
    const own = club ? made.get(club.id) ?? madeElsewhere.get(club.id) ?? lastOf.takers.get(club.id) : undefined;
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
  // A season that ended in groups is read group after group; one whose tables give no one order is not read.
  const inGroups = table !== null && table.groups.length > 0
    ? `${table.season.label} ended in ${plural(table.groups.length, 'group')}, so its final order is read group after group: ${groupsInWords(table.groups)}.`
    : null;
  if (inGroups !== null) notes.push(inGroups);
  if (table === null && finished) {
    const names = finished.tables.map((t) => t.stage).filter((n) => n !== '');
    notes.push(`${finished.label} ended with ${finished.tables.length} tables (${names.join(', ')}), so there is no one order of places to read last season from.`);
  }
  notes.push('No place goes up or down: that takes a league above or below in the game that gives or takes as many clubs. It is set in the Builder.');

  // A made club's place of last season follows the same order: its own place, or the one it takes.
  const madeLast = (mine?.clubs ?? []).filter((c) => byId.has(c.source)).map((c) => {
    const lastIn = lastOf.in.get(c.source);
    return { club: c.source, place: lastOf.place.get(c.source) ?? null, ...(lastIn !== undefined ? { in: lastIn } : {}) };
  });

  const draft: ImportDraft = {
    parent: nation.path, country: nation.name, assetId, reserved: kept === assetId, level,
    teams: clubs.length, games: games ?? DEFAULT_GAMES, season: season.label, window: seasonAt(ctx, nation.path), yearReal: year,
    clubs: inGame, made: madeHere, elsewhere, flagged,
    leaves: [...leaving].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([league, n]) => ({ league: leagueName(ctx, league), clubs: n })),
    lastSeason: { season: table?.season.label ?? null, places },
    madeLast,
    notes,
  };

  // What bringing the design up to date would change, each as a sentence.
  const changes: string[] = [];
  if (mine?.imported && mine.kind === 'league') {
    const was = mine.imported;
    const now = inGame.length;
    if (was.teams.length !== now) {
      changes.push(`When it was imported ${was.teams.length} of its clubs ${was.teams.length === 1 ? 'was' : 'were'} in the game; now ${now} of ${clubs.length} ${now === 1 ? 'is' : 'are'}.`);
    } else if (!sameList(was.teams, inGame)) {
      changes.push('Its clubs of the game are not the same clubs as when it was imported.');
    } else if (!sameFlags(was.flagged, flagged)) {
      changes.push(flagged.length === 0
        ? 'No club of it is left out any more.'
        : `What is said about the clubs that are left out has changed: ${plural(flagged.length, 'club')} ${flagged.length === 1 ? 'is' : 'are'} flagged now.`);
    }
    if (was.season !== season.label) changes.push(`Its clubs were those of ${was.season}; the newest season in the file is ${season.label}.`);
    else if (was.clubs !== clubs.length) changes.push(`The file lists ${plural(clubs.length, 'club')} for it now, and listed ${was.clubs} when it was imported.`);

    const stale = (mine.clubs ?? []).filter((c) => madeLast.some((m) => m.club === c.source && !hasLastPlace(c, m.place, m.in))).length;
    const placesMoved = !sameList(mine.options.lastSeason ?? [], places);
    if (placesMoved) {
      const first = places.length === 1 ? 'its first place is' : `its first ${places.length} places are`;
      changes.push(table === null
        ? 'The file has no final order of last season to read today, so the places kept from last season start empty.'
        : `Last season (${table.season.label}): ${first} ${places.map((team) => (team === -1 ? 'an empty place' : teamName(ctx, team))).join(', ')}.`);
    }
    if (stale > 0) {
      changes.push(`${plural(stale, 'club')} that CompForge makes ${stale === 1 ? 'has' : 'have'} another place of last season in the file than in your project.`);
    }
    if ((placesMoved || stale > 0) && inGroups !== null) changes.push(inGroups);
  }
  return { competition: comp.id, name: comp.name, blocker: null, existing: existingOf(changes), draft };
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
 * A club that was made stays made, with its ids, players, names and rival; only its place
 * of last season follows the source.
 */
function refreshed(design: Design, draft: ImportDraft, imported: ImportedFrom): Design {
  if (design.kind !== 'league' || !design.imported) return design;
  const before = design.imported.teams;
  const gone = new Set(before.filter((t) => !draft.clubs.includes(t)));
  const kept = (design.league?.clubs ?? []).filter((t) => !gone.has(t));
  const clubs = [...kept, ...draft.clubs.filter((t) => !before.includes(t) && !kept.includes(t))];
  // The table follows the source's club count for as long as nobody has changed it.
  const teams = design.options.teams === design.imported.clubs ? draft.teams : design.options.teams;
  // A made club keeps its ids, its players and its names. Its place of last season follows the source.
  const last = new Map(draft.madeLast.map((m) => [m.club, m]));
  const made = design.clubs?.map((club) => {
    const now = last.get(club.source);
    return now && !hasLastPlace(club, now.place, now.in) ? withLastPlace(club, now.place, now.in) : club;
  });
  return {
    ...design,
    options: { ...design.options, teams, recordPlaces: Math.min(design.options.recordPlaces, teams), lastSeason: draft.lastSeason.places },
    league: { ...design.league, clubs },
    imported,
    ...(made ? { clubs: made } : {}),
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
