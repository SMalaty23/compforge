/**
 * How strong made clubs and their players are (src/project/clubs.ts; PLAYERS.md §4): the clubs
 * of an imported league take the team ratings of a league of the game, and each made player
 * plays like a real player of his position at his rating.
 *
 * The four clubs of made-helpers.ts, made like clubs of the Saudi Pro League.
 */
import { describe, expect, it } from 'vitest';
import {
  attributesOf, columnIndex, filledIn, leagueRatings, overallOf, parseProject, replaceTables, serializeTable, toInt, type ClubSpec,
} from '@compforge/engine';
import { isRated, levelChoices, levelFigures, levelOf, madePlayers, planClubs, rateClubs, setClubRating, setLevel } from '../src/project/clubs.ts';
import { madeClubsOf, parseProjectState, updateDesign, type Design, type MadeClub, type ProjectState } from '../src/project/design.ts';
import { buildWorking } from '../src/project/working.ts';
import type { Workspace } from '../src/workspace/load.ts';
import { clubWorkspace } from './helpers.ts';
import { at, clubsOf, LEAGUE, madeProject } from './made-helpers.ts';
import { clubsWorld } from './world-helpers.ts';

const ws = clubWorkspace();
const SAUDI = 350;
const design = (state: ProjectState): Design => state.designs.find((d) => d.id === LEAGUE)!;
const models = (state: ProjectState): number[] => madeClubsOf(state).flatMap((c) => c.spec.squad.map((p) => p.model!));

/** A made club as it was made before 9 Dec 2026: its players copies of the like-club's. */
function unrated(club: MadeClub): MadeClub {
  const { rating: _r, ratingTyped: _t, ...rest } = club;
  return { ...rest, spec: { ...club.spec, squad: club.spec.squad.map(({ model: _m, rating: _p, ...p }) => p) } };
}
const asBefore = (state: ProjectState): ProjectState => updateDesign(state, LEAGUE, (d) => ({ ...d, clubs: d.clubs!.map(unrated) }) as Design);

/** The rows of the made players in the working tables, by id. */
function written(state: ProjectState, from: Workspace = ws): { players: Map<number, string[]>; teams: Map<number, string[]>; cell: (table: 'players' | 'teams', row: readonly string[], name: string) => number } {
  const { working } = at(state, from);
  const players = working.db.tables.get('players')!;
  const teams = working.db.tables.get('teams')!;
  const ids = new Set(madeClubsOf(state).flatMap((c) => c.spec.squad.map((p) => p.playerId)));
  const madeTeams = new Set(madeClubsOf(state).map((c) => c.spec.teamId));
  return {
    players: new Map(players.rows.filter((r) => ids.has(toInt(r[columnIndex(players, 'playerid')]))).map((r) => [toInt(r[columnIndex(players, 'playerid')]), r])),
    teams: new Map(teams.rows.filter((r) => madeTeams.has(toInt(r[columnIndex(teams, 'teamid')]))).map((r) => [toInt(r[columnIndex(teams, 'teamid')]), r])),
    cell: (table, row, name) => toInt(row[columnIndex(table === 'players' ? players : teams, name)]),
  };
}

describe('the clubs CompForge makes', () => {
  const state = madeProject();
  const { working, ctx } = at(state);

  it('are rated like the league their row is made like: the Saudi Pro League, strongest first in the order they were made', () => {
    expect(levelOf(ctx, working, design(state))).toBe(SAUDI);
    const figures = filledIn(leagueRatings(ctx.db, SAUDI), 4);
    expect(levelFigures(ctx, working, design(state))).toEqual(figures);
    expect(clubsOf(state).map((c) => c.rating)).toEqual(figures);
    expect(clubsOf(state).every((c) => isRated(c) && c.ratingTyped === undefined)).toBe(true);
    // The level can be any men's club league of the game, but not one the project writes.
    const choices = levelChoices(ctx, working);
    expect(choices.map((l) => l.id)).toContain(SAUDI);
    expect(choices.map((l) => l.id)).not.toContain(1336);
    expect(choices).toHaveLength(34);
  });

  it('have every player at his target rating, each with a model of his own, and the club at its rating', () => {
    expect(new Set(models(state)).size).toBe(models(state).length);
    const { players, teams, cell } = written(state);
    for (const club of clubsOf(state)) {
      for (const p of club.spec.squad) {
        const row = players.get(p.playerId)!;
        expect(cell('players', row, 'overallrating')).toBe(p.rating);
        expect(overallOf(attributesOf(ws.db.tables.get('players')!, row), cell('players', row, 'preferredposition1'))).toBe(p.rating);
      }
      expect(cell('teams', teams.get(club.spec.teamId)!, 'overallrating')).toBe(club.rating);
    }
    // The validator has nothing against them, and the dry run finds nothing.
    expect(working.counts.errors).toBe(0);
    expect(working.issues.filter((i) => i.code.startsWith('player.'))).toEqual([]);
  });

  it('list their players with position, rating, potential, age and who each plays like', () => {
    const club = clubsOf(state)[0]!;
    const players = madePlayers(ctx, state, club);
    expect(players).toHaveLength(club.spec.squad.length);
    for (const [i, p] of players.entries()) {
      expect(p.rating).toBe(club.spec.squad[i]!.rating);
      expect(p.potential).toBeGreaterThanOrEqual(p.rating!);
      expect(p.age).toBeGreaterThan(14);
      expect(p.model).not.toBeNull();
      expect(p.model!.name).not.toBe('');
      expect(p.model!.club).not.toBe('a club of the game');
      expect(['GK', 'RB', 'CB', 'LB', 'CDM', 'RM', 'CM', 'LM', 'CAM', 'RW', 'ST', 'LW']).toContain(p.position);
    }
    expect(players.filter((p) => p.place === 'eleven')).toHaveLength(11);
    // The plan of the panel says the same about the clubs.
    const plan = planClubs(ctx, state, clubsWorld(), working, LEAGUE)!;
    expect(plan.level).toMatchObject({ id: SAUDI, picked: false });
    expect(plan.unrated).toBe(0);
    expect(plan.made.map((r) => [r.rating, r.levelRating, r.overall, r.ratingTyped])).toEqual(clubsOf(state).map((c) => [c.rating, c.rating, c.rating, false]));
  });
});

describe('the same files every time', () => {
  const state = madeProject();

  it('two builds of one project write the same tables, also after the project is saved and read again', () => {
    const one = buildWorking(ws, state);
    const again = buildWorking(ws, parseProjectState(JSON.parse(JSON.stringify(state))));
    expect(again.tables.map((t) => t.name)).toEqual(one.tables.map((t) => t.name));
    for (const t of one.tables) expect(serializeTable(again.tables.find((x) => x.name === t.name)!), t.name).toBe(serializeTable(t));
    // The project file keeps each player's model and rating, so the command line writes the same rows.
    const project = parseProject({ version: 2, compdata: '.', db: '.', operations: one.operations });
    const specs = project.operations.flatMap((o) => (o.op === 'addClub' ? [o.spec as ClubSpec] : []));
    expect(specs.flatMap((s) => s.squad.map((p) => [p.model, p.rating]))).toEqual(madeClubsOf(state).flatMap((c) => c.spec.squad.map((p) => [p.model, p.rating])));
  });

  it('a made player keeps his model player; when the files no longer have him, the build picks another and says so', () => {
    const first = madeClubsOf(state)[0]!.spec.squad[0]!;
    const players = ws.db.tables.get('players')!;
    const id = columnIndex(players, 'playerid');
    const without: Workspace = { ...ws, db: replaceTables(ws.db, [{ ...players, rows: players.rows.filter((r) => r[id] !== String(first.model)) }]) };
    const { working } = at(state, without);
    expect(working.clubs[0]!.remodelled).toEqual([{ teamId: 20000, playerId: first.playerId, was: first.model, now: expect.any(Number) }]);
    expect(working.clubs.slice(1).every((c) => c.remodelled.length === 0)).toBe(true);
    expect(working.clubs.every((c) => c.error === null)).toBe(true);
    const now = working.clubs[0]!.remodelled[0]!.now!;
    expect(models(state)).not.toContain(now);
    // The project itself still names the old one; the build is the same every time.
    expect(at(state, without).working.clubs[0]!.remodelled[0]!.now).toBe(now);
    const op = working.operations.find((o) => o.op === 'addClub' && o.spec.teamId === 20000);
    expect(op && op.op === 'addClub' && op.spec.squad[0]!.model).toBe(now);
  });
});

describe('the level and a club\'s rating', () => {
  const state = madeProject();
  const { working, ctx } = at(state);

  it('another level rates every club again, but one whose rating was typed', () => {
    const typed = setClubRating(ctx, state, working, LEAGUE, 'test:n3', 70);
    expect(typed.ok).toBe(true);
    if (!typed.ok) return;
    const n3 = (s: ProjectState): MadeClub => clubsOf(s).find((c) => c.source === 'test:n3')!;
    expect(n3(typed.state)).toMatchObject({ rating: 70, ratingTyped: true });
    expect(n3(typed.state).spec.squad.every((p) => p.rating !== undefined)).toBe(true);
    // Only that club changed.
    for (const club of clubsOf(state).filter((c) => c.source !== 'test:n3')) expect(clubsOf(typed.state).find((c) => c.source === club.source)).toBe(club);

    const SCOTLAND = 50;
    const moved = setLevel(ctx, typed.state, working, LEAGUE, SCOTLAND);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(design(moved.state).level).toBe(SCOTLAND);
    const figures = filledIn(leagueRatings(ctx.db, SCOTLAND), 4);
    expect(clubsOf(moved.state).map((c) => c.rating)).toEqual(clubsOf(moved.state).map((c, i) => (c.source === 'test:n3' ? 70 : figures[i])));
    expect(n3(moved.state)).toBe(n3(typed.state));
    expect(new Set(models(moved.state)).size).toBe(models(moved.state).length);
    const { teams, cell } = written(moved.state);
    for (const club of clubsOf(moved.state)) expect(cell('teams', teams.get(club.spec.teamId)!, 'overallrating')).toBe(club.rating);

    // Taken back, the club has what the level gives its place.
    const back = setClubRating(ctx, moved.state, working, LEAGUE, 'test:n3', null);
    expect(back.ok && n3(back.state)).toMatchObject({ rating: figures[clubsOf(moved.state).findIndex((c) => c.source === 'test:n3')] });
    expect(back.ok && n3(back.state).ratingTyped).toBeUndefined();
    expect(setClubRating(ctx, state, working, LEAGUE, 'test:n3', 0)).toEqual({ ok: false, why: 'A rating is a whole number from 1 to 99.' });
  });

  it('typed and taken back, a club has the same players again, model players and all', () => {
    const up = setClubRating(ctx, state, working, LEAGUE, 'test:n1', 80);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    const n1 = (s: ProjectState): MadeClub => clubsOf(s).find((c) => c.source === 'test:n1')!;
    expect(n1(up.state).spec.squad.map((p) => p.model)).not.toEqual(n1(state).spec.squad.map((p) => p.model));
    const back = setClubRating(at(up.state).ctx, up.state, at(up.state).working, LEAGUE, 'test:n1', null);
    expect(back.ok && n1(back.state)).toEqual(n1(state));
  });

  it('rates the clubs of a project made before 9 Dec 2026, and leaves them alone once they are rated', () => {
    const before = asBefore(state);
    const plan = planClubs(at(before).ctx, before, clubsWorld(), at(before).working, LEAGUE)!;
    expect(plan.unrated).toBe(4);
    expect(plan.made.every((r) => r.rating === null)).toBe(true);
    // Its players are the like-club's copies, and the club has the like-club's ratings.
    const like = clubsOf(before)[0]!.spec.like;
    expect(at(before).ctx.teams.get(20000)!.overall).toBe(at(before).ctx.teams.get(like)!.overall);

    const done = rateClubs(at(before).ctx, before, at(before).working, LEAGUE);
    expect(done).toMatchObject({ ok: true, rated: 4 });
    if (!done.ok) return;
    expect(clubsOf(done.state).map((c) => c.rating)).toEqual(clubsOf(state).map((c) => c.rating));
    expect(clubsOf(done.state)).toEqual(clubsOf(state));
    const again = rateClubs(at(done.state).ctx, done.state, at(done.state).working, LEAGUE);
    expect(again).toEqual({ ok: true, state: done.state, rated: 0 });
    // A level that changes for a project whose clubs are not rated yet waits for them to be rated.
    const level = setLevel(at(before).ctx, before, at(before).working, LEAGUE, 50);
    expect(level.ok && clubsOf(level.state)).toEqual(clubsOf(before));
  });
});
