/**
 * The update list on the Import screen (SMART.md §3, Samer's paper: "the project stays
 * updated"). The real world is read again only on a button (Samer, 6 Dec 2026: "Only on a
 * button"); what changed is listed change by change, each with what it touches and the rows
 * it writes; the ticked ones are applied as one batch, which is checked and can be undone.
 *
 * The paper's: the flow (read, compare, list, apply, validate and simulate), the kinds of
 * change and how each stands (automatic, needs Samer, queue), and its three rules: nothing
 * changes without a visible diff, nothing Samer set by hand is overwritten without asking,
 * every batch is in the history. Claude's: the layout and the words.
 *
 * The panel makes no call of its own. A reading is started and followed through `UpdatesUi`,
 * which the app wires to its data source.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { NOT_READ_YET, type WorldData } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import type { ProjectState, UpdateBatch, UpdateCheck, UpdateStatus } from '../project/design.ts';
import {
  applyUpdate, baseReading, planUpdate, previewUpdate, READINGS_TRIED, rowsChanged, undoable, undoUpdate, UPDATE_GROUPS, withCheck, withReading,
  type BaseReading, type RowLine, type RowsChanged, type UpdateEnv, type UpdateItem, type UpdatePlan,
} from '../project/update.ts';
import type { Working } from '../project/working.ts';
import { NO_REFRESH, type RefreshState, type Snapshots } from '../workspace/world.ts';
import type { ProjectHandle } from './NationBuild.tsx';
import { whenText } from './Simplify.tsx';

/** What the panel needs worked out for a project that is not on screen: one a change would make. */
export interface UpdateTools {
  /** The project as an export would write it. */
  build: (state: ProjectState) => Working;
  /** What the validator and a dry run of two seasons say about it. */
  check: (state: ProjectState) => UpdateCheck;
}

/** What the app hands the panel: where a reading stands, how to start one, and the earlier readings. */
export interface UpdatesUi {
  refresh: RefreshState;
  /** Starts a reading of the real world. Null where the app cannot start one; `cannot` says why. */
  onCheck: (() => void) | null;
  cannot: string | null;
  /** Why a reading could not be started or followed. */
  error: string | null;
  /** The earlier readings that are read, by snapshot id. A text stands for one that could not be read. */
  readings: ReadonlyMap<string, WorldData | { error: string }>;
  /** Null while the game's data is not there to build a project from. */
  tools: UpdateTools | null;
}

export const NO_UPDATES: UpdatesUi = { refresh: NO_REFRESH, onCheck: null, cannot: null, error: null, readings: new Map(), tools: null };

const STATUS_WORD: Readonly<Record<UpdateStatus, string>> = { auto: 'Automatic', needs: 'Needs you', queue: 'Queue' };
const STATUS_TONE: Readonly<Record<UpdateStatus, string>> = { auto: 'is-in', needs: 'is-out', queue: 'is-review' };
const STATUS_HELP: Readonly<Record<UpdateStatus, string>> = {
  auto: 'Ticked unless you untick it.',
  needs: 'It changes something you set by hand, or something the file cannot give back: it waits for your tick.',
  queue: 'Something has to be made or looked at for it: it waits for your tick.',
};

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const listed = (parts: readonly (string | false)[]): string => parts.filter((p): p is string => p !== false).join(', ');

// ---------------------------------------------------------------------------
// reading the real world again
// ---------------------------------------------------------------------------

/** The scraper's own last words about a reading: what it kept and what changed. */
function summaryLines(lines: readonly string[]): string[] {
  const told = lines.filter((line) => /^(Snapshot |Nothing changed|Kept the database)/.test(line));
  return told.length > 0 ? told : lines.slice(-2);
}

function Reading({ updates, world }: { updates: UpdatesUi; world: WorldData }): ReactNode {
  const { refresh } = updates;
  const running = refresh.step === 'running';
  const name = (id: string): string => world.countries.find((c) => c.id === id)?.name ?? id;
  const names = refresh.countries.map(name).join(', ');
  const how = refresh.offline
    ? 'from the pages kept on this PC: the network is asked for nothing (COMPFORGE_REFRESH_OFFLINE is set)'
    : 'from Wikipedia, one page every three seconds, so it takes a few minutes';
  const hint = updates.cannot !== null ? updates.cannot
    : running ? `The scraper is reading ${names} again ${how}. You can leave this screen: the reading goes on.`
      : refresh.countries.length > 0 ? `Has the scraper read ${names} again ${how}. Nothing is fetched unless you press it.`
        : 'Has the scraper read the countries of the world database again. Nothing is fetched unless you press it.';
  return (
    <div className="upd-read">
      <div className="upd-read-row">
        <button type="button" className="imp-btn is-primary" disabled={updates.onCheck === null || running} onClick={updates.onCheck ?? undefined}>
          {running ? 'Reading...' : 'Check for updates'}
        </button>
        <span className="muted">{hint}</span>
      </div>
      {running && (
        <div className="upd-read-state" role="status">
          <span>Started {refresh.started === null ? 'just now' : whenText(refresh.started)}.</span>
          {refresh.lines.length > 0 && <pre className="upd-lines">{refresh.lines.slice(-4).join('\n')}</pre>}
        </div>
      )}
      {refresh.step === 'done' && (
        <div className="upd-read-state">
          <span>Read again{refresh.ended === null ? '' : ` ${whenText(refresh.ended)}`}{refresh.countries.length > 0 ? `: ${names}` : ''}.</span>
          <pre className="upd-lines">{summaryLines(refresh.lines).join('\n')}</pre>
        </div>
      )}
      {refresh.step === 'failed' && (
        <>
          <p className="imp-note is-warn" role="alert">The reading stopped, and the world database is as it was. {refresh.message}</p>
          {refresh.lines.length > 0 && (
            <details className="upd-fold">
              <summary>What the scraper said</summary>
              <pre className="upd-lines">{refresh.lines.join('\n')}</pre>
            </details>
          )}
        </>
      )}
      {refresh.without.length > 0 && (
        <p className="hint">
          Not read again: {refresh.without.map(name).join(', ')}. The scraper has no seed for {refresh.without.length === 1 ? 'it' : 'them'};
          {' '}a country that came in as a bundle written by hand is brought up to date by loading a newer bundle.
        </p>
      )}
      {updates.error !== null && <p className="imp-note is-warn" role="alert">{updates.error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// which reading the project is set against
// ---------------------------------------------------------------------------

/** "7 Dec 2026, 11:39:46": a reading's time to the second. */
function whenExact(at: string): string {
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? at : when.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * When each of the readings that are named side by side was taken, in words: to the minute,
 * and to the second when two of them were taken in one minute (two bundles loaded by hand, a
 * reading from the pages on disk), so that a sentence never names two readings by one time.
 * Null for a reading that is not kept.
 */
export function takenWords(snapshots: Snapshots | null, ids: readonly (string | null)[]): (id: string | null) => string | null {
  const taken = (id: string | null): string | null => snapshots?.kept.find((s) => s.id === id)?.taken ?? null;
  const named = [...new Set(ids)].map(taken).filter((at): at is string => at !== null);
  const words = new Set(named.map(whenText)).size < named.length ? whenExact : whenText;
  return (id) => {
    const at = taken(id);
    return at === null ? null : words(at);
  };
}

/** What the list is the difference to, in a sentence. */
export function againstWords(base: BaseReading, snapshots: Snapshots | null, state: ProjectState): string {
  const kept = snapshots?.kept ?? [];
  const current = snapshots?.current ?? null;
  const when = takenWords(snapshots, [base.id, current]);
  const label = (id: string | null): string => {
    const at = when(id);
    return at !== null ? `the reading of ${at}` : id === null ? 'a reading that is not kept' : `snapshot ${id}`;
  };
  const alone = 'So the list is your project set against the world database as it is today: it says what differs, and cannot say what changed.';
  switch (base.how) {
    case 'named':
      return base.id === current
        ? `Your project is built from the newest reading (${label(base.id).replace('the reading of ', '')}).`
        : `Your project is built from ${label(base.id)}. The world database is as ${current === null ? 'a later reading' : label(current)} has it: the list is what changed between the two, where it touches your project.`;
    case 'agrees':
      return base.id === current
        ? `Your project names no reading, and is as the newest one has the real world (${label(base.id).replace('the reading of ', '')}).`
        : `Your project names no reading. It is as ${label(base.id)} has the real world, so the list is what changed since then, where it touches your project.`;
    case 'reading':
      return 'Reading the earlier reading your project is set against...';
    case 'gone':
      return `The reading your project was built from (${state.world?.snapshot ?? '?'}) ${base.error === undefined ? 'is not kept any more' : `could not be read (${base.error})`}, and your project is as none of the kept ones has the real world. ${alone}`;
    case 'none':
      return kept.length === 0
        ? `No reading is kept yet: the world database was last filled before a snapshot was kept of every reading. ${alone} The next reading keeps the database as it is now before it changes anything.`
        : `Your project names no reading, and is as none of the last ${Math.min(READINGS_TRIED, kept.length)} kept ones has the real world. ${alone}`;
  }
}

// ---------------------------------------------------------------------------
// the rows a change touches
// ---------------------------------------------------------------------------

/** What `rowsChanged` found, or why it could not be worked out. */
export type RowsResult = { files: RowsChanged[]; compdata: boolean; held?: 'before' | 'after' | 'both' } | { error: string };

/** Rows of a kind a file's card shows before "Show all", cells of a row, and letters of a line. */
const ROWS_SHOWN = 6;
const CELLS_SHOWN = 8;
const LINE_SHOWN = 150;

const shortLine = (line: string): string => {
  const flat = line.replace(/\t/g, '  ');
  return flat.length > LINE_SHOWN ? `${flat.slice(0, LINE_SHOWN)}… (${plural(line.split('\t').length, 'cell')})` : flat;
};

function Lines({ rows, sign }: { rows: readonly RowLine[]; sign: '+' | '−' }): ReactNode {
  return rows.map((row, i) => (
    // Lines of a file can repeat, so a line is known by where it stands.
    <span key={i} className={`file-line ${sign === '+' ? 'upd-row-in' : 'upd-row-out'}`}>
      {sign}{' '}{row.row !== '' && <><b>{row.row}</b>{'  '}</>}
      {sign === '+' ? <ins>{shortLine(row.line)}</ins> : <del>{shortLine(row.line)}</del>}
      {'\n'}
    </span>
  ));
}

function FileRows({ file }: { file: RowsChanged }): ReactNode {
  const [all, setAll] = useState(false);
  const total = file.changed.length + file.in.length + file.out.length;
  const cut = <T,>(list: readonly T[]): readonly T[] => (all ? list : list.slice(0, ROWS_SHOWN));
  const shown = cut(file.changed).length + cut(file.in).length + cut(file.out).length;
  return (
    <div className="file-card upd-file">
      <div className="file-head">
        <span className="file-name">{file.file}</span>
        <span className="file-why">
          {listed([file.changed.length > 0 && `${plural(file.changed.length, 'row')} changed`, file.in.length > 0 && `${file.in.length.toLocaleString('en-GB')} new`, file.out.length > 0 && `${file.out.length.toLocaleString('en-GB')} gone`])}
        </span>
      </div>
      {file.rekeyed && (
        <p className="upd-rekeyed">
          {plural(file.rekeyed.rows, 'row')} {file.rekeyed.rows === 1 ? 'gets' : 'get'} another row key (<code>{file.rekeyed.column}</code>):
          {' '}the clubs CompForge makes are written in another order, and a row key is the next free number.
        </p>
      )}
      {total > 0 && (
        <pre className="file-lines">
          {cut(file.changed).map((row) => (
            <span key={row.row} className="file-line upd-row-changed">
              {'  '}<b>{row.row}</b>{'  '}
              {row.cells.slice(0, CELLS_SHOWN).map((cell, i) => (
                <span key={cell.column}>{i > 0 && ' · '}{cell.column} <del>{cell.before === '' ? '(empty)' : cell.before}</del>{' → '}<ins>{cell.after === '' ? '(empty)' : cell.after}</ins></span>
              ))}
              {row.cells.length > CELLS_SHOWN && ` · and ${plural(row.cells.length - CELLS_SHOWN, 'more cell')}`}
              {'\n'}
            </span>
          ))}
          <Lines rows={cut(file.out)} sign="−" />
          <Lines rows={cut(file.in)} sign="+" />
        </pre>
      )}
      {shown < total && <button type="button" className="more" onClick={() => setAll(true)}>Show all {plural(total, 'row')}</button>}
    </div>
  );
}

/** Why compdata could not be set against compdata: which side the validator has an error on. */
const HELD_WORDS: Readonly<Record<'before' | 'after' | 'both', string>> = {
  after: 'with only what is looked at here applied, the validator has an error',
  before: 'the validator has an error in your project as it is',
  both: 'the validator has an error before and after the change',
};

/** The rows some changes touch, file by file. */
export function RowsView({ result }: { result: RowsResult }): ReactNode {
  if ('error' in result) return <p className="imp-note is-warn" role="alert">The rows could not be worked out: {result.error}</p>;
  return (
    <div className="upd-rows">
      {!result.compdata && (
        <p className="imp-note is-warn">
          The compdata files are not compared: {HELD_WORDS[result.held ?? 'both']}, and compdata is only written without one.
          {result.held === 'after' && ' Changes that belong together, like the clubs that go up and the clubs that go down for them, show their compdata lines when they are looked at together: tick them and press "Show the rows of the ticked changes".'}
          {' '}The tables and the names are below.
        </p>
      )}
      {result.files.length === 0 && <p className="muted">No row of an export changes: it is noted in the project only.</p>}
      {result.files.map((file) => <FileRows key={file.file} file={file} />)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// one change, a batch, the history
// ---------------------------------------------------------------------------

function Item({ item, ticked, onTick, compared, rows, rowsBusy, onRows, disabled }: {
  item: UpdateItem; ticked: boolean; onTick: (on: boolean) => void; compared: boolean;
  /** The rows it touches, when they are on screen. */
  rows: RowsResult | null; rowsBusy: boolean;
  /** Null where the rows cannot be worked out. */
  onRows: (() => void) | null; disabled: boolean;
}): ReactNode {
  return (
    <li className={`upd-item is-${item.status}`}>
      <label className="upd-tick">
        <input type="checkbox" checked={ticked} disabled={disabled} onChange={(e) => onTick(e.target.checked)} />
        <span className={`imp-pill ${STATUS_TONE[item.status]}`} title={STATUS_HELP[item.status]}>{STATUS_WORD[item.status]}</span>
        <span className="upd-text">{item.text}</span>
      </label>
      {item.pinned.length > 0 && (
        <ul className="upd-pinned" aria-label="Set by hand">
          {item.pinned.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      {compared && !item.read && item.kind !== 'decided' && item.pinned.length === 0 && (
        <p className="upd-aside">It is not among what changed between the two readings: your project differs from the file here for another reason.</p>
      )}
      <details className="upd-more">
        <summary>What it does</summary>
        <ul className="upd-does">
          {item.does.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <button type="button" className="more" disabled={onRows === null || disabled} onClick={onRows ?? undefined}>{rows !== null ? 'Hide the rows' : 'Show the rows it touches'}</button>
        {rowsBusy && <p className="muted" role="status">Working out the rows...</p>}
        {rows !== null && <RowsView result={rows} />}
      </details>
    </li>
  );
}

/** What the checks said about a batch, in a sentence. */
export function checkWords(check: UpdateCheck | null): { ok: boolean; text: string } {
  if (check === null) return { ok: false, text: 'It was not checked.' };
  const validator = `Validator: ${listed([check.errors === 0 ? 'no error' : plural(check.errors, 'error'), check.warnings > 0 && plural(check.warnings, 'warning')])}.`;
  if (check.errors > 0) return { ok: false, text: `${validator} The dry run was not played. The export is held until that is repaired.` };
  if (check.dryRun === null) return { ok: true, text: `${validator} The dry run was not played.` };
  const { problems, warnings } = check.dryRun;
  if (problems + warnings === 0) return { ok: true, text: `${validator} Dry run of two seasons: nothing to fix.` };
  return { ok: false, text: `${validator} Dry run of two seasons: ${listed([problems > 0 && plural(problems, 'problem'), warnings > 0 && plural(warnings, 'warning')])}.` };
}

function Batch({ batch, snapshots, onUndo }: { batch: UpdateBatch; snapshots: Snapshots | null; onUndo: (() => void) | null }): ReactNode {
  const check = checkWords(batch.check);
  const when = takenWords(snapshots, [batch.from, batch.to]);
  const reading = (id: string | null): string => when(id) ?? id ?? 'no reading';
  return (
    <div className={`upd-batch${batch.undone ? ' is-undone' : check.ok ? ' is-ok' : ' is-warn'}`}>
      <div className="upd-batch-head">
        <span>
          <b>{plural(batch.changes.length, 'change')} applied</b> {whenText(batch.at)}
          {batch.from !== batch.to && <span className="muted"> · built from {reading(batch.from)} before, from {reading(batch.to)} after</span>}
        </span>
        {onUndo !== null && <button type="button" className="imp-btn is-quiet" onClick={onUndo}>Undo</button>}
      </div>
      <p className={check.ok ? 'upd-check' : 'upd-check is-warn'}>{check.text}</p>
      {!check.ok && batch.check !== null && batch.check.lines.length > 0 && (
        <ul className="upd-check-lines">
          {batch.check.lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      {batch.undone && (
        <>
          <p className="upd-check">Undone {whenText(batch.undone.at)}.{batch.undone.left.length > 0 && ' What it left as it was:'}</p>
          {batch.undone.left.length > 0 && (
            <ul className="upd-check-lines">
              {batch.undone.left.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
        </>
      )}
      <details className="upd-fold">
        <summary>The {plural(batch.changes.length, 'change')}</summary>
        <ul className="upd-does">
          {batch.changes.map((change) => <li key={`${change.kind}:${change.text}`}><span className={`imp-pill ${STATUS_TONE[change.status]}`}>{STATUS_WORD[change.status]}</span> {change.text}</li>)}
        </ul>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------
// the panel
// ---------------------------------------------------------------------------

/** How many changes of each standing a plan has, in words. */
export function planWords(plan: UpdatePlan, ticked: number): string {
  const count = (status: UpdateStatus): number => plan.items.filter((i) => i.status === status).length;
  const parts = listed([count('auto') > 0 && `${count('auto')} automatic`, count('needs') > 0 && `${count('needs')} that ${count('needs') === 1 ? 'needs' : 'need'} you`, count('queue') > 0 && `${count('queue')} on the queue`]);
  return `${plural(plan.items.length, 'change')} ${plan.items.length === 1 ? 'waits' : 'wait'}: ${parts}. ${ticked === plan.items.length ? (ticked === 1 ? 'It is ticked.' : 'All are ticked.') : `${ticked} ${ticked === 1 ? 'is' : 'are'} ticked.`}`;
}

export function UpdatesPanel({ ctx, world, snapshots, project, updates }: {
  ctx: Ctx; world: WorldData; snapshots: Snapshots | null; project: ProjectHandle; updates: UpdatesUi;
}): ReactNode {
  const { state, working } = project;
  const env = useMemo<UpdateEnv>(() => ({ ctx, world, working }), [ctx, world, working]);
  const current = snapshots?.current ?? null;
  const base = useMemo(() => baseReading(env, state, snapshots, updates.readings), [env, state, snapshots, updates.readings]);
  const plan = useMemo(() => planUpdate(env, state, base.world, { from: base.id, to: current }), [env, state, base, current]);
  // A tick or an untick of Samer's, by the change's key. A change he has not touched is ticked when it is automatic.
  const [touched, setTouched] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<readonly string[]>([]);
  const [rows, setRows] = useState<{ key: string; plan: UpdatePlan; result: RowsResult } | null>(null);

  const imported = state.designs.filter((d) => d.imported !== undefined).length;
  const waiting = base.how === 'reading';
  const isTicked = (item: UpdateItem): boolean => touched.get(item.key) ?? item.status === 'auto';
  const ticked = new Set(plan.items.filter(isTicked).map((i) => i.key));
  const tools = updates.tools;
  const shownRows = rows !== null && rows.plan === plan ? rows : null;

  const tick = (keys: readonly string[], on: (item: UpdateItem) => boolean): void => {
    const next = new Map(touched);
    for (const item of plan.items) if (keys.includes(item.key)) next.set(item.key, on(item));
    setTouched(next);
  };
  const everyKey = plan.items.map((i) => i.key);

  // Work that takes a moment is started a tick later, so that the line that says so is on screen first.
  const later = (what: string, work: () => void): void => {
    setBusy(what);
    window.setTimeout(() => {
      try {
        work();
      } finally {
        setBusy(null);
      }
    }, 30);
  };

  const showRows = (key: string, keys: ReadonlySet<string>): void => {
    if (!tools) return;
    if (shownRows?.key === key) {
      setRows(null);
      return;
    }
    later(`rows:${key}`, () => {
      let result: RowsResult;
      try {
        result = rowsChanged(working, tools.build(previewUpdate(env, state, plan, keys)));
      } catch (e) {
        result = { error: message(e) };
      }
      setRows({ key, plan, result });
    });
  };

  const apply = (): void => {
    if (!tools || ticked.size === 0) return;
    later('apply', () => {
      try {
        const done = applyUpdate(env, state, base.world, plan, ticked, new Date().toISOString());
        if (done.batch === null) {
          setSaid([...done.notes, 'The ticked changes changed nothing in your project.']);
          return;
        }
        const check = tools.check(done.state);
        setSaid(done.notes);
        setRows(null);
        project.onChange(withCheck(done.state, done.batch.id, check));
      } catch (e) {
        setSaid([`The changes could not be applied, and your project is as it was: ${message(e)}`]);
      }
    });
  };

  const newest = state.updates?.[0];
  const canUndo = undoable(state);
  const undo = (): void => {
    setSaid([]);
    setRows(null);
    project.onChange(undoUpdate(state, new Date().toISOString()));
  };

  const nothingLeft = plan.items.length === 0 && plan.skipped.length === 0;
  // The project is as the newest reading has the real world, and does not say so yet.
  const toNote = !waiting && imported > 0 && nothingLeft && current !== null && state.world?.snapshot !== current ? current : null;

  return (
    <section className="upd" aria-label="Updates">
      <div className="upd-head">
        <h2 className="upd-title">Updates</h2>
        <span className="muted">The real world moves on. What changed is listed here, and nothing is applied until you say so.</span>
      </div>
      <Reading updates={updates} world={world} />

      {imported === 0 ? (
        <p className="muted">Your project has no league that was imported from the world database, so there is nothing an update could change. A league is imported below, under its country.</p>
      ) : (
        <>
          <p className={waiting ? 'upd-against muted' : 'upd-against'} {...(waiting ? { role: 'status' } : {})}>{againstWords(base, snapshots, state)}</p>
          {plan.skipped.map((s) => (
            <p key={s.design} className="imp-note is-warn">{s.name} cannot be set against the world database. {s.why}</p>
          ))}

          {!waiting && plan.items.length === 0 && (
            <p className="imp-note is-ok">
              {plan.skipped.length === 0 ? `Your ${imported === 1 ? 'imported league is' : `${imported} imported leagues are`} as the world database has the real world today. Nothing to apply.` : 'Nothing to apply.'}
            </p>
          )}
          {toNote !== null && (
            <div className="upd-foot">
              <button type="button" className="imp-btn" onClick={() => project.onChange(withReading(state, toNote))}>Note the newest reading</button>
              <span className="muted">Your project is as the newest reading has the real world, and {state.world === undefined ? 'names no reading yet' : 'still names an older one'}. Noted, the next update is set against this one.</span>
            </div>
          )}

          {!waiting && plan.items.length > 0 && (
            <>
              <p className="upd-sum">{planWords(plan, ticked.size)}</p>
              {UPDATE_GROUPS.map((group) => {
                const items = plan.items.filter((i) => i.kind === group.kind);
                if (items.length === 0) return null;
                return (
                  <section key={group.kind} className="upd-group" aria-label={group.title}>
                    <h3 className="upd-group-title">{group.title} <span className="muted">· {items.length}</span></h3>
                    <ul className="upd-items">
                      {items.map((item) => (
                        <Item
                          key={item.key} item={item} ticked={ticked.has(item.key)} compared={plan.compared} disabled={busy !== null}
                          onTick={(on) => tick([item.key], () => on)}
                          rows={shownRows?.key === item.key ? shownRows.result : null} rowsBusy={busy === `rows:${item.key}`}
                          onRows={tools ? () => showRows(item.key, new Set([item.key])) : null}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
              <div className="upd-foot">
                <button type="button" className="imp-btn is-primary" disabled={tools === null || ticked.size === 0 || busy !== null} onClick={apply}>
                  Apply {plural(ticked.size, 'change')}
                </button>
                <button type="button" className="more" disabled={busy !== null} onClick={() => tick(everyKey, () => true)}>Tick all</button>
                <button type="button" className="more" disabled={busy !== null} onClick={() => tick(everyKey, (item) => item.status === 'auto')}>Only the automatic ones</button>
                <button type="button" className="more" disabled={busy !== null} onClick={() => tick(everyKey, () => false)}>Untick all</button>
                <button type="button" className="more" disabled={tools === null || ticked.size === 0 || busy !== null} onClick={() => showRows('ticked', ticked)}>
                  {shownRows?.key === 'ticked' ? 'Hide the rows' : `Show the rows of the ${ticked.size === 1 ? 'ticked change' : `${ticked.size} ticked changes`}`}
                </button>
              </div>
              <p className="hint">
                They are applied as one batch: the rows are written again, then the validator and a dry run of two seasons look at the project. The batch goes into the history below, and one click takes it back.
                {tools === null && ' The game\'s data is not loaded yet, so nothing can be applied.'}
              </p>
              {busy === 'apply' && <p className="upd-busy" role="status">Applying, then checking: the validator and a dry run of two seasons...</p>}
              {busy === 'rows:ticked' && <p className="muted" role="status">Working out the rows...</p>}
              {shownRows?.key === 'ticked' && <RowsView result={shownRows.result} />}
            </>
          )}

          {said.length > 0 && (
            <ul className="upd-said" role="alert">
              {said.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
          {/* Keyed by its id: a newer batch is a card of its own, so an unfolded list of changes does not stay open on it. */}
          {newest && <Batch key={newest.id} batch={newest} snapshots={snapshots} onUndo={canUndo?.id === newest.id ? undo : null} />}

          {(state.updates?.length ?? 0) > 1 && (
            <details className="upd-fold">
              <summary>History · {plural(state.updates!.length, 'batch', 'batches')}</summary>
              <div className="upd-history">
                {state.updates!.slice(1).map((batch) => <Batch key={batch.id} batch={batch} snapshots={snapshots} onUndo={null} />)}
              </div>
            </details>
          )}
          {!waiting && plan.settled > 0 && <p className="hint">{plural(plan.settled, 'change')} of the reading {plan.settled === 1 ? 'is' : 'are'} in your project already.</p>}
          {!waiting && plan.info.length > 0 && (
            <details className="upd-fold">
              <summary>{plural(plan.info.length, 'change')} of the reading that an update does not apply</summary>
              <ul className="upd-info">
                {plan.info.map((info) => <li key={`${info.kind}:${info.text}`}>{info.text} <span className="muted">{info.why}</span></li>)}
              </ul>
            </details>
          )}
        </>
      )}

      <details className="upd-fold">
        <summary>What an update does not cover</summary>
        <ul className="upd-info">
          {NOT_READ_YET.map((kind) => <li key={kind.title}>{kind.title}: <span className="muted">{kind.why}.</span></li>)}
          <li>Clubs between a league you imported and a league of the game: <span className="muted">an update moves a club only between two leagues that are both imported. A club that comes from or goes to another league is listed as new or as gone.</span></li>
          <li>The league badge on a kit&apos;s sleeve: <span className="muted">it is left as it is when a club changes league.</span></li>
        </ul>
      </details>
    </section>
  );
}
