/**
 * Building a nation from the World screen (CLAUDE.md section 4.10): Egypt, which stock
 * compdata does not have. What the engine writes for it is in the engine's own nation
 * tests; these are about the project and the screens.
 */
import { resolvePath, setting } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { builderView } from '../src/model/builder.ts';
import { builtNationKey, defaultNationCode, nationBuildView, previewNation, projectNationAt } from '../src/model/nation-build.ts';
import { nationView, worldView } from '../src/model/world.ts';
import { newDesign } from '../src/project/defaults.ts';
import {
  designsUnder, EMPTY_PROJECT, nationPath, nextNationId, parseProjectState, removeNation, updateNation, type NationDesign, type ProjectState,
} from '../src/project/design.ts';
import { exportBlocker, planExport } from '../src/project/export.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { parseHash } from '../src/router.ts';
import type { Workspace } from '../src/workspace/load.ts';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { workingCtx } from './project-helpers.ts';
import { visibleText } from './render.ts';

const base = stockWorkspace();
const ctx = stockCtx();
const EGYPT: NationDesign = { id: 'n1', confed: 'CAF', spec: { code: 'EGYP', nationId: 111, like: 'AFC/SARB' } };
const withEgypt: ProjectState = { version: 1, designs: [], nations: [EGYPT] };

/** The project with Egypt and one league under it, made the way the Builder makes it. */
function egyptWithLeague(): { state: ProjectState; working: Working } {
  const first = buildWorking(base, withEgypt);
  const league = newDesign(workingCtx(first), withEgypt, 'league', 'CAF/EGYP');
  const state: ProjectState = { ...withEgypt, designs: [{ ...league, name: 'Egyptian Premier League', options: { ...league.options, assetId: 9001, teams: 18 } } as typeof league] };
  return { state, working: buildWorking(base, state) };
}

function app(hash: string, state: ProjectState, working: Working): string {
  const ws: Workspace = { ...base, model: working.model, issues: working.issues, counts: working.counts };
  const props: ProjectProps = { state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} };
  return renderToString(<Screens ws={ws} ctx={workingCtx(working)} route={parseHash(hash)} memory={{ world: null, competition: null }} project={props} />);
}

describe('what a new nation starts from', () => {
  it('is Egypt under CAF, made like Saudi Arabia, since CAF has no nation to copy', () => {
    const vm = nationBuildView(ctx, 111)!;
    expect(vm).toMatchObject({ nationId: 111, name: 'Egypt', confed: 'CAF', confedCode: 'CAF' });
    expect(vm.start).toEqual({ code: 'EGYP', nationId: 111, like: 'AFC/SARB' });
    // Every nation with weather can be copied; the Creation Centre has none.
    expect(vm.like).toHaveLength(26);
    expect(vm.like.map((l) => l.label)).toEqual([...vm.like.map((l) => l.label)].sort((a, b) => a.localeCompare(b, 'en')));
    expect(vm.like.map((l) => l.value)).not.toContain('CRCT/CRCY');
    expect(nationBuildView(ctx, 999999)).toBeNull();
  });

  it('prefers a neighbour: a new UEFA nation is made like a UEFA one', () => {
    const wales = [...ctx.nations.values()].find((n) => n.name === 'Wales')!;
    const vm = nationBuildView(ctx, wales.id)!;
    expect(vm.confed).toBe('UEFA');
    expect(vm.like[0]).toEqual({ value: 'UEFA/AUST', label: 'Austria' });
    expect(vm.start).toEqual({ code: 'WALE', nationId: wales.id, like: 'UEFA/AUST' });
    // The UEFA nations come first, then everyone else.
    const firstOther = vm.like.findIndex((l) => !l.value.startsWith('UEFA/'));
    expect(firstOther).toBe(18);
    expect(vm.like.slice(firstOther).every((l) => !l.value.startsWith('UEFA/'))).toBe(true);
  });

  it('makes a code from the first four letters of the name', () => {
    expect(['Egypt', 'Wales', 'Côte d\'Ivoire', 'New Zealand', 'Fiji'].map(defaultNationCode)).toEqual(['EGYP', 'WALE', 'COTE', 'NEWZ', 'FIJI']);
  });

  it('shows what will be written before anything is added', () => {
    const preview = previewNation(ctx, 'CAF', EGYPT.spec);
    expect(preview).toEqual({
      error: null, settings: ['nation_id = 111', 'rule_suspension = itself', 'schedule_seasonstartmonth = JUL'],
      weatherRows: 12, seasonStart: 'JUL', januarySunset: '1415 / 1515',
    });
    expect(previewNation(ctx, 'CAF', { ...EGYPT.spec, sunsetShift: 60 }).januarySunset).toBe('1515 / 1615');
    expect(previewNation(ctx, 'CAF', { ...EGYPT.spec, seasonStart: 'JAN' }).settings).toContain('schedule_seasonstartmonth = JAN');
    expect(previewNation(ctx, 'CAF', { ...EGYPT.spec, code: 'SCOT' }).error).toBe('there is already a nation called SCOT');
    expect(previewNation(ctx, 'CAF', { ...EGYPT.spec, code: 'EG' }).error).toMatch(/four capital letters/);
    expect(previewNation(ctx, 'NOPE', EGYPT.spec).error).toBe('there is no confederation at "NOPE"');
    // The model the screens read is not touched by a preview.
    expect(resolvePath(ctx.model, 'CAF/EGYP')).toBeUndefined();
  });
});

describe('a project with a nation', () => {
  const working = buildWorking(base, withEgypt);

  it('builds the nation first, in export form, with nothing left for the validator to say', () => {
    expect(working.nations).toEqual([{ id: 'n1', path: 'CAF/EGYP', error: null }]);
    expect(working.added).toEqual([{ file: 'compobj', lines: 1 }, { file: 'settings', lines: 3 }, { file: 'weather', lines: 12 }]);
    expect(working.counts).toMatchObject({ errors: 0, warnings: base.counts.warnings });
    expect(working.operations).toEqual([{ op: 'addNation', parent: 'CAF', spec: EGYPT.spec }]);
    expect(working.files).not.toBeNull();
    const egypt = resolvePath(working.model, 'CAF/EGYP')!;
    expect(setting(working.model, egypt, 'rule_suspension')).toBe(String(egypt));
    // The loaded model is left alone.
    expect(resolvePath(base.model, 'CAF/EGYP')).toBeUndefined();
    expect(exportBlocker(working)).toBeNull();
  });

  it('lets a competition go under it, and the Builder offer it as a place', () => {
    const { state, working: both } = egyptWithLeague();
    expect(both.designs).toEqual([{ id: 'd1', path: 'CAF/EGYP/C9001', paths: ['CAF/EGYP/C9001'], error: null }]);
    expect(both.operations.map((op) => op.op)).toEqual(['addNation', 'addLeague', 'addCompetition']);
    const vm = builderView(workingCtx(both), state, both, 'd1');
    expect(vm.parents).toContainEqual({ value: 'CAF/EGYP', label: 'Egypt' });
    expect(vm.open!.crumbs).toBe('New · CAF › Egypt · League');
    // The compdata is sound, and CompForge writes the league into FET's leagues table, made like the league of the
    // country Egypt was made like. It has no clubs yet: that is what still stands in the way (CLAUDE.md section 4B).
    expect(both.leagues).toMatchObject([{ design: 'd1', leagueId: 9001, error: null, spec: { like: 350, countryId: 111, level: 1, name: 'Egyptian Premier League (1)', clubs: [] } }]);
    expect(both.issues.filter((i) => i.sev === 'error').map((i) => i.code)).toEqual(['league.empty']);
    // 9001 is the asset id kept for it (CLAUDE.md section 4.9). The database export in reference/db does not hold its strings, so they are listed for FET.
    expect(both.strings).toEqual([
      ['TrophyName_Abbr15_9001', 'Egyptian Premier League'], ['LeagueName_9001', 'Egyptian Premier League'], ['LeagueName_Abbr15_9001', 'Egyptian Premier League'],
    ]);
  });

  it('takes its competitions along when its code changes, and cannot go while it has any', () => {
    const { state } = egyptWithLeague();
    const renamed = updateNation(state, 'n1', (n) => ({ ...n, spec: { ...n.spec, code: 'MISR' } }));
    expect(nationPath(renamed.nations![0]!)).toBe('CAF/MISR');
    expect(renamed.designs[0]!.parent).toBe('CAF/MISR');
    expect(buildWorking(base, renamed).designs[0]).toMatchObject({ path: 'CAF/MISR/C9001', error: null });
    expect(designsUnder(state, EGYPT).map((d) => d.id)).toEqual(['d1']);
    expect(designsUnder(withEgypt, EGYPT)).toEqual([]);
    expect(removeNation(withEgypt, 'n1')).toEqual({ version: 1, designs: [] });
    expect(nextNationId(withEgypt)).toBe('n2');
    expect(nextNationId(EMPTY_PROJECT)).toBe('n1');
    expect(updateNation(state, 'n9', (n) => n)).toBe(state);
  });

  it('says why when a nation cannot be added, and keeps the export shut', () => {
    const clash: ProjectState = { version: 1, designs: [], nations: [{ ...EGYPT, spec: { ...EGYPT.spec, code: 'SCOT' } }] };
    const broken = buildWorking(base, clash);
    expect(broken.nations).toEqual([{ id: 'n1', path: null, error: 'there is already a nation called SCOT' }]);
    expect(exportBlocker(broken)).toBe('One country cannot be added yet. Open it on the World screen to see why.');
    expect(planExport(base, clash, broken, new Date(2026, 10, 28)).ok).toBe(false);
  });

  it('is saved and read back with the project, and what is not a nation is dropped', () => {
    const { state } = egyptWithLeague();
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const mixed = parseProjectState({ version: 1, designs: [], nations: [EGYPT, { id: 'x' }, { ...EGYPT, id: 'n1' }, { id: 'n2', confed: 'CAF', spec: { code: 'XXXX' } }, 7] });
    expect(mixed.nations).toEqual([EGYPT]);
    expect(parseProjectState({ version: 1, designs: [] })).toEqual({ version: 1, designs: [] });
  });

  it('goes into the export: the nation is the first operation of project.json', () => {
    const { state, working: both } = egyptWithLeague();
    // With the league not in the database the export is held; without the league it goes out.
    expect(planExport(base, state, both, new Date(2026, 10, 28)).ok).toBe(false);
    const check = planExport(base, withEgypt, working, new Date(2026, 10, 28, 9, 5, 7));
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    const text = (name: string): string => new TextDecoder().decode(check.plan.files.find((f) => f.name === name)!.bytes);
    const project = JSON.parse(text('project.json')) as { operations: { op: string }[]; builder: ProjectState };
    expect(project.operations).toEqual([{ op: 'addNation', parent: 'CAF', spec: EGYPT.spec }]);
    expect(project.builder.nations).toEqual([EGYPT]);
    const egypt = resolvePath(working.model, 'CAF/EGYP')!;
    expect(text('compdata/compobj.txt')).toContain(`${egypt},2,EGYP,NationName_111,`);
    expect(text('compdata/weather.txt').split('\r\n').filter((line) => line.startsWith(`${egypt},`))).toHaveLength(12);
    expect(check.plan.files.map((f) => f.name)).not.toContain('strings_to_add.txt');
  });
});

describe('World with a project', () => {
  it('offers to build a country that is only in the database', () => {
    const empty = buildWorking(base, EMPTY_PROJECT);
    const html = app('#/world/db:111', EMPTY_PROJECT, empty);
    const page = visibleText(html);
    expect(page).toContain('Egypt is in the database (nation id 111, EG) but not in compdata.');
    expect(page).toContain('Build Egypt');
    expect(page).toContain('Add Egypt to the project');
    expect(html).toContain('value="EGYP"');
    expect(html).toMatch(/<option value="AFC\/SARB" selected="">Saudi Arabia<\/option>/);
    expect(page).toContain('Writes on export +1 compobj · +3 settings · +12 weather');
    expect(page).toContain('nation_id = 111');
    expect(page).toContain('12 months of weather, January sunset and dark at 1415 / 1515');
    expect(page).not.toMatch(/undefined|NaN|\[object/);
    // Without a project (the tests of M1) the page is as it was, with no form.
    const bare = renderToString(<Screens ws={base} ctx={ctx} route={parseHash('#/world/db:111')} memory={{ world: null, competition: null }} />);
    expect(visibleText(bare)).not.toContain('Build Egypt');
  });

  it('shows the added country as built: in the sidebar, on its page, and behind its old address', () => {
    const working = buildWorking(base, withEgypt);
    const wctx = workingCtx(working);
    const caf = worldView(wctx).confeds.find((c) => c.code === 'CAF')!;
    expect(caf.nations.map((n) => [n.key, n.name, n.empty])).toEqual([['CAF/EGYP', 'Egypt', true]]);
    expect(caf.unbuilt.some((n) => n.nationId === 111)).toBe(false);
    expect(builtNationKey(wctx, 111)).toBe('CAF/EGYP');
    expect(builtNationKey(ctx, 111)).toBeNull();
    expect(projectNationAt(withEgypt, 'CAF/EGYP')).toBe(EGYPT);
    expect(projectNationAt(withEgypt, 'UEFA/ENGL')).toBeNull();
    expect(nationView(wctx, 'CAF/EGYP')!.entry).toMatchObject({ name: 'Egypt', inCompdata: true, empty: true });

    for (const hash of ['#/world/CAF/EGYP', '#/world/db:111']) {
      const page = visibleText(app(hash, withEgypt, working));
      expect(page, hash).toContain('Egypt is in compobj but has no competitions under it.');
      expect(page, hash).toContain('Added in this project');
      expect(page, hash).toContain('It has no competitions yet. Open the Builder to add one here.');
      expect(page, hash).toContain('How it is made: like Saudi Arabia');
      expect(page, hash).toContain('Remove this country');
      expect(page, hash).not.toContain('Build Egypt');
    }
    expect(visibleText(app('#/world', withEgypt, working))).toContain('Stock FC 27 data and 1 country of yours (not written anywhere until you export)');
  });

  it('shows its league in the pyramid, and keeps the country while the league is there', () => {
    const { state, working } = egyptWithLeague();
    const html = app('#/world/CAF/EGYP', state, working);
    const page = visibleText(html);
    expect(page).toContain('Egyptian Premier League');
    expect(html).toContain('href="#/competition/CAF/EGYP/C9001"');
    expect(page).toContain('1 competition of yours sits under it.');
    expect(page).toContain('Take its competitions out before removing it');
    expect(html).toMatch(/<button type="button" class="bdelete" disabled=""/);
    expect(visibleText(app('#/world', state, working))).toContain('Stock FC 27 data and 1 country and 1 competition of yours');
    // The Builder opens with the new country as the place to add to.
    const builder = app('#/builder', state, working);
    expect(builder).toContain('<option value="CAF/EGYP">Egypt</option>');
  });
});
