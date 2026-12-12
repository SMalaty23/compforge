import type { Db } from '../db.ts';
import { ARAB_LEAGUE, menNationalTeams } from '../national.ts';
import { fcNations } from '../worlddb/fc.ts';
import { fail, type Round } from './common.ts';
import type { CustomSpec, CustomStageSpec, SlotSource } from './custom.ts';
import { COLLECTOR_SORT, groupsCup } from './groups.ts';

const range = (count: number) => Array.from({ length: count }, (_, i) => i);
const place = (stage: number, group: number, position: number): SlotSource => ({ stage, group, position });
const round = (day: number, matches: number): Round => [{ day, min: matches, max: matches, time: 1900 }];
const cycle: CustomSpec['settings'] = { comp: [['schedule_year_start', 2026], ['schedule_year_offset', 4], ['schedule_internationaldependency', 'NONE']] };

// AFC's 2027 final draw, in group order. Resolve country codes against the project's own IDs.
const ASIAN_GROUPS = ['SA KW OM PS', 'UZ BH KP JO', 'IR SY KG CN', 'AU TJ IQ SG', 'KR AE VN YE', 'JP QA TH ID'];
export function asianCupTeams(db: Db): number[][] {
  const teams = new Map(menNationalTeams(db).map(team => [team.nation, team.teamId]));
  const byCode = new Map(fcNations(db).map(n => [n.iso2, teams.get(n.nationId)]));
  return ASIAN_GROUPS.map(group => group.split(' ').flatMap(code => byCode.get(code) ?? []));
}

export function asianCupFromTeams(assetId: number, groups: number[][]): CustomSpec {
  const teams = groups.flat();
  if (groups.length !== 6 || groups.some(g => g.length !== 4) || new Set(teams).size !== 24 ||
      teams.some(id => !Number.isSafeInteger(id) || id < 1)) fail('The Asian Cup needs its 24 different national teams. Make the missing sides in National teams and reload.');
  return groupsCup({ assetId, compType: 'INTERCUP', through: 'bestThirds',
    entry: [{ short: 'ENTRANTS', type: 'setup', groups: groups.map(teams => ({ slots: 4, fill: [{ teams }] })) }],
    seats: groups.map((_, g) => range(4).map(i => place(0, g, i + 1))), groupSize: 4, games: 1,
    groupStage: { groupRounds: groups.map((_, g) => [375, 380, 385].map(day => round(day + Math.floor(g / 2), 2))) },
    knockout: [8, 4, 2, 1].map((n, r) => ({ tieRounds: range(n).map(i => [round([390, 396, 400, 404][r]! + Math.floor(i / 2), 1)]) })),
    settings: cycle });
}

/** Career Gold Cup. The four QF losers are ranked on the group records alone, as requested. */
export function goldCupFromTeams(assetId: number, teams: number[]): CustomSpec {
  if (teams.length !== 16 || new Set(teams).size !== 16 || teams.some(id => !Number.isSafeInteger(id) || id < 1))
    fail('The Gold Cup needs 16 distinct Concacaf national teams. Make the missing sides and reload.');
  const entry: CustomStageSpec[] = [{ short: 'GOLDPOTS', type: 'setup', groups: range(4).map(i => ({
    slots: 4, fill: [{ teams: teams.slice(4 * i, 4 * i + 4) }],
  })) }];
  const spec = groupsCup({ assetId, compType: 'INTERCUP', through: 'paired', groupSize: 4, games: 1,
    entry, seats: range(4).map(() => range(4).map(p => place(0, p, 0))),
    groupStage: { groupRounds: range(4).map(g => [536, 540, 544].map(day => round(day + g % 2, 2))) },
    knockout: [4, 2, 1].map((n, r) => ({ rounds: [round([552, 556, 560][r]!, n)] })), settings: cycle });
  const groups = entry.length;
  const quarters = groups + 1;
  const stages = spec.stages.map((stage, i) => i === quarters ? { ...stage, short: 'GOLDQF' } : stage);
  return { ...spec, stages: [...stages, { short: 'GOLDLOSERS', type: 'setup', groups: [{
    slots: 4, from: range(4).map(g => place(quarters, g, 2)),
    settings: [['advance_standingskeep', { stage: groups }], ...COLLECTOR_SORT.map(key => ['standings_sort', key] as const)],
  }] }] };
}

/** These paths are written as group-to-group advancement when both cups are built. */
export function goldCupFeeds(path: string) {
  return [...range(4).map(g => ({ path: path + '/GOLDQF/G' + (g + 1), position: 1, slot: g + 1 })),
    ...range(2).map(i => ({ path: path + '/GOLDLOSERS/G1', position: i + 1, slot: 5 + i }))];
}

export function arabCupTeams(db: Db): number[] {
  const nations = new Set(fcNations(db).filter(n => n.iso2 && ARAB_LEAGUE.includes(n.iso2)).map(n => n.nationId));
  return menNationalTeams(db).filter(team => nations.has(team.nation))
    .sort((a, b) => b.overall - a.overall || a.teamId - b.teamId).map(team => team.teamId);
}

/** December 2029 career edition. The first ten seeds go straight to the group stage. */
export function arabCupFromTeams(assetId: number, teams: number[]): CustomSpec {
  if (teams.length !== 22 || new Set(teams).size !== 22 || teams.some(id => !Number.isSafeInteger(id) || id < 1))
    fail('The Arab Cup needs all 22 Arab League teams. Make the missing sides in National teams and reload.');
  const finalists = [...range(10).map(i => place(0, 0, i + 1)), ...range(6).map(i => place(1, i, 1))];
  const entry: CustomStageSpec[] = [
    { short: 'ARABENTRY', type: 'setup', groups: [{ slots: 22, fill: [{ teams }] }] },
    { short: 'ARABPRE', type: 'knockout', situation: 'QUALIFY', legs: 1, rounds: [round(1429, 6)],
      groups: range(6).map(i => ({ from: [place(0, 0, 11 + i), place(0, 0, 22 - i)] })) },
    { short: 'ARABPOTS', type: 'setup', groups: range(4).map(i => ({ slots: 4, from: finalists.slice(4 * i, 4 * i + 4) })) },
  ];
  return groupsCup({ assetId, compType: 'INTERCUP', through: 'paired', entry,
    seats: range(4).map(() => range(4).map(p => place(2, p, 0))), groupSize: 4, games: 1,
    groupStage: { groupRounds: range(4).map(g => [1435, 1439, 1443].map(day => round(day + g % 2, 2))) },
    knockout: [4, 2, 1].map((n, r) => ({ rounds: [round([1447, 1451, 1455][r]!, n)] })),
    thirdPlace: { rounds: [round(1454, 1)] }, settings: cycle });
}

// UEFA 2026/27 draw, 31 March 2026. Four British associations share GB in nations.txt.
const NATIONS_DRAW = [
  'FR IT BE TR', 'DE NL RS GR', 'ES HR 14 CZ', 'PT DK NO 50',
  '42 CH SI MK', 'HU UA GE 35', 'IL AT IE XK', 'PL BA RO SE',
  'AL FI BY SM', 'ME AM CY LV', 'KZ SK FO MD', 'IS BG EE LU',
  'GI MT AD', 'LT AZ LI',
];

export function nationsLeagueTeams(db: Db): number[][] {
  const nations = new Map(fcNations(db).map(n => [n.iso2, n.nationId]));
  const teams = new Map(menNationalTeams(db).map(t => [t.nation, t.teamId]));
  return NATIONS_DRAW.map(row => row.split(' ').flatMap(code => teams.get(nations.get(code) ?? Number(code)) ?? []));
}

/** Fixed editions. Playoff results decide ties but do not rewrite next edition's FillWithTeam tasks. */
export function nationsLeagueFromTeams(assetId: number, groups: number[][]): CustomSpec {
  if (groups.length !== 14 || groups.some((g, i) => g.length !== (i < 12 ? 4 : 3)) ||
      new Set(groups.flat()).size !== 54 || groups.flat().some(id => !Number.isSafeInteger(id) || id < 1))
    fail('UEFA Nations League needs 54 different teams. Make the missing national teams and reload entrants.');

  // Separate stages allow the League C collector to read just its four groups.
  const stages: CustomStageSpec[] = ['A', 'B', 'C', 'D'].map((tier, i) => ({
    type: 'groups', short: 'UNL' + tier,
    sort: ['POINTS', 'H2HPOINTS', 'H2HGOALDIFF', 'H2HGOALSFOR', 'GOALDIFF', 'GOALSFOR', 'WINS'],
    groups: groups.slice(i * 4, i * 4 + 4).map(teams => ({
      slots: teams.length, games: 2, fill: [{ teams }],
      rounds: [270, 274, 277, 281, 319, 323].map(day => round(day, Math.floor(teams.length / 2))),
    })),
  }));
  const ties = (short: string, situation: string, days: number[], pairs: SlotSource[][]) =>
    stages.push({ type: 'knockout', short, situation, legs: days.length === 2 ? 2 : 1,
      groups: pairs.map(from => situation === 'FINAL' ? { from, zones: { champion: [1] } } : { from }), rounds: days.map(day => round(day, pairs.length)) }) - 1;
  const fourths = stages.push({ type: 'setup', short: 'UNLC4', groups: [{
    slots: 4, from: range(4).map(g => place(2, g, 4)),
    settings: [['advance_standingskeep', { stage: 2 }], ...COLLECTOR_SORT.map(k => ['standings_sort', k] as const)],
  }] }) - 1;
  for (const tier of [0, 1]) ties(tier ? 'UNLBC' : 'UNLAB', 'PLAYOFF', [458, 462],
    range(4).map(g => [place(tier, g, 3), place(tier + 1, g, 2)]));
  ties('UNLCD', 'PLAYOFF', [822, 826], range(2).map(g => [place(fourths, 0, g + 1), place(3, g, 2)]));
  // Fixed crossed bracket, with group winners at home in leg two.
  const qf = ties('UNLQF', 'QUARTER', [458, 462], [0, 2, 1, 3].map(g =>
    [place(0, g, 1), place(0, g ^ 1, 2)]));
  const sf = ties('UNLSF', 'SEMI', [527], [0, 2].map(g => [place(qf, g, 1), place(qf, g + 1, 1)]));
  ties('UNL3', 'THIRDPLACE', [531], [[place(sf, 0, 2), place(sf, 1, 2)]]);
  const final = ties('UNLF', 'FINAL', [531], [[place(sf, 0, 1), place(sf, 1, 1)]]);
  return { kind: 'custom', assetId, compType: 'CUP', stages, record: { stage: final, group: 0, places: 2 },
    settings: { comp: [['schedule_year_start', 2026], ['schedule_year_offset', 2], ['schedule_internationaldependency', 'NONE']] } };
}
