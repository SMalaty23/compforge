/**
 * The global shell (CLAUDE.md section 7): top navigation, the validator status with its
 * click-through list, and Export to FET (which arrives with the Builder in M3).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { compOf, LEVEL, nodePath, type Issue, type Model } from '@compforge/engine';
import type { Workspace } from '../workspace/load.ts';
import { plural } from '../model/format.ts';
import { bracketHref, competitionHref, screenHref, worldHref, type Screen } from '../router.ts';

export interface NavTargets {
  world: string | null;
  competition: string | null;
  bracket: string | null;
}

const SEVERITY_WORDS: Readonly<Record<Issue['sev'], string>> = { error: 'Error', warn: 'Warning', info: 'Note' };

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

const NAV: readonly { screen: Screen; label: string }[] = [
  { screen: 'world', label: 'World' },
  { screen: 'competition', label: 'Competition' },
  { screen: 'bracket', label: 'Bracket' },
  { screen: 'simulate', label: 'Simulate season' },
  { screen: 'builder', label: 'Builder' },
];

export function Shell({ ws, screen, nav, children }: { ws: Workspace; screen: Screen; nav: NavTargets; children: ReactNode }): ReactNode {
  const href = (s: Screen): string => {
    if (s === 'world') return worldHref(nav.world);
    if (s === 'competition') return competitionHref(nav.competition);
    if (s === 'bracket') return bracketHref(nav.bracket);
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
          <button type="button" className="export" disabled title="Export arrives with the Builder (M3). M1 is a read-only view of the stock data.">
            Export to FET
          </button>
        </div>
      </header>
      {children}
      <footer className="footbar">
        <span>Read-only view of stock FC 27 data</span>
        <span title={ws.origin.compdataDir}>compdata: {ws.origin.compdataDir}</span>
        <span title={ws.origin.dbDir}>database: {ws.origin.dbDir}</span>
        <span>via {ws.origin.source}</span>
      </footer>
    </div>
  );
}
