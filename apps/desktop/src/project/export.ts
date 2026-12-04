/**
 * What an export writes (CLAUDE.md sections 0.2, 4.9, 4B, 7): the 11 compdata files of the
 * working model, the database tables the project changed (`leagues` and `leagueteamlinks`
 * for a new league; `teams`, `players` and the other tables a club has rows in when it
 * makes clubs), the names to add in FET, and the project itself, into a NEW folder under
 * `exports/`.
 * The stock files are never changed, and nothing is written while the validator has
 * errors or a design cannot be built.
 *
 * This file only decides what goes out. Writing is the data source's job.
 */
import { FILES, formatStringsToAdd, PROJECT_VERSION, serializeTable, type Project } from '@compforge/engine';
import { encodeText, type Workspace } from '../workspace/load.ts';
import type { ProjectState } from './design.ts';
import type { Working } from './working.ts';

export const STRINGS_TO_ADD = 'strings_to_add.txt';
export const PROJECT_FILE = 'project.json';

export interface ExportFile {
  name: string;
  bytes: Uint8Array;
}

export interface ExportPlan {
  /** Folder under `exports/`, e.g. `compforge-20261128-154210`. */
  folder: string;
  files: ExportFile[];
  /** Names that still have to be added in FET (the game shows nothing for them until then). */
  strings: number;
  /** Database tables to import in FET: the ones the project wrote rows into. */
  tables: string[];
  warnings: number;
}

export type ExportCheck = { ok: true; plan: ExportPlan } | { ok: false; reason: string };

const two = (n: number): string => String(n).padStart(2, '0');

/** A folder name from the moment of the export, so two exports never land in the same place. */
export function exportFolder(when: Date): string {
  return `compforge-${when.getFullYear()}${two(when.getMonth() + 1)}${two(when.getDate())}-${two(when.getHours())}${two(when.getMinutes())}${two(when.getSeconds())}`;
}

/** Why nothing can be exported right now, or null when an export can go ahead. */
export function exportBlocker(working: Working): string | null {
  const lost = working.nations.filter((n) => n.error !== null).length;
  if (lost > 0) return `${lost === 1 ? 'One country' : `${lost} countries`} cannot be added yet. Open ${lost === 1 ? 'it' : 'them'} on the World screen to see why.`;
  const broken = working.designs.filter((d) => d.error !== null).length;
  if (broken > 0) return `${broken === 1 ? 'One competition' : `${broken} competitions`} cannot be built yet. Open ${broken === 1 ? 'it' : 'them'} in the Builder to see why.`;
  const unwritten = working.leagues.filter((l) => l.error !== null).length;
  if (unwritten > 0) return `${unwritten === 1 ? 'One new league' : `${unwritten} new leagues`} cannot be written into the database yet. Open ${unwritten === 1 ? 'its competition' : 'their competitions'} in the Builder to see why.`;
  const unmade = working.clubs.filter((c) => c.error !== null).length;
  if (unmade > 0) return `${unmade === 1 ? 'One club' : `${unmade} clubs`} cannot be written into the database yet. Open ${unmade === 1 ? 'its' : 'their'} league on the Import screen to see why.`;
  if (working.counts.errors > 0 || working.files === null) {
    return `The validator has ${working.counts.errors === 1 ? 'an error' : `${working.counts.errors} errors`}. Nothing is exported until ${working.counts.errors === 1 ? 'it is' : 'they are'} fixed.`;
  }
  return null;
}

/** The file a database table is written to: its own name, as FET exported it. */
export function tableFile(name: string): string {
  return `${name}.txt`;
}

/** How many files an export writes: the compdata files, the database tables the project changed, the names to add when there are any, and the project. */
export function exportFileCount(working: Working): number {
  return FILES.filter((f) => working.files?.[f] !== undefined).length + working.tables.length + (working.strings.length > 0 ? 1 : 0) + 1;
}

export function planExport(base: Pick<Workspace, 'origin' | 'encodings' | 'dbEncodings'>, state: ProjectState, working: Working, when: Date): ExportCheck {
  const reason = exportBlocker(working);
  if (reason !== null || working.files === null) return { ok: false, reason: reason ?? 'Nothing to export.' };

  const files: ExportFile[] = [];
  for (const f of FILES) {
    const text = working.files[f];
    if (text !== undefined) files.push({ name: `${f}.txt`, bytes: encodeText(text, base.encodings[f] ?? 'utf8') });
  }
  // The tables the project wrote rows into, whole and in FET's own form: every row it did not touch is as FET exported it.
  for (const table of working.tables) {
    files.push({ name: tableFile(table.name), bytes: encodeText(serializeTable(table), base.dbEncodings?.[table.name.toLowerCase()] ?? 'utf8') });
  }
  if (working.strings.length > 0) files.push({ name: STRINGS_TO_ADD, bytes: encodeText(formatStringsToAdd(working.strings), 'utf8') });

  // The project as the command line reads it: `compforge export project.json <out>` gives the same compdata again.
  const project: Project = {
    version: PROJECT_VERSION,
    compdata: base.origin.compdataDir,
    db: base.origin.dbDir,
    nameOverrides: Object.fromEntries(working.nameOverrides),
    operations: working.operations,
    builder: state,
  };
  files.push({ name: PROJECT_FILE, bytes: encodeText(`${JSON.stringify(project, null, 2)}\n`, 'utf8') });

  return {
    ok: true,
    plan: { folder: exportFolder(when), files, strings: working.strings.length, tables: working.tables.map((t) => tableFile(t.name)), warnings: working.counts.warnings },
  };
}
