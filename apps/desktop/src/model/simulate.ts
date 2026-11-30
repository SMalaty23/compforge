/**
 * The Simulate season screen's view model (CLAUDE.md section 7.4 and 8): a dry run of two
 * seasons, looked at week by week.
 *
 * The engine plays every season to the end at once (`simulate`). This file only looks into
 * the result: which week is on screen, the tables as they stood at the end of that week, what
 * the cups are up to, and the list of what the dry run caught. Stepping through the weeks
 * never plays anything again, so the same address always shows the same thing.
 *
 * The run is approximate and is not FC's engine: the screen says so, and it lists every
 * reading of the files that is the simulator's own (`SIM_NOTES`).
 */
import {
  compOf, LEVEL, nodePath, renderText, resolvePath, roundsOn, setting, SIM_NOTES, simulate, tableOn,
  type CompNode, type SimComp, type SimFinding, type SimMatch, type SimNames, type SimSeason, type SimWhy, type Simulation,
} from '@compforge/engine';
import type { Ctx } from './context.ts';
import { cached } from './context.ts';
import { dayLabel, daySpan, monthOf, plural, weekDays, weekOfDay } from './format.ts';
import { groupTitle } from './members.ts';
import { compName, objectName, teamName } from './names.ts';
import { zoneTone, type Tone } from './routes.ts';
import { compLeagueId, compType, isCompetition, leagueLabel, stageOf } from './structure.ts';
import { defaultNationKey, worldView } from './world.ts';
import { groupZones } from './zones.ts';

/** How many seasons a dry run plays: the second starts from what the first one left (CLAUDE.md section 8). */
export const SEASONS = 2;

export interface SimSettings {
  /** The season on screen, counted from 0. */
  season: number;
  /** The week of that season, counted from 0. Null is its last week. */
  week: number | null;
  seed: number;
  potOrder: boolean;
  nextInTable: boolean;
  /** The nation the panels show, by its path. Null follows the World screen. */
  scope: string | null;
}

export type PanelTone = Tone | 'muted' | 'live' | 'bad';

export interface PanelLine {
  /** A place, a weekday, a kind of competition: what the line is led by. */
  lead: string;
  text: string;
  value: string;
  tone: PanelTone;
  /** More than fits on the line, for the tooltip. */
  title: string | null;
}

export interface Panel {
  key: string;
  title: string;
  status: string;
  /** The competition a click opens, by its path. */
  path: string | null;
  lines: PanelLine[];
  /** What to say when there are no lines. */
  empty: string | null;
}

export type CheckState = 'ok' | 'warn' | 'bad' | 'note';

export interface Check {
  state: CheckState;
  text: string;
  /** The competition to open for it, by its path. */
  path: string | null;
}

export interface LeftOut {
  why: SimWhy;
  title: string;
  /** The stand-in that would play these, when there is one. */
  standIn: 'potOrder' | 'nextInTable' | null;
  comps: { name: string; path: string; reason: string }[];
}

export interface StandIn {
  key: 'potOrder' | 'nextInTable';
  on: boolean;
  title: string;
  detail: string;
  /** Competitions of the season on screen that wait for it (when it is off). */
  waiting: number;
  /** Times it was used in the season on screen (when it is on). */
  used: number;
}

export interface TimelineMark {
  /** Where on the timeline, 0 to 100. */
  left: number;
  tone: 'cup' | 'final';
  title: string;
  /** The week it falls in, counted from 0. */
  week: number;
}

export interface SimulateVM {
  seed: number;
  seasons: { index: number; label: string }[];
  season: { index: number; label: string };
  /** `count` is 0 when no game of the season has a day. */
  week: { index: number; count: number; label: string; games: number; atEnd: boolean; atStart: boolean };
  /** How far through the season the week on screen is, 0 to 100. */
  progress: number;
  months: { label: string; left: number }[];
  marks: TimelineMark[];
  scope: { key: string; name: string } | null;
  scopes: { key: string; name: string; group: string }[];
  /** The season on screen in a few figures. */
  totals: string[];
  panels: Panel[];
  checks: Check[];
  leftOut: LeftOut[];
  standIns: StandIn[];
  /** Every time a stand-in was used in the season on screen, in words. */
  standInUses: string[];
  notes: readonly string[];
}

const seasonLabel = (year: number): string => `${year}/${String((year + 1) % 100).padStart(2, '0')}`;

/** The dry run for these settings. It is kept with the data it was made from, so stepping through weeks costs nothing. */
export function runOf(ctx: Ctx, settings: Pick<SimSettings, 'seed' | 'potOrder' | 'nextInTable'>): Simulation {
  return cached(ctx, `sim:${settings.seed}:${settings.potOrder}:${settings.nextInTable}`, () =>
    simulate(ctx.model, ctx.db, { seed: settings.seed, seasons: SEASONS, standIns: { potOrder: settings.potOrder, nextInTable: settings.nextInTable } }));
}

/** Names for the engine's messages: competitions, clubs and leagues as the screens call them, days as dates. */
export function simNames(ctx: Ctx, seasonsOn: number): SimNames {
  return {
    team: (id) => teamName(ctx, id),
    object: (id) => {
      const node = ctx.model.nodes.get(id);
      if (!node) return `#${id}`;
      const comp = compOf(ctx.model, id);
      if (!comp) return node.short;
      const name = compName(ctx, comp);
      if (node.id === comp.id) return name;
      return node.level === LEVEL.STAGE ? `${name}, ${objectName(ctx, node) || node.short}` : `${name}, ${groupTitle(ctx, node)}`;
    },
    league: (id) => leagueLabel(ctx, id),
    day: (day) => dayLabel(day, seasonsOn),
  };
}

/** The games of a season by the group and by the competition they are in, in the order they are played. */
interface SeasonIndex {
  byGroup: Map<number, SimMatch[]>;
  byComp: Map<number, SimMatch[]>;
}

function indexSeason(season: SimSeason): SeasonIndex {
  const byGroup = new Map<number, SimMatch[]>();
  const byComp = new Map<number, SimMatch[]>();
  const push = (map: Map<number, SimMatch[]>, key: number, match: SimMatch): void => {
    const list = map.get(key);
    if (list) list.push(match);
    else map.set(key, [match]);
  };
  for (const match of season.matches) {
    push(byGroup, match.group, match);
    push(byComp, match.comp, match);
  }
  return { byGroup, byComp };
}

/** The weeks some games are spread over, Monday to Sunday. */
interface Weeks {
  /** First and last day a game is played on. Null when no game has a day. */
  firstDay: number | null;
  lastDay: number | null;
  /** Running number of the first week. */
  firstWeek: number;
  /** Games per week, the first week first. Empty when no game has a day. */
  games: number[];
}

function weeksOf(matches: readonly SimMatch[]): Weeks {
  let firstDay: number | null = null;
  let lastDay: number | null = null;
  for (const match of matches) {
    if (match.day === null) continue;
    firstDay = firstDay === null ? match.day : Math.min(firstDay, match.day);
    lastDay = lastDay === null ? match.day : Math.max(lastDay, match.day);
  }
  const firstWeek = firstDay === null ? 0 : weekOfDay(firstDay);
  const games = Array.from({ length: lastDay === null ? 0 : weekOfDay(lastDay) - firstWeek + 1 }, () => 0);
  for (const match of matches) if (match.day !== null) games[weekOfDay(match.day) - firstWeek]!++;
  return { firstDay, lastDay, firstWeek, games };
}

/** The competitions that sit directly under a nation, in tree order. */
function nationComps(ctx: Ctx, key: string): CompNode[] {
  const id = resolvePath(ctx.model, key);
  const nation = id === undefined ? undefined : ctx.model.nodes.get(id);
  if (!nation || nation.level !== LEVEL.NATION) return [];
  return nation.children.map((c) => ctx.model.nodes.get(c)).filter((n): n is CompNode => isCompetition(n));
}

function stageName(ctx: Ctx, id: number | null): string {
  const stage = id === null ? undefined : ctx.model.nodes.get(id);
  return stage ? objectName(ctx, stage) || stage.short : '';
}

const WORD: Readonly<Record<SimComp['status'], string>> = { played: 'Played', 'not-run': 'Left out', unfinished: 'Could not be finished', 'not-due': 'Not this year' };

/** A league as it stands at the end of `cutoff`: the top of its table and the places that go down. */
function leaguePanel(ctx: Ctx, season: SimSeason, index: SeasonIndex, comp: CompNode, cutoff: number, seasonsOn: number, names: SimNames): Panel {
  const base = { key: `league:${comp.id}`, title: compName(ctx, comp), path: nodePath(ctx.model, comp.id) };
  const state = season.comps.get(comp.id);
  if (!state || state.status !== 'played') {
    return { ...base, status: state ? WORD[state.status] : 'Not in this season', lines: [], empty: state?.reason ? renderText(state.reason, names) : null };
  }
  const tables = [...season.groups.values()].filter((g) => g.comp === comp.id && g.kind === 'table');
  // The table that is being played: the first group of the last stage that has kicked off (a split league has two).
  const started = tables.filter((g) => g.firstDay !== null && g.firstDay <= cutoff);
  const stage = started.length > 0 ? stageOf(ctx, started[started.length - 1]!.id)?.id : undefined;
  const current = started.find((g) => stageOf(ctx, g.id)?.id === stage) ?? tables[0];
  if (!current) return { ...base, status: 'No table', lines: [], empty: 'It has no table to show.' };

  const games = index.byGroup.get(current.id) ?? [];
  const table = tableOn(ctx.model, current, games, cutoff) ?? [];
  const rounds = roundsOn(games, cutoff);
  const node = ctx.model.nodes.get(current.id)!;
  const zones = groupZones(ctx, node);
  const rows = table.map((row, i) => ({ row, position: i + 1, tone: zones[i] ? zoneTone(zones[i]!) : 'neutral' as Tone }));
  const down = rows.filter((r) => r.tone === 'relegation' || r.tone === 'relegation-playoff');
  const shown = rows.length <= 7 ? rows : [...rows.slice(0, 4), ...down.filter((r) => r.position > 4).slice(0, 3)];
  const status = rounds.played === 0
    ? current.firstDay === null ? 'No dates' : `Starts ${dayLabel(current.firstDay, seasonsOn, false)}`
    : rounds.played === rounds.total ? 'Final table' : `Matchday ${rounds.played} of ${rounds.total}`;
  return {
    ...base,
    title: tables.length > 1 && started.length > 0 && stage !== stageOf(ctx, tables[0]!.id)?.id ? `${base.title}, ${groupTitle(ctx, node)}` : base.title,
    status,
    lines: shown.map(({ row, position, tone }) => ({
      lead: String(position),
      text: teamName(ctx, row.team),
      value: String(row.points),
      tone,
      title: `Played ${row.played}: won ${row.won}, drawn ${row.drawn}, lost ${row.lost}, goals ${row.goalsFor}:${row.goalsAgainst}`,
    })),
    empty: null,
  };
}

const KIND: Readonly<Record<string, string>> = { CUP: 'Cup', SUPERCUP: 'Super', PLAYOFF: 'P-O' };

/** The cups and play-offs of a nation at the end of `cutoff`: the round each is in, or who won it. */
function cupsPanel(ctx: Ctx, season: SimSeason, index: SeasonIndex, comps: readonly CompNode[], cutoff: number, seasonsOn: number, names: SimNames): Panel {
  const lines = comps.map((comp): PanelLine => {
    const base = { lead: KIND[compType(ctx, comp)] ?? '', text: compName(ctx, comp) };
    const state = season.comps.get(comp.id);
    const reason = state?.reason ? renderText(state.reason, names) : null;
    if (!state || state.status === 'not-due') return { ...base, value: 'not this year', tone: 'muted', title: reason };
    if (state.status === 'not-run') return { ...base, value: 'left out', tone: 'muted', title: reason };
    if (state.status === 'unfinished') return { ...base, value: 'stopped', tone: 'bad', title: reason };
    const dated = (index.byComp.get(comp.id) ?? []).filter((m) => m.day !== null);
    const first = dated[0];
    const last = dated[dated.length - 1];
    if (!first || !last) return { ...base, value: 'no dates', tone: 'bad', title: null };
    if (cutoff < first.day!) return { ...base, value: `from ${dayLabel(first.day!, seasonsOn, false)}`, tone: 'muted', title: `${stageName(ctx, first.stage)} on ${dayLabel(first.day!, seasonsOn)}` };
    if (cutoff >= last.day!) {
      // A play-off names no champion: its winner is whoever won its last tie.
      const lastTie = season.groups.get(last.group);
      const winner = state.champion ?? (lastTie?.kind === 'tie' ? lastTie.order[0] ?? null : null);
      return { ...base, value: winner === null ? 'played' : teamName(ctx, winner), tone: 'champion', title: `Decided on ${dayLabel(last.day!, seasonsOn)}` };
    }
    const now = dated.filter((m) => m.day! <= cutoff).pop()!;
    const next = dated.find((m) => m.day! > cutoff)!;
    return {
      ...base, value: stageName(ctx, now.stage), tone: 'live',
      title: `Next: ${stageName(ctx, next.stage)} on ${dayLabel(next.day!, seasonsOn)}`,
    };
  });
  const live = lines.filter((l) => l.tone === 'live').length;
  return {
    key: 'cups', title: 'Cups and play-offs', path: null,
    status: lines.length === 0 ? '' : live > 0 ? `${live} under way` : lines.some((l) => l.tone === 'champion') ? 'decided' : 'to come',
    lines,
    empty: lines.length === 0 ? 'This country has no cup, super cup or play-off.' : null,
  };
}

function score(match: SimMatch): string {
  const dash = String.fromCharCode(0x2013);
  const base = `${match.goals[0]}${dash}${match.goals[1]}`;
  const extra = match.extra ? `${match.goals[0] + match.extra[0]}${dash}${match.goals[1] + match.extra[1]}` : base;
  if (match.pens) return `${extra} (${match.pens[0]}${dash}${match.pens[1]} pens)`;
  return match.extra ? `${extra} aet` : base;
}

/** The games of the week on screen in a nation's competitions: ties first, then its leagues. */
function weekPanel(ctx: Ctx, season: SimSeason, comps: readonly CompNode[], first: number, last: number, seasonsOn: number): Panel {
  const order = new Map(comps.map((c, i) => [c.id, i]));
  const games = season.matches.filter((m) => m.day !== null && m.day >= first && m.day <= last && order.has(m.comp));
  const isTie = (m: SimMatch): boolean => season.groups.get(m.group)?.kind === 'tie';
  const sorted = [...games].sort((a, b) => Number(isTie(b)) - Number(isTie(a)) || order.get(a.comp)! - order.get(b.comp)! || a.day! - b.day!);
  const SHOWN = 8;
  return {
    key: 'week', title: 'This week', path: null,
    status: games.length === 0 ? 'no games' : games.length > SHOWN ? `${SHOWN} of ${plural(games.length, 'game')}` : plural(games.length, 'game'),
    lines: sorted.slice(0, SHOWN).map((m) => {
      const comp = ctx.model.nodes.get(m.comp);
      const stage = isTie(m) ? stageName(ctx, m.stage) : '';
      return {
        lead: dayLabel(m.day!, seasonsOn, false).slice(0, 3),
        text: `${teamName(ctx, m.home)} v ${teamName(ctx, m.away)}`,
        value: score(m),
        tone: 'neutral',
        title: `${comp ? compName(ctx, comp) : ''}${stage === '' ? '' : `, ${stage}`}${m.leg === null ? '' : `, leg ${m.leg}`}`,
      };
    }),
    empty: games.length === 0 ? 'Nobody plays in this country this week.' : null,
  };
}

/** Who goes up and who goes down in a nation, once its season is over. */
function movesPanel(ctx: Ctx, season: SimSeason, comps: readonly CompNode[], atEnd: boolean): Panel | null {
  const leagues = new Set(comps.map((c) => compLeagueId(ctx, c)).filter((id): id is number => id !== null));
  const moves = season.moves.filter((m) => leagues.has(m.from) || leagues.has(m.to));
  if (leagues.size < 2 && moves.length === 0) return null;
  return {
    key: 'moves', title: 'Up and down', path: null,
    status: atEnd ? plural(moves.length, 'club') : 'at the end of the season',
    lines: atEnd ? moves.map((m) => ({
      lead: m.kind === 'promoted' ? 'Up' : 'Down',
      text: teamName(ctx, m.team),
      value: leagueLabel(ctx, m.to),
      tone: m.kind === 'promoted' ? 'promotion' : 'relegation',
      title: `From ${leagueLabel(ctx, m.from)}`,
    })) : [],
    empty: atEnd ? (moves.length === 0 ? 'No club changes league.' : null) : 'Decided when the season is over. Use "Sim to end of season".',
  };
}

const WHY_TITLE: Readonly<Record<SimWhy, string>> = {
  coefficient: 'Clubs come by country coefficient rank, and no file says which rank a country holds (open question 5)',
  task: 'Filled by a task whose numbers are not understood yet',
  conference: 'One league in two conference groups: which clubs go where is not known (open question 7)',
  'pot-order': 'A pot filled by FillFromLeague, with places that are read one by one or fewer places than the league has clubs (open question 8)',
  'double-winner': "Last season's tables name one club twice, and who comes in instead is not known (open question 6)",
  'shared-table': 'Several groups read the same final table (open question 6)',
  'empty-table': "Last season's table has nobody in a place that is read",
  fixtures: 'A table without num_games: how its fixture list is made is not known',
  invited: 'The game itself picks who plays: pre-season tournaments and friendlies',
  'no-reading': 'A group the simulator has no reading for',
  waits: 'Waiting for clubs from a competition that was not played',
  broken: 'Could not be finished',
  'not-due': 'Not played this year',
};

const STAND_IN_OF: Readonly<Partial<Record<SimWhy, StandIn['key']>>> = { 'pot-order': 'potOrder', 'double-winner': 'nextInTable' };

const count = (findings: readonly SimFinding[], ...codes: SimFinding['code'][]): number => findings.filter((f) => codes.includes(f.code)).length;

/** The list under "What the dry run caught": every problem and warning of the whole run, and a tick for every check that found nothing. */
function checksOf(ctx: Ctx, sim: Simulation): Check[] {
  const all = sim.seasons.flatMap((s) => s.findings);
  const card = (f: SimFinding): Check => {
    const season = sim.seasons[f.season]!;
    const said = renderText(f.msg, simNames(ctx, f.season));
    return {
      state: f.sev === 'error' ? 'bad' : f.sev === 'warn' ? 'warn' : 'note',
      text: sim.seasons.length > 1 ? `${seasonLabel(season.year)}: ${said}` : said,
      path: f.comp === null ? null : nodePath(ctx.model, f.comp),
    };
  };
  const problems = all.filter((f) => f.sev === 'error').map(card);
  const warnings = all.filter((f) => f.sev === 'warn').map(card);
  const ok = (text: string): Check => ({ state: 'ok', text, path: null });
  const ticks: Check[] = [];
  const played = sim.seasons.map((s) => `${[...s.comps.values()].filter((c) => c.status === 'played').length} in ${seasonLabel(s.year)}`);
  if (count(all, 'unfinished') === 0) ticks.push(ok(`Every competition that was played was played to the end: ${played.join(', ')}`));
  if (count(all, 'slot.empty', 'slot.twice', 'fill.overflow', 'adv.nobody') === 0) ticks.push(ok('Every place was filled, and filled once'));
  if (count(all, 'club.twice') === 0) ticks.push(ok('No club was in two places at once'));
  if (count(all, 'tier.unbalanced') === 0) {
    const moves = sim.seasons.map((s) => s.moves.length);
    ticks.push(ok(moves.every((n) => n === 0)
      ? 'No club changed league, and every league keeps its size'
      : `Promotion and relegation balance: ${moves.map((n, i) => `${plural(n, 'club')} moved after ${seasonLabel(sim.seasons[i]!.year)}`).join(', ')}, and every league keeps its size`));
  }
  if (count(all, 'calendar.missing', 'calendar.short', 'calendar.full', 'calendar.order') === 0) {
    ticks.push(ok('Every round has its lines in the calendar, and is played after the round that feeds it'));
  }
  if (count(all, 'clash') === 0) ticks.push(ok('No club has two games on one day'));
  if (sim.seasons.length > 1 && sim.seasons.slice(1).every((s) => !s.findings.some((f) => f.sev === 'error'))) {
    ticks.push(ok(`The season after was played from what ${seasonLabel(sim.seasons[0]!.year)} left: its tables, and its clubs in their new leagues`));
  }
  const notes = all.filter((f) => f.code === 'rule.ignored' && f.season === 0).map(card);
  return [...problems, ...warnings, ...ticks, ...notes];
}

export function simulateView(ctx: Ctx, settings: SimSettings, worldKey: string | null): SimulateVM {
  const sim = runOf(ctx, settings);
  const seasonIndex = Math.min(Math.max(0, settings.season), sim.seasons.length - 1);
  const season = sim.seasons[seasonIndex]!;
  const index = cached(ctx, `sim-index:${settings.seed}:${settings.potOrder}:${settings.nextInTable}:${seasonIndex}`, () => indexSeason(season));
  const names = simNames(ctx, seasonIndex);

  const scopes = worldView(ctx).confeds.flatMap((confed) => confed.nations.filter((n) => n.competitions > 0).map((n) => ({ key: n.key, name: n.name, group: confed.code })));
  const wanted = [settings.scope, worldKey, defaultNationKey(ctx)].find((key) => key !== null && key !== undefined && scopes.some((s) => s.key === key));
  const scope = scopes.find((s) => s.key === wanted) ?? scopes[0] ?? null;
  const comps = scope ? nationComps(ctx, scope.key) : [];
  const leagues = comps.filter((c) => compType(ctx, c) === 'LEAGUE');
  const cups = comps.filter((c) => compType(ctx, c) !== 'LEAGUE');

  // The weeks are those of the country on screen: its first game to its last. A country that
  // plays nothing this season is shown against the whole world's calendar.
  const own = comps.flatMap((c) => index.byComp.get(c.id) ?? []);
  const span = weeksOf(own.some((m) => m.day !== null) ? own : season.matches);
  const weeks = span.games.length;
  const week = weeks === 0 ? 0 : Math.min(Math.max(0, settings.week ?? weeks - 1), weeks - 1);
  const days = weekDays(span.firstWeek + week);
  const cutoff = days.last;
  const length = span.firstDay !== null && span.lastDay !== null && span.lastDay > span.firstDay ? span.lastDay - span.firstDay : 0;
  const at = (day: number): number => (length === 0 ? 0 : Math.round(Math.min(1, Math.max(0, (day - span.firstDay!) / length)) * 1000) / 10);

  const months: SimulateVM['months'] = [];
  if (span.firstDay !== null && span.lastDay !== null) {
    let seen = -1;
    for (let day = span.firstDay; day <= span.lastDay; day++) {
      const month = monthOf(day, seasonIndex);
      if (month.month === seen) continue;
      seen = month.month;
      months.push({ label: month.month === 0 || months.length === 0 ? `${month.label} ${month.year}` : month.label, left: at(day) });
    }
  }

  const panels: Panel[] = [];
  if (scope) {
    for (const league of leagues) panels.push(leaguePanel(ctx, season, index, league, cutoff, seasonIndex, names));
    panels.push(cupsPanel(ctx, season, index, cups, cutoff, seasonIndex, names));
    panels.push(weekPanel(ctx, season, comps, days.first, days.last, seasonIndex));
    const moves = movesPanel(ctx, season, comps, weeks === 0 || week === weeks - 1);
    if (moves) panels.push(moves);
  }

  // Marks on the timeline: the knockout rounds of the country on screen.
  const marks: TimelineMark[] = [];
  for (const comp of cups) {
    if (season.comps.get(comp.id)?.status !== 'played') continue;
    const first = new Map<number, number>();
    for (const m of index.byComp.get(comp.id) ?? []) {
      if (m.day === null || m.stage === null) continue;
      first.set(m.stage, Math.min(first.get(m.stage) ?? Infinity, m.day));
    }
    const playoff = compType(ctx, comp) === 'PLAYOFF';
    for (const [stage, day] of first) {
      const final = setting(ctx.model, stage, 'match_matchsituation') === 'FINAL';
      marks.push({ left: at(day), tone: final || playoff ? 'final' : 'cup', title: `${compName(ctx, comp)}: ${stageName(ctx, stage)}, ${dayLabel(day, seasonIndex)}`, week: weekOfDay(day) - span.firstWeek });
    }
  }
  marks.sort((a, b) => a.left - b.left);

  const statuses = [...season.comps.values()];
  const of = (status: SimComp['status']): number => statuses.filter((c) => c.status === status).length;
  const totals = [
    plural(season.matches.length, 'game'),
    `${plural(of('played'), 'competition')} played`,
    of('unfinished') > 0 ? `${of('unfinished')} could not be finished` : '',
    of('not-run') > 0 ? `${of('not-run')} left out` : '',
    of('not-due') > 0 ? `${of('not-due')} not this year` : '',
    `${plural(season.moves.length, 'club')} ${season.moves.length === 1 ? 'changes' : 'change'} league`,
  ].filter((part) => part !== '');

  const leftOut = new Map<SimWhy, LeftOut>();
  for (const comp of statuses) {
    if (comp.why === null || comp.status === 'unfinished') continue;
    const node = ctx.model.nodes.get(comp.id);
    if (!node) continue;
    const group = leftOut.get(comp.why) ?? { why: comp.why, title: WHY_TITLE[comp.why], standIn: STAND_IN_OF[comp.why] ?? null, comps: [] };
    group.comps.push({ name: compName(ctx, node), path: nodePath(ctx.model, node.id), reason: comp.reason === null ? '' : renderText(comp.reason, names) });
    leftOut.set(comp.why, group);
  }

  const waiting = (key: StandIn['key']): number => [...leftOut.values()].filter((g) => g.standIn === key).reduce((n, g) => n + g.comps.length, 0);
  const standIns: StandIn[] = [
    {
      key: 'potOrder', on: settings.potOrder, title: 'Pot places by table order',
      detail: 'Where FillFromLeague fills a pot whose places are read one by one, or a pot with fewer places than the league has clubs, the clubs go in by their table order. The order the game uses is not known (open question 8).',
      waiting: waiting('potOrder'), used: count(season.findings, 'stand-in.pots'),
    },
    {
      key: 'nextInTable', on: settings.nextInTable, title: 'The next club for a double winner',
      detail: "Where last season's tables name a club that is already in, the place goes to the next club of that table, or to the best-placed club of the backup league. The game's own rule is not known (open question 6).",
      waiting: waiting('nextInTable'), used: count(season.findings, 'stand-in.winner'),
    },
  ];

  return {
    seed: sim.seed,
    seasons: sim.seasons.map((s) => ({ index: s.index, label: seasonLabel(s.year) })),
    season: { index: seasonIndex, label: seasonLabel(season.year) },
    week: {
      index: week, count: weeks, games: span.games[week] ?? 0, atEnd: weeks === 0 || week === weeks - 1, atStart: week === 0,
      label: weeks === 0 ? 'No game has a day' : daySpan(days.first, days.last, seasonIndex),
    },
    progress: weeks === 0 ? 0 : at(Math.min(cutoff, span.lastDay!)),
    months,
    marks,
    scope: scope ? { key: scope.key, name: scope.name } : null,
    scopes,
    totals,
    panels,
    checks: cached(ctx, `sim-checks:${settings.seed}:${settings.potOrder}:${settings.nextInTable}`, () => checksOf(ctx, sim)),
    leftOut: [...leftOut.values()].sort((a, b) => Number(b.standIn !== null) - Number(a.standIn !== null) || b.comps.length - a.comps.length),
    standIns,
    standInUses: season.findings.filter((f) => f.code === 'stand-in.pots' || f.code === 'stand-in.winner').map((f) => renderText(f.msg, names)),
    notes: SIM_NOTES,
  };
}
