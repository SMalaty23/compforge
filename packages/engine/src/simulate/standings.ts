/**
 * A table from results, sorted the way `standings_sort` says (CLAUDE.md §4.2).
 *
 * The sort keys the simulator applies: POINTS, GOALDIFF, GOALSFOR, GOALSAWAY, WINS, the four
 * head-to-head keys (worked out among the clubs that are still level when the key is reached),
 * TEAMRATING (teams.txt `overallrating`) and PREVRANK (the order the clubs came in). UEFACOEF
 * and COUNTRY need numbers that are in none of the files, so they separate nobody. Clubs that
 * are level on every key stay in the order they came in.
 */

export interface Standing {
  team: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  /** Goals scored away from home, for GOALSAWAY. */
  awayGoals: number;
  points: number;
}

/** A game that was played, as the table needs it. */
export interface Result {
  home: number;
  away: number;
  homeGoals: number;
  awayGoals: number;
}

export interface TableRules {
  win: number;
  draw: number;
  loss: number;
  /** `standings_sort` values, first key first. */
  sort: readonly string[];
  rating(team: number): number | null;
}

export function emptyStanding(team: number): Standing {
  return { team, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, awayGoals: 0, points: 0 };
}

function addResult(rows: Map<number, Standing>, game: Result, rules: TableRules): void {
  const home = rows.get(game.home);
  const away = rows.get(game.away);
  if (!home || !away) return;
  home.played++;
  away.played++;
  home.goalsFor += game.homeGoals;
  home.goalsAgainst += game.awayGoals;
  away.goalsFor += game.awayGoals;
  away.goalsAgainst += game.homeGoals;
  away.awayGoals += game.awayGoals;
  if (game.homeGoals > game.awayGoals) {
    home.won++;
    away.lost++;
    home.points += rules.win;
    away.points += rules.loss;
  } else if (game.homeGoals < game.awayGoals) {
    away.won++;
    home.lost++;
    away.points += rules.win;
    home.points += rules.loss;
  } else {
    home.drawn++;
    away.drawn++;
    home.points += rules.draw;
    away.points += rules.draw;
  }
}

/** The records of `teams` from the games among them only. */
function miniTable(teams: readonly number[], games: readonly Result[], rules: TableRules): Map<number, Standing> {
  const rows = new Map(teams.map((t) => [t, emptyStanding(t)]));
  for (const game of games) addResult(rows, game, rules);
  return rows;
}

/** What one sort key says about a club: higher is better. Null when the key cannot be applied. */
function keyValue(key: string, row: Standing, headToHead: () => Map<number, Standing>, seat: number, rules: TableRules): number | null {
  switch (key) {
    case 'POINTS': return row.points;
    case 'GOALDIFF': return row.goalsFor - row.goalsAgainst;
    case 'GOALSFOR': return row.goalsFor;
    case 'GOALSAWAY': return row.awayGoals;
    case 'WINS': return row.won;
    case 'H2HPOINTS': return headToHead().get(row.team)?.points ?? 0;
    case 'H2HGOALDIFF': {
      const h = headToHead().get(row.team);
      return h ? h.goalsFor - h.goalsAgainst : 0;
    }
    case 'H2HGOALSFOR': return headToHead().get(row.team)?.goalsFor ?? 0;
    case 'H2HGOALSAWAY': return headToHead().get(row.team)?.awayGoals ?? 0;
    case 'TEAMRATING': return rules.rating(row.team) ?? 0;
    case 'PREVRANK': return -seat;
    default: return null;
  }
}

/**
 * The table of `teams` after `games`, best first. `teams` is the order the clubs came in
 * (slot 1 first); `start` holds what a club brings from an earlier stage (a split league).
 */
export function rankTable(teams: readonly number[], games: readonly Result[], rules: TableRules, start?: ReadonlyMap<number, Standing>): Standing[] {
  const rows = new Map<number, Standing>();
  for (const team of teams) rows.set(team, { ...(start?.get(team) ?? emptyStanding(team)), team });
  for (const game of games) addResult(rows, game, rules);
  const seat = new Map(teams.map((t, i) => [t, i]));

  const order = (level: readonly number[], from: number): number[] => {
    if (level.length <= 1) return [...level];
    for (let k = from; k < rules.sort.length; k++) {
      let mini: Map<number, Standing> | null = null;
      const headToHead = (): Map<number, Standing> => (mini ??= miniTable(level, games, rules));
      const values = new Map<number, number>();
      let usable = true;
      for (const team of level) {
        const value = keyValue(rules.sort[k]!, rows.get(team)!, headToHead, seat.get(team)!, rules);
        if (value === null) {
          usable = false;
          break;
        }
        values.set(team, value);
      }
      if (!usable) continue;
      const distinct = [...new Set(values.values())].sort((a, b) => b - a);
      if (distinct.length === 1) continue;
      // This key separates some of them. Each set that is still level goes on to the next key.
      return distinct.flatMap((value) => order(level.filter((t) => values.get(t) === value), k + 1));
    }
    return [...level].sort((a, b) => seat.get(a)! - seat.get(b)!);
  };

  return order(teams, 0).map((team) => rows.get(team)!);
}
