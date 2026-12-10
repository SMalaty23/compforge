/**
 * Reading a country from the Import screen (Samer, 9 Dec 2026: the scraper "NEEDS TO BE APART OF COMPFORGE"; a country
 * with no seed is "Found, I confirm").
 *
 * "Read a country" (`#/import/read`, `#/import/read/SA`): pick a country the scraper knows by its code. One that has a
 * seed is read by it. For any other, CompForge finds its leagues on Wikipedia (the list of the top-division clubs of
 * its confederation, then each league's article, `find`), offers them ticked or not, and reads the ones Samer confirms;
 * he can type another league's article too. Its clubs' crests are read after its leagues. The seed is kept next to the
 * world database once the country is loaded, so "Check for updates" reads it again.
 *
 * On a country's own page: read it again, and its clubs' crests. In the sidebar: a bundle written by hand, and the
 * readings that are kept. The layout and the words are Claude's.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { WorldData } from '@compforge/engine';
import { fold, plural } from '../model/format.ts';
import { importHref } from '../router.ts';
import {
  crawlPages, crestClubs, foundPages, PAGES_A_CREST, pagesWords, type FoundLeague, type FoundLeagues, type LeagueArticle, type OfferedCountry, type Snapshots,
} from '../workspace/world.ts';
import { ReadButton, readingIs, type ScraperUi } from './Reading.tsx';
import { whenText } from './Simplify.tsx';

/** `#/import/read`, and a country picked there. The word is lower case: a country's code never is. */
export const READ_PAGE = 'read';
export const readCountryHref = (code: string | null = null): string => (code === null ? `#/import/${READ_PAGE}` : `#/import/${READ_PAGE}/${encodeURIComponent(code)}`);

/** A league as the page lists it: found by the scraper, or typed. */
interface Offered {
  article: string;
  name: string;
  tier: number | null;
  tierSaid: boolean;
  clubs: number | null;
  /** How it came: found on the list, found below another league, the country's seed, or typed. */
  via: FoundLeague['via'] | 'seed' | 'typed';
}

/** A league's article as the scraper is given it: its level only where its page does not say it. */
export const articleOf = (league: Pick<Offered, 'article' | 'tier' | 'tierSaid'>): LeagueArticle =>
  (league.tierSaid || league.tier === null ? { article: league.article } : { article: league.article, tier: league.tier });

/** A title as the scraper's seeds take one: no address, none of the marks a title cannot have. */
export const isArticleTitle = (title: string): boolean => title.trim() !== '' && title.length <= 200 && !/[?#[\]{}|<>]/.test(title) && !title.includes('://');

const wikiUrl = (article: string): string => `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}`;

const VIA_WORDS: Readonly<Record<Offered['via'], string>> = {
  list: 'the top league, by Wikipedia\'s list of its confederation',
  below: 'the league below, by its article',
  seed: 'its seed',
  typed: 'typed by you',
};

// ---------------------------------------------------------------------------
// the page
// ---------------------------------------------------------------------------

function Picker({ countries, world }: { countries: readonly OfferedCountry[]; world: WorldData | null }): ReactNode {
  const [query, setQuery] = useState('');
  const needle = fold(query.trim());
  const shown = countries.filter((c) => needle === '' || fold(c.name).includes(needle) || fold(c.id).includes(needle));
  const inFile = new Set((world?.competitions ?? []).map((c) => c.countryId));
  return (
    <section className="imp-plan" aria-label="Pick a country">
      <label className="nat-field">
        <span>Find a country</span>
        <input type="search" value={query} placeholder="Saudi Arabia, SA..." onChange={(e) => setQuery(e.currentTarget.value)} autoComplete="off" spellCheck={false} />
      </label>
      {countries.length === 0 && <p className="muted">The countries the scraper knows are being read...</p>}
      <div className="read-country-list">
        {shown.slice(0, needle === '' ? 400 : 120).map((c) => (
          <a key={c.id} href={readCountryHref(c.id)}>
            <span>{c.name}</span>
            <span className="muted">{[inFile.has(c.id) && 'read', c.seed !== null && 'seed', c.confederation ?? c.id].filter(Boolean).join(' · ')}</span>
          </a>
        ))}
      </div>
      {needle !== '' && shown.length === 0 && <p className="side-none">No country matches &quot;{query.trim()}&quot;.</p>}
    </section>
  );
}

/** The leagues found or typed, each to tick, and another to type. */
function LeagueChoice({ offered, ticked, onTick, onType }: {
  offered: readonly Offered[]; ticked: ReadonlySet<string>; onTick: (article: string, on: boolean) => void; onType: (article: string) => void;
}): ReactNode {
  const [typed, setTyped] = useState('');
  const good = isArticleTitle(typed);
  return (
    <>
      <ul className="read-leagues">
        {offered.map((l) => (
          <li key={l.article}>
            <label>
              <input type="checkbox" checked={ticked.has(l.article)} onChange={(e) => onTick(l.article, e.currentTarget.checked)} />
              <span>
                <b>{l.name}</b>
                <span className="muted">
                  {' · '}{[l.tier !== null && `level ${l.tier}${l.tierSaid || l.via === 'typed' || l.via === 'seed' ? '' : ' (its article does not say it)'}`, l.clubs !== null && plural(l.clubs, 'club'), VIA_WORDS[l.via]].filter(Boolean).join(' · ')}
                  {' · '}<a href={wikiUrl(l.article)} target="_blank" rel="noreferrer">its article</a>
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="read-type">
        <input
          type="text" value={typed} placeholder="Another league's article on Wikipedia, e.g. Saudi First Division League" aria-label="Another league's article"
          onChange={(e) => setTyped(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && good) {
              onType(typed.trim());
              setTyped('');
            }
          }}
        />
        <button type="button" className="imp-btn is-quiet" disabled={!good} onClick={() => { onType(typed.trim()); setTyped(''); }}>Add it</button>
      </div>
      {typed.trim() !== '' && !good && <p className="hint">An article is given by its title, as Wikipedia writes it at the top of the article: not an address.</p>}
    </>
  );
}

function Picked({ country, scraper, world }: { country: OfferedCountry; scraper: ScraperUi; world: WorldData | null }): ReactNode {
  const { state } = scraper;
  const findAsk = { kind: 'find' as const, country: country.id };
  const justFound = readingIs(state, findAsk) && state.step === 'done' ? state.found ?? null : null;
  // What was found stays on screen while the country is read: the reading of the moment is then another one.
  const [kept, setKept] = useState<FoundLeagues | null>(null);
  useEffect(() => {
    if (justFound !== null) setKept(justFound);
  }, [justFound]);
  const found = justFound ?? kept;
  const [typed, setTyped] = useState<Offered[]>([]);
  const { leagues } = country;
  const offered = useMemo<Offered[]>(() => {
    const out: Offered[] = found !== null
      ? found.leagues.map((l) => ({ ...l }))
      : leagues.map((article): Offered => ({ article, name: article, tier: null, tierSaid: true, clubs: null, via: 'seed' }));
    for (const t of typed) if (!out.some((o) => o.article === t.article)) out.push(t);
    return out;
  }, [found, leagues, typed]);
  // The top league is ticked, and the seed's; a league below is Samer's to tick.
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const isTicked = (l: Offered): boolean => ticks.get(l.article) ?? (l.via === 'list' || l.via === 'seed' || l.via === 'typed');
  const ticked = offered.filter(isTicked);
  // A new finding starts with its own ticks.
  const foundAt = useRef<string | null>(null);
  useEffect(() => {
    if (justFound !== null && state.started !== foundAt.current) {
      foundAt.current = state.started;
      setTicks(new Map());
    }
  }, [justFound, state.started]);

  const inFile = (world?.competitions ?? []).some((c) => c.countryId === country.id);
  const sameAsSeed = country.seed !== null && found === null && typed.length === 0 && ticks.size === 0;
  const readAsk = {
    kind: 'country' as const, country: country.id, crests: true, again: inFile,
    leagues: sameAsSeed ? null : ticked.map(articleOf),
  };
  const pages = sameAsSeed && inFile
    ? crawlPages(world, [country.id]) + crestClubs(world, [country.id]) * PAGES_A_CREST
    : foundPages(ticked.map((l) => ({ clubs: l.clubs })), true);
  const done = readingIs(state, readAsk) && state.step === 'done';
  return (
    <section className="imp-plan read-country" aria-label={`Read ${country.name}`}>
      <h3 className="budget-title">{country.name}: its leagues from Wikipedia</h3>
      {country.seed !== null && (
        <p>
          Its seed names {country.leagues.length === 0 ? 'no league' : country.leagues.join(', ')}
          {country.seed === 'tools' ? ' (it comes with CompForge)' : ' (kept next to the world database when it was read)'}.
          {inFile ? ` The world database has read ${country.name} before: reading it again asks for every page again.` : ''}
        </p>
      )}
      <ReadButton
        scraper={scraper} ask={findAsk} label={country.seed !== null ? 'Find its leagues on Wikipedia again' : 'Find its leagues on Wikipedia'}
        cost={`From Wikipedia: the list of the top-division clubs of ${country.confederation ?? 'its confederation'} (one page for all its countries, kept on this PC after the first time), then the article of its top league and of each league below it: ${pagesWords(4)}.`}
        disabled={country.confederation === null ? `${country.name} has no confederation Wikipedia keeps such a list for. Type its league's article below.` : null}
        done={justFound !== null ? <span className="muted">{justFound.leagues.length === 0 ? 'Nothing was found.' : `Found ${plural(justFound.leagues.length, 'league')}${justFound.section !== null && justFound.section !== country.name ? `, under "${justFound.section}"` : ''}: tick the ones to read.`}</span> : undefined}
      />
      {found !== null && found.notes.map((note) => <p key={note} className="imp-note is-warn">{note}</p>)}
      <LeagueChoice
        offered={offered} ticked={new Set(ticked.map((l) => l.article))}
        onTick={(article, on) => setTicks(new Map(ticks).set(article, on))}
        onType={(article) => setTyped([...typed.filter((t) => t.article !== article), { article, name: article, tier: null, tierSaid: true, clubs: null, via: 'typed' }])}
      />
      <ReadButton
        scraper={scraper} ask={readAsk} primary
        label={`Read ${country.name}: ${plural(ticked.length, 'league')}, then its clubs' crests`}
        cost={`From Wikipedia: each league's article, its season that is on and the one before, every club's page, then each club's crest: ${pagesWords(pages)}.`}
        disabled={ticked.length === 0 ? 'Tick a league to read, or type its article.' : null}
        done={done ? <span><a href={importHref(country.id)}>Open {country.name}</a> to see what was read and import its leagues.</span> : undefined}
      />
      <p className="hint">
        Nothing goes into your project here: what is read goes into the world database, and a league goes into the game only when you import it under {country.name}.
        Once {country.name} is read, its seed is kept next to the world database, so &quot;Check for updates&quot; reads it again.
      </p>
    </section>
  );
}

/** The "Read a country" page of the Import screen. */
export function ReadCountryPage({ scraper, world, code, note }: { scraper: ScraperUi; world: WorldData | null; code: string | null; note?: ReactNode }): ReactNode {
  const country = code === null ? null : scraper.offer.countries.find((c) => c.id === code) ?? null;
  return (
    <main className="world-main">
      <header className="page-head">
        <h1>Read a country</h1>
        <p className="page-sub">Its leagues, clubs and crests, from Wikipedia into the world database</p>
      </header>
      {note}
      {scraper.cannot !== null && <p className="imp-note is-warn">{scraper.cannot}</p>}
      {code !== null && country === null && scraper.offer.countries.length > 0 && <p className="imp-note is-warn">The scraper knows no country with the code {code}. Pick one below.</p>}
      {country !== null ? (
        <>
          <p><a href={readCountryHref()}>← Another country</a></p>
          <Picked key={country.id} country={country} scraper={scraper} world={world} />
        </>
      ) : (
        <Picker countries={scraper.offer.countries} world={world} />
      )}
    </main>
  );
}

// ---------------------------------------------------------------------------
// on a country's own page, and in the sidebar
// ---------------------------------------------------------------------------

/** A country of the world database: read its leagues again, and its clubs' crests. */
export function CountryReading({ scraper, world, code, name, crests }: {
  scraper: ScraperUi; world: WorldData; code: string; name: string;
  /** How many of its clubs have a crest read from Wikipedia, and how many clubs it has; null while the crests are not read. */
  crests: { read: number; clubs: number } | null;
}): ReactNode {
  const offered = scraper.offer.countries.find((c) => c.id === code) ?? null;
  const clubs = crestClubs(world, [code]);
  const readAgain = offered?.seed != null
    ? (
      <ReadButton
        scraper={scraper} ask={{ kind: 'country', country: code, leagues: null, crests: false, again: true }} label={`Read ${name} again`}
        cost={`From Wikipedia: its leagues again, every page asked for again: ${pagesWords(crawlPages(world, [code]))}. "Check for updates" above reads every country that has a seed.`}
      />
    )
    : <p className="hint">{name} has no seed: it came in as a bundle written by hand. <a href={readCountryHref(code)}>Read it from Wikipedia</a> to give it one.</p>;
  return (
    <details className="read-fold imp-plan" aria-label={`Read ${name} from Wikipedia`}>
      <summary>From Wikipedia: read {name} again, and its clubs&apos; crests{crests !== null ? ` (${crests.read} of ${crests.clubs} with a crest)` : ''}</summary>
      {readAgain}
      <ReadButton
        scraper={scraper} ask={{ kind: 'crests', countries: [code], again: crests !== null && crests.read > 0 }}
        label={crests !== null && crests.read > 0 ? 'Read its clubs\' crests again' : 'Read its clubs\' crests'}
        cost={`From Wikipedia: the crest at the top of each club's page, ${plural(clubs, 'club')}: ${pagesWords(clubs * PAGES_A_CREST)}. A crest goes into the kit library only when you press "Use it as its crest" on the Kits screen.`}
      />
    </details>
  );
}

/** The sidebar's part: read a country, load a bundle, and the readings that are kept. */
export function SidebarReading({ scraper, snapshots }: { scraper: ScraperUi; snapshots: Snapshots | null }): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const kept = snapshots?.kept ?? [];
  const busy = scraper.state.step === 'running';
  return (
    <div className="imp-read-side">
      <a className="imp-btn is-quiet" href={readCountryHref()}>+ Read a country</a>
      <button type="button" className="more" disabled={scraper.onLoad === null || busy} onClick={() => input.current?.click()} title="A bundle file written by hand (tools/scraper/README.md): the scraper checks it before anything is loaded">
        Load a bundle file...
      </button>
      <input
        ref={input} type="file" accept=".json,application/json" hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) scraper.onLoad?.(file);
          e.currentTarget.value = '';
        }}
      />
      {kept.length > 0 && (
        <details className="read-fold">
          <summary>{plural(kept.length, 'reading')} kept</summary>
          <ul className="imp-readings">
            {[...kept].reverse().map((s) => (
              <li key={s.id} title={s.id}>
                {whenText(s.taken)}{s.id === snapshots?.current ? ' · the file is as this one' : ''}
                <span className="muted"> · {s.what}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
