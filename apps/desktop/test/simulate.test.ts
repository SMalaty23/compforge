/**
 * The Simulate season view model on the stock data: the week on screen, the panels of the
 * country that is open, what the dry run caught and what it left out.
 *
 * Figures are worked out from the files that are loaded, never written down here, so a title
 * update that moves a count does not turn these red.
 */
import { LEVEL, resolvePath, setting, SIM_NOTES } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { exportDryRun, runOf, SEASONS, SIMULATE_SEED, simNames, simulateView, type SimSettings, type SimulateVM } from '../src/model/simulate.ts';
import { formatCheckView } from '../src/model/format-check.ts';
import { compType } from '../src/model/structure.ts';
import { stockCtx } from './helpers.ts';
import { built, named } from './project-helpers.ts';

const ctx = stockCtx();
const DEFAULTS: SimSettings = { season: 0, week: null, seed: 1, scope: null };
const view = (settings: Partial<SimSettings> = {}, world: string | null = 'UEFA/ENGL'): SimulateVM => simulateView(ctx, { ...DEFAULTS, ...settings }, world);
const english = ctx.model.nodes.get(resolvePath(ctx.model, 'UEFA/ENGL')!)!.children.map((id) => ctx.model.nodes.get(id)!).filter((n) => n.level === LEVEL.COMP);
const englishLeagues = english.filter((c) => compType(ctx, c) === 'LEAGUE');
const sim = runOf(ctx, DEFAULTS);

describe('Simulate season: the run', () => {
  it('is two seasons, kept with the data, so asking again plays nothing', () => {
    expect(SEASONS).toBe(2);
    expect(sim.seasons.map((s) => s.year)).toEqual([2026, 2027]);
    expect(runOf(ctx, DEFAULTS)).toBe(sim);
    expect(runOf(ctx, { ...DEFAULTS, seed: 2 })).not.toBe(sim);
    expect(view().checks).toBe(view({ week: 3 }).checks);
  });

  it('names what the engine only numbers', () => {
    const names = simNames(ctx, 0);
    const league = resolvePath(ctx.model, 'UEFA/ENGL/C13')!;
    const group = resolvePath(ctx.model, 'UEFA/ENGL/C13/S1/G1')!;
    expect(names.object(group).startsWith(`${names.object(league)}, `)).toBe(true);
    expect(names.object(resolvePath(ctx.model, 'UEFA/ENGL/C13/S1')!).startsWith(`${names.object(league)}, `)).toBe(true);
    expect(names.object(-5)).toBe('#-5');
    // The Premier League opens on Friday 21 August 2026 (day 236, CLAUDE.md section 4.6).
    expect(names.day(236)).toBe('Fri 21 Aug 2026');
    expect(simNames(ctx, 1).day(236)).toBe('Fri 20 Aug 2027');
    expect(names.team(1)).not.toBe('');
  });
});

describe('Simulate season: the week on screen', () => {
  const end = view();

  it('opens on the last week of the country that is open in World', () => {
    expect(end.seasons).toEqual([{ index: 0, label: '2026/27' }, { index: 1, label: '2027/28' }]);
    expect(end.season).toEqual({ index: 0, label: '2026/27' });
    expect(end.scope?.key).toBe('UEFA/ENGL');
    expect(end.week.count).toBeGreaterThan(35);
    expect(end.week.count).toBeLessThan(60);
    expect(end.week).toMatchObject({ index: end.week.count - 1, atEnd: true, atStart: false });
    expect(end.progress).toBe(100);
    expect(end.week.label).toMatch(/^\d{1,2}( [A-Z][a-z]{2})? . \d{1,2} [A-Z][a-z]{2} 2027$/);
  });

  it('steps through the weeks: the first, one in the middle, and no further than the last', () => {
    const first = view({ week: 0 });
    expect(first.week).toMatchObject({ index: 0, atStart: true, atEnd: false });
    expect(first.week.label).toContain('2026');
    expect(first.progress).toBeLessThan(5);
    const middle = view({ week: 20 });
    expect(middle.week).toMatchObject({ index: 20, atStart: false, atEnd: false, count: end.week.count });
    expect(middle.progress).toBeGreaterThan(first.progress);
    expect(middle.progress).toBeLessThan(100);
    expect(view({ week: 999 }).week.index).toBe(end.week.count - 1);
    expect(view({ season: 9 }).season.index).toBe(1);
    // Every game of the country falls in one of its weeks.
    const games = Array.from({ length: end.week.count }, (_, week) => view({ week }).week.games);
    const own = sim.seasons[0]!.matches.filter((m) => english.some((c) => c.id === m.comp)).length;
    expect(games.reduce((sum, n) => sum + n, 0)).toBe(own);
  });

  it('lays the months and the cup rounds out along the season', () => {
    expect(end.months.length).toBeGreaterThan(8);
    expect(end.months[0]!.label).toMatch(/^[A-Z][a-z]{2} 2026$/);
    expect(end.months[0]!.left).toBe(0);
    expect(end.months.map((m) => m.left)).toEqual([...end.months.map((m) => m.left)].sort((a, b) => a - b));
    expect(end.months.filter((m) => /\d{4}/.test(m.label)).length).toBe(2);

    expect(end.marks.length).toBeGreaterThan(10);
    expect(end.marks.every((m) => m.left >= 0 && m.left <= 100 && m.week >= 0 && m.week < end.week.count)).toBe(true);
    expect(end.marks.map((m) => m.left)).toEqual([...end.marks.map((m) => m.left)].sort((a, b) => a - b));
    expect(new Set(end.marks.map((m) => m.tone))).toEqual(new Set(['cup', 'final']));
    // The same marks whatever week is on screen.
    expect(view({ week: 3 }).marks).toEqual(end.marks);
  });

  it('shows another country when the address names one, and falls back when it names nothing it knows', () => {
    expect(view({ scope: 'UEFA/SCOT' }).scope?.key).toBe('UEFA/SCOT');
    expect(view({ scope: 'UEFA/NOPE' }).scope?.key).toBe('UEFA/ENGL');
    expect(view({ scope: null }, 'UEFA/SPAN').scope?.key).toBe('UEFA/SPAN');
    // A nation that is only in the database, or nothing at all: the country with the most competitions.
    expect(view({}, 'db:111').scope?.key).toBe('UEFA/ENGL');
    expect(view({}, null).scope?.key).toBe('UEFA/ENGL');
    const scopes = end.scopes;
    expect(scopes.some((s) => s.key === 'UEFA/ENGL' && s.group === 'UEFA')).toBe(true);
    expect(scopes.every((s) => !s.key.startsWith('db:'))).toBe(true);
    // Scotland plays in other weeks than England: its own first game to its own last.
    expect(view({ scope: 'UEFA/SCOT' }).week.count).not.toBe(end.week.count);
  });
});

describe('Simulate season: the panels', () => {
  it('has a table for every league of the country, then the cups, the week and who goes up and down', () => {
    const panels = view().panels;
    expect(panels.map((p) => p.key)).toEqual([...englishLeagues.map((c) => `league:${c.id}`), 'cups', 'week', 'moves']);
    expect(panels.slice(0, englishLeagues.length).map((p) => p.path)).toEqual(englishLeagues.map((c) => `UEFA/ENGL/${c.short}`));
  });

  it('shows the top of the final table and the places that go down', () => {
    const premier = view().panels[0]!;
    expect(premier.status).toBe('Final table');
    expect(premier.empty).toBeNull();
    expect(premier.lines.map((l) => l.lead)).toEqual(['1', '2', '3', '4', '18', '19', '20']);
    expect(premier.lines[0]!.tone).toBe('champion');
    expect(premier.lines.slice(4).map((l) => l.tone)).toEqual(['relegation', 'relegation', 'relegation']);
    const points = premier.lines.map((l) => Number(l.value));
    expect(points).toEqual([...points].sort((a, b) => b - a));
    expect(premier.lines[0]!.title).toMatch(/^Played 38: won \d+, drawn \d+, lost \d+, goals \d+:\d+$/);
    // It is the engine's own final table.
    const group = sim.seasons[0]!.groups.get(resolvePath(ctx.model, 'UEFA/ENGL/C13/S1/G1')!)!;
    expect(premier.lines.slice(0, 4).map((l) => Number(l.value))).toEqual(group.table!.slice(0, 4).map((row) => row.points));
  });

  it('shows the table as it stood in the week on screen', () => {
    const early = view({ week: 0 }).panels[0]!;
    expect(early.status).toMatch(/^Starts (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2}$/);
    expect(early.lines.every((l) => l.value === '0')).toBe(true);
    const middle = view({ week: 20 }).panels[0]!;
    expect(middle.status).toMatch(/^Matchday \d+ of 38$/);
    const total = (panel: typeof middle): number => panel.lines.slice(0, 4).reduce((sum, l) => sum + Number(l.value), 0);
    expect(total(middle)).toBeGreaterThan(0);
    expect(total(middle)).toBeLessThan(total(view().panels[0]!));
  });

  it('follows a split league into its second stage', () => {
    const scottish = (week: number | null): SimulateVM['panels'][number] => view({ scope: 'UEFA/SCOT', week }).panels[0]!;
    const before = scottish(10);
    expect(before.status).toMatch(/^Matchday \d+ of 33$/);
    expect(before.lines.length).toBeGreaterThan(4);
    const after = scottish(null);
    expect(after.status).toBe('Final table');
    // The top six play each other once more: six rows, each with 38 games.
    expect(after.lines.length).toBe(6);
    expect(after.lines.every((l) => l.title?.startsWith('Played 38:'))).toBe(true);
    expect(after.title.startsWith(`${before.title}, `)).toBe(true);
  });

  it('says where every cup and play-off is: to come, the round it is in, or who won it', () => {
    const cups = (week: number | null): SimulateVM['panels'][number] => view({ week }).panels.find((p) => p.key === 'cups')!;
    const end = cups(null);
    expect(end.lines.length).toBe(english.length - englishLeagues.length);
    expect(end.status).toBe('decided');
    expect(end.lines.every((l) => l.tone === 'champion' && l.value !== '' && l.title?.startsWith('Decided on '))).toBe(true);
    const start = cups(0);
    expect(start.lines.some((l) => l.tone === 'muted' && l.value.startsWith('from '))).toBe(true);
    const middle = cups(25);
    expect(middle.lines.some((l) => l.tone === 'live' && l.title?.startsWith('Next: '))).toBe(true);
    expect(middle.status).toMatch(/^\d+ under way$/);
    // The play-off for a place in the Premier League names the club that won it.
    const playoff = resolvePath(ctx.model, 'UEFA/ENGL/C414')!;
    const promoted = sim.seasons[0]!.moves.find((m) => sim.seasons[0]!.groups.get(m.group)?.comp === playoff)!;
    expect(end.lines.map((l) => l.value)).toContain(simNames(ctx, 0).team(promoted.team));
  });

  it('lists the games of the week, ties before league games', () => {
    const week = view({ week: 20 }).panels.find((p) => p.key === 'week')!;
    expect(week.lines.length).toBeGreaterThan(0);
    expect(week.lines.length).toBeLessThanOrEqual(8);
    expect(week.lines.every((l) => / v /.test(l.text) && /^\d+.\d+/.test(l.value) && /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(l.lead))).toBe(true);
    expect(week.status).toMatch(/games?$/);
    // A score says how the game was decided: "1-1 aet" is the score after extra time, "(4-5 pens)" the shoot-out.
    const scores = new Set<string>();
    for (let n = 0; n < view().week.count; n++) for (const line of view({ week: n }).panels.find((p) => p.key === 'week')!.lines) scores.add(line.value);
    const kinds = [...scores].map((s) => s.replace(/\d+/g, 'n'));
    expect(kinds.every((k) => /^n.n( aet| \(n.n pens\))?$/.test(k))).toBe(true);
    expect(kinds.some((k) => /^n.n$/.test(k))).toBe(true);
    expect(kinds.some((k) => k.endsWith('pens)') || k.endsWith('aet'))).toBe(true);
  });

  it('lists who goes up and who goes down once the season is over, and not before', () => {
    const during = view({ week: 20 }).panels.find((p) => p.key === 'moves')!;
    expect(during.lines).toEqual([]);
    expect(during.empty).toContain('Decided when the season is over');
    const after = view().panels.find((p) => p.key === 'moves')!;
    const leagueIds = new Set(englishLeagues.map((c) => Number(setting(ctx.model, c.id, 'asset_id'))));
    const moves = sim.seasons[0]!.moves.filter((m) => leagueIds.has(m.from) || leagueIds.has(m.to));
    expect(after.lines.length).toBe(moves.length);
    expect(after.lines.filter((l) => l.lead === 'Up').length).toBe(after.lines.filter((l) => l.lead === 'Down').length);
    expect(after.lines.every((l) => (l.lead === 'Up' ? l.tone === 'promotion' : l.tone === 'relegation') && l.title?.startsWith('From '))).toBe(true);
  });

  it('says why when a league of the country was left out', () => {
    // Major League Soccer: which clubs are in which conference is not known.
    const usa = view({ scope: 'CCAF/UNIT' });
    const mls = usa.panels.find((p) => p.path === 'CCAF/UNIT/C39')!;
    expect(mls.status).toBe('Left out');
    expect(mls.lines).toEqual([]);
    expect(mls.empty).toContain('open question 7');
    expect(mls.empty).not.toMatch(/\{(team|obj|league|day):/);
  });
});

describe('Simulate season: what the dry run caught', () => {
  const checks = view().checks;

  it('finds nothing wrong with stock, and says what it checked', () => {
    expect(checks.filter((c) => c.state === 'bad')).toEqual([]);
    const passed = checks.filter((c) => c.state === 'ok').map((c) => c.text);
    expect(passed).toEqual(expect.arrayContaining([
      'Every place was filled, and filled once',
      'No club was in two places at once',
      'Every round has its lines in the calendar, and is played after the round that feeds it',
    ]));
    expect(passed.some((t) => /^Every competition that was played was played to the end: \d+ in 2026\/27, \d+ in 2027\/28$/.test(t))).toBe(true);
    expect(passed.some((t) => /^Promotion and relegation balance: \d+ clubs moved after 2026\/27, \d+ clubs moved after 2027\/28, and every league keeps its size$/.test(t))).toBe(true);
    expect(passed.some((t) => t.startsWith('The season after was played from what 2026/27 left'))).toBe(true);
  });

  it('lists every warning of both seasons, problems first, then the ticks, then the notes', () => {
    const findings = sim.seasons.flatMap((s) => s.findings);
    const shown = checks.filter((c) => c.state === 'warn');
    expect(shown.length).toBe(findings.filter((f) => f.sev === 'warn').length);
    // Stock gives no warning now that a club with two games on one day is a note (Samer).
    expect(shown).toEqual([]);
    expect(checks.every((c) => !/\{(team|obj|league|day):/.test(c.text))).toBe(true);
    const order = checks.map((c) => ['bad', 'warn', 'ok', 'note'].indexOf(c.state));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('keeps as notes what is worth knowing and nothing to fix: a club with two games on one day, a place that went to another club', () => {
    const findings = sim.seasons.flatMap((s) => s.findings);
    const notes = checks.filter((c) => c.state === 'note');
    const clashes = findings.filter((f) => f.code === 'clash');
    const fallbacks = findings.filter((f) => f.code === 'fallback');
    expect(clashes.length).toBeGreaterThan(0);
    expect(fallbacks.length).toBeGreaterThan(0);
    expect(notes.length).toBe(clashes.length + fallbacks.length + sim.seasons[0]!.findings.filter((f) => f.code === 'rule.ignored').length);
    expect(notes.filter((c) => / two games on /.test(c.text)).length).toBe(clashes.length);
    // "were named twice" by two tables; "were in already" for a row that names a backup league (the Libertadores' two Argentine champions).
    expect(notes.filter((c) => / were (named twice|in already), so the place went to /.test(c.text)).length).toBe(fallbacks.length);
    expect(notes.filter((c) => / were in already, so the place went to .+, the best-placed club of .+ that was not in\.$/.test(c.text)).length).toBeGreaterThan(0);
    expect(notes.every((c) => /^202[67]\/2[78]: /.test(c.text) && c.path !== null)).toBe(true);
    // The tick for "no club has two games on one day" is only there when it is true.
    expect(checks.some((c) => c.text === 'No club has two games on one day')).toBe(false);
  });

  it('ticks that no two clubs of one group met again after the groups: stock has group stages, and none did', () => {
    expect(checks.filter((c) => c.state === 'ok').map((c) => c.text)).toContain('No two clubs of one group met again straight after the groups');
  });

  it('lists a rematch after the groups as a note, and takes the tick away (KNOCKOUT.md)', () => {
    // A copy of the EURO: six groups, the best four third-placed clubs go on, and one of them can meet the winner of its own group.
    const made = built([['groupsKnockout', 'UEFA/ENGL', named('Six Groups Cup', { enter: [{ league: 14, clubs: 24 }], groups: 6, groupSize: 4, through: 'bestThirds' })]]);
    const seed = formatCheckView(made.ctx, 'UEFA/ENGL/C9002', 40)!.rematch!.seed;
    const list = simulateView(made.ctx, { ...DEFAULTS, seed }, 'UEFA/ENGL').checks;
    const notes = list.filter((c) => c.state === 'note' && / meet again straight after the groups, in /.test(c.text));
    expect(notes.length).toBeGreaterThan(0);
    expect(notes[0]!.text).toMatch(/^202[67]\/2[78]: .+ and .+ were both in .+ and meet again straight after the groups, in .+\. Stock's EURO can do the same \(KNOCKOUT\.md\)\.$/);
    expect(notes[0]!.path).toBe('UEFA/ENGL/C9002');
    expect(list.some((c) => c.text === 'No two clubs of one group met again straight after the groups')).toBe(false);
    // A note holds nothing up.
    expect(list.filter((c) => c.state === 'bad' || c.state === 'warn')).toEqual([]);
  });
});

describe('the dry run in front of an export', () => {
  it('is run 1 of the Simulate season screen, and only its problems and warnings', () => {
    expect(SIMULATE_SEED).toBe(DEFAULTS.seed);
    const found = exportDryRun(ctx);
    // Stock has nothing to fix, so stock exports with no question asked.
    expect(found).toEqual({ problems: 0, warnings: 0, lines: [] });
    const shown = view().checks.filter((c) => c.state === 'bad' || c.state === 'warn');
    expect(found.lines.length).toBe(shown.length);
  });
});

describe('Simulate season: what was left out', () => {
  const strict = view();
  const total = (vm: SimulateVM): number => vm.leftOut.reduce((n, g) => n + g.comps.length, 0);

  it('groups every competition that was not played by why, the biggest group first', () => {
    const notPlayed = [...sim.seasons[0]!.comps.values()].filter((c) => c.status !== 'played').length;
    expect(total(strict)).toBe(notPlayed);
    const sizes = strict.leftOut.map((g) => g.comps.length);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(strict.leftOut.every((g) => g.title !== '' && g.comps.every((c) => c.path !== '' && c.name !== '' && !/\{(team|obj|league|day):/.test(c.reason)))).toBe(true);
    const invited = strict.leftOut.find((g) => g.why === 'invited')!;
    const left = [...ctx.model.nodes.values()].filter((n) => n.level === LEVEL.SPECIAL || setting(ctx.model, n.id, 'comp_type') === 'INTERFRIENDLY').length;
    expect(invited.comps.length).toBe(left);
    expect(strict.leftOut.some((g) => g.why === 'not-due')).toBe(true);
    expect(strict.totals.join(' ')).toMatch(/[\d,]+ games .*\d+ competitions played .*\d+ left out .*\d+ not this year .*\d+ clubs change league/);
  });

  it('plays the cups that used to wait for an answer: pot places and double winners are rules now', () => {
    const status = (path: string): string | undefined => sim.seasons[0]!.comps.get(resolvePath(ctx.model, path)!)?.status;
    // The Scottish Cup reads its pot place by place; the German Supercup has a double winner in stock.
    expect(status('UEFA/SCOT/C219')).toBe('played');
    expect(status('UEFA/GERM/C207')).toBe('played');
    expect(strict.leftOut.map((g) => g.why)).not.toContain('double-winner');
    // What is still left out is what nobody knows: coefficient ranks, the MLS conferences, tables without num_games.
    expect(strict.leftOut.map((g) => g.why)).toEqual(expect.arrayContaining(['coefficient', 'conference', 'fixtures', 'invited']));
    const played = [...sim.seasons[0]!.comps.values()].filter((c) => c.status === 'played').length;
    expect(played).toBeGreaterThan(2 * strict.leftOut.filter((g) => g.why !== 'not-due').reduce((n, g) => n + g.comps.length, 0));
  });

  it('carries the simulator\'s own readings of the files', () => {
    expect(strict.notes).toBe(SIM_NOTES);
    expect(strict.notes.length).toBeGreaterThan(5);
  });
});
