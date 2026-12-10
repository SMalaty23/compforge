/**
 * Import screen (CLAUDE.md sections 7 and 9): what `data/world.db` holds, country by
 * country, set against the game. A competition of it is open with its clubs: for each the
 * club of the game it is, the ones it might be, or that it is not in the game. The game
 * budget says how much the game holds and what is known about how much it can hold.
 *
 * The screen makes no call of its own: the world arrives as data and a decision goes back
 * through `WorldUi`, which the app wires to its data source.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { MatchCounts, WorldData } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { fold, plural } from '../model/format.ts';
import {
  findGameClubs, importView, NOTHING_ADDED, projectAdds,
  type Budget, type BudgetCounter, type GameClub, type ImportClub, type ImportCompetition, type ImportCountry, type ImportOpen, type ImportPage, type ImportVM,
  type MadeClubs,
} from '../model/import.ts';
import { applyImport, planImport, type ImportDraft, type ImportPlan } from '../project/import.ts';
import { builderHref, importHref, worldHref } from '../router.ts';
import type { Decision, Snapshots, WorldLoad } from '../workspace/world.ts';
import { Dotted } from './bits.tsx';
import { LimitMeters } from './Limits.tsx';
import { MakeClubsPanel } from './MakeClubs.tsx';
import type { ProjectHandle } from './NationBuild.tsx';
import { NO_SCRAPER, type ScraperUi } from './Reading.tsx';
import { CountryReading, READ_PAGE, ReadCountryPage, SidebarReading } from './ReadCountry.tsx';
import { NO_UPDATES, UpdatesPanel, type UpdatesUi } from './Updates.tsx';

/** Where reading the world database stands. */
export type WorldState =
  | { step: 'idle' }
  | { step: 'loading' }
  | { step: 'done'; load: WorldLoad }
  | { step: 'failed'; message: string };

/** The world database as the screen gets it, and the two things it can ask for. */
export interface WorldUi {
  state: WorldState;
  /** The club whose decision is being written, or null. */
  busy: string | null;
  /** Why the last decision could not be written, or null. */
  error: string | null;
  onReload: () => void;
  onDecide: (clubId: string, decision: Decision) => void;
  /** Reading the real world again, and the earlier readings a project is set against. Left out: the list is there, and nothing can be read or applied. */
  updates?: UpdatesUi;
  /** The scraper, on buttons: a country, its crests, the national teams. Left out: nothing can be read. */
  scraper?: ScraperUi;
}

/** A screen with no world to show. */
export const NO_WORLD: WorldUi = { state: { step: 'idle' }, busy: null, error: null, onReload: () => {}, onDecide: () => {} };

const fmt = (n: number): string => n.toLocaleString('en-GB');

// ---------------------------------------------------------------------------
// sidebar
// ---------------------------------------------------------------------------

function countryTag(country: ImportCountry): string {
  if (country.nation.state === 'database') return 'build it';
  if (country.nation.state === 'missing') return 'not in the game';
  return plural(country.competitions, 'comp');
}

/** The file's own name, without the folders in front of it. */
const baseName = (file: string): string => file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1);

function Sidebar({ vm, selected, file, onReload, scraper, snapshots }: {
  vm: ImportVM; selected: string | null; file: string; onReload: () => void; scraper: ScraperUi; snapshots: Snapshots | null;
}): ReactNode {
  const [query, setQuery] = useState('');
  const needle = fold(query.trim());
  // A country the file has for its national team alone has nothing to import: since the national teams are read (9 Dec
  // 2026) that is most of them. "Read a country" lists every country the scraper knows.
  const listed = vm.countries.filter((c) => c.competitions > 0 || c.id === selected);
  const shown = listed.filter((c) => needle === '' || fold(c.name).includes(needle) || fold(c.id).includes(needle));
  const { counts } = vm.totals;
  return (
    <aside className="sidebar" aria-label="Countries of the world database">
      <label className="side-label" htmlFor="import-search">Find a country</label>
      <input
        id="import-search" className="side-search" type="search" placeholder="Egypt, EG..." value={query}
        onChange={(e) => setQuery(e.target.value)} autoComplete="off" spellCheck={false}
      />
      {shown.map((c) => (
        <a
          key={c.id} href={importHref(c.id)}
          className={`side-nation${c.id === selected ? ' is-selected' : ''}${c.nation.state === 'built' ? '' : ' is-empty'}`}
          aria-current={c.id === selected ? 'page' : undefined}
        >
          <span className="side-nation-name">{c.name}</span>
          <span className="side-nation-tag">{countryTag(c)}</span>
        </a>
      ))}
      {needle !== '' && shown.length === 0 && <p className="side-none">No country matches "{query.trim()}".</p>}
      <SidebarReading scraper={scraper} snapshots={snapshots} />
      <div className="imp-file">
        <span className="imp-file-name" title={file}>{baseName(file)}</span>
        <span><Dotted parts={[plural(vm.countries.filter((c) => c.competitions > 0).length, 'country', 'countries'), plural(vm.totals.leagues, 'league'), plural(vm.totals.clubs, 'club')]} /></span>
        <span>
          <Dotted parts={[`${fmt(counts.matched)} in the game`, counts.review > 0 && `${fmt(counts.review)} to review`, `${fmt(counts.missing)} not in the game`]} />
        </span>
        <button type="button" className="more" onClick={onReload}>Read it again</button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// a country
// ---------------------------------------------------------------------------

function NationNote({ country }: { country: ImportCountry }): ReactNode {
  const { nation } = country;
  if (nation.state === 'built') {
    return (
      <p className="imp-note is-ok">
        In the game as <a href={worldHref(nation.path)}>{nation.name}</a>. A league of it goes under <code>{nation.path}</code>.
      </p>
    );
  }
  if (nation.state === 'database') {
    return (
      <p className="imp-note is-warn">
        {nation.name} is in the game&apos;s database (nation id {nation.nationId}) but not in compdata yet, and a league needs a country to go under.{' '}
        <a href={worldHref(`db:${nation.nationId}`)}>Build it on the World screen</a> first.
      </p>
    );
  }
  return <p className="imp-note is-warn">The game&apos;s database has no nation for {country.name}, so nothing of it can go into the game.</p>;
}

/** In the game, to review, not in the game: one thin bar. */
function MatchBar({ counts }: { counts: MatchCounts }): ReactNode {
  if (counts.clubs === 0) return null;
  const share = (n: number): string => `${(n / counts.clubs) * 100}%`;
  const waiting = counts.review + counts.unmatched;
  const words = [`${counts.matched} in the game`, waiting > 0 && `${waiting} to review`, `${counts.missing} not in the game`].filter((w): w is string => typeof w === 'string').join(', ');
  return (
    <span className="imp-bar" role="img" aria-label={words} title={words}>
      {counts.matched > 0 && <span className="is-in" style={{ width: share(counts.matched) }} />}
      {waiting > 0 && <span className="is-review" style={{ width: share(waiting) }} />}
      {counts.missing > 0 && <span className="is-out" style={{ width: share(counts.missing) }} />}
    </span>
  );
}

function CompetitionCard({ country, comp, open }: { country: string; comp: ImportCompetition; open: boolean }): ReactNode {
  return (
    <a href={importHref(country, comp.id)} className={`imp-comp${open ? ' is-open' : ''}`} aria-current={open ? 'true' : undefined}>
      <span className="imp-comp-name">{comp.name}</span>
      <span className="imp-comp-kind">{comp.kindLabel}</span>
      <span className="imp-comp-meta">
        <Dotted parts={[comp.season, plural(comp.clubs, 'club'), comp.over && 'too many for a league']} />
      </span>
      <MatchBar counts={comp.counts} />
    </a>
  );
}

// ---------------------------------------------------------------------------
// the game budget
// ---------------------------------------------------------------------------

function Counter({ counter }: { counter: BudgetCounter }): ReactNode {
  const total = counter.stock + counter.yours;
  const over = counter.limit !== null && total > counter.limit;
  return (
    <div className={`budget-counter${over ? ' is-over' : ''}`}>
      <dt>{counter.label}</dt>
      <dd>
        <b>{fmt(total)}</b>
        {counter.yours > 0 && <span className="budget-yours">{fmt(counter.yours)} of them yours</span>}
        <span className="budget-limit">{counter.limit === null ? 'limit not known' : `of ${fmt(counter.limit)}`}</span>
      </dd>
      {counter.limit !== null && (
        <span className="meter-bar" role="meter" aria-label={counter.label} aria-valuemin={0} aria-valuemax={counter.limit} aria-valuenow={total}>
          <span style={{ width: `${Math.min(100, (total / counter.limit) * 100)}%` }} />
        </span>
      )}
    </div>
  );
}

export function BudgetPanel({ budget }: { budget: Budget }): ReactNode {
  const { league } = budget;
  return (
    <section className="budget" aria-label="Game budget">
      <h3 className="budget-title">Game budget</h3>
      {league && (
        <div className={`meter${league.over ? ' is-over' : ''}`}>
          <div className="meter-head">
            <span>Clubs in this league</span>
            <b>{fmt(league.clubs)} of {fmt(league.limit)}</b>
          </div>
          <span className="meter-bar" role="meter" aria-label="Clubs in this league" aria-valuemin={0} aria-valuemax={league.limit} aria-valuenow={league.clubs}>
            <span style={{ width: `${Math.min(100, (league.clubs / league.limit) * 100)}%` }} />
          </span>
          <p className="meter-note">
            {league.over
              ? `A league of the game holds ${fmt(league.limit)} clubs at most: this one has ${fmt(league.clubs - league.limit)} too many.`
              : `A league of the game holds ${fmt(league.limit)} clubs at most.`}
          </p>
        </div>
      )}
      <LimitMeters meters={budget.limits} />
      <dl className="budget-counters">
        {budget.counters.map((c) => <Counter key={c.key} counter={c} />)}
      </dl>
      <p className="meter-note">
        The database, with your project in it. How many leagues and teams the game holds is not known, so nothing is held back for them:
        when a test in the game finds a limit, it goes into limits.json and shows here.
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// import into the Builder
// ---------------------------------------------------------------------------

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** What an import would make, as short lines. Counts only: which club is which is on the list below. */
export function draftLines(draft: ImportDraft): string[] {
  const { teams, flagged, made } = draft;
  const inGame = draft.clubs.length;
  const lines = [`${plural(teams, 'place')} in its table, and each pair of clubs meets ${times(draft.games)}.`];

  const leaves = draft.leaves.length === 0
    ? ''
    : ` ${inGame === 1 ? 'It leaves' : 'Each leaves'} the league it is in now (${draft.leaves.map((l) => `${l.clubs} from ${l.league}`).join(', ')}).`
      + ' A table of the game that loses clubs this way is short of them, and the validator says so.';
  lines.push(inGame === 0
    ? `None of its ${plural(teams, 'club')} is in the game.`
    : inGame === teams
      ? `All ${teams} of its clubs are in the game and go into its league.${leaves}`
      : `${inGame} of its ${plural(teams, 'club')} ${inGame === 1 ? 'is in the game and goes' : 'are in the game and go'} into its league.${leaves}`);
  if (made > 0) lines.push(`${made === teams ? `All ${made}` : made} of its clubs ${made === 1 ? 'is' : 'are'} made by CompForge, like clubs of the game, and ${made === 1 ? 'is' : 'are'} in its league.`);

  if (flagged.length > 0) {
    const count = (why: string): number => flagged.filter((f) => f.why === why).length;
    const parts = [
      count('missing') > 0 && `${count('missing')} not in the game`,
      count('review') > 0 && `${count('review')} to review`,
      count('taken') > 0 && `${count('taken')} the same club of the game as another`,
    ].filter((part): part is string => typeof part === 'string');
    lines.push(`${plural(flagged.length, 'club')} ${flagged.length === 1 ? 'is' : 'are'} left out and flagged: ${parts.join(', ')}. `
      + 'Nothing is made up for them: their places stay in the table, and the export is held until every place has a club of the game.');
  }

  const { places, season } = draft.lastSeason;
  const known = places.filter((team) => team !== -1).length;
  const first = `its first ${places.length === 1 ? 'place' : `${places.length} places`}`;
  lines.push(season === null
    ? `Last season: the file has no final order to read, so ${first} start${places.length === 1 ? 's' : ''} empty.`
    : known === places.length
      ? `Last season (${season}): ${first} ${places.length === 1 ? 'is' : 'are'} written.`
      : known === 0
        ? `Last season (${season}): none of ${first} is a club of the game, so ${places.length === 1 ? 'it starts' : 'they start'} empty.`
        : `Last season (${season}): ${known} of ${first} ${known === 1 ? 'is a club' : 'are clubs'} of the game; the others start empty.`);
  return [...lines, ...draft.notes];
}

function ImportPanel({ plan, onImport }: { plan: ImportPlan; onImport: (() => void) | null }): ReactNode {
  const { draft, existing, blocker } = plan;
  let body: ReactNode;
  if (existing) {
    body = (
      <>
        <p>It is in your project as <a href={builderHref(existing.id)}>{existing.name}</a>.</p>
        {blocker !== null && <p className="imp-note is-warn">It cannot be brought up to date. {blocker.text}</p>}
        {blocker === null && draft !== null && !existing.changed && <p className="muted">Its clubs are as the world database has them today.</p>}
        {blocker === null && draft !== null && existing.changed && (
          <>
            <p>It is not as the world database has it today:</p>
            <ul className="imp-plan-lines">
              {existing.changes.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <p className="muted">
              The update list at the top of this screen brings it up to date, change by change.
              {' '}What you changed in the Builder stays: a club you put in by hand, the format, the name.
              {draft.made > 0 ? ' A club that CompForge makes keeps its ids, its players, its names and its rival.' : ''}
            </p>
          </>
        )}
      </>
    );
  } else if (blocker !== null) {
    body = (
      <p className="imp-note is-warn">
        {blocker.text}
        {blocker.nationId !== undefined && <> <a href={worldHref(`db:${blocker.nationId}`)}>Open it on the World screen</a>.</>}
      </p>
    );
  } else if (draft !== null) {
    body = (
      <>
        <p>
          It becomes a league under {draft.country} (<code>{draft.parent}</code>) with asset id {draft.assetId}{draft.reserved ? ', the number kept for it' : ''}.
          {' '}It is played in a league of its own, which CompForge writes into the database: league {draft.assetId}, level {draft.level}.
        </p>
        <ul className="imp-plan-lines">
          {draftLines(draft).map((line) => <li key={line}>{line}</li>)}
        </ul>
        <div className="imp-plan-foot">
          <button type="button" className="imp-btn is-primary" disabled={onImport === null} onClick={onImport ?? undefined}>Import it</button>
          <span className="muted">It opens in the Builder, where all of it can be changed.</span>
        </div>
      </>
    );
  }
  return (
    <section className="imp-plan" aria-label="Import into the Builder">
      <h3 className="budget-title">Import into the Builder</h3>
      {body}
    </section>
  );
}

// ---------------------------------------------------------------------------
// the clubs of a competition
// ---------------------------------------------------------------------------

const STATUS_WORDS: Readonly<Record<ImportClub['status'], string>> = {
  auto: 'In the game',
  confirmed: 'In the game, you said so',
  review: 'To review',
  none: 'Not in the game',
  rejected: 'Not in the game, you said so',
  unmatched: 'Not looked up yet',
};

const STATUS_TONE: Readonly<Record<ImportClub['status'], 'in' | 'review' | 'out'>> = {
  auto: 'in', confirmed: 'in', review: 'review', none: 'out', rejected: 'out', unmatched: 'review',
};

function Colours({ colors }: { colors: readonly string[] }): ReactNode {
  const primary = colors[0];
  if (primary === undefined) return <span className="kit kit-empty" aria-hidden="true" />;
  return <span className="kit" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${primary} 0 58%, ${colors[1] ?? primary} 58% 100%)` }} />;
}

const leagueOf = (club: GameClub): string => (club.league === '' ? `team ${club.id}` : `${club.league}, team ${club.id}`);

/** What a club row unfolds to: why the matcher says so, the clubs it could be, and Samer's own word. */
function Decide({ ctx, club, world }: { ctx: Ctx; club: ImportClub; world: WorldUi }): ReactNode {
  const [query, setQuery] = useState('');
  const busy = world.busy !== null;
  const found = findGameClubs(ctx, query).filter((c) => !club.candidates.some((x) => x.id === c.id));
  const decidedByHand = club.status === 'confirmed' || club.status === 'rejected';
  const taken = club.status === 'auto' || club.status === 'confirmed' ? club.team?.id : undefined;
  // The matcher's reason is usually the first candidate's own line; it is only said apart when it says more.
  const why = club.why !== null && club.why !== club.candidates[0]?.why ? club.why : null;
  return (
    <div className="imp-decide">
      {why !== null && <p className="imp-why">{why}</p>}
      {club.candidates.length === 0 && club.status !== 'confirmed' && <p className="imp-why">No club of the game looks like it.</p>}
      {club.candidates.length > 0 && (
        <ul className="imp-candidates">
          {club.candidates.map((c) => (
            <li key={c.id}>
              <button type="button" className="imp-btn" disabled={busy || c.id === taken} onClick={() => world.onDecide(club.id, c.id)}>
                It is {c.name}
              </button>
              <span className="imp-candidate-about">{leagueOf(c)} · {c.percent}% · {c.why}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="imp-find">
        <input
          type="text" value={query} spellCheck={false} placeholder="Find another club of the game by name"
          aria-label={`Find a club of the game for ${club.name}`} onChange={(e) => setQuery(e.currentTarget.value)}
        />
        {found.map((c) => (
          <button key={c.id} type="button" className="imp-btn" disabled={busy} onClick={() => world.onDecide(club.id, c.id)} title={leagueOf(c)}>
            It is {c.name}
          </button>
        ))}
        {query.trim().length >= 2 && found.length === 0 && <span className="muted">No other club of the game has that in its name.</span>}
      </div>
      <div className="imp-decide-foot">
        {club.status !== 'rejected' && (
          <button type="button" className="imp-btn is-quiet" disabled={busy} onClick={() => world.onDecide(club.id, null)}>Not in the game</button>
        )}
        {decidedByHand && (
          <button type="button" className="imp-btn is-quiet" disabled={busy} onClick={() => world.onDecide(club.id, 'auto')}>Take my word back</button>
        )}
        {world.busy === club.id && <span className="muted" role="status">Writing...</span>}
      </div>
    </div>
  );
}

function ClubRow({ ctx, club, world, hasPlaces }: { ctx: Ctx; club: ImportClub; world: WorldUi; hasPlaces: boolean }): ReactNode {
  // A club CompForge makes is in the game by that: what the matcher said about it is on the row below.
  const tone = club.made !== null ? 'in' : STATUS_TONE[club.status];
  return (
    <li className={`imp-club is-${tone}`}>
      {/* A club somebody has to look at is unfolded from the start. */}
      <details open={club.status === 'review' || undefined}>
        <summary>
          {hasPlaces && <span className="imp-place" title="Where it finished last season">{club.lastPlace ?? ''}</span>}
          <Colours colors={club.colors} />
          <span className="imp-club-name">
            <b>{club.name}</b>
            <span className="imp-club-facts"><Dotted parts={[club.city, club.founded !== null && String(club.founded)]} /></span>
          </span>
          <span className="imp-status">
            <span className={`imp-pill is-${tone}`}>{club.made !== null ? 'Made by CompForge' : STATUS_WORDS[club.status]}</span>
            {club.made !== null && <span className="imp-team">team {club.made.teamId} · like {club.made.like.name}</span>}
            {club.made === null && club.team !== null && (
              <span className="imp-team">{club.status === 'review' ? 'might be ' : ''}{club.team.name}{club.team.league === '' ? '' : ` · ${club.team.league}`}</span>
            )}
          </span>
        </summary>
        <Decide ctx={ctx} club={club} world={world} />
      </details>
    </li>
  );
}

function OpenCompetition({ ctx, open, world, plan, onImport, clubs: makeClubs }: {
  ctx: Ctx; open: ImportOpen; world: WorldUi; plan: ImportPlan | null; onImport: (() => void) | null;
  /** The panel that makes the clubs the game does not have, for a competition that is in the project. */
  clubs: ReactNode;
}): ReactNode {
  const { competition, clubs } = open;
  const { counts } = competition;
  const hasPlaces = clubs.some((c) => c.lastPlace !== null);
  return (
    <section className="imp-open" aria-label={competition.name}>
      <div className="imp-open-head">
        <h2 className="section-title">{competition.name}</h2>
        <span className="chip">{competition.kindLabel}</span>
        {competition.season !== null && <span className="muted">{competition.season}</span>}
      </div>
      {open.format.length > 0 && <p className="muted">The source says: {open.format.join(' · ')}.</p>}
      {plan !== null && <ImportPanel plan={plan} onImport={onImport} />}
      {makeClubs}
      <BudgetPanel budget={open.budget} />
      <div className="imp-clubs-head">
        <h3 className="budget-title">{plural(clubs.length, 'club')}</h3>
        <span className="muted">
          <Dotted parts={[
            `${fmt(counts.matched)} in the game`,
            counts.review + counts.unmatched > 0 && `${fmt(counts.review + counts.unmatched)} to review`,
            `${fmt(counts.missing)} not in the game`,
            open.budget.made > 0 && `${fmt(open.budget.made)} of them made`,
            competition.finalTable !== null && `places of ${competition.finalTable}`,
          ]} />
        </span>
      </div>
      {world.error !== null && <p className="imp-note is-warn" role="alert">That could not be written: {world.error}</p>}
      {clubs.length === 0 ? (
        <p className="muted">The file lists no clubs for it.</p>
      ) : (
        <ul className="imp-clubs">
          {clubs.map((club) => <ClubRow key={club.id} ctx={ctx} club={club} world={world} hasPlaces={hasPlaces} />)}
        </ul>
      )}
      <p className="hint">
        A club is only taken as in the game when its name and its country, city or founding year agree, or when you say so. Click a club to see why, or to say which club it is.
      </p>
    </section>
  );
}

function CountryPage({ ctx, page, world, plan, onImport, clubs, updates, data }: {
  ctx: Ctx; page: ImportPage; world: WorldUi; plan: ImportPlan | null; onImport: (() => void) | null; clubs: ReactNode;
  /** The update list of the whole project, above the country. */
  updates: ReactNode;
  data: WorldData;
}): ReactNode {
  const { country } = page;
  const scraper = world.scraper ?? NO_SCRAPER;
  const crests = scraper.offer.crests[country.id];
  return (
    <main className="world-main">
      {updates}
      <header className="page-head">
        <h1>{country.name}</h1>
        <p className="page-sub">
          <Dotted parts={[plural(country.competitions, 'competition'), plural(country.clubs, 'club'), page.sources.length > 0 && `from ${page.sources.join(', ')}`]} />
        </p>
      </header>
      <NationNote country={country} />
      {page.competitions.length > 0 && world.scraper && (
        <CountryReading scraper={scraper} world={data} code={country.id} name={country.name} crests={crests !== undefined ? { read: crests.found, clubs: crests.clubs } : null} />
      )}
      {page.competitions.length === 0 ? (
        <p className="muted">The file has no competition for {country.name}.</p>
      ) : (
        <div className="imp-comps">
          {page.competitions.map((comp) => <CompetitionCard key={comp.id} country={country.id} comp={comp} open={comp.id === page.open?.competition.id} />)}
        </div>
      )}
      {page.open && <OpenCompetition key={page.open.competition.id} ctx={ctx} open={page.open} world={world} plan={plan} onImport={onImport} clubs={clubs} />}
    </main>
  );
}

// ---------------------------------------------------------------------------
// the screen
// ---------------------------------------------------------------------------

function Notice({ title, children, onReload, again }: { title: string; children: ReactNode; onReload?: () => void; again?: string }): ReactNode {
  return (
    <div className="world">
      <main className="world-main">
        <header className="page-head">
          <h1>Import</h1>
          <p className="page-sub">Real leagues and clubs, from the world database</p>
        </header>
        <div className="empty-state">
          <p className="empty-title">{title}</p>
          {children}
          {onReload && <button type="button" className="more" onClick={onReload}>{again ?? 'Read it again'}</button>}
        </div>
      </main>
    </div>
  );
}

export function ImportScreen({ ctx, world, country, competition, project }: {
  ctx: Ctx; world: WorldUi; country: string | null; competition: string | null; project?: ProjectHandle;
}): ReactNode {
  const { state } = world;
  const data = state.step === 'done' && state.load.state === 'ready' ? state.load.world : null;
  const working = project?.working;
  const adds = useMemo(() => (working ? projectAdds(working) : NOTHING_ADDED), [working]);
  const projectState = project?.state;
  // The clubs the project makes, by the competition of the world database they are made for.
  const made = useMemo(() => {
    const out = new Map<string, MadeClubs>();
    for (const design of projectState?.designs ?? []) {
      if (!design.imported || !design.clubs || design.clubs.length === 0) continue;
      out.set(design.imported.competition, new Map(design.clubs.map((c) => [c.source, { teamId: c.spec.teamId, like: c.spec.like }])));
    }
    return out;
  }, [projectState]);
  // "Read a country" (`#/import/read`, `#/import/read/SA`): the page of the scraper's, beside the countries of the file.
  const readingCode = country === READ_PAGE ? competition : undefined;
  const shownCountry = readingCode !== undefined ? null : country;
  const shownCompetition = readingCode !== undefined ? null : competition;
  const vm = useMemo(
    () => (data ? importView(ctx, data, shownCountry, shownCompetition, adds, undefined, made) : null),
    [ctx, data, shownCountry, shownCompetition, adds, made],
  );
  // What importing the open competition would make. Without a project there is nothing to import into.
  const openId = vm?.page?.open?.competition.id ?? null;
  const plan = useMemo(
    () => (projectState && data && openId !== null ? planImport(ctx, projectState, data, openId) : null),
    [ctx, projectState, data, openId],
  );
  // A league that is in the project already is brought up to date by the update list, change by change.
  const onImport = project && data && plan && plan.blocker === null && plan.draft !== null && !plan.existing
    ? (): void => {
      const done = applyImport(project.state, data, plan);
      // A new design opens in the Builder.
      if (done) project.onChange(done.state, done.id);
    }
    : null;

  const scraper = world.scraper ?? NO_SCRAPER;
  if (state.step === 'idle' || state.step === 'loading') {
    return <Notice title="Reading the world database..."><p role="status">It is looked up against the game&apos;s clubs as it is read.</p></Notice>;
  }
  if (state.step === 'failed') {
    return <Notice title="The world database could not be read." onReload={world.onReload} again="Try again"><p>{state.message}</p></Notice>;
  }
  // Nothing has been read yet: the scraper fills the file from here (Samer, 9 Dec 2026: on buttons).
  const leagued = vm?.countries.filter((c) => c.competitions > 0).length ?? 0;
  if (state.load.state === 'none' || vm === null || leagued === 0) {
    const said = state.load.state === 'none' ? state.load.message
      : vm === null || vm.countries.length === 0 ? `${state.load.file} is there, but nothing has been loaded into it yet.`
        : `The world database has ${plural(vm.countries.length, 'country', 'countries')} for their national teams, and no league yet.`;
    return (
      <div className="world">
        <ReadCountryPage
          scraper={scraper} world={data} code={readingCode ?? null}
          note={<p className="imp-note">{said} Pick a country below to read its leagues from Wikipedia. <button type="button" className="more" onClick={world.onReload}>Look again</button></p>}
        />
      </div>
    );
  }
  // The update list is about the whole project, so it is above whichever country is open.
  const updates = project && data
    ? <UpdatesPanel ctx={ctx} world={data} snapshots={state.load.snapshots ?? null} project={project} updates={world.updates ?? NO_UPDATES} />
    : null;
  const sidebar = (
    <Sidebar
      vm={vm} selected={readingCode !== undefined ? null : vm.page?.country.id ?? null} file={state.load.file} onReload={world.onReload}
      scraper={scraper} snapshots={state.load.snapshots ?? null}
    />
  );
  if (readingCode !== undefined) {
    return (
      <div className="world">
        {sidebar}
        <ReadCountryPage scraper={scraper} world={data} code={readingCode} />
      </div>
    );
  }
  return (
    <div className="world">
      {sidebar}
      {vm.page && data ? (
        <CountryPage
          ctx={ctx} page={vm.page} world={world} plan={plan} onImport={onImport} updates={updates} data={data}
          clubs={project && data && plan?.existing ? <MakeClubsPanel ctx={ctx} world={data} project={project} design={plan.existing.id} /> : null}
        />
      ) : (
        <main className="world-main">
          {updates}
          <div className="empty-state">
            <p className="empty-title">Nothing at "{country}".</p>
            <p>The world database has no country with that code. Choose one on the left.</p>
          </div>
        </main>
      )}
    </div>
  );
}
