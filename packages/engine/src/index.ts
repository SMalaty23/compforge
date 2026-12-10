/**
 * @compforge/engine: the FC 27 compdata engine.
 *
 * Pure TypeScript with no UI and no disk access, so the same code runs in the
 * desktop app, the CLI and the tests. Disk helpers live in `@compforge/engine/node`.
 */
export * from './schema.ts';
export * from './text.ts';
export * from './model.ts';
export * from './renumber.ts';
export * from './edit.ts';
export * from './delete.ts';
export * from './entry.ts';
export * from './prototype.ts';
export * from './templates/index.ts';
export * from './nation.ts';
export * from './league.ts';
export * from './pool.ts';
export * from './club.ts';
export * from './national.ts';
export * from './ratings.ts';
export * from './made-players.ts';
export * from './fillers.ts';
export * from './kits.ts';
export * from './squad.ts';
export * from './fifa.ts';
export * from './diff.ts';
export * from './limits.ts';
export * from './validate.ts';
export type { DbLookup } from './validate-db.ts';
export * from './db.ts';
export * from './export.ts';
export * from './project.ts';
export * from './simulate/index.ts';
export * from './analyze/index.ts';
export * from './worlddb/index.ts';
export { fmt, plural, toInt } from './util.ts';
