/**
 * The scraper on CompForge's own screens (Samer, 9 Dec 2026: "THE SCRAPER IS NOT SOMETHING SEPERATE IT NEEDS TO BE
 * APART OF COMPFORGE AND SOMETHING I CAN EASILYT ACCESS"). His answer of that day put each reading where it is used:
 * the national teams on the National teams screen, crests on the Kits screen and on a country of the Import screen,
 * a country and "Check for updates" on the Import screen, and a strip under the top bar that follows a reading from
 * every screen ("Where each is used").
 *
 * A button says what it fetches and about how long it takes before it is pressed, shows how far the reading is while
 * it runs, and what came of it when it is done. One reading runs at a time; the others wait. The words and the layout
 * are Claude's.
 *
 * Nothing here makes a call: a reading is started and followed through `ScraperUi`, which the app wires to its data source.
 */
import { useState, type ReactNode } from 'react';
import { NO_OFFER, NO_READING, timeLeft, type ReadingAsk, type ReadingOffer, type ReadingProgress, type ReadingState } from '../workspace/world.ts';
import { whenText } from './Simplify.tsx';

/** The scraper as the screens get it: where the reading stands, what each button would read, and how to start and stop one. */
export interface ScraperUi {
  state: ReadingState;
  offer: ReadingOffer;
  /** Starts a reading. Null where this window cannot start the scraper; `cannot` says why. */
  onStart: ((ask: ReadingAsk) => void) | null;
  onStop: (() => void) | null;
  /** Loads a bundle file written by hand. */
  onLoad: ((file: File) => void) | null;
  cannot: string | null;
  /** Why a reading could not be started or followed. */
  error: string | null;
  /** The clock how long is left is worked out by (tests give one). */
  now?: () => Date;
}

export const NO_SCRAPER: ScraperUi = { state: NO_READING, offer: NO_OFFER, onStart: null, onStop: null, onLoad: null, cannot: null, error: null };

const sameSet = (a: readonly string[], b: readonly string[]): boolean => [...a].sort().join(',') === [...b].sort().join(',');

/** Whether the reading of `state` is the one `ask` starts: what a button shows under itself. */
export function readingIs(state: ReadingState, ask: ReadingAsk): boolean {
  if (state.kind !== ask.kind) return false;
  switch (ask.kind) {
    case 'update':
    case 'load':
      return true;
    case 'national':
      return ask.countries === 'all' ? state.countries.length === 0 : sameSet(state.countries, ask.countries);
    case 'crests':
      return sameSet(state.countries, ask.countries);
    case 'country':
    case 'find':
      return sameSet(state.countries, [ask.country]);
  }
}

const UNIT_ONE: Readonly<Record<ReadingProgress['unit'], string>> = { pages: 'page', clubs: 'club', teams: 'team' };

/** How far a reading is, in words: "45 of 212 teams", "14 pages read". Null before the scraper has said. */
export function progressWords(progress: ReadingProgress | null): string | null {
  if (progress === null) return null;
  const unit = progress.done === 1 && progress.total === null ? UNIT_ONE[progress.unit] : progress.unit;
  return progress.total === null ? `${progress.done.toLocaleString('en-GB')} ${unit} read` : `${progress.done.toLocaleString('en-GB')} of ${progress.total.toLocaleString('en-GB')} ${progress.unit}`;
}

/** The scraper's own last words about a reading: what it read, what it kept, and what changed. */
export function summaryLines(lines: readonly string[]): string[] {
  const told = lines.filter((line) => /^(Snapshot |Nothing changed|Kept the |[A-Z-]+: \d+ of \d+ clubs|\d+ of \d+ articles read|wikipedia-.*\.json: |.*\.json: \d+ countr)/.test(line));
  return told.length > 0 ? told : lines.slice(-2);
}

function Bar({ progress }: { progress: ReadingProgress | null }): ReactNode {
  if (progress === null || progress.total === null) return <span className="read-bar is-open" aria-hidden="true"><span /></span>;
  const share = Math.min(1, progress.done / Math.max(1, progress.total));
  return (
    <span className="read-bar" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label={progressWords(progress) ?? undefined}>
      <span style={{ width: `${(share * 100).toFixed(1)}%` }} />
    </span>
  );
}

/** Where a running reading is, in a line: its part, its count, how long is left. */
export function runningWords(state: ReadingState, now: Date): string {
  const parts = [
    state.stage,
    progressWords(state.progress),
    state.progress?.item ? `last: ${state.progress.item}` : null,
    timeLeft(state.progress, state.started, now),
  ].filter((p): p is string => p !== null && p !== '');
  return parts.join(' · ');
}

/**
 * Under a button: the reading it started, while it runs and when it is done. Nothing when the reading of the
 * moment is another one.
 */
export function ReadingNote({ scraper, ask, done }: { scraper: ScraperUi; ask: ReadingAsk; /** What to say when it went well, instead of the scraper's own last lines. */ done?: ReactNode }): ReactNode {
  const { state } = scraper;
  if (!readingIs(state, ask) || state.step === 'idle') return null;
  const now = scraper.now?.() ?? new Date();
  if (state.step === 'running') {
    return (
      <div className="read-note" role="status">
        <div className="read-row">
          <Bar progress={state.progress} />
          <span>{runningWords(state, now) || 'Starting...'}</span>
          {scraper.onStop && <button type="button" className="more" onClick={scraper.onStop}>Stop</button>}
        </div>
        <span className="muted">Started {state.started === null ? 'just now' : whenText(state.started)}. You can leave this screen: the reading goes on, and the bar under the top bar follows it.</span>
        {state.lines.length > 0 && <pre className="read-lines">{state.lines.slice(-3).join('\n')}</pre>}
      </div>
    );
  }
  if (state.step === 'done') {
    return (
      <div className="read-note is-done">
        <span>Read{state.ended === null ? '' : ` ${whenText(state.ended)}`}: {state.what}.</span>
        {done ?? <pre className="read-lines">{summaryLines(state.lines).join('\n')}</pre>}
      </div>
    );
  }
  return (
    <div className="read-note is-failed" role="alert">
      <span>{state.stopped ? 'Stopped' : 'The reading stopped'}: {state.what}. {state.message}</span>
      {state.lines.length > 0 && (
        <details className="read-fold">
          <summary>What the scraper said</summary>
          <pre className="read-lines">{state.lines.join('\n')}</pre>
        </details>
      )}
    </div>
  );
}

/**
 * A button that has the scraper read something. `cost` says what it fetches and about how long it takes
 * ("212 articles and their badges from Wikipedia: about 400 pages, one every 3 seconds: about 20 minutes").
 */
export function ReadButton({ scraper, ask, label, cost, primary = false, disabled = null, done }: {
  scraper: ScraperUi; ask: ReadingAsk; label: string; cost: string; primary?: boolean;
  /** Why it cannot be pressed now, for a reason of the screen's own. */
  disabled?: string | null;
  done?: ReactNode;
}): ReactNode {
  const { state } = scraper;
  const running = state.step === 'running';
  const mine = running && readingIs(state, ask);
  const offline = scraper.offer.offline || state.offline === true;
  const hint = scraper.cannot ?? disabled
    ?? (running && !mine ? `Waits: the scraper is reading ${state.what}. One reading runs at a time.`
      : offline ? `${cost.replace(/^From Wikipedia: /, 'From the pages kept on this PC (COMPFORGE_REFRESH_OFFLINE is set), not from Wikipedia: ')}`
        : `${cost} Nothing is fetched unless you press it.`);
  return (
    <div className="read">
      <div className="read-row">
        <button
          type="button" className={`imp-btn${primary ? ' is-primary' : ''}`} disabled={scraper.onStart === null || running || disabled !== null}
          onClick={() => scraper.onStart?.(ask)}
        >
          {mine ? 'Reading...' : label}
        </button>
        <span className="muted read-hint">{hint}</span>
      </div>
      <ReadingNote scraper={scraper} ask={ask} {...(done !== undefined ? { done } : {})} />
      {scraper.error !== null && !running && <p className="imp-note is-warn" role="alert">{scraper.error}</p>}
    </div>
  );
}

/**
 * The strip under the top bar: a reading that runs, from every screen, with a way back to the screen it was started
 * from and a way to stop it; and how it went, until it is put away.
 */
export function ReadingStrip({ scraper }: { scraper: ScraperUi }): ReactNode {
  const { state } = scraper;
  const [away, setAway] = useState<string | null>(null);
  if (state.step === 'idle' || state.started === null || (state.step !== 'running' && away === state.started)) return null;
  const now = scraper.now?.() ?? new Date();
  const open = state.from !== undefined ? <a href={state.from}>Open</a> : null;
  if (state.step === 'running') {
    const where = runningWords(state, now);
    return (
      <div className="read-strip" role="status" aria-label="The scraper is reading">
        <Bar progress={state.progress} />
        <span className="read-strip-text"><b>Reading {state.what}</b>{where !== '' && <span className="muted"> · {where}</span>}</span>
        {open}
        {scraper.onStop && <button type="button" className="more" onClick={scraper.onStop}>Stop</button>}
      </div>
    );
  }
  return (
    <div className={`read-strip ${state.step === 'done' ? 'is-done' : 'is-failed'}`} aria-label="The last reading">
      <span className="read-strip-text">
        {state.step === 'done'
          ? <><b>Read {state.what}</b><span className="muted"> · {state.ended === null ? 'just now' : whenText(state.ended)}. The screens show it.</span></>
          : <><b>{state.stopped ? 'Stopped' : 'The reading stopped'}: {state.what}</b><span className="muted"> · {state.message}</span></>}
      </span>
      {open}
      <button type="button" className="more" aria-label="Put it away" onClick={() => setAway(state.started)}>×</button>
    </div>
  );
}
