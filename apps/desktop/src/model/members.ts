/**
 * Which clubs sit in a group.
 *
 * Compdata holds slots, not clubs (CLAUDE.md section 4.1). The clubs are named by the
 * season-start tasks that fill the group, or arrive later through advancement. This file
 * resolves what can be resolved from confirmed facts and says so when it cannot:
 *
 *  - `FillFromLeague` / `FillFromLeagueInOrder` with a league id: the clubs of that league
 *    from leagueteamlinks.txt, in the database's current table order.
 *  - `FillWithTeam`: that team in that slot.
 *  - `FillFromCompTable` n and `FillFromCompTableBackupLeague` n: the first n teams of that
 *    competition's initteams rows, which are last season's final standings (CONFIRMED, Samer).
 *  - advancement from a league table: the club that holds the place right now ("as it stands").
 *  - everything else (coefficient ranks, draws): the slot is described, no club is named.
 *
 * Still not known, so not modelled: which club comes in when a comp-table club is already in
 * (a double winner), and whether several groups of one competition that each ask the same
 * table for n (the four EURO pots) each take the next n. See CLAUDE.md section 12.
 */
import {
  compOf, indexes, LEVEL, slotCount, TASK_COL, toInt, type CompNode,
} from '@compforge/engine';
import type { Ctx, LeagueLink } from './context.ts';
import { cached } from './context.ts';
import { ordinal } from './format.ts';
import { compName, objectName, teamCode, teamName } from './names.ts';
import { leagueLabel, stageKind, stageOf } from './structure.ts';

export interface Club {
  id: number;
  name: string;
  /** Three letters for the kit badge. */
  code: string;
  color: string | null;
  color2: string | null;
}

export interface Member {
  club: Club | null;
  /** The club's row in its league, when the group IS that league's table. */
  link: LeagueLink | null;
  /** Where the slot's team comes from when it is not a plain league fill: "1st of First Stage", "Winner of Semi-Finals, tie 2". */
  source: string | null;
  /** The club shown only holds the place right now; the season decides who really arrives. */
  provisional: boolean;
}

export interface GroupMembers {
  /** One entry per slot, slot 1 first. */
  members: Member[];
  /** The single league this group is the table of, or null. */
  leagueId: number | null;
  /** Things the reader should know: a count that does not fit, a fill that could not be resolved. */
  notes: string[];
}

export function club(ctx: Ctx, teamId: number): Club {
  const team = ctx.teams.get(teamId);
  return {
    id: teamId,
    name: teamName(ctx, teamId),
    code: teamCode(ctx, teamId),
    color: team?.color1 ?? null,
    color2: team?.color2 ?? null,
  };
}

const EMPTY: Member = { club: null, link: null, source: null, provisional: false };

/**
 * What to call a group when it is the source or target of something: its own name, else
 * its stage's name, with a number when the stage has several unnamed groups.
 */
export function groupTitle(ctx: Ctx, group: CompNode): string {
  const own = objectName(ctx, group);
  const parent = ctx.model.nodes.get(group.parent);
  // A group can sit inside a group (EFL Trophy sections, MLS conference rounds).
  const sectionName = parent?.level === LEVEL.GROUP ? objectName(ctx, parent) : '';
  if (own !== '') return sectionName !== '' ? `${sectionName}, ${own}` : own;

  const stage = stageOf(ctx, group.id);
  const base = sectionName || (stage ? objectName(ctx, stage) || stage.short : '');
  if (!parent) return base || group.short;
  const siblings = parent.children.filter((c) => slotCount(ctx.model, c) > 0);
  if (siblings.length <= 1) return base || group.short;
  const n = siblings.indexOf(group.id) + 1;
  const word = slotCount(ctx.model, group.id) === 2 && isKnockout(ctx, group) ? 'tie' : 'group';
  return base !== '' ? `${base}, ${word} ${n}` : `${word.charAt(0).toUpperCase()}${word.slice(1)} ${n}`;
}

export function isKnockout(ctx: Ctx, group: CompNode): boolean {
  const own = stageKind(ctx, group);
  if (own !== 'other') return own === 'knockout';
  const stage = stageOf(ctx, group.id);
  return stage !== null && stageKind(ctx, stage) === 'knockout';
}

/**
 * What to call a group that teams come from, as seen from the competition `viewer`: its
 * title, with the competition's name in front when it belongs to another one.
 */
export function sourceName(ctx: Ctx, from: CompNode, viewer: CompNode | null): string {
  const title = groupTitle(ctx, from);
  const comp = compOf(ctx.model, from.id);
  if (!comp || !viewer || comp.id === viewer.id) return title;
  // "5th of EFL Championship" is enough when that competition has a single table.
  const stage = stageOf(ctx, from.id);
  const alone = stage !== null && stageKind(ctx, stage) === 'league' && stage.children.filter((c) => slotCount(ctx.model, c) > 0).length === 1
    && comp.children.filter((c) => { const s = ctx.model.nodes.get(c); return s !== undefined && stageKind(ctx, s) === 'league'; }).length === 1;
  return alone ? compName(ctx, comp) : `${compName(ctx, comp)}, ${title}`;
}

/**
 * "5th of League" / "Winner of Eliminator Tie, tie 1" / "Drawn from Round 3 Draw".
 * In a two-team knockout tie, position 1 is the winner and position 2 the loser
 * (CONFIRMED, Samer; CLAUDE.md section 4.4).
 */
export function sourceLabel(ctx: Ctx, from: CompNode, position: number, viewer: CompNode | null): string {
  const where = sourceName(ctx, from, viewer);
  if (position === 0) return `Drawn from ${where}`;
  if (slotCount(ctx.model, from.id) === 2 && isKnockout(ctx, from)) {
    return `${position === 1 ? 'Winner' : position === 2 ? 'Loser' : ordinal(position)} of ${where}`;
  }
  return `${ordinal(position)} of ${where}`;
}

/**
 * A competition's table as the season-start tasks read it: its initteams rows, which are
 * last season's final standings (CLAUDE.md section 4.7). Index 0 is the champion; a place
 * the file leaves empty (`-1`) or does not list is null.
 */
export function compTable(ctx: Ctx, compId: number): (number | null)[] {
  return cached(ctx, `comp-table:${compId}`, () => {
    const table: (number | null)[] = [];
    for (const row of indexes(ctx.model).initteams.get(compId) ?? []) {
      const index = toInt(row[1]);
      const team = toInt(row[2]);
      if (Number.isNaN(index) || index < 0) continue;
      while (table.length <= index) table.push(null);
      table[index] = Number.isNaN(team) || team < 0 ? null : team;
    }
    return table;
  });
}

/**
 * True when more than one group of `comp` fills from the table of `sourceId`. Stock does that
 * once: four EURO pots of 6 each ask the qualifiers for 6. Whether each pot then takes the
 * next six is not confirmed (CLAUDE.md section 12), so nobody is seated from such fills.
 */
export function tableReadBySeveralGroups(ctx: Ctx, comp: CompNode, sourceId: number): boolean {
  const targets = new Set<string>();
  for (const row of indexes(ctx.model).tasks.get(comp.id) ?? []) {
    const action = row[TASK_COL.action];
    if ((action === 'FillFromCompTable' || action === 'FillFromCompTableBackupLeague') && toInt(row[TASK_COL.p1]) === sourceId) {
      targets.add(row[TASK_COL.target] ?? '');
    }
  }
  return targets.size > 1;
}

/**
 * What a season-start fill task brings, in a few words: the league's name, "1st of FA Cup last season",
 * "clubs by country coefficient rank". Null for `FillWithTeam` (counted by the caller) and for actions not known here.
 */
export function fillLabel(ctx: Ctx, row: readonly string[]): string | null {
  const action = row[TASK_COL.action] ?? '';
  const p1 = toInt(row[TASK_COL.p1]);
  switch (action) {
    case 'FillFromLeague':
    case 'FillFromLeagueInOrder':
    case 'FillFromLeagueMaxFromCountry':
      return leagueLabel(ctx, p1);
    case 'FillFromCompTable':
    case 'FillFromCompTableBackupLeague': {
      const source = ctx.model.nodes.get(p1);
      const n = toInt(row[action === 'FillFromCompTable' ? TASK_COL.p2 : TASK_COL.p3]);
      const name = source ? compName(ctx, source) : `#${row[TASK_COL.p1]}`;
      return n === 1 ? `1st of ${name} last season` : `first ${n} of ${name} last season`;
    }
    case 'FillFromCompTablePosBackupSameLeague': {
      const source = ctx.model.nodes.get(p1);
      return `from the ${source ? compName(ctx, source) : `#${row[TASK_COL.p1]}`} table`;
    }
    case 'FillFromTopCoefficientCountry':
    case 'FillFromTopYear5CoefficientCountry':
      return 'clubs by country coefficient rank';
    case 'FillFromSpecialTeamsWithNation':
      return 'special teams';
    default:
      return null;
  }
}

export function groupMembers(ctx: Ctx, group: CompNode): GroupMembers {
  return cached(ctx, `members:${group.id}`, () => resolve(ctx, group, new Set()));
}

function resolve(ctx: Ctx, group: CompNode, seen: Set<number>): GroupMembers {
  const idx = indexes(ctx.model);
  const slots = slotCount(ctx.model, group.id);
  const members: Member[] = Array.from({ length: slots }, () => EMPTY);
  const notes: string[] = [];
  const viewer = compOf(ctx.model, group.id) ?? null;
  seen.add(group.id);

  const fills = (idx.tasksTarget.get(group.id) ?? []).filter((r) => r[TASK_COL.when] === 'start' && (r[TASK_COL.action] ?? '').startsWith('Fill'));
  if (fills.length > 0) {
    const leagues: number[] = [];
    /** Places of a competition's table that a fill of this group has already read: `<comp id>:<place>`. */
    const readPlaces = new Set<string>();
    let cursor = 0;
    let unresolved = 0;
    let overflow = 0;
    for (const row of fills) {
      const action = row[TASK_COL.action]!;
      if (action === 'FillFromLeague' || action === 'FillFromLeagueInOrder') {
        const league = toInt(row[TASK_COL.p1]);
        const p2 = row[TASK_COL.p2] ?? '0';
        // Stock uses a non-zero second parameter only for the two MLS conferences. What it selects is not confirmed.
        if (action === 'FillFromLeague' && p2 !== '0') {
          unresolved++;
          notes.push(`${action} uses parameter ${p2} to pick clubs of league ${league}. What that parameter selects is not confirmed, so the clubs are not listed.`);
          continue;
        }
        leagues.push(league);
        for (const link of ctx.links.get(league) ?? []) {
          if (cursor < slots) members[cursor++] = { club: club(ctx, link.teamId), link, source: null, provisional: false };
          else overflow++;
        }
      } else if (action === 'FillWithTeam') {
        const slot = toInt(row[TASK_COL.p1]);
        const team = toInt(row[TASK_COL.p2]);
        if (slot >= 1 && slot <= slots && !Number.isNaN(team)) members[slot - 1] = { club: club(ctx, team), link: null, source: null, provisional: false };
      } else if (action === 'FillFromCompTable' || action === 'FillFromCompTableBackupLeague') {
        // The task reads the competition's initteams rows, and its number n means the first n teams
        // (CONFIRMED, Samer, on the Supercopa pot: 4 slots, filled by one fill of each kind with n = 2).
        const source = ctx.model.nodes.get(toInt(row[TASK_COL.p1]));
        const n = toInt(row[action === 'FillFromCompTable' ? TASK_COL.p2 : TASK_COL.p3]);
        if (!source || Number.isNaN(n) || n < 1 || (viewer !== null && tableReadBySeveralGroups(ctx, viewer, source.id))) {
          unresolved++;
          continue;
        }
        const table = compTable(ctx, source.id);
        const name = compName(ctx, source);
        for (let place = 1; place <= n && cursor < slots; place++) {
          // A second fill from the same table (stock: the Indian league is asked for 1, then for 2)
          // adds only the places the first one did not take.
          const key = `${source.id}:${place}`;
          if (readPlaces.has(key)) continue;
          readPlaces.add(key);
          const from = `${ordinal(place)} of ${name} last season`;
          const team = table[place - 1] ?? null;
          if (team !== null && members.some((m) => m.club?.id === team)) {
            // Two different tables name the same club. Stock does this itself: Bayern are first in
            // both the Bundesliga and the DFB-Pokal, and both feed the Supercup.
            const clubName = teamName(ctx, team);
            const backup = action === 'FillFromCompTableBackupLeague' ? `; backup league ${leagueLabel(ctx, toInt(row[TASK_COL.p2]))}` : '';
            members[cursor++] = { club: null, link: null, source: `${from} (${clubName}, already in${backup})`, provisional: false };
            notes.push(`${clubName} are named twice here. Which club the game puts in instead is not in compdata.`);
          } else {
            members[cursor++] = { club: team === null ? null : club(ctx, team), link: null, source: from, provisional: false };
          }
        }
      } else {
        unresolved++;
      }
    }
    const single = leagues.length === 1 && unresolved === 0 && fills.every((r) => r[TASK_COL.action] === 'FillFromLeague') ? leagues[0]! : null;
    if (single === null) for (const m of members) if (m.link) (m as { link: LeagueLink | null }).link = null;
    // A plain league table must hold exactly its league's clubs. (A cup pot that several leagues and
    // earlier rounds pour into is a different matter and is not judged here.)
    const clubs = members.filter((m) => m.club !== null).length + overflow;
    const alsoAdvancedInto = (idx.advTo.get(group.id) ?? []).length > 0;
    if (single !== null && !alsoAdvancedInto && clubs !== slots) {
      notes.push(`League ${single} has ${clubs} ${clubs === 1 ? 'club' : 'clubs'} in the database, but this table has ${slots} ${slots === 1 ? 'slot' : 'slots'}.`);
    }
    return { members, leagueId: single, notes };
  }

  // No task fills this group: its teams arrive through advancement.
  for (const row of idx.advTo.get(group.id) ?? []) {
    const fromId = toInt(row[0]);
    const position = toInt(row[1]);
    const slot = toInt(row[3]);
    const from = ctx.model.nodes.get(fromId);
    if (!from || Number.isNaN(position) || !(slot >= 1 && slot <= slots)) continue;
    let arriving: Club | null = null;
    if (position >= 1 && !seen.has(from.id)) {
      const source = cached(ctx, `members:${from.id}`, () => resolve(ctx, from, new Set(seen)));
      // Only a league table has a meaningful "who holds this place today".
      if (source.leagueId !== null) arriving = source.members[position - 1]?.club ?? null;
    }
    members[slot - 1] = { club: arriving, link: null, source: sourceLabel(ctx, from, position, viewer), provisional: arriving !== null };
  }
  return { members, leagueId: null, notes };
}
