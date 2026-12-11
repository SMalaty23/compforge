/**
 * Men's national teams the game does not have, and groups of national teams (Samer, 9 Dec 2026:
 * "lets make it so we can [add] more national teams to the game and sort them when we want to make
 * competitions like an africa only one an arab one").
 *
 * What is Samer's (his answers of 9 Dec 2026, CLAUDE.md §12):
 *  - every nation can get one, read by the scraper ("i want to be able to make all of them ... its a
 *    scraper"), men's only ("we only do mens because i dontr use the womens team");
 *  - its players are "the real squad, Wikipedia": the players the article lists, matched to the
 *    game's players by name; the others made with their real names and rated like real players;
 *  - a made player has no club, so he is kept in the free agents too, as stock keeps all 26 of
 *    Qatar's and of Vietnam's players ("Free-agent team");
 *  - its team id is the one the game's language strings already name for it ("check language
 *    strings txt file for team names then if not let me pick");
 *  - groups: every confederation, and "Arab", the Arab League's 22 members; any other he makes;
 *  - a competition takes national teams by name (`FillWithTeam`), as the World Cup does.
 *
 * What the files say (CONFIRMED from data, 9 Dec 2026): the 51 men's national teams of stock are the
 * teams of league 78 ("International", `isinternationalleague 1`), each with a row in list 78 of
 * teamnationlinks.txt naming its nation, a row in every table a club has one in, kits 0 to 2, and 26
 * players: 11 in the eleven, 12 on the bench (`position` 28), 3 in reserve (29). Every one of those
 * 1,326 players is in another team as well (a club, the free agents of league 382, or a "Classic"
 * team), and every one has the nation's `nationality`. League 78's `currenttableposition` runs from 1
 * to 118 with ties and reads like the team's place in FIFA's ranking, and its `points` like its ranking
 * points (Claude's reading: no file says so).
 *
 * Everything else here is Claude's and said where it is decided: how a listed player is matched,
 * the order players are laid over the like-team's places in, how a squad that is short is topped up,
 * the default like-team and level. Pure: the tables arrive as data.
 */
import { addClub, clubSquad, FIRST_NEW_TEAM_ID, missingClubTables, type ClubPlayerSpec, type ClubSpec, type PlayerName, type SquadGroup, positionGroup } from './club.ts';
import { columnIndex, replaceTables, stringText, type Db, type Table } from './db.ts';
import { addRows } from './edit.ts';
import { FIFA_TO_ISO } from './fifa.ts';
import type { ClubKits } from './kits.ts';
import { addPool } from './pool.ts';
import { setting, slotCount, type Model } from './model.ts';
import { BIRTHDATE_DAY_ZERO } from './ratings.ts';
import { LEVEL } from './schema.ts';
import { fillerPlaces, layOverSquad, listedName, splitName, type ListedPlayer } from './squad.ts';
import { plural, toInt } from './util.ts';
import { clubNames, type ClubNames } from './worlddb/make.ts';
import { fold } from './worlddb/names.ts';

const DAY = 86_400_000;
/** A stock national team's squad: the eleven, 12 on the bench, 3 in reserve. */
export const NATIONAL_SQUAD_SIZE = 26;

function fail(msg: string): never {
  throw new Error(`addNationalTeam: ${msg}`);
}

const at = (t: Table, name: string): number => columnIndex(t, name);

// -- the national teams of the database ----------------------------------------------------

/**
 * The league men's national teams play in: the international league of leagues.txt that is not a
 * women's (stock: 78, "International"). Null when the table is not loaded or has none.
 */
export function menNationalLeague(db: Db): number | null {
  const leagues = db.tables.get('leagues');
  if (!leagues) return null;
  for (const row of leagues.rows) {
    if (row[at(leagues, 'isinternationalleague')] === '1' && row[at(leagues, 'iswomencompetition')] === '0') return toInt(row[at(leagues, 'leagueid')]);
  }
  return null;
}

/** A men's national team of the database. */
export interface NationalTeamOfGame {
  teamId: number;
  nation: number;
  /** `teamname` of teams.txt. */
  name: string;
  overall: number;
  /** `confederation` of its nation in nations.txt. */
  confederation: number | null;
}

/** The men's national teams: the rows of list 78 of teamnationlinks.txt, in its order, with their nation. */
export function menNationalTeams(db: Db): NationalTeamOfGame[] {
  const list = menNationalLeague(db);
  const links = db.tables.get('teamnationlinks');
  if (list === null || !links) return [];
  const teams = db.tables.get('teams');
  const nations = db.tables.get('nations');
  const teamRow = new Map<number, string[]>();
  if (teams) for (const row of teams.rows) teamRow.set(toInt(row[at(teams, 'teamid')]), row);
  const confed = new Map<number, number>();
  if (nations) for (const row of nations.rows) confed.set(toInt(row[at(nations, 'nationid')]), toInt(row[at(nations, 'confederation')]));
  const out: NationalTeamOfGame[] = [];
  for (const row of links.rows) {
    if (toInt(row[at(links, 'leagueid')]) !== list) continue;
    const teamId = toInt(row[at(links, 'teamid')]);
    const nation = toInt(row[at(links, 'nationid')]);
    const team = teamRow.get(teamId);
    out.push({
      teamId, nation, name: team && teams ? (team[at(teams, 'teamname')] ?? '') : '', overall: team && teams ? toInt(team[at(teams, 'overallrating')]) : NaN,
      confederation: confed.get(nation) ?? null,
    });
  }
  return out;
}

/**
 * The team the men's free agents are in: of the teams of the league the free agents play in
 * (stock: 382, "Free Agents League", country 210 "Free Agents Country"), the one with the most men
 * (stock: 111592, "NG - FA", 241 players). Null when the tables have none.
 */
export function freeAgentsTeam(db: Db): number | null {
  const leagues = db.tables.get('leagues');
  const links = db.tables.get('leagueteamlinks');
  const squads = db.tables.get('teamplayerlinks');
  const players = db.tables.get('players');
  if (!leagues || !links || !squads || !players) return null;
  const league = leagues.rows.find((r) => /^free agents/i.test(r[at(leagues, 'leaguename')] ?? ''));
  if (!league) return null;
  const id = league[at(leagues, 'leagueid')];
  const teams = new Set(links.rows.filter((r) => r[at(links, 'leagueid')] === id).map((r) => toInt(r[at(links, 'teamid')])));
  const men = new Set<number>();
  for (const row of players.rows) if (row[at(players, 'gender')] === '0') men.add(toInt(row[at(players, 'playerid')]));
  const count = new Map<number, number>();
  for (const row of squads.rows) {
    const team = toInt(row[at(squads, 'teamid')]);
    if (teams.has(team) && men.has(toInt(row[at(squads, 'playerid')]))) count.set(team, (count.get(team) ?? 0) + 1);
  }
  const best = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return best === undefined ? null : best[0];
}

// -- which id: the game's own language strings -------------------------------------------------

/** A team id that the language strings name for a nation's team. */
export interface StringTeamId {
  teamId: number;
  /** `TeamName_<id>` as the strings have it. */
  text: string;
  /** How it was found: its name is the nation's, or its three letters are the nation's FIFA code and the names share a word. */
  by: 'name' | 'code';
}

/** Words a nation's name and a team's name have in common, a word of one being the start (at least 5 letters) of the other's ("Kyrgyz", "Kyrgyzstan"). */
function shareWord(a: string, b: string): boolean {
  const wa = fold(a).split(' ').filter((w) => w.length >= 4);
  const wb = fold(b).split(' ').filter((w) => w.length >= 4);
  return wa.some((x) => wb.some((y) => x === y || (x.length >= 5 && y.startsWith(x)) || (y.length >= 5 && x.startsWith(y))));
}

/**
 * The ids the game's language strings already name for a nation's men's team, best first (Samer, 9
 * Dec 2026: "check language strings txt file for team names then if not let me pick"). FC 27's strings
 * still name about 50 national teams it no longer has (Senegal `TeamName_1667`, Algeria `111448`,
 * Kuwait `111392`). Claude's rules for what counts:
 *  - a `TeamName_<id>` of a team id that no loaded table and no compdata row uses;
 *  - its text is the nation's name (`names`: the game's and the world's), or its three letters
 *    (`TeamName_Abbr3_<id>`) are the nation's FIFA code and a word of the two names is shared
 *    ("IR Iran", "Cabo Verde");
 *  - not an id among the women's national teams': stock's 18 have ids from 112999 to 131877, and the
 *    strings name women's teams of other nations in that block too (113001 "China PR").
 * A name match comes before a code match, then the lower id.
 */
export function teamIdsInStrings(db: Db, used: { has(id: number): boolean }, names: readonly string[], fifaCode: string | null): StringTeamId[] {
  const strings = db.strings;
  if (!strings) return [];
  const wanted = new Set(names.map((n) => fold(n)).filter((n) => n !== ''));
  const [womenFrom, womenTo] = womenNationalIds(db);
  const out: StringTeamId[] = [];
  for (const [key, text] of strings) {
    const found = /^TeamName_(\d+)$/.exec(key);
    if (!found) continue;
    const teamId = Number(found[1]);
    if (used.has(teamId) || (teamId >= womenFrom && teamId <= womenTo)) continue;
    if (wanted.has(fold(text))) {
      out.push({ teamId, text, by: 'name' });
      continue;
    }
    const abbr = strings.get(`TeamName_Abbr3_${teamId}`)?.trim().toUpperCase();
    if (fifaCode !== null && abbr === fifaCode.toUpperCase() && names.some((n) => shareWord(n, text))) out.push({ teamId, text, by: 'code' });
  }
  return out.sort((a, b) => (a.by === b.by ? 0 : a.by === 'name' ? -1 : 1) || a.teamId - b.teamId);
}

/**
 * The next team id from `from` up that a new national team can take, for a nation the strings name no
 * team for (Samer, 10 Dec 2026: "if it doesnt have a national teams id just tell should it pick the
 * free one ... the next free number that works"). It is in no loaded table and no compdata row (`used`),
 * and the language strings name no team under it: a team takes the strings' names of its id
 * (`nationalTeamNames`), so an id another team's names are under would give it that team's names.
 * From 20000, where the clubs CompForge makes are numbered too (Claude's: the block both draw on).
 */
export function nextFreeTeamId(db: Db, used: { has(id: number): boolean }, from: number = FIRST_NEW_TEAM_ID): number {
  for (let id = Math.max(1, Math.floor(from)); ; id++) {
    if (!used.has(id) && !db.strings?.has(`TeamName_${id}`)) return id;
  }
}

/** The ids of the women's national teams, lowest and highest (stock: 112999 to 131877). */
function womenNationalIds(db: Db): [number, number] {
  const links = db.tables.get('teamnationlinks');
  const leagues = db.tables.get('leagues');
  if (!links || !leagues) return [Infinity, -Infinity];
  const lists = new Set(leagues.rows.filter((r) => r[at(leagues, 'isinternationalleague')] === '1' && r[at(leagues, 'iswomencompetition')] === '1').map((r) => r[at(leagues, 'leagueid')]));
  const ids = links.rows.filter((r) => lists.has(r[at(links, 'leagueid')])).map((r) => toInt(r[at(links, 'teamid')]));
  return ids.length === 0 ? [Infinity, -Infinity] : [Math.min(...ids), Math.max(...ids)];
}

/**
 * The four names of a national team: the strings the game has for its id, where it has them (then
 * nothing is added in FET), else made from the nation's name with its FIFA code as its three letters.
 */
export function nationalTeamNames(db: Db, teamId: number, name: string, fifaCode: string | null): { names: ClubNames; inStrings: boolean } {
  const full = stringText(db, `TeamName_${teamId}`);
  if (full !== undefined && full.trim() !== '') {
    const made = clubNames(full, fifaCode);
    const abbr = (key: string, fallback: string): string => {
      const text = stringText(db, key);
      return text !== undefined && text.trim() !== '' ? text : fallback;
    };
    return {
      names: {
        full, abbr15: abbr(`TeamName_Abbr15_${teamId}`, made.abbr15), abbr10: abbr(`TeamName_Abbr10_${teamId}`, made.abbr10), abbr3: abbr(`TeamName_Abbr3_${teamId}`, made.abbr3),
      },
      inStrings: true,
    };
  }
  return { names: clubNames(name, fifaCode), inStrings: false };
}

// -- the players of a nation ---------------------------------------------------------------------

/** A player as a national team's list has him (the world database's `national_squads`). */
export interface NationalListed {
  name: string;
  number: number | null;
  position: SquadGroup | null;
  /** `YYYY-MM-DD`. */
  born: string | null;
  caps: number | null;
  /** `current`: called up last. `recent`: called up in the last twelve months. */
  called: 'current' | 'recent';
  /** His club as the list writes it. */
  club: string | null;
}

/** A player of the tables who plays for a nation (`nationality`). */
export interface NationPlayer {
  playerId: number;
  /** The forms of his name, folded (`fold`): first and last name, the name he is known by, the name on his shirt. */
  names: string[];
  /** His last name and the name he is known by, folded: what a list's name has to share with him. */
  keys: string[];
  /** players.txt `birthdate`. */
  born: number;
  overall: number;
  /** His main position, and its group. */
  position: number;
  group: SquadGroup | null;
  /** The name he goes by. */
  shown: string;
  /** A player of a club the project makes: his birth date is his like-player's, so he is matched by name alone. */
  made: boolean;
}

/** A day as players.txt keeps a birth date: days from 14 October 1582. NaN for a text that is no date. */
export function birthDay(iso: string | null): number {
  const found = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!found) return NaN;
  return Math.round((Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])) - BIRTHDATE_DAY_ZERO) / DAY);
}

/**
 * The players of the tables of one nation, by `nationality`. `made` are the ids of players of clubs the
 * project makes. `without` are players who cannot be taken (a player already in a men's national team).
 */
export function nationPlayers(db: Db, nation: number, made: ReadonlySet<number> = new Set(), without: ReadonlySet<number> = new Set()): NationPlayer[] {
  const players = db.tables.get('players');
  const names = db.tables.get('playernames');
  if (!players || !names) return [];
  const text = new Map<string, string>();
  for (const row of names.rows) text.set(row[at(names, 'nameid')] ?? '', row[at(names, 'name')] ?? '');
  const c = {
    id: at(players, 'playerid'), nation: at(players, 'nationality'), first: at(players, 'firstnameid'), last: at(players, 'lastnameid'), common: at(players, 'commonnameid'),
    jersey: at(players, 'playerjerseynameid'), born: at(players, 'birthdate'), overall: at(players, 'overallrating'), position: at(players, 'preferredposition1'),
  };
  const out: NationPlayer[] = [];
  for (const row of players.rows) {
    if (toInt(row[c.nation]) !== nation) continue;
    const playerId = toInt(row[c.id]);
    if (without.has(playerId)) continue;
    const first = text.get(row[c.first] ?? '') ?? '';
    const last = text.get(row[c.last] ?? '') ?? '';
    const common = text.get(row[c.common] ?? '') ?? '';
    const jersey = text.get(row[c.jersey] ?? '') ?? '';
    const forms = [`${first} ${last}`, common, jersey].map(fold).filter((f) => f !== '');
    const position = toInt(row[c.position]);
    out.push({
      playerId, names: [...new Set(forms)], keys: [...new Set([last, common].map(fold).filter((f) => f !== ''))], born: toInt(row[c.born]), overall: toInt(row[c.overall]),
      position, group: positionGroup(position), shown: common !== '' ? common : `${first} ${last}`.trim(), made: made.has(playerId),
    });
  }
  return out;
}

/**
 * Which player of the tables each listed player is, or null (Claude's rules, from what the two sides
 * share). A list gives a name and a date of birth; the game a first, last, common and shirt name and a
 * birth date. A player is taken when:
 *  - his birth date is the list's and a name of his is in the list's name, or the list's last word is
 *    his last name;
 *  - or, for a player of a club the project makes (whose birth date is his like-player's), a name of his
 *    is the list's name.
 * The best match first: the same birth date and a whole name, then the same birth date. A player of
 * the tables is taken once. The rest of the list are players the game does not have.
 */
export function matchListed(list: readonly NationalListed[], players: readonly NationPlayer[]): (number | null)[] {
  type Pair = { i: number; playerId: number; score: number };
  const pairs: Pair[] = [];
  list.forEach((listed, i) => {
    const name = fold(listed.name);
    const words = name.split(' ');
    const lastWord = words[words.length - 1] ?? '';
    const born = birthDay(listed.born);
    for (const p of players) {
      const whole = p.names.includes(name);
      const sameBorn = !Number.isNaN(born) && p.born === born;
      if (sameBorn) {
        const shares = whole || p.keys.some((k) => k === lastWord || (` ${name} `).includes(` ${k} `)) || p.names.some((n) => (` ${name} `).includes(` ${n} `));
        if (shares) pairs.push({ i, playerId: p.playerId, score: whole ? 3 : 2 });
      } else if (p.made && whole) {
        pairs.push({ i, playerId: p.playerId, score: 1 });
      }
    }
  });
  const out: (number | null)[] = list.map(() => null);
  const taken = new Set<number>();
  for (const pair of pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.playerId - b.playerId)) {
    if (out[pair.i] !== null || taken.has(pair.playerId)) continue;
    out[pair.i] = pair.playerId;
    taken.add(pair.playerId);
  }
  return out;
}

// -- the squad --------------------------------------------------------------------------------------

/** Where a player of a national team comes from. `filler`: a made-up player of the nation (Samer, 10 Dec 2026; fillers.ts). */
export type NationalFrom = 'current' | 'recent' | 'game' | 'filler';

/** A player of a national team, as the screens show him. */
export interface NationalMember {
  playerId: number;
  /** A player the tables have (of the game, or of a club the project makes); false for a player made for the team. */
  existing: boolean;
  /** The name he goes by. */
  name: string;
  group: SquadGroup | null;
  /** The list he is on (`current` or `recent`); `game`: a player of the nation the list does not name, who stands in; `filler`: a made-up player of the nation. */
  from: NationalFrom;
  /** His club as the list writes it; null for one who stands in. */
  club: string | null;
  /** The rating of a player of the tables; null for a made one (`addNationalTeam` gives him his). */
  overall: number | null;
  number: number;
  /** True when he is in the eleven or on the bench of the sheet. */
  plays: boolean;
}

export interface NationalSquadOptions {
  /** The men's national team of the game it is made like: its sheet and tactics are laid over. */
  like: number;
  nation: number;
  /** The players of its list, those called up last first. Empty when the world database has no list for it. */
  list: readonly NationalListed[];
  /** Ids of players of clubs the project makes. */
  made?: ReadonlySet<number>;
  /** Hands out the ids of the players made for it, one a call. */
  nextPlayerId: () => number;
  /** How many players it has at least, when the list and the recent call-ups have them (stock: 26). */
  size?: number;
  /**
   * Fillers (Samer, 10 Dec 2026: "26 a national team"): the places of its eleven and bench that the
   * list, the recent call-ups and the nation's players of the game leave, and the squad up to `size`,
   * are made-up players of the nation, each with the name this gives his id (`fillerName`). Left out,
   * a squad short of its eleven and bench is refused, and nothing tops it up past the recent call-ups.
   */
  fillers?: { name: (playerId: number) => PlayerName };
}

export interface NationalSquad {
  /** What `addNationalTeam` takes. */
  squad: ClubPlayerSpec[];
  members: NationalMember[];
  /** What is not as the list has it, as sentences. */
  notes: string[];
}

/** Players who are in a men's national team already: a player plays for one. */
export function nationalPlayerIds(db: Db): Set<number> {
  const out = new Set<number>();
  const squads = db.tables.get('teamplayerlinks');
  if (!squads) return out;
  const teams = new Set(menNationalTeams(db).map((t) => t.teamId));
  for (const row of squads.rows) if (teams.has(toInt(row[at(squads, 'teamid')]))) out.add(toInt(row[at(squads, 'playerid')]));
  return out;
}

/**
 * A national team's squad (Claude's rules on Samer's "Real squad, Wikipedia"):
 *  1. the players called up last, all of them; while it has fewer than `size`, the recent call-ups,
 *     the most capped first;
 *  2. when that leaves the like-team's eleven and bench short (23 places, so many goalkeepers), more
 *     recent call-ups, then the nation's best players of the game the list does not name;
 *  3. each listed player is the player of the game the match finds (`matchListed`), else a player made
 *     for the team with his real name, his date of birth and the nation's nationality;
 *  4. position by position, the players of the game, best rated first, then the made players, most
 *     capped first, are laid over the like-team's sheet (`layOverSquad`): the first goalkeeper takes the
 *     like-team's first goalkeeper's place, and so on.
 * With `fillers` (Samer, 10 Dec 2026), what is still short after rule 2 is fillers: a goalkeeper's place
 * a goalkeeper, an outfield place of the position the sheet has most places left of; they come last in
 * rule 4, so they take the last places of their position. Then the squad is filled up to `size` (26) with
 * fillers in reserve, laid over the like-team's reserves and then over further copies (`fillerPlaces`), so
 * that none takes a place of the sheet a player of the list has. (How each is placed is Claude's.)
 * Without fillers it throws when even the game has too few players of the nation for its eleven and bench.
 */
export function nationalSquad(db: Db, options: NationalSquadOptions): NationalSquad {
  const missing = missingClubTables(db);
  if (missing.length > 0) fail(`${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not loaded`);
  const size = options.size ?? NATIONAL_SQUAD_SIZE;
  // Only the like-team's eleven and bench are laid over: a player more than those places is a reserve of
  // his position. (Laid over its reserves too, a list short of defenders could leave a bench place of its own.)
  const whole = clubSquad(db, options.like);
  const like = whole.filter((m) => m.slot >= 0 && m.slot < 23);
  if (like.length === 0) fail(`team ${options.like} has no eleven and bench to lay the players over`);
  const needed = like;
  const neededGk = needed.filter((m) => m.group === 'GK').length;

  const pool = nationPlayers(db, options.nation, options.made, nationalPlayerIds(db));
  const matched = matchListed(options.list, pool);
  const byId = new Map(pool.map((p) => [p.playerId, p]));
  /** A player of the squad: of the list, of the game, or a filler (neither, with the position he is made for). */
  type Pick = { listed: NationalListed | null; player: NationPlayer | null; from: NationalFrom; group?: SquadGroup };
  const chosen: Pick[] = [];
  const used = new Set<number>();
  const take = (i: number): void => {
    const playerId = matched[i];
    chosen.push({ listed: options.list[i]!, player: playerId === null || playerId === undefined ? null : byId.get(playerId)!, from: options.list[i]!.called });
    if (playerId !== null && playerId !== undefined) used.add(playerId);
  };
  const current = options.list.map((l, i) => ({ l, i })).filter((x) => x.l.called === 'current');
  const recent = options.list.map((l, i) => ({ l, i })).filter((x) => x.l.called === 'recent')
    .sort((a, b) => (b.l.caps ?? 0) - (a.l.caps ?? 0) || a.i - b.i);
  for (const x of current) take(x.i);
  const left = [...recent];
  const group = (p: Pick): SquadGroup | null => p.player?.group ?? p.listed?.position ?? p.group ?? null;
  const gks = (): number => chosen.filter((p) => group(p) === 'GK').length;
  // A goalkeeper only ever stands in a goalkeeper's place: the outfield places are counted on their own.
  const outfield = (): number => chosen.filter((p) => group(p) !== 'GK').length;
  const neededOut = needed.length - neededGk;
  type Want = 'any' | 'gk' | 'out';
  const fits = (position: SquadGroup | null, want: Want): boolean => want === 'any' || (want === 'gk' ? position === 'GK' : position !== 'GK' && position !== null);
  const nextRecent = (want: Want): boolean => {
    const at_ = left.findIndex((x) => fits(x.l.position, want) && (matched[x.i] === null || !used.has(matched[x.i]!)));
    if (at_ === -1) return false;
    take(left.splice(at_, 1)[0]!.i);
    return true;
  };
  // The nation's players of the game and of the clubs the project makes, best rated first.
  const best = [...pool].sort((a, b) => b.overall - a.overall || a.playerId - b.playerId);
  const nextGame = (want: Want): boolean => {
    const p = best.find((x) => !used.has(x.playerId) && x.group !== null && fits(x.group, want));
    if (!p) return false;
    chosen.push({ listed: null, player: p, from: 'game' });
    used.add(p.playerId);
    return true;
  };
  // A filler for an outfield place: of the position the like-team's eleven and bench have most places left of.
  const fill = options.fillers;
  const openest = (): SquadGroup => {
    const open = (g: SquadGroup): number => needed.filter((m) => m.group === g).length - chosen.filter((p) => group(p) === g).length;
    return (['DF', 'MF', 'FW'] as const).reduce((best, g) => (open(g) > open(best) ? g : best), 'DF' as SquadGroup);
  };
  const nextFiller = (want: Want): boolean => {
    if (!fill) return false;
    chosen.push({ listed: null, player: null, from: 'filler', group: want === 'gk' ? 'GK' : openest() });
    return true;
  };
  while (chosen.length < size && nextRecent('any'));
  while (gks() < neededGk && (nextRecent('gk') || nextGame('gk') || nextFiller('gk')));
  while (outfield() < neededOut && (nextRecent('out') || nextGame('out') || nextFiller('out')));
  const short: string[] = [];
  if (gks() < neededGk) short.push(plural(neededGk - gks(), 'goalkeeper'));
  if (outfield() < neededOut) short.push(plural(neededOut - outfield(), 'outfield player'));
  if (short.length > 0) {
    fail(`its list, the recent call-ups and the game's players of the nation leave its eleven and bench ${short.join(' and ')} short: the team it is made like has ${needed.length} there, ${neededGk} of them goalkeepers`);
  }
  // Position by position: the game's players best rated first, then the made ones most capped first, then the fillers.
  const rank = (p: Pick): number => (p.player !== null ? 0 : p.listed !== null ? 1 : 2);
  const order = chosen.map((p, i) => ({ p, i })).sort((a, b) => {
    const ea = rank(a.p);
    const eb = rank(b.p);
    if (ea !== eb) return ea - eb;
    if (ea === 0) return b.p.player!.overall - a.p.player!.overall || a.i - b.i;
    if (ea === 1) return (b.p.listed?.caps ?? 0) - (a.p.listed?.caps ?? 0) || a.i - b.i;
    return a.i - b.i;
  });
  const listedOf = new Map<ListedPlayer, Pick>();
  const list: ListedPlayer[] = order.map(({ p }) => {
    const entry: ListedPlayer = { name: p.listed?.name ?? p.player?.shown ?? 'Filler', number: p.listed?.number ?? null, position: group(p), nation: null };
    listedOf.set(entry, p);
    return entry;
  });
  let placeholder = 0;
  const laid = layOverSquad(like, list, { nextPlayerId: () => --placeholder });
  if (laid.players.some((x) => x.source === null)) fail('a place of its eleven or bench would keep a player of the team it is made like');

  const squad: ClubPlayerSpec[] = [];
  const members: NationalMember[] = [];
  const sheetOf = new Map(like.map((m) => [m.playerId, m.slot]));
  for (const x of laid.players) {
    const pick = listedOf.get(x.source!)!;
    const plays = x.first && (sheetOf.get(x.like.playerId) ?? -1) >= 0 && (sheetOf.get(x.like.playerId) ?? -1) < 23;
    if (pick.player !== null) {
      squad.push({ like: x.spec.like, playerId: pick.player.playerId, number: x.spec.number, existing: true });
      members.push({
        playerId: pick.player.playerId, existing: true, name: pick.player.shown, group: pick.player.group, from: pick.from, club: pick.listed?.club ?? null,
        overall: pick.player.overall, number: x.spec.number, plays,
      });
    } else if (pick.listed !== null) {
      const listed = pick.listed;
      const playerId = options.nextPlayerId();
      const born = birthDay(listed.born);
      squad.push({
        like: x.spec.like, playerId, number: x.spec.number, name: splitName(listed.name), nationality: options.nation, ...(Number.isNaN(born) ? {} : { born }),
      });
      members.push({ playerId, existing: false, name: listed.name, group: listed.position, from: pick.from, club: listed.club, overall: null, number: x.spec.number, plays });
    } else {
      // A filler: a made-up player of the nation, with his like-player's date of birth.
      const playerId = options.nextPlayerId();
      const name = fill!.name(playerId);
      squad.push({ like: x.spec.like, playerId, number: x.spec.number, name, nationality: options.nation, filler: true });
      members.push({ playerId, existing: false, name: listedName(name), group: x.like.group, from: 'filler', club: null, overall: null, number: x.spec.number, plays });
    }
  }
  // Up to its size: fillers in reserve, laid over the like-team's reserves (then further copies), so no player of its list loses his place
  // on the sheet to one. Each wears his like-player's number when it is free, else the lowest free one.
  if (fill && squad.length < size) {
    const numbers = new Set(squad.map((p) => p.number));
    let lowest = 1;
    for (const x of fillerPlaces(whole, new Set(squad.map((p) => p.like)), size - squad.length)) {
      let number = x.like.number;
      if (!x.first || numbers.has(number) || number < 1 || number > 99) {
        while (numbers.has(lowest)) lowest++;
        if (lowest > 99) break;
        number = lowest;
      }
      numbers.add(number);
      const playerId = options.nextPlayerId();
      const name = fill.name(playerId);
      squad.push({ like: x.like.playerId, playerId, number, name, nationality: options.nation, filler: true });
      members.push({ playerId, existing: false, name: listedName(name), group: x.like.group, from: 'filler', club: null, overall: null, number, plays: false });
    }
  }
  const notes = [...laid.notes.filter((n) => !/stay under|no squad list/i.test(n))];
  const standIns = members.filter((m) => m.from === 'game').length;
  const fromRecent = members.filter((m) => m.from === 'recent').length;
  const fillers = members.filter((m) => m.from === 'filler');
  const madeCount = members.filter((m) => !m.existing && m.from !== 'filler').length;
  if (options.list.length === 0) {
    notes.unshift(`No list of its players has been read${standIns > 0 ? `: the nation's best ${plural(standIns, 'player')} of the game stand in` : ''}.`);
  } else if (standIns > 0) {
    notes.push(`${plural(standIns, 'player')} of the nation that the list does not name ${standIns === 1 ? 'stands' : 'stand'} in, to fill its eleven and bench.`);
  }
  if (fromRecent > 0) notes.push(`${plural(fromRecent, 'recent call-up')} ${fromRecent === 1 ? 'tops' : 'top'} the squad up.`);
  if (madeCount > 0) notes.push(`${plural(madeCount, 'player')} of the list ${madeCount === 1 ? 'is' : 'are'} not in the game and ${madeCount === 1 ? 'is' : 'are'} made with ${madeCount === 1 ? 'his' : 'their'} real name and date of birth.`);
  if (fillers.length > 0) {
    const sheet = fillers.filter((m) => m.plays).length;
    const why = [sheet > 0 ? `${sheet} for places of its eleven and bench` : '', fillers.length > sheet ? `${fillers.length - sheet} to fill the squad up to ${size}` : ''].filter((s) => s !== '');
    notes.push(`${plural(fillers.length, 'filler')}, made-up ${fillers.length === 1 ? 'player' : 'players'} of the nation, ${fillers.length === 1 ? 'stands' : 'stand'} where the list has nobody: ${why.join(', ')}.`);
  }
  return { squad, members, notes };
}

/**
 * The level a national team's made players are rated around when nobody typed one (Claude's): the
 * middle rating of its players of the game, else the rating of the team it is made like.
 */
export function nationalLevel(db: Db, like: number, squad: readonly ClubPlayerSpec[]): number {
  const players = db.tables.get('players');
  const overall = new Map<number, number>();
  if (players) for (const row of players.rows) overall.set(toInt(row[at(players, 'playerid')]), toInt(row[at(players, 'overallrating')]));
  const known = squad.filter((p) => p.existing).map((p) => overall.get(p.playerId)).filter((r): r is number => r !== undefined && !Number.isNaN(r)).sort((a, b) => a - b);
  if (known.length > 0) {
    const mid = known.length / 2;
    return known.length % 2 === 1 ? known[Math.floor(mid)]! : Math.round((known[mid - 1]! + known[mid]!) / 2);
  }
  return menNationalTeams(db).find((t) => t.teamId === like)?.overall ?? 65;
}

/**
 * The rating a men's national team of FIFA's ranking `rank` has in the game, by the game's own teams
 * (Claude's reading, 9 Dec 2026): league 78's `currenttableposition` of a national team reads like its
 * place in FIFA's ranking (it runs from 1, Argentina and Brazil, to 118, Indonesia), and a straight line through
 * the 51 teams' ratings against the logarithm of that place gives 87 for the first, 77 for the 20th, 71
 * for the 100th and 69 for the 150th. The game's lowest place is 118, so below it the line is drawn on
 * past the teams it was made from. Null when the tables have too few teams to draw it. `without` are teams the line is
 * not drawn through: the national teams a project makes, whose ratings come from this line.
 */
export function rankLevel(db: Db, rank: number, without: ReadonlySet<number> = new Set()): number | null {
  const links = db.tables.get('leagueteamlinks');
  if (!links || !Number.isFinite(rank) || rank < 1) return null;
  const place = new Map<number, number>();
  for (const row of links.rows) place.set(toInt(row[at(links, 'teamid')]), toInt(row[at(links, 'currenttableposition')]));
  const points = menNationalTeams(db).filter((t) => !without.has(t.teamId)).flatMap((t) => {
    const p = place.get(t.teamId);
    return p !== undefined && p >= 1 && !Number.isNaN(t.overall) ? [[Math.log(p), t.overall] as const] : [];
  });
  if (points.length < 5) return null;
  const mx = points.reduce((s, [x]) => s + x, 0) / points.length;
  const my = points.reduce((s, [, y]) => s + y, 0) / points.length;
  const sxx = points.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const slope = points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / sxx;
  return Math.round(my + slope * (Math.log(rank) - mx));
}

/**
 * The men's national team of the game a new one is made like when nobody picked one (Claude's): of
 * its confederation's (else any), the one rated nearest to `level`, and of two the lower id. With no
 * level, the lowest rated of its confederation.
 */
export function defaultLikeTeam(db: Db, nation: number, level: number | null, without: ReadonlySet<number> = new Set()): number | null {
  const all = menNationalTeams(db).filter((t) => !Number.isNaN(t.overall) && !without.has(t.teamId));
  const nations = db.tables.get('nations');
  const confed = nations ? toInt(nations.rows.find((r) => toInt(r[at(nations, 'nationid')]) === nation)?.[at(nations, 'confederation')]) : NaN;
  const own = all.filter((t) => t.confederation === confed);
  const among = own.length > 0 ? own : all;
  if (among.length === 0) return null;
  const sorted = [...among].sort((a, b) => (level === null ? a.overall - b.overall : Math.abs(a.overall - level) - Math.abs(b.overall - level)) || a.teamId - b.teamId);
  return sorted[0]!.teamId;
}

// -- writing one ----------------------------------------------------------------------------------

export interface NationalTeamSpec {
  /** Its own id: the one the language strings name for it, or one Samer picked. */
  teamId: number;
  /** A men's national team of the game: its rows are copied, as a club is made like a club. */
  like: number;
  /** `nationid` of nations.txt. A nation has one men's national team. */
  nation: number;
  /** `teamname` of teams.txt. */
  name: string;
  /** Its players (`nationalSquad`). A player of the tables is `existing`; a made one is written into players.txt. */
  squad: readonly ClubPlayerSpec[];
  /** `playerid` of its captain, a player of the squad. Left out, whoever stands in the like-team's captain's place. */
  captain?: number;
  /** Its place in FIFA's ranking: league 78's `currenttableposition`. Left out, the like-team's. */
  fifaRank?: number;
  /** Its FIFA ranking points (league 78's `points`). Left out, the like-team's. */
  points?: number;
  /**
   * The team a made player is kept in besides (Samer: "Free-agent team"). Left out, the men's free
   * agents (`freeAgentsTeam`); null keeps him in the national team alone.
   */
  freeAgents?: number | null;
  /** Its kits of its own, as a made club's (KITS.md). Left out, the like-team's kits under its id. */
  kits?: ClubKits;
  /** Up to three colours, `#rrggbb`. Left out, the like-team's. */
  colors?: readonly string[];
}

function plan(db: Db, spec: NationalTeamSpec): Db {
  const league = menNationalLeague(db) ?? fail('leagues.txt has no international league for men (stock: 78), so there is nowhere to put a national team');
  const teams = menNationalTeams(db);
  const like = teams.find((t) => t.teamId === spec.like) ?? fail(`team ${spec.like} is not a men's national team of the game (list ${league} of teamnationlinks.txt), so a national team is not made like it`);
  const nations = db.tables.get('nations') ?? fail('nations.txt is not loaded');
  if (!nations.rows.some((r) => toInt(r[at(nations, 'nationid')]) === spec.nation)) fail(`nation ${spec.nation} is not in nations.txt`);
  const has = teams.find((t) => t.nation === spec.nation);
  if (has) fail(`nation ${spec.nation} has a men's national team already: ${has.name} (team ${has.teamId})`);
  // The like-team's eleven made again of its own players is the like-team: its ratings stand. Any other eleven gets its own.
  const same = spec.squad.length > 0 && spec.squad.every((p) => p.existing && p.playerId === p.like);
  if (spec.fifaRank !== undefined && (!Number.isInteger(spec.fifaRank) || spec.fifaRank < 1)) fail(`its FIFA ranking must be a place from 1, got ${JSON.stringify(spec.fifaRank)}`);
  if (spec.points !== undefined && (!Number.isInteger(spec.points) || spec.points < 0)) fail(`its ranking points must be a whole number, got ${JSON.stringify(spec.points)}`);
  const links = db.tables.get('leagueteamlinks') ?? fail('leagueteamlinks.txt is not loaded');
  const likeLink = links.rows.find((r) => toInt(r[at(links, 'teamid')]) === like.teamId);
  const likePlace = likeLink ? toInt(likeLink[at(links, 'currenttableposition')]) : NaN;
  const club: ClubSpec = {
    teamId: spec.teamId, like: spec.like, name: spec.name, leagueId: league,
    tablePosition: spec.fifaRank ?? (Number.isNaN(likePlace) || likePlace < 1 ? 1 : likePlace),
    squad: spec.squad, rateTeam: !same,
    // Every kit of stock's national teams has 0 on both sleeves: no league patch.
    sleeve: 0,
    ...(spec.captain !== undefined ? { captain: spec.captain } : {}), ...(spec.kits !== undefined ? { kits: spec.kits } : {}), ...(spec.colors !== undefined ? { colors: spec.colors } : {}),
  };
  let made: Db;
  try {
    made = addClub(db, club);
  } catch (e) {
    fail((e instanceof Error ? e.message : String(e)).replace(/^addClub: /, ''));
  }
  // League 78 keeps a national team's ranking points where a league keeps its points (addClub starts them at 0).
  const newLinks = made.tables.get('leagueteamlinks')!;
  const pointsAt = at(newLinks, 'points');
  const points = spec.points ?? (likeLink ? toInt(likeLink[pointsAt]) : 0);
  const linkRows = newLinks.rows.map((r) => {
    if (toInt(r[at(newLinks, 'teamid')]) !== spec.teamId) return r;
    const row = [...r];
    row[pointsAt] = String(Number.isNaN(points) ? 0 : points);
    return row;
  });
  made = replaceTables(made, [{ ...newLinks, rows: linkRows }]);

  // Its row in the list of men's national teams, with its nation.
  let withPool: Db;
  try {
    withPool = addPool(made, { list: league, clubs: [{ team: spec.teamId, nation: spec.nation }] });
  } catch (e) {
    fail((e instanceof Error ? e.message : String(e)).replace(/^addPool: /, ''));
  }

  // Its made players are kept in the free agents too.
  const madeIds = spec.squad.filter((p) => !p.existing).map((p) => p.playerId);
  const fa = spec.freeAgents === undefined ? freeAgentsTeam(db) : spec.freeAgents;
  const extra: Table[] = [];
  if (fa !== null && madeIds.length > 0) {
    const squads = withPool.tables.get('teamplayerlinks')!;
    const team = at(squads, 'teamid');
    const template = [...squads.rows].reverse().find((r) => toInt(r[team]) === fa) ?? fail(`team ${fa}, where its made players are kept besides, has no player to copy a row from`);
    const key = at(squads, 'artificialkey');
    let next = squads.rows.reduce((max, r) => Math.max(max, toInt(r[key]) || 0), -1) + 1;
    const rows = madeIds.map((playerId) => {
      const row = [...template];
      row[key] = String(next++);
      row[at(squads, 'playerid')] = String(playerId);
      return row;
    });
    extra.push({ ...squads, rows: [...squads.rows, ...rows] });
  }
  return extra.length > 0 ? replaceTables(withPool, extra) : withPool;
}

/** Throws, with a message that says what to change, when the national team cannot be written. */
export function checkNationalTeam(db: Db, spec: NationalTeamSpec): void {
  plan(db, spec);
}

/**
 * The database with a men's national team in it: its rows in every table a club has one in (made
 * like a national team of the game, in league 78), its row in list 78 of teamnationlinks.txt, its
 * made players, and their rows in the free agents. `db` itself is never changed.
 */
export function addNationalTeam(db: Db, spec: NationalTeamSpec): Db {
  return plan(db, spec);
}

// -- groups of nations --------------------------------------------------------------------------

/** A group of nations: their men's national teams are what a competition of the group takes. */
export interface NationGroup {
  /** `conf:CAF`, `arab`, or a project's own (`g1`). */
  id: string;
  name: string;
  /** `nationid`s, in the group's order. */
  nations: number[];
}

/** The confederations as nations.txt numbers them (its `confederation`), with the names stock gives them in compdata, in the order they are listed. */
export const CONFEDERATIONS: readonly (readonly [number: number, short: string])[] = [[2, 'UEFA'], [3, 'CAF'], [5, 'AFC'], [4, 'CONMEBOL'], [7, 'CONCACAF'], [6, 'OFC']];
const CONFEDERATION_WORDS: Readonly<Record<string, string>> = {
  UEFA: 'Europe', CAF: 'Africa', AFC: 'Asia', CONMEBOL: 'South America', CONCACAF: 'North and Central America', OFC: 'Oceania',
};

/**
 * The 22 members of the Arab League by their country codes (Samer, 9 Dec 2026: "Arab League's 22"):
 * Algeria, Bahrain, Comoros, Djibouti, Egypt, Iraq, Jordan, Kuwait, Lebanon, Libya, Mauritania, Morocco,
 * Oman, Palestine, Qatar, Saudi Arabia, Somalia, Sudan, Syria, Tunisia, the United Arab Emirates, Yemen.
 */
export const ARAB_LEAGUE: readonly string[] = ['DZ', 'BH', 'KM', 'DJ', 'EG', 'IQ', 'JO', 'KW', 'LB', 'LY', 'MR', 'MA', 'OM', 'PS', 'QA', 'SA', 'SO', 'SD', 'SY', 'TN', 'AE', 'YE'];

/** The nations of nations.txt with a country code, in its order: the real countries. */
function realNations(db: Db): { nation: number; name: string; iso: string; confed: number }[] {
  const nations = db.tables.get('nations');
  if (!nations) return [];
  return nations.rows.flatMap((r) => {
    const iso = (r[at(nations, 'isocountrycode')] ?? '').trim().toUpperCase();
    if (iso === '') return [];
    const nation = toInt(r[at(nations, 'nationid')]);
    return [{ nation, name: stringText(db, `NationName_${nation}`) ?? r[at(nations, 'nationname')] ?? '', iso, confed: toInt(r[at(nations, 'confederation')]) }];
  });
}

/**
 * The groups every project has (Samer, 9 Dec 2026): each confederation by itself, from nations.txt,
 * in the order UEFA, CAF, AFC, CONMEBOL, CONCACAF, OFC, then "Arab", the Arab League's 22. A group's
 * nations are in the order of their names.
 */
export function builtInGroups(db: Db): NationGroup[] {
  const nations = realNations(db).sort((a, b) => a.name.localeCompare(b.name));
  const out: NationGroup[] = CONFEDERATIONS.map(([number, short]) => ({
    id: `conf:${short}`, name: `${short} (${CONFEDERATION_WORDS[short]})`, nations: nations.filter((n) => n.confed === number).map((n) => n.nation),
  }));
  out.push({ id: 'arab', name: 'Arab', nations: nations.filter((n) => ARAB_LEAGUE.includes(n.iso)).map((n) => n.nation) });
  out.push({ id: 'all', name: 'All national teams', nations: nations.map(n => n.nation) });
  return out;
}

/** The men's national teams of a group's nations, in the group's order: the teams a competition of the group takes. */
export function teamsOfGroup(db: Db, group: Pick<NationGroup, 'nations'>): number[] {
  const byNation = new Map(menNationalTeams(db).map((t) => [t.nation, t.teamId]));
  return group.nations.flatMap((n) => (byNation.has(n) ? [byNation.get(n)!] : []));
}

/** A nation's FIFA code, from its country code (the British four by their names). Null for a nation FIFA has no code for here. */
export function fifaCodeOf(db: Db, nation: number): string | null {
  const found = realNations(db).find((n) => n.nation === nation);
  if (!found) return null;
  const british: Record<string, string> = { england: 'ENG', scotland: 'SCO', wales: 'WAL', 'northern ireland': 'NIR' };
  if (found.iso === 'GB') return british[fold(found.name)] ?? null;
  // The game writes Curaçao as the Netherlands Antilles (AN); FIFA's code goes by its own, CW.
  const iso = found.iso === 'AN' ? 'CW' : found.iso;
  return Object.entries(FIFA_TO_ISO).find(([, country]) => country === iso)?.[0] ?? null;
}

// -- the international friendlies -----------------------------------------------------------------

/**
 * An international friendly and its places (Samer, 9 Dec 2026: "as we increase national teams int
 * friendlies standings need to increase"). What the files say (CONFIRMED from data): stock has two
 * competitions of `comp_type INTERFRIENDLY`, C900 for men and C901 for women (`is_women_competition
 * true`), each one stage with one group that no task fills: the game puts the national teams in it
 * itself (CLAUDE.md §4.5). Its group has a place for every national team of its kind: 51 for the 51
 * men's teams of list 78 of teamnationlinks.txt, 18 for the 18 women's of list 2136.
 */
export interface FriendlyPlaces {
  /** The competition and its one group, by their working ids. */
  competition: number;
  group: number;
  women: boolean;
  /** Its places (its rows of standings.txt) before and after `fitFriendlies`. */
  before: number;
  after: number;
  /** The national teams of its kind in the database: the rows of that kind's list in teamnationlinks.txt. */
  teams: number;
}

/** The list of national teams of one kind: the international league of leagues.txt for men, or for women. */
function nationalList(db: Db, women: boolean): number | null {
  const leagues = db.tables.get('leagues');
  if (!leagues) return null;
  const row = leagues.rows.find((r) => r[at(leagues, 'isinternationalleague')] === '1' && r[at(leagues, 'iswomencompetition')] === (women ? '1' : '0'));
  return row ? toInt(row[at(leagues, 'leagueid')]) : null;
}

/** How many national teams of one kind the database has (stock: 51 men's, 18 women's). Null when its tables cannot say. */
export function nationalTeamCount(db: Db, women: boolean): number | null {
  const list = nationalList(db, women);
  const links = db.tables.get('teamnationlinks');
  if (list === null || !links) return null;
  return links.rows.filter((r) => toInt(r[at(links, 'leagueid')]) === list).length;
}

/**
 * The international friendlies of a model, each with how many places it has and how many it needs: one for every
 * national team of its kind. A friendly that is not one stage with one group is passed over. Nothing is changed.
 */
export function friendlyPlaces(model: Model, db: Db): FriendlyPlaces[] {
  const out: FriendlyPlaces[] = [];
  for (const node of model.nodes.values()) {
    if (node.level !== LEVEL.COMP || setting(model, node.id, 'comp_type') !== 'INTERFRIENDLY') continue;
    const women = (setting(model, node.id, 'is_women_competition') ?? '').trim().toLowerCase() === 'true';
    const teams = nationalTeamCount(db, women);
    const groups = node.children.flatMap((stage) => model.nodes.get(stage)?.children ?? []).filter((g) => model.nodes.get(g)?.level === LEVEL.GROUP);
    if (teams === null || node.children.length !== 1 || groups.length !== 1) continue;
    const places = slotCount(model, groups[0]!);
    out.push({ competition: node.id, group: groups[0]!, women, before: places, after: Math.max(places, teams), teams });
  }
  return out;
}

/**
 * Gives every international friendly the places it is short of, one for each national team of its kind, after
 * the ones it has (positions go on from its last). It never takes a place away. In place; returns what it did.
 */
export function fitFriendlies(model: Model, db: Db): FriendlyPlaces[] {
  const fits = friendlyPlaces(model, db);
  for (const f of fits) {
    if (f.after > f.before) addRows(model, 'standings', Array.from({ length: f.after - f.before }, (_, i) => [f.group, f.before + i]));
  }
  return fits;
}
