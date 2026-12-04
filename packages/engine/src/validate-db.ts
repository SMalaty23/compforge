/**
 * Validator rules that need the FET database (CLAUDE.md §5 "Limits", §4.9, §4.10, §4B):
 * every competition has a name string, every league id that compdata uses exists in
 * leagues.txt, a league that clubs are taken from has clubs (as many as its table has
 * places), every team id that compdata uses exists in teams.txt.
 *
 * What exactly counts was read off the stock files, where these rules hold with the
 * exceptions noted on each rule.
 */
import type { Table } from './db.ts';
import { compOf, nodeLabel, setting, slotCount, type Model } from './model.ts';
import { LEVEL, SETTING_KINDS, TASK_COL, TASKS } from './schema.ts';
import { fmt, plural, toInt } from './util.ts';
import type { AddIssue, ValidateOptions } from './validate.ts';

/** The parts of the database the validator looks at. A part that was not loaded is left out and its rule is skipped. */
export interface DbLookup {
  /** String ids of LanguageStrings1 + LanguageStrings2, as one table. */
  strings?: { has(stringId: string): boolean };
  /** `leagueid` column of leagues.txt. */
  leagueIds?: { has(leagueId: number): boolean };
  /** `teamid` column of teams.txt. */
  teamIds?: { has(teamId: number): boolean };
  /** Clubs per league: the rows of leagueteamlinks.txt by their `leagueid`. A league with none may be missing. */
  leagueSizes?: { get(leagueId: number): number | undefined };
  /** The loaded tables by lower-case name. With them the rules about the tables themselves are checked (validate-tables.ts). */
  tables?: ReadonlyMap<string, Table>;
}

/** The tasks that take the clubs of a league (CLAUDE.md §4.5). */
const LEAGUE_FILLS: ReadonlySet<string> = new Set(['FillFromLeague', 'FillFromLeagueInOrder', 'FillFromLeagueMaxFromCountry']);

interface Usage {
  where: string[];
  id: number | null;
  line?: number;
  file: 'tasks' | 'settings' | 'initteams';
}

function note(map: Map<string, Usage>, key: string, where: string, file: Usage['file'], id: number | null, line: number): void {
  const u = map.get(key);
  if (u) u.where.push(where);
  else map.set(key, { where: [where], id, line, file });
}

function listUses(where: string[]): string {
  const shown = where.slice(0, 4).join('; ');
  return where.length > 4 ? `${shown}; and ${fmt(where.length - 4)} more` : shown;
}

export function validateDb(
  model: Model,
  db: DbLookup,
  nameOverrides: ValidateOptions['nameOverrides'],
  add: AddIssue,
): void {
  const hasOverride = (key: string): boolean =>
    nameOverrides instanceof Map ? nameOverrides.has(key) : nameOverrides !== undefined && Object.hasOwn(nameOverrides, key);
  const nodeId = (cell: string | undefined): number | null => (model.nodes.has(toInt(cell)) ? toInt(cell) : null);

  // --- [E] competition with no TrophyName_Abbr15_<asset> string (W with a local override) ---
  // Holds for all 93 stock competitions, including the two whose long name is MatchTypeIntFriendly.
  if (db.strings) {
    for (const n of model.nodes.values()) {
      if (n.level !== LEVEL.COMP) continue;
      const asset = setting(model, n.id, 'asset_id');
      if (asset === undefined) {
        add('error', 'name.missing', 'settings', n.id, `${n.short} has no asset_id, so it has no name string`);
        continue;
      }
      const key = `TrophyName_Abbr15_${asset}`;
      if (db.strings.has(key)) continue;
      if (hasOverride(key)) {
        add('warn', 'name.missing', 'db', n.id,
          `${n.short}: ${key} is not in the language database. CompForge shows your local name, but the game has nothing to show until the string is added in FET.`);
      } else {
        add('error', 'name.missing', 'db', n.id, `${n.short}: ${key} is not in the language database, so the competition has no name`);
      }
    }
  }

  // --- [E] league id missing from leagues.txt ---
  // Checked on every league id that compdata USES: task parameters and the promotion/relegation/refcomp
  // settings. All of them exist in stock. A competition's own asset_id is not checked: the Apertura and
  // Clausura competitions (C84, C85, C152, C153) have asset ids that are not leagues, and fill from the
  // real league id instead.
  if (db.leagueIds) {
    const missing = new Map<string, Usage>();
    model.rows.tasks.forEach((row, i) => {
      const spec = TASKS[row[TASK_COL.action] ?? ''];
      if (!spec) return;
      for (const col of spec.leagueParams) {
        const text = row[col] ?? '';
        if (db.leagueIds!.has(toInt(text))) continue;
        note(missing, text, `${row[TASK_COL.action]} on ${nodeLabel(model, toInt(row[TASK_COL.target]))} (tasks line ${fmt(i + 1)})`, 'tasks', nodeId(row[TASK_COL.comp]), i + 1);
      }
    });
    model.rows.settings.forEach((row, i) => {
      if (SETTING_KINDS.get(row[1] ?? '') !== 'league-id') return;
      const text = row[2] ?? '';
      if (row[1] === 'info_league_releg' && text === '0') return; // 0 = no league below (CLAUDE.md §4.2)
      if (db.leagueIds!.has(toInt(text))) return;
      note(missing, text, `${row[1]} on ${nodeLabel(model, toInt(row[0]))} (settings line ${fmt(i + 1)})`, 'settings', nodeId(row[0]), i + 1);
    });
    for (const [league, u] of missing) {
      add('error', 'league.missing', u.file, u.id,
        `League ${league === '' ? '(blank)' : league} is not in leagues.txt, so there is nothing to fill from or link to. Used by: ${listUses(u.where)}`, u.line);
    }
  }

  // --- [E] a league that clubs are taken from has none; [E] a league table and its league differ in size ---
  // Both hold in stock. "No clubs" is checked on the three tasks that take a league's clubs. The size is
  // checked only where stock always agrees: the table of a LEAGUE competition that one FillFromLeague
  // task fills whole (second parameter 0) and nothing else fills. A cup takes as many clubs of a league
  // as it has room for (the Belgian cup: 16 of the league's 18), and MLS puts one league into two groups
  // with a second parameter that is not understood yet (CLAUDE.md §12).
  if (db.leagueSizes) {
    const fills = new Map<number, number>();
    for (const row of model.rows.tasks) {
      if (!(row[TASK_COL.action] ?? '').startsWith('Fill')) continue;
      const target = toInt(row[TASK_COL.target]);
      fills.set(target, (fills.get(target) ?? 0) + 1);
    }
    const advancedInto = new Set(model.rows.advancement.map((row) => toInt(row[2])));
    const empty = new Map<string, Usage>();
    model.rows.tasks.forEach((row, i) => {
      const action = row[TASK_COL.action] ?? '';
      if (!LEAGUE_FILLS.has(action)) return;
      const league = toInt(row[TASK_COL.p1]);
      if (db.leagueIds && !db.leagueIds.has(league)) return; // not a league at all: reported above
      const clubs = db.leagueSizes!.get(league) ?? 0;
      const target = toInt(row[TASK_COL.target]);
      if (clubs === 0) {
        note(empty, String(league), `${action} on ${nodeLabel(model, target)} (tasks line ${fmt(i + 1)})`, 'tasks', nodeId(row[TASK_COL.comp]), i + 1);
        return;
      }
      if (action !== 'FillFromLeague' || (row[TASK_COL.p2] ?? '0') !== '0') return;
      if (fills.get(target) !== 1 || advancedInto.has(target)) return;
      const comp = compOf(model, target);
      if (!comp || setting(model, comp.id, 'comp_type') !== 'LEAGUE') return;
      const places = slotCount(model, target);
      if (places === clubs) return;
      add('error', 'league.clubs', 'tasks', comp.id,
        `${nodeLabel(model, target)} has ${plural(places, 'place')}, and league ${league} has ${plural(clubs, 'club')} in leagueteamlinks.txt. FillFromLeague brings every club of the league, so the two must be the same (tasks line ${fmt(i + 1)})`, i + 1);
    });
    for (const [league, u] of empty) {
      add('error', 'league.empty', u.file, u.id,
        `League ${league} has no clubs in leagueteamlinks.txt, so there is nobody to fill from. Used by: ${listUses(u.where)}`, u.line);
    }
  }

  // --- [E] compdata team id missing from teams.txt ---
  if (db.teamIds) {
    const missing = new Map<string, Usage>();
    const special = new Map<string, Usage>();
    model.rows.tasks.forEach((row, i) => {
      const spec = TASKS[row[TASK_COL.action] ?? ''];
      if (!spec) return;
      for (const col of spec.teamParams) {
        const text = row[col] ?? '';
        if (db.teamIds!.has(toInt(text))) continue;
        note(missing, text, `${row[TASK_COL.action]} into ${nodeLabel(model, toInt(row[TASK_COL.target]))} (tasks line ${fmt(i + 1)})`, 'tasks', nodeId(row[TASK_COL.comp]), i + 1);
      }
    });
    model.rows.initteams.forEach((row, i) => {
      const text = row[2] ?? '';
      if (text === '-1') return; // -1 = empty place (CLAUDE.md §4.7)
      if (db.teamIds!.has(toInt(text))) return;
      note(missing, text, `last season's table of ${nodeLabel(model, toInt(row[0]))} (initteams line ${fmt(i + 1)})`, 'initteams', nodeId(row[0]), i + 1);
    });
    model.rows.settings.forEach((row, i) => {
      if (SETTING_KINDS.get(row[1] ?? '') !== 'team-id') return;
      const text = row[2] ?? '';
      if (db.teamIds!.has(toInt(text))) return;
      note(special, text, `${nodeLabel(model, toInt(row[0]))} (settings line ${fmt(i + 1)})`, 'settings', nodeId(row[0]), i + 1);
    });
    for (const [team, u] of missing) {
      add('error', 'team.missing', u.file, u.id, `Team ${team === '' ? '(blank)' : team} is not in teams.txt. Used by: ${listUses(u.where)}`, u.line);
    }
    // info_special_team_id is only a note. The stock files themselves list three teams here that are
    // not in teams.txt (315, 100765, 100767), so the game clearly copes. Samer decides if this should be stricter.
    for (const [team, u] of special) {
      add('info', 'team.missing-special', u.file, u.id,
        `info_special_team_id ${team} is not in teams.txt (stock FC 27 has stale ids under this key too). On: ${listUses(u.where)}`, u.line);
    }
  }
}
