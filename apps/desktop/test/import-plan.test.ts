/**
 * "Import a league" (src/project/import.ts): a league of the world database becomes a league
 * design, played in a league CompForge writes into the database. Its clubs that are in the
 * game go in; every other club is flagged on the design and nothing is made up for it.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, NO_ZONES, resolvePath, SEASON, type WorldData } from '@compforge/engine';
import { dbNationName, leagueName, teamName } from '../src/model/names.ts';
import { builtNationKey } from '../src/model/nation-build.ts';
import { FIRST_ASSET_ID, freeLeagueId, freeNumber, keptIdOf, newDesign, RESERVED_ASSET_IDS } from '../src/project/defaults.ts';
import { numbersOf, parseProjectState, updateDesign, type Design, type NationDesign, type ProjectState } from '../src/project/design.ts';
import { applyImport, planImport, type ImportPlan } from '../src/project/import.ts';
import { buildWorking } from '../src/project/working.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { options, projectOf, workingCtx } from './project-helpers.ts';
import { importWorld } from './world-helpers.ts';

const base = stockWorkspace();
const stock = stockCtx();
const { world, nation, first, second, third, tier } = importWorld();
const NO_PROJECT: ProjectState = { version: 1, designs: [] };
const EGYPT: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } };
const withEgypt: ProjectState = { version: 1, designs: [], nations: [EGYPT] };

const ZONES_NOTE = 'No place goes up or down: that takes a league above or below in the game that gives or takes as many clubs. It is set in the Builder.';

/** The plan for a competition as the Import screen makes it: against the working data of the project. */
function plan(state: ProjectState, id: string, data: WorldData = world): ImportPlan {
  const made = planImport(workingCtx(buildWorking(base, state)), state, data, `test:${id}`);
  if (!made) throw new Error(`no competition test:${id}`);
  return made;
}

/** Import it, and hand back the project with the design in it. */
function imported(state: ProjectState, id: string, data: WorldData = world): { state: ProjectState; id: string; design: Design } {
  const done = applyImport(state, data, plan(state, id, data));
  if (!done) throw new Error(`test:${id} cannot be imported`);
  return { ...done, design: done.state.designs.find((d) => d.id === done.id)! };
}

/** The world after somebody said which club a club is (as the dev server writes it). */
function decided(clubId: string, teamId: number | null): WorldData {
  return {
    ...world,
    clubs: world.clubs.map((c) => (c.id === `test:${clubId}`
      ? { ...c, match: { status: teamId === null ? 'rejected' as const : 'confirmed' as const, teamId, score: null, why: null } }
      : c)),
  };
}

const nationPath = builtNationKey(stock, nation.nationId)!;
const homeOf = (teamId: number): number => [...stock.links].find(([, links]) => links.some((l) => l.teamId === teamId))![0];

describe('what an import would make', () => {
  it('a league at a tier the game has none at: its clubs of the game go in, the others are flagged', () => {
    const p = plan(NO_PROJECT, 'T2');
    expect(p).toMatchObject({ competition: 'test:T2', name: 'Second league', blocker: null, existing: null });
    const draft = p.draft!;
    expect(draft).toMatchObject({
      parent: nationPath, country: dbNationName(stock, nation.nationId), assetId: 4000, reserved: false, level: tier,
      teams: 4, games: 3, season: '2026/27', yearReal: 2026,
    });
    // In the source's order: the second team and the made-up club are left out, each with why.
    expect(draft.clubs).toEqual([first.teamId, second.teamId]);
    expect(draft.flagged).toEqual([
      { id: 'test:second-team', name: `${first.name} II`, why: 'review' },
      { id: 'test:made-up', name: 'Zzyzx Qwertyuiop', why: 'missing' },
    ]);
    // Each club that goes in leaves the league it is in now.
    const leaving = new Map<number, number>();
    for (const team of [first.teamId, second.teamId]) leaving.set(homeOf(team), (leaving.get(homeOf(team)) ?? 0) + 1);
    expect(draft.leaves).toEqual([...leaving].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([league, clubs]) => ({ league: leagueName(stock, league), clubs })));
    // Last season: 1st the made-up club, 3rd the second team. Their places stay empty.
    expect(draft.lastSeason).toEqual({ season: '2025/26', places: [-1, first.teamId, -1, second.teamId] });
    // The source said the tier and how often they meet, and its season is the game's: one thing is left to the Builder.
    expect(draft.notes).toEqual([ZONES_NOTE]);
  });

  it('says what it took without the source saying so', () => {
    const egypt = plan(withEgypt, 'E1').draft!;
    expect(egypt.games).toBe(2);
    expect(egypt.notes).toEqual([
      'The source does not say how often the clubs meet, so twice is used.',
      '2025/26 ended with 2 tables (Championship group, Relegation group), so there is no one order of places to read last season from.',
      ZONES_NOTE,
    ]);
    expect(egypt.lastSeason).toEqual({ season: null, places: [-1, -1, -1] });

    const noTier = plan(withEgypt, 'E0').draft!;
    expect(noTier.level).toBe(1);
    expect(noTier.notes[0]).toBe('The source does not say which tier it is, so level 1 is used.');
    // The kept id is for the league the source calls Egypt's first tier, not for one it gives no tier for.
    expect(noTier).toMatchObject({ assetId: 4000, reserved: false });

    const old = plan(NO_PROJECT, 'OLD').draft!;
    expect(old.notes).toContain("Its clubs are those of 2025/26, the newest season in the file. The game's season starts in 2026.");
  });

  it('reads a season that ended in groups group after group, when a table of the whole season comes before them', () => {
    // The second league's 2025/26 as a split season: made-up, known, second-team, other; then the top two and the bottom two among themselves.
    const split: WorldData = {
      ...world,
      competitions: world.competitions.map((c) => (c.id !== 'test:T2' ? c : {
        ...c,
        seasons: c.seasons.map((s) => (s.season !== 2025 ? s : {
          ...s,
          tables: [
            { stage: 'Regular season', rows: s.tables[0]!.rows },
            { stage: 'Championship group', rows: [{ ...s.tables[0]!.rows[1]!, position: 1 }, { ...s.tables[0]!.rows[0]!, position: 2 }] },
            { stage: 'Relegation group', rows: [{ ...s.tables[0]!.rows[3]!, position: 1 }, { ...s.tables[0]!.rows[2]!, position: 2 }] },
          ],
        })),
      })),
    };
    const draft = plan(NO_PROJECT, 'T2', split).draft!;
    // The championship group: the club of the game won it, the made-up club was second. Then the relegation group.
    expect(draft.lastSeason).toEqual({ season: '2025/26', places: [first.teamId, -1, second.teamId, -1] });
    expect(draft.notes).toEqual([
      '2025/26 ended in 2 groups, so its final order is read group after group: Championship group, then Relegation group.',
      ZONES_NOTE,
    ]);
    expect(draft.madeLast).toEqual([]);
    // Egypt's two groups with no table of the whole season before them are not read: which is the top group is not said.
    expect(plan(withEgypt, 'E1').draft!.lastSeason.season).toBe(null);
  });

  it('uses reserved league ids only when they fit the FET range', () => {
    // "1336, then 9002 to 9004": the league is 1336, the second tier 9003. (9002 is the cup's, 9004 the third tier's.)
    expect(plan(withEgypt, 'E1').draft).toMatchObject({ parent: 'CAF/EGYP', country: 'Egypt', assetId: 1336, reserved: true, level: 1, teams: 3, clubs: [] });
    expect(plan(withEgypt, 'E2').draft).toMatchObject({ assetId: 4000, reserved: false, level: 2 });
    // Nothing else is handed one of them, so each is free until its own competition takes it.
    const ctx = workingCtx(buildWorking(base, withEgypt));
    expect(freeNumber(ctx, withEgypt, 9002)).toBe(9005);
    expect(freeNumber(ctx, withEgypt, 1336)).toBe(1337);
    // 9001 was kept for the league before, and is kept for nothing now.
    expect(freeNumber(ctx, withEgypt, 9001)).toBe(9001);
  });

  it('gives the first cup under Egypt the number kept for its cup, and no other design a number of Egypt', () => {
    expect(RESERVED_ASSET_IDS.map((r) => r.assetId)).toEqual([1336, 9002, 9003, 9004]);
    expect(FIRST_ASSET_ID).toBe(9005);
    expect([keptIdOf(111, { tier: 1 }), keptIdOf(111, 'cup'), keptIdOf(111, { tier: 2 }), keptIdOf(111, { tier: 3 })]).toEqual([1336, 9002, 9003, 9004]);
    // No fourth tier is kept, and no other nation has anything kept.
    expect([keptIdOf(111, { tier: 4 }), keptIdOf(14, 'cup'), keptIdOf(14, { tier: 1 })]).toEqual([null, null, null]);

    const ctx = workingCtx(buildWorking(base, withEgypt));
    const cup = newDesign(ctx, withEgypt, 'cup', 'CAF/EGYP');
    expect(numbersOf(cup)).toEqual([9002]);
    // The next cup under Egypt gets the first number after the ones that are kept, and so does a cup anywhere else.
    const withCup: ProjectState = { ...withEgypt, designs: [cup] };
    expect(numbersOf(newDesign(workingCtx(buildWorking(base, withCup)), withCup, 'cup', 'CAF/EGYP'))).toEqual([9005]);
    expect(numbersOf(newDesign(ctx, withEgypt, 'cup', 'UEFA/SCOT'))).toEqual([9005]);
    // It is the Cup format that gets it: a group cup under Egypt does not.
    expect(numbersOf(newDesign(ctx, withEgypt, 'groupsKnockout', 'CAF/EGYP'))).toEqual([9005]);
    // A league that is made by hand gets none of them either: a league's number is kept for the import.
    expect(numbersOf(newDesign(ctx, withEgypt, 'league', 'CAF/EGYP'))).toEqual([4000]);
  });

  it('says why a competition cannot be imported', () => {
    expect(plan(NO_PROJECT, 'CUP').blocker).toEqual({ code: 'kind', text: 'Only a league can be imported. Anything else is put together in the Builder.' });
    expect(plan(NO_PROJECT, 'W1').blocker).toEqual({ code: 'women', text: "A women's league cannot be imported yet: the league CompForge writes is a men's league." });
    expect(plan(NO_PROJECT, 'Z1').blocker).toEqual({ code: 'nation-missing', text: "The game's database has no nation for Nowhere, so there is nowhere to put it." });
    // Egypt is in the game's database only: it is built on the World screen first.
    expect(plan(NO_PROJECT, 'E1').blocker).toEqual({
      code: 'nation-unbuilt', nationId: 111, text: 'Egypt is not in compdata yet. Build it on the World screen first: the league goes under it.',
    });
    expect(plan(NO_PROJECT, 'ONE').blocker).toEqual({ code: 'clubs', text: 'The file lists 1 club for it, and a league needs at least 2.' });
    // The game has a league at that tier of the country: its clubs are not CompForge's to change yet.
    const top = [...stock.leagues.values()].find((l) => l.countryId === nation.nationId && !l.women && l.level === 1)!;
    expect(plan(NO_PROJECT, 'T1').blocker).toEqual({
      code: 'tier-taken',
      text: `${dbNationName(stock, nation.nationId)} already has a league at tier 1 in the game: ${leagueName(stock, top.id)} (league ${top.id}). `
        + 'CompForge adds leagues; changing the clubs of one that is already there is not built yet.',
    });
    for (const p of [plan(NO_PROJECT, 'CUP'), plan(NO_PROJECT, 'T1')]) {
      expect(p.draft).toBe(null);
      expect(applyImport(NO_PROJECT, world, p)).toBe(null);
    }
    // More clubs than a league of the game holds.
    const tight = planImport(stock, NO_PROJECT, world, 'test:T2', { ...DEFAULT_LIMITS, maxTeamsPerLeague: 3 })!;
    expect(tight.blocker).toEqual({ code: 'too-many', text: 'It has 4 clubs, and a league of the game holds 3 at most.' });
    expect(planImport(stock, NO_PROJECT, world, 'test:nothing')).toBe(null);
  });
});

describe('importing a league', () => {
  it('makes a league design with its own league, its clubs of the game and last season', () => {
    const { state, id, design } = imported(NO_PROJECT, 'T2');
    expect(id).toBe('d1');
    expect(design).toEqual({
      id: 'd1', kind: 'league', parent: nationPath, name: 'Second league',
      options: {
        assetId: 4000, teams: 4, games: 3, zones: NO_ZONES, recordPlaces: 4, season: SEASON.JUL, yearReal: 2026,
        lastSeason: [-1, first.teamId, -1, second.teamId],
      },
      league: { level: tier, clubs: [first.teamId, second.teamId] },
      imported: {
        competition: 'test:T2', country: 'AA', source: 'test', season: '2026/27', clubs: 4, teams: [first.teamId, second.teamId],
        flagged: [{ id: 'test:second-team', name: `${first.name} II`, why: 'review' }, { id: 'test:made-up', name: 'Zzyzx Qwertyuiop', why: 'missing' }],
        lastSeason: '2025/26',
      },
    });

    const working = buildWorking(base, state);
    expect(working.designs).toEqual([{ id: 'd1', path: `${nationPath}/C4000`, paths: [`${nationPath}/C4000`], error: null }]);
    // CompForge writes the league: its row, and its two clubs moved to it.
    expect(working.leagues).toHaveLength(1);
    expect(working.leagues[0]).toMatchObject({ design: 'd1', leagueId: 4000, error: null, spec: { leagueId: 4000, countryId: nation.nationId, level: tier, clubs: [first.teamId, second.teamId] } });
    expect(working.operations.map((o) => o.op)).toEqual(['addLeague', 'addCompetition']);
    // Last season in initteams: an empty place where the club is not in the game.
    const comp = resolvePath(working.model, `${nationPath}/C4000`)!;
    expect(working.model.rows.initteams.filter((r) => r[0] === String(comp)).map((r) => `${r[1]}:${r[2]}`)).toEqual([
      '0:-1', `1:${first.teamId}`, '2:-1', `3:${second.teamId}`,
    ]);
    // Two clubs for four places: the validator holds the export until the others exist. Nothing was made up to fill the table.
    expect(working.issues.filter((i) => i.code === 'league.clubs' && i.id === comp)).toHaveLength(1);
    expect(working.files).toBe(null);
    // The project file reads back as it was written.
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it('Egypt: built first, then its top league under asset id 1336 with every club flagged', () => {
    const { state, design } = imported(withEgypt, 'E1');
    expect(design).toMatchObject({
      id: 'd1', kind: 'league', parent: 'CAF/EGYP', name: 'Example premier league',
      options: { assetId: 1336, teams: 3, games: 2, recordPlaces: 3, lastSeason: [-1, -1, -1] },
      league: { level: 1, clubs: [] },
      imported: { competition: 'test:E1', country: 'EG', season: '2026/27', clubs: 3, teams: [], lastSeason: null },
    });
    expect(design.imported!.flagged.map((f) => `${f.name}: ${f.why}`)).toEqual(['Example Nile: missing', 'Example Delta: missing', 'Example Canal: missing']);

    const working = buildWorking(base, state);
    expect(working.designs).toEqual([{ id: 'd1', path: 'CAF/EGYP/C1336', paths: ['CAF/EGYP/C1336'], error: null }]);
    expect(working.leagues[0]).toMatchObject({ leagueId: 1336, error: null, spec: { leagueId: 1336, countryId: 111, level: 1, clubs: [] } });
    // The league is written with no club in it, and the validator says so: nothing can be exported yet.
    const comp = resolvePath(working.model, 'CAF/EGYP/C1336')!;
    expect(working.issues.filter((i) => i.sev === 'error').map((i) => i.code)).toEqual(['league.empty']);
    expect(working.files).toBe(null);
    // Every place the league keeps for next season has its row, empty for now.
    expect(working.model.rows.initteams.filter((r) => r[0] === String(comp)).map((r) => r[2])).toEqual(['-1', '-1', '-1']);
    expect(working.model.rows.tasks.filter((r) => r[0] === String(comp) && r[2] === 'UpdateTable')).toHaveLength(3);
    // Its names go to FET: the competition's and the league's two (CLAUDE.md section 4.9).
    expect(working.strings).toEqual(expect.arrayContaining([
      ['TrophyName_Abbr15_1336', 'Example premier league'], ['LeagueName_1336', 'Example premier league'], ['LeagueName_Abbr15_1336', 'Example premier league'],
    ]));

    // The next league of Egypt gets a free ID in the FET range, and sits beside it.
    const both = imported(state, 'E2');
    expect(both.design).toMatchObject({ id: 'd2', parent: 'CAF/EGYP', options: { assetId: 4000 }, league: { level: 2 } });
    expect(buildWorking(base, both.state).designs.map((d) => d.error)).toEqual([null, null]);
  });

  it('a league made by hand that took 1336 leaves the import the next free number', () => {
    const byHand = projectOf([['league', nationPath, options({ assetId: 1336 })]], base);
    const state: ProjectState = { ...byHand, nations: [EGYPT] };
    expect(plan(state, 'E1').draft).toMatchObject({ assetId: 4000, reserved: false });
  });
});

describe('a league that is already imported', () => {
  const start = imported(NO_PROJECT, 'T2');

  it('is known as the design it is, and is not imported twice', () => {
    const again = plan(start.state, 'T2');
    expect(again.blocker).toBe(null);
    expect(again.existing).toEqual({ id: 'd1', name: 'Second league', was: 2, changed: false, changes: [] });
    // Its own league is not in its way, and its clubs are where it put them.
    expect(again.draft).toMatchObject({ assetId: 4000, clubs: [first.teamId, second.teamId], leaves: [] });
    const same = applyImport(start.state, world, again)!;
    expect(same.id).toBe('d1');
    expect(same.state.designs).toEqual(start.state.designs);
    // Another league of that tier is in its way now: the one this project wrote.
    const other = { ...world, competitions: world.competitions.map((c) => (c.id === 'test:OLD' ? { ...c, tier } : c)) };
    expect(plan(start.state, 'OLD', other).blocker).toMatchObject({ code: 'tier-taken' });
  });

  it('is brought up to date when somebody says which club a club is', () => {
    // In the Builder since: a club put in by hand, another format, another name.
    const byHand = [...stock.teams.keys()].find((t) => ![first.teamId, second.teamId, third.teamId].includes(t))!;
    const edited = updateDesign(start.state, 'd1', (d) => ({
      ...d, name: 'My second league', options: { ...d.options, games: 1 }, league: { ...d.league, clubs: [...(d.league?.clubs ?? []), byHand] },
    }) as Design);

    // The second team turns out to be a club of the game; the made-up club stays out.
    const news = decided('second-team', third.teamId);
    const p = plan(edited, 'T2', news);
    // The panel says what bringing it up to date would change.
    expect(p.existing).toEqual({
      id: 'd1', name: 'My second league', was: 2, changed: true,
      changes: [
        'When it was imported 2 of its clubs were in the game; now 3 of 4 are.',
        `Last season (2025/26): its first 4 places are an empty place, ${teamName(stock, first.teamId)}, ${teamName(stock, third.teamId)}, ${teamName(stock, second.teamId)}.`,
      ],
    });
    const { state, id } = applyImport(edited, news, p)!;
    expect(id).toBe('d1');
    expect(state.designs).toHaveLength(1);
    const design = state.designs[0]!;
    expect(design).toMatchObject({
      id: 'd1', name: 'My second league',
      options: { assetId: 4000, teams: 4, games: 1, recordPlaces: 4, lastSeason: [-1, first.teamId, third.teamId, second.teamId] },
      // The new club comes after what was there, and the club that was put in by hand stays.
      league: { level: tier, clubs: [first.teamId, second.teamId, byHand, third.teamId] },
      imported: { teams: [first.teamId, third.teamId, second.teamId], flagged: [{ id: 'test:made-up', name: 'Zzyzx Qwertyuiop', why: 'missing' }] },
    });
    expect(plan(state, 'T2', news).existing).toMatchObject({ was: 3, changed: false });

    // And a club that turns out not to be in the game leaves the league again.
    const gone = decided('other', null);
    const back = applyImport(start.state, gone, plan(start.state, 'T2', gone))!.state.designs[0]!;
    expect(back.league).toEqual({ level: tier, clubs: [first.teamId] });
    expect(back.imported).toMatchObject({ teams: [first.teamId], flagged: [{ why: 'review' }, { why: 'missing' }, { id: 'test:other', why: 'missing' }] });
    expect(back.kind === 'league' && back.options.lastSeason).toEqual([-1, first.teamId, -1, -1]);
    expect(plan(start.state, 'T2', gone).existing!.changes).toEqual([
      'When it was imported 2 of its clubs were in the game; now 1 of 4 is.',
      `Last season (2025/26): its first 4 places are an empty place, ${teamName(stock, first.teamId)}, an empty place, an empty place.`,
    ]);
  });

  it('says what else is not as the world database has it', () => {
    const p = (data: WorldData): string[] => plan(start.state, 'T2', data).existing!.changes;
    const t2 = (change: (c: WorldData['competitions'][number]) => WorldData['competitions'][number]): WorldData =>
      ({ ...world, competitions: world.competitions.map((c) => (c.id === 'test:T2' ? change(c) : c)) });
    // Another club of the game in a club's place: the same number of them, not the same clubs.
    expect(p(decided('other', third.teamId))).toEqual([
      'Its clubs of the game are not the same clubs as when it was imported.',
      `Last season (2025/26): its first 4 places are an empty place, ${teamName(stock, first.teamId)}, an empty place, ${teamName(stock, third.teamId)}.`,
    ]);
    // Only what is said about a club that is left out: the second team is not in the game after all.
    expect(p(decided('second-team', null))).toEqual(['What is said about the clubs that are left out has changed: 2 clubs are flagged now.']);
    // A newer season in the file, and a season with another number of clubs.
    const newer = t2((c) => ({ ...c, seasons: [{ ...c.seasons[0]!, season: 2027, label: '2027/28' }, ...c.seasons.slice(1)] }));
    expect(p(newer)).toEqual(['Its clubs were those of 2026/27; the newest season in the file is 2027/28.']);
    const fewer = t2((c) => ({ ...c, seasons: c.seasons.map((s) => (s.season === 2026 ? { ...s, clubs: s.clubs.filter((id) => id !== 'test:made-up') } : s)) }));
    expect(p(fewer)).toEqual([
      'What is said about the clubs that are left out has changed: 1 club is flagged now.',
      'The file lists 3 clubs for it now, and listed 4 when it was imported.',
      `Last season (2025/26): its first 3 places are an empty place, ${teamName(stock, first.teamId)}, an empty place.`,
    ]);
    // The file has no final order any more.
    const noTable = t2((c) => ({ ...c, seasons: c.seasons.map((s) => (s.season === 2025 ? { ...s, tables: [] } : s)) }));
    expect(p(noTable)).toEqual(['The file has no final order of last season to read today, so the places kept from last season start empty.']);
  });

  it('two clubs of the file that are the same club of the game: the second is flagged', () => {
    const twice = decided('second-team', first.teamId);
    const draft = plan(NO_PROJECT, 'T2', twice).draft!;
    expect(draft.clubs).toEqual([first.teamId, second.teamId]);
    expect(draft.flagged).toEqual([{ id: 'test:second-team', name: `${first.name} II`, why: 'taken' }, { id: 'test:made-up', name: 'Zzyzx Qwertyuiop', why: 'missing' }]);
    // Last season it was 2nd and 3rd: one place for the one club.
    expect(draft.lastSeason.places).toEqual([-1, first.teamId, -1, second.teamId]);
  });

  it('a table whose size was changed in the Builder is left alone; an untouched one follows the source', () => {
    const bigger = {
      ...world,
      clubs: decided('second-team', third.teamId).clubs,
      competitions: world.competitions.map((c) => (c.id === 'test:T2'
        ? { ...c, seasons: c.seasons.map((s) => (s.season === 2026 ? { ...s, clubs: [...s.clubs, 'test:third'] } : s)) }
        : c)),
    };
    const followed = applyImport(start.state, bigger, plan(start.state, 'T2', bigger))!.state.designs[0]!;
    expect(followed.kind === 'league' && followed.options.teams).toBe(5);
    expect(followed.imported).toMatchObject({ clubs: 5 });

    const resized = updateDesign(start.state, 'd1', options({ teams: 2, recordPlaces: 2 }));
    const kept = applyImport(resized, bigger, plan(resized, 'T2', bigger))!.state.designs[0]!;
    expect(kept.kind === 'league' && [kept.options.teams, kept.options.recordPlaces]).toEqual([2, 2]);
  });
});

describe('a saved project', () => {
  it('keeps where a design came from, and drops what is not in shape', () => {
    const { state } = imported(NO_PROJECT, 'T2');
    const raw = JSON.parse(JSON.stringify(state)) as { designs: Record<string, unknown>[] };
    raw.designs[0]!.imported = {
      competition: 'test:T2', country: 'AA', season: '2026/27', teams: [1, 1, 'x', 2.5, 7],
      flagged: [{ id: 'a', name: 'A', why: 'missing' }, { id: 'b', name: 'B', why: 'nonsense' }, 7, { id: 'c', why: 'review' }],
    };
    expect(parseProjectState(raw).designs[0]!.imported).toEqual({
      competition: 'test:T2', country: 'AA', source: '', season: '2026/27', clubs: 1, teams: [1, 7], flagged: [{ id: 'a', name: 'A', why: 'missing' }], lastSeason: null,
    });
    raw.designs[0]!.imported = { competition: 7 };
    expect('imported' in parseProjectState(raw).designs[0]!).toBe(false);
    raw.designs[0]!.imported = 'yes';
    expect('imported' in parseProjectState(raw).designs[0]!).toBe(false);
  });
});

it('skips database and language IDs, then wraps below 4000 rather than crossing the FET limit', () => {
  const leagueIds = new Set(stock.db.leagueIds);
  const strings = new Map(stock.db.strings);
  const ctx = { ...stock, db: { ...stock.db, leagueIds, strings } };
  leagueIds.add(4000);
  strings.set('LeagueName_4001', 'Already named');
  expect(freeLeagueId(ctx, NO_PROJECT)).toBe(4002);
  for (let id = 4002; id <= 4094; id++) leagueIds.add(id);
  expect(freeLeagueId(ctx, NO_PROJECT)).toBe(3999);
});
