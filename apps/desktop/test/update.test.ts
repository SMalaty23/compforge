/**
 * The update list (SMART.md §3): one simulated refresh. Three clubs come up and three go down
 * between two imported leagues, one club is renamed, one is new, one is gone, and the name on
 * one shirt is another. The list has to say so, apply as one batch, pass the validator and a
 * dry run of two seasons, and undo to exactly what was there.
 */
import { describe, expect, it } from 'vitest';
import { columnIndex, toInt, type Table, type WorldData } from '@compforge/engine';
import { checkProject } from '../src/project/check.ts';
import { setRival } from '../src/project/clubs.ts';
import { EMPTY_PROJECT, parseProjectState, updateDesign, type Design, type ProjectState } from '../src/project/design.ts';
import { paintClub, setKit, withPattern } from '../src/project/kits.ts';
import {
  applyUpdate, baseReading, planUpdate, previewUpdate, READINGS_TRIED, readingsWanted, rowsChanged, tickedByDefault, undoable, undoUpdate, withCheck, withReading,
  type UpdatePlan,
} from '../src/project/update.ts';
import type { Snapshots } from '../src/workspace/world.ts';
import { clubWorkspace } from './helpers.ts';
import { at, D1, D2, envOf, madeIn, readingAfter, readingBefore, teamOf, twoLeagues } from './update-helpers.ts';

const AT = '2026-12-07T10:00:00.000Z';
const LATER = '2026-12-07T11:00:00.000Z';
const READINGS = { from: '20261201T100000Z-aaaaaaaa', to: '20261207T100000Z-bbbbbbbb' };

const all = (plan: UpdatePlan): Set<string> => new Set(plan.items.map((i) => i.key));
const keysOf = (plan: UpdatePlan, kind: string): string[] => plan.items.filter((i) => i.kind === kind).map((i) => i.key.replace(/^[a-z-]+:test:/, '')).sort();
const item = (plan: UpdatePlan, key: string) => {
  const found = plan.items.find((i) => i.key === key);
  if (!found) throw new Error(`no change ${key} in ${plan.items.map((i) => i.key).join(', ')}`);
  return found;
};
/** The plan of the refresh for a project, and what it is made from. */
function refresh(state: ProjectState = twoLeagues()) {
  const env = envOf(state, readingAfter());
  return { env, plan: planUpdate(env, state, readingBefore(), READINGS) };
}
const cell = (table: Table, row: readonly string[], column: string): string => row[columnIndex(table, column)]!;
function linkOf(working: ReturnType<typeof at>['working'], team: number): Record<string, string> {
  const links = working.db.tables.get('leagueteamlinks')!;
  const row = links.rows.find((r) => toInt(cell(links, r, 'teamid')) === team)!;
  return Object.fromEntries(['leagueid', 'prevleagueid', 'currenttableposition', 'previousyeartableposition', 'champion'].map((c) => [c, cell(links, row, c)]));
}

describe('the project the refresh starts from', () => {
  it('has two imported leagues of eight made clubs, and nothing to update against its own reading', () => {
    const state = twoLeagues();
    expect(madeIn(state, D1)).toEqual(['amber', 'blue', 'cedar', 'dune', 'east', 'falcon', 'granite', 'high']);
    expect(madeIn(state, D2)).toEqual(['iron', 'juniper', 'kite', 'lotus', 'mango', 'north', 'olive', 'pearl']);
    const plan = planUpdate(envOf(state, readingBefore()), state, readingBefore());
    expect(plan.items.map((i) => i.text)).toEqual([]);
    expect(checkProject(clubWorkspace(), state).check).toMatchObject({ errors: 0, dryRun: { problems: 0 } });
  });

  it('notes who makes a kit and whose name is on the shirt when a club is made', () => {
    const blue = twoLeagues().designs[0]!.clubs!.find((c) => c.source === 'test:blue')!;
    expect([blue.kitMaker, blue.sponsor]).toEqual(['Corsa', 'Harbour Lines']);
    expect(twoLeagues().designs[0]!.clubs!.find((c) => c.source === 'test:amber')).not.toHaveProperty('sponsor');
  });
});

describe('the change list of a refresh', () => {
  const { plan } = refresh();

  it('has every change of the reading, under the kinds of the paper', () => {
    expect(keysOf(plan, 'moved')).toEqual(['falcon', 'granite', 'high', 'iron', 'juniper', 'kite']);
    expect(keysOf(plan, 'joined')).toEqual(['quartz']);
    expect(keysOf(plan, 'left')).toEqual(['pearl']);
    expect(keysOf(plan, 'renamed')).toEqual(['lotus']);
    expect(keysOf(plan, 'kit')).toEqual(['blue']);
    expect(keysOf(plan, 'final-table')).toEqual(['F1', 'F2']);
    expect(keysOf(plan, 'season')).toEqual(['F1', 'F2']);
    expect(plan.items).toHaveLength(14);
    expect(plan.items.every((i) => i.read)).toBe(true);
    expect([plan.from, plan.to, plan.compared]).toEqual([READINGS.from, READINGS.to, true]);
    expect(plan.info).toEqual([]);
    expect(plan.skipped).toEqual([]);
  });

  it('says each change in words', () => {
    expect(item(plan, 'moved:test:iron').text).toBe('Iron Bridge went up from Second Division (tier 2) to First Division (tier 1).');
    expect(item(plan, 'moved:test:falcon').text).toBe('Falcon Reach went down from First Division (tier 1) to Second Division (tier 2).');
    expect(item(plan, 'joined:test:quartz').text).toBe('Quartz Mill is new: it is in Second Division, and the source did not have the club before.');
    expect(item(plan, 'left:test:pearl').text).toBe('Pearl Divers is not in Second Division any more, and in no league the source has.');
    expect(item(plan, 'renamed:test:lotus').text).toBe('Lotus Quay is called Lotus Quay United now.');
    expect(item(plan, 'kit:test:blue').text).toBe('Blue Harbour: shirt sponsor Blue Freight (was Harbour Lines).');
    expect(item(plan, 'final-table:test:F1').text).toBe('First Division has a new final table: 2026/27 (the last one was 2025/26).');
    expect(item(plan, 'season:test:F2').text).toBe('Second Division: 2027/28 is the newest season (it was 2026/27).');
  });

  it('says how each change stands: automatic, needs Samer, or on the queue', () => {
    const status = (kind: string): string[] => [...new Set(plan.items.filter((i) => i.kind === kind).map((i) => i.status))];
    expect(status('moved')).toEqual(['auto']);
    expect(status('renamed')).toEqual(['auto']);
    expect(status('final-table')).toEqual(['auto']);
    expect(status('season')).toEqual(['auto']);
    expect(status('joined')).toEqual(['queue']);
    expect(status('kit')).toEqual(['queue']);
    expect(status('left')).toEqual(['needs']);
    // Only the automatic ones are ticked until Samer ticks more.
    expect(tickedByDefault(plan).size).toBe(11);
  });

  it('says what each change touches', () => {
    const up = item(plan, 'moved:test:iron').does.join(' ');
    expect(up).toContain('leagueteamlinks.txt: its row is written with league 1336 (First Division)');
    expect(up).toContain('Last season it finished 1st in Second Division');
    expect(up).toContain('Its place in the table as the season starts follows 2027/28.');
    expect(up).toContain('The league badge on the sleeves of its kits is left as it is.');
    expect(item(plan, 'joined:test:quartz').does.join(' ')).toContain('It is not in the game: it is made like');
    expect(item(plan, 'left:test:pearl').does.join(' ')).toContain('it is taken out of the project');
    expect(item(plan, 'kit:test:blue').does.join(' ')).toContain('Nothing in an export is made from them yet.');
    expect(item(plan, 'final-table:test:F2').does.join(' ')).toContain('initteams.txt: its first 4 places are Iron Bridge, Kite Valley, Juniper Hill, Lotus Quay');
    expect(item(plan, 'renamed:test:lotus').does.join(' ')).toContain('teams.txt: teamname is Lotus Quay United.');
  });
});

describe('applying a refresh as one batch', () => {
  const before = twoLeagues();
  const { env, plan } = refresh();
  const done = applyUpdate(env, before, readingBefore(), plan, all(plan), AT);
  const after = done.state;

  it('moves the clubs, makes the new one, takes the gone one out and renames', () => {
    expect(done.notes).toEqual([]);
    expect(madeIn(after, D1).sort()).toEqual(['amber', 'blue', 'cedar', 'dune', 'east', 'iron', 'juniper', 'kite']);
    expect(madeIn(after, D2).sort()).toEqual(['falcon', 'granite', 'high', 'lotus', 'mango', 'north', 'olive', 'quartz']);
    // A club that moved is the club it was: its team id and its players.
    for (const id of ['iron', 'falcon']) expect(teamOf(after, id)).toBe(teamOf(before, id));
    const lotus = after.designs[1]!.clubs!.find((c) => c.source === 'test:lotus')!;
    expect([lotus.spec.name, lotus.names.full, lotus.names.abbr10]).toEqual(['Lotus Quay United', 'Lotus Quay United', 'Lotus Quay']);
    const blue = after.designs[0]!.clubs!.find((c) => c.source === 'test:blue')!;
    expect([blue.kitMaker, blue.sponsor]).toEqual(['Corsa', 'Blue Freight']);
    // The new club has the first id nothing uses. Pearl Divers still had theirs when it was made.
    expect(teamOf(after, 'quartz')).toBe(20016);
    expect(after.designs.flatMap((d) => d.imported?.flagged ?? [])).toEqual([]);
  });

  it('writes a club that changed league as the game has one: the league it came from, and its place there', () => {
    const { working } = at(after);
    expect(working.clubs.filter((c) => c.error !== null)).toEqual([]);
    // Iron Bridge won the Second Division (league 9003) and plays in the First (1336), where it is 6th in the new season's order.
    expect(linkOf(working, teamOf(after, 'iron'))).toEqual({ leagueid: '1336', prevleagueid: '9003', currenttableposition: '6', previousyeartableposition: '1', champion: '1' });
    expect(linkOf(working, teamOf(after, 'falcon'))).toEqual({ leagueid: '9003', prevleagueid: '1336', currenttableposition: '5', previousyeartableposition: '6', champion: '0' });
    // A club that stayed: its own league, and its place in the final table the new reading has.
    expect(linkOf(working, teamOf(after, 'blue'))).toEqual({ leagueid: '1336', prevleagueid: '1336', currenttableposition: '2', previousyeartableposition: '1', champion: '1' });
    expect(linkOf(working, teamOf(after, 'amber'))).toEqual({ leagueid: '1336', prevleagueid: '1336', currenttableposition: '1', previousyeartableposition: '2', champion: '0' });
    expect(linkOf(working, teamOf(after, 'juniper'))).toMatchObject({ leagueid: '1336', prevleagueid: '9003', previousyeartableposition: '3', champion: '0' });
    // The new club: the source has no place of last season for it.
    expect(linkOf(working, teamOf(after, 'quartz'))).toMatchObject({ leagueid: '9003', prevleagueid: '9003', currenttableposition: '8' });
  });

  it('keeps last season\'s places of both leagues, the clubs that went up among them', () => {
    const [first, second] = after.designs as [Design & { kind: 'league' }, Design & { kind: 'league' }];
    expect(first.options.lastSeason).toEqual(['blue', 'amber', 'cedar', 'dune'].map((id) => teamOf(after, id)));
    expect(second.options.lastSeason).toEqual(['iron', 'kite', 'juniper', 'lotus'].map((id) => teamOf(after, id)));
    expect([first.imported!.season, first.imported!.lastSeason, second.imported!.season, second.imported!.lastSeason]).toEqual(['2027/28', '2026/27', '2027/28', '2026/27']);
  });

  it('passes the validator and a dry run of two seasons', () => {
    const { check } = checkProject(clubWorkspace(), after);
    expect(check).toEqual({ errors: 0, warnings: check.warnings, dryRun: { problems: 0, warnings: 0 }, lines: [] });
    const noted = withCheck(after, 'u1', check);
    expect(noted.updates![0]!.check).toEqual(check);
  });

  it('is in the history, and the project is built from the new reading', () => {
    expect(after.world).toEqual({ snapshot: READINGS.to });
    expect(after.updates).toHaveLength(1);
    const batch = after.updates![0]!;
    expect([batch.id, batch.at, batch.from, batch.to, batch.changes.length]).toEqual(['u1', AT, null, READINGS.to, 14]);
    expect(batch.changes.map((c) => c.status).sort().filter((s, i, list) => list.indexOf(s) === i)).toEqual(['auto', 'needs', 'queue']);
    expect(batch.removed.map((c) => c.names.full)).toEqual(['Pearl Divers']);
    expect(after.log!.at(-1)).toEqual({ at: AT, what: 'updated', batch: 'u1', changes: 14, from: null, to: READINGS.to });
    // Nothing of the reading is left to apply.
    expect(planUpdate(envOf(after, readingAfter()), after, readingBefore(), READINGS).items).toEqual([]);
    // A saved project reads back as it is.
    expect(parseProjectState(JSON.parse(JSON.stringify(after)))).toEqual(after);
  });

  it('shows the rows it touches', () => {
    const rows = rowsChanged(at(before).working, at(after).working);
    expect([rows.compdata, rows.held]).toEqual([true, undefined]);
    const files = new Map(rows.files.map((f) => [f.file, f]));
    expect([...files.keys()].sort()).toEqual(expect.arrayContaining(['compdata/initteams.txt', 'squadfiles/leagueteamlinks.txt', 'squadfiles/teams.txt', 'strings_to_add.txt']));

    // A name that changes is one row of the names to add, with the cell that differs.
    const strings = files.get('strings_to_add.txt')!;
    expect(strings.changed).toContainEqual({ row: `stringid TeamName_${teamOf(after, 'lotus')}`, cells: [{ column: 'sourcetext', before: 'Lotus Quay', after: 'Lotus Quay United' }] });
    // The four names of the club that went go, and the four of the new club come.
    expect(strings.out.map((r) => r.line)).toContain(`TeamName_${teamOf(before, 'pearl')}\tPearl Divers`);
    expect(strings.in).toContainEqual({ row: `stringid TeamName_${teamOf(after, 'quartz')}`, line: `TeamName_${teamOf(after, 'quartz')}\tQuartz Mill` });
    expect([strings.out.length, strings.in.length]).toEqual([4, 4]);

    // A club that changed league keeps its row of leagueteamlinks.txt: the row is named by its team, and its cells say what changes.
    const links = files.get('squadfiles/leagueteamlinks.txt')!;
    const iron = links.changed.find((r) => r.row === `teamid ${teamOf(after, 'iron')}`)!;
    expect(iron.cells).toContainEqual({ column: 'leagueid', before: '9003', after: '1336' });
    expect(iron.cells).toContainEqual({ column: 'currenttableposition', before: '1', after: '6' });
    const falcon = links.changed.find((r) => r.row === `teamid ${teamOf(after, 'falcon')}`)!;
    expect(falcon.cells).toContainEqual({ column: 'leagueid', before: '1336', after: '9003' });
    expect(links.changed.filter((r) => r.cells.some((c) => c.column === 'leagueid'))).toHaveLength(6);
    // The club that went has its row out, and the new club has a row in. No row is followed by its row key.
    expect(links.out.map((r) => r.row)).toEqual([`teamid ${teamOf(before, 'pearl')}`]);
    expect(links.in.map((r) => r.row)).toEqual([`teamid ${teamOf(after, 'quartz')}`]);
    expect(links.changed.flatMap((r) => r.cells).some((c) => c.column === 'artificialkey')).toBe(false);
    expect(links.rekeyed?.column).toBe('artificialkey');

    // The first places of last season, as initteams.txt keeps them: lines, with nothing to name them.
    const kept = files.get('compdata/initteams.txt')!;
    expect(kept.changed).toEqual([]);
    expect(kept.in.map((r) => r.line.split(',').slice(1).join(','))).toContain(`0,${teamOf(after, 'blue')}`);
    expect(kept.in.every((r) => r.row === '')).toBe(true);
  });

  it('undoes to exactly what was there', () => {
    expect(undoable(after)?.id).toBe('u1');
    const undone = undoUpdate(after, LATER);
    expect(undone.designs).toEqual(before.designs);
    expect(undone.world).toBeUndefined();
    expect(undone.updates![0]).toMatchObject({ id: 'u1', undone: { at: LATER, left: [] }, patch: [], removed: [] });
    expect(undone.log!.at(-1)).toMatchObject({ what: 'update-undone', batch: 'u1' });
    expect(undoable(undone)).toBeNull();
    // The whole list is there again.
    expect(planUpdate(envOf(undone, readingAfter()), undone, readingBefore(), READINGS).items).toHaveLength(14);
  });

  it('leaves what was changed since as it is when it undoes, and says so', () => {
    const { ctx } = at(after);
    // Samer picks a rival for a club that came up, and changes the size of a table by hand.
    const picked = setRival(ctx, after, D1, 'test:iron', teamOf(after, 'amber'));
    const sized = updateDesign(picked, D2, (d) => (d.kind === 'league' ? { ...d, options: { ...d.options, lastSeason: [-1, -1, -1, -1] } } : d));
    const undone = undoUpdate(sized, LATER);
    const left = undone.updates![0]!.undone!.left;
    expect(left).toContain('Iron Bridge was changed since, so it stays as it is.');
    expect(left).toContain("Second Division: last season's places was changed since, so it stays.");
    expect(madeIn(undone, D1)).toContain('iron');
    expect(madeIn(undone, D2)).toContain('pearl');
  });
});

describe('applying only what is ticked', () => {
  it('applies the automatic changes and keeps the others in the list', () => {
    const before = twoLeagues();
    const { env, plan } = refresh();
    const done = applyUpdate(env, before, readingBefore(), plan, tickedByDefault(plan), AT);
    expect(madeIn(done.state, D2).sort()).toEqual(['falcon', 'granite', 'high', 'lotus', 'mango', 'north', 'olive', 'pearl']);
    // Something is left, so the project is still built from the older reading.
    expect(done.state.world).toBeUndefined();
    const left = planUpdate(envOf(done.state, readingAfter()), done.state, readingBefore(), READINGS);
    expect(left.items.map((i) => i.key).sort()).toEqual(['joined:test:quartz', 'kit:test:blue', 'left:test:pearl']);
    // What is applied is no longer a change, and is counted as in the project already.
    expect(left.settled).toBe(11);
  });

  it('changes nothing when nothing is ticked', () => {
    const { env, plan } = refresh();
    const done = applyUpdate(env, twoLeagues(), readingBefore(), plan, new Set(), AT);
    expect(done.batch).toBeNull();
    expect(done.state).toBe(twoLeagues());
  });
});

describe('what Samer set by hand', () => {
  it('keeps a rival that was picked, on both sides of a move', () => {
    const { ctx } = at(twoLeagues());
    // Amber Coast's rival is Falcon Reach, which goes down; Iron Bridge's is Juniper Hill, and both come up.
    let state = setRival(ctx, twoLeagues(), D1, 'test:amber', teamOf(twoLeagues(), 'falcon'));
    state = setRival(ctx, state, D2, 'test:iron', teamOf(state, 'juniper'));
    const { env, plan } = refresh(state);
    expect(item(plan, 'moved:test:falcon').pinned).toEqual(['1 club of First Division has it as the rival you picked: that stays.']);
    expect(item(plan, 'moved:test:iron').pinned).toEqual(['The rival you picked for it stays.']);
    const after = applyUpdate(env, state, readingBefore(), plan, tickedByDefault(plan), AT).state;
    const made = (id: string) => after.designs.flatMap((d) => d.clubs ?? []).find((c) => c.source === `test:${id}`)!;
    expect([made('amber').rival, made('amber').spec.rival]).toEqual([teamOf(state, 'falcon'), teamOf(state, 'falcon')]);
    expect([made('iron').rival, made('iron').spec.rival]).toEqual([teamOf(state, 'juniper'), teamOf(state, 'juniper')]);
  });

  it('lists a change of colours as "needs you" when a kit was changed by hand, and leaves that kit alone', () => {
    const { ctx } = at(twoLeagues());
    let state = paintClub(ctx, twoLeagues(), D1, 'test:blue');
    const away = state.designs[0]!.clubs!.find((c) => c.source === 'test:blue')!.spec.kits!.kits.find((k) => k.slot === 1)!;
    state = setKit(state, D1, 'test:blue', withPattern(away, 'hoops'));
    const world = readingAfter();
    const recoloured = { ...world, clubs: world.clubs.map((c) => (c.id === 'test:blue' ? { ...c, colors: ['#aa1111', '#ffffff'] } : c)) };
    const env = envOf(state, recoloured);
    const plan = planUpdate(env, state, readingBefore(), READINGS);
    const kit = item(plan, 'kit:test:blue');
    expect(kit.status).toBe('needs');
    expect(kit.pinned.join(' ')).toContain('Its away kit was changed or added by hand: it stays as you made it.');
    const after = applyUpdate(env, state, readingBefore(), plan, new Set(['kit:test:blue']), AT).state;
    const kits = after.designs[0]!.clubs!.find((c) => c.source === 'test:blue')!.spec;
    expect(kits.colors).toEqual(['#aa1111', '#ffffff']);
    expect(kits.kits!.kits.find((k) => k.slot === 0)!.colors.body).toBe('#aa1111');
    expect(kits.kits!.kits.find((k) => k.slot === 1)).toEqual(withPattern(away, 'hoops'));
  });

  it('asks before it changes the size of a table, and says when it was set by hand', () => {
    const world = readingAfter();
    // One more club in the First Division: nine.
    const nine = {
      ...world,
      competitions: world.competitions.map((c) => (c.id === 'test:F1' ? { ...c, seasons: c.seasons.map((s, i) => (i === 0 ? { ...s, clubs: [...s.clubs, 'test:quartz'] } : s)) } : c))
        .map((c) => (c.id === 'test:F2' ? { ...c, seasons: c.seasons.map((s, i) => (i === 0 ? { ...s, clubs: s.clubs.filter((id) => id !== 'test:quartz') } : s)) } : c)),
    };
    const state = updateDesign(twoLeagues(), D1, (d) => (d.kind === 'league' ? { ...d, options: { ...d.options, teams: 10 } } : d));
    const env = envOf(state, nine);
    const plan = planUpdate(env, state, readingBefore(), READINGS);
    const size = item(plan, 'size:test:F1');
    expect([size.status, size.text]).toEqual(['needs', 'First Division has 9 clubs. It had 8.']);
    expect(size.pinned).toEqual(['You set its table to 10 places by hand. Ticked, this sets it to 9.']);
    expect(tickedByDefault(plan).has('size:test:F1')).toBe(false);
    const after = applyUpdate(env, state, readingBefore(), plan, all(plan), AT).state;
    expect((after.designs[0] as Design & { kind: 'league' }).options.teams).toBe(9);
    expect(checkProject(clubWorkspace(), after).check).toMatchObject({ errors: 0, dryRun: { problems: 0 } });
  });
});

describe('a project that does not say which reading it was built from', () => {
  it('still lists every difference, from the project and the file alone', () => {
    const state = twoLeagues();
    const plan = planUpdate(envOf(state, readingAfter()), state, null);
    expect(plan.compared).toBe(false);
    expect(plan.items.every((i) => !i.read)).toBe(true);
    // A club that is new to a league is only noted on it: without the reading nobody says that it is new.
    expect(plan.items.map((i) => i.key).sort()).toEqual([
      'decided:d2', 'final-table:test:F1', 'final-table:test:F2', 'kit:test:blue', 'left:test:pearl',
      'moved:test:falcon', 'moved:test:granite', 'moved:test:high', 'moved:test:iron', 'moved:test:juniper', 'moved:test:kite',
      'renamed:test:lotus', 'season:test:F1', 'season:test:F2',
    ]);
    expect(item(plan, 'moved:test:iron').text).toBe('Iron Bridge went up from Second Division (tier 2) to First Division (tier 1).');
    expect(item(plan, 'decided:d2').text).toBe('Second Division: Quartz Mill is in the league in the file and is not in the game: it is noted on the league.');
    expect(item(plan, 'renamed:test:lotus').text).toBe('Lotus Quay is called Lotus Quay United in the file.');
  });
});

describe('the reading a project is set against', () => {
  const [A, B] = [READINGS.from, READINGS.to];
  const OLDER = '20261101T100000Z-cccccccc';
  const kept = (ids: readonly string[], current: string | null): Snapshots => ({ current, kept: ids.map((id) => ({ id, taken: '', what: '' })) });
  const state = twoLeagues();
  type Read = Map<string, WorldData | { error: string }>;

  it('is the one the project names, once it is read', () => {
    const named = withReading(state, A);
    const env = envOf(named, readingAfter());
    expect(readingsWanted(named, kept([A, B], B))).toEqual([A]);
    expect(baseReading(env, named, kept([A, B], B), new Map())).toEqual({ how: 'reading', id: A, world: null });
    const before = readingBefore();
    const found = baseReading(env, named, kept([A, B], B), new Map([[A, before]]));
    expect([found.how, found.id, found.world === before]).toEqual(['named', A, true]);
    // It stays the one that is wanted: the app asks for a reading once, and keeps it.
    expect(readingsWanted(named, kept([A, B], B), new Map([[A, before]]))).toEqual([A]);
  });

  it('is the file itself when the project names the reading the file is equal to', () => {
    const named = withReading(state, B);
    const env = envOf(named, readingBefore());
    expect(readingsWanted(named, kept([A, B], B))).toEqual([]);
    const found = baseReading(env, named, kept([A, B], B), new Map());
    expect([found.how, found.id, found.world === env.world]).toEqual(['named', B, true]);
  });

  it('asks for the last few kept readings when the project names none, the newest first', () => {
    const ids = [1, 2, 3, 4, 5].map((n) => `2026120${n}T100000Z-aaaaaaaa`);
    expect(READINGS_TRIED).toBe(3);
    // The file as it is needs no reading of its own.
    expect(readingsWanted(state, kept(ids, ids[4]!))).toEqual([ids[3], ids[2], ids[1]]);
    expect(readingsWanted(state, kept(ids, null))).toEqual([ids[4], ids[3], ids[2]]);
    // Nothing is asked for a project an update could not change, or where no snapshots are kept.
    expect(readingsWanted(EMPTY_PROJECT, kept(ids, null))).toEqual([]);
    expect(readingsWanted(state, null)).toEqual([]);
    expect(readingsWanted(state, kept([], null))).toEqual([]);
  });

  it('takes the newest kept reading the project is as, when it names none', () => {
    const env = envOf(state, readingAfter());
    // The project is not as the file has the world, so the earlier reading is wanted first.
    expect(baseReading(env, state, kept([A, B], B), new Map())).toEqual({ how: 'reading', id: A, world: null });
    const before = readingBefore();
    const found = baseReading(env, state, kept([A, B], B), new Map([[A, before]]));
    expect([found.how, found.id, found.world === before]).toEqual(['agrees', A, true]);
  });

  it('is the file when the project is as the file has the world', () => {
    const env = envOf(state, readingBefore());
    const found = baseReading(env, state, kept([A], A), new Map());
    expect([found.how, found.id, found.world === env.world]).toEqual(['agrees', A, true]);
    expect(readingsWanted(state, kept([A], A))).toEqual([]);
  });

  it('has none when the project is as no kept reading has the world', () => {
    const env = envOf(state, readingAfter());
    // The one earlier reading is read, and the project is not as it has the world either.
    const read: Read = new Map([[A, readingAfter()]]);
    expect(baseReading(env, state, kept([A, B], B), read)).toEqual({ how: 'none', id: null, world: null });
    // No snapshot at all: the world database was filled before any was kept.
    expect(baseReading(env, state, kept([], null), new Map())).toEqual({ how: 'none', id: null, world: null });
    expect(baseReading(env, state, null, new Map())).toEqual({ how: 'none', id: null, world: null });
  });

  it('says that the reading a project names is gone, and why when it cannot be read', () => {
    const env = envOf(state, readingAfter());
    // It names a reading that is not kept any more, and is as none of the kept ones.
    const lost = withReading(state, OLDER);
    expect(readingsWanted(lost, kept([A, B], B))).toEqual([A]);
    expect(baseReading(env, lost, kept([A, B], B), new Map([[A, readingAfter()]]) as Read)).toEqual({ how: 'gone', id: null, world: null });
    // It names one that is kept and cannot be read.
    const named = withReading(state, A);
    const unread: Read = new Map([[A, { error: 'the file is damaged' }]]);
    expect(baseReading(env, named, kept([A, B], B), unread)).toEqual({ how: 'gone', id: null, world: null, error: 'the file is damaged' });
  });

  it('falls back on another kept reading the project is as, when the one it names cannot be read', () => {
    const named = withReading(state, OLDER);
    const env = envOf(named, readingAfter());
    const unread: Read = new Map([[OLDER, { error: 'the file is damaged' }]]);
    // The one it names is asked for first; when that fails, the last few others.
    expect(readingsWanted(named, kept([OLDER, A, B], B))).toEqual([OLDER]);
    expect(readingsWanted(named, kept([OLDER, A, B], B), unread)).toEqual([OLDER, A]);
    expect(baseReading(env, named, kept([OLDER, A, B], B), unread)).toEqual({ how: 'reading', id: A, world: null });
    const before = readingBefore();
    const found = baseReading(env, named, kept([OLDER, A, B], B), new Map([...unread, [A, before]]));
    expect([found.how, found.id, found.world === before, found.error]).toEqual(['agrees', A, true, undefined]);
  });
});

describe('looking at what some changes would do', () => {
  it('leaves no batch, no line in the log and no other reading in the project', () => {
    const state = twoLeagues();
    const { env, plan } = refresh(state);
    const preview = previewUpdate(env, state, plan, new Set(['renamed:test:lotus']));
    expect(preview.updates).toBeUndefined();
    expect(preview.log).toEqual(state.log);
    expect(preview.world).toEqual(state.world);
    // It is the project as the batch would leave it: the same designs as applying the same changes.
    expect(preview.designs).toEqual(applyUpdate(env, state, readingBefore(), plan, new Set(['renamed:test:lotus']), AT).state.designs);
    // Nothing ticked is the project as it is.
    expect(previewUpdate(env, state, plan, new Set())).toBe(state);
  });
});
