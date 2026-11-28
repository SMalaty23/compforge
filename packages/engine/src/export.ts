/**
 * The export gate (CLAUDE.md §0.4, §7): every export is renumbered and validated
 * first, and nothing is written while errors exist.
 */
import { cloneModel, nodeLabel, serialize, type CompdataFiles, type Model } from './model.ts';
import { renumber, type RenumberResult } from './renumber.ts';
import { toInt } from './util.ts';
import { countIssues, validate, type Issue, type IssueCounts, type ValidateOptions } from './validate.ts';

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
