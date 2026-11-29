/**
 * World screen (CLAUDE.md section 7.1): confederation -> nation sidebar with search, and
 * the selected nation's pyramid.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { hasBracket } from '../model/bracket.ts';
import type { Ctx } from '../model/context.ts';
import { fold, plural } from '../model/format.ts';
import type { Tone } from '../model/routes.ts';
import type { CompRef } from '../model/structure.ts';
import {
  confedView, nationView, worldView,
  type ConfedEntry, type CupCard, type LeagueCard, type NationEntry, type NationVM, type Tier, type TierLink, type WorldVM,
} from '../model/world.ts';
import { builtNationKey, projectNationAt } from '../model/nation-build.ts';
import { bracketHref, competitionHref, INTERNATIONAL, worldHref } from '../router.ts';
import { Dotted, Legend, ToneDot } from './bits.tsx';
import { BuildNationPanel, ProjectNationPanel, type ProjectHandle } from './NationBuild.tsx';

// ---------------------------------------------------------------------------
// sidebar
// ---------------------------------------------------------------------------

function nationTag(nation: NationEntry): string {
  if (nation.empty) return 'build it';
  if (nation.tiers > 0) return plural(nation.tiers, 'tier');
  return plural(nation.competitions, 'comp');
}

function NationLink({ nation, selected }: { nation: NationEntry; selected: boolean }): ReactNode {
  return (
    <a
      href={worldHref(nation.key)}
      className={`side-nation${selected ? ' is-selected' : ''}${nation.empty ? ' is-empty' : ''}`}
      aria-current={selected ? 'page' : undefined}
    >
      <span className="side-nation-name">{nation.name}</span>
      <span className="side-nation-tag">{nationTag(nation)}</span>
    </a>
  );
}

function Sidebar({ world, selected }: { world: WorldVM; selected: string | null }): ReactNode {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const needle = fold(query.trim());
  const matches = (n: NationEntry): boolean => needle === '' || fold(n.name).includes(needle) || fold(n.code).includes(needle);
  const toggle = (key: string): void => {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  };

  let shown = 0;
  const blocks = world.confeds.map((confed) => {
    const built = confed.nations.filter(matches);
    // Countries that are only in the database stay folded away until asked for or searched for.
    const holdsSelection = confed.unbuilt.some((n) => n.key === selected);
    const expanded = needle !== '' || open.has(confed.key) || holdsSelection;
    const unbuilt = expanded ? confed.unbuilt.filter(matches) : [];
    shown += built.length + unbuilt.length;
    if (needle !== '' && built.length + unbuilt.length === 0) return null;
    const empty = confed.nations.length === 0;
    return (
      <section key={confed.key} className="side-confed">
        <a href={worldHref(confed.key)} className={`side-confed-head${selected === confed.key ? ' is-selected' : ''}`} aria-current={selected === confed.key ? 'page' : undefined}>
          <span className="side-confed-code">{confed.code}</span>
          <span className="side-confed-region">{confed.region}</span>
          {empty && <span className="side-nation-tag is-flag">build it</span>}
        </a>
        {built.map((n) => <NationLink key={n.key} nation={n} selected={n.key === selected} />)}
        {unbuilt.map((n) => <NationLink key={n.key} nation={n} selected={n.key === selected} />)}
        {needle === '' && confed.unbuilt.length > 0 && (
          <button type="button" className="side-more" onClick={() => toggle(confed.key)} aria-expanded={expanded}>
            {expanded ? 'Hide' : 'Show'} {plural(confed.unbuilt.length, 'country', 'countries')} not built yet
          </button>
        )}
      </section>
    );
  });

  return (
    <aside className="sidebar" aria-label="Countries">
      <label className="side-label" htmlFor="nation-search">Find a country</label>
      <input
        id="nation-search"
        className="side-search"
        type="search"
        placeholder="England, Egypt..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      {needle === '' && world.international.length > 0 && (
        <a href={worldHref(INTERNATIONAL)} className={`side-nation${selected === INTERNATIONAL ? ' is-selected' : ''}`} aria-current={selected === INTERNATIONAL ? 'page' : undefined}>
          <span className="side-nation-name">International</span>
          <span className="side-nation-tag">{plural(world.international.length, 'comp')}</span>
        </a>
      )}
      {blocks}
      {needle !== '' && shown === 0 && <p className="side-none">No country matches "{query.trim()}".</p>}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// pyramid
// ---------------------------------------------------------------------------

/** Where a knockout competition opens: its bracket when it has one. */
type KnockoutHref = (path: string) => string;

function LeagueBox({ league, level, knockoutHref }: { league: LeagueCard; level: number; knockoutHref: KnockoutHref }): ReactNode {
  return (
    <div className="tier-card">
      <div className="tier-head">
        {level > 0 && <span className="tier-badge">TIER {level}</span>}
        <a className="tier-name stretched" href={competitionHref(league.comp.path)}>{league.comp.name}</a>
        {league.leagueType && <span className="chip">{league.leagueType}</span>}
        <span className="tier-meta">
          <Dotted parts={[plural(league.clubs, 'club'), league.matchdays > 0 && plural(league.matchdays, 'matchday')]} />
        </span>
        {league.notes.length > 0 && <span className="tier-note">{league.notes.join(' · ')}</span>}
      </div>
      {league.groups.map((group, i) => (
        <div className="dots-row" key={i}>
          {group.title !== '' && <span className="dots-title">{group.title}</span>}
          <span className="dots" role="img" aria-label={`${group.dots.length} places${group.title === '' ? '' : ` in ${group.title}`}`}>
            {group.dots.map((dot) => <ToneDot key={dot.position} tone={dot.tone} title={dot.title} />)}
          </span>
        </div>
      ))}
      {league.playoffs.length > 0 && (
        <div className="tier-links">
          {league.playoffs.map((p) => (
            <a key={p.path} className="chip chip-link raised" href={knockoutHref(p.path)}>Play-off: {p.name}</a>
          ))}
        </div>
      )}
    </div>
  );
}

function Pyramid({ tiers, links, knockoutHref }: { tiers: Tier[]; links: TierLink[]; knockoutHref: KnockoutHref }): ReactNode {
  return (
    <div className="pyramid">
      {tiers.map((tier, i) => {
        const link = links.find((l) => l.upper === tier.level);
        return (
          <div key={tier.level} className="tier" style={{ marginInline: `${Math.min(i, 4) * 24}px` }}>
            <div className="tier-row">
              {tier.leagues.map((league) => <LeagueBox key={league.comp.path} league={league} level={tier.level} knockoutHref={knockoutHref} />)}
            </div>
            {link && (
              <div className="tier-link">
                {link.down !== null && <span className="tier-down"><span aria-hidden="true">▼</span> {link.down}</span>}
                {link.up !== null && <span className="tier-up"><span aria-hidden="true">▲</span> {link.up}</span>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CupBox({ cup, href }: { cup: CupCard; href: string }): ReactNode {
  return (
    <a className="cup-card" href={href}>
      <div className="cup-head">
        <span className="cup-name">{cup.comp.name}</span>
        {cup.comp.type === 'SUPERCUP' && <span className="chip">{cup.comp.typeLabel}</span>}
      </div>
      {cup.who !== '' && <div className="cup-who">{cup.who}</div>}
      <div className="cup-detail">{cup.detail}</div>
      {cup.tiers.some(Boolean) && (
        <div className="cup-bars" role="img" aria-label={`Tiers that enter: ${cup.tiers.map((on, i) => (on ? i + 1 : null)).filter((n) => n !== null).join(', ') || 'none'}`}>
          {cup.tiers.map((on, i) => <span key={i} className={`cup-bar${on ? ' is-on' : ''}`} />)}
        </div>
      )}
    </a>
  );
}

function CompGrid({ comps }: { comps: readonly CompRef[] }): ReactNode {
  return (
    <div className="comp-grid">
      {comps.map((comp) => (
        <a key={comp.path} className="comp-card" href={competitionHref(comp.path)}>
          <span className="comp-card-name">{comp.name}</span>
          <span className="comp-card-type">{comp.typeLabel}{comp.women ? ' · women' : ''}</span>
        </a>
      ))}
    </div>
  );
}

const LEGEND_ORDER: readonly Tone[] = ['champion', 'promotion', 'playoff', 'knockout', 'knockout-soft', 'continental-1', 'continental-2', 'relegation-playoff', 'relegation'];

function NationPage({ ctx, nation, knockoutHref, project }: { ctx: Ctx; nation: NationVM; knockoutHref: KnockoutHref; project: ProjectHandle | undefined }): ReactNode {
  const { counts } = nation;
  // A country the project added has its panel here: how it is made, and the way on to the Builder.
  const own = project ? projectNationAt(project.state, nation.entry.key) : null;
  const ownPanel = project && own ? <ProjectNationPanel ctx={ctx} nation={own} project={project} /> : null;
  if (!nation.entry.inCompdata || nation.entry.empty) {
    return (
      <main className="world-main">
        <header className="page-head">
          <h1>{nation.entry.name}</h1>
          <p className="page-sub"><Dotted parts={[nation.confed.code, nation.confed.region, 'no competitions yet']} /></p>
        </header>
        <div className="empty-state">
          <p className="empty-title">Nothing to play here yet.</p>
          {nation.entry.inCompdata ? (
            <p>{nation.entry.name} is in compobj but has no competitions under it.</p>
          ) : (
            <p>
              {nation.entry.name} is in the database (nation id {nation.entry.nationId}{nation.iso ? `, ${nation.iso}` : ''}) but not in compdata.
            </p>
          )}
          {!nation.entry.inCompdata && (
            <p>
              Building it takes a nation row under {nation.confed.code || 'its confederation'} in compobj, the settings the existing nations carry
              and 12 weather rows. A league you then build under it is written into FET&apos;s leagues table by CompForge, with the clubs you give it.
            </p>
          )}
        </div>
        {!nation.entry.inCompdata && project && nation.entry.nationId !== null && <BuildNationPanel ctx={ctx} nationId={nation.entry.nationId} project={project} />}
        {ownPanel}
      </main>
    );
  }

  const present = new Set([...nation.tiers, ...nation.women].flatMap((t) => t.leagues.flatMap((l) => l.groups.flatMap((g) => g.dots.map((d) => d.tone)))));
  const legend = LEGEND_ORDER.filter((tone) => present.has(tone));
  return (
    <main className="world-main">
      <header className="page-head">
        <h1>{nation.entry.name}</h1>
        <p className="page-sub">
          <Dotted parts={[
            plural(counts.leagues, 'league'),
            counts.cups > 0 && plural(counts.cups, 'cup'),
            counts.playoffs > 0 && plural(counts.playoffs, 'play-off'),
            counts.clubs > 0 && plural(counts.clubs, 'club'),
          ]} />
        </p>
      </header>

      <div className="europe">
        <span className="europe-label">Continental</span>
        {nation.europe.map((pill) => (
          <a key={pill.comp.path} href={competitionHref(pill.comp.path)} className={`pill tone-${pill.tone}`}>
            <span className="pill-dot" aria-hidden="true" />
            <b>{pill.comp.name}</b>
            <span className="pill-from">{pill.from}</span>
          </a>
        ))}
        {nation.europe.length === 0 && <span className="europe-none">No continental competition in this compdata takes clubs from {nation.entry.name}.</span>}
      </div>

      <div className="world-columns">
        <div className="world-leagues">
          {nation.tiers.length > 0 ? <Pyramid tiers={nation.tiers} links={nation.links} knockoutHref={knockoutHref} /> : <p className="muted">No men's league here.</p>}
          {nation.women.length > 0 && (
            <>
              <h2 className="section-title">Women</h2>
              <Pyramid tiers={nation.women} links={[]} knockoutHref={knockoutHref} />
            </>
          )}
          {nation.others.length > 0 && (
            <>
              <h2 className="section-title">Other competitions</h2>
              <CompGrid comps={nation.others} />
            </>
          )}
        </div>
        {nation.cups.length > 0 && (
          <div className="world-cups">
            <h2 className="section-title">Cups</h2>
            {nation.cups.map((cup) => <CupBox key={cup.comp.path} cup={cup} href={knockoutHref(cup.comp.path)} />)}
            {nation.cups.some((c) => c.tiers.some(Boolean)) && <p className="hint">Bars show which tiers enter each cup. Click anything to open it.</p>}
          </div>
        )}
      </div>

      {nation.tiers.length + nation.women.length > 0 && (
        <Legend tones={legend}>
          <span className="legend-note">
            One dot per place. European places are not coloured: compdata hands them out by country coefficient rank, and the rank is not in these files.
          </span>
        </Legend>
      )}
      {ownPanel}
    </main>
  );
}

function ConfedPage({ confed }: { confed: ConfedEntry }): ReactNode {
  return (
    <main className="world-main">
      <header className="page-head">
        <h1>{confed.code}</h1>
        <p className="page-sub">
          <Dotted parts={[
            confed.longName,
            confed.region,
            plural(confed.nations.length, 'nation'),
            confed.competitions.length > 0 && plural(confed.competitions.length, 'competition'),
          ]} />
        </p>
      </header>
      {confed.competitions.length > 0 && (
        <>
          <h2 className="section-title">Competitions</h2>
          <CompGrid comps={confed.competitions} />
        </>
      )}
      {confed.preseason.length > 0 && (
        <>
          <h2 className="section-title">Pre-season tournaments</h2>
          <CompGrid comps={confed.preseason} />
        </>
      )}
      <h2 className="section-title">Nations</h2>
      {confed.nations.length > 0 ? (
        <div className="comp-grid">
          {confed.nations.map((n) => (
            <a key={n.key} className={`comp-card${n.empty ? ' is-empty' : ''}`} href={worldHref(n.key)}>
              <span className="comp-card-name">{n.name}</span>
              <span className="comp-card-type">{n.empty ? 'build it' : <Dotted parts={[n.tiers > 0 && plural(n.tiers, 'tier'), plural(n.competitions, 'competition')]} />}</span>
            </a>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <p className="empty-title">No nations in compdata yet.</p>
          <p>
            {confed.unbuilt.length > 0
              ? `${plural(confed.unbuilt.length, 'country', 'countries')} of this confederation are in the database. Open them from the sidebar to see what building one takes.`
              : 'The database lists no countries for this confederation either.'}
          </p>
        </div>
      )}
    </main>
  );
}

function InternationalPage({ comps }: { comps: readonly CompRef[] }): ReactNode {
  return (
    <main className="world-main">
      <header className="page-head">
        <h1>International</h1>
        <p className="page-sub">Competitions that sit under no confederation · {plural(comps.length, 'competition')}</p>
      </header>
      <CompGrid comps={comps} />
    </main>
  );
}

export function WorldScreen({ ctx, selected: asked, project }: { ctx: Ctx; selected: string | null; project?: ProjectHandle }): ReactNode {
  const world = useMemo(() => worldView(ctx), [ctx]);
  // A country that was only in the database when it was opened, and has been built since, is shown as built.
  const selected = asked !== null && asked.startsWith('db:') ? (builtNationKey(ctx, Number(asked.slice(3))) ?? asked) : asked;
  let page: ReactNode;
  if (selected === INTERNATIONAL) {
    page = <InternationalPage comps={world.international} />;
  } else {
    const confed = selected === null ? null : confedView(ctx, selected);
    const nation = selected === null || confed ? null : nationView(ctx, selected);
    if (confed) page = <ConfedPage confed={confed} />;
    // A cup or a play-off opens on its bracket; one without knockout rounds opens on its Competition screen.
    else if (nation) page = <NationPage key={nation.entry.key} ctx={ctx} nation={nation} project={project} knockoutHref={(p) => (hasBracket(ctx, p) ? bracketHref(p) : competitionHref(p))} />;
    else {
      page = (
        <main className="world-main">
          <div className="empty-state">
            <p className="empty-title">{selected === null ? 'Pick a country.' : `Nothing at "${selected}".`}</p>
            <p>Choose a country or a confederation on the left.</p>
          </div>
        </main>
      );
    }
  }
  return (
    <div className="world">
      <Sidebar world={world} selected={selected} />
      {page}
    </div>
  );
}
