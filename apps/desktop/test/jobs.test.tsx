/**
 * What every stage and group is for, on the screens (SMART.md §1, Samer's paper): the job
 * chips and the sentences on the Structure board, on the Builder's board and on the Bracket.
 * The engine's own tests (packages/engine/test/analyze.test.ts) hold the jobs themselves.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { boardView, inspectorView } from '../src/model/board.ts';
import { BOARD, cardHeight } from '../src/model/board-layout.ts';
import { bracketView } from '../src/model/bracket.ts';
import { flowView } from '../src/model/flow.ts';
import { blockHeight, FLOW } from '../src/model/flow-layout.ts';
import { chipOf, compJobs } from '../src/model/jobs.ts';
import { BracketScreen } from '../src/ui/Bracket.tsx';
import { CompetitionScreen } from '../src/ui/Competition.tsx';
import { FlowBoard } from '../src/ui/FlowBoard.tsx';
import { stockCtx } from './helpers.ts';
import { visibleText } from './render.ts';

const ctx = stockCtx();
const WORLD_CUP = 'C1991';
const CHAMPIONS_LEAGUE = 'UEFA/C223';
const labels = (chips: readonly { label: string }[]): string => chips.map((c) => c.label).join(' + ');

describe('the jobs of a competition, with the names put in', () => {
  const wc = compJobs(ctx, WORLD_CUP)!;

  it('every stage of the World Cup has its chips and its sentence', () => {
    expect(wc.stages.map((s) => `${s.key}: ${labels(s.chips)}`)).toEqual([
      'S1: Entry pool + Sorter', 'S2: Pot splitter + Draw pot', 'S3: Pass-through + Draw target', 'S4: Played', 'S5: Collector', 'S5B: Special rule',
      'S6: Played', 'S7: Played', 'S8: Played', 'S9: Played', 'S10: Played', 'S11: Played',
    ]);
    expect([wc.setupStages, wc.passThroughs, wc.dead]).toEqual([5, 12, 0]);
    const s3 = wc.stages.find((s) => s.key === 'S3')!;
    expect(s3.why).toBe('12 pots of 4. Each has its teams drawn into it and copies them 1:1 into a group of S4. Nothing else happens here.');
    expect(s3.groups).toBe(12);
  });

  it('names what is inside the competition by its address on the board', () => {
    const s5 = wc.stages.find((s) => s.key === 'S5')!;
    expect(s5.why).toContain('Takes the teams placed 3rd in 12 groups of S4.');
    expect(s5.why).toContain('Places 1 to 8 go to S5B/G1');
    for (const stage of wc.stages) expect(stage.why).not.toMatch(/\{obj:|\{league:|undefined/);
    for (const note of wc.byId.values()) expect(note.why).not.toMatch(/\{obj:|\{league:|undefined/);
  });

  it('names a league and another competition in full', () => {
    const pl = compJobs(ctx, 'UEFA/ENGL/C13')!;
    expect(pl.stages[0]!.why).toMatch(/^A table of 20, every pair twice\. Receives the clubs of .*Premier League.* when the season starts\.$/);
    const shield = compJobs(ctx, 'UEFA/ENGL/C228')!;
    expect(shield.stages[0]!.why).toContain("last season's table of Emirates FA Cup");
  });

  it('a chip has a word for a small card and a line for a tooltip', () => {
    expect(chipOf('passThrough')).toEqual({ job: 'passThrough', label: 'Pass-through', short: 'Copy', about: 'Copies its clubs 1:1 into one group and does nothing else.' });
  });

  it('nothing at a path that is no competition', () => {
    expect(compJobs(ctx, 'UEFA/ENGL')).toBeNull();
    expect(compJobs(ctx, 'NOPE')).toBeNull();
  });
});

describe('Structure view', () => {
  const html = (path: string, focus: string | null = null): string => renderToString(<CompetitionScreen ctx={ctx} path={path} view="structure" focus={focus} />);

  it('the board says what the stages are for, in a line and in a list under it', () => {
    const page = visibleText(html(WORLD_CUP));
    expect(page).toContain('What the stages are for: 5 setup stages · 12 pass-throughs · nothing dead.');
    expect(page).toContain('What every stage is for');
    expect(page).toContain('12 pots of 4. Each has its teams drawn into it and copies them 1:1 into a group of S4. Nothing else happens here.');
    expect(page).toContain('12 groups of 4, single round.');
  });

  it('every stage head and every card carries its chips', () => {
    const vm = boardView(ctx, WORLD_CUP)!;
    expect(vm.columns.map((c) => labels(c.jobs))).toEqual([
      'Entry pool + Sorter', 'Pot splitter + Draw pot', 'Pass-through + Draw target', 'Played', 'Collector', 'Special rule',
      'Played', 'Played', 'Played', 'Played', 'Played', 'Played',
    ]);
    for (const column of vm.columns) {
      expect(column.why).not.toBe('');
      for (const card of column.cards) {
        expect(card.jobs.length, card.key).toBeGreaterThan(0);
        expect(card.why, card.key).not.toBe('');
      }
    }
    const markup = html(WORLD_CUP);
    // A stage with many groups has small cards: a dot for each job, and the first job in a word.
    expect(markup).toContain(
      '<span class="bjob-mini" title="Pass-through + Draw target" style="min-width:15px">'
      + '<span class="bjob-dots"><i class="bjob-dot job-passThrough"></i><i class="bjob-dot job-drawTarget"></i></span>'
      + '<span class="bjob-word job-passThrough">Copy</span></span>',
    );
    expect(markup).toContain('<span class="bjob-mini" title="Played" style="min-width:6px"><span class="bjob-dots"><i class="bjob-dot job-played"></i></span><span class="bjob-word job-played">Played</span></span>');
    expect(markup).toContain('<span class="bcol-jobs"><span class="bjob job-passThrough" title="Copies its clubs 1:1 into one group and does nothing else.">Pass-through</span>');
    // A full card has a line of chips.
    expect(markup).toContain('<span class="bcard-jobs"><span class="bjob job-collector"');
  });

  it('a card is as high as its lines, the chips among them', () => {
    const base = 2 * (BOARD.border + BOARD.pad) + BOARD.title + BOARD.detail;
    expect(cardHeight({ dots: [], arrives: [], leaves: [], jobs: [] })).toBe(base);
    expect(cardHeight({ dots: [], arrives: [], leaves: [], jobs: [chipOf('played')] })).toBe(base + BOARD.extraGap + BOARD.chip);
    expect(cardHeight({ dots: [], arrives: ['x'], leaves: [], jobs: [chipOf('played')] })).toBe(base + 2 * (BOARD.extraGap + BOARD.chip));
  });

  it('the inspector says what the picked pot is for', () => {
    const focus = inspectorView(ctx, WORLD_CUP, 'S3/G1')!;
    expect(labels(focus.jobs)).toBe('Pass-through + Draw target');
    expect(focus.why).toMatch(/^4 teams are drawn into it: 1 from S2\/G1.*Copies its 4 teams 1:1 into S4\/G1.*\. Does nothing else\.$/);
    const page = visibleText(html(WORLD_CUP, 'S3/G1'));
    expect(page).toContain('What it is for');
    expect(page).toContain('Does nothing else.');
    // A stage too.
    expect(inspectorView(ctx, CHAMPIONS_LEAGUE, 'S2')!.why).toContain('UEFACOEF (a number no file has, so CompForge cannot work the order out)');
  });
});

describe('the Builder\'s board', () => {
  it('a block says what the stage or the table behind it is for', () => {
    const vm = flowView(ctx, WORLD_CUP)!;
    const pots = vm.blocks.filter((b) => b.kind === 'pots');
    expect(pots.map((b) => labels(b.jobs ?? []))).toEqual(['Entry pool + Sorter', 'Pot splitter + Draw pot', 'Pass-through + Draw target', 'Collector', 'Special rule']);
    expect(pots[2]!.why).toBe('12 pots of 4. Each has its teams drawn into it and copies them 1:1 into a group of S4. Nothing else happens here.');
    // A league table is its group.
    const table = flowView(ctx, 'UEFA/ENGL/C13')!.blocks.find((b) => b.kind === 'table')!;
    expect(labels(table.jobs ?? [])).toBe('Played + Entry pool');
    // Entries and exits are not stages: no chip.
    for (const block of vm.blocks) if (block.band !== 'stage') expect(block.jobs).toBeUndefined();
  });

  it('is a line higher for it, and draws the chips', () => {
    const plain = blockHeight({ dots: [] });
    expect(blockHeight({ dots: [], jobs: [chipOf('played')] })).toBe(plain + FLOW.jobs);
    expect(blockHeight({ dots: [], jobs: [] })).toBe(plain);
    const markup = renderToString(<FlowBoard vm={flowView(ctx, WORLD_CUP)!} />);
    expect(markup).toContain('<span class="bjob job-passThrough"');
    expect(markup).toContain('class="fblock-jobs" title="12 pots of 4. Each has its teams drawn into it');
  });
});

describe('Bracket', () => {
  it('every round of the road carries its chips and its sentence', () => {
    const vm = bracketView(ctx, WORLD_CUP)!;
    for (const round of vm.rounds) {
      expect(labels(round.jobs), round.short).toBe('Played');
      expect(round.why, round.short).toMatch(/^(One tie|\d+ ties), one game( each)?\.$/);
    }
    const markup = renderToString(<BracketScreen ctx={ctx} path={WORLD_CUP} round={null} run={null} />);
    expect(markup).toContain('<span class="road-tags" title="16 ties, one game each.">');
    expect(markup).toContain('<span class="bjob job-played"');
    // A round its clubs are drawn into says so, and so does one that keeps the clubs of a group apart.
    const first = (path: string): string => labels(bracketView(ctx, path)!.rounds[0]!.jobs);
    expect(first(CHAMPIONS_LEAGUE)).toBe('Played + Draw target');
    expect(first('AFC/C3005')).toBe('Played + Draw target + Special rule');
    expect(bracketView(ctx, 'AFC/C3005')!.rounds[0]!.why).toBe('4 ties, one game each. Its clubs are drawn into it. Two clubs of one group of S2 are kept apart here (advance_maxteamsgroup; KNOCKOUT.md).');
    // The FA Cup's ties read the places of a pot that was shuffled: nobody is drawn into them.
    expect(first('UEFA/ENGL/C201')).toBe('Played');
  });
});
