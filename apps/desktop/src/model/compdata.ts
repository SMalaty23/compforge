/**
 * The Compdata view (CLAUDE.md section 7.2): the exact lines of every file that belong to
 * one competition, with their line numbers. Lines are the text the engine would write
 * back, which for an untouched model is byte for byte what is in the file.
 */
import {
  DATA_FILES, isLiveNode, refColumns, subtreeIds, toInt, type CompNode, type DataFile, type FileName,
} from '@compforge/engine';
import type { Ctx } from './context.ts';

export interface CompdataLine {
  /** 1-based line number in the file. */
  line: number;
  text: string;
  /** Set when the line belongs to another object and only points at this competition. */
  pointsHere: boolean;
}

export interface CompdataFile {
  file: FileName;
  why: string;
  lines: CompdataLine[];
}

/** What each file is, in a few words. */
export const FILE_WHY: Readonly<Partial<Record<FileName, string>>> = {
  compobj: 'the competition tree',
  settings: 'rules',
  standings: 'slots in each group',
  advancement: 'who goes where',
  schedule: 'fixture calendar',
  tasks: 'season start and end',
  initteams: "last season's table",
  objectives: 'board objectives',
  compids: 'competition list',
};

/** Files whose rows hang off nations or nothing at all: never part of one competition. */
const SKIP: ReadonlySet<DataFile> = new Set<DataFile>(['weather', 'activeteams']);

/** An object's line of compobj.txt, as it is written. */
export function nodeLine(node: CompNode): string {
  return (node.raw ?? [String(node.id), String(node.level), node.short, node.long, String(node.parent), ...node.extra]).join(',');
}

export function compdataView(ctx: Ctx, comp: CompNode): CompdataFile[] {
  return linesAbout(ctx, new Set(subtreeIds(ctx.model, comp.id)));
}

/**
 * Every line of every file that belongs to, or points at, one of `ids`. For a competition
 * that is its whole subtree; the Structure board asks for a single stage or group.
 */
export function linesAbout(ctx: Ctx, ids: ReadonlySet<number>): CompdataFile[] {
  const model = ctx.model;
  const out: CompdataFile[] = [];

  const tree: CompdataLine[] = [];
  model.nodeList.forEach((node, i) => {
    if (!isLiveNode(model, node) || !ids.has(node.id)) return;
    tree.push({ line: i + 1, text: nodeLine(node), pointsHere: false });
  });
  out.push({ file: 'compobj', why: FILE_WHY.compobj!, lines: tree });

  for (const file of DATA_FILES) {
    if (SKIP.has(file)) continue;
    const lines: CompdataLine[] = [];
    model.rows[file].forEach((row, i) => {
      const refs = refColumns(file, row);
      if (!refs.some((col) => ids.has(toInt(row[col])))) return;
      // The row's first id column says whose row it is; any other match is a pointer from outside.
      const owner = refs[0] === undefined ? NaN : toInt(row[refs[0]]);
      lines.push({ line: i + 1, text: row.join(','), pointsHere: !ids.has(owner) });
    });
    if (lines.length > 0) out.push({ file, why: FILE_WHY[file] ?? '', lines });
  }
  return out;
}
