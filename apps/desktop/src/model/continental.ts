/**
 * A continental exit of a board as its form shows it (CLAUDE.md section 7; Samer, 7 Dec 2026:
 * "Exit adds the way in"): the competitions of the project it can lead into, the row each run
 * of its places asks of that competition, whether the row is there, and what it brings as the
 * files stand. What a row brings is the engine's own seating of the working model, never a
 * guess of the screen's.
 */
import {
  CONTINENTAL_LABEL_KEY, continentalWays, renderText, resolvePath,
  type BlockId, type BlocksOptions, type ContinentalLabel, type ContinentalWay, type EntryOutcome, type ExitBlock, type FillSpec,
} from '@compforge/engine';
import { continentalTarget, continentalTargets, wayInState, type ContinentalTarget } from '../project/continental.ts';
import { fillsOf, pathOf, wayInList, type Design, type ProjectState } from '../project/design.ts';
import { builderHref } from '../router.ts';
import type { Choice } from './builder.ts';
import type { Ctx } from './context.ts';
import { entryKindInfo, fillKind, fillWords } from './entries.ts';
import { ordinal, ordinalRanges } from './format.ts';
import { compTable, startSeating } from './members.ts';
import { teamName, text } from './names.ts';
import { simNames } from './simulate.ts';

export interface ExitWayVM {
  /** What of the board it is about: places of a league table, or the winner of the final. */
  of: 'table' | 'final';
  source: BlockId;
  /** The places of that block, from 1. */
  places: number[];
  /** The row it asks of the other competition, or null while the board does not say enough for one. */
  fill: FillSpec | null;
  /** The row in words, with the task it is written as. */
  row: { words: string; action: string; entry: string } | null;
  /**
   * `there`: that competition's ways in hold the row. `missing`: they do not. `differs`: one row of
   * its kind says something else. `several`: several rows of its kind together say something else.
   * `unsaid`: the board does not say enough for a row. `unbuilt`: this board is not built, so no
   * other competition can read it yet. `nowhere`: no competition is picked, or the one that was is gone.
   */
  state: 'there' | 'missing' | 'differs' | 'several' | 'unsaid' | 'unbuilt' | 'nowhere';
  /** The row that is there and says something else, in words. */
  has: string | null;
  /** How many rows of its kind are there, when they are several. */
  rows: number;
  /** What the row brings as the files stand, once it is there and both competitions are built. */
  brings: string | null;
  /** In amber: what to know before trusting it. */
  warn: string | null;
  /** The label it writes next to these places in this competition, in a sentence (Samer, 8 Dec 2026: "Write the label"). */
  labelWords: string;
}

export interface ContinentalExitVM {
  /** Where it can lead: the competitions of the project that take their clubs by ways in and sit under no nation. */
  targets: Choice[];
  /** The one that is picked. Null when none is, or when it is not in the project any more. */
  target: (ContinentalTarget & { label: string; href: string }) | null;
  /** What the exit names, when no such competition is in the project. */
  gone: string | null;
  ways: ExitWayVM[];
  /** The label next to its places: `''` while the exit names none and writes what stock writes for the same places. */
  label: { value: ContinentalLabel | ''; choices: Choice[] };
}

const targetLabel = (t: ContinentalTarget): string => `${t.name !== '' ? t.name : 'No name yet'} · ${t.path}`;

/**
 * The game's own text for each label, from the language strings. That a label shows the string
 * of its name (`info_label_slot_acl`, `CM_Standings_Label_ACL`) is read off the names: the
 * game's strings have one for every label key stock writes, and no other file says it.
 */
const LABEL_STRING: Readonly<Record<'acl' | 'uel', string>> = { acl: 'CM_Standings_Label_ACL', uel: 'CM_Standings_Label_UEL' };

/** `"Asia Continental Cup"`, or null when the language strings have no text for it. */
function labelText(ctx: Ctx, label: 'acl' | 'uel'): string | null {
  return text(ctx, LABEL_STRING[label]) ?? null;
}

/** The choices of the label, each with the game's text for it. */
function labelChoices(ctx: Ctx): Choice[] {
  const shown = (label: 'acl' | 'uel'): string => {
    const words = labelText(ctx, label);
    return words === null ? CONTINENTAL_LABEL_KEY[label] : `${words} · ${CONTINENTAL_LABEL_KEY[label]}`;
  };
  return [
    { value: '', label: 'As stock writes it: acl next to places of a league table, uel next to the winner of a final' },
    { value: 'acl', label: shown('acl') },
    { value: 'uel', label: shown('uel') },
    { value: 'none', label: 'No label' },
  ];
}

/** The label of one run of places, in a sentence. */
function labelWordsOf(ctx: Ctx, way: ContinentalWay): string {
  const label = way.label === null ? null : (Object.keys(CONTINENTAL_LABEL_KEY) as ('acl' | 'uel')[]).find((l) => CONTINENTAL_LABEL_KEY[l] === way.label) ?? null;
  if (label === null) return 'No label next to these places.';
  const words = labelText(ctx, label);
  const shows = words === null ? '' : `, which the game's strings have as "${words}"`;
  const where = way.of === 'final' ? 'the winner of the final' : ordinalRanges(way.labelled);
  const champion = way.places.filter((place) => !way.labelled.includes(place));
  const keeps = champion.length === 0 ? ''
    : ` ${ordinalRanges(champion)} ${champion.length === 1 ? 'keeps' : 'keep'} the champion's label alone, as the champion's place does on stock's three Asian tables.`;
  return way.labelled.length === 0
    ? `No label next to these places: ${ordinalRanges(champion)} ${champion.length === 1 ? 'keeps' : 'keep'} the champion's label alone, as the champion's place does on stock's three Asian tables.`
    : `Next to ${where} it writes ${way.label}${shows}.${keeps}`;
}

/** "Al Ahly (1st) and Zamalek (2nd)". */
function listed(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

const NAME_THE_WINNER = 'Name last season\'s winner under "Last season" in the settings of this competition.';

/** What the rows of one kind brought into a competition as the season starts, in a sentence. */
function broughtWords(ctx: Ctx, outcomes: readonly EntryOutcome[], of: 'table' | 'final'): { text: string; places: number[] } | null {
  if (outcomes.length === 0) return null;
  const stopped = outcomes.find((o) => o.state !== 'applied');
  if (stopped) {
    if (stopped.state === 'unreached') {
      return { text: 'As the files stand nobody can say what it brings: a way in of that competition that comes before this row cannot be read, so the rows after it are not applied. Open that competition to see which.', places: [] };
    }
    // The row itself seats nobody, and its competition stops there: a winner nobody is named for, mostly.
    const why = stopped.why !== null ? ` ${renderText(stopped.why, simNames(ctx, 0))}` : '';
    return { text: `As the files stand it brings nobody, and the dry run stops that competition there.${why}${of === 'final' ? ` ${NAME_THE_WINNER}` : ''}`, places: [] };
  }
  const seating = startSeating(ctx);
  const places: number[] = [];
  const clubs = outcomes.flatMap((o) => o.seated.map((s) => {
    const origin = seating.groups.get(o.group)?.seats[s.place - 1]?.origin;
    if (origin?.kind === 'league') {
      places.push(origin.place);
      return `${teamName(ctx, s.team)} (${ordinal(origin.place)})`;
    }
    if (origin?.kind === 'instead') return `${teamName(ctx, s.team)}, in for ${teamName(ctx, origin.of)}, who are in already`;
    return teamName(ctx, s.team);
  }));
  if (clubs.length > 0) {
    const short = of === 'table' ? outcomes.reduce((n, o) => n + (o.asked ?? 0), 0) - clubs.length : 0;
    const passed = outcomes.flatMap((o) => o.passed);
    const why = short <= 0 ? ''
      : passed.some((p) => p.why === 'cap') ? ` That is ${short} fewer than it asks for: its country has its share of clubs there already.`
        : outcomes.some((o) => o.over > 0) ? ` That is ${short} fewer than it asks for: the pot was full.`
          : ` That is ${short} fewer than it asks for.`;
    return { text: `As the files stand it brings ${listed(clubs)}.${why}`, places };
  }
  if (outcomes.every((o) => o.room === 0)) {
    return { text: 'As the files stand it brings nobody: every place of that competition is taken before its turn comes. Move the row up there, or take another row out.', places };
  }
  return {
    text: of === 'final'
      ? 'As the files stand it brings nobody: nobody is known to have won this competition last season. Name the winner under "Last season".'
      : 'As the files stand it brings nobody: every club it could take is in already, or its country has its share.',
    places,
  };
}

/**
 * A continental exit of the board `options` of design `self`: where it can lead and what each
 * of its ways asks for. `built` is the path the board was built into, or null while it is not.
 */
export function continentalExitView(ctx: Ctx, state: ProjectState, self: Design, options: BlocksOptions, block: ExitBlock, built: string | null): ContinentalExitVM {
  const targets = continentalTargets(state, self.id);
  const picked = continentalTarget(state, self.id, block.into);
  const target = picked ? { ...picked, label: picked.name !== '' ? picked.name : picked.path, href: builderHref(picked.design) } : null;
  const targetDesign = picked ? state.designs.find((d) => d.id === picked.design) : undefined;
  // A list of ways in, or the entry blocks of a board: both are read as rows.
  const fills = picked && targetDesign ? (wayInList(targetDesign, picked.part) ?? fillsOf(targetDesign, picked.part)) : null;
  const targetComp = picked ? resolvePath(ctx.model, picked.path) : undefined;
  const selfComp = built === null ? undefined : resolvePath(ctx.model, built);
  // The row names this competition by where it sits, built or not.
  const ways = continentalWays(options, built ?? pathOf(self)).filter((way) => way.exit.id === block.id);

  return {
    targets: targets.map((t) => ({ value: t.path, label: targetLabel(t) })),
    target,
    gone: target === null && typeof block.into === 'string' && block.into !== '' ? block.into : null,
    label: { value: block.label ?? '', choices: labelChoices(ctx) },
    ways: ways.map((way): ExitWayVM => {
      const base = { of: way.of, source: way.source, places: way.places, fill: way.fill, has: null, rows: 0, brings: null, warn: null, labelWords: labelWordsOf(ctx, way) };
      const kind = way.fill === null ? null : entryKindInfo(fillKind(way.fill));
      const row = way.fill === null || kind === null ? null : { words: fillWords(ctx, way.fill), action: kind.action, entry: kind.label };
      // A run of places that does not start at the top: a row cannot ask for the third club alone.
      const below = way.of === 'table' && way.places.some((place, i) => place !== i + 1);
      // A winner nobody is named for: the row would seat nobody, and a competition that reads an empty place is left out of the dry run.
      const noWinner = way.of === 'final' && selfComp !== undefined && (compTable(ctx, selfComp)[0] ?? null) === null;
      const warn = below
        ? `A row with a cap takes the league's best clubs that are not in that competition already, as the season starts. So ${ordinalRanges(way.places)} only `
          + `${way.places.length === 1 ? 'comes' : 'come'} out as wired when that competition leaves out the clubs of the cup that takes the places above: the lower cup of `
          + '"Two cups that hang together" does that for the upper one. In any other competition the row takes the top of the table.'
        : noWinner
          ? `Nobody is named as last season's winner of this competition. Until somebody is, the row brings nobody and the dry run stops that competition there. ${NAME_THE_WINNER}`
          : null;
      if (fills === null) return { ...base, row, warn, state: 'nowhere' };
      if (way.fill === null) return { ...base, row, warn, state: 'unsaid' };
      const found = wayInState(fills, way.fill);
      if (found.kind !== 'there') {
        return {
          ...base, row, warn,
          state: built === null ? 'unbuilt' : found.kind,
          has: found.kind === 'differs' ? fillWords(ctx, found.has) : null,
          rows: found.kind === 'several' ? found.rows : 0,
        };
      }
      // What it brings: the rows of its kind in that competition, as the engine seated them.
      const fill = way.fill;
      const outcomes = targetComp === undefined ? [] : startSeating(ctx).rows.filter((o) => o.comp === targetComp && (
        'top' in fill ? o.rule.kind === 'leagueCapped' && o.rule.league === fill.league
          : o.rule.kind === 'tableBackupLeague' && selfComp !== undefined && o.rule.comp === selfComp
      ));
      const brought = broughtWords(ctx, outcomes, way.of);
      // A club came from a place that is not wired: said in so many words. A place that is wired and brings nobody
      // (its club is in already, or its country has its share) is in the sentence about what the row brings.
      const stray = brought !== null && way.of === 'table' && brought.places.some((place) => !way.places.includes(place));
      const other = stray && brought !== null
        ? `${ordinalRanges(way.places)} ${way.places.length === 1 ? 'is' : 'are'} wired into this exit, and the row brings ${ordinalRanges([...brought.places].sort((a, b) => a - b))}. ` : '';
      // Places below the top that come out as wired need no warning any more. A winner nobody is named for is in the
      // sentence about what the row brings.
      const asWired = brought !== null && brought.places.length > 0 && !stray;
      const said = `${other}${below && warn !== null && !asWired ? warn : ''}`.trim();
      return { ...base, row, state: 'there', brings: brought?.text ?? null, warn: said !== '' ? said : null };
    }),
  };
}
