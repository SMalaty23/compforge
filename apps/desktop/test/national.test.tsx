/**
 * National teams and groups in a project (src/project/national.ts; Samer, 9 Dec 2026): a national team
 * made from a list of the world database, a group made at once, the project built with them, and a cup
 * of Africa's national teams made in the Builder from the group, checked by the validator and played over
 * two seasons by the dry run. The lists are made of the game's own players and of made-up ones: no page
 * of any website is in here.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { builtInGroups, columnIndex, nationPlayers, resolvePath, slotCount, teamsOfGroup, type WorldData, type WorldNationalPlayer, type WorldNationalTeam } from '@compforge/engine';
import { Screens } from '../src/App.tsx';
import { DEFAULT_QUALIFIERS, fcNations, groupsKnockoutFromOptions, simulate } from '@compforge/engine';
import { createCtx, type Ctx } from '../src/model/context.ts';
import { exportDryRun } from '../src/model/simulate.ts';
import { newDesign } from '../src/project/defaults.ts';
import { EMPTY_PROJECT, parseProjectState, type Design, type ProjectState } from '../src/project/design.ts';
import { exportBlocker, planExport } from '../src/project/export.ts';
import { dressedTeams, NATIONAL_DESIGN, planKits } from '../src/project/kits.ts';
import {
  allGroups, makeNationalTeam, makeNationalTeams, nationOfTeam, nationRows, nextGroupId, planNationalTeam, remakeNationalTeam, unmakeNationalTeam, withGroup, withoutGroup,
} from '../src/project/national.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { builderHref, nationalHref, parseHash } from '../src/router.ts';
import type { WorldUi } from '../src/ui/Import.tsx';
import { NO_SCRAPER, type ScraperUi } from '../src/ui/Reading.tsx';
import { NO_OFFER, NO_READING, type OfferedCountry, type ReadingState } from '../src/workspace/world.ts';
import { clubWorkspace } from './helpers.ts';
import { visibleText } from './render.ts';

const base = clubWorkspace();
const SENEGAL = 136;
const NIGERIA = 133;
const KUWAIT = 168;
const SUDAN = 141;
const IVORY = 108;

/** Days from 14 October 1582 as an ISO date: how a list writes a birth date the game keeps. */
const iso = (day: number): string => new Date(Date.UTC(1582, 9, 14) + day * 86_400_000).toISOString().slice(0, 10);

/** The nation's best players of the game, as a list writes them. */
function fromGame(nation: number, count: number): WorldNationalPlayer[] {
  return nationPlayers(base.db, nation).sort((a, b) => b.overall - a.overall).slice(0, count).map((p, i) => ({
    called: 'current', name: p.shown, number: i + 1, position: p.group, born: iso(p.born), caps: 40 - i, goals: 0, club: 'Somewhere', clubArticle: null, sourceId: null,
  }));
}

/** Made-up players nobody of the game is. */
function madeUp(count: number, from = 1, called: 'current' | 'recent' = 'current'): WorldNationalPlayer[] {
  const positions = ['GK', 'GK', 'GK', 'DF', 'DF', 'DF', 'DF', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW', 'FW', 'FW', 'FW'] as const;
  return Array.from({ length: count }, (_, i) => ({
    called, name: `Testo Player${from + i}`, number: called === 'current' ? from + i : null, position: positions[i % positions.length]!, born: '1999-01-01',
    caps: 30 - i, goals: 0, club: 'Testland FC', clubArticle: null, sourceId: null,
  }));
}

function team(countryId: string, name: string, squad: WorldNationalPlayer[], more: Partial<WorldNationalTeam> = {}): WorldNationalTeam {
  return { id: `test:${countryId}`, countryId, name, fifaCode: null, confederation: 'CAF', zone: null, url: null, fifaRank: null, captain: null, colors: [], squad, ...more };
}

const world: WorldData = {
  countries: [], competitions: [], clubs: [],
  nationalTeams: [
    team('SN', 'Senegal', [...fromGame(SENEGAL, 20), ...madeUp(3, 30)], { fifaCode: 'SEN', fifaRank: 18, colors: ['#ffffff', '#00924f'] }),
    team('NG', 'Nigeria', madeUp(5, 40), { fifaCode: 'NGA' }),
    team('KW', 'Kuwait', madeUp(23, 60), { fifaCode: 'KUW', confederation: 'AFC' }),
    team('SD', 'Sudan', madeUp(23, 90), { fifaCode: 'SDN' }),
  ],
};

function at(state: ProjectState): { working: Working; ctx: Ctx } {
  const working = buildWorking(base, state);
  return { working, ctx: createCtx(working.model, working.db, working.nameOverrides, working.groups) };
}

describe('national teams: one made from the world database', () => {
  it('ties a team of the world database to its nation of the game', () => {
    const { ctx } = at(EMPTY_PROJECT);
    expect(world.nationalTeams!.map((t) => nationOfTeam(ctx, t))).toEqual([SENEGAL, NIGERIA, KUWAIT, SUDAN]);
    expect(nationOfTeam(ctx, { countryId: 'GB-SCT', name: 'Scotland' })).toBe(42);
  });

  it('plans Senegal with the id the strings name, its players of the game and the three it makes', () => {
    const { ctx } = at(EMPTY_PROJECT);
    const plan = planNationalTeam(ctx, EMPTY_PROJECT, world, SENEGAL);
    expect(plan.error).toBeNull();
    expect([plan.teamId, plan.idFrom, plan.inStrings, plan.names?.full]).toEqual([1667, 'strings', true, 'Senegal']);
    // Its 23, and the nation's best players of the game stand in where its eleven and bench need more outfield players.
    expect(plan.members.length).toBeGreaterThanOrEqual(23);
    expect(plan.members.filter((m) => m.from !== 'game')).toHaveLength(23);
    expect(plan.members.filter((m) => !m.existing).map((m) => m.name).sort()).toEqual(['Testo Player30', 'Testo Player31', 'Testo Player32']);
    // Made players are rated like real players, around the middle of its players of the game.
    expect(plan.members.filter((m) => !m.existing).every((m) => m.overall !== null)).toBe(true);
    expect(plan.spec?.fifaRank).toBe(18);
    // Its colours are its first kit's as its article draws it, as a made club's are.
    expect(plan.spec?.colors).toEqual(['#ffffff', '#00924f']);
    expect(planNationalTeam(ctx, EMPTY_PROJECT, world, NIGERIA).spec?.colors).toBeUndefined();
  });

  it('asks for an id where the strings name none, and takes the one picked', () => {
    const { ctx } = at(EMPTY_PROJECT);
    const plan = planNationalTeam(ctx, EMPTY_PROJECT, world, SUDAN);
    expect(plan.teamId).toBeNull();
    expect(plan.error).toBe("The game's language strings name no team for Sudan. Pick its team id, or take the next free one, 20000.");
    expect(planNationalTeam(ctx, EMPTY_PROJECT, world, SUDAN, { teamId: 1395 }).error).toBe('Team id 1395 is in use already. Pick another.');
    const picked = planNationalTeam(ctx, EMPTY_PROJECT, world, SUDAN, { teamId: 90000 });
    expect([picked.error, picked.teamId, picked.inStrings, picked.names?.abbr3]).toEqual([null, 90000, false, 'SDN']);
    // Nobody of Sudan is in the game: all 23 are made.
    expect(picked.members.filter((m) => m.existing)).toEqual([]);
  });

  it('builds the project with it: its rows, its names, and an export that writes them', () => {
    const made = makeNationalTeam(at(EMPTY_PROJECT).ctx, EMPTY_PROJECT, world, SENEGAL);
    expect(made.ok).toBe(true);
    const state = (made as { state: ProjectState }).state;
    const { working, ctx } = at(state);
    expect(working.nationalTeams).toEqual([{ source: 'test:SN', teamId: 1667, nation: SENEGAL, name: 'Senegal', players: state.nationalTeams![0]!.spec.squad.length, error: null }]);
    expect(working.operations.map((op) => op.op)).toEqual(['addNationalTeam']);
    expect(working.counts.errors).toBe(0);
    expect(exportBlocker(working)).toBeNull();
    // The men's international friendly has a place for it too: 52 where stock has 51, one more line of standings.txt.
    expect(slotCount(working.model, resolvePath(working.model, 'C900/S1/G1')!)).toBe(52);
    expect(working.added).toContainEqual({ file: 'standings', lines: 1 });
    // Its names are the game's own, so nothing is added in FET.
    expect(working.strings.filter(([key]) => key.startsWith('TeamName_1667'))).toEqual([]);
    expect(ctx.teams.get(1667)?.name).toBe('Senegal');
    const check = planExport(base, state, working, new Date(2026, 11, 9, 12, 0, 0));
    if (!check.ok) throw new Error(check.reason);
    expect(check.plan.files.map((f) => f.name)).toEqual(expect.arrayContaining(['squadfiles/teams.txt', 'squadfiles/teamnationlinks.txt', 'squadfiles/players.txt', 'crests.json', 'project.json']));
    // A saved project brings it back.
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    // Another level makes its players again; taking it out leaves the project as it was.
    const again = remakeNationalTeam(ctx, state, world, 'test:SN', { level: 70 });
    expect(again.ok && again.state.nationalTeams![0]!.level).toBe(70);
    expect(unmakeNationalTeam(state, 'test:SN')).toEqual(EMPTY_PROJECT);
  });

  it('wears the kits of the team it is made like until it has its own, on the Kits screen like a made club', () => {
    const state = (makeNationalTeam(at(EMPTY_PROJECT).ctx, EMPTY_PROJECT, world, SENEGAL) as { state: ProjectState }).state;
    expect(dressedTeams(state).map((t) => [t.design, t.teamId, t.league])).toEqual([[NATIONAL_DESIGN, 1667, 'National teams']]);
    const { working, ctx } = at(state);
    expect(planKits(ctx, state, working).clubs.map((c) => [c.name, c.kits.length, c.error])).toEqual([['Senegal', 0, null]]);
    // Its kits are generated in its own colours, white and green, as a made club's are in the source's.
    expect(dressedTeams(state)[0]!.colors).toEqual(['#ffffff', '#00924f']);
    const teams = working.db!.tables.get('teams')!;
    const row = teams.rows.find((r) => r[columnIndex(teams, 'teamid')] === '1667')!;
    expect(['teamcolor1r', 'teamcolor1g', 'teamcolor1b', 'teamcolor2r', 'teamcolor2g', 'teamcolor2b'].map((c) => row[columnIndex(teams, c)])).toEqual(['255', '255', '255', '0', '146', '79']);
  });
});

describe('national teams: a group made at once', () => {
  it('makes every nation of a group it can, with ids from the strings or from the one given', () => {
    const { ctx } = at(EMPTY_PROJECT);
    const without = makeNationalTeams(ctx, EMPTY_PROJECT, world, [SENEGAL, NIGERIA, SUDAN, 103]);
    // Cameroon (103) has a team already; Sudan's id is not in the strings and no id was given.
    expect(without.made).toEqual(['Senegal', 'Nigeria']);
    expect(without.failed).toEqual([{ name: 'Sudan', why: 'the language strings name no team for it, and no id to start from was given ("Use the next free ids")' }]);
    const all = makeNationalTeams(ctx, EMPTY_PROJECT, world, [SENEGAL, NIGERIA, SUDAN, KUWAIT], 90000);
    expect(all.made).toEqual(['Senegal', 'Nigeria', 'Sudan', 'Kuwait']);
    expect(all.state.nationalTeams!.map((t) => [t.names.full, t.spec.teamId])).toEqual([['Senegal', 1667], ['Nigeria', 1393], ['Sudan', 90000], ['Kuwait', 111392]]);
    // No player is in two of them, and every made player has an id of his own.
    const ids = all.state.nationalTeams!.flatMap((t) => t.spec.squad.map((p) => p.playerId));
    expect(new Set(ids).size).toBe(ids.length);
    const { working } = at(all.state);
    expect(working.nationalTeams.every((t) => t.error === null)).toBe(true);
    expect(working.counts.errors).toBe(0);
    // Sudan's four names are not in the game's strings: they go to strings_to_add.txt.
    expect(working.strings.filter(([key]) => key.startsWith('TeamName_') && key.endsWith('_90000') || key === 'TeamName_90000')).toHaveLength(4);
  });
});

describe('groups of nations', () => {
  it('has the confederations and "Arab" built in, and the project\'s own after them', () => {
    const state = withGroup(EMPTY_PROJECT, { id: nextGroupId(EMPTY_PROJECT), name: 'West Africa', nations: [SENEGAL, NIGERIA, SENEGAL] });
    expect(state.groups).toEqual([{ id: 'g1', name: 'West Africa', nations: [SENEGAL, NIGERIA] }]);
    expect(nextGroupId(state)).toBe('g2');
    const { ctx } = at(state);
    expect(allGroups(ctx).map((g) => g.id)).toEqual(['conf:UEFA', 'conf:CAF', 'conf:AFC', 'conf:CONMEBOL', 'conf:CONCACAF', 'conf:OFC', 'arab', 'all', 'g1']);
    expect(parseHash(nationalHref('all'))).toMatchObject({ group: 'all' });
    const rows = nationRows(ctx, state, world, allGroups(ctx).find((g) => g.id === 'g1')!);
    expect(rows.map((r) => [r.name, r.team, r.world?.id])).toEqual([['Senegal', null, 'test:SN'], ['Nigeria', null, 'test:NG']]);
    expect(withoutGroup(state, 'g1')).toEqual(EMPTY_PROJECT);
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});

describe('a cup of Africa\'s national teams, made in the Builder from the group', () => {
  // Senegal and Nigeria from their lists, Côte d'Ivoire from its players of the game (no list), with the five the game has: eight.
  const made = makeNationalTeams(at(EMPTY_PROJECT).ctx, EMPTY_PROJECT, world, [SENEGAL, NIGERIA, IVORY]);
  const teams = (() => {
    const { ctx } = at(made.state);
    return teamsOfGroup(ctx.db, builtInGroups(ctx.db).find((g) => g.id === 'conf:CAF')!);
  })();

  it('takes the group\'s eight national teams by name', () => {
    expect(made.made).toEqual(['Senegal', 'Nigeria', "Côte d'Ivoire"]);
    expect(teams).toHaveLength(8);
  });

  it('validates, and plays two seasons in the dry run with nothing to fix', () => {
    const { ctx } = at(made.state);
    const design = newDesign(ctx, made.state, 'groupsKnockout', 'CAF');
    const cup = {
      ...design, name: 'Africa Cup',
      options: { ...design.options, fill: [{ teams }], groups: 2, groupSize: 4, games: 1, through: 'crossed' },
    } as Design;
    const state: ProjectState = { ...made.state, designs: [cup] };
    const { working, ctx: after } = at(state);
    expect(working.designs.map((d) => d.error)).toEqual([null]);
    expect(working.issues.filter((i) => i.sev === 'error')).toEqual([]);
    // The one warning is its name, which is not in FET yet, as for every competition designed here.
    expect(working.issues.filter((i) => i.sev === 'warn').map((i) => [i.code, i.msg])).toEqual([['name.missing', expect.stringContaining('TrophyName_Abbr15_9005 is not in the language database')]]);
    const dry = exportDryRun(after);
    expect(dry).toEqual({ problems: 0, warnings: 0, lines: [] });
    // Its pot is filled by the eight teams of the group, by name (FillWithTeam), as the World Cup's are.
    const comp = String(resolvePath(working.model, working.designs[0]!.path!));
    const fills = working.model.rows.tasks.filter((r) => r[0] === comp && r[2] === 'FillWithTeam');
    expect(fills.map((r) => Number(r[5]))).toEqual(teams);
  });
});

it('builds one AFCON for all 54 CAF nations, exports it and plays qualifying through the final', () => {
  const ctx = at(EMPTY_PROJECT).ctx;
  const caf = builtInGroups(ctx.db).find(g => g.id === 'conf:CAF')!;
  const nationalTeams = fcNations(ctx.db).filter(n => caf.nations.includes(n.nationId))
    .map(n => team(n.iso2!, n.name, madeUp(23)));
  const made = makeNationalTeams(ctx, EMPTY_PROJECT, { ...world, nationalTeams }, caf.nations, 21000);
  expect(made.failed).toEqual([]);
  const ready = at(made.state).ctx;
  const teams = teamsOfGroup(ready.db, caf);
  expect(new Set(teams).size).toBe(54);
  const draft = newDesign(ready, made.state, 'groupsKnockout', 'CAF');
  if (draft.kind !== 'groupsKnockout') throw Error('Expected a group cup');
  const options = { ...draft.options, fill: [{ teams }], qualifiers: DEFAULT_QUALIFIERS };
  expect(() => groupsKnockoutFromOptions({ ...options, qualifiers: { ...DEFAULT_QUALIFIERS, finalsDay: 625 } })).toThrow(/after the last/);
  const state = parseProjectState(JSON.parse(JSON.stringify({
    ...made.state, designs: [{ ...draft, name: 'Africa Cup of Nations', options }],
  })));
  const { working, ctx: after } = at(state);
  const inspector = visibleText(renderToString(<Screens ws={base} ctx={after} route={parseHash(builderHref(draft.id))}
    memory={{ world: null, competition: null }} project={{ state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} }} />));
  expect(inspector).toContain('6 groups of 5 and 6 groups of 4 play home and away');
  expect(inspector).toContain('Who enters qualifying');
  expect(working.designs.map(d => d.error)).toEqual([null]);
  expect(working.issues.filter(i => i.sev === 'error')).toEqual([]);
  expect(planExport(base, state, working, new Date()).ok).toBe(true);
  const path = working.designs[0]!.path!;
  const id = resolvePath(working.model, path)!;
  const simulation = simulate(working.model, working.db, { seasons: 2, seed: 27 });
  const [season, next] = simulation.seasons;
  expect(next!.comps.get(id)?.status).toBe('not-due');
  expect(season!.comps.get(id)?.status).toBe('played');
  expect(season!.findings.filter(f => f.comp === id && f.sev !== 'info')).toEqual([]);
  const games = season!.matches.filter(m => m.comp === id);
  const qualifying = games.filter(m => m.stage === resolvePath(working.model, path + '/S2'));
  expect(qualifying).toHaveLength(192);
  expect(new Set(qualifying.flatMap(m => [m.home, m.away]))).toEqual(new Set(teams));
  expect(Math.max(...qualifying.map(m => m.day!))).toBe(625);
  const topTwo = [...new Set(qualifying.map(m => m.group))].flatMap(g => season!.groups.get(g)!.order.slice(0, 2));
  const finals = games.filter(m => m.day! >= DEFAULT_QUALIFIERS.finalsDay);
  expect(finals).toHaveLength(51);
  expect(new Set(finals.flatMap(m => [m.home, m.away]))).toEqual(new Set(topTwo));
  expect(new Set(topTwo).size).toBe(24);
  expect(topTwo).toContain(season!.comps.get(id)?.champion);
  expect(finals.at(-1)!.day).toBe(DEFAULT_QUALIFIERS.finalsDay + 31);
}, 120_000);

describe('the National teams screen', () => {
  const ui: WorldUi = { state: { step: 'done', load: { state: 'ready', file: 'world.db', world } }, busy: null, error: null, onReload: () => {}, onDecide: () => {} };

  function page(hash: string, state: ProjectState = EMPTY_PROJECT): string {
    const { working, ctx } = at(state);
    return visibleText(renderToString(
      <Screens
        ws={base} ctx={ctx} route={parseHash(hash)} memory={{ world: null, competition: null }} world={ui}
        project={{ state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} }}
      />,
    ));
  }

  it('lists a group\'s nations with their teams, and opens one to make', () => {
    const text = page(nationalHref('conf:CAF', SENEGAL));
    expect(text).toContain('CAF (Africa)');
    expect(text).toContain('54 nations · 5 in the game');
    expect(text).toContain('Cameroon');
    expect(text).toContain('Senegal: make its national team');
    expect(text).toContain('The game\'s strings name team 1667 "Senegal"');
    expect(text).toContain('Make it');
    expect(text).toContain('Make the 49 national teams');
  });

  it('shows a made team with its squad, and where its kits are', () => {
    const state = (makeNationalTeam(at(EMPTY_PROJECT).ctx, EMPTY_PROJECT, world, SENEGAL) as { state: ProjectState }).state;
    const text = page(nationalHref('conf:CAF', SENEGAL), state);
    expect(text).toContain('Senegal: made here');
    expect(text).toContain('Team 1667, made like');
    expect(text).toContain('Testo Player30');
    expect(text).toContain('Its names are the game\'s own strings.');
  });

  it('shows fillers in a made team\'s squad, and offers to fill a team made before them up to 26 (Samer, 10 Dec 2026)', () => {
    // Sudan: its 23 of the list, nobody of the game, and fillers up to 26.
    const state = (makeNationalTeam(at(EMPTY_PROJECT).ctx, EMPTY_PROJECT, world, SUDAN, { teamId: 90000 }) as { state: ProjectState }).state;
    const sudan = state.nationalTeams![0]!;
    const reserves = sudan.members.filter((m) => m.from === 'filler' && !m.plays);
    expect(sudan.members).toHaveLength(26);
    expect(reserves.length).toBeGreaterThanOrEqual(2);
    const text = page(nationalHref('conf:CAF', SUDAN), state);
    expect(text).toContain(`${reserves[0]!.name}`);
    expect(text).toContain(`a filler, made up (player ${reserves[0]!.playerId}) · in reserve`);
    expect(text).not.toContain('it was made before fillers');
    // As made before fillers: without the fillers in reserve.
    const ids = new Set(reserves.map((m) => m.playerId));
    const before: ProjectState = {
      ...state,
      nationalTeams: [{ ...sudan, spec: { ...sudan.spec, squad: sudan.spec.squad.filter((p) => !ids.has(p.playerId)) }, members: sudan.members.filter((m) => !ids.has(m.playerId)) }],
    };
    const old = page(nationalHref('conf:CAF', SUDAN), before);
    expect(old).toContain(`It has ${26 - ids.size} players: it was made before fillers. A national team made now has 26, with fillers, made-up players of Sudan, where its list has nobody. `
      + `Filled up, its players stay as they are and ${ids.size} fillers come in, in reserve.`);
    expect(old).toContain('Fill it up to 26 with fillers');
  });

  it('is in the top nav', () => {
    expect(page('#/national')).toMatch(/National teams/);
  });

  it('asks whether a nation the strings name no team for should take the next free team id', () => {
    // Samer, 10 Dec 2026: "if it doesnt have a national teams id just tell should it pick the free one ... the next free number that works".
    const { ctx } = at(EMPTY_PROJECT);
    const plan = planNationalTeam(ctx, EMPTY_PROJECT, world, SUDAN);
    expect(plan.stringIds).toEqual([]);
    expect(plan.freeId).toBe(20000);
    expect(plan.error).toBe('The game\'s language strings name no team for Sudan. Pick its team id, or take the next free one, 20000.');
    const text = page(nationalHref('conf:CAF', SUDAN));
    // (The words are read off the page as they stand, with a space where the number is in bold.)
    expect(text).toContain('Team id The game\'s language strings name no team for Sudan, so its id is yours to pick. Its four names then go to strings_to_add.txt. Should it take the next free team id, 20000 ? Use 20000');
    // A nation the strings name a team for is not asked.
    expect(page(nationalHref('conf:CAF', SENEGAL))).not.toContain('Should it take the next free team id');
    // Taken, the team is made with it.
    const made = makeNationalTeam(ctx, EMPTY_PROJECT, world, SUDAN, { teamId: plan.freeId });
    expect(made.ok).toBe(true);
    const state = (made as { state: ProjectState }).state;
    expect(state.nationalTeams?.[0]?.spec.teamId).toBe(20000);
    // The next one is the next free id: 20000 is in use now.
    const later = at(state);
    expect(planNationalTeam(later.ctx, state, world, KUWAIT).freeId).toBe(20001);
  });

  it('asks the same for a group, and makes the nations the strings name no team for with the next free ids', () => {
    const text = page(nationalHref('conf:CAF'));
    expect(text).toContain('A nation the strings name no team for is left out unless it has an id. Should those take the next free team ids, from 20000 ? Use the next free ids');
    const { ctx } = at(EMPTY_PROJECT);
    const result = makeNationalTeams(ctx, EMPTY_PROJECT, world, [SUDAN, NIGERIA, SENEGAL], 20000);
    // Senegal takes the id the strings name for it; Sudan the next free one. (Nigeria's list is too short to make a team of.)
    const ids = new Map((result.state.nationalTeams ?? []).map((t) => [t.spec.nation, t.spec.teamId]));
    expect(ids.get(SENEGAL)).toBe(1667);
    expect(ids.get(SUDAN)).toBe(20000);
    // Without an id to start from, the nation is left out and the screen's button is named.
    const none = makeNationalTeams(ctx, EMPTY_PROJECT, world, [SUDAN]);
    expect(none.failed).toEqual([{ name: 'Sudan', why: 'the language strings name no team for it, and no id to start from was given ("Use the next free ids")' }]);
  });
});

describe('reading the national teams from the screen', () => {
  // Samer, 9 Dec 2026: the scraper "NEEDS TO BE APART OF COMPFORGE", its buttons "Where each is used".
  const offer = {
    ...NO_OFFER, nationalTeams: 212,
    countries: [
      { id: 'SN', name: 'Senegal', confederation: 'CAF', seed: null, leagues: [] }, { id: 'NG', name: 'Nigeria', confederation: 'CAF', seed: null, leagues: [] },
      { id: 'CM', name: 'Cameroon', confederation: 'CAF', seed: null, leagues: [] }, { id: 'KW', name: 'Kuwait', confederation: 'AFC', seed: null, leagues: [] },
    ] satisfies OfferedCountry[],
  };
  const scraper = (state: Partial<ReadingState> = {}): ScraperUi => ({ ...NO_SCRAPER, onStart: () => {}, onStop: () => {}, offer, state: { ...NO_READING, ...state } });
  function page(hash: string, data: WorldData | null, sc: ScraperUi = scraper()): { html: string; text: string } {
    const { working, ctx } = at(EMPTY_PROJECT);
    const ui: WorldUi = {
      state: data === null ? { step: 'done', load: { state: 'none', file: 'world.db', message: 'world.db is not there yet: nothing has been read from the real world into it.' } } : { step: 'done', load: { state: 'ready', file: 'world.db', world: data } },
      busy: null, error: null, onReload: () => {}, onDecide: () => {}, scraper: sc,
    };
    const html = renderToString(
      <Screens ws={base} ctx={ctx} route={parseHash(hash)} memory={{ world: null, competition: null }} world={ui} scraper={sc} project={{ state: EMPTY_PROJECT, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} }} />,
    );
    return { html, text: visibleText(html) };
  }

  it('reads them on a button that says what it fetches and how long it takes, with no command to type', () => {
    for (const data of [null, { countries: [], competitions: [], clubs: [] }]) {
      const { html, text } = page(nationalHref('conf:CAF'), data);
      expect(html).toContain('<button type="button" class="imp-btn is-primary">Read the men&#x27;s national teams</button>');
      expect(text).toContain('From Wikipedia: the articles of 212 men\'s national teams with their players and badges: about 420 pages, one every 3 seconds: about 21 minutes. Nothing is fetched unless you press it.');
      expect(text).not.toContain('npm');
    }
  });

  it('reads them again: all of them, the group on screen, or one nation\'s', () => {
    const { text } = page(nationalHref('conf:CAF', SENEGAL), world);
    expect(text).toContain('The world database has 4 men\'s national teams read from Wikipedia, 4 of them with the players called up last.');
    expect(text).toContain('Read CAF (Africa)\'s again From Wikipedia: the articles of 3 men\'s national teams with their players and badges, every page asked for again: about 6 pages, one every 3 seconds: a few seconds.');
    expect(text).toContain('Read all 212 again From Wikipedia: the articles of 212 men\'s national teams with their players and badges, every page asked for again: about 420 pages');
    // A nation whose team has not been read has a button of its own; one the scraper knows no code for has none.
    const algeria = [...at(EMPTY_PROJECT).ctx.nations.values()].find((n) => n.name === 'Algeria')!.id;
    const withAlgeria = scraper();
    withAlgeria.offer = { ...offer, countries: [...offer.countries, { id: 'DZ', name: 'Algeria', confederation: 'CAF', seed: null, leagues: [] }] };
    expect(page(nationalHref('conf:CAF', algeria), world, withAlgeria).text).toContain(
      'Algeria: make its national team The world database has no article of Algeria\'s national team: the nation\'s best players of the game stand in, and fillers, '
      + 'made-up players of Algeria, where it has too few. '
      + 'Read its team from Wikipedia From Wikipedia: the articles of 1 men\'s national team with their players and badges: about 2 pages, one every 3 seconds: a few seconds.',
    );
    expect(page(nationalHref('conf:CAF', algeria), world).text).not.toContain('Read its team from Wikipedia');
  });

  it('shows how far a reading is, on the screen and in the strip under the top bar, and waits for the one that runs', () => {
    const running = scraper({
      kind: 'national', step: 'running', what: 'the men\'s national teams', countries: [], started: '2026-12-09T10:00:00.000Z', from: nationalHref('conf:CAF'),
      progress: { done: 45, total: 212, item: 'Ghana', unit: 'teams' },
    });
    const { html, text } = page(nationalHref('conf:CAF'), { countries: [], competitions: [], clubs: [] }, { ...running, now: () => new Date('2026-12-09T10:04:30.000Z') });
    expect(html).toContain('<button type="button" class="imp-btn is-primary" disabled="">Reading...</button>');
    expect(text).toContain('45 of 212 teams · last: Ghana · about 17 minutes left Stop');
    // The strip under the top bar, on every screen.
    expect(text).toContain('Reading the men\'s national teams · 45 of 212 teams · last: Ghana · about 17 minutes left Open Stop');
    expect(page('#/world/UEFA/ENGL', null, { ...running, now: () => new Date('2026-12-09T10:04:30.000Z') }).text).toContain('Reading the men\'s national teams · 45 of 212 teams');
    expect(html).toContain(`<a href="${nationalHref('conf:CAF')}">Open</a>`);
  });

  it('says what came of it in the strip, until it is put away', () => {
    const done = scraper({ kind: 'national', step: 'done', what: 'the men\'s national teams', countries: [], started: '2026-12-09T10:00:00.000Z', ended: '2026-12-09T10:20:00.000Z' });
    expect(page('#/world/UEFA/ENGL', null, done).text).toContain('Read the men\'s national teams ·');
    const failed = scraper({ kind: 'national', step: 'failed', stopped: true, what: 'the men\'s national teams', countries: [], started: '2026-12-09T10:00:00.000Z', message: 'Stopped. The pages read so far are kept.' });
    expect(page('#/world/UEFA/ENGL', null, failed).text).toContain('Stopped: the men\'s national teams · Stopped. The pages read so far are kept.');
    // Nothing read yet: no strip.
    expect(page('#/world/UEFA/ENGL', null).html).not.toContain('read-strip');
  });
});
