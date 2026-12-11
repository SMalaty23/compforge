import { fcNations } from '../worlddb/fc.ts';
import { menNationalTeams, CONFEDERATIONS } from '../national.ts';
import type { Db } from '../db.ts';
import { fail, type Round } from './common.ts';
import type { CustomSpec, CustomStageSpec, CustomSettingRow, SlotSource } from './custom.ts';
import { COLLECTOR_SORT, groupsCup } from './groups.ts';

export const WORLD_REGIONS = ['UEFA', 'CAF', 'AFC', 'CONCACAF', 'CONMEBOL', 'OFC'] as const;
export type Region = typeof WORLD_REGIONS[number];
export type WorldCupTeams = Record<Region, number[]>;
export const WORLD_ROUTE: Record<Region, string> = {
  UEFA: 'Twelve group winners qualify. The runners-up and the four strongest third-placed teams by FC rating contest four knockout paths.',
  CAF: 'Nine group winners qualify. The four best runners-up play for one intercontinental playoff place.',
  AFC: 'Preliminary ties reduce the field to 36. Nine groups send 18 teams into three groups of six. Six qualify there, two in the next round, and one reaches the intercontinental playoffs.',
  CONCACAF: 'Preliminary ties reduce the field to 30. Six groups send twelve teams into three final groups. The top two qualify and the two best thirds reach the intercontinental playoffs.',
  CONMEBOL: 'All ten play home and away. The top six qualify and seventh enters the intercontinental playoffs.',
  OFC: 'Four teams play for the eighth group-stage place. Two groups feed semifinals. The winner qualifies and the runner-up enters the intercontinental playoffs.',
};

/** Project entrants, strongest first for preliminary byes. Gibraltar is outside the six regions in nations.txt. */
export function worldCupTeams(db: Db): WorldCupTeams {
  const gibraltar = fcNations(db).find(n => n.iso2 === 'GI')?.nationId;
  const teams = menNationalTeams(db).sort((a, b) => b.overall - a.overall || a.teamId - b.teamId);
  const ids = (region: Region) => {
    const number = CONFEDERATIONS.find(([, code]) => code === region)![0];
    return teams.filter(t => t.confederation === number || (region === 'UEFA' && t.nation === gibraltar)).map(t => t.teamId);
  };
  return { UEFA: ids('UEFA'), CAF: ids('CAF'), AFC: ids('AFC'), CONCACAF: ids('CONCACAF'), CONMEBOL: ids('CONMEBOL'), OFC: ids('OFC') };
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const place = (stage: number, group: number, position: number): SlotSource => ({ stage, group, position });
const round = (day: number, games: number): Round => [{ day, min: games, max: games, time: 1945 }];
const places = (stage: number, groups: number, position: number) => range(groups).map(g => place(stage, g, position));

/** 2026 regional routes adapted for a career in which every host plays qualifying. Day zero is 28 Dec 2025. */
export function worldCupFromTeams(assetId: number, teams: WorldCupTeams): CustomSpec {
  const bounds: Record<Region, [number, number]> = { UEFA: [48, 60], CAF: [54, 54], AFC: [37, 54], CONCACAF: [31, 45], CONMEBOL: [10, 10], OFC: [11, 11] };
  const used = new Set<number>();
  for (const region of WORLD_REGIONS) {
    const list = teams[region];
    const [min, max] = bounds[region];
    if (!Array.isArray(list) || list.length < min || list.length > max) {
      fail(`${region} needs ${min === max ? min : min + ' to ' + max} national teams for this route. Open National teams, make the missing sides, then reload the entrants.`);
    }
    for (const id of list) {
      if (!Number.isSafeInteger(id) || id <= 0 || used.has(id)) fail(`Invalid or repeated national team ${id} in ${region}.`);
      used.add(id);
    }
  }
  const stages: CustomStageSpec[] = [];
  const add = (short: string, spec: CustomStageSpec) => stages.push({ short, ...spec }) - 1;
  const sources = (region: Region) => {
    const ids = teams[region];
    const stage = add(region + 'ENTRY', { type: 'setup', groups: [{ slots: ids.length, fill: [{ teams: ids }] }] });
    return range(ids.length).map(i => place(stage, 0, i + 1));
  };
  const pot = (short: string, from: SlotSource[], settings: CustomSettingRow[] = []) => {
    const stage = add(short, { type: 'setup', groups: [{ slots: from.length, from, settings }] });
    return range(from.length).map(i => place(stage, 0, i + 1));
  };
  const rank = (short: string, from: SlotSource[], carry?: number) => pot(short, from, carry === undefined
    ? [['standings_sort', 'TEAMRATING']]
    : [['advance_standingskeep', { stage: carry }], ...COLLECTOR_SORT.map((s): CustomSettingRow => ['standings_sort', s])]);
  const ties = (short: string, field: SlotSource[], day: number, legs: 1 | 2 = 1) => {
    const n = field.length / 2;
    return add(short, { type: 'knockout', situation: 'QUALIFY', legs,
      rounds: legs === 1 ? [round(day, n)] : [round(day, n), round(day + 4, n)],
      groups: range(n).map(i => ({ from: [field[i]!, field[field.length - 1 - i]!] })) });
  };
  const preliminary = (region: Region, target: number) => {
    const field = sources(region);
    const n = field.length - target;
    const byes = field.slice(0, field.length - 2 * n);
    const stage = ties(region + 'PRE', field.slice(byes.length), 257, 2);
    return [...byes, ...places(stage, n, 1)];
  };
  // One draw pot per seed band. The last band can be short (UEFA's groups of four and five).
  const groups = (short: string, field: SlotSource[], count: number, games: number, windows: number[]) => {
    const bands = range(Math.ceil(field.length / count)).map(i => field.slice(i * count, (i + 1) * count));
    // A single league table (CONMEBOL) takes everyone; no seed-band draw is needed.
    const pots = count === 1 ? null : add(short + 'POTS', { type: 'setup', groups: bands.map(from => ({ slots: from.length, from })) });
    return add(short, { type: 'groups', settings: [['match_matchsituation', 'QUALIFY']], groups: range(count).map(g => {
      const from = pots === null ? field : bands.flatMap((band, i) => g < band.length ? [place(pots, i, 0)] : []);
      const n = from.length;
      const rounds = range((n - 1 + n % 2) * games).map(i =>
        round(windows[Math.floor(i / 2)]! + i % 2 * 4, Math.floor(n / 2)));
      return { from, slots: n, games, rounds };
    }) });
  };
  // These are career windows, in pairs of matchdays four days apart (C981).
  // CAF starts after the project's 2027 AFCON. The last playoff precedes the 2030 finals.
  const direct: Partial<Record<Region, SlotSource[]>> = {};
  const playoffs: SlotSource[] = [];

  const eu = groups('UEFAQ', sources('UEFA'), 12, 2, [1179, 1257, 1350, 1385, 1420]);
  const thirds = rank('UEFATHIRDS', places(eu, 12, 3)).slice(0, 4);
  const euSemi = ties('UEFAPSF', [...places(eu, 12, 2), ...thirds], 1543);
  const euFinal = ties('UEFAPF', places(euSemi, 8, 1), 1547);
  direct.UEFA = [...places(eu, 12, 1), ...places(euFinal, 4, 1)];

  const af = groups('CAFQ', sources('CAF'), 9, 2, [815, 893, 986, 1021, 1056]);
  const runners = rank('CAFRUNNERS', places(af, 9, 2), af).slice(0, 4);
  const afSemi = ties('CAFPSF', runners, 1420);
  const afFinal = ties('CAFPF', places(afSemi, 2, 1), 1424);
  direct.CAF = places(af, 9, 1);
  playoffs.push(place(afFinal, 0, 1));

  const asia = groups('AFCQ2', preliminary('AFC', 36), 9, 2, [451, 529, 622]);
  const asia3 = groups('AFCQ3', [...places(asia, 9, 1), ...places(asia, 9, 2)], 3, 2, [815, 893, 986, 1021, 1056]);
  const asia4 = groups('AFCQ4', [...places(asia3, 3, 3), ...places(asia3, 3, 4)], 2, 1, [1350, 1358]);
  const asia5 = ties('AFCQ5', places(asia4, 2, 2), 1420, 2);
  direct.AFC = [...places(asia3, 3, 1), ...places(asia3, 3, 2), ...places(asia4, 2, 1)];
  playoffs.push(place(asia5, 0, 1));

  const north = groups('CONCACAFQ2', preliminary('CONCACAF', 30), 6, 1, [451, 529, 622]);
  const northFinal = groups('CONCACAFQ3', [...places(north, 6, 1), ...places(north, 6, 2)], 3, 2, [1257, 1350, 1385]);
  direct.CONCACAF = [...places(northFinal, 3, 1), ...places(northFinal, 3, 2)];
  playoffs.push(...rank('CONCACAFTHIRDS', places(northFinal, 3, 3), northFinal).slice(0, 2));

  const south = groups('CONMEBOLQ', sources('CONMEBOL'), 1, 2, [622, 657, 692, 815, 893, 986, 1021, 1056, 1179]);
  direct.CONMEBOL = range(6).map(i => place(south, 0, i + 1));
  playoffs.push(place(south, 0, 7));

  const oceania = sources('OFC');
  const ofcPre = ties('OFCPRESF', oceania.slice(7), 257);
  const ofcPreFinal = ties('OFCPREF', places(ofcPre, 2, 1), 261);
  const ofc = groups('OFCQ', [...oceania.slice(0, 7), place(ofcPreFinal, 0, 1)], 2, 1, [529, 622]);
  const ofcSemi = ties('OFCSF', [...places(ofc, 2, 1), ...places(ofc, 2, 2)], 1385);
  const ofcFinal = ties('OFCF', places(ofcSemi, 2, 1), 1389);
  direct.OFC = [place(ofcFinal, 0, 1)];
  playoffs.push(place(ofcFinal, 0, 2));

  const seeds = rank('INTERSEEDS', playoffs);
  const interSemi = ties('INTERSF', seeds.slice(2), 1543);
  const interFinal = ties('INTERF', [...seeds.slice(0, 2), ...places(interSemi, 2, 1)], 1547);
  // C1991 draws from separate confederation pots. These seat assignments give every
  // group one or two Europeans and at most one direct qualifier from each other region.
  // The two playoff winners have unknown confederations when these rows are written.
  const seats: SlotSource[][] = range(12).map(() => []);
  const distribute = (short: string, entrants: SlotSource[], letters: string) => {
    if (letters.length !== entrants.length) fail(short + ': finals places and entrants differ');
    const stage = add(short, { type: 'setup', groups: [{ slots: entrants.length, from: entrants }] });
    for (const letter of letters) seats[letter.charCodeAt(0) - 65]!.push(place(stage, 0, 0));
  };
  const europe = rank('UEFASEEDS', direct.UEFA);
  distribute('UEFAPOT1', europe.slice(0, 12), 'ABCDEFGHIJKL');
  distribute('UEFAPOT2', europe.slice(12), 'ABCD');
  distribute('CAFPOT', direct.CAF, 'ABCDEFGHI');
  distribute('AFCPOT', direct.AFC, 'EFGHIJKL');
  distribute('CONCACAFPOT', direct.CONCACAF, 'ACEGJK');
  distribute('CONMEBOLPOT', direct.CONMEBOL, 'BDFHJL');
  seats[8]!.push(direct.OFC[0]!); // The OFC champion owns this place outright.
  distribute('INTERPOT', places(interFinal, 2, 1), 'KL');
  const firstDay = 1627;
  return groupsCup({
    assetId, compType: 'INTERCUP', through: 'bestThirds', entry: stages,
    seats, groupSize: 4, games: 1,
    groupStage: { groupRounds: range(12).map(g => [0, 5, 10].map(d => round(firstDay + d + Math.floor(g / 3), 2))) },
    knockout: [16, 8, 4, 2, 1].map((n, r) => ({ tieRounds: range(n).map(i => [round(firstDay + 17 + 5 * r + Math.floor(i / 4), 1)]) })),
    thirdPlace: { rounds: [round(firstDay + 36, 1)] },
    settings: { comp: [['schedule_seasonstartmonth', 'AUG'], ['schedule_year_start', 2026], ['schedule_year_offset', 4], ['schedule_internationaldependency', 'NONE']] },
  });
}
