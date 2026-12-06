/**
 * A small world to simulate, written line by line the way the files are: one confederation,
 * one nation, and whatever competitions a test adds. Ids are handed out in the order things
 * are added, so a test that adds parents before children gets a tree in file order.
 */
import { buildDb, parse, parseTable, type CompdataFiles, type Db, type Model } from '../src/index.ts';
import { crlf } from './helpers.ts';

export interface BuiltLeague {
  comp: number;
  stage: number;
  group: number;
}

export class World {
  private readonly compobj: string[] = ['0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0', '2,2,ENGL,NationName_14,1'];
  private readonly settings: string[] = [
    '0,standings_pointswin,3', '0,standings_pointsdraw,1', '0,standings_pointsloss,0',
    '0,standings_sort,POINTS', '0,standings_sort,GOALDIFF', '0,standings_sort,GOALSFOR',
    '0,match_endruleko1leg,ET', '0,match_endruleko1leg,PENS',
    '0,match_endruleko2leg2,AGG', '0,match_endruleko2leg2,ET', '0,match_endruleko2leg2,PENS',
    '0,schedule_year_start,2026', '0,schedule_year_offset,1',
  ];
  private readonly standings: string[] = [];
  private readonly advancement: string[] = [];
  private readonly schedule: string[] = [];
  private readonly tasks: string[] = [];
  private readonly initteams: string[] = [];
  private readonly teams: string[] = [];
  private readonly links: string[] = [];
  private readonly leagueRows: string[] = [];
  private readonly nationLinks: string[] = [];
  private readonly nationRows: string[] = [];
  /** The nation every competition goes under unless a test says otherwise. */
  readonly nation = 2;

  /** Add an object and get its id. */
  node(level: number, short: string, parent: number, long = ' '): number {
    const id = this.compobj.length;
    this.compobj.push(`${id},${level},${short},${long},${parent}`);
    return id;
  }

  set(id: number, key: string, value: string | number): this {
    this.settings.push(`${id},${key},${value}`);
    return this;
  }

  /** Give a group its places. */
  slots(group: number, count: number): this {
    for (let i = 0; i < count; i++) this.standings.push(`${group},${i}`);
    return this;
  }

  /** `position` of `from` goes into `slot` of `to`. Position 0 draws a club. */
  advance(from: number, position: number, to: number, slot: number): this {
    this.advancement.push(`${from},${position},${to},${slot}`);
    return this;
  }

  /** One line of schedule.txt. */
  day(owner: number, day: number, round: number, max = 99, time = 1500): this {
    this.schedule.push(`${owner},${day},${round},0,${max},${time}`);
    return this;
  }

  task(comp: number, when: 'start' | 'end', action: string, target: number, p1 = 0, p2 = 0, p3 = 0): this {
    this.tasks.push(`${comp},${when},${action},${target},${p1},${p2},${p3}`);
    return this;
  }

  /** Last season's table of a competition: `teams[0]` was the champion. -1 leaves a place empty. */
  lastSeason(comp: number, teams: readonly number[]): this {
    teams.forEach((team, index) => this.initteams.push(`${comp},${index},${team}`));
    return this;
  }

  /** A club of the database, in a league at a table place. */
  club(id: number, league: number, position: number, rating = 70): this {
    this.teams.push(`${id}\tClub ${id}\t${rating}`);
    this.links.push(`${id}\t${league}\t${position}`);
    return this;
  }

  /**
   * A league of leagues.txt and the country it is in. The database has a leagues table only
   * when a test adds one, and then it has to name every league the test fills from. `kind`
   * says what a list of teamnationlinks.txt it is: a women's one, one of national teams.
   */
  country(league: number, nation: number, kind: { women?: boolean; international?: boolean } = {}): this {
    this.leagueRows.push(`${league}\t${nation}\tLeague ${league}\t${kind.women === true ? 1 : 0}\t${kind.international === true ? 1 : 0}`);
    return this;
  }

  /** A row of teamnationlinks.txt: a club of a list (a league id), and the nation it counts for. */
  special(list: number, team: number, nation: number): this {
    this.nationLinks.push(`${list}\t${team}\t${nation}`);
    return this;
  }

  /** A nation of nations.txt. The database has that table only when a test adds one. */
  nationRow(id: number): this {
    this.nationRows.push(`${id}\tNation ${id}`);
    return this;
  }

  /** `count` clubs for a league, with ids `first`, `first + 1`... in table order. */
  clubs(league: number, first: number, count: number, rating = 70): this {
    for (let i = 0; i < count; i++) this.club(first + i, league, i + 1, rating);
    return this;
  }

  /** A competition with its type and asset id. */
  comp(asset: number, type: string, parent = this.nation): number {
    const comp = this.node(3, `C${asset}`, parent, `TrophyName_Abbr15_${asset}`);
    this.set(comp, 'asset_id', asset).set(comp, 'comp_type', type);
    return comp;
  }

  /** A stage of a competition: `SETUP`, `KO1LEG`, `KO2LEGS`, or `LEAGUE` for a table. */
  stage(comp: number, short: string, type: 'SETUP' | 'KO1LEG' | 'KO2LEGS' | 'LEAGUE'): number {
    const stage = this.node(4, short, comp);
    // A league stage says what it is the way stock does: by its match situation only.
    if (type === 'LEAGUE') this.set(stage, 'match_matchsituation', 'LEAGUE');
    else this.set(stage, 'match_stagetype', type);
    return stage;
  }

  /** A group of a stage with `count` places. */
  group(stage: number, short: string, count: number): number {
    const group = this.node(5, short, stage);
    this.slots(group, count);
    return group;
  }

  /**
   * A plain league, as the Premier League is made: one stage, one table, filled from the
   * league of the same id, every pair meeting `games` times, one round a week from `firstDay`.
   */
  league(asset: number, clubs: number, games = 2, firstDay = 7): BuiltLeague {
    const comp = this.comp(asset, 'LEAGUE');
    const stage = this.stage(comp, 'S1', 'LEAGUE');
    const group = this.group(stage, 'G1', clubs);
    this.set(group, 'num_games', games);
    this.task(comp, 'start', 'FillFromLeague', group, asset);
    this.task(comp, 'end', 'UpdateLeagueStats', stage, asset);
    const rounds = (clubs % 2 === 0 ? clubs - 1 : clubs) * games;
    for (let round = 1; round <= rounds; round++) this.day(stage, firstDay + (round - 1) * 7, round);
    return { comp, stage, group };
  }

  /** A tie of two places in a knockout stage, with one line of calendar per leg on the tie itself. */
  tie(stage: number, short: string, days: readonly number[]): number {
    const tie = this.group(stage, short, 2);
    days.forEach((day, i) => this.day(tie, day, i + 1, 1));
    return tie;
  }

  /** The compdata files, as text. */
  files(): CompdataFiles {
    return {
      compobj: crlf(...this.compobj),
      settings: crlf(...this.settings),
      standings: crlf(...this.standings),
      advancement: crlf(...this.advancement),
      schedule: crlf(...this.schedule),
      tasks: crlf(...this.tasks),
      initteams: crlf(...this.initteams),
      objectives: '',
      weather: '',
      compids: '',
      activeteams: '',
    };
  }

  /** The database tables the simulator reads, as text, by file name. The last three only when a test added rows to them. */
  tables(): Record<'teams' | 'leagueteamlinks', string> & Partial<Record<'leagues' | 'teamnationlinks' | 'nations', string>> {
    const text = (header: string, rows: readonly string[]): string => [header, ...rows].join('\r\n') + '\r\n';
    return {
      teams: text('teamid\tteamname\toverallrating', this.teams),
      leagueteamlinks: text('teamid\tleagueid\tcurrenttableposition', this.links),
      ...(this.leagueRows.length > 0 ? { leagues: text('leagueid\tcountryid\tleaguename\tiswomencompetition\tisinternationalleague', this.leagueRows) } : {}),
      ...(this.nationLinks.length > 0 ? { teamnationlinks: text('leagueid\tteamid\tnationid', this.nationLinks) } : {}),
      ...(this.nationRows.length > 0 ? { nations: text('nationid\tnationname', this.nationRows) } : {}),
    };
  }

  model(): Model {
    return parse(this.files());
  }

  db(): Db {
    return buildDb(Object.entries(this.tables()).map(([name, text]) => parseTable(name, text)));
  }
}

/** A group stage of `groups` tables of three, each pair meeting once. Clubs are 101, 102, 103 in the first group, 104... in the next. */
export function groupStage(world: World, comp: number, groups: number): { stage: number; tables: number[]; groupOf: (team: number) => number } {
  const stage = world.node(4, 'S1', comp);
  world.set(stage, 'match_stagetype', 'LEAGUE').set(stage, 'match_matchsituation', 'GROUP');
  for (let round = 1; round <= 3; round++) world.day(stage, 7 * round, round);
  const tables: number[] = [];
  for (let g = 0; g < groups; g++) {
    const table = world.group(stage, `G${g + 1}`, 3);
    world.set(table, 'num_games', 1);
    for (let place = 1; place <= 3; place++) world.task(comp, 'start', 'FillWithTeam', table, place, 101 + g * 3 + (place - 1));
    tables.push(table);
  }
  world.clubs(13, 101, groups * 3);
  return { stage, tables, groupOf: (team) => Math.floor((team - 101) / 3) };
}

/**
 * The AFC Champions League's way, small: the winners into one pot and the runners-up into
 * another, then a drawn round, each tie a winner (slot 1) against a runner-up (slot 2).
 */
export function drawnAfterGroups(protect: boolean, groups = 4): { world: World; comp: number; ties: number[]; groupOf: (team: number) => number } {
  const world = new World();
  const comp = world.comp(301, 'CUP');
  const { stage, tables, groupOf } = groupStage(world, comp, groups);
  const pots = world.stage(comp, 'S2', 'SETUP');
  const winners = world.group(pots, 'G1', groups);
  const runnersUp = world.group(pots, 'G2', groups);
  tables.forEach((table, g) => world.advance(table, 1, winners, g + 1).advance(table, 2, runnersUp, g + 1));
  const round = world.stage(comp, 'S3', 'KO1LEG');
  if (protect) world.set(round, 'advance_maxteamsgroup', 1).set(round, 'advance_maxteamsstageref', stage);
  const ties = Array.from({ length: groups }, (_, k) => world.tie(round, `G${k + 1}`, [40]));
  ties.forEach((tie) => world.advance(winners, 0, tie, 1));
  ties.forEach((tie) => world.advance(runnersUp, 0, tie, 2));
  return { world, comp, ties, groupOf };
}
