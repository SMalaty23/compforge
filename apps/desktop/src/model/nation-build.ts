/**
 * Building a nation (CLAUDE.md section 4.10): what the World screen needs to offer it.
 *
 * Samer's rule is to copy what the existing nations have, so a new nation is made like one
 * of them. This file finds which nation that could be, what the form starts with and what
 * the engine would write, by letting the engine add the nation to a copy of the model.
 */
import {
  addNation, cloneModel, indexes, LEVEL, nodePath, removeNode, resolvePath, seasonStartOf, setting, toInt,
  type CompNode, type NationSpec,
} from '@compforge/engine';
import type { NationDesign, ProjectState } from '../project/design.ts';
import { nationPath } from '../project/design.ts';
import type { Choice } from './builder.ts';
import type { Ctx } from './context.ts';
import { confederationId, dbNationName, nationName } from './names.ts';

export interface NationBuildVM {
  nationId: number;
  name: string;
  /** Path of the confederation it goes under (`CAF`), or null when compdata has no object for its confederation. */
  confed: string | null;
  confedCode: string;
  /** Existing nations it can be made like: its own confederation's first, then the rest, each by name. */
  like: Choice[];
  /** What the form starts with, or null when there is no nation to copy or no confederation to go under. */
  start: NationSpec | null;
}

/** Nations that can be copied: in compdata, with weather rows of their own (all but the Creation Centre). */
function sources(ctx: Ctx): CompNode[] {
  const weather = indexes(ctx.model).weather;
  return [...ctx.model.nodes.values()].filter((n) => n.level === LEVEL.NATION && (weather.get(n.id)?.length ?? 0) > 0);
}

/**
 * A code for a new nation: the first four letters of its name, as most stock codes are
 * (ENGL, SPAN, MEXI, SCOT). Only a start: stock also has SARB and UNIT, so it stays editable.
 */
export function defaultNationCode(name: string): string {
  return name.normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase();
}

function confedOf(ctx: Ctx, nationId: number): CompNode | null {
  const row = ctx.nations.get(nationId);
  if (!row) return null;
  const root = ctx.model.nodes.get(ctx.model.rootId);
  for (const id of root?.children ?? []) {
    const confed = ctx.model.nodes.get(id);
    if (confed?.level === LEVEL.CONFED && confederationId(ctx, confed) === row.confederation) return confed;
  }
  return null;
}

/** What the "build it" form of a nation that is only in the database starts from. */
export function nationBuildView(ctx: Ctx, nationId: number): NationBuildVM | null {
  if (!ctx.nations.has(nationId)) return null;
  const name = dbNationName(ctx, nationId);
  const confed = confedOf(ctx, nationId);
  const all = sources(ctx).map((n) => ({ node: n, path: nodePath(ctx.model, n.id), label: nationName(ctx, n), near: confed !== null && n.parent === confed.id }));
  all.sort((a, b) => Number(b.near) - Number(a.near) || a.label.localeCompare(b.label, 'en'));
  // A neighbour when there is one; else Saudi Arabia, the first of the nations CLAUDE.md names as the ones to copy.
  const first = all.find((s) => s.near) ?? all.find((s) => s.path === 'AFC/SARB') ?? all[0];
  return {
    nationId,
    name,
    confed: confed ? nodePath(ctx.model, confed.id) : null,
    confedCode: confed?.short ?? '',
    like: all.map((s) => ({ value: s.path, label: s.label })),
    start: confed && first ? { code: defaultNationCode(name), nationId, like: first.path } : null,
  };
}

export interface NationPreview {
  /** Why it cannot be added, in the engine's words, or null. */
  error: string | null;
  /** The settings rows it gets (`key = value`), its own first. Empty when it cannot be added. */
  settings: string[];
  weatherRows: number;
  /** When the season starts there, as the rows say: JUL or JAN. */
  seasonStart: string | null;
  /** January's sunset and dark, as written (`HHMM` without leading zeros), to show what a shift does. */
  januarySunset: string | null;
}

/**
 * What adding a nation under `confedPath` would write. Works on a copy: the model is not
 * changed. `without` is the path of this same nation when the model already holds it (a
 * nation of the project that is being changed): it is taken out of the copy first.
 */
export function previewNation(ctx: Ctx, confedPath: string, spec: NationSpec, without: string | null = null): NationPreview {
  const none: NationPreview = { error: null, settings: [], weatherRows: 0, seasonStart: null, januarySunset: null };
  if (resolvePath(ctx.model, confedPath) === undefined) return { ...none, error: `there is no confederation at "${confedPath}"` };
  const model = cloneModel(ctx.model);
  try {
    const old = without === null ? undefined : resolvePath(model, without);
    if (old !== undefined) removeNode(model, old);
    const id = addNation(model, resolvePath(model, confedPath)!, spec);
    const idx = indexes(model);
    const weather = idx.weather.get(id) ?? [];
    const january = weather[0];
    return {
      error: null,
      settings: (idx.settings.get(id) ?? []).map((r) => `${r[1]} = ${r[1] === 'rule_suspension' && toInt(r[2]) === id ? 'itself' : r[2]}`),
      weatherRows: weather.length,
      seasonStart: seasonStartOf(model, id) ?? null,
      januarySunset: january && january.length >= 2 ? `${january[january.length - 2]} / ${january[january.length - 1]}` : null,
    };
  } catch (e) {
    return { ...none, error: (e instanceof Error ? e.message : String(e)).replace(/^addNation: /, '') };
  }
}

/** The project's own nation at a World key (`CAF/EGYP`), if that is what is open. */
export function projectNationAt(state: ProjectState, key: string): NationDesign | null {
  return (state.nations ?? []).find((n) => nationPath(n) === key) ?? null;
}

/** The nation a nation id stands for in the tree, when compdata (or the project) has it. */
export function builtNationKey(ctx: Ctx, nationId: number): string | null {
  for (const node of ctx.model.nodes.values()) {
    if (node.level === LEVEL.NATION && setting(ctx.model, node.id, 'nation_id') === String(nationId)) return nodePath(ctx.model, node.id);
  }
  return null;
}
