/**
 * Bracket screen (CLAUDE.md section 7.3): the knockout rounds as a TV bracket, a strip of
 * every round with who joins at it, and draws marked as draws.
 *
 * On its own the bracket shows the structure: a club is named only where the files name it or
 * where it holds a league place today. A dry run can be drawn onto it (`?run=3`): then every
 * tie shows who the simulator drew into it and how it went, and "Redraw" is the next run. It
 * is the same run as on the Simulate season screen: approximate, and not FC's engine.
 */
import type { ReactNode } from 'react';
import { bracketView, roundTeams, type BracketRound, type BracketSide, type BracketTie, type BracketVM } from '../model/bracket.ts';
import { CARD, layoutBracket, type BracketLayout } from '../model/bracket-layout.ts';
import { bracketRun, type BracketRun, type RunSettings, type TieResult, type TieSideResult } from '../model/bracket-run.ts';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import { bracketHref, competitionHref, simulateHref, worldHref } from '../router.ts';
import { Dotted, JobChips, KitBadge } from './bits.tsx';

/** The full story of a side: the club and where it comes from. Used for tooltips and screen readers. */
function sideFull(side: BracketSide): string {
  if (side.club && side.source) return `${side.club.name} (${side.source}${side.provisional ? ', holds the place today' : ''})`;
  if (side.club) return side.club.name;
  return side.source ?? 'Open slot';
}

function sideTip(side: BracketSide): string {
  return side.note === null ? sideFull(side) : `${sideFull(side)}. ${side.note}`;
}

function Side({ side }: { side: BracketSide }): ReactNode {
  const drawn = side.from.kind === 'pot' && side.from.drawn;
  return (
    <div className={`btie-side${side.club ? '' : ' is-source'}${side.provisional ? ' is-provisional' : ''}`} title={sideTip(side)}>
      {drawn ? <span className="btie-draw" aria-hidden="true">?</span> : <KitBadge club={side.club} />}
      <span className="btie-name">{side.short}</span>
    </div>
  );
}

/** "2", or "1 (4)" when the tie went to penalties: goals over the tie, then kicks scored. */
const scoreOf = (side: TieSideResult): string => (side.pens === null ? String(side.goals) : `${side.goals} (${side.pens})`);

/** A side of a tie as a dry run had it: the club that was there, and its goals. */
function PlayedSide({ side, detail }: { side: TieSideResult; detail: string }): ReactNode {
  return (
    <div className={`btie-side is-played${side.winner ? ' is-winner' : ''}`} title={detail}>
      <KitBadge club={side.club} />
      <span className="btie-name">{side.club.name}</span>
      <span className="btie-score">{scoreOf(side)}</span>
    </div>
  );
}

function TieBox({ tie, result, x, y }: { tie: BracketTie; result: TieResult | undefined; x: number; y: number }): ReactNode {
  const label = result
    ? `${tie.label}: ${result.sides.map((s) => `${s.club.name} ${scoreOf(s)}`).join(', ')}. ${result.sides.find((s) => s.winner)?.club.name ?? 'Nobody'} go through`
    : `${tie.label}: ${tie.sides.map(sideFull).join(' v ')}${tie.winnerGets === '' ? '' : `. Winner: ${tie.winnerGets}`}`;
  return (
    <div className="btie" role="group" aria-label={label} style={{ left: x, top: y, width: CARD.width, height: CARD.height }}>
      {result
        ? result.sides.map((side, i) => <PlayedSide key={i} side={side} detail={result.detail} />)
        : tie.sides.map((side, i) => <Side key={i} side={side} />)}
    </div>
  );
}

function Canvas({ vm, layout, run }: { vm: BracketVM; layout: BracketLayout; run: BracketRun | null }): ReactNode {
  const ties = new Map(vm.rounds.flatMap((r) => r.ties.map((t) => [t.id, t] as const)));
  return (
    <div className="bracket-scroll">
      <div className={`bracket is-${layout.mode}`} style={{ width: layout.width, height: layout.height }}>
        <svg className="bracket-lines" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.links.map((link) => (
            <path key={`${link.from}-${link.to}-${link.kind}`} d={link.path} className={link.kind === 'loser' ? 'bline is-loser' : 'bline'} />
          ))}
        </svg>
        {layout.heads.map((head, i) => {
          const round = vm.rounds[head.round]!;
          return (
            <div key={i} className="bracket-head" style={{ left: head.x, top: head.y, width: CARD.width }} title={round.name}>
              <span className="bracket-head-name">{round.name}</span>
              {round.legs === 2 && <span className="bracket-legs">2 legs</span>}
            </div>
          );
        })}
        {layout.markers.map((marker, i) => (
          <span key={i} className="bracket-marker" style={{ left: marker.x, top: marker.y }}>{marker.label}</span>
        ))}
        {layout.boxes.map((box) => <TieBox key={box.tie} tie={ties.get(box.tie)!} result={run?.ties.get(box.tie)} x={box.x} y={box.y} />)}
      </div>
    </div>
  );
}

function RoundCard({ round, href, state, run }: { round: BracketRound; href: string; state: 'before' | 'start' | 'shown'; run: BracketRun | null }): ReactNode {
  // Out without losing a tie: the places nothing reads. A dry run puts the clubs' names to them.
  const out = round.out.map((o) => {
    const clubs = run?.out.get(o.pot) ?? [];
    return clubs.length === 0 ? o.text : `${clubs.map((c) => c.name).join(', ')} (${o.text})`;
  });
  return (
    <a href={href} className={`road-card is-${state}`} aria-current={state === 'start' ? 'true' : undefined}>
      <span className="road-name">{round.name}</span>
      <span className="road-teams">
        <Dotted parts={[roundTeams(round), round.legs === 2 && 'two legs', round.months]} />
      </span>
      {round.entering.length > 0 && <span className="road-enter">Joining: {round.entering.join(' · ')}</span>}
      {out.length > 0 && <span className="road-out" title="Nothing reads these places, so the clubs in them are out.">Out: {out.join(' · ')}</span>}
      {/* What the round is for (SMART.md §1): its jobs as chips, the sentence when the pointer rests on them. */}
      <span className="road-tags" title={round.why === '' ? undefined : round.why}>
        {round.drawn && <span className="chip chip-draw">draw</span>}
        {round.consolation && <span className="chip">third place</span>}
        <JobChips chips={round.jobs} />
      </span>
    </a>
  );
}

/** The dry run under the bracket: how to draw one, and what the one on screen is. */
function RunBar({ name, path, round, run }: { name: string; path: string; round: string | null; run: BracketRun | null }): ReactNode {
  if (run === null) {
    return (
      <>
        <a className="export" href={bracketHref(path, round, { seed: 1 })}>Draw and play it</a>
        <span className="hint">
          No results here yet: a club is shown where the files name it, where the season starts with it in a pot place, or where it holds a league place today.
          A dry run draws every round and plays every tie. Fake results, real rules.
        </span>
      </>
    );
  }
  const { settings } = run;
  const next: RunSettings = { seed: settings.seed + 1 };
  const clear = <a className="head-link" href={bracketHref(path, round)}>Clear the run</a>;
  if (run.status !== 'played') {
    return (
      <>
        {clear}
        <span className="hint">
          {name} is not played in the dry run of {run.season}. {run.reason}
        </span>
      </>
    );
  }
  return (
    <>
      <a className="export" href={bracketHref(path, round, next)}>Redraw</a>
      {clear}
      <span className="hint">
        Run {settings.seed} of {run.season}{run.winner ? `: ${run.winner.name} win it` : ''}. Fake results, real rules.
        Approximate: this is not FC&apos;s match engine.{' '}
        <a href={simulateHref({ seed: settings.seed })}>The whole season of this run</a>
      </span>
    </>
  );
}

export function BracketScreen({ ctx, path, round, run: asked = null }: { ctx: Ctx; path: string | null; round: string | null; run?: RunSettings | null }): ReactNode {
  const vm = path === null ? null : bracketView(ctx, path);
  if (!vm || path === null) {
    return (
      <main className="comp-page">
        <div className="empty-state">
          <p className="empty-title">{path === null ? 'No competition with knockout rounds.' : `There is no competition at "${path}".`}</p>
          <p><a href={worldHref(null)}>Pick one from the World screen.</a></p>
        </div>
      </main>
    );
  }

  const header = (
    <>
      <nav className="crumbs" aria-label="Where this competition sits">
        {vm.crumbs.map((crumb, i) => (
          <span key={i}>
            {i > 0 && <span className="crumb-sep" aria-hidden="true"> › </span>}
            {crumb.worldKey !== null ? <a href={worldHref(crumb.worldKey)}>{crumb.label}</a> : crumb.label}
          </span>
        ))}
      </nav>
      <header className="page-head comp-head">
        <h1>{vm.ref.name}</h1>
        <p className="page-sub">{vm.summary.join(' · ')}</p>
        <a className="head-link" href={competitionHref(path)}>Tables, feeds and compdata</a>
      </header>
    </>
  );

  if (vm.rounds.length === 0) {
    return (
      <main className="comp-page">
        {header}
        <div className="empty-state">
          <p className="empty-title">No knockout rounds here.</p>
          <p>{vm.ref.name} is decided on a table. <a href={competitionHref(path)}>Open its Competition screen.</a></p>
        </div>
      </main>
    );
  }

  const run = asked === null ? null : bracketRun(ctx, path, asked);
  const shown = round === null ? -1 : vm.rounds.findIndex((r) => r.short === round);
  const start = shown === -1 ? vm.defaultStart : shown;
  const layout = layoutBracket(vm.rounds, start);
  const ties = vm.rounds.reduce((n, r) => n + r.ties.length, 0);
  const open = vm.rounds.reduce((n, r) => n + r.open, 0);
  const doubled = vm.rounds.reduce((n, r) => n + r.doubled, 0);

  return (
    <main className="comp-page bracket-page">
      {header}
      {vm.tables.length > 0 && (
        <p className="bracket-before">
          Before the knockout: {vm.tables.map((t) => `${t.name} (${t.summary})`).join(' · ')}
        </p>
      )}

      <section aria-label="Rounds">
        <p className="hint">The road to the final. Click a round to start the bracket there.</p>
        <nav className="road">
          {vm.rounds.map((r, i) => (
            <RoundCard key={r.id} round={r} href={bracketHref(path, r.short, asked)} state={i < start ? 'before' : i === start ? 'start' : 'shown'} run={run} />
          ))}
        </nav>
      </section>

      <Canvas vm={vm} layout={layout} run={run} />

      <section className="bracket-foot" aria-label="Checks, the dry run and what the winner gets">
        <div className="bracket-check">
          <b>Structure check</b>
          <span>
            <Dotted parts={[
              `${plural(ties, 'tie')} in ${plural(vm.rounds.length, 'round')}`,
              open === 0 ? 'every slot has a source' : `${plural(open, 'slot')} with no source`,
              doubled === 0 ? 'no slot is filled twice' : `${plural(doubled, 'slot')} filled twice`,
            ]} />
          </span>
          {vm.winner.length > 0 && <span className="bracket-winner">Winner: {vm.winner.join(' · ')}</span>}
        </div>
        {/* A round the competition does not have is not carried into the run's links. */}
        <RunBar name={vm.ref.name} path={path} round={shown === -1 ? null : round} run={run} />
      </section>
    </main>
  );
}
