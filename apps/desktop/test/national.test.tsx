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
import { nationalHref, parseHash } from '../src/router.ts';
import type { WorldUi } from '../src/ui/Import.tsx';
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
    expect(plan.error).toBe("The game's language strings name no team for Sudan. Pick its team id.");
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
    expect(without.failed).toEqual([{ name: 'Sudan', why: 'the language strings name no team for it, and no id to start from was given' }]);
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
    expect(allGroups(ctx).map((g) => g.id)).toEqual(['conf:UEFA', 'conf:CAF', 'conf:AFC', 'conf:CONMEBOL', 'conf:CONCACAF', 'conf:OFC', 'arab', 'g1']);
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

  it('is in the top nav', () => {
    expect(page('#/national')).toMatch(/National teams/);
  });
});
