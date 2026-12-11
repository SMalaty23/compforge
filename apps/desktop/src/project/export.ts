/**
 * What an export writes (CLAUDE.md sections 0.2, 4.9, 4B, 7): the 11 compdata files of the
 * working model, the database tables the project changed (`leagues` and `leagueteamlinks`
 * for a new league; `teams`, `players` and the other tables a club has rows in when it
 * makes clubs; `teamnationlinks` when it adds clubs to a nation's pool), the names to add in
 * FET, and the project itself, into a NEW folder under `exports/`.
 * The stock files are never changed, and nothing is written while the validator has
 * errors or a design cannot be built.
 *
 * An export is sorted (Samer: "sort the exports into compdata and squadfiles"): the compdata
 * files go into its `compdata` folder and the database tables into its `squadfiles` folder,
 * because FET takes the two in two different places. The names to add and the project file
 * stay at the top of the export's folder. The engine names the two folders (`EXPORT_DIRS`),
 * and `compforge export` writes the same layout.
 *
 * A project whose clubs have real kits (CLAUDE.md section 10, KITS.md: kits with all their
 * pieces) also writes kits.json at the top: the list of kits the kit maker paints into the
 * export's `kits` folder. The rows of those kits are in teamkits.txt, which is among the
 * tables. A kit that still needs a piece is not written, and the Export panel says so.
 *
 * A project that passes one of FC 27's compdata limits writes LIVE_EDITOR_LIMITS.json next to
 * its compdata files, which raises the limit when the game is started with Live Editor (Samer,
 * 9 Dec 2026: such a project is never held; the engine's limits.ts has the numbers).
 *
 * This file only decides what goes out. Writing is the data source's job.
 */
import {
  CRESTS_FILE, describeKitsWaiting, EXPORT_LIVE_EDITOR_LIMITS, exportCompdataFile, exportTableFile, FILES, formatCrestManifest, formatKitManifest, formatLiveEditorLimits,
  formatStringsToAdd, KITS_FILE, leagueIdProblem, PROJECT_VERSION, projectCrests, projectKits, projectKitsReport,
  serializeTable, type KitManifest, type Project,
} from '@compforge/engine';
import type { KitLibrary } from '../workspace/kits.ts';
import { encodeText, type Workspace } from '../workspace/load.ts';
import type { ProjectState } from './design.ts';
import type { Working } from './working.ts';

export const STRINGS_TO_ADD = 'strings_to_add.txt';
export const PROJECT_FILE = 'project.json';

export interface ExportFile {
  /** Where the file goes inside the export's folder, written with `/`: `compdata/compobj.txt`, `squadfiles/teams.txt`, `project.json`. */
  name: string;
  bytes: Uint8Array;
}

export interface ExportPlan {
  /** Folder under `exports/`, e.g. `compforge-20261128-154210`. */
  folder: string;
  files: ExportFile[];
  /** Names that still have to be added in FET (the game shows nothing for them until then). */
  strings: number;
  /** Database tables to import in FET: the ones the project wrote rows into, by file name (`teams.txt`). They are in the export's `squadfiles` folder. */
  tables: string[];
  /** Kits the export lists for the kit maker to paint (kits.json), and how many clubs they are of. Both 0 when the project paints none. */
  kits: number;
  kitClubs: number;
  /** Made clubs the export lists for the kit maker to write their crests (crests.json); 0 when the project makes none. */
  crests: number;
  warnings: number;
}

/** The kits a project paints, counted. */
export interface KitsToPaint {
  /** The list the kit maker reads, or null when no club of the project has painted kits. */
  manifest: KitManifest | null;
  kits: number;
  clubs: number;
  /** Why the list cannot be made, or null. */
  error: string | null;
}

/** The kits the kit maker is to paint for what the project makes (`projectKits`). A list that cannot be made says why. */
export function kitsToPaint(working: Pick<Working, 'operations'>): KitsToPaint {
  try {
    const manifest = projectKits(working.operations);
    return { manifest, kits: manifest?.kits.length ?? 0, clubs: new Set(manifest?.kits.map((k) => k.team)).size, error: null };
  } catch (e) {
    return { manifest: null, kits: 0, clubs: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

/** The made clubs' kits that an export does not write, said for the Export panel. */
export interface KitsWaiting {
  /** Clubs CompForge makes, and how many of them have no real kit: they wear the like-club's kits in every slot. */
  clubs: number;
  bare: number;
  /** Drafts: kits that still need a piece, and a line for each club that has one ("Al Ahly: the home kit needs ..."). */
  drafts: number;
  lines: string[];
}

/** What an export leaves the like-clubs' kits for (KITS.md: it says what is missing, and never ships a generic shirt). */
export function kitsWaiting(working: Pick<Working, 'operations'>): KitsWaiting {
  const made = working.operations.flatMap((op) => (op.op === 'addClub' ? [op.spec] : []));
  let report: ReturnType<typeof projectKitsReport>;
  try {
    report = projectKitsReport(working.operations);
  } catch {
    // A kit that cannot be read holds the export already (`exportBlocker`).
    return { clubs: made.length, bare: 0, drafts: 0, lines: [] };
  }
  // A club with a real or a generated kit wears a kit of its own in the game.
  const real = new Set(report.filter((c) => c.real.length + c.generated.length > 0).map((c) => c.team));
  const waiting = report.filter((c) => c.waiting.length > 0);
  return {
    clubs: made.length,
    bare: made.filter((c) => !real.has(c.teamId)).length,
    drafts: waiting.reduce((n, c) => n + c.waiting.length, 0),
    lines: waiting.map((c) => `${c.name}: ${describeKitsWaiting(c.waiting)}`),
  };
}

/**
 * Why an export cannot go out while a real kit names pictures that are not in the kit library:
 * its row would be written and the kit maker could not paint it. Null when they are all there,
 * or when the library is not read (the kit maker checks it again before it paints).
 */
export function kitFilesBlocker(working: Pick<Working, 'operations'>, library: KitLibrary | null): string | null {
  if (library === null) return null;
  let manifest: KitManifest | null;
  try {
    manifest = projectKits(working.operations);
  } catch {
    return null;
  }
  if (manifest === null) return null;
  const there = new Set([...library.clubs.flatMap((c) => c.files), ...library.makers, ...library.sponsors].map((f) => f.place));
  const missing = new Set<string>();
  for (const kit of manifest.kits) {
    // A generated kit names only what it has: no picture of the real kit, no maker's logo, a crest when its club's folder had one.
    const named = [kit.reference, kit.crest, kit.maker?.logo, ...kit.sponsors.map((s) => s.logo)].filter((p): p is string => p !== undefined);
    for (const place of named) if (!there.has(place)) missing.add(place);
  }
  if (missing.size === 0) return null;
  const named = [...missing];
  return `${named.length === 1 ? 'A picture' : `${named.length} pictures`} that real kits are made from ${named.length === 1 ? 'is' : 'are'} not in the kit library (${library.root}): ${named.slice(0, 4).join(', ')}${named.length > 4 ? ', ...' : ''}. Put ${named.length === 1 ? 'it' : 'them'} back, or change the kits on the Kits screen.`;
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
  const lostTeams = working.nationalTeams.filter((t) => t.error !== null).length;
  if (lostTeams > 0) {
    return `${lostTeams === 1 ? 'One national team' : `${lostTeams} national teams`} cannot be written into the database yet. Open ${lostTeams === 1 ? 'it' : 'them'} on the National teams screen to see why.`;
  }
  const unlisted = working.pools.filter((p) => p.error !== null).length;
  if (unlisted > 0) return `The clubs ${unlisted === 1 ? 'one competition adds' : `${unlisted} competitions add`} to a nation's pool cannot be written into the database yet. Open ${unlisted === 1 ? 'it' : 'them'} in the Builder to see why.`;
  const kits = kitsToPaint(working);
  if (kits.error !== null) return `The kits cannot be listed for the kit maker: ${kits.error}. Open the Kits screen to change them.`;
  // A simplification is looked at and checked again every time the project is built (SMART.md §2): one that no longer fits is not made.
  const stale = working.simplified.filter((s) => s.error !== null).length;
  if (stale > 0) {
    return `${stale === 1 ? 'One simplification' : `${stale} simplifications`} of this project cannot be made any more. Open ${stale === 1 ? 'its competition' : 'their competitions'} to see why and to take ${stale === 1 ? 'it' : 'them'} off.`;
  }
  // So is a deletion of a stock competition: one that is not as the project has it holds the export.
  const off = working.deleted.filter((d) => d.error !== null).length;
  if (off > 0) {
    return `${off === 1 ? 'One deletion' : `${off} deletions`} of this project ${off === 1 ? 'is' : 'are'} not as the project has ${off === 1 ? 'it' : 'them'}. Open ${off === 1 ? 'its competition' : 'their competitions'} to see why.`;
  }
  if (working.counts.errors > 0 || working.files === null) {
    return `The validator has ${working.counts.errors === 1 ? 'an error' : `${working.counts.errors} errors`}. Nothing is exported until ${working.counts.errors === 1 ? 'it is' : 'they are'} fixed.`;
  }
  return leagueIdProblem(working.tables);
}

/** The name of the file a database table is written to: the table's own, as FET exported it. Its place in an export is `exportTableFile`. */
export function tableFile(name: string): string {
  return `${name}.txt`;
}

/**
 * An export's own folder, from the full path a writer gave back for one of its files: that
 * path without the file's place in the export (`compdata/compobj.txt`). The writer's path
 * has the system's own separators, so the two are compared with `/` for both.
 */
export function exportDirOf(written: string, name: string): string {
  const slashed = written.replaceAll('\\', '/');
  if (slashed.endsWith(`/${name}`)) return written.slice(0, written.length - name.length - 1);
  // Not the path that was asked for: the folder the file is in is the best there is.
  return written.slice(0, Math.max(slashed.lastIndexOf('/'), 0));
}

/**
 * How many files an export writes: the compdata files, the database tables the project changed, the names to add when there are any,
 * the list of kits to paint when there are any, and the project. The textures of the kits are the kit maker's files and are not counted.
 */
export function exportFileCount(working: Working): number {
  return FILES.filter((f) => working.files?.[f] !== undefined).length + (working.liveEditor !== null ? 1 : 0) + working.tables.length + (working.strings.length > 0 ? 1 : 0)
    + (kitsToPaint(working).manifest !== null ? 1 : 0) + (projectCrests(working.operations) !== null ? 1 : 0) + 1;
}

/**
 * The project as the command line reads it: `compforge export project.json <out>` gives the same compdata again, and
 * "Open a project file..." brings the Builder's own project back from its `builder` part. An export writes it at the
 * top of its folder; starting over and opening a file save the project that is put aside as one too.
 */
export function projectFile(base: Pick<Workspace, 'origin'>, state: ProjectState, working: Pick<Working, 'nameOverrides' | 'operations'>): ExportFile {
  const project: Project = {
    version: PROJECT_VERSION,
    compdata: base.origin.compdataDir,
    db: base.origin.dbDir,
    nameOverrides: Object.fromEntries(working.nameOverrides),
    operations: working.operations,
    builder: state,
  };
  return { name: PROJECT_FILE, bytes: encodeText(`${JSON.stringify(project, null, 2)}\n`, 'utf8') };
}

export function planExport(base: Pick<Workspace, 'origin' | 'encodings' | 'dbEncodings'>, state: ProjectState, working: Working, when: Date): ExportCheck {
  const reason = exportBlocker(working);
  if (reason !== null || working.files === null) return { ok: false, reason: reason ?? 'Nothing to export.' };

  const files: ExportFile[] = [];
  for (const f of FILES) {
    const text = working.files[f];
    if (text !== undefined) files.push({ name: exportCompdataFile(f), bytes: encodeText(text, base.encodings[f] ?? 'utf8') });
  }
  // FC 27's limits the project passes, raised for Live Editor, which reads the file from where the compdata files go in FET.
  if (working.liveEditor !== null) files.push({ name: EXPORT_LIVE_EDITOR_LIMITS, bytes: encodeText(formatLiveEditorLimits(working.liveEditor), 'utf8') });
  // The tables the project wrote rows into, whole and in FET's own form: every row it did not touch is as FET exported it.
  for (const table of working.tables) {
    files.push({ name: exportTableFile(table.name), bytes: encodeText(serializeTable(table), base.dbEncodings?.[table.name.toLowerCase()] ?? 'utf8') });
  }
  if (working.strings.length > 0) files.push({ name: STRINGS_TO_ADD, bytes: encodeText(formatStringsToAdd(working.strings), 'utf8') });
  // The kits to paint: their rows are in teamkits.txt above, written from the same designs.
  const kits = kitsToPaint(working);
  if (kits.manifest !== null) files.push({ name: KITS_FILE, bytes: encodeText(formatKitManifest(kits.manifest), 'utf8') });
  // The made clubs, for the kit maker to write their crests as the game names a club's badge (Samer, 8 Dec 2026).
  const crests = projectCrests(working.operations);
  if (crests !== null) files.push({ name: CRESTS_FILE, bytes: encodeText(formatCrestManifest(crests), 'utf8') });

  files.push(projectFile(base, state, working));

  return {
    ok: true,
    plan: {
      folder: exportFolder(when), files, strings: working.strings.length, tables: working.tables.map((t) => tableFile(t.name)),
      kits: kits.kits, kitClubs: kits.clubs, crests: crests?.clubs.length ?? 0, warnings: working.counts.warnings,
    },
  };
}
