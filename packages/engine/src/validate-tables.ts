/**
 * Validator rules about FET's tables themselves (CLAUDE.md §4B, "Referential check before
 * export"): an id is on one row, every team has its rows, a row points at something that
 * exists, a player on a team sheet is in that team's squad, no player is in two clubs.
 *
 * Every rule here holds in the stock tables, with the exceptions written on the rule. A
 * rule is checked only when the tables it reads are loaded, so a database with nothing but
 * the leagues and the teams is checked as far as it goes.
 *
 * What stock also has, and what is NOT checked because nobody knows whether the game needs
 * it: every club a competition takes has 18 to 38 players, a full eleven and 7 to 12 on the
 * bench, a sheet that lists exactly its squad, no number twice, and kits 0, 1 and 2.
 */
import { TAKERS } from './club.ts';
import { columnIndex, type Table } from './db.ts';
import type { Model } from './model.ts';
import { TASK_COL, TASKS } from './schema.ts';
import { fmt, plural } from './util.ts';
import type { AddIssue } from './validate.ts';

/** Columns that hold one id per row. The third cell is a value that may repeat. */
const KEYS: readonly (readonly [table: string, column: string, free?: string])[] = [
  ['teams', 'teamid'],
  ['players', 'playerid'],
  ['playernames', 'nameid'],
  ['leagues', 'leagueid'],
  ['leagueteamlinks', 'artificialkey'],
  ['leagueteamlinks', 'teamid'],
  ['teamplayerlinks', 'artificialkey'],
  ['teamkits', 'teamkitid'],
  ['teamstadiumlinks', 'teamid'],
  ['default_teamsheets', 'teamid'],
  ['defaultteamdata', 'teamid'],
  ['default_mentalities', 'mentalityid'],
  ['default_mentalities', 'teamid'],
  ['formations', 'formationid'],
  // 29 formations of stock belong to no team (-1).
  ['formations', 'teamid', '-1'],
  // A team is listed for one nation (ENTRY.md §2.10): 174 rows of stock, 174 teams.
  ['teamnationlinks', 'teamid'],
];

/** Tables with one row for every team of teams.txt (all 870 teams of stock have one in each). */
const PER_TEAM = ['leagueteamlinks', 'teamstadiumlinks', 'default_teamsheets', 'defaultteamdata', 'formations', 'default_mentalities'] as const;

/**
 * Cells that name a row of another table. Holds for every row of stock; teamkits.txt and
 * teamstadiumlinks.txt are left out, because stock has rows there for teams that are gone.
 * So is `teamid` of teamnationlinks.txt: two of its rows name a team no table has (130000 and
 * 130001). A row CompForge writes there is checked when it is written (`addPool`).
 */
const REFS: readonly (readonly [table: string, column: string, target: string, key: string, what: string])[] = [
  ['teamplayerlinks', 'playerid', 'players', 'playerid', 'a player'],
  ['teamplayerlinks', 'teamid', 'teams', 'teamid', 'a team'],
  ['leagueteamlinks', 'teamid', 'teams', 'teamid', 'a team'],
  ['leagueteamlinks', 'leagueid', 'leagues', 'leagueid', 'a league'],
  ['leagueteamlinks', 'prevleagueid', 'leagues', 'leagueid', 'a league'],
  ['teams', 'rivalteam', 'teams', 'teamid', 'a team'],
  ['default_teamsheets', 'teamid', 'teams', 'teamid', 'a team'],
  ['defaultteamdata', 'teamid', 'teams', 'teamid', 'a team'],
  ['default_mentalities', 'teamid', 'teams', 'teamid', 'a team'],
  ['players', 'firstnameid', 'playernames', 'nameid', 'a name'],
  ['players', 'lastnameid', 'playernames', 'nameid', 'a name'],
  ['players', 'commonnameid', 'playernames', 'nameid', 'a name'],
  ['players', 'playerjerseynameid', 'playernames', 'nameid', 'a name'],
  ['players', 'nationality', 'nations', 'nationid', 'a nation'],
  // A list of teamnationlinks.txt is a league, and its clubs count for a nation (ENTRY.md §2.10).
  ['teamnationlinks', 'leagueid', 'leagues', 'leagueid', 'a league'],
  ['teamnationlinks', 'nationid', 'nations', 'nationid', 'a nation'],
];

/** Places on a team sheet (`playerid0` to `playerid51`) and in the eleven of a team's tactics. */
const SHEET_PLACES = 52;
const TACTICS_PLACES = 11;
/** How many examples a message names before it says "and n more". */
const SHOWN = 5;

/** 1-based line of a row in its file: the header is line 1. */
const lineOf = (rowIndex: number): number => rowIndex + 2;

function listed(examples: readonly string[], total: number): string {
  const shown = examples.slice(0, SHOWN).join('; ');
  return total > SHOWN ? `${shown}; and ${fmt(total - SHOWN)} more` : shown;
}

function column(table: Table | undefined, name: string): number {
  return table ? columnIndex(table, name) : -1;
}

function cellSet(table: Table, col: number): Set<string> {
  const out = new Set<string>();
  for (const row of table.rows) out.add(row[col] ?? '');
  return out;
}

export function validateTables(model: Model, tables: ReadonlyMap<string, Table>, add: AddIssue): void {
  const teams = tables.get('teams');
  const teamId = column(teams, 'teamid');
  const teamName = column(teams, 'teamname');
  const names = new Map<string, string>();
  if (teams && teamId !== -1) for (const row of teams.rows) names.set(row[teamId] ?? '', teamName === -1 ? '' : row[teamName] ?? '');
  const team = (id: string): string => {
    const name = names.get(id);
    return name === undefined || name === '' ? `team ${id}` : `${name} (team ${id})`;
  };

  // --- [E] an id on more than one row ---
  for (const [name, col, free] of KEYS) {
    const table = tables.get(name);
    const c = column(table, col);
    if (!table || c === -1) continue;
    const lines = new Map<string, number[]>();
    table.rows.forEach((row, i) => {
      const value = row[c] ?? '';
      if (value === free) return;
      const at = lines.get(value);
      if (at) at.push(lineOf(i));
      else lines.set(value, [lineOf(i)]);
    });
    const twice = [...lines].filter(([, at]) => at.length > 1);
    if (twice.length === 0) continue;
    add('error', 'db.duplicate-id', 'db', null,
      `${table.name}.txt has ${plural(twice.length, `${col} value`)} on more than one row: ${listed(twice.map(([value, at]) => `${value} (lines ${at.map(fmt).join(', ')})`), twice.length)}`,
      twice[0]![1][1]);
  }

  // --- [E] a team without its row in a table that has one for every team; [E] a team with no home kit ---
  if (teams && teamId !== -1) {
    for (const name of PER_TEAM) {
      const table = tables.get(name);
      const c = column(table, 'teamid');
      if (!table || c === -1) continue;
      const have = cellSet(table, c);
      const without = [...names.keys()].filter((id) => !have.has(id));
      if (without.length === 0) continue;
      add('error', 'db.row-missing', 'db', null,
        `${plural(without.length, 'team')} of teams.txt ${without.length === 1 ? 'has' : 'have'} no row in ${table.name}.txt, where every team has one: ${listed(without.map(team), without.length)}`);
    }
    const kits = tables.get('teamkits');
    const kitTeam = column(kits, 'teamtechid');
    const kitSlot = column(kits, 'teamkittypetechid');
    if (kits && kitTeam !== -1 && kitSlot !== -1) {
      const dressed = new Set<string>();
      for (const row of kits.rows) if (row[kitSlot] === '0') dressed.add(row[kitTeam] ?? '');
      const without = [...names.keys()].filter((id) => !dressed.has(id));
      if (without.length > 0) {
        add('error', 'db.row-missing', 'db', null,
          `${plural(without.length, 'team')} of teams.txt ${without.length === 1 ? 'has' : 'have'} no home kit in ${kits.name}.txt (a row with teamkittypetechid 0): ${listed(without.map(team), without.length)}`);
      }
    }
  }

  // --- [E] a cell that names a row which is not there ---
  const keySets = new Map<string, Set<string>>();
  for (const [name, col, targetName, key, what] of REFS) {
    const table = tables.get(name);
    const target = tables.get(targetName);
    const c = column(table, col);
    const k = column(target, key);
    if (!table || !target || c === -1 || k === -1) continue;
    const id = `${targetName}.${key}`;
    const known = keySets.get(id) ?? cellSet(target, k);
    keySets.set(id, known);
    const bad: string[] = [];
    let first: number | undefined;
    table.rows.forEach((row, i) => {
      const value = row[c] ?? '';
      if (known.has(value)) return;
      first ??= lineOf(i);
      bad.push(`${value === '' ? '(blank)' : value} (line ${fmt(lineOf(i))})`);
    });
    if (bad.length === 0) continue;
    add('error', 'db.ref-missing', 'db', null,
      `${table.name}.txt: ${plural(bad.length, 'row')} ${bad.length === 1 ? 'names' : 'name'} ${what} in ${col} that is not in ${target.name}.txt: ${listed(bad, bad.length)}`, first);
  }

  // --- squads ---
  const links = tables.get('teamplayerlinks');
  const linkTeam = column(links, 'teamid');
  const linkPlayer = column(links, 'playerid');
  if (!links || linkTeam === -1 || linkPlayer === -1) return;
  const squads = new Map<string, Set<string>>();
  const teamsOf = new Map<string, string[]>();
  const twice: string[] = [];
  let twiceLine: number | undefined;
  links.rows.forEach((row, i) => {
    const t = row[linkTeam] ?? '';
    const p = row[linkPlayer] ?? '';
    let squad = squads.get(t);
    if (!squad) squads.set(t, squad = new Set());
    if (squad.has(p)) {
      // --- [E] a player twice in one team (never in stock) ---
      twiceLine ??= lineOf(i);
      twice.push(`player ${p} in ${team(t)} (line ${fmt(lineOf(i))})`);
      return;
    }
    squad.add(p);
    const of = teamsOf.get(p);
    if (of) of.push(t);
    else teamsOf.set(p, [t]);
  });
  if (twice.length > 0) {
    add('error', 'squad.twice', 'db', null, `${links.name}.txt has a player twice in one team: ${listed(twice, twice.length)}`, twiceLine);
  }

  // --- [E] a player on a team sheet, in the eleven of the tactics or named for a job who is not in the squad ---
  // Holds for every team of stock. The 13 teams of stock with no eleven have -1 in every role cell of their sheet
  // and 1 in teams.txt, so a role cell of teams.txt is read only where the sheet names somebody for that job.
  const outside = (tableName: string, columns: readonly string[], describe: (column: string) => string, onlyWhere?: (teamCell: string, col: string) => boolean): void => {
    const table = tables.get(tableName);
    const c = column(table, 'teamid');
    if (!table || c === -1) return;
    const cols = columns.map((name) => [name, columnIndex(table, name)] as const).filter(([, at]) => at !== -1);
    const bad: string[] = [];
    let first: number | undefined;
    table.rows.forEach((row, i) => {
      const t = row[c] ?? '';
      const squad = squads.get(t);
      const wrong: string[] = [];
      for (const [name, at] of cols) {
        const p = row[at] ?? '';
        if (p === '-1' || squad?.has(p)) continue;
        if (onlyWhere && !onlyWhere(t, name)) continue;
        wrong.push(`player ${p === '' ? '(blank)' : p} ${describe(name)}`);
      }
      if (wrong.length === 0) return;
      first ??= lineOf(i);
      bad.push(`${team(t)}: ${wrong.slice(0, 3).join(', ')}${wrong.length > 3 ? ` and ${fmt(wrong.length - 3)} more` : ''}`);
    });
    if (bad.length === 0) return;
    add('error', 'squad.outside', 'db', null,
      `${table.name}.txt names ${plural(bad.length, 'team')} a player who is not in its squad (${links.name}.txt): ${listed(bad, bad.length)}`, first);
  };
  const places = (count: number): string[] => Array.from({ length: count }, (_, i) => `playerid${i}`);
  const place = (name: string): string => (name.startsWith('playerid') ? `in place ${name.slice('playerid'.length)}` : `as ${name}`);
  outside('default_teamsheets', [...places(SHEET_PLACES), ...TAKERS], place);
  outside('default_mentalities', places(TACTICS_PLACES), place);
  const sheets = tables.get('default_teamsheets');
  const sheetTeam = column(sheets, 'teamid');
  const sheetOf = new Map<string, string[]>();
  if (sheets && sheetTeam !== -1) for (const row of sheets.rows) sheetOf.set(row[sheetTeam] ?? '', row);
  const sheetRole = new Map<string, number>(TAKERS.map((name) => [name, column(sheets, name)]));
  outside('teams', TAKERS, place, (t, name) => {
    const sheet = sheetOf.get(t);
    const at = sheetRole.get(name) ?? -1;
    return sheet !== undefined && at !== -1 && sheet[at] !== '-1';
  });

  // --- [E] a player in two clubs ---
  // A club is a team that a competition can take: a team of a league that a Fill task names, or a team a
  // FillWithTeam task names, when its league is not an international one. In stock no player is in two
  // of them. (Outside that, stock has players in two teams: a club and a national team, a club and the
  // free agents, and the same player in several "Classic" teams of league 2255.)
  const leagueLinks = tables.get('leagueteamlinks');
  const leagues = tables.get('leagues');
  const ofTeam = column(leagueLinks, 'teamid');
  const ofLeague = column(leagueLinks, 'leagueid');
  const leagueId = column(leagues, 'leagueid');
  const international = column(leagues, 'isinternationalleague');
  if (!leagueLinks || !leagues || ofTeam === -1 || ofLeague === -1 || leagueId === -1 || international === -1) return;
  const taken = new Set<string>();
  const named = new Set<string>();
  for (const row of model.rows.tasks) {
    const action = row[TASK_COL.action] ?? '';
    const spec = TASKS[action];
    if (!spec || !action.startsWith('Fill')) continue;
    for (const col of spec.leagueParams) taken.add(row[col] ?? '');
    for (const col of spec.teamParams) named.add(row[col] ?? '');
  }
  const worldwide = new Set<string>();
  for (const row of leagues.rows) if (row[international] === '1') worldwide.add(row[leagueId] ?? '');
  const clubs = new Set<string>();
  for (const row of leagueLinks.rows) {
    const t = row[ofTeam] ?? '';
    const league = row[ofLeague] ?? '';
    if (!worldwide.has(league) && (taken.has(league) || named.has(t))) clubs.add(t);
  }
  const inTwo: string[] = [];
  for (const [p, of] of teamsOf) {
    if (of.length < 2) continue;
    const mine = of.filter((t) => clubs.has(t));
    if (mine.length > 1) inTwo.push(`player ${p} in ${mine.map(team).join(' and ')}`);
  }
  if (inTwo.length > 0) {
    add('error', 'squad.two-clubs', 'db', null,
      `${plural(inTwo.length, 'player')} ${inTwo.length === 1 ? 'is' : 'are'} in the squads of two clubs (${links.name}.txt): ${listed(inTwo, inTwo.length)}`);
  }
}
