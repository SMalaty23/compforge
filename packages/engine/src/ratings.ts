/**
 * How FC 27 rates a player and a team, as the files show it (PLAYERS.md §3; pinned in the
 * build of 9 Dec 2026).
 *
 * A player's overall is a weighted sum of his attributes for his main position
 * (`preferredposition1`), in whole percent that add up to 100, rounded half up, plus a whole
 * point or two for some positions. Read off FC 27's `players.txt` (CONFIRMED from data): it
 * gives the overall of 20,341 of the 20,346 players with international reputation 1. The five
 * it does not give are four placeholder players of team 114019 ("FIFA Twist", every attribute
 * 1, overall 1) and one attacking midfielder rated 83 whose sum is 82 (player 259480). Players
 * with a higher reputation have 0 to 4 points more, which nothing in the files explains
 * (`REPUTATION_EXTRA`). The weights are the ones FIFA has used for years; the bonuses are new.
 *
 * The six card numbers (`pacdiv` ... `phypos`) are weighted sums too, exact for every player.
 *
 * What a team's four ratings are made of is not in the files. `teamRatings` is Claude's reading,
 * fitted on the 611 teams of the men's club leagues (PLAYERS.md "As built" has how well each
 * part fits). Pure: nothing here reads a table but the one row it is given.
 */
import { columnIndex, type Table } from './db.ts';
import { toInt } from './util.ts';

/** The 34 attributes of a player, as players.txt names its columns. */
export const ATTRIBUTES = [
  'crossing', 'finishing', 'headingaccuracy', 'shortpassing', 'volleys', 'dribbling', 'curve', 'freekickaccuracy', 'longpassing', 'ballcontrol',
  'acceleration', 'sprintspeed', 'agility', 'reactions', 'balance', 'shotpower', 'jumping', 'stamina', 'strength', 'longshots', 'aggression',
  'interceptions', 'positioning', 'vision', 'penalties', 'composure', 'defensiveawareness', 'standingtackle', 'slidingtackle',
  'gkdiving', 'gkhandling', 'gkkicking', 'gkpositioning', 'gkreflexes',
] as const;
export type Attribute = (typeof ATTRIBUTES)[number];
export type Attributes = Record<Attribute, number>;

/** A player's attributes as a row of players.txt has them (NaN for a column the table does not have). */
export function attributesOf(players: Table, row: readonly string[]): Attributes {
  const out = {} as Attributes;
  for (const name of ATTRIBUTES) out[name] = toInt(row[columnIndex(players, name)]);
  return out;
}

/** An attribute is 1 to 99 (every attribute of stock is 1 to 97). */
export const ATTRIBUTE_MIN = 1;
export const ATTRIBUTE_MAX = 99;

export interface PositionFormula {
  /** A short name: GK, FB, CB, CDM, WM, CM, CAM, W, ST. */
  name: string;
  /** The position codes it rates (players.txt `preferredposition1`, a formation's `position0` to `position10`). */
  positions: readonly number[];
  /** Whole percent; they add up to 100. */
  weights: Partial<Readonly<Record<Attribute, number>>>;
  /** Whole points added after rounding. */
  bonus: number;
}

/**
 * The overall of each position (CONFIRMED from data, 9 Dec 2026). The twelve main positions
 * FC 27's players have are 0, 3, 5, 7, 10, 12, 14, 16, 18, 23, 25 and 27; a formation also has
 * the right and left of a centre position (4 and 6, 9 and 11, 13 and 15, 17 and 19, 24 and 26),
 * which are rated as the centre. Codes 1, 2, 8 and 20 to 22 (sweeper, wing-backs, forwards
 * behind the striker) are in no player's main position and in no club team's formation, so
 * nothing here rates them.
 */
export const POSITION_FORMULAS: readonly PositionFormula[] = [
  {
    name: 'GK', positions: [0], bonus: 1,
    weights: { gkdiving: 21, gkhandling: 21, gkpositioning: 21, gkreflexes: 21, reactions: 11, gkkicking: 5 },
  },
  {
    name: 'FB', positions: [3, 7], bonus: 2,
    weights: {
      slidingtackle: 14, interceptions: 12, standingtackle: 11, crossing: 9, reactions: 8, stamina: 8, defensiveawareness: 8, ballcontrol: 7, sprintspeed: 7,
      shortpassing: 7, acceleration: 5, headingaccuracy: 4,
    },
  },
  {
    name: 'CB', positions: [4, 5, 6], bonus: 0,
    weights: {
      standingtackle: 17, defensiveawareness: 14, interceptions: 13, strength: 10, headingaccuracy: 10, slidingtackle: 10, aggression: 7, shortpassing: 5,
      reactions: 5, ballcontrol: 4, jumping: 3, sprintspeed: 2,
    },
  },
  {
    name: 'CDM', positions: [9, 10, 11], bonus: 1,
    weights: {
      shortpassing: 14, interceptions: 14, standingtackle: 12, ballcontrol: 10, longpassing: 10, defensiveawareness: 9, reactions: 7, stamina: 6, aggression: 5,
      slidingtackle: 5, strength: 4, vision: 4,
    },
  },
  {
    name: 'WM', positions: [12, 16], bonus: 1,
    weights: {
      dribbling: 15, ballcontrol: 13, shortpassing: 11, crossing: 10, positioning: 8, reactions: 7, acceleration: 7, vision: 7, sprintspeed: 6, finishing: 6,
      stamina: 5, longpassing: 5,
    },
  },
  {
    name: 'CM', positions: [13, 14, 15], bonus: 0,
    weights: {
      shortpassing: 17, ballcontrol: 14, vision: 13, longpassing: 13, reactions: 8, dribbling: 7, positioning: 6, stamina: 6, standingtackle: 5,
      interceptions: 5, longshots: 4, finishing: 2,
    },
  },
  {
    name: 'CAM', positions: [17, 18, 19], bonus: 0,
    weights: {
      shortpassing: 16, ballcontrol: 15, vision: 14, dribbling: 13, positioning: 9, reactions: 7, finishing: 7, longshots: 5, acceleration: 4, longpassing: 4,
      sprintspeed: 3, agility: 3,
    },
  },
  {
    name: 'W', positions: [23, 27], bonus: 0,
    weights: {
      dribbling: 16, ballcontrol: 14, finishing: 10, crossing: 9, positioning: 9, shortpassing: 9, reactions: 7, acceleration: 7, sprintspeed: 6, vision: 6,
      longshots: 4, agility: 3,
    },
  },
  {
    name: 'ST', positions: [24, 25, 26], bonus: 0,
    weights: {
      finishing: 18, positioning: 13, headingaccuracy: 10, shotpower: 10, ballcontrol: 10, reactions: 8, dribbling: 7, strength: 5, sprintspeed: 5,
      shortpassing: 5, acceleration: 4, longshots: 3, volleys: 2,
    },
  },
];

/** The main positions FC 27's players have (`preferredposition1`). */
export const MAIN_POSITIONS: readonly number[] = [0, 3, 5, 7, 10, 12, 14, 16, 18, 23, 25, 27];

/**
 * Short names of the position codes, as FIFA has long named them. The twelve main positions are
 * named in PLAYERS.md §3.1; the others are FIFA's names for the places of a formation.
 */
export const POSITION_NAMES: Readonly<Record<number, string>> = {
  0: 'GK', 1: 'SW', 2: 'RWB', 3: 'RB', 4: 'RCB', 5: 'CB', 6: 'LCB', 7: 'LB', 8: 'LWB', 9: 'RDM', 10: 'CDM', 11: 'LDM', 12: 'RM', 13: 'RCM', 14: 'CM',
  15: 'LCM', 16: 'LM', 17: 'RAM', 18: 'CAM', 19: 'LAM', 20: 'RF', 21: 'CF', 22: 'LF', 23: 'RW', 24: 'RS', 25: 'ST', 26: 'LS', 27: 'LW',
};

const FORMULA_OF = new Map<number, PositionFormula>(POSITION_FORMULAS.flatMap((f) => f.positions.map((p) => [p, f] as const)));

/** The formula that rates a position code, or null for a code nothing rates (1, 2, 8, 20 to 22, or not a position). */
export function formulaOf(position: number): PositionFormula | null {
  return FORMULA_OF.get(position) ?? null;
}

/**
 * Attributes that move when a player is brought to a rating (PLAYERS.md §4.2): the ones that
 * carry 3 percent or more of his position's overall.
 */
export const MOVING_WEIGHT = 3;

/** A position's sum in hundredths, before rounding: what the attributes give. */
function weighted(attrs: Readonly<Attributes>, formula: PositionFormula): number {
  let sum = 0;
  for (const [name, w] of Object.entries(formula.weights) as [Attribute, number][]) sum += w * attrs[name];
  return sum;
}

/** The overall `attrs` give a player of `position`, or null for a position nothing rates. Reputation 1: see `REPUTATION_EXTRA`. */
export function overallOf(attrs: Readonly<Attributes>, position: number): number | null {
  const formula = formulaOf(position);
  return formula === null ? null : Math.floor((weighted(attrs, formula) + 50) / 100) + formula.bonus;
}

/**
 * What players with a higher international reputation have on top of their sum, as stock has it
 * (CONFIRMED from data, 9 Dec 2026): reputation 2, 240 of 241 players +0 and one +1; reputation 3,
 * 656 +0, 106 +1, 2 +2; reputation 4, 53 +0, 117 +1, 2 +2; reputation 5, 22 +0, 73 +1, 4 +2, 1 +4.
 * Nothing in the files says who gets what, so it is EA's own. A made player has reputation 1.
 */
export const REPUTATION_EXTRA: Readonly<Record<number, readonly [low: number, high: number]>> = { 1: [0, 0], 2: [0, 1], 3: [0, 2], 4: [0, 2], 5: [0, 4] };

/** The six card numbers of players.txt. */
export const CARD_NUMBERS = ['pacdiv', 'shohan', 'paskic', 'driref', 'defspe', 'phypos'] as const;
export type CardNumber = (typeof CARD_NUMBERS)[number];

/** An outfield player's card numbers, whole percent, rounded half up (CONFIRMED from data: exact for every outfield player of stock). */
export const OUTFIELD_CARDS: Readonly<Record<CardNumber, Partial<Readonly<Record<Attribute, number>>>>> = {
  pacdiv: { sprintspeed: 55, acceleration: 45 },
  shohan: { finishing: 45, shotpower: 20, longshots: 20, volleys: 5, penalties: 5, positioning: 5 },
  paskic: { shortpassing: 35, vision: 20, crossing: 20, longpassing: 15, curve: 5, freekickaccuracy: 5 },
  driref: { dribbling: 45, ballcontrol: 30, agility: 10, composure: 5, reactions: 5, balance: 5 },
  defspe: { standingtackle: 30, defensiveawareness: 30, interceptions: 20, headingaccuracy: 10, slidingtackle: 10 },
  phypos: { strength: 50, stamina: 25, aggression: 20, jumping: 5 },
};

/**
 * A goalkeeper's card numbers (CONFIRMED from data: exact for every goalkeeper of stock): five are
 * a goalkeeping attribute each, and the fifth, his speed, is 40 percent sprint speed and 60
 * percent acceleration (an outfield player's pace is 55 and 45).
 */
export const GOALKEEPER_CARDS: Readonly<Record<CardNumber, Partial<Readonly<Record<Attribute, number>>>>> = {
  pacdiv: { gkdiving: 100 },
  shohan: { gkhandling: 100 },
  paskic: { gkkicking: 100 },
  driref: { gkreflexes: 100 },
  defspe: { sprintspeed: 40, acceleration: 60 },
  phypos: { gkpositioning: 100 },
};

/** The six card numbers of a player of `position`. */
export function cardNumbersOf(attrs: Readonly<Attributes>, position: number): Record<CardNumber, number> {
  const table = position === 0 ? GOALKEEPER_CARDS : OUTFIELD_CARDS;
  const out = {} as Record<CardNumber, number>;
  for (const card of CARD_NUMBERS) {
    let sum = 0;
    for (const [name, w] of Object.entries(table[card]) as [Attribute, number][]) sum += w * attrs[name];
    out[card] = Math.floor((sum + 50) / 100);
  }
  return out;
}

/**
 * Potential minus overall by age, the median over the 16,983 players of the men's club
 * leagues (where a made player's model player comes from), ages on 1 July 2026; of an even
 * number of players the lower middle one. Read off stock on 9 Dec 2026. A younger player
 * counts as 16, an older one as 40.
 */
export const POTENTIAL_GAP: readonly (readonly [age: number, gap: number])[] = [
  [16, 20], [17, 19], [18, 17], [19, 15], [20, 12], [21, 11], [22, 9], [23, 7], [24, 6], [25, 5], [26, 3], [27, 2], [28, 2], [29, 2], [30, 2],
  [31, 2], [32, 2], [33, 3], [34, 3], [35, 4], [36, 5], [37, 5], [38, 6], [39, 6], [40, 7],
];
const GAP_OF = new Map(POTENTIAL_GAP);
const [YOUNGEST, OLDEST] = [POTENTIAL_GAP[0]![0], POTENTIAL_GAP[POTENTIAL_GAP.length - 1]![0]];

/** A player's potential: his rating plus the usual for his age, never below his rating and never above 99. */
export function potentialFor(rating: number, age: number): number {
  const gap = GAP_OF.get(Math.min(OLDEST, Math.max(YOUNGEST, Math.trunc(age)))) ?? 0;
  return Math.min(ATTRIBUTE_MAX, Math.max(rating, rating + gap));
}

const DAY = 86_400_000;
/**
 * Day 0 of `players.birthdate`: 14 Oct 1582, the first day of the Gregorian calendar. Claude's
 * reading (PLAYERS.md §3.3): the ages it gives come out right for footballers.
 */
export const BIRTHDATE_DAY_ZERO = Date.UTC(1582, 9, 14);
/** The day ages are counted on: 1 July 2026, as FC 27's season starts. */
export const AGES_ON = Date.UTC(2026, 6, 1);

/** A player's age in whole years on a day, from `players.birthdate`. */
export function ageOn(birthdate: number, on: number = AGES_ON): number {
  const born = new Date(BIRTHDATE_DAY_ZERO + birthdate * DAY);
  const day = new Date(on);
  let age = day.getUTCFullYear() - born.getUTCFullYear();
  if (day.getUTCMonth() < born.getUTCMonth() || (day.getUTCMonth() === born.getUTCMonth() && day.getUTCDate() < born.getUTCDate())) age--;
  return age;
}

/**
 * `attrs` moved so that a player of `position` is rated `target` (PLAYERS.md §4.2): every
 * attribute that carries 3 percent or more of the position's overall moves by the same number
 * of points, as few as it takes, and stays between 1 and 99. A point moves the sum by less
 * than one point of rating, so some number of points always gives the target exactly, unless
 * the attributes run into 1 or 99 first; then the attributes with smaller weights move too, one
 * point at a time, the heaviest first. Null when the target cannot be reached that way, or
 * nothing rates the position.
 */
export function moveToRating(attrs: Readonly<Attributes>, position: number, target: number): Attributes | null {
  const formula = formulaOf(position);
  if (formula === null || !Number.isInteger(target)) return null;
  const rate = (a: Readonly<Attributes>): number => Math.floor((weighted(a, formula) + 50) / 100) + formula.bonus;
  const moving = (Object.entries(formula.weights) as [Attribute, number][]).filter(([, w]) => w >= MOVING_WEIGHT).map(([name]) => name);
  const shifted = (d: number): Attributes => {
    const out = { ...attrs };
    for (const name of moving) out[name] = Math.min(ATTRIBUTE_MAX, Math.max(ATTRIBUTE_MIN, attrs[name] + d));
    return out;
  };
  const now = rate(attrs);
  if (now === target) return { ...attrs };
  const step = target > now ? 1 : -1;
  let best = { ...attrs };
  for (let d = step; Math.abs(d) <= ATTRIBUTE_MAX; d += step) {
    const next = shifted(d);
    const rated = rate(next);
    if (rated === target) return next;
    if ((step > 0 && rated > target) || (step < 0 && rated < target)) return null;
    // No attribute moved any more: they are all at 1 or 99.
    if (moving.every((name) => next[name] === best[name])) break;
    best = next;
  }
  // The rest of the weighted attributes, a point at a time, the heaviest first.
  const rest = (Object.entries(formula.weights) as [Attribute, number][]).sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const out = { ...best };
  for (let guard = 0; guard < 99 * rest.length; guard++) {
    if (rate(out) === target) return out;
    const name = rest.find((n) => (step > 0 ? out[n] < ATTRIBUTE_MAX : out[n] > ATTRIBUTE_MIN));
    if (name === undefined) return null;
    out[name] += step;
    if ((step > 0 && rate(out) > target) || (step < 0 && rate(out) < target)) return null;
  }
  return null;
}

/** One place of a team's eleven: the position code of its formation, and the overall of the player there. */
export interface ElevenPlace {
  position: number;
  overall: number;
}

/** A formation's own count of defenders, midfielders and attackers (formations.txt; halves where a place is shared, as a holding midfielder is). */
export interface FormationLines {
  defenders: number;
  midfielders: number;
  attackers: number;
}

export interface TeamRatings {
  overall: number;
  attack: number;
  midfield: number;
  defence: number;
}

/** Where a team's ratings are in teams.txt: each with its matchday twin, which is the same in all 611 club teams of stock. */
export const TEAM_RATING_COLUMNS: Readonly<Record<keyof TeamRatings, readonly [string, string]>> = {
  overall: ['overallrating', 'matchdayoverallrating'],
  attack: ['attackrating', 'matchdayattackrating'],
  midfield: ['midfieldrating', 'matchdaymidfieldrating'],
  defence: ['defenserating', 'matchdaydefenserating'],
};

/** Which line a position code is in: the back (1 to 8), midfield (9 to 19), up front (20 to 27). The goalkeeper is in none. */
export function lineOf(position: number): 'defence' | 'midfield' | 'attack' | null {
  if (position >= 1 && position <= 8) return 'defence';
  if (position >= 9 && position <= 19) return 'midfield';
  if (position >= 20 && position <= 27) return 'attack';
  return null;
}

/**
 * A team's four ratings from its eleven (Claude's reading, fitted on the 611 teams of the men's
 * club leagues of stock, 9 Dec 2026):
 *
 *  - defence, midfield and attack: the mean overall of the places of that line, rounded down;
 *  - overall: the three lines and the goalkeeper, each line counted as many times as the
 *    formation says it has players (`FormationLines`), the goalkeeper once, the mean rounded down.
 *
 * How well each fits stock is in PLAYERS.md ("As built"); none is exact, and the attack is
 * within 1 point for fewer than 9 teams in 10. A line with no place, which no club team of stock
 * has, and a team with no goalkeeper, take the mean of the eleven.
 */
export function teamRatings(eleven: readonly ElevenPlace[], lines: FormationLines): TeamRatings {
  const all = eleven.map((p) => p.overall);
  const meanDown = (xs: readonly number[]): number => Math.floor(xs.reduce((a, b) => a + b, 0) / xs.length);
  const whole = all.length === 0 ? 0 : meanDown(all);
  const of = (line: 'defence' | 'midfield' | 'attack'): number => {
    const xs = eleven.filter((p) => lineOf(p.position) === line).map((p) => p.overall);
    return xs.length === 0 ? whole : meanDown(xs);
  };
  const defence = of('defence');
  const midfield = of('midfield');
  const attack = of('attack');
  const keeper = eleven.find((p) => p.position === 0)?.overall ?? whole;
  // The counts are whole or halves, so twice each is a whole number and the mean is worked out without rounding errors.
  const [d, m, a] = [lines.defenders, lines.midfielders, lines.attackers].map((n) => Math.round(n * 2));
  const total = d! + m! + a! + 2;
  const overall = total <= 2 ? whole : Math.floor((defence * d! + midfield * m! + attack * a! + keeper * 2) / total);
  return { overall, attack, midfield, defence };
}
