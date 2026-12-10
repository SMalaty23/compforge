/**
 * The export gate (CLAUDE.md §0.4, §7): every export is renumbered and validated
 * first, and nothing is written while errors exist.
 */
import { LIVE_EDITOR_LIMITS_FILE } from './limits.ts';
import { cloneModel, nodeLabel, serialize, type CompdataFiles, type Model } from './model.ts';
import { renumber, type RenumberResult } from './renumber.ts';
import type { FileName } from './schema.ts';
import { toInt } from './util.ts';
import { countIssues, validate, type Issue, type IssueCounts, type ValidateOptions } from './validate.ts';

/**
 * How the files of an export are sorted (Samer, 4 Dec 2026: "sort the exports into compdata
 * and squadfiles"). FET takes the compdata files and the database tables in two different
 * places, so each kind has a folder of its own inside the export's folder. The app and the
 * command line both write this layout, and the two writers of the app (the dev server and
 * the desktop window) take a file in one of these two folders or at the top, nowhere else.
 *
 * What is neither stays at the top of the export's folder: the names to add in FET
 * (`strings_to_add.txt`) and the project file. Where those two go is Claude's choice.
 */
export const EXPORT_DIRS = { compdata: 'compdata', tables: 'squadfiles' } as const;

/** A compdata file's place in an export, from the export's folder and always written with `/`: `compdata/compobj.txt`. */
export function exportCompdataFile(file: FileName): string {
  return `${EXPORT_DIRS.compdata}/${file}.txt`;
}

/** A database table's place in an export: `squadfiles/teams.txt`. The file keeps the table's own name, as FET exported it. */
export function exportTableFile(table: string): string {
  return `${EXPORT_DIRS.tables}/${table}.txt`;
}

/**
 * The place in an export of the LIVE_EDITOR_LIMITS.json that raises FC 27's limits a project
 * passes (Samer, 9 Dec 2026): next to the compdata files, because Live Editor reads it from
 * FET's legacy compdata folder, where those files go (its wiki, "Compdata Limits").
 */
export const EXPORT_LIVE_EDITOR_LIMITS = `${EXPORT_DIRS.compdata}/${LIVE_EDITOR_LIMITS_FILE}`;

export interface ExportResult extends IssueCounts {
  /** True when there are no errors. Warnings do not block, but the caller should ask before writing. */
  ok: boolean;
  /** The files to write, or null when errors block the export. */
  files: CompdataFiles | null;
  /** Issues of exactly what would be written (ids are the final, renumbered ones). */
  issues: Issue[];
  /** What renumbering did, including the old -> new id map. */
  renumber: RenumberResult;
  /** The renumbered copy that was validated. The model passed in is not changed. */
  model: Model;
}

/**
 * Work out what an export would write: copy the model, renumber the copy, validate it.
 * The original model is never changed, and the original files are never touched
 * (CLAUDE.md §0.2): the caller writes `files` to a new folder.
 */
export function prepareExport(model: Model, opts: ValidateOptions = {}): ExportResult {
  const candidate = cloneModel(model);
  const result = renumber(candidate);
  const issues = validate(candidate, opts);

  // A reference that pointed at nothing before renumbering may now sit on a real id.
  // The validator can no longer see that, so it is reported here.
  for (const d of result.dangling) {
    const landedOn = toInt(d.value);
    if (!candidate.nodes.has(landedOn)) continue; // still points at nothing: the validator has reported it
    issues.push({
      sev: 'error',
      code: 'ref.captured',
      file: d.file,
      id: landedOn,
      line: d.line,
      msg: `Line ${d.line}: id ${d.value} did not exist when this row was written. After renumbering that number belongs to ${nodeLabel(candidate, landedOn)}, which is not what the row meant. Fix or remove the row.`,
    });
  }

  const counts = countIssues(issues);
  return {
    ...counts,
    ok: counts.errors === 0,
    files: counts.errors === 0 ? serialize(candidate) : null,
    issues,
    renumber: result,
    model: candidate,
  };
}
