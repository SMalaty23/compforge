/**
 * The board of a competition that is put together from blocks (CLAUDE.md section 7.5).
 *
 * The other formats draw their board from the compdata the engine built. This one cannot
 * wait for that: a board that is half wired has no compdata yet, and it is exactly then
 * that it has to be on screen. So the blocks and wires of the design are drawn as they
 * are, each with what the engine says is still wrong with it.
 */
import {
  blockOutputs, inspectBlocks, isEntryBlock, isStageBlock, leagueRounds, resolvePath,
  type Block, type BlockId, type BlocksOptions, type BlocksReport, type BlockWire, type ExitKind,
} from '@compforge/engine';
import type { Ctx } from './context.ts';
import { entryKindInfo, fillKind, fillTitle } from './entries.ts';
import type { FlowBlock, FlowVM, FlowWire } from './flow.ts';
import { ordinalRanges, plural } from './format.ts';
import { compName, teamName } from './names.ts';
import type { Tone } from './routes.ts';
import { leagueLabel } from './structure.ts';

/** Wires between the same two blocks are drawn as one line and picked as one. */
export interface FlowLink {
  from: BlockId;
  to: BlockId;
  wires: BlockWire[];
}

export interface BlocksFlow {
  vm: FlowVM;
  report: BlocksReport;
  links: FlowLink[];
  /** How many things are still to be put right before it can be built. */
  open: number;
}

export const EXIT_TONE: Readonly<Record<ExitKind, Tone>> = {
  champion: 'champion', promotion: 'promotion', promotionPlayoff: 'playoff', relegationPlayoff: 'relegation-playoff', relegation: 'relegation',
  continental: 'continental-1',
};

export const EXIT_WORDS: Readonly<Record<ExitKind, { label: string; title: string }>> = {
  champion: { label: 'Exit · title', title: 'Champion' },
  promotion: { label: 'Exit · promotion', title: 'Promoted' },
  promotionPlayoff: { label: 'Exit · play-off', title: 'Promotion play-off' },
  relegationPlayoff: { label: 'Exit · may go down', title: 'May go down' },
  relegation: { label: 'Exit · relegation', title: 'Relegated' },
  continental: { label: 'Exit · continental', title: 'Continental place' },
};

/**
 * The competition a continental exit leads into, as the board names it: its name when it is in
 * the working model, else the last part of its path (`C9010`) while it cannot be built. '' when
 * none is picked.
 */
export function leadsIntoName(ctx: Ctx, into: string | undefined): string {
  if (into === undefined || into === '') return '';
  const id = resolvePath(ctx.model, into);
  const node = id === undefined ? undefined : ctx.model.nodes.get(id);
  return node ? compName(ctx, node) : into.slice(into.lastIndexOf('/') + 1);
}

const ROUND_WORDS: Readonly<Record<string, string>> = {
  FINAL: 'Final', SEMI: 'Semi-finals', QUARTER: 'Quarter-finals', ROUND16: 'Round of 16', ROUND32: 'Round of 32', ROUND64: 'Round of 64',
  THIRDPLACE: 'Third place', PLAYOFF: 'Play-off', QUALIFY: 'Qualifying round', ROUNDX: 'Knockout round',
};

/** The rounds a knockout block can be told to be, for the inspector. `''` lets the wiring decide. */
export const ROUND_CHOICES: readonly { value: string; label: string }[] = [
  { value: '', label: 'Worked out from the wiring' },
  ...['FINAL', 'SEMI', 'QUARTER', 'ROUND16', 'ROUND32', 'ROUND64', 'THIRDPLACE', 'ROUNDX'].map((value) => ({ value, label: value === 'ROUNDX' ? 'An early round' : ROUND_WORDS[value]! })),
];

/** A round's name. An early round is numbered among the knockout rounds, as the engine names it (`FCE_Round_3`). */
export function roundWord(situation: string | null, number = 0): string {
  if ((situation ?? 'ROUNDX') === 'ROUNDX' && number > 0) return `Round ${number}`;
  return ROUND_WORDS[situation ?? 'ROUNDX'] ?? 'Knockout round';
}

/**
 * What a run of a block's clubs is, in words: "1st – 4th" of a table, "winners" of a round,
 * "top 2 of each group".
 */
export function takeWords(source: Block, first: number, count: number): string {
  const numbers = Array.from({ length: Math.max(0, count) }, (_, i) => first + i);
  switch (source.type) {
    case 'entryLeague': case 'entryClubs': return plural(blockOutputs(source), 'club');
    // A fallback takes no place of its own: it only counts when the entries before it come up short.
    case 'entryRule': return blockOutputs(source) === 0 ? 'A fallback' : plural(blockOutputs(source), 'club');
    case 'knockout': {
      const winners = numbers.filter((n) => n <= source.ties);
      const losers = numbers.filter((n) => n > source.ties).map((n) => n - source.ties);
      const side = (list: number[], one: string, many: string): string | null => {
        if (list.length === 0) return null;
        if (list.length === source.ties) return source.ties === 1 ? `the ${one}` : `the ${many}`;
        return `${one} of tie ${list.length === 1 ? list[0] : `${list[0]} – ${list[list.length - 1]}`}`;
      };
      return [side(winners, 'winner', 'winners'), side(losers, 'loser', 'losers')].filter(Boolean).join(' and ');
    }
    case 'groups': {
      const { groups } = source;
      // Whole ranks read best: the winners of every group, then the runners-up...
      if ((first - 1) % groups === 0 && count % groups === 0 && count > 0) {
        const from = (first - 1) / groups + 1;
        const ranks = count / groups;
        return from === 1 ? (ranks === 1 ? 'the group winners' : `top ${ranks} of each group`) : `${ordinalRanges(Array.from({ length: ranks }, (_, i) => from + i))} of each group`;
      }
      return `${plural(count, 'club')} from number ${first} of the groups`;
    }
    case 'collector':
      // Its places are a ranking: place 1 is the best of the clubs it holds.
      if (count <= 0) return '';
      return first === 1 ? (count === 1 ? 'the best' : `the best ${count}`) : `the ${ordinalRanges(numbers)} best`;
    default:
      return ordinalRanges(numbers);
  }
}

const RANK_WORDS: readonly string[] = ['Group winners', 'Runners-up', 'Third-placed clubs', 'Fourth-placed clubs'];

/**
 * What a collector ranks, as its name on the board: "Third-placed clubs" when the third
 * place of every group is wired into it. "Collector" while nothing is, or while what is
 * wired in is not one place of every group.
 */
export function collectorTitle(o: BlocksOptions, id: BlockId): string {
  const into = o.wires.filter((w) => w.to === id);
  const source = into.length === 1 ? o.blocks.find((b) => b.id === into[0]!.from) : undefined;
  if (source?.type !== 'groups' || !(source.groups >= 1)) return 'Collector';
  const first = into[0]!.first ?? 1;
  if ((first - 1) % source.groups !== 0 || (into[0]!.count ?? blockOutputs(source) - first + 1) !== source.groups) return 'Collector';
  const rank = (first - 1) / source.groups;
  return RANK_WORDS[rank] ?? `Clubs placed ${ordinalRanges([rank + 1])}`;
}

function stageWords(block: Block, situation: string | null, number: number, collector: { title: string; on: number }): { kind: FlowBlock['kind']; label: string; title: string; sub: string } {
  switch (block.type) {
    case 'table':
      return { kind: 'table', label: 'League table', title: 'League', sub: `${plural(block.clubs, 'club')} · ${plural(leagueRounds(block.clubs, block.games), 'matchday')}` };
    case 'groups':
      return { kind: 'groups', label: 'Groups', title: 'Group stage', sub: `${plural(block.groups, 'group')} of ${block.size} · ${plural(leagueRounds(block.size, block.games), 'matchday')}` };
    case 'knockout':
      return {
        kind: block.legs === 2 ? 'two-leg' : 'knockout', label: block.legs === 2 ? 'Two-leg tie' : 'Knockout round', title: roundWord(situation, number),
        sub: [plural(block.ties, 'tie'), block.legs === 2 && 'two legs'].filter(Boolean).join(' · '),
      };
    case 'pot':
      return { kind: 'pots', label: 'Draw / pots', title: block.drawn ? 'Draw' : 'Pot', sub: [plural(block.clubs, 'club'), block.drawn && 'shuffled'].filter(Boolean).join(' · ') };
    case 'collector':
      return {
        kind: 'pots', label: 'Collector', title: collector.title,
        sub: [plural(block.clubs, 'club'), collector.on > 0 && (collector.on >= block.clubs ? 'all go on' : `the best ${collector.on} go on`)].filter(Boolean).join(' · '),
      };
    default:
      return { kind: 'entry', label: '', title: '', sub: '' };
  }
}

export function blocksFlow(ctx: Ctx, o: BlocksOptions): BlocksFlow {
  const report = inspectBlocks(o);
  const byId = new Map(o.blocks.map((b) => [b.id, b]));
  const stages = o.blocks.filter(isStageBlock);
  const stageIndex = new Map(stages.map((b, i) => [b.id, i]));

  // --- links: one per pair of blocks, in the order of their first wire ---
  const links: FlowLink[] = [];
  for (const w of o.wires) {
    if (!byId.has(w.from) || !byId.has(w.to)) continue;
    const link = links.find((l) => l.from === w.from && l.to === w.to);
    if (link) link.wires.push(w);
    else links.push({ from: w.from, to: w.to, wires: [w] });
  }

  /** The colour of each place of a table: what an exit makes of it, or that it plays on. */
  const dots = (block: Block): Tone[] => {
    if (block.type !== 'table') return [];
    const tones = new Array<Tone>(block.clubs).fill('neutral');
    const paint = (w: BlockWire, tone: Tone, over: boolean): void => {
      const first = w.first ?? 1;
      const count = w.count ?? block.clubs - first + 1;
      for (let k = first - 1; k < first - 1 + count && k < tones.length; k++) if (k >= 0 && (over || tones[k] === 'neutral')) tones[k] = tone;
    };
    for (const w of o.wires) {
      if (w.from !== block.id) continue;
      const target = byId.get(w.to);
      if (target && isStageBlock(target)) paint(w, 'knockout', true);
    }
    // An exit says more than "plays on", and the title more than promotion or a continental place.
    for (const kind of ['relegation', 'relegationPlayoff', 'promotionPlayoff', 'promotion', 'continental', 'champion'] as const) {
      for (const w of o.wires) {
        const target = byId.get(w.to);
        if (w.from === block.id && target?.type === 'exit' && target.exit === kind) paint(w, EXIT_TONE[kind], true);
      }
    }
    return tones;
  };

  const blocks: FlowBlock[] = [];
  const firstFillable = stages.findIndex((b) => b.type === 'table' || b.type === 'pot');
  for (const block of o.blocks) {
    const status = report.blocks[block.id];
    const problem = status?.problems[0] ?? null;
    if (isStageBlock(block)) {
      const words = stageWords(
        block, status?.situation ?? null, stages.filter((b) => b.type === 'knockout').indexOf(block as never) + 1,
        { title: block.type === 'collector' ? collectorTitle(o, block.id) : '', on: status?.taken ?? 0 },
      );
      blocks.push({ key: block.id, ...words, tone: null, dots: dots(block), column: stageIndex.get(block.id)!, band: 'stage', focus: null, problem });
    } else if (isEntryBlock(block)) {
      const target = o.wires.find((w) => w.from === block.id)?.to;
      const column = (target !== undefined ? stageIndex.get(target) : undefined) ?? Math.max(0, firstFillable);
      const names = block.type === 'entryClubs' ? block.teams.slice(0, 3).map((t) => teamName(ctx, t)) : [];
      if (block.type === 'entryRule') {
        const words = fillTitle(ctx, block.fill);
        const label = entryKindInfo(fillKind(block.fill)).label;
        blocks.push({
          key: block.id, kind: 'entry', tone: null, dots: [], column, band: 'entry', focus: null, problem,
          label: `Entry · ${label.charAt(0).toLowerCase()}${label.slice(1)}`, title: words.title,
          sub: block.spare === true ? `fallback · ${words.sub}` : words.sub,
        });
        continue;
      }
      blocks.push({
        key: block.id, kind: 'entry', tone: null, dots: [], column, band: 'entry', focus: null, problem,
        label: block.type === 'entryLeague' ? 'Entry · from league' : 'Entry · pick teams',
        title: block.type === 'entryLeague' ? leagueLabel(ctx, block.league) : plural(block.teams.length, 'named club'),
        sub: block.type === 'entryLeague' ? plural(block.clubs, 'club') : (names.length > 0 ? `${names.join(', ')}${block.teams.length > names.length ? '...' : ''}` : 'none yet'),
      });
    } else {
      const words = EXIT_WORDS[block.exit];
      const into = o.wires.filter((w) => w.to === block.id);
      const what = into.map((w) => {
        const source = byId.get(w.from);
        return source ? takeWords(source, w.first ?? 1, w.count ?? blockOutputs(source) - (w.first ?? 1) + 1) : '';
      }).filter((t) => t !== '');
      const goesTo = block.league !== undefined && (block.exit === 'promotion' || block.exit === 'relegation') ? ` to ${leagueLabel(ctx, block.league)}` : '';
      // A continental exit is named by where it leads.
      const leadsInto = block.exit === 'continental' ? leadsIntoName(ctx, block.into) : '';
      blocks.push({
        key: block.id, kind: 'exit', label: words.label, title: leadsInto !== '' ? `Into ${leadsInto}` : `${words.title}${goesTo}`, sub: what.length > 0 ? what.join(', ') : 'nothing wired in yet',
        tone: EXIT_TONE[block.exit], dots: [], column: stages.length, band: 'exit', focus: null, problem,
      });
    }
  }

  const wires: FlowWire[] = links.map((link) => {
    const target = byId.get(link.to);
    const reports = link.wires.map((w) => report.wires[w.id]);
    return {
      from: link.from, to: link.to,
      tone: target?.type === 'exit' ? EXIT_TONE[target.exit] : null,
      drawn: reports.some((r) => r?.drawn === true),
      count: reports.reduce((n, r) => n + (r?.clubs ?? 0), 0),
      broken: reports.some((r) => (r?.problems.length ?? 0) > 0),
    };
  });

  const open = report.problems.length
    + Object.values(report.blocks).filter((b) => b.problems.length > 0).length
    + Object.values(report.wires).filter((w) => w.problems.length > 0).length;
  return { vm: { blocks, wires, columns: stages.length }, report, links, open };
}
