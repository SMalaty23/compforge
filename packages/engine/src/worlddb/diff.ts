/**
 * What changed in the real world between two readings of it (SMART.md section 3, the sync
 * engine; CLAUDE.md section 9). Two worlds go in, as two snapshots of world.db have them, and
 * a list of changes comes out, one for each thing that is different.
 *
 * Pure, and about the real world only: nothing here knows what a project made of it. Which
 * club of the game a real club is, and which nation a country is, are decisions on the game's
 * side and are not compared.
 *
 * The kinds follow the paper's table of change types (its section 3.2), in its order. What the
 * table has and no source brings yet is in `NOT_READ_YET`. Four kinds are not in the table
 * and are here because a reading can change them: a league the source has now and had not
 * before, a season that has started, a club's squad list, and the year a club was founded.
 *
 * What is compared, and what is not:
 *   - Only leagues, by their newest season: who is in which league, and how many clubs it has.
 *   - A club's names, its colours, its kit maker and sponsor, the year it was founded, its
 *     squad list.
 *   - Not a club's ground, city or capacity: nothing CompForge writes is made from them.
 *   - Not a table that is still being played: a season's table counts when it is final.
 */
import { finalOrder, lastFinishedSeason, latestSeason, type WorldClub, type WorldCompetition, type WorldData, type WorldPlayer } from './types.ts';

/** A club as a change names it. */
export interface ChangedClub {
  id: string;
  /** The name it has in the newer reading (in the older one, for a club that is gone). */
  name: string;
}

/** A league as a change names it. */
export interface ChangedLeague {
  id: string;
  name: string;
  /** 1 is the top flight. */
  tier: number | null;
  countryId: string | null;
  women: boolean;
}

/** A value before and after. */
export type Was<T> = { before: T; after: T };

export type WorldChange =
  /** A club is in another league than before, and the source has both leagues. */
  | { kind: 'moved'; key: string; club: ChangedClub; from: ChangedLeague; to: ChangedLeague; direction: 'promoted' | 'relegated' | 'moved' }
  /** A league's newest season has another number of clubs. */
  | { kind: 'size'; key: string; league: ChangedLeague; before: number; after: number }
  /**
   * A club is in a league and was in none the source has. `known` says the source had the club
   * before (it came from a league that is not read); otherwise the club is new to the source.
   */
  | { kind: 'joined'; key: string; club: ChangedClub; to: ChangedLeague; known: boolean }
  /** A club goes by another name, short name or full name. */
  | { kind: 'renamed'; key: string; club: ChangedClub; name?: Was<string>; shortName?: Was<string | null>; officialName?: Was<string | null> }
  /** A league has a final table it had not, or another one: the order a finished season ended in. */
  | { kind: 'final-table'; key: string; league: ChangedLeague; season: number; label: string; order: string[]; was: { season: number; label: string } | null }
  /** A club's colours, kit maker or shirt sponsor are different. */
  | { kind: 'kit'; key: string; club: ChangedClub; colors?: Was<string[]>; kitMaker?: Was<string | null>; sponsor?: Was<string | null> }
  /** A club was in a league and is in none the source has now. `gone` says the source no longer has the club at all. */
  | { kind: 'left'; key: string; club: ChangedClub; from: ChangedLeague; gone: boolean }
  /** The source has a league it had not before. */
  | { kind: 'league'; key: string; league: ChangedLeague; clubs: number }
  /** Another season of a league is the newest one. */
  | { kind: 'season'; key: string; league: ChangedLeague; before: { season: number; label: string }; after: { season: number; label: string } }
  /** A club's squad list is different: who is new on it, who is off it, and how many of the others have another number, position or country. */
  | { kind: 'squad'; key: string; club: ChangedClub; joined: string[]; left: string[]; changed: number }
  /** The year a club was founded is different. */
  | { kind: 'founded'; key: string; club: ChangedClub; before: number | null; after: number | null };

export type WorldChangeKind = WorldChange['kind'];

/** The kinds in the order a list shows them: the paper's table first, in its order, then the four that are not in it. */
export const WORLD_CHANGE_ORDER: readonly WorldChangeKind[] = ['moved', 'size', 'joined', 'renamed', 'final-table', 'kit', 'left', 'league', 'season', 'squad', 'founded'];

/** A heading for each kind, in the paper's words where it has them. */
export const WORLD_CHANGE_TITLE: Record<WorldChangeKind, string> = {
  moved: 'Club promoted / relegated',
  size: 'League size changed',
  joined: 'New club appears',
  renamed: 'Club renamed / new short name',
  'final-table': 'New season final tables',
  kit: 'Kit / sponsor / kit-maker change',
  left: 'Club removed / dissolved',
  league: 'New league in the source',
  season: 'New season',
  squad: 'Squad list changed',
  founded: 'Founding year changed',
};

/** The change types of the paper's table that no reading can show yet, each with why. */
export const NOT_READ_YET: readonly { title: string; why: string }[] = [
  { title: 'Cup winners / continental winners', why: 'the scraper reads leagues only: no cup is in the world database yet' },
  { title: 'Crest changed', why: 'crests are read on their own ("Read the crests", on the Kits screen or on a country of this screen), and two readings are not compared for them yet' },
  { title: 'National-team entrants', why: 'no list of qualified national teams is read' },
];

const leagueOf = (c: WorldCompetition): ChangedLeague => ({ id: c.id, name: c.name, tier: c.tier, countryId: c.countryId, women: c.women });
const clubOf = (c: Pick<WorldClub, 'id' | 'name'>): ChangedClub => ({ id: c.id, name: c.name });

const same = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The league each club plays in: the league whose newest season lists it. Of two, the higher one. */
function leagueByClub(world: WorldData): Map<string, WorldCompetition> {
  const leagues = world.competitions.filter((c) => c.kind === 'league').sort((a, b) => (a.tier ?? 99) - (b.tier ?? 99) || a.id.localeCompare(b.id));
  const out = new Map<string, WorldCompetition>();
  for (const league of leagues) {
    for (const club of latestSeason(league)?.clubs ?? []) if (!out.has(club)) out.set(club, league);
  }
  return out;
}

function direction(from: ChangedLeague, to: ChangedLeague): 'promoted' | 'relegated' | 'moved' {
  if (from.tier === null || to.tier === null || from.tier === to.tier) return 'moved';
  return to.tier < from.tier ? 'promoted' : 'relegated';
}

/** A player as a squad list knows him: by his id at the source when it has one, else by his name. */
const playerKey = (p: WorldPlayer): string => p.sourceId ?? `name:${p.name}`;

function squadChange(before: readonly WorldPlayer[], after: readonly WorldPlayer[]): { joined: string[]; left: string[]; changed: number } | null {
  const was = new Map(before.map((p) => [playerKey(p), p]));
  const now = new Map(after.map((p) => [playerKey(p), p]));
  const joined = after.filter((p) => !was.has(playerKey(p))).map((p) => p.name);
  const left = before.filter((p) => !now.has(playerKey(p))).map((p) => p.name);
  let changed = 0;
  for (const [key, p] of now) {
    const old = was.get(key);
    if (old !== undefined && (old.name !== p.name || old.number !== p.number || old.position !== p.position || old.nation !== p.nation)) changed++;
  }
  return joined.length + left.length + changed === 0 ? null : { joined, left, changed };
}

/**
 * What is different in `after`, a later reading of the world, from `before`. The changes come
 * kind by kind in `WORLD_CHANGE_ORDER`, and inside a kind league by league from the top down
 * and club by club by name. Two readings that say the same give an empty list.
 */
export function diffWorld(before: WorldData, after: WorldData): WorldChange[] {
  const out: WorldChange[] = [];
  const clubBefore = new Map(before.clubs.map((c) => [c.id, c]));
  const clubAfter = new Map(after.clubs.map((c) => [c.id, c]));
  const compBefore = new Map(before.competitions.map((c) => [c.id, c]));
  const leagueWas = leagueByClub(before);
  const leagueNow = leagueByClub(after);
  const nameOf = (id: string): ChangedClub => clubOf(clubAfter.get(id) ?? clubBefore.get(id) ?? { id, name: id });

  // -- who plays where ---------------------------------------------------------------
  for (const [id, league] of leagueNow) {
    const was = leagueWas.get(id);
    const to = leagueOf(league);
    if (was === undefined) {
      // The clubs of a league the source did not have are that league's own news, not each a new club.
      if (compBefore.has(league.id)) out.push({ kind: 'joined', key: `joined:${id}`, club: nameOf(id), to, known: clubBefore.has(id) });
    } else if (was.id !== league.id) {
      const from = leagueOf(was);
      out.push({ kind: 'moved', key: `moved:${id}`, club: nameOf(id), from, to, direction: direction(from, to) });
    }
  }
  for (const [id, league] of leagueWas) {
    if (!leagueNow.has(id)) out.push({ kind: 'left', key: `left:${id}`, club: nameOf(id), from: leagueOf(league), gone: !clubAfter.has(id) });
  }

  // -- the leagues themselves ----------------------------------------------------------
  for (const league of after.competitions) {
    if (league.kind !== 'league') continue;
    const ref = leagueOf(league);
    const was = compBefore.get(league.id);
    const now = latestSeason(league);
    if (was === undefined) {
      out.push({ kind: 'league', key: `league:${league.id}`, league: ref, clubs: now?.clubs.length ?? 0 });
    } else {
      const then = latestSeason(was);
      if (then !== undefined && now !== undefined) {
        if (then.season !== now.season) {
          out.push({ kind: 'season', key: `season:${league.id}`, league: ref, before: { season: then.season, label: then.label }, after: { season: now.season, label: now.label } });
        }
        if (then.clubs.length !== now.clubs.length) out.push({ kind: 'size', key: `size:${league.id}`, league: ref, before: then.clubs.length, after: now.clubs.length });
      }
    }
    const last = lastFinishedSeason(league);
    const order = last === undefined ? null : finalOrder(last);
    if (last !== undefined && order !== null) {
      const lastWas = was === undefined ? undefined : lastFinishedSeason(was);
      const orderWas = lastWas === undefined ? null : finalOrder(lastWas);
      const ids = order.rows.map((r) => r.clubId);
      if (lastWas === undefined || orderWas === null || lastWas.season !== last.season || !same(orderWas.rows.map((r) => r.clubId), ids)) {
        out.push({
          kind: 'final-table', key: `final-table:${league.id}`, league: ref, season: last.season, label: last.label, order: ids,
          was: lastWas === undefined || orderWas === null ? null : { season: lastWas.season, label: lastWas.label },
        });
      }
    }
  }

  // -- the clubs themselves ------------------------------------------------------------
  for (const club of after.clubs) {
    const was = clubBefore.get(club.id);
    if (was === undefined) continue;
    const ref = clubOf(club);
    if (was.name !== club.name || was.shortName !== club.shortName || was.officialName !== club.officialName) {
      out.push({
        kind: 'renamed', key: `renamed:${club.id}`, club: ref,
        ...(was.name !== club.name ? { name: { before: was.name, after: club.name } } : {}),
        ...(was.shortName !== club.shortName ? { shortName: { before: was.shortName, after: club.shortName } } : {}),
        ...(was.officialName !== club.officialName ? { officialName: { before: was.officialName, after: club.officialName } } : {}),
      });
    }
    if (!same(was.colors, club.colors) || was.kitMaker !== club.kitMaker || was.sponsor !== club.sponsor) {
      out.push({
        kind: 'kit', key: `kit:${club.id}`, club: ref,
        ...(!same(was.colors, club.colors) ? { colors: { before: was.colors, after: club.colors } } : {}),
        ...(was.kitMaker !== club.kitMaker ? { kitMaker: { before: was.kitMaker, after: club.kitMaker } } : {}),
        ...(was.sponsor !== club.sponsor ? { sponsor: { before: was.sponsor, after: club.sponsor } } : {}),
      });
    }
    const squad = squadChange(was.squad, club.squad);
    if (squad !== null) out.push({ kind: 'squad', key: `squad:${club.id}`, club: ref, ...squad });
    if (was.founded !== club.founded) out.push({ kind: 'founded', key: `founded:${club.id}`, club: ref, before: was.founded, after: club.founded });
  }

  const tierOf = (change: WorldChange): number => {
    const league = 'league' in change ? change.league : 'to' in change ? change.to : 'from' in change ? change.from : null;
    return league === null ? 0 : league.tier ?? 99;
  };
  const named = (change: WorldChange): string => ('club' in change ? change.club.name : change.league.name);
  return out
    .map((change, index) => ({ change, index }))
    .sort((a, b) =>
      WORLD_CHANGE_ORDER.indexOf(a.change.kind) - WORLD_CHANGE_ORDER.indexOf(b.change.kind)
      || tierOf(a.change) - tierOf(b.change)
      || named(a.change).localeCompare(named(b.change))
      || a.index - b.index)
    .map((x) => x.change);
}

const orNobody = (name: string | null): string => (name === null ? 'not said' : name === '' ? 'nobody' : name);
const tierWords = (league: ChangedLeague): string => (league.tier === null ? league.name : `${league.name} (tier ${league.tier})`);

/** One change as a sentence, in the words of the source's side: what the real world is like now. */
export function describeWorldChange(change: WorldChange): string {
  switch (change.kind) {
    case 'moved': {
      const how = change.direction === 'promoted' ? 'went up' : change.direction === 'relegated' ? 'went down' : 'moved';
      return `${change.club.name} ${how} from ${tierWords(change.from)} to ${tierWords(change.to)}.`;
    }
    case 'size':
      return `${change.league.name} has ${change.after} clubs. It had ${change.before}.`;
    case 'joined':
      return change.known
        ? `${change.club.name} is in ${change.to.name} now. It was in no league the source has.`
        : `${change.club.name} is new: it is in ${change.to.name}, and the source did not have the club before.`;
    case 'renamed': {
      const parts: string[] = [];
      if (change.name) parts.push(`${change.name.before} is called ${change.name.after} now`);
      if (change.shortName) parts.push(`short name ${change.shortName.after ?? 'none'} (was ${change.shortName.before ?? 'none'})`);
      if (change.officialName) parts.push(`full name ${change.officialName.after ?? 'none'} (was ${change.officialName.before ?? 'none'})`);
      return `${change.name ? '' : `${change.club.name}: `}${parts.join('; ')}.`;
    }
    case 'final-table':
      return change.was === null
        ? `${change.league.name} has a final table: ${change.label}, ${change.order.length} clubs.`
        : change.was.season === change.season
          ? `The final table of ${change.league.name} ${change.label} is in another order.`
          : `${change.league.name} has a new final table: ${change.label} (the last one was ${change.was.label}).`;
    case 'kit': {
      const parts: string[] = [];
      if (change.sponsor) parts.push(`shirt sponsor ${orNobody(change.sponsor.after)} (was ${orNobody(change.sponsor.before)})`);
      if (change.kitMaker) parts.push(`kit maker ${orNobody(change.kitMaker.after)} (was ${orNobody(change.kitMaker.before)})`);
      if (change.colors) parts.push(`colours ${change.colors.after.join(', ') || 'none'} (were ${change.colors.before.join(', ') || 'none'})`);
      return `${change.club.name}: ${parts.join('; ')}.`;
    }
    case 'left':
      return change.gone
        ? `${change.club.name} is not in the source any more. It was in ${change.from.name}.`
        : `${change.club.name} is not in ${change.from.name} any more, and in no league the source has.`;
    case 'league':
      return `The source has a league it had not: ${tierWords(change.league)}, ${change.clubs} clubs.`;
    case 'season':
      return `${change.league.name}: ${change.after.label} is the newest season (it was ${change.before.label}).`;
    case 'squad': {
      const parts: string[] = [];
      if (change.joined.length > 0) parts.push(`${change.joined.length} new on the list`);
      if (change.left.length > 0) parts.push(`${change.left.length} off it`);
      if (change.changed > 0) parts.push(`${change.changed} with another number, position or country`);
      return `${change.club.name}'s squad list: ${parts.join(', ')}.`;
    }
    case 'founded':
      return `${change.club.name} was founded in ${change.after ?? 'a year the source does not give'} (it said ${change.before ?? 'nothing'}).`;
  }
}
