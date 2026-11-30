/**
 * Simulate season screen (CLAUDE.md section 7.4): a dry run of two seasons, week by week.
 * A stepper and a timeline with the cup rounds marked, small panels of the country that is
 * open, and the list of what the dry run caught. Everything on it is a link, so a week of a
 * run is an address like any other.
 *
 * The run is approximate and is not FC's engine. The screen says so at the top, and at the
 * bottom it lists how the simulator reads the files.
 */
import type { ReactNode } from 'react';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import {
  simulateView, type Check, type LeftOut, type Panel, type PanelLine, type SimulateVM, type StandIn,
} from '../model/simulate.ts';
import { competitionHref, simulateHref, type SimulateRoute } from '../router.ts';
import { Dotted } from './bits.tsx';

type Settings = Omit<SimulateRoute, 'screen'>;

/** A button that is a link, or the same thing switched off when there is nowhere to go. */
function Step({ href, className, label, children }: { href: string | null; className: string; label?: string; children: ReactNode }): ReactNode {
  if (href === null) return <span className={`${className} is-off`} aria-disabled="true" aria-label={label}>{children}</span>;
  return <a className={className} href={href} aria-label={label}>{children}</a>;
}

function Stepper({ vm, settings }: { vm: SimulateVM; settings: Settings }): ReactNode {
  const to = (week: number | null): string => simulateHref({ ...settings, week });
  const { week } = vm;
  const last = week.count - 1;
  return (
    <section className="sim-stepper" aria-label="Week of the season">
      <div className="sim-controls">
        <Step href={week.count === 0 || week.atStart ? null : to(week.index - 1)} className="sim-btn sim-btn-icon" label="Back one week">&lsaquo;</Step>
        {week.atEnd
          ? <Step href={week.count < 2 ? null : to(0)} className="sim-btn sim-btn-main">Replay from week 1</Step>
          : <Step href={to(week.index + 1 === last ? null : week.index + 1)} className="sim-btn sim-btn-main">Play next week &rsaquo;</Step>}
        <Step href={week.atEnd ? null : to(null)} className="sim-btn">Sim to end of season</Step>
        <div className="sim-date">{week.label}</div>
        {week.count > 0 && <div className="muted">Week {week.index + 1} of {week.count} &middot; {week.games === 0 ? 'no games' : plural(week.games, 'game')}</div>}
      </div>
      {week.count > 0 && (
        <>
          <div className="sim-months" aria-hidden="true">
            {vm.months.map((month) => <span key={`${month.label}-${month.left}`} style={{ left: `${month.left}%` }}>{month.label}</span>)}
          </div>
          <div className="sim-track">
            <div className="sim-track-line" />
            <div className="sim-track-done" style={{ width: `${vm.progress}%` }} />
            {vm.marks.map((mark, i) => (
              <a key={i} className={`sim-mark sim-mark-${mark.tone}`} style={{ left: `${mark.left}%` }} href={to(mark.week === last ? null : mark.week)} title={mark.title} aria-label={mark.title} />
            ))}
          </div>
          <div className="legend sim-legend">
            <span className="legend-item"><span className="sim-key sim-mark-cup" /> Cup rounds</span>
            <span className="legend-item"><span className="sim-key sim-mark-final" /> Finals and play-offs</span>
            {vm.scope && <span>of {vm.scope.name}. A mark is a link to its week.</span>}
          </div>
        </>
      )}
    </section>
  );
}

function Line({ line }: { line: PanelLine }): ReactNode {
  return (
    <div className="sim-line" title={line.title ?? undefined}>
      <span className="sim-line-lead">{line.lead}</span>
      <span className="sim-line-text">{line.text}</span>
      <span className={`sim-line-value sim-tone-${line.tone}`}>{line.value}</span>
    </div>
  );
}

function PanelCard({ panel }: { panel: Panel }): ReactNode {
  const body = (
    <>
      <div className="sim-panel-head">
        <b>{panel.title}</b>
        <span>{panel.status}</span>
      </div>
      {panel.lines.length > 0 && <div className="sim-lines">{panel.lines.map((line, i) => <Line key={i} line={line} />)}</div>}
      {panel.empty !== null && <p className="sim-panel-empty">{panel.empty}</p>}
    </>
  );
  return panel.path === null
    ? <div className="sim-panel">{body}</div>
    : <a className="sim-panel is-link" href={competitionHref(panel.path)}>{body}</a>;
}

const CHECK_SIGN: Readonly<Record<Check['state'], string>> = { ok: '✓', warn: '!', bad: '✕', note: 'i' };
const CHECK_WORD: Readonly<Record<Check['state'], string>> = { ok: 'Passed', warn: 'Warning', bad: 'Problem', note: 'Note' };

function CheckCard({ check }: { check: Check }): ReactNode {
  return (
    <li className={`sim-check is-${check.state}`}>
      <span className="sim-check-sign" role="img" aria-label={CHECK_WORD[check.state]}>{CHECK_SIGN[check.state]}</span>
      <span className="sim-check-text">{check.text}</span>
      {check.path !== null && <a className="sim-check-open" href={competitionHref(check.path, 'structure')}>Open</a>}
    </li>
  );
}

function StandInCard({ standIn, settings }: { standIn: StandIn; settings: Settings }): ReactNode {
  const href = simulateHref({ ...settings, [standIn.key]: !standIn.on });
  const effect = standIn.on
    ? standIn.used === 0 ? 'On. It was not needed this season.' : `On. Used ${standIn.used === 1 ? 'once' : `${standIn.used} times`} this season.`
    : standIn.waiting === 0 ? 'Off. Nothing waits for it this season.' : `Off. ${plural(standIn.waiting, 'competition')} ${standIn.waiting === 1 ? 'waits' : 'wait'} for it.`;
  return (
    <div className={`sim-standin${standIn.on ? ' is-on' : ''}`}>
      <div className="sim-standin-head">
        <b>{standIn.title}</b>
        <a className="sim-btn sim-btn-small" href={href} role="switch" aria-checked={standIn.on}>{standIn.on ? 'Switch off' : 'Use it'}</a>
      </div>
      <p>{standIn.detail}</p>
      <p className="sim-standin-effect">{effect}</p>
    </div>
  );
}

function LeftOutGroup({ group }: { group: LeftOut }): ReactNode {
  return (
    <details className="sim-left">
      <summary>
        <span className="sim-left-count">{group.comps.length}</span>
        <span>{group.title}</span>
      </summary>
      <ul>
        {group.comps.map((comp) => (
          <li key={comp.path}>
            <a href={competitionHref(comp.path)}>{comp.name}</a>
            {comp.reason !== '' && <span className="muted"> {comp.reason}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function SimulateScreen({ ctx, route, world }: { ctx: Ctx; route: SimulateRoute; world: string | null }): ReactNode {
  const { screen: _screen, ...settings } = route;
  const vm = simulateView(ctx, settings, world);
  // A competition that is simply not due this year is listed with the rest, but it was not left out.
  const leftOut = vm.leftOut.filter((g) => g.why !== 'not-due').reduce((n, g) => n + g.comps.length, 0);
  const problems = vm.checks.filter((c) => c.state === 'bad').length;
  const warnings = vm.checks.filter((c) => c.state === 'warn').length;
  return (
    <main className="simulate">
      <div className="page-head">
        <h1>Season {vm.season.label} dry run</h1>
        <div className="page-sub">Fake results, real rules: every competition played out before you launch FC</div>
      </div>
      <p className="sim-approx">
        <span className="chip chip-coral">Approximate</span> This is not FC&apos;s match engine. It checks how a season hangs together, not who wins. Nothing here touches the game.
      </p>

      <div className="sim-bar">
        <nav className="sim-seasons" aria-label="Season">
          {vm.seasons.map((season) => (
            <a key={season.index} href={simulateHref({ ...settings, season: season.index, week: null })} className={season.index === vm.season.index ? 'is-on' : ''} aria-current={season.index === vm.season.index ? 'true' : undefined}>
              {season.label}
            </a>
          ))}
        </nav>
        <span className="sim-totals"><Dotted parts={vm.totals} /></span>
        <span className="sim-run">
          Run {vm.seed} <a className="sim-btn sim-btn-small" href={simulateHref({ ...settings, seed: vm.seed + 1, week: null })} title="The same seasons with other results and other draws">Another run</a>
        </span>
      </div>

      <Stepper vm={vm} settings={settings} />

      {vm.scopes.length > 0 && (
        <label className="sim-scope">
          <span>Showing</span>
          <select value={vm.scope?.key ?? ''} onChange={(e) => { window.location.hash = simulateHref({ ...settings, scope: e.currentTarget.value }); }}>
            {[...new Set(vm.scopes.map((s) => s.group))].map((group) => (
              <optgroup key={group} label={group}>
                {vm.scopes.filter((s) => s.group === group).map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
              </optgroup>
            ))}
          </select>
          <span className="muted">at the end of this week</span>
        </label>
      )}
      <div className="sim-panels">
        {vm.panels.map((panel) => <PanelCard key={panel.key} panel={panel} />)}
      </div>

      <section className="sim-section" aria-labelledby="sim-caught">
        <h2 id="sim-caught" className="section-title">What the dry run caught</h2>
        <p className="hint">
          Both seasons, every country.{' '}
          {problems === 0 && warnings === 0 ? 'Nothing to fix.' : `${[problems > 0 && plural(problems, 'problem'), warnings > 0 && plural(warnings, 'warning')].filter((p) => typeof p === 'string').join(' and ')}.`}
        </p>
        <ul className="sim-checks">{vm.checks.map((check, i) => <CheckCard key={i} check={check} />)}</ul>
      </section>

      <section className="sim-section" aria-labelledby="sim-left">
        <h2 id="sim-left" className="section-title">Left out of {vm.season.label}: {plural(leftOut, 'competition')}</h2>
        <p className="hint">
          The simulator makes up no rule of the game. Where one is not known, the competition is left out and the reason is given here.
          Two of the reasons have a stand-in you can switch on; whatever it does is listed every time.
        </p>
        <div className="sim-standins">{vm.standIns.map((standIn) => <StandInCard key={standIn.key} standIn={standIn} settings={settings} />)}</div>
        {vm.standInUses.length > 0 && (
          <details className="sim-left">
            <summary><span className="sim-left-count">{vm.standInUses.length}</span><span>Stand-ins used this season</span></summary>
            <ul>{vm.standInUses.map((use, i) => <li key={i}>{use}</li>)}</ul>
          </details>
        )}
        {vm.leftOut.map((group) => <LeftOutGroup key={group.why} group={group} />)}
      </section>

      <details className="sim-notes">
        <summary>How this dry run reads the files</summary>
        <ul>{vm.notes.map((note) => <li key={note}>{note}</li>)}</ul>
      </details>
    </main>
  );
}
