/**
 * A made player's abilities from a real FC 27 player of his position at his rating
 * (src/made-players.ts, `addClub` with model players; PLAYERS.md §4). Made like clubs of the
 * Saudi Pro League, as Egypt's clubs are.
 */
import { describe, expect, it } from 'vitest';
import {
  addClub, ageOn, ATTRIBUTES, attributesOf, cardNumbersOf, CARD_NUMBERS, clubSquad, columnIndex, filledIn, layOverSquad, leagueRatings, MAIN_POSITIONS,
  MODEL_CELLS, modelPool, namesOfPlayers, overallOf, pickModel, PLACE_OFFSET, placeTarget, potentialFor, rateSquad, refreshModels, replaceTables, serializeTable, spreadOf, squadPlaces,
  TARGET_MAX, TARGET_MIN, TEAM_RATING_COLUMNS, toInt, type ClubPlayerSpec, type ClubSpec, type Db, type Table,
} from '../src/index.ts';
import { loadClubDb } from './helpers.ts';

const db: Db = loadClubDb();
const pool = modelPool(db);
const players = db.tables.get('players')!;
const rowOf = new Map(players.rows.map((r) => [toInt(r[columnIndex(players, 'playerid')]), r]));
const cell = (t: Table, row: readonly string[], name: string): string => row[columnIndex(t, name)] ?? '';

const AL_HILAL = 605;
const AL_TAAWOUN = 112389;

/** A club made like `like` with the like-club's players under their own names, ids from 88151. */
function madeLike(like: number, teamId = 20000, first = 88151): ClubSpec {
  let next = first;
  const laid = layOverSquad(clubSquad(db, like), [], { nextPlayerId: () => next++ });
  return { teamId, like, name: 'Made FC', leagueId: 350, tablePosition: 1, squad: laid.players.map((p) => p.spec) };
}

describe('the level and a club\'s rating', () => {
  it('takes the Saudi league\'s ratings strongest first, and fills twenty clubs in evenly', () => {
    const saudi = leagueRatings(db, 350);
    expect(saudi).toEqual([78, 76, 75, 75, 73, 69, 69, 67, 67, 67, 66, 64, 64, 63, 63, 63, 61, 60]);
    expect(filledIn(saudi, 20)).toEqual([78, 76, 75, 75, 74, 71, 69, 68, 67, 67, 67, 66, 65, 64, 63, 63, 63, 63, 61, 60]);
    expect(filledIn(saudi, 18)).toEqual(saudi);
    expect(filledIn(saudi, 1)).toEqual([78]);
    expect(filledIn(saudi, 3)).toEqual([78, 67, 60]);
    expect(filledIn([], 3)).toEqual([]);
  });

  it('gives a player his club\'s rating plus the usual for his place, moved by his id by no more than 2 points', () => {
    for (let id = 88151; id < 88151 + 500; id++) {
      expect(Math.abs(spreadOf(id))).toBeLessThanOrEqual(200);
      for (const place of ['eleven', 'bench', 'reserve'] as const) {
        const t = placeTarget(70, place, id);
        expect(Math.abs(t * 100 - (7000 + PLACE_OFFSET[place]))).toBeLessThanOrEqual(250);
        expect(placeTarget(70, place, id)).toBe(t);
      }
    }
    // Over many players the spread evens out: the eleven 0.7 above the club, the reserves 8.6 below.
    const mean = (place: 'eleven' | 'reserve'): number => {
      let sum = 0;
      for (let id = 1; id <= 4000; id++) sum += placeTarget(70, place, id);
      return sum / 4000;
    };
    expect(Math.abs(mean('eleven') - 70.7)).toBeLessThan(0.1);
    expect(Math.abs(mean('reserve') - 61.4)).toBeLessThan(0.1);
    expect(placeTarget(20, 'reserve', 1)).toBe(TARGET_MIN);
    expect(placeTarget(99, 'eleven', 1)).toBe(TARGET_MAX);
  });
});

describe('the model player', () => {
  it('is a player of the men\'s club leagues of the same position and the target rating, picked by id', () => {
    for (const position of MAIN_POSITIONS) {
      const a = pickModel(pool, position, 66, 88151, new Set())!;
      expect(a.position).toBe(position);
      expect(a.rating).toBe(66);
      expect(pickModel(pool, position, 66, 88151, new Set())).toEqual(a);
      // Another id picks among the same players, and not always the same one.
      const picks = new Set(Array.from({ length: 20 }, (_, i) => pickModel(pool, position, 66, 88151 + i, new Set())!.playerId));
      expect(picks.size).toBeGreaterThan(1);
    }
  });

  it('stays his while it is free, whoever else is taken', () => {
    for (const position of MAIN_POSITIONS) {
      for (const seed of [88151, 88200, 90000]) {
        const first = pickModel(pool, position, 64, seed, new Set())!;
        const others = (pool.byRating.get(position)!.get(64) ?? []).filter((id) => id !== first.playerId);
        expect(pickModel(pool, position, 64, seed, new Set(others.slice(0, Math.ceil(others.length / 2))))).toEqual(first);
        expect(pickModel(pool, position, 64, seed, new Set(others))).toEqual(first);
        expect(pickModel(pool, position, 64, seed, new Set([first.playerId]))!.playerId).not.toBe(first.playerId);
      }
    }
  });

  it('is never one another made player has, and is the nearest rating when nobody free has the target', () => {
    const at88 = pool.byRating.get(5)!.get(88)!;
    const used = new Set<number>(at88);
    const next = pickModel(pool, 5, 88, 1, used)!;
    expect(at88).not.toContain(next.playerId);
    expect(Math.abs(next.rating - 88)).toBe(1);
    // Nobody is rated 95; the nearest are.
    expect(pickModel(pool, 25, 95, 1, new Set())!.rating).toBe(90);
    expect(pickModel(pool, 1, 70, 1, new Set())).toBeNull();
  });
});

describe('a squad rated like the level', () => {
  const spec = madeLike(AL_HILAL);

  it('gives every player a target and a model of his own position, no two the same, and the club its rating', () => {
    for (const rating of [60, 67, 70, 78]) {
      const rated = rateSquad(db, spec, rating, { pool, used: new Set() });
      expect(rated.ratings.overall, `club ${rating}`).toBe(rating);
      expect(rated.squad.every((p) => p.model !== undefined && p.rating !== undefined)).toBe(true);
      expect(new Set(rated.squad.map((p) => p.model)).size).toBe(rated.squad.length);
      const places = squadPlaces(db, spec);
      rated.squad.forEach((p, i) => expect(pool.players.get(p.model!)!.position).toBe(places[i]!.position));
    }
  });

  it('is the same every time, and keeps a model while his target stays', () => {
    const once = rateSquad(db, spec, 67, { pool, used: new Set() });
    expect(rateSquad(db, spec, 67, { pool, used: new Set() })).toEqual(once);
    expect(rateSquad(db, { ...spec, squad: once.squad }, 67, { pool, used: new Set() }).squad).toEqual(once.squad);
    // One point up: who keeps his target keeps his model.
    const up = rateSquad(db, { ...spec, squad: once.squad }, 68, { pool, used: new Set() }).squad;
    up.forEach((p, i) => {
      if (p.rating === once.squad[i]!.rating) expect(p.model).toBe(once.squad[i]!.model);
    });
    // A model another club has is not taken.
    const taken = new Set(once.squad.map((p) => p.model!));
    const other = rateSquad(db, madeLike(AL_TAAWOUN, 20001, 88300), 67, { pool, used: taken });
    expect(other.squad.some((p) => taken.has(p.model!))).toBe(false);
  });

  it('puts the eleven about 0.7 above the club, the bench 3.5 below and the reserves 8.6 below', () => {
    const rated = rateSquad(db, spec, 70, { pool, used: new Set() });
    const places = squadPlaces(db, spec);
    const by = (place: string): number[] => rated.squad.filter((_, i) => places[i]!.place === place).map((p) => p.rating!);
    for (const r of by('eleven')) expect(r >= 67 && r <= 74).toBe(true);
    for (const r of by('bench')) expect(r >= 64 && r <= 69).toBe(true);
    for (const r of by('reserve')) expect(r >= 59 && r <= 64).toBe(true);
  });
});

describe('a made player written from his model', () => {
  const spec = madeLike(AL_HILAL);
  const rated = rateSquad(db, spec, 72, { pool, used: new Set() });
  const out = addClub(db, { ...spec, squad: rated.squad });
  const written = out.tables.get('players')!;
  const rows = new Map(written.rows.map((r) => [toInt(r[columnIndex(written, 'playerid')]), r]));

  it('is at his rating, his overall, card numbers and potential worked out from his attributes', () => {
    for (const p of rated.squad) {
      const row = rows.get(p.playerId)!;
      const position = toInt(cell(written, row, 'preferredposition1'));
      const attrs = attributesOf(written, row);
      expect(toInt(cell(written, row, 'overallrating'))).toBe(p.rating);
      expect(overallOf(attrs, position)).toBe(p.rating);
      const cards = cardNumbersOf(attrs, position);
      for (const card of CARD_NUMBERS) expect(toInt(cell(written, row, card))).toBe(cards[card]);
      expect(toInt(cell(written, row, 'potential'))).toBe(potentialFor(p.rating!, ageOn(toInt(cell(written, row, 'birthdate')))));
      expect(cell(written, row, 'internationalrep')).toBe('1');
      for (const name of ATTRIBUTES) expect(attrs[name] >= 1 && attrs[name] <= 99).toBe(true);
    }
  });

  it('plays like his model, and is the like-player in everything else', () => {
    const moved = new Set<string>([...ATTRIBUTES, 'overallrating', 'potential', 'internationalrep', ...CARD_NUMBERS]);
    for (const p of rated.squad) {
      const row = rows.get(p.playerId)!;
      const model = rowOf.get(p.model!)!;
      const like = rowOf.get(p.like)!;
      for (const name of MODEL_CELLS) if (!moved.has(name)) expect(cell(written, row, name), name).toBe(cell(players, model, name));
      for (const name of written.header) {
        if (MODEL_CELLS.includes(name) || moved.has(name)) continue;
        if (['playerid', 'headassetid', 'hashighqualityhead', 'headclasscode', 'headvariation', 'facepsdlayer0', 'facepsdlayer1'].includes(name)) continue;
        expect(cell(written, row, name), name).toBe(cell(players, like, name));
      }
    }
  });

  it('gives the club the eight ratings its eleven works out to, its overall the rating asked for', () => {
    const teams = out.tables.get('teams')!;
    const row = teams.rows.find((r) => cell(teams, r, 'teamid') === '20000')!;
    for (const [key, [plain, matchday]] of Object.entries(TEAM_RATING_COLUMNS)) {
      expect(cell(teams, row, plain), key).toBe(String(rated.ratings[key as keyof typeof rated.ratings]));
      expect(cell(teams, row, matchday), key).toBe(cell(teams, row, plain));
    }
    expect(cell(teams, row, 'overallrating')).toBe('72');
  });

  it('comes out at every rating from 50 to 85, at every position', () => {
    // Clubs of the Saudi league until every main position is in one of their squads.
    const clubs: ClubSpec[] = [];
    const covered = new Set<number>();
    for (const team of [AL_HILAL, AL_TAAWOUN, ...[...pool.players.values()].map((p) => p.teamId)]) {
      if (covered.size === MAIN_POSITIONS.length) break;
      if (clubs.some((c) => c.like === team)) continue;
      const club = madeLike(team, 20000, 88151);
      const positions = squadPlaces(db, club).map((p) => p.position);
      if (positions.every((p) => covered.has(p))) continue;
      positions.forEach((p) => covered.add(p));
      clubs.push(club);
    }
    expect([...covered].sort((a, b) => a - b)).toEqual(MAIN_POSITIONS);
    for (const club of clubs) {
      const places = squadPlaces(db, club);
      for (let rating = 50; rating <= 85; rating++) {
        // Every player gets a model about three points away, so his attributes have to move.
        const squad: ClubPlayerSpec[] = club.squad.map((p, i) => ({ ...p, model: pickModel(pool, places[i]!.position, rating - 3, p.playerId, new Set())!.playerId, rating }));
        const made = addClub(db, { ...club, squad }).tables.get('players')!;
        const at = new Map(made.rows.map((r) => [toInt(r[columnIndex(made, 'playerid')]), r]));
        for (const p of squad) expect(toInt(cell(made, at.get(p.playerId)!, 'overallrating')), `${p.playerId} at ${rating}`).toBe(rating);
      }
    }
  });

  it('writes the same tables twice, and refuses a model player who plays another position or is not there', () => {
    const again = addClub(db, { ...spec, squad: rated.squad });
    for (const name of ['players', 'teams', 'teamplayerlinks']) expect(serializeTable(again.tables.get(name)!)).toBe(serializeTable(out.tables.get(name)!));
    const keeper = rated.squad.findIndex((p) => pool.players.get(p.model!)!.position === 0);
    const striker = rated.squad.find((p) => pool.players.get(p.model!)!.position === 25)!;
    const wrong = rated.squad.map((p, i) => (i === keeper ? { ...p, model: striker.model } : p));
    expect(() => addClub(db, { ...spec, squad: wrong })).toThrow(/plays position 25/);
    expect(() => addClub(db, { ...spec, squad: rated.squad.map((p, i) => (i === 0 ? { ...p, model: 1 } : p)) })).toThrow(/not in players.txt/);
    expect(() => addClub(db, { ...spec, squad: rated.squad.map((p, i) => (i === 0 ? { ...p, rating: undefined } : p)) })).toThrow(/go together/);
  });

  it('without models is the like-club\'s copy, ratings included, as before', () => {
    const copy = addClub(db, spec);
    const teams = copy.tables.get('teams')!;
    const made = teams.rows.find((r) => cell(teams, r, 'teamid') === '20000')!;
    const like = teams.rows.find((r) => cell(teams, r, 'teamid') === String(AL_HILAL))!;
    for (const [plain, matchday] of Object.values(TEAM_RATING_COLUMNS)) {
      expect(cell(teams, made, plain)).toBe(cell(teams, like, plain));
      expect(cell(teams, made, matchday)).toBe(cell(teams, like, matchday));
    }
  });
});

describe('a model player the files no longer have', () => {
  it('is replaced by one picked the same way, and nothing else changes', () => {
    const spec = madeLike(AL_HILAL);
    const rated = { ...spec, squad: rateSquad(db, spec, 70, { pool, used: new Set() }).squad };
    let asked = 0;
    const same = refreshModels(db, [rated], () => {
      asked++;
      return pool;
    });
    expect(same.replaced).toEqual([]);
    expect(same.specs[0]).toBe(rated);
    expect(asked).toBe(0);
    // players.txt without the first player's model: as if a title update took him out.
    const gone = rated.squad[0]!.model!;
    const id = columnIndex(players, 'playerid');
    const after = replaceTables(db, [{ ...players, rows: players.rows.filter((r) => r[id] !== String(gone)) }]);
    const fresh = refreshModels(after, [rated], () => modelPool(after));
    expect(fresh.replaced).toEqual([{ teamId: 20000, playerId: rated.squad[0]!.playerId, was: gone, now: fresh.specs[0]!.squad[0]!.model }]);
    const now = fresh.specs[0]!.squad[0]!;
    expect(now.model).not.toBe(gone);
    expect(pool.players.get(now.model!)!.position).toBe(pool.players.get(gone)!.position);
    expect(now.rating).toBe(rated.squad[0]!.rating);
    expect(fresh.specs[0]!.squad.slice(1)).toEqual(rated.squad.slice(1));
    expect(refreshModels(after, [rated], () => modelPool(after))).toEqual(fresh);
    expect(addClub(after, fresh.specs[0]!).tables.get('players')!.rows.length).toBe(players.rows.length - 1 + rated.squad.length);
  });
});

describe('a player\'s name', () => {
  it('is the one he is known by, else first and last name, as a club\'s squad has it', () => {
    const squad = clubSquad(db, AL_HILAL);
    const names = namesOfPlayers(db, squad.map((m) => m.playerId));
    for (const m of squad) expect(names.get(m.playerId)).toBe(m.name);
    expect(namesOfPlayers(db, [1]).size).toBe(0);
  });
});
