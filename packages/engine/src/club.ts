/**
 * A club written into FET's database tables (CLAUDE.md §4B). Samer's approach: a new club is
 * made through FET's tables, as a copy of a club that exists ("the like-club") with an id and
 * names of its own. Every table that is keyed by a team gets a row.
 *
 * What each table gets was read off the stock tables; what a cell means is known only where
 * its name says it. So the rule is the one for nations and leagues: copy what exists, and
 * change only the cells that are the new club's own.
 *
 *  - `teams`: the like-club's row with its own `teamid`, `assetid` and `teamname`, its own
 *    colours and founding year when they are known, and the captain and the set-piece takers
 *    pointed at its own players. `assetid` is its own team id, as it is for all 870 teams of
 *    stock (CONFIRMED, Samer, 9 Dec 2026: "also change that assetids for the teams are not
 *    the same as the team ids for the teams"). From 3 to 9 Dec 2026 it was the like-club's,
 *    by his answers of 3 and 8 Dec. The game names a club's badge by it (`l<id>`), which an
 *    export writes (crests.json). Everything else (ratings, prestige, city, rival, stadium
 *    details) is the like-club's.
 *  - `leagueteamlinks`: stock has one row per team, in `artificialkey` order. The new row is
 *    the like-club's with the next key, its league (also as the league of the season before:
 *    813 of the 870 stock rows have the two the same), its place in the table as the season
 *    starts, and the cells that count this season's games set to 0.
 *  - `teamstadiumlinks`, `defaultteamdata`, `default_teamsheets`: one row per team in `teamid`
 *    order. The like-club's row goes where the new id belongs. So the club plays in the
 *    like-club's stadium.
 *  - `teamkits`: the like-club's rows (one per kit) with new `teamkitid`s and the new team in
 *    `teamtechid`. Stock keeps the table by team and kit type. A kit of the club's own
 *    (`ClubSpec.kits`, CLAUDE.md §10, KITS.md) is written only when it has all its pieces:
 *    then its row, the sample kit's row with the colours of its design (`paintedKitRows` in
 *    kits.ts), takes the place of the like-club's row for its slot. A kit that still needs a
 *    piece writes nothing, and its slot keeps the like-club's row.
 *  - `formations`, `default_mentalities`: the like-club's row with the next `formationid` /
 *    `mentalityid`, at the end (both files are in the order of that id).
 *  - `players`: every player of the squad is a copy of a player of the like-club, with a new
 *    `playerid`, his own names and country when they are known, and a generic head
 *    (CONFIRMED, Samer, 3 Dec 2026): the head cells are set the way all 17,420 generic-face
 *    players of stock have them. What the two main cells mean is Claude's reading of the
 *    data, not confirmed. His abilities and looks are the like-player's.
 *  - `teamplayerlinks`: one row per player, the like-player's with new keys, the shirt number
 *    and nothing scored yet.
 *  - `playernames`: a name that is in the table is used (stock has no name twice); a new one
 *    gets the next `nameid`.
 *
 * New row keys (`artificialkey`, `teamkitid`, `formationid`, `mentalityid`, `nameid`) are
 * the next after the highest in the table. Whether the game or FET has an upper limit for
 * any of them is not known (CLAUDE.md §12 item 1).
 *
 * Nothing is changed in place: the database that comes back shares every table and every
 * row that was not touched with the one passed in (CLAUDE.md §0.2).
 */
import { columnIndex, replaceTables, type Db, type Table } from './db.ts';
import { paintedKitRows, type ClubKits } from './kits.ts';
import type { Model } from './model.ts';
import {
  ageOn, ATTRIBUTES, attributesOf, cardNumbersOf, CARD_NUMBERS, moveToRating, overallOf, potentialFor, TEAM_RATING_COLUMNS, teamRatings, type ElevenPlace,
} from './ratings.ts';
import { SETTING_KINDS, TASK_COL, TASKS } from './schema.ts';
import { toInt } from './util.ts';

/** Every table a club has rows in. `addClub` needs all of them loaded. */
export const CLUB_TABLES = [
  'teams', 'leagueteamlinks', 'teamstadiumlinks', 'teamkits', 'formations', 'default_mentalities', 'default_teamsheets', 'defaultteamdata',
  'teamplayerlinks', 'players', 'playernames',
] as const;

const CLUB_TABLE_NAMES: ReadonlySet<string> = new Set(CLUB_TABLES);

/** True for the tables `addClub` reads and writes (by file name without `.txt`, any letter case). */
export function isClubTable(name: string): boolean {
  return CLUB_TABLE_NAMES.has(name.toLowerCase());
}

/** The tables of `CLUB_TABLES` that a database does not have. Empty when a club can be made. */
export function missingClubTables(db: Db): string[] {
  return CLUB_TABLES.filter((name) => !db.tables.has(name));
}

/**
 * New clubs are numbered from here (CLAUDE.md §4B, Samer: "use the biggest free space"). Over
 * every table that holds a team id the largest unused block is 16832 to 100080.
 */
export const FIRST_NEW_TEAM_ID = 20000;
/**
 * New players are numbered from here (Samer, 3 Dec 2026). Stock has no player from 88151 to
 * 116023; the block is inside the range of the game's own ids, so a title update that adds
 * real players above the highest id cannot collide with it.
 */
export const FIRST_NEW_PLAYER_ID = 88151;

/** Every column that holds a team id, in the tables a database may have loaded. */
const TEAM_ID_COLUMNS: readonly (readonly [table: string, column: string])[] = [
  ['teams', 'teamid'], ['teams', 'rivalteam'], ['leagueteamlinks', 'teamid'], ['teamstadiumlinks', 'teamid'], ['teamkits', 'teamtechid'],
  ['formations', 'teamid'], ['default_mentalities', 'teamid'], ['default_teamsheets', 'teamid'], ['defaultteamdata', 'teamid'], ['teamplayerlinks', 'teamid'],
  ['teamnationlinks', 'teamid'], ['stadiums', 'hometeamid'],
];
/** Every column that holds a player's own id. (A team sheet names players too, but only players of a squad.) */
const PLAYER_ID_COLUMNS: readonly (readonly [table: string, column: string])[] = [
  ['players', 'playerid'], ['teamplayerlinks', 'playerid'], ['editedplayernames', 'playerid'],
];

function idsIn(db: Db, columns: readonly (readonly [string, string])[]): Set<number> {
  const out = new Set<number>();
  for (const [name, col] of columns) {
    const table = db.tables.get(name);
    const at = table ? columnIndex(table, col) : -1;
    if (!table || at === -1) continue;
    for (const row of table.rows) {
      const id = toInt(row[at]);
      if (!Number.isNaN(id)) out.add(id);
    }
  }
  return out;
}

/**
 * Every team id that is in use: in any loaded table that holds one (teamkits.txt alone names
 * 1,633 teams, more than the 870 of teams.txt) and, with a model, in compdata (`FillWithTeam`,
 * `info_special_team_id`, initteams). A new club takes an id that is not in here.
 */
export function usedTeamIds(db: Db, model?: Model): Set<number> {
  const out = idsIn(db, TEAM_ID_COLUMNS);
  if (!model) return out;
  const add = (cell: string | undefined): void => {
    const id = toInt(cell);
    if (!Number.isNaN(id)) out.add(id);
  };
  for (const row of model.rows.tasks) for (const col of TASKS[row[TASK_COL.action] ?? '']?.teamParams ?? []) add(row[col]);
  for (const row of model.rows.settings) if (SETTING_KINDS.get(row[1] ?? '') === 'team-id') add(row[2]);
  for (const row of model.rows.initteams) add(row[2]);
  return out;
}

/** Every player id that is in use in the loaded tables. A new player takes an id that is not in here. */
export function usedPlayerIds(db: Db): Set<number> {
  return idsIn(db, PLAYER_ID_COLUMNS);
}

/** The `count` lowest ids from `from` up that are not in `used`. */
export function freeIds(used: { has(id: number): boolean }, from: number, count: number): number[] {
  const out: number[] = [];
  for (let id = from; out.length < count; id++) if (!used.has(id)) out.push(id);
  return out;
}

/** A team sheet (`default_teamsheets`): places 0 to 10 are the eleven, 11 to 22 the bench, the rest the reserves. */
export const SHEET_ELEVEN = 11;
export const SHEET_BENCH_END = 23;

/** `position` of a reserve in `teamplayerlinks` (28 is a substitute; lower numbers are places in the eleven). */
export const LINK_RESERVE = '29';

/** The cells of `teams` and of a team sheet that hold a player: the captain and who takes what. */
export const TAKERS = [
  'captainid', 'penaltytakerid', 'freekicktakerid', 'leftfreekicktakerid', 'rightfreekicktakerid', 'leftcornerkicktakerid', 'rightcornerkicktakerid', 'longkicktakerid',
] as const;

/** `leagueteamlinks`: what counts this season's games. A club that is new has played none. */
const GAME_COUNTERS = [
  'nummatchesplayed', 'homewins', 'homedraws', 'homelosses', 'homegf', 'homega', 'awaywins', 'awaydraws', 'awaylosses', 'awaygf', 'awayga',
  'points', 'teamform', 'teamshortform', 'teamlongform', 'lastgameresult', 'highestpossible', 'highestprobable',
] as const;

/** `leagueteamlinks`: 1 in the 19 stock leagues that have a clean table and no game played, 0 in the other 18 that have not kicked off. */
const UNBEATEN_FLAGS = ['yettowin', 'unbeatenleague', 'unbeatenhome', 'unbeatenaway'] as const;

/** `teamplayerlinks`: what a player did this season. Nothing yet. */
const PLAYER_COUNTERS = [
  'isamongtopscorers', 'isamongtopscorersinteam', 'leaguegoals', 'leaguegoalsprevmatch', 'leaguegoalsprevthreematches', 'istopscorer', 'leagueappearances',
  'yellows', 'reds', 'injury',
] as const;

/**
 * `players`: the head of a generic-face player. All 17,420 players of stock with
 * `hashighqualityhead 0` and `headclasscode 1` have exactly these values; `headassetid`, the
 * sixth head cell, is the player's own id (as in 21,602 of the 21,623 rows).
 */
const GENERIC_HEAD: readonly (readonly [column: string, value: string])[] = [
  ['hashighqualityhead', '0'], ['headclasscode', '1'], ['headvariation', '0'], ['facepsdlayer0', '0'], ['facepsdlayer1', '0'],
];

/** `commentaryid` of a name the commentators do not say: 38,184 of the 43,066 stock names have it. */
const NO_COMMENTARY = '900000';

export interface PlayerName {
  first: string;
  last: string;
  /** The one name he is known by ("Zizo"). The game shows it in place of first and last name. */
  common?: string;
  /** What his shirt says. Left out: the common name, else the last name. */
  jersey?: string;
}

export interface ClubPlayerSpec {
  /** `playerid` of a player of the like-club: this player is a copy of him, and takes his place on the team sheet. */
  like: number;
  /** The new player's own id; for a player the tables have (`existing`), his id. */
  playerId: number;
  /**
   * True for a player the tables already have, a player of the game or of a made club: he takes the
   * like-player's place on the team sheet and keeps everything of his own, and nothing is copied.
   * A national team's players are such players, who stay in their clubs (every one of stock's 51 men's
   * national teams has only players who are in another team as well). Not given with `name`,
   * `nationality`, `model`, `rating` or `born`, which are his.
   */
  existing?: boolean;
  /** His date of birth as players.txt keeps it (days from 14 October 1582). Left out, the like-player's. */
  born?: number;
  /** The number on his shirt, 1 to 99. No two players of the squad share one. */
  number: number;
  /** His names. Left out, he has the like-player's. */
  name?: PlayerName;
  /** `nationid` of his country. Left out, the like-player's. */
  nationality?: number;
  /**
   * `playerid` of his model player (PLAYERS.md §4.2): a player of the game of the like-player's
   * main position, whose abilities he takes, moved to `rating`. Left out, he has the
   * like-player's abilities, as every made player had until 9 Dec 2026.
   */
  model?: number;
  /** His rating, 1 to 99: his attributes are moved so that his position's sum gives it. Given with `model`, and only with it. */
  rating?: number;
  /**
   * True for a filler (Samer, 10 Dec 2026; fillers.ts): a made-up player where the real list has
   * nobody, with a name mixed from real players of the team's country. He is written like every made
   * player; the mark is for the screens. Not given with `existing`.
   */
  filler?: true;
}

/**
 * The cells a made player takes from his model player (PLAYERS.md §4.2): how he plays. His
 * attributes, skill moves, weak foot, foot, traits, roles, other positions, height and weight.
 */
export const MODEL_CELLS: readonly string[] = [
  ...ATTRIBUTES, 'skillmoves', 'skillmoveslikelihood', 'weakfootabilitytypecode', 'preferredfoot', 'trait1', 'trait2', 'icontrait1', 'icontrait2',
  'role1', 'role2', 'role3', 'role4', 'role5', 'role6', 'role7', 'role8', 'role9',
  'preferredposition2', 'preferredposition3', 'preferredposition4', 'preferredposition5', 'preferredposition6', 'preferredposition7', 'height', 'weight',
];

export interface ClubSpec {
  /** The new club's id. New clubs are numbered from 20000 (CLAUDE.md §4B). */
  teamId: number;
  /** `teamid` of an existing club. Its rows are copied. */
  like: number;
  /** `teamname` of teams.txt. The names the game shows are language strings (`TeamName_<id>` and its short forms). */
  name: string;
  /** The league it plays in. It has to be in leagues.txt when that table is loaded. */
  leagueId: number;
  /** Its place in the league's table as the season starts, from 1 (`currenttableposition`; CLAUDE.md §4.5). */
  tablePosition: number;
  /** Where it finished last season (`previousyeartableposition`). Left out, the like-club's place. */
  lastPosition?: number;
  /** True when it won its league last season (`champion`). */
  champion?: boolean;
  /**
   * The league it finished last season in (`prevleagueid`), when that is another league than the
   * one it plays in: it came up or went down. Left out, its own league. Stock has it so for every
   * club that changed league (57 of its 870 teams): the three that came up to the Premier League
   * have the Championship there, with their places in it.
   */
  lastLeagueId?: number;
  /** Up to three colours as `#rrggbb`, the main one first (`teamcolor1` to `teamcolor3`). A colour that is left out stays the like-club's. */
  colors?: readonly string[];
  /** The year it was founded. Left out, the like-club's. */
  founded?: number;
  /** `teamid` of its rival. Left out, the like-club's rival. */
  rival?: number;
  /**
   * Its own kits (CLAUDE.md §10, KITS.md). Left out, it has the like-club's kit rows under ids
   * of its own. A kit that has all its pieces has a row made from the sample kit's row in
   * place of the like-club's row for its slot; the kit maker (tools/kits) paints the textures
   * that go with it. A kit that still needs a piece is kept here and writes nothing.
   */
  kits?: ClubKits;
  /**
   * Its players. Each is a copy of a player of the like-club. The first copy of a like-player
   * takes his place on the team sheet and in the tactics; a further copy is a reserve. Every
   * player of the like-club's eleven and bench has to be copied, or the sheet would have a hole.
   */
  squad: readonly ClubPlayerSpec[];
  /**
   * Work its eight team ratings out from its eleven (PLAYERS.md §4.3). Left out: when one of its
   * players has a model player, as for every made club since 9 Dec 2026; else they stay the
   * like-club's.
   */
  rateTeam?: boolean;
  /** `playerid` of its captain, a player of the squad, in place of the one who stands in for the like-club's captain. */
  captain?: number;
  /**
   * The patch its kits of its own wear on the right sleeve (`jerseyrightsleevebadge`). Left out, its
   * league's id (Samer, 6 Dec 2026). A national team's is 0, as on every kit of stock's national teams.
   */
  sleeve?: number;
}

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const COLOR = /^#[0-9a-fA-F]{6}$/;

function fail(msg: string): never {
  throw new Error(`addClub: ${msg}`);
}

function column(t: Table, name: string): number {
  const i = columnIndex(t, name);
  return i === -1 ? fail(`${t.name}.txt has no "${name}" column`) : i;
}

/** The one row of a table that belongs to a team. */
function rowOf(t: Table, col: number, team: number, what: string): string[] {
  const rows = t.rows.filter((r) => toInt(r[col]) === team);
  if (rows.length === 0) fail(`team ${team} has no row in ${t.name}.txt, so there is no ${what} to copy. Pick another club to make it like`);
  if (rows.length > 1) fail(`team ${team} has ${rows.length} rows in ${t.name}.txt; a club is copied only when it has one`);
  return rows[0]!;
}

const highest = (t: Table, col: number): number => t.rows.reduce((max, r) => Math.max(max, toInt(r[col]) || 0), -1);

/**
 * `rows` with `added` put in. Each new row goes in front of the first row with a higher key,
 * which is where it belongs in a table that stock keeps in key order.
 */
function insertByKey(rows: readonly string[][], added: readonly string[][], col: number): string[][] {
  const out = [...rows];
  const keys = out.map((r) => toInt(r[col]));
  for (const row of [...added].sort((a, b) => toInt(a[col]) - toInt(b[col]))) {
    const key = toInt(row[col]);
    let at = keys.findIndex((k) => k > key);
    if (at === -1) at = out.length;
    out.splice(at, 0, row);
    keys.splice(at, 0, key);
  }
  return out;
}

function oneLine(text: unknown, what: string): string {
  const value = typeof text === 'string' ? text.trim() : '';
  if (value === '') fail(`${what} is empty`);
  if (/[\t\r\n]/.test(value)) fail(`${what} contains a tab or a line break, which the table cannot hold`);
  return value;
}

/** The tables as they will be. Checks everything first. */
function plan(db: Db, spec: ClubSpec): Table[] {
  const missing = missingClubTables(db);
  if (missing.length > 0) {
    fail(`a club has rows in ${CLUB_TABLES.length} tables, and ${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not loaded`);
  }
  const get = (name: (typeof CLUB_TABLES)[number]): Table => db.tables.get(name)!;
  const teams = get('teams');
  const links = get('leagueteamlinks');
  const stadiums = get('teamstadiumlinks');
  const kits = get('teamkits');
  const formations = get('formations');
  const mentalities = get('default_mentalities');
  const sheets = get('default_teamsheets');
  const teamData = get('defaultteamdata');
  const squads = get('teamplayerlinks');
  const players = get('players');
  const names = get('playernames');

  // ---- the club itself ----
  if (!isInt(spec.teamId) || spec.teamId < 1) fail(`the team id must be a whole number from 1, got ${JSON.stringify(spec.teamId)}`);
  if (!isInt(spec.like)) fail(`"like" must be the id of an existing club, got ${JSON.stringify(spec.like)}`);
  const name = oneLine(spec.name, 'the name of the club');
  if (!isInt(spec.leagueId) || spec.leagueId < 1) fail(`the league must be a league id, got ${JSON.stringify(spec.leagueId)}`);
  if (db.leagueIds && !db.leagueIds.has(spec.leagueId)) fail(`league ${spec.leagueId} is not in leagues.txt. Write the league first`);
  if (!isInt(spec.tablePosition) || spec.tablePosition < 1) fail(`the place in the table must be 1 or more, got ${JSON.stringify(spec.tablePosition)}`);
  if (spec.lastPosition !== undefined && (!isInt(spec.lastPosition) || spec.lastPosition < 1)) fail(`last season's place must be 1 or more, got ${JSON.stringify(spec.lastPosition)}`);
  if (spec.lastLeagueId !== undefined) {
    if (!isInt(spec.lastLeagueId) || spec.lastLeagueId < 1) fail(`last season's league must be a league id, got ${JSON.stringify(spec.lastLeagueId)}`);
    if (db.leagueIds && !db.leagueIds.has(spec.lastLeagueId)) fail(`league ${spec.lastLeagueId}, where it finished last season, is not in leagues.txt. Write the league first`);
  }
  if (spec.founded !== undefined && (!isInt(spec.founded) || spec.founded < 1)) fail(`the founding year must be a year, got ${JSON.stringify(spec.founded)}`);
  if (spec.rival !== undefined && (!isInt(spec.rival) || spec.rival < 1)) fail(`the rival must be a team id, got ${JSON.stringify(spec.rival)}`);
  const colors: readonly unknown[] = spec.colors === undefined ? [] : Array.isArray(spec.colors) ? spec.colors : fail('"colors" must be a list of colours');
  if (colors.length > 3) fail(`a club has three colours, got ${colors.length}`);
  for (const c of colors) if (typeof c !== 'string' || !COLOR.test(c)) fail(`${JSON.stringify(c)} is not a colour; write it as #rrggbb`);

  const teamAt = column(teams, 'teamid');
  const own = teams.rows.find((r) => toInt(r[teamAt]) === spec.teamId);
  if (own) fail(`team ${spec.teamId} is already in teams.txt (${own[column(teams, 'teamname')] ?? ''})`);
  // A team id can be in use where teams.txt does not know it: teamkits alone names 1,633 teams (CLAUDE.md §4B).
  const teamColumns: readonly (readonly [Table, string])[] = [
    [links, 'teamid'], [stadiums, 'teamid'], [kits, 'teamtechid'], [formations, 'teamid'], [mentalities, 'teamid'], [sheets, 'teamid'], [teamData, 'teamid'], [squads, 'teamid'],
  ];
  for (const [t, col] of teamColumns) {
    const at = column(t, col);
    if (t.rows.some((r) => toInt(r[at]) === spec.teamId)) fail(`team id ${spec.teamId} is already used in ${t.name}.txt. Take another id`);
  }
  const likeTeam = teams.rows.find((r) => toInt(r[teamAt]) === spec.like) ?? fail(`there is no club ${spec.like} in teams.txt to make it like`);

  // ---- the like-club's rows ----
  const likeLink = rowOf(links, column(links, 'teamid'), spec.like, 'league row');
  const likeStadium = rowOf(stadiums, column(stadiums, 'teamid'), spec.like, 'stadium');
  const likeFormation = rowOf(formations, column(formations, 'teamid'), spec.like, 'formation');
  const likeMentality = rowOf(mentalities, column(mentalities, 'teamid'), spec.like, 'tactics row');
  const likeSheet = rowOf(sheets, column(sheets, 'teamid'), spec.like, 'team sheet');
  const likeData = rowOf(teamData, column(teamData, 'teamid'), spec.like, 'team data');
  const kitTeam = column(kits, 'teamtechid');
  const likeKits = kits.rows.filter((r) => toInt(r[kitTeam]) === spec.like);
  if (likeKits.length === 0) fail(`team ${spec.like} has no kits in teamkits.txt. Pick another club to make it like`);

  const squadAt = {
    team: column(squads, 'teamid'), player: column(squads, 'playerid'), key: column(squads, 'artificialkey'), number: column(squads, 'jerseynumber'), position: column(squads, 'position'),
  };
  /** The like-club's players: his row in teamplayerlinks, by his id. */
  const likeLinks = new Map<number, string[]>();
  for (const r of squads.rows) if (toInt(r[squadAt.team]) === spec.like) likeLinks.set(toInt(r[squadAt.player]), r);
  const playerAt = column(players, 'playerid');
  const playerRows = new Map<number, string[]>();
  for (const r of players.rows) playerRows.set(toInt(r[playerAt]), r);

  // ---- the squad ----
  const squad: readonly unknown[] = Array.isArray(spec.squad) ? spec.squad : fail('"squad" must be the list of its players');
  /** The first copy of each like-player: he takes the like-player's place. */
  const copyOf = new Map<number, number>();
  const newIds = new Set<number>();
  const numbers = new Map<number, number>();
  const usedInSquads = new Set(squads.rows.map((r) => toInt(r[squadAt.player])));
  const entries = squad.map((raw, i) => {
    const at = `player ${i + 1} of the squad`;
    if (typeof raw !== 'object' || raw === null) fail(`${at} must be an object`);
    const p = raw as ClubPlayerSpec;
    if (!isInt(p.like) || !likeLinks.has(p.like)) fail(`${at}: ${JSON.stringify(p.like)} is not a player of club ${spec.like}, so he cannot be copied from it`);
    if (!playerRows.has(p.like)) fail(`${at}: player ${p.like} is in the squad of club ${spec.like} but not in players.txt`);
    if (!isInt(p.playerId) || p.playerId < 1) fail(`${at}: the player id must be a whole number from 1, got ${JSON.stringify(p.playerId)}`);
    if (newIds.has(p.playerId)) fail(`${at}: player id ${p.playerId} is in the squad twice`);
    if (p.existing !== undefined && p.existing !== true) fail(`${at}: "existing" is true or left out`);
    if (p.filler !== undefined && p.filler !== true) fail(`${at}: "filler" is true or left out`);
    if (p.filler && p.existing) fail(`${at}: a filler is a made-up player, so he is not a player of the tables`);
    if (p.existing) {
      // A player the tables have: he stands in the like-player's place and everything else is his.
      if (!playerRows.has(p.playerId)) fail(`${at}: player ${p.playerId} is not in players.txt`);
      if (p.name !== undefined || p.nationality !== undefined || p.model !== undefined || p.rating !== undefined || p.born !== undefined) {
        fail(`${at}: player ${p.playerId} is a player of the tables, so his names, country, abilities and birth date are his own`);
      }
    } else {
      if (playerRows.has(p.playerId)) fail(`${at}: player ${p.playerId} is already in players.txt. Take another id`);
      if (usedInSquads.has(p.playerId)) fail(`${at}: player id ${p.playerId} is already used in teamplayerlinks.txt. Take another id`);
    }
    if (p.born !== undefined && (!isInt(p.born) || p.born < 1 || p.born > 999999)) fail(`${at}: the birth date must be a day as players.txt keeps it, got ${JSON.stringify(p.born)}`);
    if (!isInt(p.number) || p.number < 1 || p.number > 99) fail(`${at}: the shirt number must be 1 to 99, got ${JSON.stringify(p.number)}`);
    const sameNumber = numbers.get(p.number);
    if (sameNumber !== undefined) fail(`${at}: number ${p.number} is already worn by player ${sameNumber} of the squad`);
    if (p.nationality !== undefined && (!isInt(p.nationality) || p.nationality < 0)) fail(`${at}: the country must be a nation id, got ${JSON.stringify(p.nationality)}`);
    if ((p.model === undefined) !== (p.rating === undefined)) fail(`${at}: a model player and a rating go together; give both or neither`);
    if (p.model !== undefined) {
      if (!isInt(p.model) || !playerRows.has(p.model)) fail(`${at}: his model player ${JSON.stringify(p.model)} is not in players.txt`);
      if (!isInt(p.rating) || p.rating < 1 || p.rating > 99) fail(`${at}: his rating must be 1 to 99, got ${JSON.stringify(p.rating)}`);
    }
    let named: Required<PlayerName> | undefined;
    if (p.name !== undefined) {
      if (typeof p.name !== 'object' || p.name === null) fail(`${at}: "name" must be an object with a first and a last name`);
      const first = oneLine(p.name.first, `${at}: his first name`);
      const last = oneLine(p.name.last, `${at}: his last name`);
      const common = p.name.common === undefined || p.name.common.trim() === '' ? '' : oneLine(p.name.common, `${at}: the name he is known by`);
      const jersey = p.name.jersey === undefined || p.name.jersey.trim() === '' ? (common === '' ? last : common) : oneLine(p.name.jersey, `${at}: the name on his shirt`);
      named = { first, last, common, jersey };
    }
    newIds.add(p.playerId);
    numbers.set(p.number, p.playerId);
    if (!copyOf.has(p.like)) copyOf.set(p.like, p.playerId);
    return { like: p.like, playerId: p.playerId, number: p.number, nationality: p.nationality, name: named, model: p.model, rating: p.rating, existing: p.existing === true, born: p.born };
  });
  if (spec.captain !== undefined && !newIds.has(spec.captain)) fail(`its captain ${JSON.stringify(spec.captain)} is not a player of its squad`);
  if (spec.rateTeam !== undefined && typeof spec.rateTeam !== 'boolean') fail('"rateTeam" is true or false');

  // ---- the team sheet: who stands where ----
  const sheetAt: number[] = [];
  for (let i = 0; ; i++) {
    const at = columnIndex(sheets, `playerid${i}`);
    if (at === -1) break;
    sheetAt.push(at);
  }
  if (sheetAt.length < SHEET_BENCH_END) fail(`${sheets.name}.txt has ${sheetAt.length} player columns; a team sheet has at least ${SHEET_BENCH_END}`);
  /** The like-player's copy, for a cell that names a player of the like-club; the cell as it is otherwise (-1 is "nobody"). */
  const mapped = (cell: string | undefined, where: string): string => {
    const id = toInt(cell);
    if (!likeLinks.has(id)) return cell ?? '';
    const copy = copyOf.get(id);
    if (copy === undefined) fail(`player ${id} of club ${spec.like} is ${where}, and nobody of the squad is a copy of him`);
    return String(copy);
  };
  const sheet = [...likeSheet];
  const placed = new Set<number>();
  for (let i = 0; i < SHEET_BENCH_END; i++) {
    const at = sheetAt[i]!;
    sheet[at] = mapped(likeSheet[at], i < SHEET_ELEVEN ? 'in its eleven' : 'on its bench');
    placed.add(toInt(sheet[at]));
  }
  // The reserves: the like-club's reserves that were copied, in its order, then everybody the sheet does not have yet.
  const reserves: number[] = [];
  for (let i = SHEET_BENCH_END; i < sheetAt.length; i++) {
    const copy = copyOf.get(toInt(likeSheet[sheetAt[i]!]));
    if (copy !== undefined && !placed.has(copy)) {
      reserves.push(copy);
      placed.add(copy);
    }
  }
  for (const p of entries) {
    if (placed.has(p.playerId)) continue;
    reserves.push(p.playerId);
    placed.add(p.playerId);
  }
  const room = sheetAt.length - SHEET_BENCH_END;
  if (reserves.length > room) {
    fail(`a team sheet has room for ${sheetAt.length} players (the eleven, ${SHEET_BENCH_END - SHEET_ELEVEN} on the bench and ${room} more), and this squad has ${reserves.length} in reserve`);
  }
  for (let i = SHEET_BENCH_END; i < sheetAt.length; i++) sheet[sheetAt[i]!] = String(reserves[i - SHEET_BENCH_END] ?? -1);
  for (const taker of TAKERS) {
    const at = column(sheets, taker);
    sheet[at] = mapped(likeSheet[at], `named on its team sheet (${taker})`);
  }
  if (spec.captain !== undefined) sheet[column(sheets, 'captainid')] = String(spec.captain);
  sheet[column(sheets, 'teamid')] = String(spec.teamId);

  // ---- teams ----
  const team = [...likeTeam];
  team[teamAt] = String(spec.teamId);
  // Its own id, as every team of stock has (Samer, 9 Dec 2026). Until then the like-club's.
  team[column(teams, 'assetid')] = String(spec.teamId);
  team[column(teams, 'teamname')] = name;
  colors.forEach((c, i) => {
    const hex = (c as string).slice(1);
    for (const [part, from] of [['r', 0], ['g', 2], ['b', 4]] as const) team[column(teams, `teamcolor${i + 1}${part}`)] = String(parseInt(hex.slice(from, from + 2), 16));
  });
  if (spec.founded !== undefined) team[column(teams, 'foundationyear')] = String(spec.founded);
  if (spec.rival !== undefined) team[column(teams, 'rivalteam')] = String(spec.rival);
  for (const taker of TAKERS) {
    const at = column(teams, taker);
    team[at] = mapped(likeTeam[at], `named in teams.txt (${taker})`);
  }
  if (spec.captain !== undefined) team[column(teams, 'captainid')] = String(spec.captain);

  // ---- leagueteamlinks ----
  const link = [...likeLink];
  const linkKey = column(links, 'artificialkey');
  const played = toInt(likeLink[column(links, 'nummatchesplayed')]) !== 0;
  link[linkKey] = String(highest(links, linkKey) + 1);
  link[column(links, 'teamid')] = String(spec.teamId);
  link[column(links, 'leagueid')] = String(spec.leagueId);
  link[column(links, 'prevleagueid')] = String(spec.lastLeagueId ?? spec.leagueId);
  link[column(links, 'currenttableposition')] = String(spec.tablePosition);
  if (spec.lastPosition !== undefined) link[column(links, 'previousyeartableposition')] = String(spec.lastPosition);
  link[column(links, 'champion')] = spec.champion === true ? '1' : '0';
  for (const counter of GAME_COUNTERS) link[column(links, counter)] = '0';
  // A like-club that has played carries its results in these four. A club that has not played is unbeaten and yet to win.
  if (played) for (const flag of UNBEATEN_FLAGS) link[column(links, flag)] = '1';

  // ---- one row per team: stadium, team data, formation, tactics ----
  const stadium = [...likeStadium];
  stadium[column(stadiums, 'teamid')] = String(spec.teamId);
  const data = [...likeData];
  data[column(teamData, 'teamid')] = String(spec.teamId);
  const formation = [...likeFormation];
  const formationKey = column(formations, 'formationid');
  formation[formationKey] = String(highest(formations, formationKey) + 1);
  formation[column(formations, 'teamid')] = String(spec.teamId);
  const mentality = [...likeMentality];
  const mentalityKey = column(mentalities, 'mentalityid');
  mentality[mentalityKey] = String(highest(mentalities, mentalityKey) + 1);
  mentality[column(mentalities, 'teamid')] = String(spec.teamId);
  for (let i = 0; i < SHEET_ELEVEN; i++) {
    const at = column(mentalities, `playerid${i}`);
    mentality[at] = mapped(likeMentality[at], 'in the eleven of its tactics');
  }

  // ---- kits ----
  // The like-club's rows under the new team. A real kit of its own (all its pieces, KITS.md)
  // takes the place of the like-club's row for its slot, or is one more row when the like-club
  // has none for that slot. In slot order, as stock keeps a team's kits, with the next ids.
  const kitKey = column(kits, 'teamkitid');
  const kitSlot = column(kits, 'teamkittypetechid');
  const firstKit = highest(kits, kitKey) + 1;
  let real: { slot: number; row: string[] }[] = [];
  if (spec.kits !== undefined) {
    try {
      real = paintedKitRows(kits, { teamId: spec.teamId, like: spec.like, leagueId: spec.sleeve ?? spec.leagueId, kits: spec.kits });
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
  }
  const ownSlots = new Set(real.map((k) => k.slot));
  const kept = likeKits
    .filter((r) => !ownSlots.has(toInt(r[kitSlot])))
    .map((r) => {
      const kit = [...r];
      kit[kitTeam] = String(spec.teamId);
      return { slot: toInt(r[kitSlot]), row: kit };
    });
  const newKits = [...kept, ...real]
    .sort((a, b) => a.slot - b.slot)
    .map(({ row }, i) => {
      const kit = [...row];
      kit[kitKey] = String(firstKit + i);
      return kit;
    });
  // Stock keeps the kits by team and, within a team, by kit slot: the block goes in front of the first team with a higher id.
  const kitRows = [...kits.rows];
  const kitsAt = kitRows.findIndex((r) => toInt(r[kitTeam]) > spec.teamId);
  kitRows.splice(kitsAt === -1 ? kitRows.length : kitsAt, 0, ...newKits);

  // ---- players and their names ----
  const nameAt = { id: column(names, 'nameid'), commentary: column(names, 'commentaryid'), name: column(names, 'name') };
  const nameIds = new Map<string, string>();
  for (const r of names.rows) if (!nameIds.has(r[nameAt.name] ?? '')) nameIds.set(r[nameAt.name] ?? '', r[nameAt.id] ?? '');
  const newNames: string[][] = [];
  let nextName = highest(names, nameAt.id) + 1;
  const nameId = (text: string): string => {
    const known = nameIds.get(text);
    if (known !== undefined) return known;
    const row = names.header.map(() => '');
    row[nameAt.id] = String(nextName++);
    row[nameAt.commentary] = NO_COMMENTARY;
    row[nameAt.name] = text;
    newNames.push(row);
    nameIds.set(text, row[nameAt.id]!);
    return row[nameAt.id]!;
  };
  const at = {
    first: column(players, 'firstnameid'), last: column(players, 'lastnameid'), common: column(players, 'commonnameid'), jersey: column(players, 'playerjerseynameid'),
    nationality: column(players, 'nationality'), headAsset: column(players, 'headassetid'), birthdate: column(players, 'birthdate'),
  };
  const head = GENERIC_HEAD.map(([col, value]) => [column(players, col), value] as const);
  // Only made players are new rows: a player of the tables is in the squad as he is.
  const newPlayers = entries.flatMap((p, i) => {
    if (p.existing) return [];
    const row = [...playerRows.get(p.like)!];
    row[playerAt] = String(p.playerId);
    if (p.name !== undefined) {
      row[at.first] = nameId(p.name.first);
      row[at.last] = nameId(p.name.last);
      // No common name is the empty name, as for 18,071 players of stock.
      row[at.common] = nameId(p.name.common);
      row[at.jersey] = nameId(p.name.jersey);
    }
    if (p.nationality !== undefined) row[at.nationality] = String(p.nationality);
    // Before his abilities: his potential follows his age.
    if (p.born !== undefined) row[at.birthdate] = String(p.born);
    row[at.headAsset] = String(p.playerId);
    for (const [col, value] of head) row[col] = value;
    if (p.model !== undefined) fromModel(players, row, playerRows.get(p.model)!, p.rating!, `player ${i + 1} of the squad (${p.playerId})`);
    return [row];
  });

  // ---- the club's ratings, from its eleven, when its players are rated (PLAYERS.md §4.3) ----
  if (spec.rateTeam ?? entries.some((p) => p.model !== undefined)) {
    const overallAt = column(players, 'overallrating');
    const ratingOf = new Map(newPlayers.map((r) => [toInt(r[playerAt]), toInt(r[overallAt])]));
    for (const p of entries) if (p.existing) ratingOf.set(p.playerId, toInt(playerRows.get(p.playerId)![overallAt]));
    const eleven: ElevenPlace[] = [];
    for (let i = 0; i < SHEET_ELEVEN; i++) {
      const overall = ratingOf.get(toInt(sheet[sheetAt[i]!]));
      const position = toInt(formation[columnIndex(formations, `position${i}`)]);
      if (overall !== undefined && !Number.isNaN(position)) eleven.push({ position, overall });
    }
    if (eleven.length > 0) {
      const line = (name: string): number => Number(formation[columnIndex(formations, name)] ?? 0) || 0;
      const rated = teamRatings(eleven, { defenders: line('defenders'), midfielders: line('midfielders'), attackers: line('attackers') });
      for (const [key, columns] of Object.entries(TEAM_RATING_COLUMNS) as [keyof typeof rated, readonly string[]][]) {
        for (const name of columns) team[column(teams, name)] = String(rated[key]);
      }
    }
  }

  // ---- teamplayerlinks: the squad in the order of the sheet ----
  const byId = new Map(entries.map((p) => [p.playerId, p]));
  const order: number[] = [];
  for (const col of sheetAt) {
    const id = toInt(sheet[col]);
    if (byId.has(id) && !order.includes(id)) order.push(id);
  }
  const firstLink = highest(squads, squadAt.key) + 1;
  const counters = PLAYER_COUNTERS.map((c) => column(squads, c));
  const newLinks = order.map((id, i) => {
    const p = byId.get(id)!;
    const row = [...likeLinks.get(p.like)!];
    row[squadAt.key] = String(firstLink + i);
    row[squadAt.team] = String(spec.teamId);
    row[squadAt.player] = String(p.playerId);
    row[squadAt.number] = String(p.number);
    // The first copy stands where the like-player stands; any other copy is a reserve.
    if (copyOf.get(p.like) !== p.playerId) row[squadAt.position] = LINK_RESERVE;
    for (const col of counters) row[col] = '0';
    return row;
  });

  const out: Table[] = [
    { ...teams, rows: insertByKey(teams.rows, [team], teamAt) },
    { ...links, rows: [...links.rows, link] },
    { ...stadiums, rows: insertByKey(stadiums.rows, [stadium], column(stadiums, 'teamid')) },
    { ...kits, rows: kitRows },
    { ...formations, rows: [...formations.rows, formation] },
    { ...mentalities, rows: [...mentalities.rows, mentality] },
    { ...sheets, rows: insertByKey(sheets.rows, [sheet], column(sheets, 'teamid')) },
    { ...teamData, rows: insertByKey(teamData.rows, [data], column(teamData, 'teamid')) },
  ];
  if (newLinks.length > 0) out.push({ ...squads, rows: [...squads.rows, ...newLinks] });
  if (newPlayers.length > 0) out.push({ ...players, rows: insertByKey(players.rows, newPlayers, playerAt) });
  if (newNames.length > 0) out.push({ ...names, rows: [...names.rows, ...newNames] });
  return out;
}

/**
 * A made player's row with his model player's abilities (PLAYERS.md §4.2), in place: the cells of
 * `MODEL_CELLS` from the model's row, his attributes moved so that the like-player's main
 * position rates him `rating`, and what the attributes give worked out from them: his overall,
 * his six card numbers and his potential (his rating plus the usual for his age). Everything
 * else stays the like-player's (names, number, country, face, birthdate, contract, looks), and
 * his international reputation is 1.
 */
function fromModel(players: Table, row: string[], model: readonly string[], rating: number, who: string): void {
  const positionAt = column(players, 'preferredposition1');
  const position = toInt(row[positionAt]);
  const modelPosition = toInt(model[positionAt]);
  if (modelPosition !== position) fail(`${who}: his model player ${model[column(players, 'playerid')]} plays position ${modelPosition}, and the like-player he stands for plays ${position}`);
  for (const name of MODEL_CELLS) {
    const at = column(players, name);
    row[at] = model[at] ?? '';
  }
  const moved = moveToRating(attributesOf(players, row), position, rating);
  if (moved === null || overallOf(moved, position) !== rating) fail(`${who}: the abilities of his model player cannot be brought to a rating of ${rating}`);
  for (const name of ATTRIBUTES) row[column(players, name)] = String(moved[name]);
  row[column(players, 'overallrating')] = String(rating);
  const cards = cardNumbersOf(moved, position);
  for (const card of CARD_NUMBERS) row[column(players, card)] = String(cards[card]);
  row[column(players, 'potential')] = String(potentialFor(rating, ageOn(toInt(row[column(players, 'birthdate')]))));
  row[column(players, 'internationalrep')] = '1';
}

/** The four kinds of player a squad list knows. */
export type SquadGroup = 'GK' | 'DF' | 'MF' | 'FW';

/**
 * A position of players.txt or teamplayerlinks.txt as one of the four groups: 0 is the
 * goalkeeper, 1 to 8 the back line, 9 to 19 midfield, 20 to 27 attack. These are the codes
 * the formations of stock use (CONFIRMED from data: a team sheet's eleven has 0 for the
 * goalkeeper, 3 to 7 at the back, 9 to 19 in midfield, 23 to 27 up front).
 */
export function positionGroup(code: number): SquadGroup | null {
  if (code === 0) return 'GK';
  if (code >= 1 && code <= 8) return 'DF';
  if (code >= 9 && code <= 19) return 'MF';
  if (code >= 20 && code <= 27) return 'FW';
  return null;
}

export interface SquadMember {
  playerId: number;
  /** His place on the team sheet: 0 to 10 the eleven, 11 to 22 the bench, 23 and up the reserves. -1 when the sheet does not list him. */
  slot: number;
  /** True when a copy of the club needs a copy of him: he is in the eleven or on the bench, or the club names him as captain or for a set piece. */
  needed: boolean;
  /** What kind of player he is, by his first position (`preferredposition1`). */
  group: SquadGroup | null;
  /** The number on his shirt at this club. */
  number: number;
  /** The name he goes by: the one he is known by, else first and last name. */
  name: string;
  overall: number;
  nationality: number;
}

/**
 * A club's players in the order of its team sheet, then those the sheet does not list.
 * This is what a new club is laid over (`layOverSquad`). Needs the club tables.
 */
export function clubSquad(db: Db, teamId: number): SquadMember[] {
  const missing = missingClubTables(db);
  if (missing.length > 0) throw new Error(`clubSquad: ${missing.map((m) => `${m}.txt`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not loaded`);
  const squads = db.tables.get('teamplayerlinks')!;
  const players = db.tables.get('players')!;
  const names = db.tables.get('playernames')!;
  const sheets = db.tables.get('default_teamsheets')!;
  const mentalities = db.tables.get('default_mentalities')!;
  const teams = db.tables.get('teams')!;

  const at = { team: column(squads, 'teamid'), player: column(squads, 'playerid'), number: column(squads, 'jerseynumber') };
  const links = squads.rows.filter((r) => toInt(r[at.team]) === teamId);
  const inSquad = new Set(links.map((r) => toInt(r[at.player])));

  const slots = new Map<number, number>();
  const needed = new Set<number>();
  const sheet = sheets.rows.find((r) => toInt(r[column(sheets, 'teamid')]) === teamId);
  if (sheet) {
    for (let i = 0; ; i++) {
      const col = columnIndex(sheets, `playerid${i}`);
      if (col === -1) break;
      const id = toInt(sheet[col]);
      if (!inSquad.has(id) || slots.has(id)) continue;
      slots.set(id, i);
      if (i < SHEET_BENCH_END) needed.add(id);
    }
    for (const taker of TAKERS) needed.add(toInt(sheet[column(sheets, taker)]));
  }
  const team = teams.rows.find((r) => toInt(r[column(teams, 'teamid')]) === teamId);
  if (team) for (const taker of TAKERS) needed.add(toInt(team[column(teams, taker)]));
  const mentality = mentalities.rows.find((r) => toInt(r[column(mentalities, 'teamid')]) === teamId);
  if (mentality) for (let i = 0; i < SHEET_ELEVEN; i++) needed.add(toInt(mentality[column(mentalities, `playerid${i}`)]));

  const nameAt = { id: column(names, 'nameid'), name: column(names, 'name') };
  const nameOf = new Map(names.rows.map((r) => [r[nameAt.id] ?? '', r[nameAt.name] ?? '']));
  const playerAt = {
    id: column(players, 'playerid'), first: column(players, 'firstnameid'), last: column(players, 'lastnameid'), common: column(players, 'commonnameid'),
    position: column(players, 'preferredposition1'), overall: column(players, 'overallrating'), nationality: column(players, 'nationality'),
  };
  const rows = new Map<number, string[]>();
  for (const r of players.rows) {
    const id = toInt(r[playerAt.id]);
    if (inSquad.has(id)) rows.set(id, r);
  }

  const members: SquadMember[] = [];
  for (const link of links) {
    const playerId = toInt(link[at.player]);
    const row = rows.get(playerId);
    if (!row) continue; // in the squad but not in players.txt: nothing to copy
    const common = nameOf.get(row[playerAt.common] ?? '') ?? '';
    const full = `${nameOf.get(row[playerAt.first] ?? '') ?? ''} ${nameOf.get(row[playerAt.last] ?? '') ?? ''}`.trim();
    members.push({
      playerId,
      slot: slots.get(playerId) ?? -1,
      needed: needed.has(playerId),
      group: positionGroup(toInt(row[playerAt.position])),
      number: toInt(link[at.number]),
      name: common !== '' ? common : full,
      overall: toInt(row[playerAt.overall]),
      nationality: toInt(row[playerAt.nationality]),
    });
  }
  // The sheet's order; a player it does not list comes after everybody it does, in the order of the file.
  const place = (m: SquadMember): number => (m.slot === -1 ? Number.MAX_SAFE_INTEGER : m.slot);
  return members.map((m, i) => ({ m, i })).sort((a, b) => place(a.m) - place(b.m) || a.i - b.i).map((x) => x.m);
}

/** Throws, with a message that says what to change, when the club cannot be written. */
export function checkClub(db: Db, spec: ClubSpec): void {
  plan(db, spec);
}

/**
 * The database with the club in it: its rows in every table that is keyed by a team, and its
 * players. Everything is checked before anything is made, and `db` itself is never changed.
 */
export function addClub(db: Db, spec: ClubSpec): Db {
  return replaceTables(db, plan(db, spec));
}
