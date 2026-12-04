/**
 * Making the clubs of an imported league that the game does not have (src/project/clubs.ts;
 * CLAUDE.md section 4B): which club of the game each is made like, its ids and places, and
 * the project with the clubs written into FET's tables.
 *
 * The clubs and players are made up (world-helpers.ts). The like-clubs are the game's own.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDbOperations, applyOperations, CLUB_TABLES, columnIndex, parse, parseProject, prepareExport, serializeTable, toInt,
  type WorldData, type WorldSeason, type WorldTableRow,
} from '@compforge/engine';
import { loadCompdataDir } from '@compforge/engine/node';
import type { Ctx } from '../src/model/context.ts';
import { leagueName, teamCode, teamName } from '../src/model/names.ts';
import { exportDryRun } from '../src/model/simulate.ts';
import { makeClubs, planClubs, strengthOrder, unmakeClubs, type MakeResult } from '../src/project/clubs.ts';
import { madeClubsOf, parseProjectState, updateDesign, type Design, type MadeClub, type NationDesign, type ProjectState } from '../src/project/design.ts';
import { exportBlocker, exportFileCount, planExport, PROJECT_FILE, STRINGS_TO_ADD } from '../src/project/export.ts';
import { applyImport, planImport } from '../src/project/import.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { decodeBytes, type Workspace } from '../src/workspace/load.ts';
import { clubWorkspace, stockWorkspace } from './helpers.ts';
import { projectOf, workingCtx } from './project-helpers.ts';
import { clubsWorld, season } from './world-helpers.ts';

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
      design: 'd1', leagueId: 9001, likeLeague: { id: 350, name: leagueName(ctx, 350) }, order: 'the table of 2026/27 after 3 games', lastSeason: '2025/26', made: [], toReview: 0,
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
    // A season that ended in two tables has no one order of places: nothing is read from it.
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
      { teamId: 20000, like: saudi[0], name: 'Delta Stars', leagueId: 9001, tablePosition: 1, lastPosition: 3, founded: 1950 },
      // Last season's champions.
      { teamId: 20001, like: saudi[6], name: 'Nile City', leagueId: 9001, tablePosition: 2, lastPosition: 1, champion: true, colors: ['#cc0000', '#ffffff'], founded: 1931 },
      // Came up: the source has no place for it last season.
      { teamId: 20002, like: saudi[11], name: 'Delta Port', leagueId: 9001, tablePosition: 3, colors: ['#0044aa'] },
      { teamId: 20003, like: saudi[17], name: 'Canal Bank of Sinai', leagueId: 9001, tablePosition: 4, lastPosition: 2 },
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
    // Everybody of a squad list is in under his own name; the club without a list keeps the like-club's players.
    expect(clubs.map((c) => c.spec.squad.filter((p) => p.name !== undefined).length)).toEqual([16, 25, 20, 0]);
    expect(clubs[3]!.notes).toEqual([
      `No squad list: all ${clubs[3]!.spec.squad.length} players are the like-club's, under their own names.`,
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
    expect(plan.existing).toEqual({ id: 'd1', name: 'Nile league', was: 0, changed: false });
    expect(plan.draft).toMatchObject({ clubs: [], made: 4, flagged: [], lastSeason: { season: '2025/26', places: [20001, 20003, 20000, -1] } });
    // Somebody says afterwards that one of them is a club of the game: it stays the club that was made, until it is taken out by hand.
    const later = planImport(ctx, state, said('n1', { status: 'confirmed', teamId: 605, score: null, why: null }), NILE)!;
    expect(later.draft).toMatchObject({ clubs: [], made: 4, flagged: [] });
    expect(later.existing!.changed).toBe(false);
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
      design: 'd1', source: c.source, teamId: c.spec.teamId, name: c.names.full, like: c.spec.like, players: c.spec.squad.length, leagueId: 9001, error: null,
    })));
    expect(working.db.leagueSizes!.get(9001)).toBe(4);
    for (const id of [20000, 20001, 20002, 20003]) expect(working.db.teamIds!.has(id)).toBe(true);
    const links = working.db.tables.get('leagueteamlinks')!;
    const cells = ['teamid', 'leagueid', 'currenttableposition', 'champion'].map((c) => columnIndex(links, c));
    expect(links.rows.filter((r) => r[cells[1]!] === '9001').map((r) => cells.map((c) => r[c]).join(' '))).toEqual(['20000 9001 1 0', '20001 9001 2 1', '20002 9001 3 0', '20003 9001 4 0']);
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
    expect(ctx.links.get(9001)!.map((l) => l.teamId)).toEqual([20000, 20001, 20002, 20003]);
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
    expect(second.strings).toEqual(expect.arrayContaining([['LeagueName_9001', 'Egyptian League'], ['TeamName_20000', 'Delta Stars']]));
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
    expect(files).toHaveLength(11 + 12 + 2);
    expect(decodeBytes(file(files, STRINGS_TO_ADD))).toContain('TeamName_20000\tDelta Stars\r\nTeamName_Abbr15_20000\tDelta Stars\r\nTeamName_Abbr10_20000\tDelta\r\nTeamName_Abbr3_20000\tDEL\r\n');

    // A table goes out whole and in FET's form: the four new rows where their ids belong, every other row as FET exported it.
    const stock = base.db.tables.get('teams')!;
    const id = columnIndex(stock, 'teamid');
    const lines = decodeBytes(file(files, 'teams.txt')).split('\r\n');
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
    for (const name of [...CLUB_TABLES, 'leagues']) expect(decodeBytes(file(files, `${name}.txt`)) === serializeTable(again.tables.get(name)!), name).toBe(true);
    const model = parse(loadCompdataDir(project.compdata).files);
    applyOperations(model, project.operations);
    expect(prepareExport(model, { db: again, nameOverrides: project.nameOverrides }).files).toEqual(working.files);
  });
});
