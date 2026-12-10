/**
 * FC 27's compdata limits in the app (the engine's limits.ts): the working model counts them, an
 * export that passes one writes LIVE_EDITOR_LIMITS.json next to its compdata files (Samer, 9 Dec
 * 2026: never held), the meters say where each stands.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EXPORT_LIVE_EDITOR_LIMITS, FC27_LIMITS, limitUses, parseLiveEditorLimits } from '@compforge/engine';
import { limitMeters, limitsAdded, meterOf, metersToShow } from '../src/model/limits.ts';
import { EMPTY_PROJECT } from '../src/project/design.ts';
import { exportFileCount, planExport } from '../src/project/export.ts';
import { buildWorking, type Working } from '../src/project/working.ts';
import { ExportLimits, LimitMeters } from '../src/ui/Limits.tsx';
import { stockCtx, stockWorkspace } from './helpers.ts';
import { built } from './project-helpers.ts';

const base = stockWorkspace();
const WHEN = new Date(2026, 11, 9, 20, 0, 0);
const html = (node: React.ReactNode): string => renderToStaticMarkup(node);
const text = (markup: string): string => markup.replace(/<[^>]+>/g, '').replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const standings = (working: Working): number => working.limits.find((u) => u.limit === 'STANDINGS')!.count!;

describe("FC 27's limits in the working model", () => {
  it('stock passes none, writes no LIVE_EDITOR_LIMITS.json, and has four close ones', () => {
    const working = buildWorking(base, EMPTY_PROJECT);
    expect(working.liveEditor).toBeNull();
    expect(working.limits).toEqual(working.stockLimits);
    expect(metersToShow(working.limits.map((u) => meterOf(u))).shown.map((m) => m.limit)).toEqual(['COMPAVGS', 'STAGEADVANCE', 'STANDINGS', 'OBJECTIVES']);
    const plan = planExport(base, EMPTY_PROJECT, working, WHEN);
    expect(plan.ok && plan.plan.files.map((f) => f.name)).not.toContain(EXPORT_LIVE_EDITOR_LIMITS);
  });

  // Two copies of the Champions League's league phase take more than the 307 table places stock has left.
  const big = built([['leaguePhase', 'UEFA'], ['leaguePhase', 'UEFA']]);

  it('a project that passes one is never held: its export raises it in compdata/LIVE_EDITOR_LIMITS.json', () => {
    expect(standings(big.working)).toBeGreaterThan(FC27_LIMITS.STANDINGS);
    expect(big.working.counts.errors).toBe(0);
    expect(big.working.issues.filter((i) => i.code === 'limit.game').map((i) => i.sev)).toEqual(['warn']);
    expect(big.working.liveEditor).toEqual({ ...FC27_LIMITS, STANDINGS: (Math.floor(standings(big.working) / 10) + 1) * 10 });

    const plan = planExport(base, big.state, big.working, WHEN);
    if (!plan.ok) throw new Error(plan.reason);
    const file = plan.plan.files.find((f) => f.name === EXPORT_LIVE_EDITOR_LIMITS)!;
    expect(file).toBeDefined();
    const written = new TextDecoder().decode(file.bytes);
    expect(parseLiveEditorLimits(JSON.parse(written))).toEqual(big.working.liveEditor);
    // Live Editor's own form: LF, two spaces in, the template's order.
    expect(written.startsWith('{\n  "MAX_FCEDATA_ACTIVETEAMS": 64,\n')).toBe(true);
    expect(exportFileCount(big.working)).toBe(plan.plan.files.length);
  });

  it('what the project adds to each limit is its count less stock', () => {
    const added = limitsAdded(big.working.limits, big.working.stockLimits);
    expect(added.STANDINGS).toBe(standings(big.working) - 5693);
    expect(added.COMPAVGS).toBe(2);
    expect(added.FIXTURES).toBeUndefined();
    const meters = limitMeters(big.working.model, added);
    expect(meters.find((m) => m.limit === 'STANDINGS')).toMatchObject({ state: 'over', yours: standings(big.working) - 5693 });
  });
});

describe('the meters', () => {
  const stock = stockCtx();

  it('on the game budget: every counted limit, amber when close, and the three nobody counts in one line', () => {
    const markup = html(<LimitMeters meters={limitMeters(stock.model)} />);
    expect(markup.match(/class="limit-meter/g)).toHaveLength(13);
    expect(markup.match(/class="limit-meter is-close"/g)).toHaveLength(4);
    const words = text(markup);
    expect(words).toContain('Table places (standings.txt)5,693 of 6,000');
    expect(words).toContain('307 left: less than a tenth.');
    expect(words).toContain("Competitions, by readingCompForge's reading104 of 115");
    expect(words).toContain('Passed through as it is: its 64 rows are the 64 clubs a league can hold.');
    expect(words).toContain('Not counted, because nobody knows what the game counts for them: fixtures (6,300), statistics (28,000), deep sim (50).');
    expect(words).toContain('A limit that is passed is raised by the export, for Live Editor.');
  });

  it('on the Export panel: the passed and close ones, and that the game needs Live Editor', () => {
    const meters = big().map((u) => meterOf(u));
    const words = text(html(<ExportLimits meters={meters} writes />));
    expect(words).toContain("This project passes 1 of FC 27's limits. The export raises it in compdata/LIVE_EDITOR_LIMITS.json: start the game with Live Editor");
    expect(words).toContain('Passed: an export raises MAX_FCEDATA_STANDINGS to ');
    expect(words).toMatch(/The other \d+ have more than a tenth left\. 3 are not counted/);
    expect(text(html(<ExportLimits meters={limitMeters(stock.model)} writes={false} />))).toContain("FC 27's limits: none is passed.");
  });

  function big() {
    const model = buildWorking(base, built([['leaguePhase', 'UEFA'], ['leaguePhase', 'UEFA']]).state).model;
    return limitUses(model);
  }
});
