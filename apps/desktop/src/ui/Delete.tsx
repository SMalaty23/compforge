/**
 * Deleting a stock competition, and building a design in its place (Samer, 9 Dec 2026: "make it so
 * we can delete pre existing comps and rebuild them with other stuff, or just delete them").
 *
 * Samer's: that a stock competition can be deleted, or rebuilt with a design; that the rows of
 * other competitions that name it go with it, shown first, and the validator holds the export where
 * that leaves a place empty; that a league's clubs stay in their league; that a design in its place
 * has its asset id and takes over its last season. Claude's: where the buttons are, the panels,
 * which rows are offered to be pointed at the new one first, what Undo does with a design in its
 * place, and the words.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { Model } from '@compforge/engine';
import { FORMATS } from '../model/builder.ts';
import type { Ctx } from '../model/context.ts';
import {
  deletionChecks, deletionPanel, effectWords, isStockCompetition, linesWords, linkLine,
  type DeletionChecks, type DeletionPanel, type LinkLine,
} from '../model/delete.ts';
import { plural } from '../model/format.ts';
import { FIRST_ASSET_ID, FIRST_PRESEASON_CODE, freeNumber } from '../project/defaults.ts';
import {
  pointLines, replacementKinds, replaceWith, restoreDeleted, targetOf, togglePointed, wholeLinks,
  type PointLine, type PointState, type ReplaceTarget,
} from '../project/delete.ts';
import { deletionOf, readsOf, replacementOf, simplificationOf, withDeleted, type DesignKind, type ProjectState } from '../project/design.ts';
import type { BuiltDeletion, Working } from '../project/working.ts';
import { builderHref, competitionHref } from '../router.ts';

/** The project, as deleting needs it: to record a deletion, to take one off, and to open a new design in the Builder. */
export interface DeleteProject {
  state: ProjectState;
  working: Working;
  onChange: (next: ProjectState, open?: string | null) => void;
}

const now = (): string => new Date().toISOString();

const kindLabel = (kind: DesignKind): string => FORMATS.find((f) => f.kind === kind)?.label ?? kind;

/** The format a new design in a stock competition's place starts as: the one closest to what it is. */
function firstKind(level: number, compType: string): DesignKind {
  const kinds = replacementKinds(level);
  const wanted: DesignKind = compType === 'LEAGUE' ? 'league' : compType === 'CUP' ? 'cup' : compType === 'SUPERCUP' ? 'superCup' : compType === 'PLAYOFF' ? 'playoff' : 'blocks';
  return kinds.includes(wanted) ? wanted : kinds[0]!;
}

function Reader({ line }: { line: Pick<LinkLine, 'reader' | 'readerPath'> }): ReactNode {
  return line.readerPath === null ? <b>{line.reader}</b> : <a className="dlt-reader" href={competitionHref(line.readerPath)}>{line.reader}</a>;
}

/** The format a design in a deleted competition's place is built as, with the formats it can be. */
function KindChoice({ level, kind, onKind }: { level: number; kind: DesignKind; onKind: (kind: DesignKind) => void }): ReactNode {
  return (
    <label className="dlt-kind">
      <span>Build in its place</span>
      <select value={kind} onChange={(e) => onKind(e.currentTarget.value as DesignKind)}>
        {replacementKinds(level).map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
      </select>
    </label>
  );
}

type ChecksState = { step: 'running' } | { step: 'done'; checks: DeletionChecks | null } | { step: 'failed'; message: string };

/** "2 problems and 1 warning", or "nothing". */
function countWords(counts: { problems: number; warnings: number }): string {
  const parts = [counts.problems > 0 && plural(counts.problems, 'problem'), counts.warnings > 0 && plural(counts.warnings, 'warning')].filter((p): p is string => typeof p === 'string');
  return parts.length === 0 ? 'nothing to fix' : parts.join(' and ');
}

function validatorWords(counts: { errors: number; warnings: number }): string {
  if (counts.errors === 0 && counts.warnings === 0) return 'no error and no warning';
  return [counts.errors > 0 && plural(counts.errors, 'error'), counts.warnings > 0 && plural(counts.warnings, 'warning')].filter(Boolean).join(' and ');
}

/** What the validator and the dry run say with and without it. */
function Checks({ state, replacing }: { state: ChecksState; replacing: boolean }): ReactNode {
  if (state.step === 'running') return <p className="muted" role="status">Validating and playing two seasons without it...</p>;
  if (state.step === 'failed') return <p className="dlt-warn">The checks could not be made ({state.message}).</p>;
  const { checks } = state;
  if (!checks) return null;
  const { validator, dryRun } = checks;
  const worse = validator.after.errors > validator.before.errors;
  return (
    <>
      <ul className="simp-checks dlt-checks">
        <li className={validator.added.length > 0 ? 'is-failed' : 'is-ok'}>
          <span className="simp-check-mark" aria-hidden="true">{validator.added.length > 0 ? '✗' : '✓'}</span>
          <span>
            <b>Validator.</b> Now {validatorWords(validator.before)}; without it {validatorWords(validator.after)}.
            {validator.added.map((issue, i) => <span key={i} className="simp-check-diff">{issue.sev === 'error' ? 'Error' : 'Warning'}: {issue.msg}</span>)}
          </span>
        </li>
        <li className={dryRun.added.length > 0 ? 'is-failed' : 'is-ok'}>
          <span className="simp-check-mark" aria-hidden="true">{dryRun.added.length > 0 ? '✗' : '✓'}</span>
          <span>
            <b>Dry run of two seasons.</b> Now {countWords(dryRun.before)}; without it {countWords(dryRun.after)}.
            {dryRun.added.slice(0, 6).map((line, i) => <span key={i} className="simp-check-diff">{line.text}</span>)}
            {dryRun.added.length > 6 && <span className="simp-check-diff">And {dryRun.added.length - 6} more.</span>}
          </span>
        </li>
      </ul>
      {worse && (
        <p className="dlt-warn">
          An error holds the export until it is put right: {replacing ? 'the new one in its place can bring back what is missing, once the rows are pointed at it' : 'a design in its place, or Undo'}.
          The dry run only warns: it is approximate and not FC&apos;s engine.
        </p>
      )}
    </>
  );
}

/** What deleting a stock competition takes with it, and the button that does it; or the same for building a design in its place. */
export function DeletionPanelView({ ctx, panel, mode, project, onClose }: {
  ctx: Ctx; panel: DeletionPanel; mode: 'delete' | 'replace'; project: DeleteProject; onClose: () => void;
}): ReactNode {
  const [checks, setChecks] = useState<ChecksState>({ step: 'running' });
  const [kind, setKind] = useState<DesignKind>(() => firstKind(panel.level, panel.compType));
  const [ticks, setTicks] = useState<ReadonlySet<string>>(() => new Set(panel.links.filter((l) => l.whole).map((l) => l.key)));
  const { state, working } = project;
  useEffect(() => {
    setChecks({ step: 'running' });
    // After the panel is on screen, so the click that opened it is answered at once.
    const timer = window.setTimeout(() => {
      try {
        setChecks({ step: 'done', checks: deletionChecks(ctx, panel.path, working) });
      } catch (e) {
        setChecks({ step: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [ctx, panel.path, working]);

  const { effect } = panel;
  const readers = state.designs.filter((d) => readsOf(d).some((r) => r === panel.path || r.startsWith(`${panel.path}/`)));
  const simplified = simplificationOf(state, panel.path) !== undefined;
  const noted = { at: now(), objects: effect.objects.length, lines: effect.own, rows: effect.links.length };
  const replacing = mode === 'replace';
  const toggle = (key: string): void => {
    const next = new Set(ticks);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setTicks(next);
  };
  const confirm = (): void => {
    if (!replacing) {
      onClose();
      project.onChange(withDeleted(state, { competition: panel.path, name: panel.name }, noted));
      return;
    }
    const target: ReplaceTarget = { path: panel.path, parent: panel.parent, level: panel.level, number: panel.number, name: panel.name, lastSeason: panel.lastSeason };
    const pointed = panel.links.filter((l) => ticks.has(l.key)).map((l) => l.row);
    const made = replaceWith(ctx, state, target, kind, pointed, noted);
    onClose();
    project.onChange(made.state, made.design);
  };
  const kept = panel.lastSeason.filter((team) => team > 0).length;

  return (
    <div className="simp-panel dlt-panel" role="region" aria-label={`${replacing ? 'Replace' : 'Delete'} ${panel.name}: what goes with it`}>
      <h3>What goes</h3>
      <p className="simp-effect">
        {panel.name}: {effectWords(effect)} ({panel.files}), and {plural(effect.links.length, 'row')} of other competitions.
      </p>

      <h3>Rows of other competitions that name it</h3>
      {panel.links.length === 0 ? <p className="muted">No row of another competition names it.</p> : (
        <>
          <p className="dlt-lead">
            {replacing
              ? `${panel.links.length === 1 ? 'This row goes' : `These ${panel.links.length} go`} with it, unless ${panel.links.length === 1 ? 'it is' : 'they are'} pointed at the new one. The ticked ones are, once it is built; the rest can be pointed there from the Builder.`
              : `${panel.links.length === 1 ? 'This row goes' : `These ${panel.links.length} go`} with it.`}
          </p>
          <ul className="dlt-links">
            {panel.links.map((line) => (
              <li key={line.key}>
                {replacing && (
                  <input type="checkbox" checked={ticks.has(line.key)} onChange={() => toggle(line.key)} aria-label={`Point it at the new one: ${line.reader} ${line.text}`} />
                )}
                <span><Reader line={line} /> {line.text} <span className="dlt-where">{line.where}</span></span>
              </li>
            ))}
          </ul>
        </>
      )}

      {panel.league && (
        <>
          <h3>Its league stays</h3>
          <p className="dlt-lead">
            {panel.league.name} (league {panel.league.id}) keeps its {plural(panel.league.clubs, 'club')} in leagueteamlinks.txt, and the rows that name the league by its id
            stay. {replacing ? 'The new one has its id, so they name the new one.' : 'Until a competition is played in it again, those clubs have no league games.'}
          </p>
          {panel.league.mentions.length > 0 && (
            <ul className="dlt-links is-plain">
              {panel.league.mentions.map((line, i) => <li key={i}><span><Reader line={line} /> {line.text}</span></li>)}
            </ul>
          )}
        </>
      )}

      {readers.length > 0 && (
        <p className={replacing ? 'dlt-lead' : 'dlt-warn'}>
          {readers.length === 1 ? `Your competition "${readers[0]!.name}" reads it` : `${readers.length} of your competitions read it`}:{' '}
          {replacing ? 'they read the new one in its place.' : `${readers.length === 1 ? 'it cannot' : 'they cannot'} be built without it.`}
        </p>
      )}
      {simplified && <p className="dlt-lead">Its simplification goes with it.</p>}

      <h3>What the checks say {replacing ? 'until the new one is built' : 'without it'}</h3>
      <Checks state={checks} replacing={replacing} />

      <div className="simp-actions">
        {replacing && <KindChoice level={panel.level} kind={kind} onKind={setKind} />}
        <button type="button" className="simp-take" onClick={confirm}>{replacing ? 'Delete it and build the new one' : 'Delete it'}</button>
        <button type="button" className="simp-leave" onClick={onClose}>Leave it</button>
        <span className="simp-actions-note">
          {replacing
            ? `The new one has its asset id (${panel.number}) and sits where it sat, so the game's name for it and every row that names it by its id keep working.${kept > 0 ? ` It starts with its last season (${plural(kept, 'club')}).` : ''} It opens in the Builder.`
            : 'The stock files are never changed: it is left out of what an export writes, and Undo puts it back.'}
        </span>
      </div>
    </div>
  );
}

/**
 * On the Competition screen of a stock competition: "Delete..." and "Replace with a design...",
 * each with what goes before anything is done. On a competition a design builds in a deleted one's
 * place: that it does, with Undo. Nothing otherwise.
 */
export function DeleteBox({ ctx, path, project }: { ctx: Ctx; path: string; project: DeleteProject }): ReactNode {
  // The panel, and the model it was made for: any change to the project makes it stale.
  const [open, setOpen] = useState<{ model: Model; path: string; mode: 'delete' | 'replace'; panel: DeletionPanel } | null>(null);
  const { state, working } = project;
  const deletion = deletionOf(state, path);
  if (deletion) {
    const taking = replacementOf(state, path);
    if (!taking) return null;
    const built = working.deleted.find((d) => d.competition === path);
    const number = freeNumber(ctx, state, taking.design.kind === 'preseason' ? FIRST_PRESEASON_CODE : FIRST_ASSET_ID);
    return (
      <section className="simp dlt" aria-label="Takes the place of a stock competition">
        <p className={`simp-line ${built?.error ? 'is-stale' : 'is-made'}`}>
          <span className={`issue-sev ${built?.error ? 'sev-warn' : 'sev-info'}`}>Replaced</span>
          <span>
            Built from your design in the place of the stock {deletion.name}, which this project deletes. It has its asset id and sits where it sat
            {built && built.pointed.length > 0 ? `; ${plural(built.pointed.length, 'row')} of other competitions ${built.pointed.length === 1 ? 'names' : 'name'} it` : ''}.
            {built?.error ? ` ${built.error[0]!.toUpperCase()}${built.error.slice(1)}: open it in the Builder.` : ''} Undo puts the stock one back, and your design stays as a competition of
            its own with asset id {number}.
          </span>
          <a className="simp-btn" href={builderHref(taking.design.id)}>Open it in the Builder</a>
          <button type="button" className="simp-btn" onClick={() => project.onChange(restoreDeleted(ctx, state, path, now()))}>Undo</button>
        </p>
      </section>
    );
  }
  if (!isStockCompetition(ctx, working, path)) return null;
  const shown = open !== null && open.model === ctx.model && open.path === path ? open : null;
  const show = (mode: 'delete' | 'replace'): void => {
    const panel = deletionPanel(ctx, path);
    if (panel) setOpen({ model: ctx.model, path, mode, panel });
  };
  return (
    <section className="simp dlt" aria-label="Delete or replace this stock competition">
      {shown === null ? (
        <p className="dlt-bar">
          <span className="muted">Comes with the game.</span>
          <button type="button" className="simp-btn" onClick={() => show('delete')}>Delete...</button>
          <button type="button" className="simp-btn" onClick={() => show('replace')}>Replace with a design...</button>
        </p>
      ) : (
        <DeletionPanelView key={`${shown.mode}:${path}`} ctx={ctx} panel={shown.panel} mode={shown.mode} project={project} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}

/**
 * The Competition screen of a stock competition this project deletes, with nothing in its place:
 * what went, Undo, and a design to build in its place. Null for any other address.
 */
export function DeletedPage({ ctx, path, project }: { ctx: Ctx; path: string; project: DeleteProject }): ReactNode {
  const { state, working } = project;
  const deletion = deletionOf(state, path);
  const built = working.deleted.find((d) => d.competition === path);
  const [kind, setKind] = useState<DesignKind | null>(null);
  if (!deletion || replacementOf(state, path) !== null) return null;
  const target = built ? targetOf(built, deletion.name) : null;
  const chosen = kind ?? (target ? firstKind(target.level, built?.compType ?? '') : 'cup');
  const lines = (built?.effect?.links ?? []).map((link) => linkLine(ctx, link));
  return (
    <main className="comp-page">
      <header className="page-head comp-head">
        <h1>{deletion.name}</h1>
        <p className="page-sub">{path} · deleted in this project</p>
      </header>
      <section className="simp dlt" aria-label="Deleted">
        <p className={`simp-line ${built?.error ? 'is-stale' : 'is-made'}`}>
          <span className={`issue-sev ${built?.error ? 'sev-warn' : 'sev-info'}`}>Deleted</span>
          <span>
            {built?.effect
              ? <>{effectWords(built.effect)} ({linesWords(built.effect.lines)}) are left out of what an export writes, and {plural(lines.length, 'row')} of other competitions with them. The stock files are as they were.</>
              : <>It cannot be taken out as the project has it: {built?.error ?? 'it was not found'}. Nothing is exported until the deletion is taken off.</>}
          </span>
          <button type="button" className="simp-btn" onClick={() => project.onChange(restoreDeleted(ctx, state, path, now()))}>Undo</button>
        </p>
        {lines.length > 0 && (
          <>
            <p className="dlt-lead">The rows of other competitions that named it, and went with it:</p>
            <ul className="dlt-links is-plain">
              {lines.map((line) => <li key={line.key}><span><Reader line={line} /> {line.text}</span></li>)}
            </ul>
          </>
        )}
        {target && (
          <div className="simp-actions">
            <KindChoice level={target.level} kind={chosen} onKind={setKind} />
            <button
              type="button" className="simp-take"
              onClick={() => {
                const made = replaceWith(ctx, state, target, chosen, wholeLinks(built?.effect?.links ?? []), { at: now(), objects: 0, lines: 0, rows: 0 });
                project.onChange(made.state, made.design);
              }}
            >
              Build a design in its place
            </button>
            <span className="simp-actions-note">
              It has the asset id {target.number} and goes where {deletion.name} was, with its last season. The rows of other competitions that named the competition itself are
              pointed at it; the others can be pointed there from the Builder.
            </span>
          </div>
        )}
      </section>
    </main>
  );
}

const STATE_WORDS: Readonly<Record<PointState, string>> = {
  pointed: 'names this one',
  already: 'this one writes the same row itself',
  failed: 'cannot be pointed here any more',
  can: 'goes with the old one, unless it is pointed here',
  cannot: 'goes with the old one',
  goes: 'goes with it',
};

/**
 * In the Builder, on a design that takes the place of a deleted stock competition: that it does,
 * and every row of another competition that named the old one, with where it stands and the
 * button that points it here or lets it go. "Offer to point those rows at the new one" is the task
 * Samer gave; the list and the buttons are Claude's.
 */
export function ReplacesBox({ ctx, state, working, design, onChange }: {
  ctx: Ctx; state: ProjectState; working: Working; design: string; onChange: (next: ProjectState) => void;
}): ReactNode {
  const takes = (state.deleted ?? []).filter((d) => replacementOf(state, d.competition)?.design.id === design);
  if (takes.length === 0) return null;
  return (
    <>
      {takes.map((deletion) => {
        const built: BuiltDeletion | undefined = working.deleted.find((d) => d.competition === deletion.competition && d.replacedBy === design);
        const lines: PointLine[] = built ? pointLines(ctx, built) : [];
        const can = lines.filter((l) => l.state === 'can');
        const path = deletion.competition;
        return (
          <fieldset key={path} className="bgroup dlt-replaces">
            <legend>Takes the place of {deletion.name}</legend>
            <p className="bnote">
              {deletion.name} comes with the game, and this project deletes it. This competition has its asset id and sits where it sat, so the game&apos;s name for it and the
              rows that name it by its id keep working. Change the asset id or where it goes, and it is a competition of its own: {deletion.name} then stays deleted.
            </p>
            {!built ? <p className="bnote">Once this design is built, the rows of other competitions that named {deletion.name} are listed here.</p> : lines.length === 0 ? (
              <p className="bnote">No row of another competition named {deletion.name}.</p>
            ) : (
              <ul className="dlt-points">
                {lines.map((line) => {
                  const words = linkLine(ctx, line.link);
                  return (
                    <li key={words.key} className={`dlt-point is-${line.state}`}>
                      <span><Reader line={words} /> {words.text}</span>
                      <span className="dlt-state">
                        {STATE_WORDS[line.state]}{line.why ? `: ${line.why}` : ''}.
                        {line.state === 'can' && line.link.names !== '' && ` This one has a ${line.link.names} too: pointed here, the row names that, whatever it is for in this competition.`}
                      </span>
                      {line.state === 'can' && <button type="button" className="simp-btn" onClick={() => onChange(togglePointed(state, path, line.link.path, true))}>Point it here</button>}
                      {(line.state === 'pointed' || line.state === 'failed') && (
                        <button type="button" className="simp-btn" onClick={() => onChange(togglePointed(state, path, line.link.path, false))}>{line.state === 'failed' ? 'Take it off' : 'Let it go'}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {can.length > 1 && (
              <button
                type="button" className="simp-btn"
                onClick={() => onChange(can.reduce((s, line) => togglePointed(s, path, line.link.path, true), state))}
              >
                Point all {can.length} here
              </button>
            )}
            {built && built.missing.length > 0 && (
              <p className="dlt-warn">
                {plural(built.missing.length, 'row')} the project points here {built.missing.length === 1 ? 'is' : 'are'} not in the files any more:{' '}
                {built.missing.map((row) => row.cells.join(',')).join('; ')}.{' '}
                <button type="button" className="simp-btn" onClick={() => onChange(built.missing.reduce((s, row) => togglePointed(s, path, row, false), state))}>Take them off</button>
              </p>
            )}
            {built?.error && <p className="dlt-warn">{built.error[0]!.toUpperCase()}{built.error.slice(1)}. Nothing is exported until that is put right.</p>}
          </fieldset>
        );
      })}
    </>
  );
}

/** One deletion of the project, as the validator's panel lists it. */
export interface DeletedItem {
  path: string;
  name: string;
  /** What went, or what is in its place, in a sentence. */
  text: string;
  error: string | null;
}

/** What the validator's panel lists about deletions: one line each, with Undo. */
export interface DeletionsUi {
  items: DeletedItem[];
  onUndo?: ((path: string) => void) | undefined;
}

/** The deletions of a project, as the validator's panel lists them. */
export function deletedItems(state: ProjectState, working: Working): DeletedItem[] {
  return (state.deleted ?? []).map((deletion) => {
    const built = working.deleted.find((d) => d.competition === deletion.competition);
    const taking = replacementOf(state, deletion.competition);
    const effect = built?.effect ?? null;
    const went = effect ? `${effectWords(effect)} left out${effect.links.length > 0 ? `, and ${plural(effect.links.length, 'row')} of other competitions` : ''}` : '';
    const text = taking ? `replaced by your design "${taking.design.name || 'No name yet'}"${went === '' ? '' : `: ${went}`}.` : `${went === '' ? 'deleted' : went}.`;
    return { path: deletion.competition, name: deletion.name, text, error: built?.error ?? null };
  });
}

/** The deletions in the validator's panel, each a link to its competition, with Undo. */
export function DeletedList({ ui, onPick }: { ui: DeletionsUi; onPick?: (() => void) | undefined }): ReactNode {
  if (ui.items.length === 0) return null;
  return (
    <div className="simp-list dlt-list">
      <div className="issues-head simp-list-head"><b>Deleted</b><span>stock competitions this project takes out</span></div>
      <ul className="issues">
        {ui.items.map((item) => (
          <li key={item.path} className="simp-list-made">
            <a className="issue is-link" href={competitionHref(item.path)} onClick={onPick}>
              <span className={`issue-sev ${item.error === null ? 'sev-info' : 'sev-warn'}`}>{item.error === null ? 'Deleted' : 'Not as set'}</span>
              <span className="issue-msg">{item.name}: {item.error === null ? item.text : `${item.error}.`}</span>
            </a>
            {ui.onUndo && <button type="button" className="simp-btn" onClick={() => ui.onUndo?.(item.path)}>Undo</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
