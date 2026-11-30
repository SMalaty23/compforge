/**
 * Bracket screen (CLAUDE.md section 7.3): the knockout rounds as a TV bracket, a strip of
 * every round with who joins at it, and draws marked as draws. The bracket shows no results:
 * the Simulate season screen plays the draws and the ties, and bringing a run onto this
 * bracket is still to come, so "Redraw" is switched off and says why.
 */
import type { ReactNode } from 'react';
import { bracketView, roundTeams, type BracketRound, type BracketSide, type BracketTie, type BracketVM } from '../model/bracket.ts';
import { CARD, layoutBracket, type BracketLayout } from '../model/bracket-layout.ts';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import { bracketHref, competitionHref, screenHref, worldHref } from '../router.ts';
import { Dotted, KitBadge } from './bits.tsx';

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

function TieBox({ tie, x, y }: { tie: BracketTie; x: number; y: number }): ReactNode {
  const label = `${tie.label}: ${tie.sides.map(sideFull).join(' v ')}${tie.winnerGets === '' ? '' : `. Winner: ${tie.winnerGets}`}`;
  return (
    <div className="btie" role="group" aria-label={label} style={{ left: x, top: y, width: CARD.width, height: CARD.height }}>
      {tie.sides.map((side, i) => <Side key={i} side={side} />)}
    </div>
  );
}

function Canvas({ vm, layout }: { vm: BracketVM; layout: BracketLayout }): ReactNode {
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
        {layout.boxes.map((box) => <TieBox key={box.tie} tie={ties.get(box.tie)!} x={box.x} y={box.y} />)}
      </div>
    </div>
  );
}

function RoundCard({ round, href, state }: { round: BracketRound; href: string; state: 'before' | 'start' | 'shown' }): ReactNode {
  return (
    <a href={href} className={`road-card is-${state}`} aria-current={state === 'start' ? 'true' : undefined}>
      <span className="road-name">{round.name}</span>
      <span className="road-teams">
        <Dotted parts={[roundTeams(round), round.legs === 2 && 'two legs', round.months]} />
      </span>
      {round.entering.length > 0 && <span className="road-enter">Joining: {round.entering.join(' · ')}</span>}
      <span className="road-tags">
        {round.drawn && <span className="chip chip-draw">draw</span>}
        {round.consolation && <span className="chip">third place</span>}
      </span>
    </a>
  );
}

export function BracketScreen({ ctx, path, round }: { ctx: Ctx; path: string | null; round: string | null }): ReactNode {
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

  const asked = round === null ? -1 : vm.rounds.findIndex((r) => r.short === round);
  const start = asked === -1 ? vm.defaultStart : asked;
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
            <RoundCard key={r.id} round={r} href={bracketHref(path, r.short)} state={i < start ? 'before' : i === start ? 'start' : 'shown'} />
          ))}
        </nav>
      </section>

      <Canvas vm={vm} layout={layout} />

      <section className="bracket-foot" aria-label="Checks and what the winner gets">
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
        <button type="button" className="export" disabled title="A draw needs results to carry winners forward. The Simulate season screen plays them; bringing a run onto this bracket is still to come.">
          Redraw
        </button>
        <span className="hint">
          No results here yet: a club is shown where the files name it or where it holds a league place today.{' '}
          <a href={screenHref('simulate')}>Simulate season</a> plays the draws and the ties. Redraw on this bracket is still to come.
        </span>
      </section>
    </main>
  );
}
