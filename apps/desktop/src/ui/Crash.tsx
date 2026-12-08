/**
 * The last line of defence. A project is kept between launches, so if something in it ever
 * made a screen fail, the app would fail again on every start. This catches the failure,
 * says what happened and offers the ways out; the last of them is an empty project.
 */
import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { parseProjectState } from '../project/design.ts';

export interface CrashCardProps {
  message: string;
  /** The project as it is stored, to copy out before it is removed. Null when nothing was built. */
  project: string | null;
  onRetry: () => void;
  onWorld: () => void;
  onEmpty: () => void;
}

export function CrashCard({ message, project, onRetry, onWorld, onEmpty }: CrashCardProps): ReactNode {
  const [armed, setArmed] = useState(false);
  return (
    <div className="boot" role="alert">
      <div className="boot-card">
        <div className="logo">Comp<span>Forge</span></div>
        <h1>Something went wrong on this screen</h1>
        <p className="boot-error">{message}</p>
        <p className="muted">Nothing was written. The stock files are only ever read, and an export only happens when you ask for one.</p>
        <div className="crash-actions">
          <button type="button" className="export" onClick={onRetry}>Try again</button>
          <button type="button" className="crash-other" onClick={onWorld}>Open the World screen</button>
        </div>
        {project !== null && (
          <>
            <p className="muted">
              If it keeps happening, something you built in the Builder may be the cause. Its settings are below, to copy and keep. Starting
              empty removes them from the app.
            </p>
            <textarea className="crash-project" readOnly rows={5} value={project} aria-label="The project as it is stored" />
            <button type="button" className={`crash-empty${armed ? ' is-armed' : ''}`} onClick={() => (armed ? onEmpty() : setArmed(true))} onBlur={() => setArmed(false)}>
              {armed ? 'Click again to start empty' : 'Start with an empty project'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The stored project as text, or null when there is none or it holds no design and no simplification. */
export function storedProject(read: () => string | null): string | null {
  try {
    const text = read();
    if (text === null) return null;
    const state = parseProjectState(JSON.parse(text));
    return state.designs.length > 0 || (state.simplified ?? []).length > 0 ? text : null;
  } catch {
    return null;
  }
}

/** Catches a failure anywhere below it and shows `fallback` in its place. Give it a `key` to start afresh. */
export class Guard extends Component<{ fallback: (message: string) => ReactNode; children: ReactNode }, { message: string | null }> {
  override state: { message: string | null } = { message: null };

  static getDerivedStateFromError(error: unknown): { message: string } {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('CompForge stopped on an error:', error, info.componentStack);
  }

  override render(): ReactNode {
    const { message } = this.state;
    return message === null ? this.props.children : this.props.fallback(message);
  }
}

/** Around the whole app: whatever fails, there is a way on. `storageKey` is where the project is kept. */
export function Crash({ storageKey, children }: { storageKey: string; children: ReactNode }): ReactNode {
  const restart = (hash?: string): void => {
    if (hash !== undefined) window.location.hash = hash;
    window.location.reload();
  };
  return (
    <Guard
      fallback={(message) => (
        <CrashCard
          message={message}
          project={storedProject(() => window.localStorage.getItem(storageKey))}
          onRetry={() => restart()}
          onWorld={() => restart('#/world')}
          onEmpty={() => {
            try {
              window.localStorage.removeItem(storageKey);
            } catch {
              // Storage that cannot be reached holds no project either.
            }
            restart('#/builder');
          }}
        />
      )}
    >
      {children}
    </Guard>
  );
}
