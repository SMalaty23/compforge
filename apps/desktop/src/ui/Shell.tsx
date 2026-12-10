/**
 * The global shell (CLAUDE.md section 7): top navigation, the validator status with its
 * click-through list, and Export to FET, which refuses while there are errors and asks
 * first when there are warnings.
 *
 * Export to FET also plays the dry run of what would be written (section 0.4) when its panel
 * is opened. What the dry run finds is shown above the button and asked about. It never
 * refuses an export: the simulator is approximate (Samer: "warn, then let me export").
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { compOf, CRESTS_DIR, EXPORT_DIRS, KITS_DIR, LEVEL, madeTeamsWords, nodePath, type Issue, type Model } from '@compforge/engine';
import type { Workspace } from '../workspace/load.ts';
import { plural } from '../model/format.ts';
import type { KitsWaiting } from '../project/export.ts';
import type { LimitMeter } from '../model/limits.ts';
import type { SimplifyOverview } from '../model/simplify.ts';
import type { ExportDryRun } from '../model/simulate.ts';
import type { FileName } from '@compforge/engine';
import { bracketHref, builderHref, competitionHref, importHref, kitsHref, nationalHref, screenHref, simulateHref, worldHref, type Screen } from '../router.ts';
import { DeletedList, type DeletionsUi } from './Delete.tsx';
import { ExportLimits } from './Limits.tsx';
import { ProjectMenu, type ProjectUi } from './ProjectMenu.tsx';
import { ReadingStrip, type ScraperUi } from './Reading.tsx';
import { SimplifierList } from './Simplify.tsx';

export interface NavTargets {
  world: string | null;
  competition: string | null;
  bracket: string | null;
  /** The design that is open in the Builder, by id. */
  builder: string | null;
  /** The made club whose kits are open on the Kits screen, by its team id. Left out: none. */
  kits?: number | null;
  /** The group and nation open on the National teams screen. Left out: none. */
  national?: { group: string | null; nation: number | null };
}

export type ExportPhase =
  | { step: 'idle' }
  | { step: 'writing' }
  /** The files are written, and the kit maker is painting the kits they list and writing the clubs' crests (CLAUDE.md section 10). */
  | { step: 'painting'; dir: string; files: number; kits: number; crests: number }
  | { step: 'done'; dir: string; files: number; kits?: KitsOutcome; painted?: { kits: number; crests: number } }
  | { step: 'failed'; message: string };

/** What became of the kits an export lists: the kit maker's own report, or why they are not painted. The export's files are written either way. */
export type KitsOutcome = { painted: true; report: string } | { painted: false; why: string };

/**
 * What the project adds or changes, in words: "1 country and 2 competitions", "1 country, 1 competition and 20 clubs",
 * "1 simplification", "1 competition and 1 deletion". Null when it changes nothing.
 */
export function yours(ui: Pick<ExportUi, 'designs' | 'nations' | 'clubs' | 'nationalTeams' | 'simplified' | 'deleted'>): string | null {
  const parts = [
    (ui.nations ?? 0) > 0 && plural(ui.nations ?? 0, 'country', 'countries'),
    ui.designs > 0 && plural(ui.designs, 'competition'),
    (ui.clubs ?? 0) > 0 && plural(ui.clubs ?? 0, 'club'),
    (ui.nationalTeams ?? 0) > 0 && plural(ui.nationalTeams ?? 0, 'national team'),
    (ui.simplified ?? 0) > 0 && plural(ui.simplified ?? 0, 'simplification'),
    (ui.deleted ?? 0) > 0 && plural(ui.deleted ?? 0, 'deletion'),
  ].filter((p): p is string => typeof p === 'string');
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** Everything the Export to FET button needs to know. The writing itself is done by whoever owns the data source. */
export interface ExportUi {
  /** Why an export is not possible right now, or null. */
  blocked: string | null;
  /** Competitions in the project. */
  designs: number;
  /** Countries the project adds. */
  nations?: number;
  /** Clubs the project makes (CLAUDE.md section 4B). */
  clubs?: number;
  /** Men's national teams the project makes (Samer, 9 Dec 2026). */
  nationalTeams?: number;
  /** Competitions the project has simplified (SMART.md §2). */
  simplified?: number;
  /** Stock competitions the project deletes, with a design in their place or not (Samer, 9 Dec 2026). */
  deleted?: number;
  /** Files an export writes. */
  files: number;
  /** Lines the project adds to each compdata file; fewer than nothing where a simplification takes more out than was added. */
  added: { file: FileName; lines: number }[];
  /** Names that have to be added in FET. */
  strings: number;
  /**
   * Database tables the project wrote rows into (`leagues.txt`; `teams.txt`, `players.txt` and more when it makes clubs), to import in FET.
   * An export puts them in a folder of their own, next to the folder with the compdata files (the engine's `EXPORT_DIRS`).
   */
  tables?: string[];
  /**
   * Painted kits the export lists for the kit maker (kits.json), and the clubs they are of. After the files are written the kit
   * maker paints their textures into the export's `kits` folder.
   */
  kits?: number;
  kitClubs?: number;
  /** How many of those kits the generator made (Samer, 9 Dec 2026). */
  kitsGenerated?: number;
  /** Made clubs the export lists in crests.json: the kit maker writes the crest.png of each that the kit library has as crests/l<team id>.png. */
  crestClubs?: number;
  /** The made clubs' kits the export does not write: clubs with no real kit, and drafts with what each still needs (KITS.md). */
  kitsWaiting?: KitsWaiting;
  /** FC 27's compdata limits against what the export writes (the engine's limits.ts). */
  limits?: LimitMeter[];
  /** The export writes LIVE_EDITOR_LIMITS.json, because the project passes one of FC 27's limits (Samer, 9 Dec 2026). */
  liveEditor?: boolean;
  /**
   * Play the dry run of what would be written and say what it found. It is only called when
   * the panel is opened: two seasons take a moment. Without it the panel shows no dry run.
   */
  dryRun?: () => ExportDryRun;
  phase: ExportPhase;
  onConfirm: () => void;
}

/** The dry run in front of an export, as the panel has it. */
export type DryRunState =
  /** Nobody asked for one: the panel is closed, or an export is not possible anyway. */
  | { step: 'none' }
  | { step: 'running' }
  | { step: 'done'; found: ExportDryRun }
  /** It could not be made. That is the simulator's trouble: the export is not held by it. */
  | { step: 'failed'; message: string };

/**
 * How many of the dry run's lines the panel shows before it points at the Simulate season
 * screen. Few, so the button under them stays on screen in a small window.
 */
const DRY_RUN_SHOWN = 3;

/** "2 problems and 1 warning". */
const dryRunWords = (found: ExportDryRun): string =>
  [found.problems > 0 && plural(found.problems, 'problem'), found.warnings > 0 && plural(found.warnings, 'warning')].filter((p): p is string => typeof p === 'string').join(' and ');

function DryRunNote({ dry }: { dry: DryRunState }): ReactNode {
  if (dry.step === 'none') return null;
  if (dry.step === 'running') return <p className="muted" role="status">Dry run: playing two seasons of what would be written...</p>;
  if (dry.step === 'failed') return <p className="export-warn">The dry run could not be made ({dry.message}). The files themselves are not affected by that.</p>;
  const { found } = dry;
  if (found.lines.length === 0) {
    return <p className="export-ok">Dry run of two seasons: nothing to fix. <a href={simulateHref()}>See it</a></p>;
  }
  const more = found.lines.length - DRY_RUN_SHOWN;
  return (
    <div className="export-dry">
      <p className="export-warn">
        The dry run of two seasons found {dryRunWords(found)}. Read {found.lines.length === 1 ? 'it' : 'them'} before you export:
      </p>
      <ul className="export-dry-list">
        {found.lines.slice(0, DRY_RUN_SHOWN).map((line, i) => <li key={i} className={`is-${line.state}`}>{line.text}</li>)}
      </ul>
      <p className="muted">
        {more > 0 && `And ${more} more. `}
        <a href={simulateHref()}>Open the dry run</a>. It is approximate and not FC&apos;s engine, so it does not stop an export.
      </p>
    </div>
  );
}

const SEVERITY_WORDS: Readonly<Record<Issue['sev'], string>> = { error: 'Error', warn: 'Warning', info: 'Note' };

/** "leagues.txt and leagueteamlinks.txt". */
const listed = (names: readonly string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** Where a click on an issue goes: the competition it is in, or the nation or confederation it hangs off. */
export function issueHref(model: Model, issue: Issue): string | null {
  if (issue.id === null) return null;
  const node = model.nodes.get(issue.id);
  if (!node) return null;
  const comp = compOf(model, node.id);
  if (comp) return competitionHref(nodePath(model, comp.id), 'data');
  if (node.level === LEVEL.NATION || node.level === LEVEL.CONFED) return worldHref(nodePath(model, node.id));
  return null;
}

function IssueList({ ws, onPick }: { ws: Workspace; onPick: () => void }): ReactNode {
  const order: Issue['sev'][] = ['error', 'warn', 'info'];
  const sorted = [...ws.issues].sort((a, b) => order.indexOf(a.sev) - order.indexOf(b.sev));
  if (sorted.length === 0) {
    return <p className="issues-clean">Every rule passes. Nothing to fix before an export.</p>;
  }
  return (
    <ul className="issues">
      {sorted.map((issue, i) => {
        const href = issueHref(ws.model, issue);
        const body = (
          <>
            <span className={`issue-sev sev-${issue.sev}`}>{SEVERITY_WORDS[issue.sev]}</span>
            <span className="issue-msg">{issue.msg}</span>
            <span className="issue-where">{issue.file === 'db' ? 'database' : `${issue.file}.txt`}{issue.line === undefined ? '' : `, line ${issue.line.toLocaleString('en-GB')}`}</span>
          </>
        );
        return (
          <li key={i}>
            {href ? <a className="issue is-link" href={href} onClick={onPick}>{body}</a> : <div className="issue">{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** The simplifier's part of the validator's panel (SMART.md §2: "shown as [I] could be simplified"). */
export interface SimplifierUi {
  /**
   * Every competition the simplifier has something to say about. It looks at all of them and checks what it would offer,
   * which takes a moment, so it is only called when the panel is opened.
   */
  overview: () => SimplifyOverview;
  /** Takes a simplification of the project off again. Without it the list is only for reading. */
  onUndo?: ((path: string) => void) | undefined;
}

/** What the simplifier found, as the validator's panel has it. */
type SimplifierState =
  | { step: 'looking' }
  | { step: 'done'; model: Model; overview: SimplifyOverview }
  /** It could not be made. The validator's own list stands without it. */
  | { step: 'failed'; model: Model; message: string };

function Status({ ws, simplifier, deletions }: { ws: Workspace; simplifier?: SimplifierUi | undefined; deletions?: DeletionsUi | undefined }): ReactNode {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<SimplifierState>({ step: 'looking' });
  const box = useRef<HTMLDivElement>(null);
  const { errors, warnings, infos } = ws.counts;
  // The newest way to ask the simplifier, without making the effect below run on every render.
  const look = useRef(simplifier?.overview);
  look.current = simplifier?.overview;
  // What it found is about one set of data: when the project changes, the model is a new one and it looks again.
  const data = ws.model;
  const asks = open && simplifier !== undefined;
  useEffect(() => {
    if (!asks) return undefined;
    // After the panel is on screen, so the click that opened it is answered at once.
    const timer = window.setTimeout(() => {
      try {
        const overview = look.current?.();
        if (overview) setFound({ step: 'done', model: data, overview });
      } catch (e) {
        setFound({ step: 'failed', model: data, message: e instanceof Error ? e.message : String(e) });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [asks, data]);
  const simplifierNow: SimplifierState = found.step !== 'looking' && found.model === data ? found : { step: 'looking' };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent): void => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const state = errors > 0 ? 'error' : warnings > 0 ? 'warn' : 'ok';
  const parts: string[] = [];
  if (errors > 0) parts.push(plural(errors, 'error'));
  if (warnings > 0) parts.push(plural(warnings, 'warning'));
  if (errors === 0 && warnings === 0) parts.push('0 errors');
  if (infos > 0) parts.push(plural(infos, 'note'));
  parts.push(plural(ws.model.nodes.size, 'object'));

  return (
    <div className="status-wrap" ref={box}>
      <button type="button" className={`status status-${state}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog">
        <span aria-hidden="true">{state === 'ok' ? '✓' : '!'}</span> {parts.join(' · ')}
      </button>
      {open && (
        <div className="issues-panel" role="dialog" aria-label="Validator results">
          <div className="issues-head">
            <b>Validator</b>
            <span>{plural(errors, 'error')} · {plural(warnings, 'warning')} · {plural(infos, 'note')}</span>
          </div>
          <IssueList ws={ws} onPick={() => setOpen(false)} />
          <p className="issues-foot">Errors block an export, warnings ask first, notes are only notes. Export to FET also plays the dry run first.</p>
          {deletions && <DeletedList ui={deletions} onPick={() => setOpen(false)} />}
          {simplifier && simplifierNow.step === 'looking' && <p className="simp-list-wait" role="status">Simplifier: looking at every competition...</p>}
          {simplifier && simplifierNow.step === 'failed' && <p className="simp-list-wait">The simplifier&apos;s list could not be made ({simplifierNow.message}).</p>}
          {simplifier && simplifierNow.step === 'done' && <SimplifierList overview={simplifierNow.overview} onUndo={simplifier.onUndo} onPick={() => setOpen(false)} />}
        </div>
      )}
    </div>
  );
}

/**
 * Whose rows the database tables of an export carry, in words. A project that makes national teams writes rows
 * of its own into the team tables, with or without a league of its own (a league writes its row into leagues.txt).
 */
function tablesHold(ui: Pick<ExportUi, 'nationalTeams' | 'tables'>): string {
  if ((ui.nationalTeams ?? 0) === 0) return 'your new league and its clubs';
  return (ui.tables ?? []).includes('leagues.txt') ? 'your new league, its clubs and your national teams' : 'your national teams';
}

/** "Your national teams" from "your national teams". */
function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What became of an export's kits and crests, under the folder it was written to. */
function KitsNote({ kits, dir, counts, team = 'club' }: { kits: KitsOutcome; dir: string; counts: { kits: number; crests: number }; team?: 'club' | 'team' }): ReactNode {
  const what = counts.kits > 0 ? (counts.crests > 0 ? 'The kits and the crests' : 'The kits') : 'The crests';
  if (!kits.painted) {
    const lists = [counts.kits > 0 && 'kits.json lists the kits', counts.crests > 0 && 'crests.json lists the clubs whose crests are written'].filter(Boolean).join(' and ');
    return (
      <>
        <p className="export-warn">{what} were not made: {kits.why}</p>
        <p className="muted">
          The export itself is whole: {lists}. To make them later: <code>npm run kits -- paint {dir}</code>
        </p>
      </>
    );
  }
  // The kit maker's report ends with what it painted and what it leaves out; the lines before name each team.
  const lines = kits.report.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
  const said = lines.filter((line) => !/^\d+\s/.test(line));
  // The kit maker writes a crest only for a team whose folder of the kit library has a crest.png, and says so.
  const wrote = counts.crests > 0 && lines.some((line) => line.startsWith('Wrote the crests of '));
  return (
    <p className="muted">
      <span className="export-ok">
        {counts.kits > 0 && <>The kit maker painted the kits into its <code>{KITS_DIR}</code> folder, a folder for each team. </>}
        {wrote && <>The crests are in its <code>{CRESTS_DIR}</code> folder, each named l and {team === 'club' ? "the club's" : 'its'} team id.</>}
      </span>{' '}
      {said.join(' ')}{' '}
      {counts.kits > 0 ? 'Import the textures in FET; their rows are in teamkits.txt, among the tables.'
        : wrote ? 'Import them in FET.'
          : <>No crest was written. A crest is put into a {team}&apos;s folder of the kit library on the <a href={kitsHref(null)}>Kits screen</a>; to write them afterwards: <code>npm run kits -- paint {dir}</code></>}
    </p>
  );
}

/** The kits an export does not write, and why: KITS.md's rule is that the app says what is missing and never ships a generic shirt. */
function KitsWaitingNote({ waiting }: { waiting: KitsWaiting | undefined }): ReactNode {
  if (waiting === undefined || (waiting.bare === 0 && waiting.drafts === 0)) return null;
  return (
    <div className="export-kits-waiting">
      {waiting.bare > 0 && (
        <p className="export-warn">
          {waiting.bare === waiting.clubs ? (waiting.clubs === 1 ? 'The club' : `All ${waiting.clubs} clubs`) : `${waiting.bare} of the ${waiting.clubs} clubs`} CompForge makes
          {waiting.bare === 1 ? ' has' : ' have'} no real kit yet: in the game {waiting.bare === 1 ? 'it wears' : 'they wear'} the kits of the clubs {waiting.bare === 1 ? 'it is' : 'they are'} made like.
        </p>
      )}
      {waiting.drafts > 0 && (
        <>
          <p className="muted">
            {plural(waiting.drafts, 'kit')} {waiting.drafts === 1 ? 'is' : 'are'} not written, because {waiting.drafts === 1 ? 'it still needs' : 'each still needs'} a piece; {waiting.drafts === 1 ? 'its slot keeps' : 'those slots keep'} the like-club&apos;s kit:
          </p>
          <ul className="export-kits-list">
            {waiting.lines.slice(0, 5).map((line) => <li key={line}>{line}</li>)}
            {waiting.lines.length > 5 && <li>and {plural(waiting.lines.length - 5, 'club')} more</li>}
          </ul>
        </>
      )}
      <p className="muted">Kits are made on the <a href={kitsHref(null)}>Kits screen</a>, from pictures of the real kits.</p>
    </div>
  );
}

/** What the Export to FET panel says: where it stands, what an export writes, and what is in its way. */
export function ExportPanel({ warnings, ui, dry }: { warnings: number; ui: ExportUi; dry: DryRunState }): ReactNode {
  const { phase } = ui;
  const found = dry.step === 'done' ? dry.found.lines.length : 0;
  const kits = ui.kits ?? 0;
  // National teams are teams and not clubs: the words say so when the project makes any.
  const national = ui.nationalTeams ?? 0;
  const team = national > 0 ? 'team' : 'club';
  return (
    <div className="issues-panel export-panel" role="dialog" aria-label="Export to FET">
      <div className="issues-head"><b>Export to FET</b></div>
      {phase.step === 'painting' ? (
        <>
          <p className="export-done">Wrote {plural(phase.files, 'file')} to a new folder:</p>
          <p className="export-path">{phase.dir}</p>
          <p className="muted" role="status">
            {phase.kits > 0
              ? <>The kit maker is painting {plural(phase.kits, 'kit')} into its <code>{KITS_DIR}</code> folder{phase.crests > 0 && <> and writing the crests of the {team}s into its <code>{CRESTS_DIR}</code> folder</>}. That takes a few seconds for every ten kits...</>
              : <>The kit maker is writing the crests of {plural(phase.crests, team)} into its <code>{CRESTS_DIR}</code> folder...</>}
          </p>
        </>
      ) : phase.step === 'done' ? (
        <>
          <p className="export-done">Wrote {plural(phase.files, 'file')} to a new folder:</p>
          <p className="export-path">{phase.dir}</p>
          <p className="muted">
            {ui.strings > 0 && `Add the ${plural(ui.strings, 'name')} in strings_to_add.txt in FET first (FET gives each its hash), then `}
            {ui.strings > 0 ? 'import' : 'Import'} the compdata files from its <code>{EXPORT_DIRS.compdata}</code> folder. project.json in it is this project: the command line can build the same files again from it.
          </p>
          {ui.liveEditor && (
            <p className="export-warn">
              Its <code>{EXPORT_DIRS.compdata}</code> folder also has LIVE_EDITOR_LIMITS.json, which raises the limits of FC 27 this project passes.
              Import it in FET with the compdata files, and start the game with Live Editor.
            </p>
          )}
          {(ui.tables ?? []).length > 0 && (
            <p className="muted">
              Its <code>{EXPORT_DIRS.tables}</code> folder has the {ui.tables!.length === 1 ? 'database table' : `${ui.tables!.length} database tables`} with {tablesHold(ui)}{' '}
              in {ui.tables!.length === 1 ? 'it' : 'them'}: import {ui.tables!.length === 1 ? 'it' : 'them'} into FET&apos;s database as well.
            </p>
          )}
          {phase.kits !== undefined && <KitsNote kits={phase.kits} dir={phase.dir} counts={phase.painted ?? { kits: 1, crests: 0 }} team={team} />}
          <button type="button" className="export-again" onClick={ui.onConfirm}>Export again, to another new folder</button>
        </>
      ) : ui.blocked !== null ? (
        <p className="export-blocked">{ui.blocked}</p>
      ) : (
        <>
          <p>
            Writes {plural(ui.files, 'file')} to a new folder under <code>exports/</code>, sorted: the compdata files in its <code>{EXPORT_DIRS.compdata}</code> folder
            {(ui.tables ?? []).length > 0 && <>, the database tables in its <code>{EXPORT_DIRS.tables}</code> folder</>}.{' '}
            {yours(ui) === null ? 'Nothing was added, so the compdata comes out exactly as it went in.' : `It holds the stock data and your ${yours(ui)}.`}
          </p>
          {ui.added.length > 0 && <p className="export-added">{ui.added.map((a) => `${a.lines > 0 ? '+' : ''}${a.lines.toLocaleString('en-GB')} ${a.file}`).join(' · ')}</p>}
          <ExportLimits meters={ui.limits ?? []} writes={ui.liveEditor ?? false} />
          {ui.strings > 0 && <p className="muted">{plural(ui.strings, 'name')} to add in FET {ui.strings === 1 ? 'goes' : 'go'} into strings_to_add.txt.</p>}
          {(ui.tables ?? []).length > 0 && (
            <p className="muted">
              {capital(tablesHold(ui))} go into {listed(ui.tables ?? [])}: {ui.tables!.length === 1 ? 'the whole table' : 'the whole tables'}, to import into FET&apos;s database.
            </p>
          )}
          {kits > 0 && (
            <p className="muted">
              {(ui.kitsGenerated ?? 0) === 0 ? plural(kits, 'real kit') : (ui.kitsGenerated ?? 0) === kits ? plural(kits, 'generated kit') : `${plural(kits, 'kit')} (${ui.kitsGenerated} of them generated)`} of {plural(ui.kitClubs ?? 0, team)} {kits === 1 ? 'is' : 'are'} listed in kits.json. When the files are written, the kit maker
              paints {kits === 1 ? 'its' : 'their'} textures into the export&apos;s <code>{KITS_DIR}</code> folder, a folder for each team.
            </p>
          )}
          {(ui.crestClubs ?? 0) > 0 && (
            <p className="muted">
              {madeTeamsWords((ui.crestClubs ?? 0) - national, national)} {ui.crestClubs === 1 ? 'is' : 'are'} listed in crests.json. When the files are written, the kit maker writes the crest.png of each
              in the kit library into the export&apos;s <code>{CRESTS_DIR}</code> folder as l and its team id (l20001.png), 256 × 256 on a see-through ground, for FET.
              {national > 0 ? ' The assetid of each in teams.txt is its own team id' : " A made club's assetid in teams.txt is its own team id"}, so these are the files the game looks for its badge under. Import them in FET.
            </p>
          )}
          <KitsWaitingNote waiting={ui.kitsWaiting} />
          {warnings > 0 &&<p className="export-warn">{plural(warnings, 'warning')}. Read {warnings === 1 ? 'it' : 'them'} in the validator list before you export.</p>}
          <DryRunNote dry={dry} />
          {phase.step === 'failed' && <p className="export-blocked">The export stopped: {phase.message}</p>}
          <button type="button" className="export" disabled={phase.step === 'writing' || dry.step === 'running'} onClick={ui.onConfirm}>
            {phase.step === 'writing' ? 'Writing...'
              : dry.step === 'running' ? 'Waiting for the dry run...'
                : found > 0 ? 'Export anyway'
                  : warnings > 0 ? `Export with ${plural(warnings, 'warning')}` : 'Export now'}
          </button>
        </>
      )}
      <p className="issues-foot">The stock files are only ever read. Every export goes to a new folder.</p>
    </div>
  );
}

function Export({ ws, ui }: { ws: Workspace; ui: ExportUi }): ReactNode {
  const [open, setOpen] = useState(false);
  const [dry, setDry] = useState<DryRunState>({ step: 'none' });
  const box = useRef<HTMLDivElement>(null);
  // The newest way to play the dry run, without making the effect below run on every render.
  const play = useRef(ui.dryRun);
  play.current = ui.dryRun;
  const wanted = open && ui.blocked === null && ui.dryRun !== undefined && ui.phase.step !== 'done' && ui.phase.step !== 'painting';
  // A dry run is of one set of data: when the project changes, the model is a new one and it is played again.
  const data = ws.model;
  useEffect(() => {
    if (!wanted) {
      setDry({ step: 'none' });
      return undefined;
    }
    setDry({ step: 'running' });
    // After the panel is on screen, so the click that opened it is answered at once.
    const timer = window.setTimeout(() => {
      try {
        const found = play.current?.();
        setDry(found ? { step: 'done', found } : { step: 'none' });
      } catch (e) {
        setDry({ step: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [wanted, data]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent): void => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  return (
    <div className="status-wrap" ref={box}>
      <button type="button" className={`export${ui.blocked !== null ? ' is-blocked' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog">
        Export to FET
      </button>
      {open && <ExportPanel warnings={ws.counts.warnings} ui={ui} dry={dry} />}
    </div>
  );
}

const NAV: readonly { screen: Screen; label: string }[] = [
  { screen: 'world', label: 'World' },
  { screen: 'competition', label: 'Competition' },
  { screen: 'bracket', label: 'Bracket' },
  { screen: 'simulate', label: 'Simulate season' },
  { screen: 'builder', label: 'Builder' },
  { screen: 'import', label: 'Import' },
  { screen: 'national', label: 'National teams' },
  { screen: 'kits', label: 'Kits' },
];

export function Shell({ ws, screen, nav, exportUi, simplifier, deletions, projectUi, scraper, children }: {
  ws: Workspace; screen: Screen; nav: NavTargets; exportUi: ExportUi; simplifier?: SimplifierUi | undefined; deletions?: DeletionsUi | undefined;
  /** Starting the project over and opening a project file. Without it the top bar has no Project button. */
  projectUi?: ProjectUi | undefined;
  /** The scraper's readings: a strip under the top bar follows one from every screen. */
  scraper?: ScraperUi | undefined;
  children: ReactNode;
}): ReactNode {
  const href = (s: Screen): string => {
    if (s === 'world') return worldHref(nav.world);
    if (s === 'competition') return competitionHref(nav.competition);
    if (s === 'bracket') return bracketHref(nav.bracket);
    if (s === 'builder') return builderHref(nav.builder);
    if (s === 'import') return importHref();
    if (s === 'kits') return kitsHref(nav.kits ?? null);
    if (s === 'national') return nationalHref(nav.national?.group ?? null, nav.national?.nation ?? null);
    return screenHref(s);
  };
  return (
    <div className="app">
      <header className="topbar">
        <a className="logo" href={worldHref(nav.world)} aria-label="CompForge, World screen">Comp<span>Forge</span></a>
        <nav className="nav" aria-label="Screens">
          {NAV.map((item) => (
            <a key={item.screen} href={href(item.screen)} className={item.screen === screen ? 'is-on' : ''} aria-current={item.screen === screen ? 'page' : undefined}>
              {item.label}
            </a>
          ))}
        </nav>
        <div className="topbar-right">
          {projectUi && <ProjectMenu ui={projectUi} />}
          <Status ws={ws} simplifier={simplifier} deletions={deletions} />
          <Export ws={ws} ui={exportUi} />
        </div>
      </header>
      {scraper && <ReadingStrip scraper={scraper} />}
      {children}
      <footer className="footbar">
        <span>{yours(exportUi) === null ? 'Stock FC 27 data, nothing added' : `Stock FC 27 data and ${yours(exportUi)} of yours (not written anywhere until you export)`}</span>
        <span title={ws.origin.compdataDir}>compdata: {ws.origin.compdataDir}</span>
        <span title={ws.origin.dbDir}>database: {ws.origin.dbDir}</span>
        <span>via {ws.origin.source}</span>
      </footer>
    </div>
  );
}
