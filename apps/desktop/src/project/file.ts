/**
 * Starting a project over, and opening a project file (Samer, 9 Dec 2026: "Start project over").
 *
 * The project lives in the storage of the window that shows the app (CLAUDE.md section 3), so
 * emptying it would lose it for good. Before the project is emptied, or another one takes its
 * place, it is saved as project.json in a new folder under exports/: the same file an export
 * writes at the top of its folder (`projectFile`). The command line builds that project's files
 * again from it, and "Open a project file..." brings it back.
 */
import { plural } from '../model/format.ts';
import { madeClubsOf, parseProjectState, type ProjectState } from './design.ts';
import { exportFolder } from './export.ts';

/** Why a project is put aside: it is emptied, or another project takes its place. */
export type CopyReason = 'start-over' | 'opening';

/** The folder under exports/ a project that is put aside is saved in: `compforge-20261209-203000-before-start-over`. */
export function copyFolder(when: Date, why: CopyReason): string {
  return `${exportFolder(when)}-before-${why}`;
}

/**
 * What a project holds, in words ("1 country, 1 competition and 20 clubs"). Null when it holds nothing
 * to keep: no competition, country, club, national team, group of nations, simplification or deletion.
 */
export function holdsOf(state: ProjectState): string | null {
  const parts = [
    [(state.nations ?? []).length, 'country', 'countries'],
    [state.designs.length, 'competition', 'competitions'],
    [madeClubsOf(state).length, 'club', 'clubs'],
    [(state.nationalTeams ?? []).length, 'national team', 'national teams'],
    [(state.groups ?? []).length, 'group of nations', 'groups of nations'],
    [(state.simplified ?? []).length, 'simplification', 'simplifications'],
    [(state.deleted ?? []).length, 'deletion', 'deletions'],
  ] as const;
  const words = parts.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many));
  if (words.length === 0) return null;
  return words.length === 1 ? words[0]! : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** A project file as it was read: the project, and how many of its competitions could not be read and are left out. */
export type ProjectFileRead = { ok: true; state: ProjectState; dropped: number } | { ok: false; why: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A project from the text of a file: an export's project.json, which carries the Builder's project in its
 * `builder` part, or the Builder's project as the app keeps it. What cannot be read is said; nothing is guessed.
 */
export function readProjectFile(text: string): ProjectFileRead {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, why: 'it is not a JSON file' };
  }
  if (!isRecord(json)) return { ok: false, why: 'it is not a CompForge project' };
  // An export's project.json is the engine's project: the changes it makes (`operations`), with the Builder's own project carried along.
  const engine = Array.isArray(json.operations);
  if (engine && json.builder === undefined) {
    return { ok: false, why: "it holds only the changes a project makes, as the command line reads them, and not the Builder's own project, so the app cannot open it" };
  }
  const raw = engine ? json.builder : json;
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.designs)) return { ok: false, why: 'it is not a CompForge project' };
  const state = parseProjectState(raw);
  const dropped = raw.designs.length - state.designs.length;
  // A file whose every competition is unreadable is not opened as an empty project.
  if (raw.designs.length > 0 && state.designs.length === 0) return { ok: false, why: 'none of its competitions could be read' };
  return { ok: true, state, dropped };
}
