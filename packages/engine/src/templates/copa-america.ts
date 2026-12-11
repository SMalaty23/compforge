import type { Db } from '../db.ts';
import { fail, type Round } from './common.ts';
import type { CustomSpec, CustomStageSpec, SlotSource } from './custom.ts';
import { groupsCup } from './groups.ts';
import { goldCupFeeds } from './continental-cups.ts';
import { worldCupTeams } from './world-cup.ts';

export interface CopaTeams {
  CONMEBOL: number[];
  CONCACAF: number[];
  /** When present, the user supplies the six qualifiers from the Gold Cup. */
  qualified?: number[];
  goldCupPath?: string;
}

export function copaTeams(db: Db): CopaTeams {
  const { CONMEBOL, CONCACAF } = worldCupTeams(db);
  return { CONMEBOL, CONCACAF };
}

const round = (day: number, matches: number): Round => [{ day, min: matches, max: matches, time: 2000 }];
const place = (stage: number, group: number, position: number): SlotSource => ({ stage, group, position });

export function copaAmericaFromTeams(assetId: number, field: CopaTeams): CustomSpec {
  const { CONMEBOL: south, CONCACAF: north, qualified } = field;
  const all = [...south, ...north];
  if (all.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(all).size !== all.length) fail('Copa entrants must have distinct national team IDs.');
  if (south.length !== 10) fail('Copa América needs all ten CONMEBOL national teams. Make the missing teams and reload entrants.');
  if (!field.goldCupPath && qualified && (qualified.length !== 6 || new Set(qualified).size !== 6 || qualified.some(id => !north.includes(id)))) fail('Select six different Concacaf teams that qualified through the Gold Cup.');
  const entry: CustomStageSpec[] = [{ short: 'SOUTH', type: 'setup', groups: [{ slots: 10, fill: [{ teams: south }] }] }];
  let guests: SlotSource[];
  if (field.goldCupPath) {
    entry.push({ short: 'GUESTS', type: 'setup', groups: [{ slots: 6, fromOutside: goldCupFeeds(field.goldCupPath) }] });
    guests = Array.from({ length: 6 }, (_, i) => place(1, 0, i + 1));
  } else if (qualified) {
    entry.push({ short: 'GUESTS', type: 'setup', groups: [{ slots: 6, fill: [{ teams: qualified }] }] });
    guests = qualified.map((_, i) => place(1, 0, i + 1));
  } else {
    if (north.length < 18 || north.length > 42) fail('Six qualifying groups need 18 to 42 Concacaf teams. Make more national teams or choose the six Gold Cup qualifiers.');
    // One random draw per rating band. Each band sends at most one team to a group.
    const bands = Array.from({ length: Math.ceil(north.length / 6) }, (_, i) => north.slice(i * 6, i * 6 + 6));
    entry.push({ short: 'NORTHPOTS', type: 'setup', groups: bands.map(teams => ({ slots: teams.length, fill: [{ teams }] })) });
    entry.push({ short: 'NORTHQ', type: 'groups', settings: [['match_matchsituation', 'QUALIFY']],
      groups: Array.from({ length: 6 }, (_, group) => {
        const from = bands.flatMap((band, i) => group < band.length ? [place(1, i, 0)] : []);
        const count = from.length;
        const rounds = Array.from({ length: count - 1 + count % 2 }, (_, i) => round(535 + 4 * i, Math.floor(count / 2)));
        return { from, slots: count, games: 1, rounds };
      }) });
    guests = Array.from({ length: 6 }, (_, g) => place(2, g, 1));
  }
  const pot = entry.length;
  entry.push({ short: 'FINALPOTS', type: 'setup', groups: [
    { slots: 10, from: south.map((_, i) => place(0, 0, i + 1)) }, { slots: 6, from: guests },
  ] });
  // Two or three South American teams in each finals group.
  const seats = [3, 3, 2, 2].map(n => Array.from({ length: 4 }, (_, i) => place(pot, i < n ? 0 : 1, 0)));
  return groupsCup({ assetId, compType: 'INTERCUP', through: 'paired', entry, seats, groupSize: 4, games: 1,
    groupStage: { groupRounds: seats.map((_, g) => [901, 905, 909].map(day => round(day + g % 2, 2))) },
    knockout: [4, 2, 1].map((ties, i) => ({ rounds: [round([915, 919, 924][i]!, ties)] })),
    thirdPlace: { rounds: [round(923, 1)] },
    settings: { comp: [['schedule_year_start', 2026], ['schedule_year_offset', 4], ['schedule_internationaldependency', 'NONE']] },
  });
}
