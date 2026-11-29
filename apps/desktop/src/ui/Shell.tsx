/**
 * The global shell (CLAUDE.md section 7): top navigation, the validator status with its
 * click-through list, and Export to FET, which refuses while there are errors and asks
 * first when there are warnings.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { compOf, LEVEL, nodePath, type Issue, type Model } from '@compforge/engine';
import type { Workspace } from '../workspace/load.ts';
import { plural } from '../model/format.ts';
import type { FileName } from '@compforge/engine';
import { bracketHref, builderHref, competitionHref, screenHref, worldHref, type Screen } from '../router.ts';

export interface NavTargets {
  world: string | null;
  competition: string | null;
  bracket: string | null;
  /** The design that is open in the Builder, by id. */
  builder: string | null;
}

export type ExportPhase =
  | { step: 'idle' }
  | { step: 'writing' }
  | { step: 'done'; dir: string; files: number }
  | { step: 'failed'; message: string };

/** What the project adds, in words: "1 country and 2 competitions". Null when it adds nothing. */
export function yours(ui: Pick<ExportUi, 'designs' | 'nations'>): string | null {
  const parts = [(ui.nations ?? 0) > 0 && plural(ui.nations ?? 0, 'country', 'countries'), ui.designs > 0 && plural(ui.designs, 'competition')].filter((p): p is string => typeof p === 'string');
  return parts.length === 0 ? null : parts.join(' and ');
}

/** Everything the Export to FET button needs to know. The writing itself is done by whoever owns the data source. */
export interface ExportUi {
  /** Why an export is not possible right now, or null. */
  blocked: string | null;
  /** Competitions in the project. */
  designs: number;
  /** Countries the project adds. */
  nations?: number;
  /** Files an export writes. */
  files: number;
  /** Lines the project adds to each compdata file. */
  added: { file: FileName; lines: number }[];
  /** Names that have to be added in FET. */
  strings: number;
  /** Database tables the project wrote rows into (`leagues.txt`), to import in FET. */
  tables?: string[];
  phase: ExportPhase;
  onConfirm: () => void;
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

function Status({ ws }: { ws: Workspace }): ReactNode {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { errors, warnings, infos } = ws.counts;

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
          <p className="issues-foot">Errors block an export, warnings ask first, notes are only notes.</p>
        </div>
      )}
    </div>
  );
}

function Export({ ws, ui }: { ws: Workspace; ui: ExportUi }): ReactNode {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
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

  const { warnings } = ws.counts;
  const { phase } = ui;
  return (
    <div className="status-wrap" ref={box}>
      <button type="button" className={`export${ui.blocked !== null ? ' is-blocked' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog">
        Export to FET
      </button>
      {open && (
        <div className="issues-panel export-panel" role="dialog" aria-label="Export to FET">
          <div className="issues-head"><b>Export to FET</b></div>
          {phase.step === 'done' ? (
            <>
              <p className="export-done">Wrote {plural(phase.files, 'file')} to a new folder:</p>
              <p className="export-path">{phase.dir}</p>
              <p className="muted">
                {ui.strings > 0 && `Add the ${plural(ui.strings, 'name')} in strings_to_add.txt in FET first (FET gives each its hash), then `}
                {ui.strings > 0 ? 'import' : 'Import'} the compdata files from that folder. project.json in it is this project: the command line can build the same files again from it.
              </p>
              {(ui.tables ?? []).length > 0 && (
                <p className="muted">
                  {listed(ui.tables ?? [])} {ui.tables!.length === 1 ? 'is a database table' : 'are database tables'} with your new league in {ui.tables!.length === 1 ? 'it' : 'them'}:
                  import {ui.tables!.length === 1 ? 'it' : 'them'} into FET&apos;s database as well.
                </p>
              )}
              <button type="button" className="export-again" onClick={ui.onConfirm}>Export again, to another new folder</button>
            </>
          ) : ui.blocked !== null ? (
            <p className="export-blocked">{ui.blocked}</p>
          ) : (
            <>
              <p>
                Writes {plural(ui.files, 'file')} to a new folder under <code>exports/</code>.{' '}
                {yours(ui) === null ? 'Nothing was added, so the compdata comes out exactly as it went in.' : `It holds the stock data and your ${yours(ui)}.`}
              </p>
              {ui.added.length > 0 && <p className="export-added">{ui.added.map((a) => `${a.lines > 0 ? '+' : ''}${a.lines.toLocaleString('en-GB')} ${a.file}`).join(' · ')}</p>}
              {ui.strings > 0 && <p className="muted">{plural(ui.strings, 'name')} to add in FET {ui.strings === 1 ? 'goes' : 'go'} into strings_to_add.txt.</p>}
              {(ui.tables ?? []).length > 0 && (
                <p className="muted">
                  Your new league and its clubs go into {listed(ui.tables ?? [])}: {ui.tables!.length === 1 ? 'the whole table' : 'the whole tables'}, to import into FET&apos;s database.
                </p>
              )}
              {warnings > 0 && <p className="export-warn">{plural(warnings, 'warning')}. Read {warnings === 1 ? 'it' : 'them'} in the validator list before you export.</p>}
              {phase.step === 'failed' && <p className="export-blocked">The export stopped: {phase.message}</p>}
              <button type="button" className="export" disabled={phase.step === 'writing'} onClick={ui.onConfirm}>
                {phase.step === 'writing' ? 'Writing...' : warnings > 0 ? `Export with ${plural(warnings, 'warning')}` : 'Export now'}
              </button>
            </>
          )}
          <p className="issues-foot">The stock files are only ever read. Every export goes to a new folder.</p>
        </div>
      )}
    </div>
  );
}

const NAV: readonly { screen: Screen; label: string }[] = [
  { screen: 'world', label: 'World' },
  { screen: 'competition', label: 'Competition' },
  { screen: 'bracket', label: 'Bracket' },
  { screen: 'simulate', label: 'Simulate season' },
  { screen: 'builder', label: 'Builder' },
];

export function Shell({ ws, screen, nav, exportUi, children }: { ws: Workspace; screen: Screen; nav: NavTargets; exportUi: ExportUi; children: ReactNode }): ReactNode {
  const href = (s: Screen): string => {
    if (s === 'world') return worldHref(nav.world);
    if (s === 'competition') return competitionHref(nav.competition);
    if (s === 'bracket') return bracketHref(nav.bracket);
    if (s === 'builder') return builderHref(nav.builder);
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
          <Status ws={ws} />
          <Export ws={ws} ui={exportUi} />
        </div>
      </header>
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
