/**
 * Competition screen (CLAUDE.md section 7.2): the fan view of one competition, with a
 * toggle to its Structure board and to the exact compdata lines behind it.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { resolvePath } from '@compforge/engine';
import { hasBracket } from '../model/bracket.ts';
import { compdataView } from '../model/compdata.ts';
import {
  competitionView,
  type CompetitionVM, type FeedItem, type GroupTable, type LeadCard, type StageVM, type TableRow, type Tie, type TieSide,
} from '../model/competition.ts';
import type { Ctx } from '../model/context.ts';
import { ordinal, plural } from '../model/format.ts';
import { deletionOf, replacementOf } from '../project/design.ts';
import { bracketHref, competitionHref, worldHref, type CompetitionViewName } from '../router.ts';
import { Dotted, KitBadge } from './bits.tsx';
import { DeleteBox, DeletedPage, type DeleteProject } from './Delete.tsx';
import { FileCard } from './FileCard.tsx';
import { Simplifier, type SimplifyProject } from './Simplify.tsx';
import { StructureView } from './Structure.tsx';

// ---------------------------------------------------------------------------
// fan view
// ---------------------------------------------------------------------------

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

function RouteCell({ row }: { row: TableRow }): ReactNode {
  if (row.route.text === '') return null;
  return row.route.path
    ? <a href={competitionHref(row.route.path)} className={`route tone-text-${row.tone}`}>{row.route.text}</a>
    : <span className={`route tone-text-${row.tone}`}>{row.route.text}</span>;
}

function Table({ table, showTitle }: { table: GroupTable; showTitle: boolean }): ReactNode {
  const showLast = table.rows.some((r) => r.last !== null);
  const showSource = table.hasSources;
  const showRoute = table.rows.some((r) => r.route.text !== '');
  return (
    <div className="table-block">
      {showTitle && <h3 className="table-title">{table.title} <span className="table-count">{plural(table.slots, 'place')}</span></h3>}
      <div className="table-scroll">
        <table className="league-table">
          <thead>
            <tr>
              <th scope="col" className="col-pos">#</th>
              <th scope="col" className="col-club">Club</th>
              {table.hasStats && (
                <>
                  <th scope="col" title="Played">P</th>
                  <th scope="col" title="Won">W</th>
                  <th scope="col" title="Drawn">D</th>
                  <th scope="col" title="Lost">L</th>
                  <th scope="col" title="Goal difference">GD</th>
                  <th scope="col" title="Points">Pts</th>
                </>
              )}
              {showLast && <th scope="col" className="col-text">Last season</th>}
              {showSource && <th scope="col" className="col-text">Comes from</th>}
              {showRoute && <th scope="col" className="col-text">Goes to</th>}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.position}>
                <td className="col-pos">
                  <span className={`pos tone-${row.tone}`} title={row.keys.length > 0 ? row.keys.join(', ') : undefined}>{row.position}</span>
                </td>
                <td className="col-club">
                  <KitBadge club={row.club} />
                  {row.club
                    ? <span className={row.provisional ? 'club is-provisional' : 'club'}>{row.club.name}</span>
                    : <span className="club is-open">{row.source === null ? 'Open slot' : 'To be decided'}</span>}
                </td>
                {table.hasStats && (
                  row.stats
                    ? (
                      <>
                        <td>{row.stats.played}</td>
                        <td>{row.stats.won}</td>
                        <td>{row.stats.drawn}</td>
                        <td>{row.stats.lost}</td>
                        <td>{signed(row.stats.goalDiff)}</td>
                        <td className="col-pts">{row.stats.points}</td>
                      </>
                    )
                    : <td colSpan={6} />
                )}
                {showLast && (
                  <td className="col-text col-last">
                    {row.last && (
                      <>
                        {row.last.trend === 'up' && <span className="trend-up" title="Promoted">▲ </span>}
                        {row.last.trend === 'down' && <span className="trend-down" title="Relegated">▼ </span>}
                        {row.last.text}
                      </>
                    )}
                  </td>
                )}
                {showSource && <td className="col-text col-source">{row.source}</td>}
                {showRoute && <td className="col-text"><RouteCell row={row} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.notes.map((note) => <p key={note} className="table-note">{note}</p>)}
    </div>
  );
}

function Side({ side }: { side: TieSide }): ReactNode {
  return (
    <div className="tie-side">
      <KitBadge club={side.club} />
      <span className="tie-team">
        {side.club && <span className={side.provisional ? 'club is-provisional' : 'club'}>{side.club.name}</span>}
        {side.source !== null && <span className={side.club ? 'tie-source' : 'tie-source is-main'}>{side.source}</span>}
        {!side.club && side.source === null && <span className="tie-source is-main">Open slot</span>}
      </span>
    </div>
  );
}

function TieCard({ tie }: { tie: Tie }): ReactNode {
  return (
    <div className="tie">
      <div className="tie-label">{tie.label}</div>
      {tie.sides.map((side, i) => <Side key={i} side={side} />)}
      {(tie.next !== '' || tie.loserNext !== '') && (
        <div className="tie-next">
          {tie.next !== '' && <span>Winner: {tie.next}</span>}
          {tie.loserNext !== '' && <span>Loser: {tie.loserNext}</span>}
        </div>
      )}
    </div>
  );
}

const KIND_WORDS: Readonly<Record<StageVM['kind'], string>> = {
  league: 'Table',
  knockout: 'Knockout',
  setup: 'Setup',
  friendly: 'Friendly',
  other: 'Stage',
};

/** Above this many ties a round starts folded, so a 32-tie cup round does not bury the page. */
const TIES_SHOWN = 8;

function Stage({ stage, onlyStage }: { stage: StageVM; onlyStage: boolean }): ReactNode {
  const [all, setAll] = useState(false);
  const ties = all ? stage.ties : stage.ties.slice(0, TIES_SHOWN);
  if (stage.kind === 'setup') {
    return (
      <section className="stage stage-setup" aria-label={stage.name}>
        <div className="stage-head">
          <span className="stage-kind">{stage.draw ? 'Draw' : 'Setup'}</span>
          <span className="stage-name">{stage.name}</span>
          <span className="stage-summary">
            {stage.pots.length > 0
              ? stage.pots.map((p) => `${stage.pots.length > 1 ? `${p.title}: ` : ''}${plural(p.slots, 'team')}${p.clubs.length > 0 ? ` (${p.clubs.join(', ')})` : ''}`).join(' · ')
              : 'no teams of its own'}
          </span>
        </div>
        {stage.pots.flatMap((p) => p.notes).map((note) => <p key={note} className="table-note">{note}</p>)}
      </section>
    );
  }
  return (
    <section className="stage" aria-label={stage.name}>
      <div className="stage-head">
        <span className={`stage-kind kind-${stage.kind}`}>{KIND_WORDS[stage.kind]}</span>
        <h2 className="stage-name">{stage.name}</h2>
        <span className="stage-summary">{stage.summary}</span>
      </div>
      {stage.tables.map((table) => <Table key={table.id} table={table} showTitle={stage.tables.length > 1 || (!onlyStage && table.title !== stage.name)} />)}
      {stage.ties.length > 0 && (
        <>
          <div className="ties">{ties.map((tie) => <TieCard key={tie.id} tie={tie} />)}</div>
          {stage.ties.length > TIES_SHOWN && (
            <button type="button" className="more" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? 'Show fewer ties' : `Show all ${stage.ties.length} ties`}
            </button>
          )}
        </>
      )}
      {stage.tables.length === 0 && stage.ties.length === 0 && <p className="muted">No groups with teams in this stage.</p>}
    </section>
  );
}

function Lead({ card }: { card: LeadCard }): ReactNode {
  const body = (
    <>
      <div className="lead-top">
        <span className={`dot dot-md tone-${card.tone}`} aria-hidden="true" />
        <b>{card.range}</b>
        {card.count !== '' && <span className="lead-count">{card.count}</span>}
      </div>
      <div className="lead-to">{card.to}</div>
      {card.detail !== '' && <div className="lead-detail">{card.detail}</div>}
    </>
  );
  return card.path
    ? <a className="lead is-link" href={competitionHref(card.path)}>{body}</a>
    : <div className="lead">{body}</div>;
}

function Feed({ item }: { item: FeedItem }): ReactNode {
  return (
    <li>
      {item.path ? <a href={competitionHref(item.path)}>{item.text}</a> : <span>{item.text}</span>}
      <span className="feed-detail">{item.detail}</span>
    </li>
  );
}

function FanView({ vm }: { vm: CompetitionVM }): ReactNode {
  const playing = vm.stages.filter((s) => s.kind !== 'setup');
  return (
    <div className="comp-columns">
      <div className="comp-main">
        {vm.stages.map((stage) => <Stage key={stage.id} stage={stage} onlyStage={playing.length === 1} />)}
        {vm.stages.length === 0 && <p className="muted">This competition has no stages.</p>}
        {vm.caveats.map((text) => <p key={text} className="caveat">{text}</p>)}
      </div>
      <aside className="comp-aside" aria-label="Where the season leads">
        <h2 className="aside-title">Where the season leads</h2>
        {vm.leads.length === 0 && <p className="muted">Nothing leads on from here: no table place moves into another stage or competition, and no competition reads this one's final table.</p>}
        {vm.leads.map((section, i) => (
          <div key={i} className="lead-section">
            {section.title !== '' && <h3 className="lead-section-title">{section.title}</h3>}
            {section.cards.map((card, j) => <Lead key={j} card={card} />)}
          </div>
        ))}
        <div className="feeds">
          <h2 className="feeds-title">Feeds in</h2>
          {vm.feeds.length > 0
            ? <ul>{vm.feeds.map((item, i) => <Feed key={i} item={item} />)}</ul>
            : <p className="muted">No task or advancement row fills this competition.</p>}
        </div>
        {vm.lastSeason.length > 0 && (
          <details className="objectives">
            <summary>
              Last season
              <span className="summary-note">{vm.lastSeason[0]!.club ? `1st ${vm.lastSeason[0]!.club.name}` : 'not set yet'}</span>
            </summary>
            <p className="hint">
              The final standings in initteams.txt. Competitions that take a place from this table read it at the start of the season.
            </p>
            <ol className="last-season">
              {vm.lastSeason.map((entry) => (
                <li key={entry.place}>
                  <span className="last-place">{ordinal(entry.place)}</span>
                  <KitBadge club={entry.club} />
                  {entry.club ? entry.club.name : <span className="club is-open">not set</span>}
                </li>
              ))}
            </ol>
          </details>
        )}
        {vm.objectives.length > 0 && (
          <details className="objectives">
            <summary>Board objectives</summary>
            <p className="hint">
              What the board asks of a club by where it stands in the table (objectives.txt). These are targets, not qualification rules.
            </p>
            {vm.objectives.map((group) => (
              <div key={group.title} className="objective-group">
                {vm.objectives.length > 1 && <h4>{group.title}</h4>}
                <ul>
                  {group.items.map((item, i) => (
                    <li key={i}><span>{item.name}</span><span>{Number.isNaN(item.position) || item.position === 0 ? '' : ordinal(item.position)}</span></li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        )}
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// compdata view
// ---------------------------------------------------------------------------

function DataView({ ctx, path }: { ctx: Ctx; path: string }): ReactNode {
  const files = useMemo(() => {
    const id = resolvePath(ctx.model, path);
    const comp = id === undefined ? undefined : ctx.model.nodes.get(id);
    return comp ? compdataView(ctx, comp) : [];
  }, [ctx, path]);
  const total = files.reduce((n, f) => n + f.lines.length, 0);
  return (
    <div className="data-view">
      <p className="hint">
        The exact lines of this competition in each file, with their line numbers ({total.toLocaleString('en-GB')} lines).
        Dimmed lines belong to another object and only point here. Read-only: the originals are never edited.
      </p>
      <div className="file-grid">{files.map((file) => <FileCard key={file.file} file={file} />)}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// the screen
// ---------------------------------------------------------------------------

const VIEWS: readonly { view: CompetitionViewName; label: string }[] = [
  { view: 'fan', label: 'Fan view' },
  { view: 'structure', label: 'Structure' },
  { view: 'data', label: 'Compdata view' },
];

export function CompetitionScreen({ ctx, path, view, focus = null, project }: {
  ctx: Ctx; path: string | null; view: CompetitionViewName; focus?: string | null;
  /** The project, for the simplifier and for deleting a stock competition: without it a simplification can be looked at and not made, and nothing can be deleted. */
  project?: (SimplifyProject & DeleteProject) | undefined;
}): ReactNode {
  const vm = path === null ? null : competitionView(ctx, path);
  // A stock competition the project deletes, with nothing in its place, has a page of its own: what went, and Undo.
  if (!vm && path !== null && project && deletionOf(project.state, path) && !replacementOf(project.state, path)) {
    return <DeletedPage key={`deleted:${path}`} ctx={ctx} path={path} project={project} />;
  }
  if (!vm || path === null) {
    return (
      <main className="comp-page">
        <div className="empty-state">
          <p className="empty-title">{path === null ? 'No competition chosen.' : `There is no competition at "${path}".`}</p>
          <p><a href={worldHref(null)}>Pick one from the World screen.</a></p>
        </div>
      </main>
    );
  }
  return (
    <main className="comp-page">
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
        <p className="page-sub">{vm.subtitle.join(' · ')}</p>
        {hasBracket(ctx, path) && <a className="head-link" href={bracketHref(path)}>Bracket</a>}
        <div className="view-toggle" role="group" aria-label="View">
          {VIEWS.map((v) => (
            <a key={v.view} href={competitionHref(path, v.view)} className={view === v.view ? 'is-on' : ''} aria-current={view === v.view ? 'true' : undefined}>{v.label}</a>
          ))}
        </div>
      </header>
      {project && <DeleteBox key={`delete:${path}`} ctx={ctx} path={path} project={project} />}
      {/* A key of its own: the Structure view next to it is keyed by the path too, and two parts with one key leave a stale one on screen. */}
      <Simplifier key={`simplifier:${path}`} ctx={ctx} path={path} project={project} />
      {view === 'fan' && <FanView vm={vm} />}
      {view === 'structure' && <StructureView key={path} ctx={ctx} path={path} focus={focus} />}
      {view === 'data' && <DataView ctx={ctx} path={path} />}
    </main>
  );
}
