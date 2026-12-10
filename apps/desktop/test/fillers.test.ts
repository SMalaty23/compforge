/**
 * Filler players in a project (src/project/fillers.ts, clubs.ts, national.ts; Samer, 10 Dec 2026: "also let it so if the
 * teamm doesnt have a enough five it filler players"). His answers that day: mixed names from the team's country, 27 a
 * club and 26 a national team, a button for clubs made before, and a national team's fillers among the free agents.
 *
 * The clubs and lists are made up (world-helpers.ts and below); the like-clubs and like-teams are the game's own.
 */
import { describe, expect, it } from 'vitest';
import {
  columnIndex, FILLER_CLUB_SIZE, fillerKey, namesByNation, NATIONAL_SQUAD_SIZE, squadPlaces, toInt,
  type ClubPlayerSpec, type WorldData, type WorldNationalPlayer, type WorldNationalTeam,
} from '@compforge/engine';
import { fillClubs, isRated, makeClubs, madePlayers, needsFillers, planClubs, unmakeClubs } from '../src/project/clubs.ts';
import { EMPTY_PROJECT, type ProjectState } from '../src/project/design.ts';
import { fillerNamesInUse } from '../src/project/fillers.ts';
import { fillNationalTeam, makeNationalTeam, planNationalTeam } from '../src/project/national.ts';
import { clubWorkspace } from './helpers.ts';
import { at, beforeFillers, clubsOf, LEAGUE, madeProject } from './made-helpers.ts';
import { clubsWorld } from './world-helpers.ts';

const EGYPT = 111;
const world = clubsWorld();

/** Every filler of a project. */
const fillersOf = (state: ProjectState): ClubPlayerSpec[] => clubsOf(state).flatMap((c) => c.spec.squad.filter((p) => p.filler));

describe('clubs made now have fillers', () => {
  const state = madeProject();
  const clubs = clubsOf(state);
  const { ctx } = at(state);

  it('fill every place the list has nobody for, and the squad up to 27', () => {
    // Delta Stars has 16 on its list, Nile City 25, Delta Port 20, Canal Bank of Sinai none.
    expect(clubs.map((c) => [c.names.full, c.spec.squad.length, c.spec.squad.filter((p) => p.filler).length])).toEqual([
      ['Delta Stars', 27, 11], ['Nile City', 27, 2], ['Delta Port', 27, 7], ['Canal Bank of Sinai', 27, 27],
    ]);
    // Nobody stands under a like-club player's name any more.
    expect(clubs.flatMap((c) => c.spec.squad).every((p) => p.name !== undefined)).toBe(true);
    expect(clubs.some(needsFillers)).toBe(false);
    expect(clubs[3]!.notes[0]).toBe('No squad list: all 27 players are fillers, made-up players.');
  });

  it('are Egyptians, with names mixed from real Egyptians\' and no real player\'s whole name, no two alike', () => {
    // The real players: the game's own (not the project's tables, which have the fillers in them) and the lists.
    const real = new Set((namesByNation(clubWorkspace().db, world).get(EGYPT) ?? []).map(fillerKey));
    expect(real.size).toBeGreaterThan(50);
    const fillers = fillersOf(state);
    expect(fillers.length).toBe(47);
    expect(fillers.every((p) => p.nationality === EGYPT && p.filler === true)).toBe(true);
    const names = fillers.map((p) => fillerKey(p.name!));
    expect(names.filter((n) => real.has(n))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    expect(fillerNamesInUse(state)).toEqual(new Set(names));
  });

  it('are rated like the club\'s other players, and the screens say who is a filler', () => {
    expect(clubs.every(isRated)).toBe(true);
    const plan = planClubs(ctx, state, world, at(state).working, LEAGUE)!;
    expect(plan.made.map((r) => [r.players, r.listed, r.fillers])).toEqual([[27, 16, 11], [27, 25, 2], [27, 20, 7], [27, 0, 27]]);
    expect([plan.country, plan.toFill]).toEqual(['Egypt', 0]);
    const players = madePlayers(ctx, state, clubs[0]!);
    expect(players.filter((p) => p.filler).length).toBe(11);
    expect(players.filter((p) => p.filler).every((p) => p.rating !== null && p.model !== null)).toBe(true);
  });

  it('are written into the tables with the validator finding nothing', () => {
    const { working } = at(state);
    expect(working.counts.errors).toBe(0);
    const players = working.db!.tables.get('players')!;
    const row = (id: number): string[] => players.rows.find((r) => toInt(r[columnIndex(players, 'playerid')]) === id)!;
    for (const p of fillersOf(state)) expect(row(p.playerId)[columnIndex(players, 'nationality')]).toBe(String(EGYPT));
  });
});

describe('clubs made before fillers get them on a button (Samer: "A button")', () => {
  const before = beforeFillers(madeProject());
  const { ctx, working } = at(before);

  it('are counted on the Import screen, and nothing changes until the button is pressed', () => {
    const plan = planClubs(ctx, before, world, working, LEAGUE)!;
    expect(plan.toFill).toBe(4);
    expect(plan.made.every((r) => r.fillers === 0)).toBe(true);
    const kept = plan.made.map((r) => r.players - r.listed);
    expect(kept.every((n) => n >= 0)).toBe(true);
    expect(kept.at(-1)).toBeGreaterThan(0);
  });

  it('makes each like-club player under his own name a filler with his id, number, place and model, and fills each squad up to 27', () => {
    const done = fillClubs(ctx, before, world, working, LEAGUE);
    if (!done.ok) throw new Error(done.why);
    const was = clubsOf(before);
    const now = clubsOf(done.state);
    const kept = was.flatMap((c) => c.spec.squad.filter((p) => p.name === undefined)).length;
    expect([done.clubs, done.renamed, done.added, done.failed]).toEqual([4, kept, 4 * FILLER_CLUB_SIZE - was.reduce((n, c) => n + c.spec.squad.length, 0), []]);
    for (const [i, club] of now.entries()) {
      expect(club.spec.squad.length).toBe(FILLER_CLUB_SIZE);
      // The players it had keep everything but the name and country of a filler.
      was[i]!.spec.squad.forEach((p, k) => {
        const q = club.spec.squad[k]!;
        expect([q.like, q.playerId, q.number, q.model, q.rating]).toEqual([p.like, p.playerId, p.number, p.model, p.rating]);
        if (p.name !== undefined) expect(q).toEqual(p);
        else expect(q).toMatchObject({ nationality: EGYPT, filler: true });
      });
      // The new ones are rated for the club's rating, which stays as it was.
      expect(club.rating).toBe(was[i]!.rating);
      expect(isRated(club)).toBe(true);
      expect(club.notes.some((n) => /under their own names/.test(n))).toBe(false);
      expect(club.notes.at(-1)).toMatch(/^Fillers, made-up players: /);
    }
    // No id twice, and no model player twice.
    const ids = now.flatMap((c) => c.spec.squad.map((p) => p.playerId));
    expect(new Set(ids).size).toBe(ids.length);
    const models = now.flatMap((c) => c.spec.squad.map((p) => p.model));
    expect(new Set(models).size).toBe(models.length);
    // Built, the validator finds nothing; pressed again, there is nothing to do.
    const after = at(done.state);
    expect(after.working.counts.errors).toBe(0);
    expect(planClubs(after.ctx, done.state, world, after.working, LEAGUE)!.toFill).toBe(0);
    expect(fillClubs(after.ctx, done.state, world, after.working, LEAGUE)).toEqual({ ok: false, why: 'Every club made here has its fillers already.' });
  });

  it('puts the new fillers in reserve: the eleven and the bench are as they were', () => {
    const done = fillClubs(ctx, before, world, working, LEAGUE);
    if (!done.ok) throw new Error(done.why);
    const club = clubsOf(done.state)[0]!;
    const old = clubsOf(before)[0]!;
    const places = squadPlaces(ctx.db, club.spec);
    expect(places.slice(old.spec.squad.length).every((p) => p.place === 'reserve')).toBe(true);
    expect(places.slice(0, old.spec.squad.length)).toEqual(squadPlaces(ctx.db, old.spec));
  });
});

/** A national team of the world database with a made-up list. */
function team(countryId: string, name: string, squad: WorldNationalPlayer[]): WorldNationalTeam {
  return { id: `test:${countryId}`, countryId, name, fifaCode: null, confederation: 'CAF', zone: 'CECAFA', url: null, fifaRank: null, captain: null, colors: [], squad };
}

const players = (count: number, positions: readonly ('GK' | 'DF' | 'MF' | 'FW')[]): WorldNationalPlayer[] => Array.from({ length: count }, (_, i) => ({
  called: 'current', name: `Testo Fill${i + 1}`, number: i + 1, position: positions[i % positions.length]!, born: '2000-01-01', caps: 20 - i, goals: 0, club: 'Testland FC', clubArticle: null, sourceId: null,
}));

const SUDAN = 141;
const SOUTH_SUDAN = 218;
const nationalWorld: WorldData = {
  countries: [], competitions: [], clubs: [],
  nationalTeams: [
    // One goalkeeper and four outfield players, where the like-team's eleven and bench have 23 places: refused until 10 Dec 2026.
    team('SS', 'South Sudan', players(5, ['GK', 'DF', 'MF', 'FW', 'DF'])),
    // Three goalkeepers and 21 outfield players: enough for any like-team's eleven and bench, two short of 26.
    team('SD', 'Sudan', players(24, ['GK', 'DF', 'DF', 'MF', 'MF', 'FW', 'GK', 'DF', 'MF', 'FW', 'DF', 'MF', 'GK', 'DF', 'MF', 'FW', 'DF', 'MF', 'FW', 'DF', 'MF', 'DF', 'MF', 'FW'])),
  ],
};

describe('national teams get fillers', () => {
  const { ctx } = at(EMPTY_PROJECT);

  it('make a nation that was short of an eleven and a bench, up to 26', () => {
    const plan = planNationalTeam(ctx, EMPTY_PROJECT, nationalWorld, SOUTH_SUDAN, { teamId: 90000 });
    expect(plan.error).toBeNull();
    expect(plan.members).toHaveLength(NATIONAL_SQUAD_SIZE);
    const fillers = plan.members.filter((m) => m.from === 'filler');
    expect(fillers.length).toBe(NATIONAL_SQUAD_SIZE - plan.members.filter((m) => m.from !== 'filler').length);
    expect(fillers.length).toBeGreaterThanOrEqual(18);
    // Made-up South Sudanese players, rated around its level.
    expect(plan.spec!.squad.filter((p) => p.filler).every((p) => p.nationality === SOUTH_SUDAN && p.rating !== undefined)).toBe(true);
    expect(plan.notes.some((n) => /^\d+ fillers, made-up players of the nation, stand where the list has nobody: /.test(n))).toBe(true);
  });

  it('fill a list of 24 up to 26 in reserve, and go among the free agents with its other made players (Samer: "National teams\' fillers")', () => {
    const made = makeNationalTeam(ctx, EMPTY_PROJECT, nationalWorld, SUDAN, { teamId: 90001 });
    if (!made.ok) throw new Error(made.why);
    const sudan = made.state.nationalTeams![0]!;
    expect(sudan.members).toHaveLength(26);
    expect(sudan.members.filter((m) => m.from === 'filler').map((m) => m.plays)).toEqual([false, false]);
    const { working } = at(made.state);
    expect(working.counts.errors).toBe(0);
    const links = working.db!.tables.get('teamplayerlinks')!;
    const free = new Set(links.rows.filter((r) => r[columnIndex(links, 'teamid')] === '111592').map((r) => toInt(r[columnIndex(links, 'playerid')])));
    expect(sudan.spec.squad.filter((p) => p.filler).every((p) => free.has(p.playerId))).toBe(true);
  });

  it('fill a team made before them, with fewer than 26, on its button: its players stay as they were', () => {
    const made = makeNationalTeam(ctx, EMPTY_PROJECT, nationalWorld, SUDAN, { teamId: 90001 });
    if (!made.ok) throw new Error(made.why);
    const sudan = made.state.nationalTeams![0]!;
    // As made before fillers: its 24, no filler in reserve.
    const fillers = new Set(sudan.spec.squad.filter((p) => p.filler).map((p) => p.playerId));
    const old: ProjectState = {
      ...made.state,
      nationalTeams: [{ ...sudan, spec: { ...sudan.spec, squad: sudan.spec.squad.filter((p) => !fillers.has(p.playerId)) }, members: sudan.members.filter((m) => !fillers.has(m.playerId)) }],
    };
    const { ctx: oldCtx } = at(old);
    const done = fillNationalTeam(oldCtx, old, nationalWorld, sudan.source);
    if (!done.ok) throw new Error(done.why);
    const filled = done.state.nationalTeams![0]!;
    expect(filled.spec.squad).toHaveLength(26);
    expect(filled.spec.squad.slice(0, 24)).toEqual(old.nationalTeams![0]!.spec.squad);
    expect(filled.members.slice(24).every((m) => m.from === 'filler' && !m.plays && m.overall !== null)).toBe(true);
    expect(filled.notes.at(-1)).toBe('2 fillers, made-up players of the nation, fill the squad up to 26.');
    expect(fillNationalTeam(at(done.state).ctx, done.state, nationalWorld, sudan.source)).toEqual({ ok: false, why: 'It has 26 players already.' });
  });
});

describe('making clubs says how many fillers came in', () => {
  it('counts them', () => {
    const fresh = madeProject();
    expect(fillersOf(fresh).length).toBe(47);
    // makeClubs said so when the clubs were made: re-made from the imported league, the same count.
    const imported = unmakeClubs(at(fresh).ctx, fresh, LEAGUE);
    const { ctx, working } = at(imported);
    const done = makeClubs(ctx, imported, world, working, LEAGUE);
    expect(done.ok && done.fillers).toBe(47);
  });
});
