/**
 * Deleting a stock competition, putting it back, and building a design in its place (Samer, 9 Dec
 * 2026: "make it so we can delete pre existing comps and rebuild them with other stuff, or just
 * delete them"). His answers of that day: the rows of other competitions that name it go with it;
 * a league's competition may go while its clubs stay in its league; a design in its place has its
 * asset id; and it takes over its last season.
 *
 * The project's record is in design.ts (`Deletion`), and what is taken out when the project is
 * built is in working.ts. Here are the steps the screens take. Nothing here knows about React.
 */
import { LEVEL, resolvePath, samePathRow, toInt, type Link, type PathRow } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { FIRST_ASSET_ID, FIRST_PRESEASON_CODE, freeNumber, newDesign } from './defaults.ts';
import {
  deletionOf, replacementOf, takesLastSeason, updateDesign, withDeleted, withLastSeason, withoutDeleted, withPointed,
  type DeleteLogEntry, type Design, type DesignKind, type ProjectState,
} from './design.ts';
import type { BuiltDeletion } from './working.ts';

/** The design with another number for one of its competitions: its asset id, or a pre-season tournament's code. */
export function withNumber(design: Design, part: number, n: number): Design {
  switch (design.kind) {
    case 'preseason': return { ...design, options: { ...design.options, code: n } };
    case 'aperturaClausura': return { ...design, options: part === 0 ? { ...design.options, assetId: n } : { ...design.options, clausuraId: n } };
    case 'cupPair': return { ...design, options: part === 0 ? { ...design.options, assetId: n } : { ...design.options, lowerId: n } };
    default: return { ...design, options: { ...design.options, assetId: n } } as Design;
  }
}

/**
 * Undo a deletion: the stock competition is back in what an export writes. A design in its place
 * gets a number of its own first (the next free one), so it stays in the project as a competition
 * of its own and does not stand where the stock one is back. That is Claude's: nothing of it is lost.
 */
export function restoreDeleted(ctx: Ctx, state: ProjectState, path: string, at: string): ProjectState {
  const taking = replacementOf(state, path);
  const next = withoutDeleted(state, path, at);
  if (!taking || next === state) return next;
  const number = freeNumber(ctx, next, taking.design.kind === 'preseason' ? FIRST_PRESEASON_CODE : FIRST_ASSET_ID);
  return updateDesign(next, taking.design.id, (d) => withNumber(d, taking.part, number));
}

/** What a design in a deleted competition's place takes from it. */
export interface ReplaceTarget {
  /** The stock competition's path, its parent's, and its level (a competition, or a pre-season tournament). */
  path: string;
  parent: string;
  level: number;
  /** The number in its short name: its asset id, or a pre-season tournament's code. */
  number: number;
  name: string;
  /** Last season's places, champion first (initteams.txt); `-1` where nobody is known. */
  lastSeason: number[];
}

/** The formats that can take a deleted competition's place: a pre-season tournament for a pre-season tournament, any other format for a competition. */
export function replacementKinds(level: number): DesignKind[] {
  return level === LEVEL.SPECIAL
    ? ['preseason']
    : ['league', 'aperturaClausura', 'splitLeague', 'playoff', 'relegationPlayoff', 'cup', 'groupsKnockout', 'leaguePhase', 'cupPair', 'superCup', 'blocks'];
}

/**
 * A new design of `kind` in the place of the stock competition `target`: under its parent, with its
 * number (Samer: "always its id") and its name, and with its last season where the format keeps a
 * table (Samer: "take them over"). Everything else is the format's own default, as for any new design.
 */
export function replacementDesign(ctx: Ctx, state: ProjectState, target: ReplaceTarget, kind: DesignKind): Design {
  const fresh = newDesign(ctx, state, kind, target.parent);
  const numbered = withNumber({ ...fresh, parent: target.parent, name: target.name }, 0, target.number);
  return takesLastSeason(numbered) && target.lastSeason.length > 0 ? withLastSeason(numbered, 0, target.lastSeason) : numbered;
}

/**
 * The project with the stock competition `target` deleted, when it is not yet, and a new design of
 * `kind` in its place. `pointed` are the rows of other competitions that name it which the new one
 * is to name instead. Returns the new project and the design's id, to open it in the Builder.
 */
export function replaceWith(
  ctx: Ctx, state: ProjectState, target: ReplaceTarget, kind: DesignKind, pointed: readonly PathRow[], noted: Omit<DeleteLogEntry, 'what' | 'competition' | 'name'>,
): { state: ProjectState; design: string } {
  const deleted = deletionOf(state, target.path)
    ? withPointed(state, target.path, pointed)
    : withDeleted(state, { competition: target.path, name: target.name, pointed: [...pointed] }, noted);
  const design = replacementDesign(ctx, deleted, target, kind);
  return { state: { ...deleted, designs: [...deleted.designs, design] }, design: design.id };
}

/** The rows of other competitions a design in a competition's place is offered first: those that name the competition itself, not a stage or a group of it. */
export function wholeLinks(links: readonly Link[]): PathRow[] {
  return links.filter((l) => l.names === '').map((l) => l.path);
}

/** Where a row of another competition stands against the design in a deleted competition's place. */
export type PointState =
  /** It names the design now. */
  | 'pointed'
  /** The design writes the same row itself, so the old one went. */
  | 'already'
  /** The project asked for it, and the design has nothing at its address: it went, and nothing is exported until that is put right. */
  | 'failed'
  /** It can be pointed at the design: the design has an object of the same kind at its address. */
  | 'can'
  /** It cannot: the design has nothing of that kind at its address. */
  | 'cannot'
  /** No design is in the competition's place: it goes with it. */
  | 'goes';

export interface PointLine {
  link: Link;
  state: PointState;
  /** For `failed` and `cannot`: why. */
  why: string | null;
}

/** Every row of another competition that named a deleted competition, and where it stands. */
export function pointLines(ctx: Ctx, built: BuiltDeletion): PointLine[] {
  const links = built.effect?.links ?? [];
  return links.map((link): PointLine => {
    if (built.pointed.some((r) => samePathRow(r, link.path))) return { link, state: 'pointed', why: null };
    if (built.already.some((r) => samePathRow(r, link.path))) return { link, state: 'already', why: null };
    const failed = built.failed.find((f) => samePathRow(f.row, link.path));
    if (failed) return { link, state: 'failed', why: failed.why };
    if (built.replacedBy === null) return { link, state: 'goes', why: null };
    if (link.names === '') return { link, state: 'can', why: null };
    const id = resolvePath(ctx.model, `${built.competition}/${link.names}`);
    const there = id === undefined ? undefined : ctx.model.nodes.get(id);
    if (!there) return { link, state: 'cannot', why: `the new competition has no ${link.names}` };
    if (there.level !== link.level) return { link, state: 'cannot', why: `${link.names} of the new competition is another kind of object` };
    return { link, state: 'can', why: null };
  });
}

/** What a design in the place of the deleted competition `built` takes from it, read from what the project recorded when it was taken out. */
export function targetOf(built: BuiltDeletion, name: string): ReplaceTarget | null {
  if (built.level === null) return null;
  const cut = built.competition.lastIndexOf('/');
  const short = built.competition.slice(cut + 1);
  const number = toInt(short.slice(1));
  if (!short.startsWith('C') || Number.isNaN(number)) return null;
  return { path: built.competition, parent: cut === -1 ? '' : built.competition.slice(0, cut), level: built.level, number, name, lastSeason: [...built.lastSeason] };
}

/** The project with one more, or one fewer, row of another competition pointed at the design in a deleted competition's place. */
export function togglePointed(state: ProjectState, path: string, row: PathRow, on: boolean): ProjectState {
  const deletion = deletionOf(state, path);
  if (!deletion) return state;
  const others = (deletion.pointed ?? []).filter((r) => !samePathRow(r, row));
  return withPointed(state, path, on ? [...others, row] : others);
}
