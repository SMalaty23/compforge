/**
 * The project as a whole (Samer, 9 Dec 2026: "Start project over"): what it holds, starting it over, and
 * opening a project file. Before the project is emptied, or another one takes its place, it is saved as
 * project.json in a new folder under exports/ (project/file.ts), so neither loses anything.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ProjectState } from '../project/design.ts';

/** Where starting over or opening a file stands. */
export type ProjectPhase =
  | { step: 'idle' }
  /** The project that is put aside is being saved. */
  | { step: 'saving' }
  /** A file was read and waits for "Open it": what it holds, and how many of its competitions could not be read. */
  | { step: 'picked'; name: string; holds: string | null; dropped: number; state: ProjectState }
  /** It is done. `copy` is the file the project that was put aside is saved as, or null when it held nothing to keep. */
  | { step: 'done'; text: string; copy: string | null }
  | { step: 'failed'; text: string };

export interface ProjectUi {
  /** What the project holds, in words; null when it holds nothing to keep. */
  holds: string | null;
  phase: ProjectPhase;
  /** Save a copy of the project, then empty it. */
  onStartOver: () => void;
  /** A file that was picked: its name, and its text (null when it could not be read). */
  onPick: (name: string, text: string | null) => void;
  /** Save a copy of the project, then open the file that was picked in its place. */
  onOpen: () => void;
  /** Put the file that was picked, or what was said, aside. */
  onLeave: () => void;
}

/** Where a project that is put aside goes, in words. */
const SAVED = 'as project.json in a new folder under exports/';

export function ProjectPanel({ ui }: { ui: ProjectUi }): ReactNode {
  const { phase, holds } = ui;
  const [armed, setArmed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const busy = phase.step === 'saving';
  return (
    <div className="issues-panel export-panel project-panel" role="dialog" aria-label="Your project">
      <div className="issues-head"><b>Your project</b></div>
      <p>
        {holds === null ? 'Stock FC 27 data, nothing added.' : `Stock FC 27 data and your ${holds}.`} It is kept in this window until you export it.
      </p>
      {phase.step === 'saving' && <p className="muted" role="status">Saving a copy of the project...</p>}
      {phase.step === 'failed' && <p className="export-blocked" role="status">{phase.text}</p>}
      {phase.step === 'done' && (
        <>
          <p className="export-done" role="status">{phase.text}</p>
          {phase.copy !== null && (
            <>
              <p className="muted">The project you had is saved in a new folder:</p>
              <p className="export-path">{phase.copy}</p>
              <p className="muted">&quot;Open a project file...&quot; below brings it back.</p>
            </>
          )}
        </>
      )}
      {phase.step === 'picked' ? (
        <>
          <p>
            <b>{phase.name}</b>: {phase.holds === null ? 'it adds nothing to the stock data' : `${phase.holds}`}.
            {phase.dropped > 0 && ` ${plainCount(phase.dropped, 'of its competitions')} could not be read and ${phase.dropped === 1 ? 'is' : 'are'} left out.`}
          </p>
          <p className="muted">
            {holds === null ? 'It becomes the project in this window.' : `It takes the place of the project in this window. Yours is saved first, ${SAVED}.`}
          </p>
          <div className="project-actions">
            <button type="button" className="export" onClick={ui.onOpen}>Open it</button>
            <button type="button" className="project-quiet" onClick={ui.onLeave}>Leave it</button>
          </div>
        </>
      ) : (
        <>
          <h3 className="project-head">Start over</h3>
          <p className="muted">
            Empties the project, back to stock FC 27 as on the first start.
            {holds === null ? ' There is nothing in it to empty.' : ` A copy is saved first, ${SAVED}, and "Open a project file..." brings it back.`}
          </p>
          <button
            type="button" className={`project-start-over${armed ? ' is-armed' : ''}`} disabled={holds === null || busy}
            onClick={() => {
              if (!armed) {
                setArmed(true);
                return;
              }
              setArmed(false);
              ui.onStartOver();
            }}
            onBlur={() => setArmed(false)}
          >
            {armed ? 'Click again: save a copy and start over' : 'Start over'}
          </button>
          <h3 className="project-head">Open a project file</h3>
          <p className="muted">The project.json of an export&apos;s folder, or a copy saved here. It takes the place of the project in this window.</p>
          <input
            ref={input} type="file" accept=".json,application/json" hidden tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              // So that the same file can be picked again.
              e.target.value = '';
              if (!file) return;
              file.text().then((text) => ui.onPick(file.name, text), () => ui.onPick(file.name, null));
            }}
          />
          <button type="button" className="project-quiet" disabled={busy} onClick={() => input.current?.click()}>Open a project file...</button>
        </>
      )}
      <p className="issues-foot">The stock files are only ever read, and nothing under exports/ is ever written over.</p>
    </div>
  );
}

/** "1 of its competitions", "2 of its competitions". */
function plainCount(n: number, of: string): string {
  return `${n.toLocaleString('en-GB')} ${of}`;
}

/** The "Project" button in the top bar, and its panel. */
export function ProjectMenu({ ui }: { ui: ProjectUi }): ReactNode {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // The newest ui, for the handlers below, which are made once while the panel is open.
  const latest = useRef(ui);
  latest.current = ui;
  const close = (): void => {
    setOpen(false);
    // What was said has been read: the next time the panel opens it starts afresh. A file that was picked keeps waiting.
    const step = latest.current.phase.step;
    if (step === 'done' || step === 'failed') latest.current.onLeave();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeRef.current();
    };
    const onDown = (e: MouseEvent): void => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) closeRef.current();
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
      <button type="button" className="status project-button" onClick={() => (open ? close() : setOpen(true))} aria-expanded={open} aria-haspopup="dialog">
        Project
      </button>
      {open && <ProjectPanel ui={ui} />}
    </div>
  );
}
