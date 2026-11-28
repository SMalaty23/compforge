/**
 * The Competition screen's view model (CLAUDE.md section 7.2): the fan view of one
 * competition. League stages become tables with zones, knockout stages become lists of
 * ties, and two side panels say where the season leads and what feeds in.
 *
 * Read-only: nothing here changes the model.
 */
import {
  compOf, indexes, LEVEL, nodePath, resolvePath, setting, settingsAll, slotCount, subtreeIds, TASK_COL, TASKS, toInt,
  type CompNode, type Row,
} from '@compforge/engine';
import type { Ctx, LeagueLink } from './context.ts';
import { cached } from './context.ts';
import { humanizeConstant, monthSpan, ordinal, ordinalRange, ordinalRanges, plural } from './format.ts';
import { club, compTable, groupMembers, groupTitle, type Club } from './members.ts';
import { compName, confederationRegion, nationName, objectName, teamName } from './names.ts';
import { advanceTitle, slotRoute, zoneTone, type Route, type Tone } from './routes.ts';
import {
  compLeagueId, compRef, compsOfLeague, compType, isCompetition, knockoutLegs, leagueLabel, stageKind, stageOf, stageSchedule,
  stagesOf, teamGroups, type CompRef, type StageKind,
} from './structure.ts';
import { INTERNATIONAL, tableStage } from './world.ts';
import { groupZones, type SlotZone } from './zones.ts';

// ---------------------------------------------------------------------------
// shapes
// ---------------------------------------------------------------------------

export interface StatLine {
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalDiff: number;
  points: number;
}

export interface TableRow {
  position: number;
  tone: Tone;
  champion: boolean;
  club: Club | null;
  /** Where the slot's team comes from when a task does not name it: "1st of First Stage". */
  source: string | null;
  /** The club only holds this place right now. */
  provisional: boolean;
  stats: StatLine | null;
  /** Last season's finish, from leagueteamlinks. `trend` is set when the club changed division. */
  last: { text: string; trend: 'up' | 'down' | null } | null;
  route: Route;
  /** The settings keys behind the zone, for the tooltip. */
  keys: string[];
}

export interface Objective {
  /** The file's own word made readable: `AVOID_RELEGATION` -> "Avoid relegation". */
  name: string;
  position: number;
}

export interface GroupTable {
  id: number;
  path: string;
  title: string;
  slots: number;
  rows: TableRow[];
  /** The league this group is the table of (results come from its leagueteamlinks rows), or null. */
  leagueId: number | null;
  hasClubs: boolean;
  hasStats: boolean;
  hasSources: boolean;
  /** Some club shown only holds its place right now. */
  provisional: boolean;
  notes: string[];
  objectives: Objective[];
}

export interface TieSide {
  club: Club | null;
  source: string | null;
  provisional: boolean;
}

export interface Tie {
  id: number;
  /** The group's own name ("3 v 6"), else "Tie 2". */
  label: string;
  sides: TieSide[];
  /** What position 1 of the tie gets: the next round, or what the group's settings say ("Promoted to Premier League"). */
  next: string;
  /** Where position 2 goes when it is not out (a play-in's second chance), else ''. */
  loserNext: string;
}

export interface Pot {
  id: number;
  title: string;
  slots: number;
}

export interface StageVM {
  id: number;
  path: string;
  short: string;
  name: string;
  kind: StageKind;
  legs: 1 | 2 | null;
  /** "24 clubs · 46 matchdays · Aug – May". */
  summary: string;
  /** `advance_randomdraw` / `advance_random_draw_event` on the stage: teams are drawn, not seeded. */
  draw: boolean;
  tables: GroupTable[];
  ties: Tie[];
  pots: Pot[];
}

export interface LeadCard {
  tone: Tone;
  /** "3rd – 8th" */
  range: string;
  /** "6 clubs" */
  count: string;
  to: string;
  detail: string;
  /** Competition to open, or null. */
  path: string | null;
}

export interface LeadSection {
  title: string;
  cards: LeadCard[];
}

export interface FeedItem {
  text: string;
  detail: string;
  path: string | null;
}

export interface Crumb {
  label: string;
  /** World selection key to open, or null. */
  worldKey: string | null;
}

export interface CompetitionVM {
  ref: CompRef;
  crumbs: Crumb[];
  subtitle: string[];
  stages: StageVM[];
  leads: LeadSection[];
  feeds: FeedItem[];
  objectives: { title: string; items: Objective[] }[];
  /**
   * Last season's final standings as initteams.txt has them (CLAUDE.md section 4.7), first place
   * first. Stock lists only the places other competitions read (a cup's two finalists, a league's
   * top few). A place the file leaves empty has no club.
   */
  lastSeason: { place: number; club: Club | null }[];
  /** Notes about what the fan view can and cannot show for this competition. */
  caveats: string[];
}

// ---------------------------------------------------------------------------
// tables
// ---------------------------------------------------------------------------

function lastSeason(ctx: Ctx, link: LeagueLink): TableRow['last'] {
  if (Number.isNaN(link.prevPosition) || link.prevPosition <= 0) return null;
  const place = ordinal(link.prevPosition);
  if (Number.isNaN(link.prevLeagueId) || link.prevLeagueId === link.leagueId) return { text: place, trend: null };
  const here = ctx.leagues.get(link.leagueId);
  const before = ctx.leagues.get(link.prevLeagueId);
  // A bigger level number is a lower division: coming from one is a promotion.
  const trend = here && before && here.level !== before.level ? (before.level > here.level ? 'up' : 'down') : null;
  return { text: `${place} in ${leagueLabel(ctx, link.prevLeagueId)}`, trend };
}

function objectivesOf(ctx: Ctx, groupId: number): Objective[] {
  return (indexes(ctx.model).objectives.get(groupId) ?? []).map((row) => ({
    name: humanizeConstant(row[1] ?? ''),
    position: toInt(row[2]),
  }));
}

function groupTable(ctx: Ctx, comp: CompNode, group: CompNode): GroupTable {
  const zones = groupZones(ctx, group);
  const resolved = groupMembers(ctx, group);
  const rows: TableRow[] = zones.map((zone, i) => {
    const member = resolved.members[i];
    const link = member?.link ?? null;
    return {
      position: zone.position,
      tone: zoneTone(zone),
      champion: zone.champion,
      club: member?.club ?? null,
      source: member?.source ?? null,
      provisional: member?.provisional ?? false,
      stats: link
        ? { played: link.played, won: link.won, drawn: link.drawn, lost: link.lost, goalDiff: link.goalsFor - link.goalsAgainst, points: link.points }
        : null,
      last: link ? lastSeason(ctx, link) : null,
      route: slotRoute(ctx, comp, zone),
      keys: zone.keys,
    };
  });
  return {
    id: group.id,
    path: nodePath(ctx.model, group.id),
    title: groupTitle(ctx, group),
    slots: zones.length,
    rows,
    leagueId: resolved.leagueId,
    hasClubs: rows.some((r) => r.club !== null),
    hasStats: rows.some((r) => r.stats !== null),
    hasSources: rows.some((r) => r.source !== null),
    provisional: rows.some((r) => r.provisional),
    notes: resolved.notes,
    objectives: objectivesOf(ctx, group.id),
  };
}

function tie(ctx: Ctx, comp: CompNode, group: CompNode, index: number): Tie {
  const resolved = groupMembers(ctx, group);
  const [winner, loser] = groupZones(ctx, group);
  return {
    id: group.id,
    label: objectName(ctx, group) || `Tie ${index + 1}`,
    sides: resolved.members.map((m) => ({ club: m.club, source: m.source, provisional: m.provisional })),
    next: winner ? slotRoute(ctx, comp, winner).text : '',
    loserNext: loser && loser.advances.length > 0 ? slotRoute(ctx, comp, loser).text : '',
  };
}

function hasDraw(ctx: Ctx, stage: CompNode): boolean {
  return setting(ctx.model, stage.id, 'advance_randomdraw') === '1' || setting(ctx.model, stage.id, 'advance_random_draw_event') === '1';
}

function stageVM(ctx: Ctx, comp: CompNode, stage: CompNode): StageVM {
  const kind = stageKind(ctx, stage);
  const groups = teamGroups(ctx, stage.id);
  const schedule = stageSchedule(ctx, stage);
  const legs = knockoutLegs(ctx, stage);
  const months = schedule.firstDay !== null && schedule.lastDay !== null ? monthSpan(schedule.firstDay, schedule.lastDay) : '';
  const teams = groups.reduce((n, g) => n + slotCount(ctx.model, g.id), 0);
  const draw = hasDraw(ctx, stage);

  const parts: string[] = [];
  if (kind === 'knockout') {
    parts.push(plural(groups.length, 'tie'), legs === 2 ? 'two legs' : 'one leg');
    if (draw) parts.push('drawn');
  } else if (kind === 'setup') {
    parts.push(draw ? 'Draw' : 'Setup', plural(teams, 'team'));
  } else {
    parts.push(groups.length > 1 ? `${plural(teams, 'club')} in ${groups.length} groups` : plural(teams, 'club'));
    if (schedule.rounds > 0) parts.push(plural(schedule.rounds, 'matchday'));
  }
  if (months !== '') parts.push(months);

  const twoTeamKnockout = kind === 'knockout' && groups.every((g) => slotCount(ctx.model, g.id) === 2);
  return {
    id: stage.id,
    path: nodePath(ctx.model, stage.id),
    short: stage.short,
    name: objectName(ctx, stage) || stage.short,
    kind,
    legs,
    summary: parts.join(' · '),
    draw,
    tables: kind === 'setup' || twoTeamKnockout ? [] : groups.map((g) => groupTable(ctx, comp, g)),
    ties: twoTeamKnockout ? groups.map((g, i) => tie(ctx, comp, g, i)) : [],
    pots: kind === 'setup' ? groups.map((g) => ({ id: g.id, title: groupTitle(ctx, g), slots: slotCount(ctx.model, g.id) })) : [],
  };
}

// ---------------------------------------------------------------------------
// where the season leads
// ---------------------------------------------------------------------------

/** Positions that share a signature and sit next to each other become one card. */
function signature(zone: SlotZone): string {
  if (zone.kind === 'knockout') return `knockout:${[...new Set(zone.advances.map((a) => a.toStage))].sort().join(',')}`;
  if (zone.kind === 'next-stage') return `next:${[...new Set(zone.advances.map((a) => a.toGroup))].sort().join(',')}`;
  if (zone.kind !== null) return zone.kind;
  return zone.champion ? 'champion' : 'rest';
}

/**
 * "Eliminator Tie: 5th v 8th, 6th v 7th · Promotion Playoff Semi-Final: 3rd, 4th".
 * With `names: 'auto'` the round is only named when the places go to more than one round.
 */
function pairings(ctx: Ctx, zones: readonly SlotZone[], names: 'always' | 'auto' = 'always'): string {
  const byStage = new Map<number, Map<number, { position: number; slot: number }[]>>();
  for (const zone of zones) {
    for (const a of zone.advances) {
      const stageKey = a.toStage ?? -1;
      const groupsOfStage = byStage.get(stageKey) ?? new Map<number, { position: number; slot: number }[]>();
      const list = groupsOfStage.get(a.toGroup) ?? [];
      list.push({ position: zone.position, slot: a.slot });
      groupsOfStage.set(a.toGroup, list);
      byStage.set(stageKey, groupsOfStage);
    }
  }
  const parts: string[] = [];
  for (const [stageId, groupsOfStage] of [...byStage].sort((a, b) => a[0] - b[0])) {
    const stage = ctx.model.nodes.get(stageId);
    const name = stage ? objectName(ctx, stage) || stage.short : '';
    const ties = [...groupsOfStage]
      .sort((a, b) => a[0] - b[0])
      .map(([, list]) => list.sort((a, b) => a.slot - b.slot).map((e) => ordinal(e.position)).join(' v '));
    const named = name !== '' && (names === 'always' || byStage.size > 1);
    parts.push(named ? `${name}: ${ties.join(', ')}` : ties.join(', '));
  }
  return parts.join(' · ');
}

/** What a later stage keeps from an earlier one (`advance_pointskeep`, `advance_standingskeep`, CLAUDE.md section 4.2). */
function carryOver(ctx: Ctx, zones: readonly SlotZone[]): string {
  const notes = new Set<string>();
  for (const zone of zones) {
    for (const a of zone.advances) {
      const holders = [a.toGroup, a.toStage].filter((id): id is number => id !== null);
      const kept: string[] = [];
      let from: CompNode | undefined;
      for (const id of holders) {
        const points = setting(ctx.model, id, 'advance_pointskeep');
        if (points !== undefined && !kept.includes('points')) {
          const share = setting(ctx.model, id, 'advance_pointskeeppercentage');
          const rounding = setting(ctx.model, id, 'advance_pointskeeprounding');
          kept.push(share === undefined ? 'points' : `${share}% of the points${rounding ? ` (rounded ${rounding.toLowerCase()})` : ''}`);
          from ??= ctx.model.nodes.get(toInt(points));
        }
        const table = setting(ctx.model, id, 'advance_standingskeep');
        if (table !== undefined && !kept.includes('standings')) {
          kept.push('standings');
          from ??= ctx.model.nodes.get(toInt(table));
        }
      }
      if (kept.length > 0) notes.add(`Carries over${from ? ` from ${objectName(ctx, from) || from.short}` : ''}: ${kept.join(' and ')}`);
    }
  }
  return [...notes].join(' · ');
}

function leadCards(ctx: Ctx, comp: CompNode, group: CompNode): LeadCard[] {
  const zones = groupZones(ctx, group);
  const isLeague = compType(ctx, comp) === 'LEAGUE';
  const hasMovement = zones.some((z) => z.kind === 'promotion' || z.kind === 'relegation' || z.kind === 'promotion-playoff' || z.kind === 'relegation-playoff');
  const cards: LeadCard[] = [];

  for (let i = 0; i < zones.length; i++) {
    let j = i;
    const sig = signature(zones[i]!);
    while (j + 1 < zones.length && signature(zones[j + 1]!) === sig) j++;
    const run = zones.slice(i, j + 1);
    const first = run[0]!;
    i = j;

    if (sig === 'rest' && !(isLeague && hasMovement)) continue;
    const route = slotRoute(ctx, comp, first);
    const other = run.flatMap((z) => z.advances).find((a) => !a.sameComp && a.toComp !== null);
    const otherComp = other ? ctx.model.nodes.get(other.toComp!) : undefined;
    const champion = run.find((z) => z.champion);
    let to = route.text;
    let detail = '';

    switch (first.kind) {
      case 'promotion':
        if (champion && run.length > 1) detail = `${ordinal(champion.position)} is champion`;
        break;
      case 'promotion-playoff':
        to = otherComp ? `Promotion play-off: ${compName(ctx, otherComp)}` : 'Promotion play-off';
        detail = pairings(ctx, run);
        break;
      case 'relegation-playoff': {
        to = otherComp ? `Relegation play-off: ${compName(ctx, otherComp)}` : 'Relegation play-off';
        const advances = run.flatMap((z) => z.advances);
        const where = advances.some((a) => a.knockout)
          ? pairings(ctx, run)
          : [...new Set(advances.map((a) => advanceTitle(ctx, a)))].join(' + ');
        detail = [where, carryOver(ctx, run)].filter((t) => t !== '').join(' · ');
        break;
      }
      case 'knockout':
        to = [...new Set(run.flatMap((z) => z.advances).map((a) => advanceTitle(ctx, a)))].join(' + ');
        detail = pairings(ctx, run, 'auto');
        break;
      case 'next-stage':
        to = [...new Set(run.flatMap((z) => z.advances).map((a) => advanceTitle(ctx, a)))].join(' + ');
        detail = carryOver(ctx, run);
        break;
      case 'relegation':
        break;
      default:
        if (sig === 'rest') to = `Stay in ${compName(ctx, comp)}`;
    }

    cards.push({
      tone: sig === 'rest' ? 'neutral' : zoneTone(first),
      range: ordinalRange(first.position, run[run.length - 1]!.position),
      count: plural(run.length, 'club'),
      to,
      detail,
      path: route.path ?? (otherComp ? nodePath(ctx.model, otherComp.id) : null),
    });
  }
  return cards;
}

/** Colour for a competition that reads another one's table: a continental cup gets its strip colour. */
function readerTone(ctx: Ctx, reader: CompNode): Tone {
  const parent = ctx.model.nodes.get(reader.parent);
  if (!parent || parent.level !== LEVEL.CONFED) return 'neutral';
  const cups = parent.children
    .map((id) => ctx.model.nodes.get(id))
    .filter((c): c is CompNode => c?.level === LEVEL.COMP && compType(ctx, c) === 'CUP' && setting(ctx.model, c.id, 'is_women_competition') !== 'true');
  const tones: readonly Tone[] = ['continental-1', 'continental-2', 'continental-3'];
  return tones[cups.indexOf(reader)] ?? 'neutral';
}

const FIRST_OF_TABLE = 'The 1st team of the final table (initteams) enters at the start of next season';

/**
 * Competitions whose season-start tasks read this competition's final table.
 *
 * `FillFromCompTable` reads the competition's initteams rows (CONFIRMED, Samer: "references
 * the nth team from initteams"). For number 1 that is the first team. For a higher number
 * stock's own slot counts point at "the first n" instead (the Supercopa pot has 4 slots and is
 * filled by LaLiga `2` and the Copa `2`; four EURO pots of 6 each ask the qualifiers for `6`),
 * so a higher number is shown as written until Samer settles it. The last number of
 * `FillFromCompTableBackupLeague` is not confirmed at all and is shown as written too.
 */
function tableReaders(ctx: Ctx, comp: CompNode): LeadCard[] {
  const byReader = new Map<number, string[]>();
  for (const row of ctx.model.rows.tasks) {
    const action = row[TASK_COL.action] ?? '';
    const spec = TASKS[action];
    if (!spec || !action.startsWith('Fill') || !spec.refParams.some((col) => toInt(row[col]) === comp.id)) continue;
    const reader = toInt(row[TASK_COL.comp]);
    if (reader === comp.id) continue;
    let line: string;
    if (action === 'FillFromCompTable') {
      // Reads this competition's initteams rows (CONFIRMED, Samer). Number 1 is the first team either way;
      // a higher number is shown as written (see the note above).
      const n = row[TASK_COL.p2];
      line = n === '1' ? FIRST_OF_TABLE : `Read from the final table (initteams) at the start of next season: number ${n}`;
    } else if (action === 'FillFromCompTableBackupLeague') {
      line = `${action}: number ${row[TASK_COL.p3]}, backup league ${leagueLabel(ctx, toInt(row[TASK_COL.p2]))}`;
    } else {
      line = `${action}: number ${row[TASK_COL.p2]}`;
    }
    const list = byReader.get(reader) ?? [];
    if (!list.includes(line)) list.push(line);
    byReader.set(reader, list);
  }
  const cards: LeadCard[] = [];
  for (const [readerId, lines] of byReader) {
    const reader = ctx.model.nodes.get(readerId);
    if (!reader) continue;
    cards.push({
      tone: readerTone(ctx, reader),
      range: 'Final table',
      count: lines.length === 1 && lines[0] === FIRST_OF_TABLE ? '1st' : '',
      to: `Feeds ${compName(ctx, reader)}`,
      detail: lines.join(' · '),
      path: nodePath(ctx.model, reader.id),
    });
  }
  return cards;
}

function leadSections(ctx: Ctx, comp: CompNode, stages: readonly StageVM[]): LeadSection[] {
  const sections: LeadSection[] = [];
  const linked = new Set<string>();
  const multi = stages.filter((s) => s.tables.length > 0).reduce((n, s) => n + s.tables.length, 0) > 1;

  for (const stage of stages) {
    const perGroup = stage.tables.map((table) => {
      const group = ctx.model.nodes.get(table.id)!;
      return { table, cards: leadCards(ctx, comp, group) };
    }).filter((g) => g.cards.length > 0);
    if (perGroup.length === 0) continue;
    // Twelve World Cup groups that all say "1st – 2nd go to the Round of 32" are said once.
    const same = perGroup.length > 1 && perGroup.every((g) => JSON.stringify(g.cards.map((c) => [c.range, c.to])) === JSON.stringify(perGroup[0]!.cards.map((c) => [c.range, c.to])));
    const shown = same ? [{ title: `${stage.name}, every group`, cards: perGroup[0]!.cards.map((c) => ({ ...c, detail: '' })) }] : perGroup.map((g) => ({ title: multi ? g.table.title : '', cards: g.cards }));
    for (const section of shown) {
      sections.push(section);
      for (const card of section.cards) if (card.path) linked.add(card.path);
    }
  }

  const extra: LeadCard[] = [];
  for (const cell of settingsAll(ctx.model, comp.id, 'schedule_forcecomp')) {
    const target = ctx.model.nodes.get(toInt(cell));
    if (!target || !isCompetition(target)) continue;
    const path = nodePath(ctx.model, target.id);
    if (linked.has(path) || extra.some((c) => c.path === path)) continue;
    extra.push({ tone: 'playoff', range: 'After the season', count: '', to: compName(ctx, target), detail: 'Must run after this competition (schedule_forcecomp)', path });
  }
  extra.push(...tableReaders(ctx, comp));
  if (extra.length > 0) sections.push({ title: sections.length > 0 ? 'Beyond the table' : '', cards: extra });
  return sections;
}

// ---------------------------------------------------------------------------
// feeds in
// ---------------------------------------------------------------------------

function targetTitle(ctx: Ctx, row: Row): string {
  const target = ctx.model.nodes.get(toInt(row[TASK_COL.target]));
  return target ? groupTitle(ctx, target) : `#${row[TASK_COL.target]}`;
}

function pathOfComp(ctx: Ctx, comp: CompNode | undefined, self: CompNode): string | null {
  return comp && comp.id !== self.id ? nodePath(ctx.model, comp.id) : null;
}

function feedItems(ctx: Ctx, comp: CompNode): FeedItem[] {
  const idx = indexes(ctx.model);
  const items: FeedItem[] = [];
  const ids = new Set(subtreeIds(ctx.model, comp.id));

  // 1. The pyramid: who comes down into this league and who comes up.
  const leagueId = compType(ctx, comp) === 'LEAGUE' ? compLeagueId(ctx, comp) : null;
  if (leagueId !== null) {
    for (const other of ctx.model.nodes.values()) {
      if (other.level !== LEVEL.COMP || other.id === comp.id || compType(ctx, other) !== 'LEAGUE') continue;
      const zones = tableStage(ctx, other).groups.flatMap((g) => groupZones(ctx, g));
      const n = (kind: SlotZone['kind']): number => zones.filter((z) => z.kind === kind).length;
      if (toInt(setting(ctx.model, other.id, 'info_league_releg')) === leagueId && n('relegation') + n('relegation-playoff') > 0) {
        const playoff = n('relegation-playoff') > 0 ? ` + ${n('relegation-playoff')} in a play-off` : '';
        items.push({ text: `${n('relegation')} relegated from ${compName(ctx, other)}${playoff}`, detail: 'info_league_releg + info_slot_releg', path: nodePath(ctx.model, other.id) });
      }
      if (toInt(setting(ctx.model, other.id, 'info_league_promo')) === leagueId && n('promotion') + n('promotion-playoff') > 0) {
        const playoff = n('promotion-playoff') > 0 ? ` + play-off (${ordinalRanges(zones.filter((z) => z.kind === 'promotion-playoff').map((z) => z.position))})` : '';
        items.push({ text: `${n('promotion')} promoted from ${compName(ctx, other)}${playoff}`, detail: 'info_league_promo + info_slot_promo', path: nodePath(ctx.model, other.id) });
      }
    }
  }

  // 2. The season-start tasks that fill this competition's groups, merged where they repeat.
  const merged = new Map<string, { rows: Row[]; first: Row }>();
  for (const row of idx.tasks.get(comp.id) ?? []) {
    const action = row[TASK_COL.action] ?? '';
    if (row[TASK_COL.when] !== 'start' || !action.startsWith('Fill')) continue;
    const mergeable = action === 'FillWithTeam' || action.startsWith('FillFromTop') || action === 'FillFromSpecialTeamsWithNation';
    const key = mergeable ? `${action}|${row[TASK_COL.target]}` : `${action}|${row.join(',')}`;
    const entry = merged.get(key);
    if (entry) entry.rows.push(row);
    else merged.set(key, { rows: [row], first: row });
  }
  for (const { rows, first } of merged.values()) {
    const action = first[TASK_COL.action]!;
    const into = targetTitle(ctx, first);
    const p1 = toInt(first[TASK_COL.p1]);
    const spec = TASKS[action];
    const source = spec && spec.refParams.length > 0 ? compOf(ctx.model, p1) : undefined;
    switch (action) {
      case 'FillFromLeague':
      case 'FillFromLeagueInOrder': {
        const size = ctx.links.get(p1)?.length;
        const target = compsOfLeague(ctx, p1)[0];
        const extra = first[TASK_COL.p2] !== '0' ? ` · parameter ${first[TASK_COL.p2]}` : '';
        items.push({
          text: `Clubs of ${leagueLabel(ctx, p1)} into ${into}`,
          detail: `${action}, league ${p1}${size === undefined ? '' : ` (${plural(size, 'club')} in the database)`}${extra}`,
          path: pathOfComp(ctx, target, comp),
        });
        break;
      }
      case 'FillWithTeam': {
        const names = rows.map((r) => teamName(ctx, toInt(r[TASK_COL.p2])));
        items.push({
          text: `${plural(rows.length, 'named club')} into ${into}`,
          detail: `FillWithTeam: ${names.slice(0, 5).join(', ')}${names.length > 5 ? `, and ${names.length - 5} more` : ''}`,
          path: null,
        });
        break;
      }
      case 'FillFromCompTable': {
        // Reads the source competition's initteams rows: last season's final standings (CONFIRMED, Samer).
        const n = first[TASK_COL.p2];
        const name = source ? compName(ctx, source) : `#${p1}`;
        const holder = n === '1' && source ? (compTable(ctx, source.id)[0] ?? null) : null;
        items.push({
          text: n === '1' ? `1st of ${name} last season into ${into}` : `From last season's ${name} table into ${into}`,
          detail: n === '1'
            ? `FillFromCompTable 1 reads initteams${holder === null ? '' : `: ${teamName(ctx, holder)}`}`
            : `FillFromCompTable reads initteams: number ${n}`,
          path: pathOfComp(ctx, source, comp),
        });
        break;
      }
      case 'FillFromCompTablePosBackupSameLeague':
        items.push({
          text: `From the ${source ? compName(ctx, source) : `#${p1}`} table into ${into}`,
          detail: `${action}: number ${first[TASK_COL.p2]}`,
          path: pathOfComp(ctx, source, comp),
        });
        break;
      case 'FillFromCompTableBackupLeague':
        items.push({
          text: `From the ${source ? compName(ctx, source) : `#${p1}`} table into ${into}`,
          detail: `${action}: number ${first[TASK_COL.p3]}, backup league ${leagueLabel(ctx, toInt(first[TASK_COL.p2]))}`,
          path: pathOfComp(ctx, source, comp),
        });
        break;
      case 'FillFromLeagueMaxFromCountry': {
        const target = compsOfLeague(ctx, p1)[0];
        items.push({
          text: `Clubs of ${leagueLabel(ctx, p1)} into ${into}`,
          detail: `${action}, parameters ${first[TASK_COL.p2]}, ${first[TASK_COL.p3]}`,
          path: pathOfComp(ctx, target, comp),
        });
        break;
      }
      case 'FillFromTopCoefficientCountry':
      case 'FillFromTopYear5CoefficientCountry':
        items.push({
          text: `${plural(rows.length, 'entry', 'entries')} by country coefficient rank into ${into}`,
          detail: `${action} (rank, then two parameters): ${rows.slice(0, 4).map((r) => `${r[TASK_COL.p1]}/${r[TASK_COL.p2]}/${r[TASK_COL.p3]}`).join(', ')}${rows.length > 4 ? ', ...' : ''}`,
          path: null,
        });
        break;
      case 'FillFromSpecialTeamsWithNation':
        items.push({
          text: `${plural(rows.length, 'entry', 'entries')} of special teams by nation into ${into}`,
          detail: `${action} (two parameters): ${rows.slice(0, 4).map((r) => `${r[TASK_COL.p1]}/${r[TASK_COL.p2]}`).join(', ')}${rows.length > 4 ? ', ...' : ''}`,
          path: null,
        });
        break;
      default:
        items.push({ text: `${action} into ${into}`, detail: first.slice(TASK_COL.p1).join(', '), path: null });
    }
  }

  // 3. Teams that arrive from another competition through advancement.
  const arriving = new Map<number, { positions: number[]; targets: Set<string> }>();
  for (const id of ids) {
    for (const row of idx.advTo.get(id) ?? []) {
      const from = toInt(row[0]);
      const source = compOf(ctx.model, from);
      if (!source || source.id === comp.id) continue;
      const entry = arriving.get(source.id) ?? { positions: [], targets: new Set<string>() };
      entry.positions.push(toInt(row[1]));
      const stage = stageOf(ctx, id);
      entry.targets.add(stage ? objectName(ctx, stage) || stage.short : groupTitle(ctx, ctx.model.nodes.get(id)!));
      arriving.set(source.id, entry);
    }
  }
  for (const [sourceId, entry] of arriving) {
    const source = ctx.model.nodes.get(sourceId)!;
    const places = entry.positions.filter((p) => p >= 1);
    items.push({
      text: `${places.length > 0 ? ordinalRanges(places) : 'Drawn teams'} of ${compName(ctx, source)}`,
      detail: `advancement into ${[...entry.targets].join(', ')}`,
      path: nodePath(ctx.model, source.id),
    });
  }
  return items;
}

// ---------------------------------------------------------------------------
// the whole screen
// ---------------------------------------------------------------------------

function crumbs(ctx: Ctx, comp: CompNode, tier: number | null): Crumb[] {
  const parent = ctx.model.nodes.get(comp.parent);
  const ref = compRef(ctx, comp);
  const last: Crumb = { label: tier !== null && tier > 0 ? `Tier ${tier}` : ref.typeLabel, worldKey: null };
  if (parent?.level === LEVEL.NATION) return [{ label: nationName(ctx, parent), worldKey: nodePath(ctx.model, parent.id) }, last];
  if (parent?.level === LEVEL.CONFED) {
    const region = confederationRegion(ctx, parent);
    return [{ label: region === '' ? parent.short : `${parent.short} · ${region}`, worldKey: nodePath(ctx.model, parent.id) }, last];
  }
  return [{ label: 'International', worldKey: INTERNATIONAL }, last];
}

export function competitionView(ctx: Ctx, path: string): CompetitionVM | null {
  return cached(ctx, `competition:${path}`, () => {
    const id = resolvePath(ctx.model, path);
    const comp = id === undefined ? undefined : ctx.model.nodes.get(id);
    if (!comp || !isCompetition(comp)) return null;
    const ref = compRef(ctx, comp);

    const stages = stagesOf(ctx, comp).map((s) => stageVM(ctx, comp, s));
    // A pre-season tournament has groups directly under it (CLAUDE.md section 4.1): show them as one stage.
    if (comp.level === LEVEL.SPECIAL) {
      const groups = teamGroups(ctx, comp.id);
      const schedule = stageSchedule(ctx, comp);
      const teams = groups.reduce((n, g) => n + slotCount(ctx.model, g.id), 0);
      stages.push({
        id: comp.id,
        path: ref.path,
        short: comp.short,
        name: 'Tournament',
        kind: 'league',
        legs: null,
        summary: [plural(teams, 'club'), schedule.rounds > 0 ? plural(schedule.rounds, 'matchday') : '', schedule.firstDay !== null && schedule.lastDay !== null ? monthSpan(schedule.firstDay, schedule.lastDay) : ''].filter((t) => t !== '').join(' · '),
        draw: false,
        tables: groups.map((g) => groupTable(ctx, comp, g)),
        ties: [],
        pots: [],
      });
    }

    const leagueId = ref.type === 'LEAGUE' ? compLeagueId(ctx, comp) : null;
    const league = leagueId === null ? undefined : ctx.leagues.get(leagueId);
    const tier = league && league.level > 0 ? league.level : null;

    const subtitle: string[] = [];
    const main = tableStage(ctx, comp);
    if (ref.type === 'LEAGUE' && main.stage) {
      const schedule = stageSchedule(ctx, main.stage);
      const clubs = main.groups.reduce((n, g) => n + slotCount(ctx.model, g.id), 0);
      subtitle.push(plural(clubs, 'club'));
      if (schedule.rounds > 0) subtitle.push(plural(schedule.rounds, 'matchday'));
      if (schedule.firstDay !== null && schedule.lastDay !== null) subtitle.push(monthSpan(schedule.firstDay, schedule.lastDay));
      const all = stagesOf(ctx, comp);
      const later = all.slice(all.indexOf(main.stage) + 1);
      if (later.some((s) => stageKind(ctx, s) === 'league')) subtitle.push('then a second stage');
      if (later.some((s) => stageKind(ctx, s) === 'knockout')) subtitle.push('then knockout rounds');
      if (settingsAll(ctx.model, comp.id, 'schedule_forcecomp').length > 0) subtitle.push('then play-offs');
    } else {
      subtitle.push(ref.typeLabel);
      const playing = stages.filter((s) => s.kind !== 'setup');
      if (playing.length > 0) subtitle.push(plural(playing.length, 'round'));
      const schedule = stageSchedule(ctx, comp);
      if (schedule.firstDay !== null && schedule.lastDay !== null) subtitle.push(monthSpan(schedule.firstDay, schedule.lastDay));
    }
    const leagueType = setting(ctx.model, comp.id, 'league_type');
    if (leagueType !== undefined) subtitle.unshift(humanizeConstant(leagueType));

    const caveats: string[] = [];
    const tables = stages.flatMap((s) => s.tables);
    if (tables.some((t) => t.hasStats)) {
      caveats.push('Order and results are the current table in the FET database (leagueteamlinks). Before a ball is kicked that order is alphabetical.');
    }
    if (tables.some((t) => t.provisional) || stages.some((s) => s.ties.some((t) => t.sides.some((side) => side.provisional)))) {
      caveats.push('Clubs shown in a later stage are the ones holding that place right now. The season decides who really gets there.');
    }
    const siblings = leagueId === null ? [] : compsOfLeague(ctx, leagueId).filter((c) => c.id !== comp.id);
    if (siblings.length > 0 && tables.some((t) => t.hasStats)) {
      caveats.push(`${compName(ctx, comp)} and ${siblings.map((c) => compName(ctx, c)).join(', ')} play in the same league (${leagueId}), so the database holds one table for both.`);
    }

    return {
      ref,
      crumbs: crumbs(ctx, comp, tier),
      subtitle,
      stages,
      leads: leadSections(ctx, comp, stages),
      feeds: feedItems(ctx, comp),
      objectives: tables.filter((t) => t.objectives.length > 0).map((t) => ({ title: t.title, items: t.objectives })),
      lastSeason: compTable(ctx, comp.id).map((team, i) => ({ place: i + 1, club: team === null ? null : club(ctx, team) })),
      caveats,
    };
  });
}

/** The competition the Competition tab opens on when nothing was chosen: the first league in the tree. */
export function defaultCompetitionPath(ctx: Ctx, nationKey: string | null): string | null {
  const within = nationKey && !nationKey.startsWith('db:') ? resolvePath(ctx.model, nationKey) : undefined;
  const pool = within === undefined ? [...ctx.model.nodes.values()] : subtreeIds(ctx.model, within).map((id) => ctx.model.nodes.get(id)!);
  const league = pool.find((n) => n.level === LEVEL.COMP && compType(ctx, n) === 'LEAGUE') ?? pool.find((n) => isCompetition(n));
  if (league) return nodePath(ctx.model, league.id);
  return within === undefined ? null : defaultCompetitionPath(ctx, null);
}
