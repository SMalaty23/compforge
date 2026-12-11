/**
 * Making the clubs of an imported league that the game does not have (src/project/clubs.ts;
 * CLAUDE.md section 4B): which club of the game each is made like, its ids and places, and
 * the project with the clubs written into FET's tables.
 *
 * The clubs and players are made up (world-helpers.ts). The like-clubs are the game's own.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDbOperations, applyOperations, CLUB_TABLES, columnIndex, CRESTS_FILE, exportTableFile, FILES, parse, parseProject, prepareExport, resolvePath, serializeTable, toInt,
  type WorldData, type WorldSeason, type WorldTableRow,
} from '@compforge/engine';
import { loadCompdataDir } from '@compforge/engine/node';
import type { Ctx } from '../src/model/context.ts';
import { leagueName, teamCode, teamName } from '../src/model/names.ts';
import { exportDryRun } from '../src/model/simulate.ts';
import { hasLastPlace, lastOfMade, makeClubs, planClubs, setLastAs, setRival, strengthOrder, unmakeClubs, withLastPlace, type MakeResult } from '../src/project/clubs.ts';
import { madeClubsOf, parseProjectState, updateDesign, type Design, type MadeClub, type NationDesign, type ProjectState } from '../src/project/design.ts';
import { exportBlocker, exportFileCount, planExport, PROJECT_FILE, STRINGS_TO_ADD } from '../src/project/export.ts';
import { applyImport, planImport } from '../src/project/import.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { decodeBytes, type Workspace } from '../src/workspace/load.ts';
import { clubWorkspace, stockWorkspace } from './helpers.ts';
import { projectOf, workingCtx } from './project-helpers.ts';
import { clubsWorld, season, splitWorld } from './world-helpers.ts';

/** The tables the app starts with, and the same with the squads read. */
const small = stockWorkspace();
const base = clubWorkspace();
const world = clubsWorld();
const EGYPT: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } };
const withEgypt: ProjectState = { version: 1, designs: [], nations: [EGYPT] };
const WHEN = new Date(2026, 11, 4, 9, 30, 0);
const NILE = 'test:N1';

/** A project as the screens have it: the working data, and the context they read. */
function at(state: ProjectState, ws: Workspace = base): { working: Working; ctx: Ctx } {
  const working = buildWorking(ws, state);
  return { working, ctx: workingCtx(working) };
}

/** Egypt built and its league imported: design d1, with every club flagged as not in the game. */
function importedLeague(data: WorldData = world, ws: Workspace = base): ProjectState {
  const plan = planImport(at(withEgypt, ws).ctx, withEgypt, data, NILE)!;
  return applyImport(withEgypt, data, plan)!.state;
}

function make(state: ProjectState, more: { data?: WorldData; likes?: ReadonlyMap<string, number>; only?: readonly string[]; ws?: Workspace } = {}): MakeResult {
  const { working, ctx } = at(state, more.ws);
  return makeClubs(ctx, state, more.data ?? world, working, 'd1', more.likes, more.only ? new Set(more.only.map((id) => `test:${id}`)) : undefined);
}

/** The project after its clubs were made. */
function made(state: ProjectState, more: Parameters<typeof make>[1] = {}): ProjectState {
  const done = make(state, more);
  if (!done.ok) throw new Error(done.why);
  return done.state;
}

const design = (state: ProjectState): Design => state.designs.find((d) => d.id === 'd1')!;
const clubsOf = (state: ProjectState): MadeClub[] => design(state).clubs ?? [];
const lastSeason = (state: ProjectState): readonly number[] | undefined => {
  const d = design(state);
  return d.kind === 'league' ? d.options.lastSeason : undefined;
};

/** The same world with something else said about one club. */
function said(clubId: string, match: WorldData['clubs'][number]['match']): WorldData {
  return { ...world, clubs: world.clubs.map((c) => (c.id === `test:${clubId}` ? { ...c, match } : c)) };
}

/** The clubs of the Saudi league (350), strongest first: what Egypt's clubs are made like. */
function saudiClubs(ctx: Ctx): number[] {
  return [...ctx.links.get(350)!]
    .map((l) => ({ id: l.teamId, overall: ctx.teams.get(l.teamId)?.overall ?? -1 }))
    .sort((a, b) => b.overall - a.overall || a.id - b.id)
    .map((c) => c.id);
}

/** team id -> its rival in teams.txt. */
function rivals(): Map<number, number> {
  const teams = base.db.tables.get('teams')!;
  const [id, rival] = [columnIndex(teams, 'teamid'), columnIndex(teams, 'rivalteam')];
  return new Map(teams.rows.map((r) => [toInt(r[id]), toInt(r[rival])]));
}

describe("the order of a league's clubs", () => {
  const place = (position: number, clubId: string, played: number | null = null): WorldTableRow =>
    ({ position, clubId: `test:${clubId}`, played, won: null, drawn: null, lost: null, goalsFor: null, goalsAgainst: null, points: null, note: null });
  const of = (tables: WorldSeason['tables']): WorldSeason => season(2026, ['a', 'b', 'c'], { tables });

  it('is its table when the table lists every club once', () => {
    expect(strengthOrder(of([{ stage: '', rows: [place(2, 'b', 5), place(1, 'c', 4), place(3, 'a', 5)] }]))).toEqual({ clubs: ['test:c', 'test:b', 'test:a'], from: 'table', played: 5 });
    // One table under a name is the season's table too. Nobody says how many games were played.
    expect(strengthOrder(of([{ stage: 'Regular season', rows: [place(1, 'b'), place(2, 'a'), place(3, 'c')] }]))).toEqual({ clubs: ['test:b', 'test:a', 'test:c'], from: 'table', played: null });
  });

  it("is the order of the source's list otherwise", () => {
    const list = { clubs: ['test:a', 'test:b', 'test:c'], from: 'list', played: null };
    expect(strengthOrder(of([]))).toEqual(list);
    // A table that lacks a club, names one twice, or names a club the season does not list.
    expect(strengthOrder(of([{ stage: '', rows: [place(1, 'b'), place(2, 'a')] }]))).toEqual(list);
    expect(strengthOrder(of([{ stage: '', rows: [place(1, 'b'), place(2, 'a'), place(3, 'a')] }]))).toEqual(list);
    expect(strengthOrder(of([{ stage: '', rows: [place(1, 'b'), place(2, 'a'), place(3, 'x')] }]))).toEqual(list);
    // Two tables under names (a split season, two zones): no one order.
    expect(strengthOrder(of([{ stage: 'Top', rows: [place(1, 'b'), place(2, 'a')] }, { stage: 'Bottom', rows: [place(1, 'c')] }]))).toEqual(list);
  });
});

describe('what can be made for an imported league', () => {
  const state = importedLeague();
  const { working, ctx } = at(state);

  it('is nothing for a design that was not imported', () => {
    expect(planClubs(ctx, state, world, working, 'd9')).toBeNull();
    const byHand = projectOf([['league', 'UEFA/SCOT']], base);
    const hand = at(byHand);
    expect(planClubs(hand.ctx, byHand, world, hand.working, 'd1')).toBeNull();
    expect(makeClubs(hand.ctx, byHand, world, hand.working, 'd1')).toEqual({ ok: false, why: 'This competition was not imported from the world database, so there are no clubs to make for it.' });
  });

  it('lists the clubs that are not in the game from the top of the table down, laid over the clubs of the like league', () => {
    const plan = planClubs(ctx, state, world, working, 'd1')!;
    // Egypt is made like Saudi Arabia, so its league is made like the Saudi league, and its clubs like that league's clubs.
    expect(plan).toMatchObject({
      design: 'd1', leagueId: 1336, likeLeague: { id: 350, name: leagueName(ctx, 350) }, order: 'the table of 2026/27 after 3 games', lastSeason: '2025/26', made: [], toReview: 0,
    });
    const saudi = saudiClubs(ctx);
    expect(saudi).toHaveLength(18);
    expect(plan.choices.map((c) => c.id)).toEqual(saudi);
    expect(plan.choices[0]).toEqual({ id: saudi[0], name: teamName(ctx, saudi[0]!), overall: ctx.teams.get(saudi[0]!)!.overall });
    // Four clubs over eighteen: the top on the strongest, the bottom on the weakest, the others evenly between.
    expect(plan.toMake).toEqual([
      { id: 'test:n2', name: 'Delta Stars', place: 1, like: saudi[0], listed: 16, colors: false, founded: true },
      { id: 'test:n1', name: 'Nile City', place: 2, like: saudi[6], listed: 25, colors: true, founded: true },
      { id: 'test:n4', name: 'Delta Port', place: 3, like: saudi[11], listed: 20, colors: true, founded: false },
      { id: 'test:n3', name: 'Canal Bank of Sinai', place: 4, like: saudi[17], listed: 0, colors: false, founded: false },
    ]);
  });

  it('a club somebody still has to look at is counted, and can be made once it is said that it is not in the game', () => {
    const review = said('n4', { status: 'review', teamId: null, score: 0.6, why: 'the name looks alike' });
    const waiting = planClubs(ctx, state, review, working, 'd1')!;
    expect(waiting.toReview).toBe(1);
    // The others keep their places in the table: it is still a league of four.
    expect(waiting.toMake.map((r) => `${r.name} ${r.place}`)).toEqual(['Delta Stars 1', 'Nile City 2', 'Canal Bank of Sinai 4']);
    const rejected = planClubs(ctx, state, said('n4', { status: 'rejected', teamId: null, score: null, why: null }), working, 'd1')!;
    expect([rejected.toReview, rejected.toMake.length]).toEqual([0, 4]);
    // A club that is in the game is not made.
    const inGame = planClubs(ctx, state, said('n4', { status: 'confirmed', teamId: 605, score: null, why: null }), working, 'd1')!;
    expect([inGame.toReview, inGame.toMake.map((r) => r.id)]).toEqual([0, ['test:n2', 'test:n1', 'test:n3']]);
    // Nobody has looked at all (a world database no matcher has run on).
    const unseen = planClubs(ctx, state, said('n4', null), working, 'd1')!;
    expect([unseen.toReview, unseen.toMake.length]).toEqual([1, 3]);
  });

  it("without a table the order is the source's list", () => {
    const noTable: WorldData = {
      ...world,
      competitions: world.competitions.map((c) => ({ ...c, seasons: c.seasons.map((s) => (s.season === 2026 ? { ...s, tables: [] } : s)) })),
    };
    const plan = planClubs(ctx, state, noTable, working, 'd1')!;
    expect(plan.order).toBe('the order the source lists them in for 2026/27');
    // A season that ended in two tables, with no table of all its clubs before them, has no one order of places: nothing is read from it.
    const split: WorldData = {
      ...world,
      competitions: world.competitions.map((c) => ({
        ...c, seasons: c.seasons.map((s) => (s.season === 2025 ? { ...s, tables: [{ stage: 'Top', rows: s.tables[0]!.rows.slice(0, 2) }, { stage: 'Bottom', rows: s.tables[0]!.rows.slice(2) }] } : s)),
      })),
    };
    expect(planClubs(ctx, state, split, working, 'd1')!.lastSeason).toBeNull();
    const fromSplit = makeClubs(ctx, state, split, working, 'd1');
    expect(fromSplit.ok && clubsOf(fromSplit.state).map((c) => [c.spec.lastPosition, c.spec.champion])).toEqual(Array.from({ length: 4 }, () => [undefined, undefined]));
    expect(plan.toMake.map((r) => `${r.name} ${r.place}`)).toEqual(['Nile City 1', 'Delta Stars 2', 'Canal Bank of Sinai 3', 'Delta Port 4']);
  });
});

describe('making clubs', () => {
  const start = importedLeague();

  it('needs the squad tables, and says so', () => {
    const state = importedLeague(world, small);
    const done = make(state, { ws: small });
    expect(done).toEqual({
      ok: false,
      why: 'A club has rows in the squad tables, and teamstadiumlinks.txt, teamkits.txt, formations.txt, default_mentalities.txt, default_teamsheets.txt, defaultteamdata.txt, '
        + 'teamplayerlinks.txt, players.txt, playernames.txt are not read yet.',
    });
  });

  it('makes every club with ids nothing uses, from the top of the table down', () => {
    const done = make(start);
    expect(done).toMatchObject({ ok: true, made: 4, failed: [] });
    const state = made(start);
    const { ctx } = at(start);
    const saudi = saudiClubs(ctx);
    const clubs = clubsOf(state);
    expect(clubs.map((c) => c.source)).toEqual(['test:n2', 'test:n1', 'test:n4', 'test:n3']);
    expect(clubs.map((c) => { const { squad: _squad, rival: _rival, ...spec } = c.spec; return spec; })).toEqual([
      // Third last season. No colours in the source: the like-club's stay.
      { teamId: 20000, like: saudi[0], name: 'Delta Stars', leagueId: 1336, tablePosition: 1, lastPosition: 3, founded: 1950 },
      // Last season's champions.
      { teamId: 20001, like: saudi[6], name: 'Nile City', leagueId: 1336, tablePosition: 2, lastPosition: 1, champion: true, colors: ['#cc0000', '#ffffff'], founded: 1931 },
      // Came up: the source has no place for it last season.
      { teamId: 20002, like: saudi[11], name: 'Delta Port', leagueId: 1336, tablePosition: 3, colors: ['#0044aa'] },
      { teamId: 20003, like: saudi[17], name: 'Canal Bank of Sinai', leagueId: 1336, tablePosition: 4, lastPosition: 2 },
    ]);
    // Their names in the game: three letters of the source's, else of the name, and no two clubs of the league share them.
    expect(clubs.map((c) => c.names)).toEqual([
      { full: 'Delta Stars', abbr15: 'Delta Stars', abbr10: 'Delta', abbr3: 'DEL' },
      { full: 'Nile City', abbr15: 'Nile City', abbr10: 'Nile City', abbr3: 'NCY' },
      { full: 'Delta Port', abbr15: 'Delta Port', abbr10: 'Delta Port', abbr3: 'DET' },
      { full: 'Canal Bank of Sinai', abbr15: 'Canal Bank of Sinai', abbr10: 'Canal Bank', abbr3: 'CAN' },
    ]);
    // Player ids from 88151, one after another through all four squads.
    const players = clubs.flatMap((c) => c.spec.squad.map((p) => p.playerId));
    expect(players).toEqual(players.map((_, i) => 88151 + i));
    // Everybody of a squad list is in under his own name; where a list has nobody, and up to 27 players, a filler (Samer, 10 Dec 2026).
    expect(clubs.map((c) => c.spec.squad.filter((p) => p.name !== undefined && !p.filler).length)).toEqual([16, 25, 20, 0]);
    expect(clubs.map((c) => c.spec.squad.filter((p) => p.filler).length)).toEqual([11, 2, 7, 27]);
    expect(clubs[3]!.notes).toEqual([
      'No squad list: all 27 players are fillers, made-up players.',
      "The source gives no colours and no founding year for it: they are the like-club's.",
    ]);
    // They are no longer left out, and each took the place it finished in last season.
    expect(design(state).imported!.flagged).toEqual([]);
    expect(lastSeason(start)).toEqual([-1, -1, -1, -1]);
    expect(lastSeason(state)).toEqual([20001, 20003, 20000, -1]);
    // Nothing else of the design changed.
    const { clubs: _clubs, imported: _imported, options: _options, ...rest } = design(state);
    const { imported: _was, options: _wasOptions, ...before } = design(start);
    expect(rest).toEqual(before);
  });

  it("gives a club the rival that is made like its like-club's rival", () => {
    const rivalOf = rivals();
    const clubs = clubsOf(made(start));
    const madeLike = new Map<number, number>();
    for (const c of clubs) if (!madeLike.has(c.spec.like)) madeLike.set(c.spec.like, c.spec.teamId);
    // A club with no such partner has no rival of its own: the like-club's stays, a club of the league it was made like.
    expect(clubs.map((c) => c.spec.rival)).toEqual(clubs.map((c) => madeLike.get(rivalOf.get(c.spec.like)!)));
    expect(clubs.filter((c) => c.spec.rival !== undefined).length).toBeGreaterThan(0);
    expect(clubs.every((c) => c.spec.rival !== c.spec.teamId)).toBe(true);

    // Picked by hand: two clubs made like a club and its rival are each other's rival where teams.txt says so.
    const a = 605;
    const b = rivalOf.get(a)!;
    const picked = clubsOf(made(start, { likes: new Map([['test:n2', a], ['test:n1', b]]) }));
    expect(picked.slice(0, 2).map((c) => [c.spec.like, c.spec.teamId])).toEqual([[a, 20000], [b, 20001]]);
    expect(picked[0]!.spec.rival).toBe(20001);
    expect(picked[1]!.spec.rival).toBe(rivalOf.get(b) === a ? 20000 : madeLike.get(rivalOf.get(b)!));
  });

  it('makes one club at a time, and the next ones take the next ids', () => {
    const one = make(start, { only: ['n3'] });
    expect(one).toMatchObject({ ok: true, made: 1, failed: [] });
    const first = made(start, { only: ['n3'] });
    // Its place in the table is its own, whenever it is made.
    expect(clubsOf(first).map((c) => [c.source, c.spec.teamId, c.spec.tablePosition])).toEqual([['test:n3', 20000, 4]]);
    expect(design(first).imported!.flagged.map((f) => f.id)).toEqual(['test:n1', 'test:n2', 'test:n4']);
    expect(lastSeason(first)).toEqual([-1, 20000, -1, -1]);

    const all = made(first);
    expect(clubsOf(all).map((c) => [c.source, c.spec.teamId, c.spec.tablePosition])).toEqual([
      ['test:n3', 20000, 4], ['test:n2', 20001, 1], ['test:n1', 20002, 2], ['test:n4', 20003, 3],
    ]);
    // No player id twice, and none of the first club's.
    const players = clubsOf(all).flatMap((c) => c.spec.squad.map((p) => p.playerId));
    expect(new Set(players).size).toBe(players.length);
    expect(players).toEqual(players.map((_, i) => 88151 + i));
    expect(new Set(clubsOf(all).map((c) => c.names.abbr3)).size).toBe(4);
    expect(lastSeason(all)).toEqual([20002, 20000, 20001, -1]);
    // Everything is made: there is nothing left to do.
    expect(make(all)).toEqual({ ok: false, why: 'There is no club to make.' });
    expect(planClubs(at(all).ctx, all, world, at(all).working, 'd1')!.toMake).toEqual([]);
  });

  it('names a club that cannot be made, and makes the others', () => {
    // Team 111 has no players, so there is no squad to make a club like.
    const why = 'club 111 has no players in teamplayerlinks.txt, so there is no squad to make Nile City like';
    const done = make(start, { likes: new Map([['test:n1', 111]]) });
    expect(done).toMatchObject({ ok: true, made: 3, failed: [{ name: 'Nile City', why }] });
    // The ids go to the clubs that are made: no gap for the one that is not.
    expect(clubsOf((done as Extract<MakeResult, { ok: true }>).state).map((c) => [c.source, c.spec.teamId])).toEqual([['test:n2', 20000], ['test:n4', 20001], ['test:n3', 20002]]);
    expect(design((done as Extract<MakeResult, { ok: true }>).state).imported!.flagged).toEqual([{ id: 'test:n1', name: 'Nile City', why: 'missing' }]);
    expect(make(start, { likes: new Map([['test:n1', 111]]), only: ['n1'] })).toEqual({ ok: false, why: `Nile City: ${why}` });
  });

  it('a club that is made stays made, and the import counts it as in its league', () => {
    const state = made(start);
    const { ctx } = at(state);
    const plan = planImport(ctx, state, world, NILE)!;
    // Nothing to bring up to date: the design already has what the import would read today.
    expect(plan.existing).toEqual({ id: 'd1', name: 'Nile league', was: 0, changed: false, changes: [] });
    expect(plan.draft).toMatchObject({ clubs: [], made: 4, flagged: [], lastSeason: { season: '2025/26', places: [20001, 20003, 20000, -1] } });
    // Somebody says afterwards that one of them is a club of the game: it stays the club that was made, until it is taken out by hand.
    const later = planImport(ctx, state, said('n1', { status: 'confirmed', teamId: 605, score: null, why: null }), NILE)!;
    expect(later.draft).toMatchObject({ clubs: [], made: 4, flagged: [] });
    expect(later.existing!.changed).toBe(false);
  });
});

describe('last season of a season that was split', () => {
  const start = importedLeague();
  const split = splitWorld();
  const GROUPS = '2025/26 ended in 2 groups, so its final order is read group after group: Championship play-offs, then Relegation play-offs.';
  /** What a made club says about last season: its place, and whether it was the champion. */
  const last = (state: ProjectState): [string, number | undefined, boolean | undefined][] => clubsOf(state).map((c) => [c.source, c.spec.lastPosition, c.spec.champion]);
  /** The same clubs without what they say about last season. */
  const rest = (state: ProjectState): unknown[] => clubsOf(state).map((c) => { const { lastPosition: _place, champion: _champion, ...spec } = c.spec; return { ...c, spec }; });
  /** The import's plan for the league as the Import screen makes it, and the project after "Bring it up to date". */
  const upToDate = (state: ProjectState, data: WorldData): ProjectState => applyImport(state, data, planImport(at(state).ctx, state, data, NILE)!)!.state;

  it('is read group after group: the championship group first, then the relegation group', () => {
    const state = importedLeague(split);
    const { working, ctx } = at(state);
    const plan = planClubs(ctx, state, split, working, 'd1')!;
    expect(plan).toMatchObject({ lastSeason: '2025/26', lastGroups: 'Championship play-offs, then Relegation play-offs' });
    expect(planClubs(at(start).ctx, start, world, at(start).working, 'd1')!.lastGroups).toBe('');
    const draft = planImport(ctx, state, split, NILE)!.draft!;
    expect(draft.lastSeason).toEqual({ season: '2025/26', places: [-1, -1, -1, -1] });
    expect(draft.notes).toContain(GROUPS);

    // n3 won the championship group, n1 was second in it; n4 and n2 were first and second of the relegation group.
    const done = made(state, { data: split });
    expect(last(done)).toEqual([['test:n2', 4, undefined], ['test:n1', 2, undefined], ['test:n4', 3, undefined], ['test:n3', 1, true]]);
    expect(lastSeason(done)).toEqual([20003, 20001, 20002, 20000]);
    // The tables have it: last season's place and the champion.
    const links = at(done).working.db.tables.get('leagueteamlinks')!;
    const cells = ['teamid', 'previousyeartableposition', 'champion'].map((c) => columnIndex(links, c));
    expect(links.rows.filter((r) => /^2000[0-3]$/.test(r[cells[0]!]!)).map((r) => cells.map((c) => r[c]).join(' '))).toEqual(['20000 4 0', '20001 2 0', '20002 3 0', '20003 1 1']);
    // The import has nothing to bring up to date.
    expect(planImport(at(done).ctx, done, split, NILE)!.existing).toMatchObject({ changed: false, changes: [] });
  });

  it('clubs that are made already get their places when the league is brought up to date', () => {
    // Made while the source had another order of last season: n1, n3, n2, then a club that went down.
    const before = made(start);
    expect(last(before)).toEqual([['test:n2', 3, undefined], ['test:n1', 1, true], ['test:n4', undefined, undefined], ['test:n3', 2, undefined]]);
    const { ctx } = at(before);
    const plan = planImport(ctx, before, split, NILE)!;
    expect(plan.existing).toEqual({
      id: 'd1', name: 'Nile league', was: 0, changed: true,
      changes: [
        'Last season (2025/26): its first 4 places are Canal Bank of Sinai, Nile City, Delta Port, Delta Stars.',
        '4 clubs that CompForge makes have another place of last season in the file than in your project.',
        GROUPS,
      ],
    });
    expect(plan.draft!.madeLast).toEqual([{ club: 'test:n2', place: 4 }, { club: 'test:n1', place: 2 }, { club: 'test:n4', place: 3 }, { club: 'test:n3', place: 1 }]);

    const after = upToDate(before, split);
    expect(last(after)).toEqual([['test:n2', 4, undefined], ['test:n1', 2, undefined], ['test:n4', 3, undefined], ['test:n3', 1, true]]);
    expect(lastSeason(after)).toEqual([20003, 20001, 20002, 20000]);
    // Nothing else of a made club changed: its ids, its players, its names, its rival.
    expect(rest(after)).toEqual(rest(before));
    // It is as if the clubs were made today, and there is nothing left to bring up to date.
    expect(clubsOf(after)).toEqual(clubsOf(made(importedLeague(split), { data: split })));
    expect(planImport(at(after).ctx, after, split, NILE)!.existing).toMatchObject({ changed: false, changes: [] });
    expect(at(after).working.counts.errors).toBe(0);
  });

  it('a season that gave no order when the clubs were made', () => {
    // Two groups and no table of the whole season: nothing was read, and the clubs kept the like-clubs' places.
    const twoTables: WorldData = {
      ...split,
      competitions: split.competitions.map((c) => ({ ...c, seasons: c.seasons.map((s) => (s.season === 2025 ? { ...s, tables: s.tables.filter((t) => t.stage !== 'Regular season') } : s)) })),
    };
    const state = importedLeague(twoTables);
    const before = made(state, { data: twoTables });
    expect(last(before).map(([, place, champion]) => [place, champion])).toEqual(Array.from({ length: 4 }, () => [undefined, undefined]));
    expect(lastSeason(before)).toEqual([-1, -1, -1, -1]);
    expect(planImport(at(before).ctx, before, twoTables, NILE)!.existing).toMatchObject({ changed: false });

    // The same season with its regular season: now there is an order, and the clubs get it.
    expect(planImport(at(before).ctx, before, split, NILE)!.existing!.changes).toEqual([
      'Last season (2025/26): its first 4 places are Canal Bank of Sinai, Nile City, Delta Port, Delta Stars.',
      '4 clubs that CompForge makes have another place of last season in the file than in your project.',
      GROUPS,
    ]);
    const after = upToDate(before, split);
    expect(last(after)).toEqual([['test:n2', 4, undefined], ['test:n1', 2, undefined], ['test:n4', 3, undefined], ['test:n3', 1, true]]);
    expect(design(after).imported!.lastSeason).toBe('2025/26');

    // And back: a file with no order to read takes the places away again, and the like-clubs' stay.
    const gone = planImport(at(after).ctx, after, twoTables, NILE)!;
    expect(gone.existing!.changes).toEqual([
      'The file has no final order of last season to read today, so the places kept from last season start empty.',
      '4 clubs that CompForge makes have another place of last season in the file than in your project.',
    ]);
    const back = upToDate(after, twoTables);
    expect(clubsOf(back)).toEqual(clubsOf(before));
    expect(lastSeason(back)).toEqual([-1, -1, -1, -1]);
  });

  it('a made club the world database does not have any more is left as it is', () => {
    const before = made(start);
    const without: WorldData = { ...split, clubs: split.clubs.filter((c) => c.id !== 'test:n3') };
    const plan = planImport(at(before).ctx, before, without, NILE)!;
    expect(plan.draft!.madeLast.map((m) => m.club)).toEqual(['test:n2', 'test:n1', 'test:n4']);
    const after = applyImport(before, without, plan)!.state;
    expect(last(after)).toEqual([['test:n2', 4, undefined], ['test:n1', 2, undefined], ['test:n4', 3, undefined], ['test:n3', 2, undefined]]);
  });

  it('a place of last season is put on a made club the way it is made with one', () => {
    const [club] = clubsOf(made(start));
    expect(hasLastPlace(club!, 3)).toBe(true);
    expect(hasLastPlace(club!, null)).toBe(false);
    const first = withLastPlace(club!, 1);
    expect([first.spec.lastPosition, first.spec.champion]).toEqual([1, true]);
    expect(hasLastPlace(first, 1)).toBe(true);
    // A place that is not the first is no champion's, and no place at all leaves both out.
    expect(withLastPlace(first, 2).spec).toEqual({ ...club!.spec, lastPosition: 2 });
    const none = withLastPlace(first, null).spec;
    expect('lastPosition' in none || 'champion' in none).toBe(false);
    expect(hasLastPlace(withLastPlace(first, null), null)).toBe(true);
    // The keys come in the order a club is made with.
    expect(Object.keys(first.spec)).toEqual(['teamId', 'like', 'name', 'leagueId', 'tablePosition', 'lastPosition', 'champion', ...Object.keys(club!.spec).filter((k) => !['teamId', 'like', 'name', 'leagueId', 'tablePosition', 'lastPosition', 'champion'].includes(k))]);
    expect(withLastPlace(club!, 3)).toEqual(club);
  });
});

describe('the rival of a made club', () => {
  const start = importedLeague();
  const state = made(start);
  const { ctx, working } = at(state);
  const rivalOf = rivals();
  /** source -> [the rival that was picked, the rival that is written]. */
  const rivalsIn = (s: ProjectState): Record<string, [number | undefined, number | undefined]> =>
    Object.fromEntries(clubsOf(s).map((c) => [c.source.slice(5), [c.rival, c.spec.rival]]));
  const rows = (s: ProjectState) => planClubs(at(s).ctx, s, world, at(s).working, 'd1')!.made;
  const byRule = rivalsIn(state);

  it('is picked among the clubs of its league', () => {
    const plan = planClubs(ctx, state, world, working, 'd1')!;
    expect(plan.rivalChoices).toEqual([
      { id: 20003, name: 'Canal Bank of Sinai' }, { id: 20002, name: 'Delta Port' }, { id: 20000, name: 'Delta Stars' }, { id: 20001, name: 'Nile City' },
    ]);
    // Nobody has picked: each has what the rule gives it, and says who says so.
    expect(Object.values(byRule).every(([pick]) => pick === undefined)).toBe(true);
    for (const row of plan.made) {
      const club = clubsOf(state).find((c) => c.source === row.source)!;
      const likes = rivalOf.get(club.spec.like)!;
      if (club.spec.rival !== undefined) {
        // The made club that is made like the like-club's rival.
        expect(row.rival).toEqual({ id: club.spec.rival, name: clubsOf(state).find((c) => c.spec.teamId === club.spec.rival)!.names.full, picked: false });
        expect(row.unpicked).toEqual({ id: club.spec.rival, name: row.rival!.name, by: 'like' });
      } else {
        // Nothing of its own league: the like-club's own rival stays, a club of the like league.
        expect(row.rival).toEqual({ id: likes, name: teamName(ctx, likes), picked: false });
        expect(row.unpicked).toEqual({ id: likes, name: teamName(ctx, likes), by: 'like-club' });
      }
    }
    expect(plan.made.map((r) => r.lastPlace)).toEqual([3, 1, null, 2]);
  });

  it('a pick is written, and the club that was picked has the club that picked it', () => {
    // Nile City (20001) against Delta Port (20002).
    const picked = setRival(ctx, state, 'd1', 'test:n1', 20002);
    expect(rivalsIn(picked).n1).toEqual([20002, 20002]);
    // Delta Port has no pick of its own: a rivalry goes both ways until somebody says otherwise.
    expect(rivalsIn(picked).n4).toEqual([undefined, 20001]);
    expect(rivalsIn(picked).n2).toEqual(byRule.n2);
    expect(rivalsIn(picked).n3).toEqual(byRule.n3);
    const [, nile, port] = rows(picked);
    expect(nile!.rival).toEqual({ id: 20002, name: 'Delta Port', picked: true });
    expect(nile!.unpicked).toEqual(rows(state)[1]!.unpicked);
    expect(port!.rival).toEqual({ id: 20001, name: 'Nile City', picked: false });
    expect(port!.unpicked).toEqual({ id: 20001, name: 'Nile City', by: 'named' });
    // Nothing else of a club changed.
    const same = (c: MadeClub): unknown => { const { rival: _pick, ...rest } = c; const { rival: _rival, ...spec } = c.spec; return { ...rest, spec }; };
    expect(clubsOf(picked).map(same)).toEqual(clubsOf(state).map(same));

    // The tables have it.
    const teams = at(picked).working.db.tables.get('teams')!;
    const [id, rival] = [columnIndex(teams, 'teamid'), columnIndex(teams, 'rivalteam')];
    const written = new Map(teams.rows.map((r) => [toInt(r[id]), toInt(r[rival])]));
    expect([written.get(20001), written.get(20002)]).toEqual([20002, 20001]);
    for (const club of clubsOf(picked)) expect(written.get(club.spec.teamId)).toBe(club.spec.rival ?? rivalOf.get(club.spec.like));
    expect(at(picked).working.counts.errors).toBe(0);

    // Delta Port picks for itself: its own pick wins, and Nile City keeps the one that was picked for it.
    const both = setRival(at(picked).ctx, picked, 'd1', 'test:n4', 20003);
    expect(rivalsIn(both).n4).toEqual([20003, 20003]);
    expect(rivalsIn(both).n1).toEqual([20002, 20002]);
    expect(rivalsIn(both).n3).toEqual([undefined, 20002]);

    // Two clubs pick the same one: it has the first of them.
    const two = setRival(at(picked).ctx, picked, 'd1', 'test:n2', 20002);
    expect(rivalsIn(two).n4).toEqual([undefined, 20000]);

    // The pick is taken back: everything is as the rule has it again.
    const back = setRival(at(picked).ctx, picked, 'd1', 'test:n1', null);
    expect(back).toEqual(state);
  });

  it('a club of the game can be picked; the club itself and a club that is not there cannot', () => {
    const game = setRival(ctx, state, 'd1', 'test:n1', 605);
    expect(rivalsIn(game).n1).toEqual([605, 605]);
    expect(rows(game)[1]!.rival).toEqual({ id: 605, name: teamName(ctx, 605), picked: true });
    expect(setRival(ctx, state, 'd1', 'test:n1', 20001)).toEqual(state);
    expect(setRival(ctx, state, 'd1', 'test:n1', 999_999)).toEqual(state);
    // A club that is not made, or a design that is not there: nothing changes.
    expect(design(setRival(ctx, state, 'd1', 'test:nobody', 20002))).toBe(design(state));
    expect(setRival(ctx, state, 'd9', 'test:n1', 20002)).toEqual(state);
  });

  it('a pick stays when clubs are made, taken out or brought up to date, until the club it names is taken out', () => {
    // One club is made and picks a club of the game; the others are made afterwards.
    const one = made(start, { only: ['n1'] });
    const picked = setRival(at(one).ctx, one, 'd1', 'test:n1', 605);
    const all = made(picked);
    expect(rivalsIn(all).n1).toEqual([605, 605]);

    const pair = setRival(ctx, state, 'd1', 'test:n1', 20002);
    // Another club is taken out: the pick stays.
    const less = unmakeClubs(at(pair).ctx, pair, 'd1', new Set(['test:n3']));
    expect(rivalsIn(less).n1).toEqual([20002, 20002]);
    expect(rivalsIn(less).n4).toEqual([undefined, 20001]);
    // The league is brought up to date: the pick stays.
    const split = splitWorld();
    const fresh = applyImport(pair, split, planImport(at(pair).ctx, pair, split, NILE)!)!.state;
    expect(rivalsIn(fresh).n1).toEqual([20002, 20002]);
    expect(rivalsIn(fresh).n4).toEqual([undefined, 20001]);
    // The club it names is taken out: it is no pick any more, and the rule gives Nile City its rival.
    const gone = unmakeClubs(at(pair).ctx, pair, 'd1', new Set(['test:n4']));
    expect(rivalsIn(gone).n1![0]).toBeUndefined();
    expect(rivalsIn(gone).n1![1]).not.toBe(20002);
    expect(clubsOf(gone).some((c) => c.rival === 20002 || c.spec.rival === 20002)).toBe(false);
    expect(gone).toEqual(unmakeClubs(ctx, state, 'd1', new Set(['test:n4'])));
  });

  it('is kept in a saved project', () => {
    const picked = setRival(ctx, state, 'd1', 'test:n1', 20002);
    expect(parseProjectState(JSON.parse(JSON.stringify(picked)))).toEqual(picked);
    // What is not a team id is no pick, and neither is the club itself.
    const read = (rival: unknown): number | undefined => {
      const raw = JSON.parse(JSON.stringify(picked)) as { designs: { clubs: { rival?: unknown }[] }[] };
      raw.designs[0]!.clubs[1]!.rival = rival;
      return parseProjectState(raw).designs[0]!.clubs![1]!.rival;
    };
    expect([read(20003), read('20003'), read(2.5), read(0), read(20001), read(null)]).toEqual([20003, undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('a made club that takes the place of a club that has left the league', () => {
  // 2025/26 ended Nile City, Canal Bank of Sinai, Delta Stars, Oasis Rovers. Oasis Rovers (n5) went
  // down, and Delta Port (n4) is new: the source has no place of last season for it.
  const start = importedLeague();
  const state = made(start);
  const { ctx, working } = at(state);
  const OASIS = { id: 'test:n5', name: 'Oasis Rovers', place: 4 };
  const club = (s: ProjectState, id: string): MadeClub => clubsOf(s).find((c) => c.source === `test:${id}`)!;
  const rows = (s: ProjectState, data: WorldData = world) => planClubs(at(s).ctx, s, data, at(s).working, 'd1')!;
  const pick = (s: ProjectState, id: string, from: string | null, data: WorldData = world): ProjectState =>
    setLastAs(at(s).ctx, s, data, 'd1', `test:${id}`, from === null ? null : `test:${from}`);

  it('says whose place can be taken, and which clubs have none of their own', () => {
    const plan = planClubs(ctx, state, world, working, 'd1')!;
    expect(plan.lastFree).toEqual([{ ...OASIS, takenBy: null }]);
    expect(plan.made.map((r) => [r.source.slice(5), r.lastPlace, r.lastInFile, r.lastOwn, r.lastFrom])).toEqual([
      ['n2', 3, 3, true, null], ['n1', 1, 1, true, null], ['n4', null, null, false, null], ['n3', 2, 2, true, null],
    ]);
    expect(lastSeason(state)).toEqual([20001, 20003, 20000, -1]);
  });

  it('a pick gives the club that place, and the kept place when it is one', () => {
    const picked = pick(state, 'n4', 'n5');
    expect(club(picked, 'n4').lastAs).toBe('test:n5');
    expect([club(picked, 'n4').spec.lastPosition, club(picked, 'n4').spec.champion]).toEqual([4, undefined]);
    expect(lastSeason(picked)).toEqual([20001, 20003, 20000, 20002]);
    // Nothing else changed: the other clubs are the same objects, and the club itself but for its place.
    for (const id of ['n1', 'n2', 'n3']) expect(club(picked, id)).toBe(club(state, id));
    const { lastAs: _from, ...rest } = club(picked, 'n4');
    expect({ ...rest, spec: (({ lastPosition: _place, ...spec }) => spec)(rest.spec) }).toEqual(club(state, 'n4'));
    expect(Object.keys(club(picked, 'n4'))).toEqual(['source', 'spec', 'lastAs', 'rating', 'names', 'notes']);

    const plan = rows(picked);
    expect(plan.made[2]).toMatchObject({ source: 'test:n4', lastPlace: 4, lastInFile: 4, lastOwn: false, lastFrom: OASIS });
    expect(plan.lastFree).toEqual([{ ...OASIS, takenBy: 'test:n4' }]);

    // The tables have it: last season's place, and the place the league keeps.
    const { working: built, ctx: now } = at(picked);
    const links = built.db.tables.get('leagueteamlinks')!;
    const cells = ['teamid', 'previousyeartableposition', 'champion'].map((c) => columnIndex(links, c));
    expect(links.rows.filter((r) => r[cells[0]!] === '20002').map((r) => cells.map((c) => r[c]).join(' '))).toEqual(['20002 4 0']);
    const comp = resolvePath(built.model, 'CAF/EGYP/C1336')!;
    expect(built.model.rows.initteams.filter((r) => r[0] === String(comp)).map((r) => r[2])).toEqual(['20001', '20003', '20000', '20002']);
    expect(built.counts.errors).toBe(0);
    // It is what the import reads today: there is nothing to bring up to date.
    const plan2 = planImport(now, picked, world, NILE)!;
    expect(plan2.draft!.lastSeason.places).toEqual([20001, 20003, 20000, 20002]);
    expect(plan2.draft!.madeLast.find((m) => m.club === 'test:n4')).toEqual({ club: 'test:n4', place: 4 });
    expect(plan2.existing).toMatchObject({ changed: false, changes: [] });

    // Taken back: everything is as it was.
    expect(pick(picked, 'n4', null)).toEqual(state);
  });

  it('only a club that has no place of its own can take one, and only the place of a club that has left', () => {
    // Nile City has its own place.
    expect(design(pick(state, 'n1', 'n5'))).toBe(design(state));
    // Delta Stars is still in the league; a club that is not in last season's order; the club itself.
    expect(design(pick(state, 'n4', 'n2'))).toBe(design(state));
    expect(design(pick(state, 'n4', 'nobody'))).toBe(design(state));
    expect(design(pick(state, 'n4', 'n4'))).toBe(design(state));
    // Nothing to take back, a club that is not made, a design that is not there.
    expect(design(pick(state, 'n4', null))).toBe(design(state));
    expect(design(pick(state, 'nobody', 'n5'))).toBe(design(state));
    expect(setLastAs(ctx, state, world, 'd9', 'test:n4', 'test:n5')).toEqual(state);

    // A club that has left the league and is in the game keeps its place: it is not to be taken.
    const inGame = said('n5', { status: 'confirmed', teamId: 605, score: null, why: null });
    expect(rows(state, inGame).lastFree).toEqual([]);
    expect(design(pick(state, 'n4', 'n5', inGame))).toBe(design(state));
    expect(planImport(ctx, state, inGame, NILE)!.draft!.lastSeason.places).toEqual([20001, 20003, 20000, 605]);
  });

  it('one place goes to one club: the first that took it', () => {
    // A 2025/26 without Canal Bank of Sinai: two made clubs have no place of their own.
    const two: WorldData = {
      ...world,
      competitions: world.competitions.map((c) => ({
        ...c,
        seasons: c.seasons.map((s) => (s.season !== 2025 ? s : {
          ...s, clubs: s.clubs.filter((id) => id !== 'test:n3'),
          tables: s.tables.map((t) => ({ ...t, rows: t.rows.filter((r) => r.clubId !== 'test:n3').map((r, i) => ({ ...r, position: i + 1 })) })),
        })),
      })),
    };
    const before = made(importedLeague(two), { data: two });
    expect(rows(before, two).lastFree).toEqual([{ id: 'test:n5', name: 'Oasis Rovers', place: 3, takenBy: null }]);
    const first = pick(before, 'n3', 'n5', two);
    expect(club(first, 'n3').spec.lastPosition).toBe(3);
    // Delta Port asks for the same place: it is taken.
    expect(design(pick(first, 'n4', 'n5', two))).toBe(design(first));
    // A project file that names it for both: the club that was made first has it.
    const both = updateDesign(first, 'd1', (d) => ({ ...d, clubs: d.clubs!.map((c) => (c.source === 'test:n4' ? { ...c, lastAs: 'test:n5' } : c)) }));
    const of = lastOfMade(at(both).ctx, two, two.competitions[0]!, clubsOf(both));
    expect([...of.from.keys()]).toEqual(['test:n4']);
    expect(of.takers.get('test:n5')).toBe(20002);
    expect(of.free).toEqual([{ id: 'test:n5', name: 'Oasis Rovers', place: 3, takenBy: 'test:n4' }]);
  });

  it("the club's own place wins when the source has one", () => {
    // In the split 2025/26 Delta Port was in the league: third at the end.
    const split = splitWorld();
    const picked = pick(state, 'n4', 'n5');
    const plan = planImport(at(picked).ctx, picked, split, NILE)!;
    expect(plan.draft!.madeLast.find((m) => m.club === 'test:n4')!.place).toBe(3);
    const after = applyImport(picked, split, plan)!.state;
    expect(club(after, 'n4').spec.lastPosition).toBe(3);
    expect(lastSeason(after)).toEqual([20003, 20001, 20002, 20000]);
    expect(rows(after, split).made[2]).toMatchObject({ lastPlace: 3, lastInFile: 3, lastOwn: true, lastFrom: null });
    // What was picked is kept, and counts again when the source has no place for the club.
    expect(club(after, 'n4').lastAs).toBe('test:n5');
    expect(planImport(at(after).ctx, after, world, NILE)!.draft!.madeLast.find((m) => m.club === 'test:n4')!.place).toBe(4);
  });

  it('stays when the league is brought up to date and when another club is taken out, and goes with its club', () => {
    const picked = pick(state, 'n4', 'n5');
    const fresh = applyImport(picked, world, planImport(at(picked).ctx, picked, world, NILE)!)!.state;
    expect(clubsOf(fresh)).toEqual(clubsOf(picked));
    expect(lastSeason(fresh)).toEqual(lastSeason(picked));

    const less = unmakeClubs(at(picked).ctx, picked, 'd1', new Set(['test:n2']));
    expect(club(less, 'n4')).toMatchObject({ lastAs: 'test:n5', spec: { lastPosition: 4 } });
    expect(lastSeason(less)).toEqual([20001, 20003, -1, 20002]);
    // A rival that is picked afterwards leaves it alone.
    expect(club(setRival(at(picked).ctx, picked, 'd1', 'test:n4', 20001), 'n4')).toMatchObject({ rival: 20001, lastAs: 'test:n5' });
    expect(Object.keys(club(setRival(at(picked).ctx, picked, 'd1', 'test:n4', 20001), 'n4'))).toEqual(['source', 'spec', 'rival', 'lastAs', 'rating', 'names', 'notes']);

    const gone = unmakeClubs(at(picked).ctx, picked, 'd1', new Set(['test:n4']));
    expect(lastSeason(gone)).toEqual([20001, 20003, 20000, -1]);
    expect(rows(gone).lastFree).toEqual([{ ...OASIS, takenBy: null }]);
  });

  it('is kept in a saved project', () => {
    const picked = pick(state, 'n4', 'n5');
    expect(parseProjectState(JSON.parse(JSON.stringify(picked)))).toEqual(picked);
    // What is not the id of another club is no pick.
    const read = (lastAs: unknown): string | undefined => {
      const raw = JSON.parse(JSON.stringify(picked)) as { designs: { clubs: { lastAs?: unknown }[] }[] };
      raw.designs[0]!.clubs[2]!.lastAs = lastAs;
      return parseProjectState(raw).designs[0]!.clubs![2]!.lastAs;
    };
    expect([read('test:n5'), read(''), read(5), read(null), read('test:n4')]).toEqual(['test:n5', undefined, undefined, undefined, undefined]);
  });
});

describe('taking made clubs out again', () => {
  const start = importedLeague();
  const state = made(start);
  const { ctx } = at(state);

  it('one club: it is flagged again, its place of last season is empty, and nobody has it as a rival', () => {
    expect(clubsOf(state).filter((c) => c.spec.rival === 20000).length).toBeGreaterThan(0);
    const after = unmakeClubs(ctx, state, 'd1', new Set(['test:n2']));
    expect(clubsOf(after).map((c) => c.source)).toEqual(['test:n1', 'test:n4', 'test:n3']);
    expect(design(after).imported!.flagged).toEqual([{ id: 'test:n2', name: 'Delta Stars', why: 'missing' }]);
    expect(lastSeason(after)).toEqual([20001, 20003, -1, -1]);
    expect(clubsOf(after).some((c) => c.spec.rival === 20000)).toBe(false);
    // The others are as they were: their ids, their players, their names.
    const same = (c: MadeClub): unknown => { const { rival: _rival, ...spec } = c.spec; return { ...c, spec }; };
    expect(clubsOf(after).map(same)).toEqual(clubsOf(state).filter((c) => c.source !== 'test:n2').map(same));
    // It can be made again, and takes the id that is free again.
    const again = made(after);
    expect(clubsOf(again).map((c) => [c.source, c.spec.teamId])).toEqual([['test:n1', 20001], ['test:n4', 20002], ['test:n3', 20003], ['test:n2', 20000]]);
    expect(lastSeason(again)).toEqual([20001, 20003, 20000, -1]);
  });

  it('all of them: the design is as it was imported', () => {
    const after = unmakeClubs(ctx, state, 'd1');
    expect(design(after).clubs).toBeUndefined();
    expect(lastSeason(after)).toEqual([-1, -1, -1, -1]);
    const flags = (s: ProjectState): string[] => design(s).imported!.flagged.map((f) => `${f.id} ${f.name} ${f.why}`).sort();
    expect(flags(after)).toEqual(flags(start));
    const { imported: _a, ...rest } = design(after);
    const { imported: _b, ...before } = design(start);
    expect(rest).toEqual(before);
    expect(planImport(at(after).ctx, after, world, NILE)!.existing!.changed).toBe(false);
    // Nothing to take out: the design is left as it is.
    expect(design(unmakeClubs(ctx, after, 'd1'))).toBe(design(after));
    expect(design(unmakeClubs(ctx, state, 'd1', new Set(['test:nobody'])))).toBe(design(state));
  });
});

describe('a project that makes clubs', () => {
  const state = made(importedLeague());

  it('writes them into the tables, into the league of their design', () => {
    const { working } = at(state);
    expect(working.clubs).toEqual(clubsOf(state).map((c) => ({
      design: 'd1', source: c.source, teamId: c.spec.teamId, name: c.names.full, like: c.spec.like, players: c.spec.squad.length, leagueId: 1336, error: null, remodelled: [],
    })));
    expect(working.db.leagueSizes!.get(1336)).toBe(4);
    for (const id of [20000, 20001, 20002, 20003]) expect(working.db.teamIds!.has(id)).toBe(true);
    const links = working.db.tables.get('leagueteamlinks')!;
    const cells = ['teamid', 'leagueid', 'currenttableposition', 'champion'].map((c) => columnIndex(links, c));
    expect(links.rows.filter((r) => r[cells[1]!] === '1336').map((r) => cells.map((c) => r[c]).join(' '))).toEqual(['20000 1336 1 0', '20001 1336 2 1', '20002 1336 3 0', '20003 1336 4 0']);
    // Four places and four clubs: the validator has nothing against the league, and nothing against the tables.
    expect(working.counts.errors).toBe(0);
    expect(working.issues.filter((i) => /^(db|squad|league)\./.test(i.code))).toEqual([]);
    expect(working.files).not.toBeNull();
    expect(exportBlocker(working)).toBeNull();
    // Every table a club has rows in changed, and leagues.txt for the league itself.
    expect(working.tables.map((t) => t.name).sort()).toEqual([...CLUB_TABLES, 'leagues'].sort());
    expect(working.operations.map((o) => o.op)).toEqual(['addNation', 'addLeague', 'addCompetition', 'addClub', 'addClub', 'addClub', 'addClub']);
    // The tables that were loaded are as they were.
    expect(base.db.teamIds!.has(20000)).toBe(false);
    expect(base.db.tables.get('teams')!.rows.length).toBe(870);
    expect(working.db.tables.get('teams')!.rows.length).toBe(874);
  });

  it('shows them under their names, and lists the names to add in FET', () => {
    const { working, ctx } = at(state);
    expect([20000, 20001, 20002, 20003].map((id) => `${teamName(ctx, id)} ${teamCode(ctx, id)}`)).toEqual(['Delta Stars DEL', 'Nile City NCY', 'Delta Port DET', 'Canal Bank of Sinai CAN']);
    expect(working.nameOverrides.get('TeamName_Abbr10_20003')).toBe('Canal Bank');
    // Three names of the league, four of each club (CLAUDE.md section 4.9).
    expect(working.strings).toHaveLength(3 + 4 * 4);
    expect(working.strings).toEqual(expect.arrayContaining([
      ['TeamName_20000', 'Delta Stars'], ['TeamName_Abbr15_20000', 'Delta Stars'], ['TeamName_Abbr10_20000', 'Delta'], ['TeamName_Abbr3_20000', 'DEL'],
    ]));
    // The made clubs are in the league a screen reads, with their places.
    expect(ctx.links.get(1336)!.map((l) => l.teamId)).toEqual([20000, 20001, 20002, 20003]);
    expect(ctx.teams.get(20001)!.overall).toBe(ctx.teams.get(clubsOf(state)[1]!.spec.like)!.overall);
  });

  it('plays through the dry run with nothing found', () => {
    expect(exportDryRun(at(state).ctx)).toEqual({ problems: 0, warnings: 0, lines: [] });
  });

  it('writes the clubs once: a change that is not about a club reuses the tables', () => {
    const first = buildWorking(base, state);
    // Another name and another name in FET's table: the league's row changes, the clubs do not.
    const renamed = updateDesign(state, 'd1', (d) => ({ ...d, name: 'Egyptian League', league: { ...d.league, tableName: 'Egypt League (1)' } }));
    const second = buildWorking(base, renamed);
    expect(second.clubs).toEqual(first.clubs);
    for (const name of ['players', 'teamplayerlinks', 'teams', 'teamkits', 'leagueteamlinks']) expect(second.db.tables.get(name), name).toBe(first.db.tables.get(name));
    expect(second.db.tables.get('leagues')).not.toBe(first.db.tables.get('leagues'));
    expect(second.strings).toEqual(expect.arrayContaining([['LeagueName_1336', 'Egyptian League'], ['TeamName_20000', 'Delta Stars']]));
    // A club that is made like another club is written again.
    const other = updateDesign(state, 'd1', (d) => ({ ...d, clubs: d.clubs!.map((c, i) => (i === 3 ? { ...c, spec: { ...c.spec, tablePosition: 5 } } : c)) }));
    const third = buildWorking(base, other);
    expect(third.db.tables.get('leagueteamlinks')).not.toBe(first.db.tables.get('leagueteamlinks'));
    expect(third.clubs.map((c) => c.error)).toEqual([null, null, null, null]);
  });

  it('without the squad tables it says so club by club, and nothing is exported', () => {
    const { working } = at(state, small);
    expect(working.clubs.map((c) => c.error)).toEqual(Array.from({ length: 4 }, () => expect.stringMatching(/^a club has rows in 11 tables, and teamstadiumlinks\.txt, .*playernames\.txt are not loaded$/)));
    expect(working.operations.map((o) => o.op)).toEqual(['addNation', 'addLeague', 'addCompetition']);
    expect(exportBlocker(working)).toBe('4 clubs cannot be written into the database yet. Open their league on the Import screen to see why.');
    expect(planExport(small, state, working, WHEN)).toEqual({ ok: false, reason: exportBlocker(working) });
    const one = updateDesign(state, 'd1', (d) => ({ ...d, clubs: d.clubs!.slice(0, 1) }));
    expect(exportBlocker(at(one, small).working)).toBe('One club cannot be written into the database yet. Open its league on the Import screen to see why.');
  });

  it('a competition that cannot be built takes its clubs with it', () => {
    const lost = updateDesign(state, 'd1', (d) => ({ ...d, parent: 'CAF/NOPE' }));
    const { working } = at(lost);
    expect(working.designs[0]!.error).toBe('there is nothing at "CAF/NOPE" to put it under');
    expect(working.clubs.map((c) => [c.leagueId, c.error])).toEqual(Array.from({ length: 4 }, () => [null, 'its competition cannot be built yet, so there is no league to put it in']));
    expect(working.operations.map((o) => o.op)).toEqual(['addNation']);
    expect(working.db.teamIds!.has(20000)).toBe(false);
  });

  it('two clubs with one id: the second says so', () => {
    const twice = updateDesign(state, 'd1', (d) => ({ ...d, clubs: d.clubs!.map((c, i) => (i === 1 ? { ...c, spec: { ...c.spec, teamId: 20000 } } : c)) }));
    const { working } = at(twice);
    expect(working.clubs.map((c) => c.error)).toEqual([null, 'team 20000 is already in teams.txt (Delta Stars)', null, null]);
    expect(exportBlocker(working)).toBe('One club cannot be written into the database yet. Open its league on the Import screen to see why.');
  });
});

describe('a saved project with made clubs', () => {
  const state = made(importedLeague());

  it('reads back as it was written', () => {
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(madeClubsOf(state).map((c) => c.spec.teamId)).toEqual([20000, 20001, 20002, 20003]);
    expect(madeClubsOf(importedLeague())).toEqual([]);
  });

  it('drops what is not in the shape of a made club', () => {
    const good = JSON.parse(JSON.stringify(clubsOf(state)[0]!)) as MadeClub;
    const read = (clubs: unknown): MadeClub[] | undefined => {
      const raw = JSON.parse(JSON.stringify(state)) as { designs: { clubs?: unknown }[] };
      raw.designs[0]!.clubs = clubs;
      return parseProjectState(raw).designs[0]!.clubs;
    };
    expect(read([good])).toEqual([good]);
    expect(read([
      good,
      { ...good, source: 5 },
      { ...good, source: 'other', spec: { ...good.spec, teamId: 'x' } },
      { ...good, source: 'other', spec: { ...good.spec, squad: 'none' } },
      { ...good, source: 'other', names: { full: 'A' } },
      // The same club, or the same team id, a second time.
      { ...good },
      { ...good, source: 'other' },
      'nonsense',
    ])).toEqual([good]);
    expect(read([{ ...good, notes: ['kept', 5] }])).toEqual([{ ...good, notes: ['kept'] }]);
    expect(read('nonsense')).toBeUndefined();
    expect(read([])).toBeUndefined();
  });
});

describe('an export with made clubs', () => {
  const state = made(importedLeague());
  const file = (files: { name: string; bytes: Uint8Array }[], name: string): Uint8Array => files.find((f) => f.name === name)!.bytes;

  it('writes every table a club has rows in, the names for FET, and a project the command line builds the same files from', () => {
    const { working } = at(state);
    const check = planExport(base, state, working, WHEN);
    if (!check.ok) throw new Error(check.reason);
    const { files } = check.plan;
    const tables = [...CLUB_TABLES, 'leagues'].map((t) => `${t}.txt`).sort();
    expect([...check.plan.tables].sort()).toEqual(tables);
    expect(check.plan).toMatchObject({ strings: 19, warnings: 1 });
    expect(files).toHaveLength(exportFileCount(working));
    expect(files).toHaveLength(11 + 12 + 3);
    // Sorted (Samer): 11 compdata files in the export's compdata folder, the 12 tables in its squadfiles folder, the other three at the top.
    const inFolder = (folder: string): string[] => files.map((f) => f.name).filter((n) => n.startsWith(`${folder}/`)).map((n) => n.slice(folder.length + 1));
    expect(inFolder('compdata').sort()).toEqual(FILES.map((f) => `${f}.txt`).sort());
    expect(inFolder('squadfiles').sort()).toEqual(tables);
    // crests.json lists the four made clubs, for the kit maker to write their crests as l<team id>.png.
    expect(files.map((f) => f.name).filter((n) => !n.includes('/'))).toEqual([STRINGS_TO_ADD, CRESTS_FILE, PROJECT_FILE]);
    expect(decodeBytes(file(files, STRINGS_TO_ADD))).toContain('TeamName_20000\tDelta Stars\t0\r\nTeamName_Abbr15_20000\tDelta Stars\t0\r\nTeamName_Abbr10_20000\tDelta\t0\r\nTeamName_Abbr3_20000\tDEL\t0\r\n');

    // A table goes out whole and in FET's form: the four new rows where their ids belong, every other row as FET exported it.
    const stock = base.db.tables.get('teams')!;
    const id = columnIndex(stock, 'teamid');
    const lines = decodeBytes(file(files, 'squadfiles/teams.txt')).split('\r\n');
    const isNew = (line: string): boolean => /^2000[0-3]$/.test(line.split('\t')[id] ?? '');
    expect(lines.filter(isNew).map((l) => l.split('\t')[id])).toEqual(['20000', '20001', '20002', '20003']);
    expect(lines.filter((l) => !isNew(l)).join('\r\n') === serializeTable(stock)).toBe(true);
    const ids = lines.slice(1, -1).map((l) => toInt(l.split('\t')[id]));
    expect(ids).toEqual([...ids].sort((x, y) => x - y));

    // The project file: the same clubs as operations, and the Builder's own state.
    const project = parseProject(JSON.parse(decodeBytes(file(files, PROJECT_FILE))));
    expect(project.operations.map((o) => o.op)).toEqual(['addNation', 'addLeague', 'addCompetition', 'addClub', 'addClub', 'addClub', 'addClub']);
    expect(project.builder).toEqual(JSON.parse(JSON.stringify(state)));
    // Built again the way `compforge export project.json` does it: the same tables and the same compdata, byte for byte.
    const again = applyDbOperations(base.db, project.operations).db!;
    for (const name of [...CLUB_TABLES, 'leagues']) expect(decodeBytes(file(files, exportTableFile(name))) === serializeTable(again.tables.get(name)!), name).toBe(true);
    const model = parse(loadCompdataDir(project.compdata).files);
    applyOperations(model, project.operations);
    expect(prepareExport(model, { db: again, nameOverrides: project.nameOverrides }).files).toEqual(working.files);
  });
});
