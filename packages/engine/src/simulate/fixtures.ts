/**
 * Who plays whom, round by round. Seats are places in a group's list of clubs, counted from 0.
 *
 * The game's own way of making a fixture list is not known. What is used here is the plain
 * round robin every league runs on (each round is a full set of games, each pair meets the
 * number of times `num_games` says), which gives the right number of rounds and games. Which
 * pair meets in which round will differ from the game.
 */

export interface Pairing {
  /** Round of the group, counted from 0. */
  round: number;
  home: number;
  away: number;
}

/**
 * A round robin for `clubs` seats in which every pair meets `meetings` times, home and away
 * swapped from one meeting to the next. With an odd number of clubs one sits out each round.
 * `rounds` cuts the list short (the UEFA league phase: 36 clubs, 8 games each).
 */
export function roundRobin(clubs: number, meetings: number, rounds?: number): Pairing[] {
  if (clubs < 2 || meetings < 1) return [];
  const seats = clubs % 2 === 0 ? clubs : clubs + 1;
  const perCycle = seats - 1;
  const total = Math.min(perCycle * meetings, rounds ?? Infinity);
  const out: Pairing[] = [];
  // The circle method: seat 0 stays, the others move on one place each round.
  const order = Array.from({ length: seats }, (_, i) => i);
  for (let round = 0; round < total; round++) {
    const cycle = Math.floor(round / perCycle);
    const turn = round % perCycle;
    if (turn === 0 && round > 0) for (let i = 0; i < seats; i++) order[i] = i;
    for (let i = 0; i < seats / 2; i++) {
      const a = order[i]!;
      const b = order[seats - 1 - i]!;
      if (a >= clubs || b >= clubs) continue; // the empty seat of an odd group: this club sits out
      // Alternate who is at home, and turn every pairing round on the next meeting.
      const flip = (i === 0 ? turn % 2 === 1 : i % 2 === 1) !== (cycle % 2 === 1);
      out.push({ round, home: flip ? b : a, away: flip ? a : b });
    }
    order.splice(1, 0, order.pop()!);
  }
  return out;
}

/** How many rounds a round robin of `clubs` takes when every pair meets `meetings` times. */
export function roundRobinRounds(clubs: number, meetings: number): number {
  if (clubs < 2 || meetings < 1) return 0;
  return (clubs % 2 === 0 ? clubs - 1 : clubs) * meetings;
}
