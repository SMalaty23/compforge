/**
 * Validator rules that need the FET database (CLAUDE.md §5 "Limits", §4.9, §4.10, §4B):
 * every competition has a name string, every league id that compdata uses exists in
 * leagues.txt, every team id that compdata uses exists in teams.txt.
 *
 * What exactly counts was read off the stock files, where these rules hold with the
 * exceptions noted on each rule.
 */
import { nodeLabel, setting, type Model } from './model.ts';
import { LEVEL, SETTING_KINDS, TASK_COL, TASKS } from './schema.ts';
import { fmt, toInt } from './util.ts';
import type { AddIssue, ValidateOptions } from './validate.ts';

/** The parts of the database the validator looks at. A part that was not loaded is left out and its rule is skipped. */
export interface DbLookup {
  /** String ids of LanguageStrings1 + LanguageStrings2, as one table. */
  strings?: { has(stringId: string): boolean };
  /** `leagueid` column of leagues.txt. */
  leagueIds?: { has(leagueId: number): boolean };
  /** `teamid` column of teams.txt. */
  teamIds?: { has(teamId: number): boolean };
}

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
