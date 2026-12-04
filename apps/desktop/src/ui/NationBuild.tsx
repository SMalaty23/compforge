/**
 * Building a nation from the World screen (CLAUDE.md section 4.10). A nation is made like
 * an existing one: the form picks which, and shows the rows the engine will write before
 * anything is added to the project.
 */
import { useState, type ReactNode } from 'react';
import type { NationSpec } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import { nationBuildView, previewNation, type NationBuildVM } from '../model/nation-build.ts';
import { designsUnder, nationPath, nextNationId, removeNation, updateNation, type NationDesign, type ProjectState } from '../project/design.ts';
import type { Working } from '../project/working.ts';
import { builderHref, worldHref } from '../router.ts';
import { NumberField, SelectField, TextField } from './fields.tsx';

/**
 * Reading the tables a club has rows in (squads, players, kits, tactics: about 12 MB). They
 * are left on disk until a club is to be made (CLAUDE.md section 4B).
 */
export interface SquadsUi {
  step: 'idle' | 'loading' | 'ready' | 'failed';
  /** Why they could not be read, or null. */
  message: string | null;
  /** Read them. Asking twice reads them once. */
  onLoad: () => void;
}

/** What a screen needs to change the project and go somewhere afterwards. */
export interface ProjectHandle {
  state: ProjectState;
  working: Working;
  /** A new project state; `address` is where to go next (a `#/...` link). */
  onChange: (next: ProjectState, open?: string | null, address?: string) => void;
  /** Set where clubs can be made. */
  squads?: SquadsUi;
}

const SEASON_STARTS = [
  { value: '', label: 'As the country it is made like' },
  { value: 'JUL', label: 'In July (August to May)' },
  { value: 'JAN', label: 'In January (February to November)' },
] as const;

/** The fields of a nation, whether it is being added or is already in the project. */
function NationFields({ ctx, vm, confed, spec, without, onChange }: {
  ctx: Ctx; vm: Pick<NationBuildVM, 'like'>; confed: string; spec: NationSpec;
  /** Path of this nation when it is already in the model: the preview is made as if it were not. */
  without: string | null;
  onChange: (spec: NationSpec) => void;
}): ReactNode {
  const preview = previewNation(ctx, confed, spec, without);
  const set = (change: Partial<NationSpec>): void => {
    const next = { ...spec, ...change };
    // Left-out choices stay left out, so the project file holds only what was decided.
    if (next.seasonStart === undefined || next.seasonStart === '') delete next.seasonStart;
    if (next.weatherLike === undefined || next.weatherLike === next.like) delete next.weatherLike;
    if (next.sunsetShift === undefined || next.sunsetShift === 0) delete next.sunsetShift;
    onChange(next);
  };
  return (
    <>
      <div className="bgrid">
        <TextField
          label="Code" value={spec.code}
          hint="Four capital letters, its short name in compobj. Stock mostly uses the first four of the name: ENGL, SPAN, MEXI."
          onChange={(code) => set({ code: code.toUpperCase().slice(0, 4) })}
        />
        <SelectField label="Made like" value={spec.like} choices={vm.like} hint="Its rules are copied from this country." onChange={(like) => set({ like })} />
      </div>
      <div className="bgrid">
        <SelectField label="Season starts" value={spec.seasonStart ?? ''} choices={SEASON_STARTS} onChange={(seasonStart) => set({ seasonStart })} />
        <SelectField label="Weather like" value={spec.weatherLike ?? spec.like} choices={vm.like} hint="Its 12 months of weather are copied from this country." onChange={(weatherLike) => set({ weatherLike })} />
      </div>
      <NumberField
        label="Sunset later (+) or earlier (-), in minutes" value={spec.sunsetShift ?? 0}
        hint="Moves the two times at the end of each weather row. The times are written in UTC: Saudi Arabia's January sunset is 1415, which is 17:15 in Riyadh. A country to the west of the one it is made like needs later times."
        onChange={(sunsetShift) => set({ sunsetShift })}
      />
      {preview.error !== null ? (
        <p className="nbuild-error" role="alert">This cannot be added yet: {preview.error}.</p>
      ) : (
        <div className="nbuild-preview" aria-label="What is written">
          <b>Writes on export</b>
          <span>+1 compobj · +{preview.settings.length} settings · +{preview.weatherRows} weather</span>
          <ul>
            {preview.settings.map((row, i) => <li key={i}>{row}</li>)}
            <li>{plural(preview.weatherRows, 'month')} of weather{preview.januarySunset !== null ? `, January sunset and dark at ${preview.januarySunset}` : ''}</li>
          </ul>
        </div>
      )}
    </>
  );
}

/** For a nation that is only in the database: the form that adds it to the project. */
export function BuildNationPanel({ ctx, nationId, project }: { ctx: Ctx; nationId: number; project: ProjectHandle }): ReactNode {
  const vm = nationBuildView(ctx, nationId);
  const [spec, setSpec] = useState<NationSpec | null>(vm?.start ?? null);
  if (!vm || vm.confed === null || spec === null) {
    return (
      <p className="nbuild-note">
        {vm && vm.confed === null
          ? 'Compdata has no confederation object for this country, so there is nowhere to put it.'
          : 'There is no country in compdata to copy from.'}
      </p>
    );
  }
  const confed = vm.confed;
  const ready = previewNation(ctx, confed, spec).error === null;
  const add = (): void => {
    const nation: NationDesign = { id: nextNationId(project.state), confed, spec };
    project.onChange({ ...project.state, nations: [...(project.state.nations ?? []), nation] }, undefined, worldHref(nationPath(nation)));
  };
  return (
    <section className="nbuild" aria-label={`Build ${vm.name}`}>
      <h2>Build {vm.name}</h2>
      <p className="nbuild-note">
        A new country is made like an existing one: it gets the rows that country has in compobj, settings and weather, under {vm.confedCode}.
        Nothing is written until you export.
      </p>
      <NationFields ctx={ctx} vm={vm} confed={confed} spec={spec} without={null} onChange={setSpec} />
      <button type="button" className="nbuild-add" disabled={!ready} onClick={add}>Add {vm.name} to the project</button>
    </section>
  );
}

/** For a nation the project added: its choices, still editable, and the way on to the Builder. */
export function ProjectNationPanel({ ctx, nation, project }: { ctx: Ctx; nation: NationDesign; project: ProjectHandle }): ReactNode {
  const [armed, setArmed] = useState(false);
  const vm = nationBuildView(ctx, nation.spec.nationId);
  const under = designsUnder(project.state, nation);
  const built = project.working.nations.find((n) => n.id === nation.id);
  const change = (spec: NationSpec): void => {
    const next = updateNation(project.state, nation.id, (n) => ({ ...n, spec }));
    const moved = next.nations?.find((n) => n.id === nation.id);
    project.onChange(next, undefined, moved && nationPath(moved) !== nationPath(nation) ? worldHref(nationPath(moved)) : undefined);
  };
  return (
    <section className="nbuild" aria-label="Added in this project">
      <h2>Added in this project</h2>
      {built?.error != null && <p className="nbuild-error" role="alert">This country cannot be added yet: {built.error}.</p>}
      <p className="nbuild-note">
        {under.length === 0
          ? 'It has no competitions yet. '
          : `${plural(under.length, 'competition')} of yours ${under.length === 1 ? 'sits' : 'sit'} under it. `}
        <a href={builderHref()}>Open the Builder</a> to add one here.
      </p>
      {vm && (
        <details className="nbuild-details">
          <summary>How it is made: like {vm.like.find((l) => l.value === nation.spec.like)?.label ?? nation.spec.like}</summary>
          <NationFields ctx={ctx} vm={vm} confed={nation.confed} spec={nation.spec} without={built?.path ?? null} onChange={change} />
        </details>
      )}
      <button
        type="button" className={`bdelete${armed ? ' is-armed' : ''}`} disabled={under.length > 0}
        title={under.length > 0 ? 'Take its competitions out first' : undefined}
        onClick={() => (armed ? project.onChange(removeNation(project.state, nation.id), undefined, worldHref(`db:${nation.spec.nationId}`)) : setArmed(true))}
        onBlur={() => setArmed(false)}
      >
        {under.length > 0 ? 'Take its competitions out before removing it' : armed ? 'Click again to remove it' : 'Remove this country'}
      </button>
    </section>
  );
}
