/**
 * The game's side of the match: every club of the FET database export with the names the
 * game has for it, its city, its founding year, and the country its league is in
 * (CLAUDE.md section 4B: "normal clubs get their country from their league").
 *
 * Read from the tables as they are; nothing is written.
 */
import { columnIndex, stringText, type Db, type Table } from '../db.ts';
import { toInt } from '../util.ts';
import { nameForms, nameKeys, type NameForms } from './names.ts';
import type { WorldCountry } from './types.ts';

export interface FcClub {
  teamId: number;
  /** The name the game shows: `TeamName_<id>`, else `teamname` of teams.txt. */
  name: string;
  /** Every name the game has for it, ready to compare. */
  forms: NameForms[];
  /** `CityName_<cityid>_FullChar`. */
  city: string | null;
  founded: number | null;
  leagueId: number;
  leagueName: string;
  /**
   * `nationid` of the league's country. null when the league belongs to no real country
   * (Rest of World and the like): its clubs can be from anywhere.
   */
  nationId: number | null;
  women: boolean;
}

export interface FcNation {
  nationId: number;
  name: string;
  /** ISO code, upper case. The four British associations all say `GB`; pseudo-nations have none. */
  iso2: string | null;
}

export interface FcIndex {
  /** Clubs only: the teams of international leagues (national teams) are left out. */
  clubs: FcClub[];
  byTeam: Map<number, FcClub>;
  byNation: Map<number, FcClub[]>;
  /** First three letters of a name word -> the clubs that have such a word. */
  byKey: Map<string, FcClub[]>;
  nations: FcNation[];
}

/** One column of a table by header name; cells of a column that is not there read as ''. */
function reader(table: Table | undefined, ...columns: string[]): { rows: readonly string[][]; cell: (row: readonly string[], column: string) => string } {
  const at = new Map(columns.map((c) => [c, table ? columnIndex(table, c) : -1]));
  return {
    rows: table?.rows ?? [],
    cell: (row, column) => {
      const i = at.get(column) ?? -1;
      return i === -1 ? '' : (row[i] ?? '');
    },
  };
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** The nations of nations.txt, each with the name the game shows for it. Empty when the table is not loaded. */
export function fcNations(db: Db): FcNation[] {
  const nationsTable = reader(db.tables.get('nations'), 'nationid', 'nationname', 'isocountrycode');
  const nations: FcNation[] = [];
  for (const row of nationsTable.rows) {
    const nationId = toInt(nationsTable.cell(row, 'nationid'));
    if (Number.isNaN(nationId)) continue;
    const iso = nationsTable.cell(row, 'isocountrycode').trim().toUpperCase();
    nations.push({ nationId, name: stringText(db, `NationName_${nationId}`) ?? nationsTable.cell(row, 'nationname'), iso2: iso === '' ? null : iso });
  }
  return nations;
}

/** Needs `teams`, `leagues`, `leagueteamlinks`, `nations` and the language strings; what is missing is simply not known. */
export function fcIndex(db: Db): FcIndex {
  const nations = fcNations(db);
  const realNations = new Set(nations.filter((n) => n.iso2 !== null).map((n) => n.nationId));

  const leaguesTable = reader(db.tables.get('leagues'), 'leagueid', 'countryid', 'leaguename', 'iswomencompetition', 'isinternationalleague');
  const leagues = new Map<number, { name: string; nationId: number | null; women: boolean; international: boolean }>();
  for (const row of leaguesTable.rows) {
    const leagueId = toInt(leaguesTable.cell(row, 'leagueid'));
    if (Number.isNaN(leagueId)) continue;
    const country = toInt(leaguesTable.cell(row, 'countryid'));
    leagues.set(leagueId, {
      name: leaguesTable.cell(row, 'leaguename'),
      nationId: realNations.has(country) ? country : null,
      women: leaguesTable.cell(row, 'iswomencompetition') === '1',
      international: leaguesTable.cell(row, 'isinternationalleague') === '1',
    });
  }

  const linksTable = reader(db.tables.get('leagueteamlinks'), 'teamid', 'leagueid');
  const leagueOf = new Map<number, number>();
  for (const row of linksTable.rows) {
    const teamId = toInt(linksTable.cell(row, 'teamid'));
    const leagueId = toInt(linksTable.cell(row, 'leagueid'));
    if (!Number.isNaN(teamId) && !Number.isNaN(leagueId)) leagueOf.set(teamId, leagueId);
  }

  const teamsTable = reader(db.tables.get('teams'), 'teamid', 'teamname', 'cityid', 'foundationyear');
  const index: FcIndex = { clubs: [], byTeam: new Map(), byNation: new Map(), byKey: new Map(), nations };
  for (const row of teamsTable.rows) {
    const teamId = toInt(teamsTable.cell(row, 'teamid'));
    if (Number.isNaN(teamId)) continue;
    const leagueId = leagueOf.get(teamId);
    const league = leagueId === undefined ? undefined : leagues.get(leagueId);
    // A team in no league, or in a league of national teams, is not a club somebody could mean.
    if (leagueId === undefined || league === undefined || league.international) continue;
    const tableName = teamsTable.cell(row, 'teamname');
    const texts = [stringText(db, `TeamName_${teamId}`), tableName, stringText(db, `TeamName_Abbr15_${teamId}`)]
      .filter((t): t is string => t !== undefined && t.trim() !== '');
    const forms: NameForms[] = [];
    for (const text of texts) {
      const f = nameForms(text);
      if (f.full !== '' && !forms.some((x) => x.full === f.full)) forms.push(f);
    }
    if (forms.length === 0) continue;
    const cityId = toInt(teamsTable.cell(row, 'cityid'));
    const city = Number.isNaN(cityId) ? undefined : stringText(db, `CityName_${cityId}_FullChar`);
    const founded = toInt(teamsTable.cell(row, 'foundationyear'));
    const club: FcClub = {
      teamId,
      name: texts[0]!,
      forms,
      city: city !== undefined && city.trim() !== '' ? city : null,
      founded: Number.isNaN(founded) || founded <= 0 ? null : founded,
      leagueId,
      leagueName: league.name,
      nationId: league.nationId,
      women: league.women,
    };
    index.clubs.push(club);
    index.byTeam.set(teamId, club);
    if (club.nationId !== null) push(index.byNation, club.nationId, club);
    for (const key of nameKeys(forms)) push(index.byKey, key, club);
  }
  return index;
}

/**
 * Which nation of the game a country of the real world is: by ISO code, and by name where
 * the code is not enough (`GB` is England, Scotland, Wales and Northern Ireland in
 * nations.txt). null when the game does not have it or it cannot be told.
 */
export function nationFor(country: Pick<WorldCountry, 'name' | 'iso2' | 'fcNationId'>, nations: readonly FcNation[]): number | null {
  if (country.fcNationId !== null) return nations.some((n) => n.nationId === country.fcNationId) ? country.fcNationId : null;
  const name = nameForms(country.name).full;
  const sameName = (n: FcNation): boolean => nameForms(n.name).full === name;
  const iso = country.iso2?.trim().toUpperCase() ?? '';
  const byIso = iso === '' ? [] : nations.filter((n) => n.iso2 === iso);
  if (byIso.length === 1) return byIso[0]!.nationId;
  if (byIso.length > 1) return byIso.find(sameName)?.nationId ?? null;
  const byName = nations.filter((n) => n.iso2 !== null && sameName(n));
  return byName.length === 1 ? byName[0]!.nationId : null;
}
