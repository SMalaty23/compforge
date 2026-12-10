/**
 * The simplifier on a competition (SMART.md §2.3, Samer's paper): "shown as [I] could be
 * simplified with a Simplify button that opens a before/after diff. Never applied
 * automatically", "every simplification is logged in the project, and undo is one click".
 *
 * The paper's: that it is a note with a button, the before and after, that nothing is taken
 * out by itself, the log and the one-click undo. Claude's: the layout and the words.
 */
import { useState, type ReactNode } from 'react';
import type { Model } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import {
  effectFiles, effectWords, madeWords, simplifyNote, simplifyPanel,
  type CheckLine, type DiffFile, type DiffLine, type SimplifyFinding, type SimplifyNote, type SimplifyOverview, type SimplifyPanel,
} from '../model/simplify.ts';
import { simplificationOf, withoutSimplified, withSimplified, type LogEntry, type ProjectState, type SimplifyLogEntry } from '../project/design.ts';
import type { BuiltSimplification, Working } from '../project/working.ts';
import { competitionHref } from '../router.ts';

/** The project, as the simplifier needs it: to record a simplification and to take one off. */
export interface SimplifyProject {
  state: ProjectState;
  working: Working;
  onChange: (next: ProjectState) => void;
}

/** "6 Dec 2026, 18:02", in the time of this PC. */
export function whenText(at: string): string {
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? at : when.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function Finding({ finding, path }: { finding: SimplifyFinding; path: string }): ReactNode {
  return (
    <li className={`simp-finding${finding.offered ? ' is-offered' : ''}`}>
      <span className="simp-finding-head">
        <b>{finding.label}</b>
        {finding.stage !== '' && <> in <a href={competitionHref(path, 'structure', finding.stage)}>{finding.stage}</a></>}
        <span className="simp-finding-state">{finding.offered ? 'can be taken out' : 'shown only'}</span>
      </span>
      <span className="simp-finding-text">{finding.text}</span>
      {finding.proof.map((line) => <span key={line} className="simp-finding-proof">{line}</span>)}
      {finding.reasons.map((line) => <span key={line} className="simp-finding-why">Not taken out: {line}</span>)}
    </li>
  );
}

const CHECK_MARK: Readonly<Record<CheckLine['state'], string>> = { ok: '✓', skipped: '–', failed: '✗' };
const CHECK_WORD: Readonly<Record<CheckLine['state'], string>> = { ok: 'the same', skipped: 'not compared', failed: 'differs' };

function Checks({ checks }: { checks: readonly CheckLine[] }): ReactNode {
  return (
    <ul className="simp-checks">
      {checks.map((check) => (
        <li key={check.what} className={`is-${check.state}`}>
          <span className="simp-check-mark" title={CHECK_WORD[check.state]} aria-label={CHECK_WORD[check.state]} role="img">{CHECK_MARK[check.state]}</span>
          <span>
            <b>{check.label}.</b> {check.text}
            {check.differences.map((line) => <span key={line} className="simp-check-diff">{line}</span>)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Lines of a kind that a file card shows before "Show all". */
const DIFF_SHOWN = 4;

function DiffRows({ lines, width }: { lines: readonly DiffLine[]; width: number }): ReactNode {
  return lines.map((l) => (
    <span key={l.line} className={l.becomes === null ? 'file-line simp-gone' : 'file-line simp-changed'}>
      <span className="file-no">{String(l.line).padStart(width, ' ')}</span>
      <del>{l.text}</del>
      {l.becomes !== null && <>{'  →  '}<ins>{l.becomes}</ins>{'   '}<span className="simp-gloss">{l.gloss}</span></>}
      {'\n'}
    </span>
  ));
}

function DiffCard({ file }: { file: DiffFile }): ReactNode {
  const [all, setAll] = useState(false);
  const total = file.changed.length + file.gone.length;
  const folded = file.changed.length > DIFF_SHOWN || file.gone.length > DIFF_SHOWN;
  const changed = all ? file.changed : file.changed.slice(0, DIFF_SHOWN);
  const gone = all ? file.gone : file.gone.slice(0, DIFF_SHOWN);
  const width = String(Math.max(0, ...file.changed.map((l) => l.line), ...file.gone.map((l) => l.line))).length;
  const head = [
    file.changed.length > 0 && `${file.changed.length.toLocaleString('en-GB')} ${file.changed.length === 1 ? 'line changes' : 'lines change'}`,
    file.gone.length > 0 && `${file.gone.length.toLocaleString('en-GB')} ${file.gone.length === 1 ? 'line goes' : 'lines go'}`,
  ].filter((part): part is string => typeof part === 'string');
  return (
    <section className="file-card simp-file" aria-label={`${file.file}.txt, before and after`}>
      <div className="file-head">
        <span className="file-name">{file.file}.txt</span>
        <span className="file-why">{head.join(' · ')}</span>
      </div>
      <pre className="file-lines">
        <DiffRows lines={changed} width={width} />
        <DiffRows lines={gone} width={width} />
      </pre>
      {folded && (
        <button type="button" className="more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? 'Show fewer lines' : `Show all ${total.toLocaleString('en-GB')} lines`}
        </button>
      )}
    </section>
  );
}

/**
 * The panel a Simplify button opens: what goes and why, the check part by part, and the
 * lines of the files before and after. `onTake` records it in the project; without it the
 * panel is only for reading.
 */
export function SimplifyPanelView({ panel, onTake, onClose }: { panel: SimplifyPanel; onTake?: (() => void) | undefined; onClose?: (() => void) | undefined }): ReactNode {
  const { note } = panel;
  const effect = note.effect;
  return (
    <div className="simp-panel" role="region" aria-label={`Simplify ${note.name}: before and after`}>
      <h3>What would go</h3>
      <ul className="simp-findings">{note.findings.filter((f) => f.offered).map((f, i) => <Finding key={i} finding={f} path={note.path} />)}</ul>
      {effect ? (
        <p className="simp-effect">
          {effectWords(effect)} fewer ({effectFiles(effect)}){effect.retargeted > 0 && <>, and {plural(effect.retargeted, 'row')} of advancement.txt pointed at another group</>}.
          {effect.setupStages.before !== effect.setupStages.after && <> {plural(effect.setupStages.before, 'setup stage')} before, {effect.setupStages.after} after.</>}
        </p>
      ) : <p className="simp-effect">Nothing is offered here any more.</p>}

      {panel.checks.length > 0 && (
        <>
          <h3>The check, before against after: {panel.equivalent ? 'nothing changes' : 'something changes'}</h3>
          <Checks checks={panel.checks} />
          <p className="simp-caveat">
            &quot;Nothing changes&quot; is by the dry run&apos;s reading of the files: the same team in every place of every group that stays, whatever the draws and the
            results are. It is that reading, not a test in the game.
          </p>
        </>
      )}

      {panel.files.length > 0 && (
        <>
          <h3>The files, before and after</h3>
          <div className="file-grid simp-files">{panel.files.map((file) => <DiffCard key={file.file} file={file} />)}</div>
          <p className="simp-caveat">
            The numbers are today&apos;s. An export then gives every object behind what went the next number, as it always does:{' '}
            {plural(panel.renumbered.objects, 'object')} {panel.renumbered.objects === 1 ? 'gets' : 'get'} another id, and{' '}
            {plural(panel.renumbered.lines, 'line')} {panel.renumbered.lines === 1 ? 'changes' : 'change'} only because of that.
          </p>
        </>
      )}

      <div className="simp-actions">
        {onTake && panel.record && panel.equivalent && <button type="button" className="simp-take" onClick={onTake}>Take it out</button>}
        {onClose && <button type="button" className="simp-leave" onClick={onClose}>{onTake && panel.record ? 'Leave it as it is' : 'Close'}</button>}
        {onTake && panel.record && (
          <span className="simp-actions-note">
            It is recorded in the project and written by the next export. The stock files are never changed, and one click puts it back.
          </span>
        )}
      </div>
    </div>
  );
}

const LOG_WORD: Readonly<Record<SimplifyLogEntry['what'], string>> = { simplified: 'Simplified', undone: 'Put back' };

/** The project's log (the paper's changes.log), newest first. */
export function SimplifyLog({ log }: { log: readonly LogEntry[] }): ReactNode {
  if (log.length === 0) return null;
  return (
    <details className="simp-log">
      <summary>The project&apos;s log <span className="summary-note">{plural(log.length, 'line')}</span></summary>
      <ol reversed>
        {[...log].reverse().map((entry, i) => (
          <li key={i}>
            <span className="simp-log-when">{whenText(entry.at)}</span>
            {'batch' in entry ? (
              // An update from the real world (SMART.md §3): the batches themselves are on the Import screen.
              <span>
                {entry.what === 'updated' ? 'Updated from the world database' : 'Undid an update from the world database'}: {plural(entry.changes, 'change')}
                {' '}(<a href="#/import">batch {entry.batch}</a>).
              </span>
            ) : 'rows' in entry ? (
              // A stock competition deleted, or put back (Samer, 9 Dec 2026).
              <span>
                {entry.what === 'deleted' ? 'Deleted' : 'Put back'} <a href={competitionHref(entry.competition)}>{entry.name}</a>: {plural(entry.objects, 'object')} and{' '}
                {plural(entry.lines, 'line')}{entry.rows > 0 && <>, and {plural(entry.rows, 'row')} of other competitions</>}{entry.what === 'deleted' ? ' taken out' : ' back'}.
              </span>
            ) : (
              <span>
                {LOG_WORD[entry.what]} <a href={competitionHref(entry.competition, 'structure')}>{entry.name}</a>: {plural(entry.objects, 'object')} and {plural(entry.lines, 'line')}
                {entry.what === 'simplified' ? ' taken out' : ' back'}.
              </span>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

export interface SimplifierBoxProps {
  note: SimplifyNote;
  /** Which competition it is about, where one screen has several ("Upper cup"). Left out: the one on screen. */
  label?: string | undefined;
  /** The project's simplification of this competition as it came out when the project was built, when it has one. */
  made?: BuiltSimplification | undefined;
  /** When it was made, as the log has it. */
  madeAt?: string | undefined;
  /** True between the click that takes it out and the moment the project is built again with it. */
  pending?: boolean | undefined;
  /** The panel, when it is open. */
  panel?: SimplifyPanel | null | undefined;
  log?: readonly LogEntry[] | undefined;
  onOpen?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  onTake?: (() => void) | undefined;
  onUndo?: (() => void) | undefined;
}

/** The simplifier's lines on one competition. Nothing when it has nothing to say. */
export function SimplifierBox({ note, label = '', made, madeAt, pending = false, panel = null, log = [], onOpen, onClose, onTake, onUndo }: SimplifierBoxProps): ReactNode {
  const shown = note.findings.filter((f) => !f.offered);
  if (!made && !pending && note.findings.length === 0) return null;
  const about = label === '' ? 'Simplifier' : `Simplifier: ${label}`;
  if (pending) {
    return (
      <section className="simp" aria-label={about}>
        <p className="simp-line is-pending" role="status"><span className="issue-sev sev-info">Simplifier</span><span>Taking it out and checking it again...</span></p>
      </section>
    );
  }
  return (
    <section className="simp" aria-label={about}>
      {label !== '' && <b className="simp-label">{label}</b>}
      {made && made.effect && (
        <p className="simp-line is-made">
          <span className="issue-sev sev-info">Simplified</span>
          <span>
            {madeWords(made.effect)}{madeAt !== undefined && ` Made ${whenText(madeAt)}.`} The stock files are as they were; an export writes the shorter ones.
          </span>
          {onUndo && <button type="button" className="simp-btn" onClick={onUndo}>Undo</button>}
        </p>
      )}
      {made && !made.effect && (
        <p className="simp-line is-stale" role="alert">
          <span className="issue-sev sev-warn">Simplification</span>
          <span>
            The project has a simplification of this competition that cannot be made any more: {made.error}. The competition is shown as the files have it, and
            nothing is exported until the simplification is taken off.
          </span>
          {onUndo && <button type="button" className="simp-btn" onClick={onUndo}>Take it off</button>}
        </p>
      )}
      {note.effect && (
        <p className="simp-line is-offered">
          <span className="issue-sev sev-info">Note</span>
          <span>
            <b>Could be simplified:</b> {effectWords(note.effect)} fewer, and nothing changes. {note.findings.find((f) => f.offered)?.text}
          </span>
          {onOpen && panel === null && <button type="button" className="simp-btn" onClick={onOpen}>Simplify...</button>}
        </p>
      )}
      {panel !== null && <SimplifyPanelView panel={panel} onTake={onTake} onClose={onClose} />}
      {shown.length > 0 && (
        <details className="simp-shown">
          <summary>
            <span className="issue-sev sev-info">Note</span>
            {note.effect || made ? `${plural(shown.length, 'more finding')} of the simplifier, shown only` : `The simplifier has ${plural(shown.length, 'finding')} here. Shown only: nothing is taken out.`}
          </summary>
          <ul className="simp-findings">{shown.map((f, i) => <Finding key={i} finding={f} path={note.path} />)}</ul>
        </details>
      )}
      {(made || note.effect) && <SimplifyLog log={log} />}
    </section>
  );
}

/**
 * The simplifier's lines on the competition at `path`, with the panel that a click opens.
 * The panel is made when it is asked for: it plays the competition before and after.
 */
export function Simplifier({ ctx, path, label, project }: { ctx: Ctx; path: string; label?: string | undefined; project?: SimplifyProject | undefined }): ReactNode {
  // The panel, and the model it was made for: any change to the project makes it stale.
  const [open, setOpen] = useState<{ model: Model; path: string; panel: SimplifyPanel } | null>(null);
  const note = simplifyNote(ctx, path);
  if (!note) return null;
  const state = project?.state;
  const wanted = state ? simplificationOf(state, path) : undefined;
  const made = wanted ? project?.working.simplified.find((s) => s.competition === path) : undefined;
  const madeAt = state?.log?.findLast((entry) => entry.what === 'simplified' && entry.competition === path)?.at;
  // The screens follow the project a moment later (the working model is built again): until then the data on screen is the old one.
  const pending = wanted !== undefined && made === undefined;
  const panel = open !== null && open.model === ctx.model && open.path === path ? open.panel : null;
  const take = (): void => {
    if (!project || !panel?.record) return;
    const { competition, removes, objects, lines, retargeted } = panel.record;
    setOpen(null);
    project.onChange(withSimplified(project.state, { competition, removes }, { at: new Date().toISOString(), name: note.name, objects, lines, retargeted }));
  };
  return (
    <SimplifierBox
      note={note} label={label} made={made} madeAt={madeAt} pending={pending} panel={panel} log={state?.log ?? []}
      onOpen={() => {
        const next = simplifyPanel(ctx, path);
        if (next) setOpen({ model: ctx.model, path, panel: next });
      }}
      onClose={() => setOpen(null)}
      onTake={project ? take : undefined}
      onUndo={project && wanted ? () => project.onChange(withoutSimplified(project.state, path, new Date().toISOString())) : undefined}
    />
  );
}

/** The simplifier's part of the validator's panel: every competition it has something to say about, each a link. */
export function SimplifierList({ overview, onUndo, onPick }: { overview: SimplifyOverview; onUndo?: ((path: string) => void) | undefined; onPick?: (() => void) | undefined }): ReactNode {
  if (overview.made.length === 0 && overview.offered.length === 0 && overview.shown.length === 0) return null;
  return (
    <div className="simp-list">
      <div className="issues-head simp-list-head"><b>Simplifier</b><span>what could go with nothing changing</span></div>
      <ul className="issues">
        {overview.made.map((item) => (
          <li key={`made:${item.path}`} className="simp-list-made">
            <a className="issue is-link" href={competitionHref(item.path, 'structure')} onClick={onPick}>
              <span className={`issue-sev ${item.error === null ? 'sev-info' : 'sev-warn'}`}>{item.error === null ? 'Simplified' : 'Stale'}</span>
              <span className="issue-msg">{item.name}: {item.error === null ? item.text : `its simplification cannot be made any more (${item.error}).`}</span>
            </a>
            {onUndo && <button type="button" className="simp-btn" onClick={() => onUndo(item.path)}>{item.error === null ? 'Undo' : 'Take it off'}</button>}
          </li>
        ))}
        {overview.offered.map((item) => (
          <li key={`offered:${item.path}`}>
            <a className="issue is-link" href={competitionHref(item.path, 'structure')} onClick={onPick}>
              <span className="issue-sev sev-info">Note</span>
              <span className="issue-msg">{item.name} could be simplified: {item.text}</span>
            </a>
          </li>
        ))}
      </ul>
      {overview.shown.length > 0 && (
        <p className="simp-list-shown">
          Shown only, nothing is taken out:{' '}
          {overview.shown.map((item, i) => (
            <span key={item.path}>
              {i > 0 && ' · '}
              <a href={competitionHref(item.path, 'structure')} onClick={onPick}>{item.name}</a>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
