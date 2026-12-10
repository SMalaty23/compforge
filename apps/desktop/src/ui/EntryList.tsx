/**
 * Who enters a competition (ENTRY.md §5.2, Samer's paper): an ordered list of ways in, each
 * a fill task of the game. Every row shows the clubs it brings as the files stand, how full
 * the pot is, and whether the row is only a fallback. The order can be changed, because the
 * order matters: each row takes the next free places, and a club that is in already does not
 * come again.
 *
 * Nothing here knows compdata. What a row is and who it brings is `model/entries.ts`, which
 * asks the engine's own seating of the model that is loaded.
 */
import { useState, type ReactNode } from 'react';
import { OWN_TABLE, type FillSpec, type PoolClub } from '@compforge/engine';
import type { Choice } from '../model/builder.ts';
import type { Ctx } from '../model/context.ts';
import {
  copiedFill, copySources, ENTRY_KINDS, entryListView, fillKind, leagueOfFill, nationChoices, newFill, placesKept, tableChoices,
  type EntryRowVM, type FillKind,
} from '../model/entries.ts';
import { plural } from '../model/format.ts';
import { nationPoolView, poolBlocker } from '../model/pools.ts';
import { KitBadge } from './bits.tsx';
import { NumberField, SelectField } from './fields.tsx';
import { TeamPicker } from './TeamPicker.tsx';

type Leagues = readonly (Choice<number> & { clubs: number })[];

const HOLDER: Choice = { value: OWN_TABLE, label: 'Its own table: the holder' };

/** The clubs a row brings, the clubs it passed over, and what the engine says about it. */
export function EntryOutcomeView({ row }: { row: EntryRowVM }): ReactNode {
  const [all, setAll] = useState(false);
  const shown = all ? row.clubs : row.clubs.slice(0, 8);
  return (
    <>
      {row.clubs.length > 0 && (
        <ul className="entry-clubs" aria-label="The clubs it brings as the files stand">
          {shown.map((team) => (
            <li key={`${team.place}:${team.id}`} title={`Place ${team.place} of the pot · team ${team.id}`}><KitBadge club={team} />{team.name}</li>
          ))}
          {row.clubs.length > shown.length && (
            <li><button type="button" className="blink" onClick={() => setAll(true)}>and {row.clubs.length - shown.length} more</button></li>
          )}
        </ul>
      )}
      {row.fallback && <p className="entry-say is-fallback">Fallback: used only if earlier rows come up short.</p>}
      {!row.fallback && row.over > 0 && <p className="entry-say">{plural(row.over, 'more club')} had no place left: the pot was full.</p>}
      {row.passed.length > 0 && (
        <p className="entry-say">Passed over: {row.passed.map((p) => `${p.club.name} (${p.why})`).join(', ')}.</p>
      )}
      {row.state === 'unknown' && <p className="entry-say is-open">{row.why ?? 'The engine has no reading for this row.'} Its competition is left out of the dry run.</p>}
      {row.state === 'unreached' && <p className="entry-say is-open">Not read: a row before it stops this competition.</p>}
      {row.state === 'bad' && <p className="entry-say is-open">This row cannot be applied as it is: the validator says why.</p>}
      {row.state === 'applied' && row.reading === 'paper' && <p className="entry-say">Read as ENTRY.md has it. No test in the game has shown it.</p>}
      {row.state === 'applied' && row.reading === 'own' && (
        <p className="entry-say">
          The nation has more clubs than the row takes, and no file says which come first. These are the dry run&apos;s own pick: the clubs of the
          competition&apos;s own list, then the other lists&apos;, in the order of the file.
        </p>
      )}
    </>
  );
}

/**
 * What a competition adds to the pools of nations (ENTRY.md §2.10), and how to change it. The
 * clubs are the design's own; they are written into teamnationlinks under the competition's
 * own list.
 */
export interface PoolEdit {
  /** The competition's own list: its asset id. */
  list: number;
  /** The clubs it adds, for every nation one of its rows names. */
  clubs: readonly PoolClub[];
  /** Why they cannot be written, when they cannot. */
  error: string | null;
  /** Set the clubs it adds for one nation. */
  onChange: (nation: number, teams: number[]) => void;
}

/**
 * The pool of the nation a row takes clubs of: who the row can take as the files stand, in the
 * order the dry run takes them, and the clubs this competition adds.
 */
export function NationPool({ ctx, comp, nation, pool, leagues }: { ctx: Ctx; comp: string | null; nation: number; pool: PoolEdit; leagues: Leagues }): ReactNode {
  const vm = nationPoolView(ctx, comp, nation, pool.clubs);
  const kind = vm.women ? "women's" : "men's";
  return (
    <div className="pool">
      <span className="bfield-label">The pool of {vm.nationName}: the clubs a row can take, in the order the dry run takes them</span>
      {!vm.live && <span className="muted">Read from the files once the competition is built.</span>}
      {vm.live && vm.entries.length === 0 && (
        <span className="muted">
          No club of {vm.nationName} is in the {kind} club lists of teamnationlinks.txt, so a row for it brings nobody. Add its clubs below.
        </span>
      )}
      {vm.entries.length > 0 && (
        <ol className="tpick-list pool-list" aria-label={`The pool of ${vm.nationName}`}>
          {vm.entries.map((entry, i) => (
            <li key={entry.club.id} title={`Team ${entry.club.id}`}>
              <span className="tpick-n">{i + 1}</span>
              <KitBadge club={entry.club} />
              <span className="tpick-name">{entry.club.name}<small>{entry.added ? `${entry.list} · added here` : entry.list}</small></span>
            </li>
          ))}
        </ol>
      )}
      {pool.error !== null && <p className="entry-say is-open">The clubs added here cannot be written yet: {pool.error}</p>}
      <TeamPicker
        ctx={ctx} teams={vm.added} leagues={leagues} ordered={false} label={`Clubs you add to the pool of ${vm.nationName}`}
        blocked={poolBlocker(ctx, vm.women, vm.added)}
        onChange={(teams) => pool.onChange(nation, [...teams].sort((a, b) => a - b))}
      />
      <p className="bnote">
        A club you add gets a row in teamnationlinks.txt under this competition&apos;s own list (league {pool.list} of leagues.txt, written like the
        game&apos;s own lists). An export writes both tables. Only a team of the database can be added: a club of the game, or one CompForge has
        made. A team has one row, so a club of the game&apos;s own lists stays where it is.
      </p>
    </div>
  );
}

/** The settings of one way in. */
export function FillForm({ ctx, fill, leagues, self, pool, places, onChange }: {
  ctx: Ctx;
  fill: FillSpec;
  leagues: Leagues;
  /** Path of the competition the fill belongs to, when it is built: it is offered as "its own table", not by its path. */
  self: string | null;
  /** The clubs the competition adds to nations' pools, where the form can change them. */
  pool?: PoolEdit | undefined;
  /** Places of the pot the row fills: named teams take no more than the places from theirs on. Left out: no limit. */
  places?: number | undefined;
  onChange: (fill: FillSpec) => void;
}): ReactNode {
  // A coefficient row comes with a copy of a stock competition and is left as it is, unless asked.
  const [unlocked, setUnlocked] = useState(false);
  const count = (n: number): number => Math.max(1, n);
  if ('teams' in fill) {
    const room = places === undefined ? undefined : Math.max(fill.teams.length, places - (fill.firstSlot ?? 1) + 1);
    return (
      <>
        <TeamPicker ctx={ctx} teams={fill.teams} leagues={leagues} {...(room !== undefined ? { max: room } : {})} onChange={(teams) => onChange({ ...fill, teams })} />
        <NumberField
          label="Into the places from" value={fill.firstSlot ?? 1} min={1}
          hint="Named teams take the places you give them (FillWithTeam names the place). Every other row fills the places that are left, in order."
          onChange={(firstSlot) => onChange({ ...fill, firstSlot: count(firstSlot) })}
        />
      </>
    );
  }
  if ('comp' in fill) {
    const kept = placesKept(ctx, fill.comp);
    const tables = [HOLDER, ...tableChoices(ctx, self)];
    return (
      <>
        <SelectField
          label="Its final table of last season" value={fill.comp} choices={tables}
          hint={kept === null ? "The holder comes back: the competition reads last season's table of its own." : kept < fill.places ? `It keeps ${plural(kept, 'place')}: ${plural(fill.places, 'club')} cannot be read from it.` : `It keeps ${plural(kept, 'place')} for next season.`}
          onChange={(comp) => onChange({ ...fill, comp })}
        />
        <NumberField label="Clubs, from the top" value={fill.places} min={1} onChange={(places) => onChange({ ...fill, places: count(places) })} />
        {fill.backupLeague !== undefined && (
          <SelectField
            label="Fallback league" value={fill.backupLeague} choices={leagues}
            hint="For a club that is in already: the best-placed club of this league that is not in comes."
            onChange={(backupLeague) => onChange({ ...fill, backupLeague })}
          />
        )}
      </>
    );
  }
  if ('top' in fill) {
    return (
      <>
        <SelectField label="League" value={fill.league} choices={leagues} onChange={(league) => onChange({ ...fill, league })} />
        <div className="bgrid">
          <NumberField label="Clubs, the next of its table" value={fill.top} min={1} onChange={(top) => onChange({ ...fill, top: count(top) })} />
          <NumberField label="Most of its country" value={fill.cap} min={1} onChange={(cap) => onChange({ ...fill, cap: count(cap) })} />
        </div>
      </>
    );
  }
  if ('nation' in fill) {
    return (
      <>
        <div className="bgrid">
          <SelectField label="Nation" value={fill.nation} choices={nationChoices(ctx)} onChange={(nation) => onChange({ ...fill, nation })} />
          <NumberField label="Clubs" value={fill.clubs} min={1} onChange={(clubs) => onChange({ ...fill, clubs: count(clubs) })} />
        </div>
        {pool && <NationPool ctx={ctx} comp={self} nation={fill.nation} pool={pool} leagues={leagues} />}
      </>
    );
  }
  if ('coefficientRank' in fill || 'seasonCoefficientRank' in fill) {
    if (!unlocked) {
      return (
        <p className="bnote">
          Copied with its competition and left as it is: no file says which rank a country holds, so nothing can be shown for it.{' '}
          <button type="button" className="blink" onClick={() => setUnlocked(true)}>Edit anyway</button>
        </p>
      );
    }
    return 'coefficientRank' in fill ? (
      <div className="bgrid">
        <NumberField label="Country rank" value={fill.coefficientRank} min={1} onChange={(coefficientRank) => onChange({ ...fill, coefficientRank: count(coefficientRank) })} />
        <NumberField label="Clubs" value={fill.clubs} min={1} onChange={(clubs) => onChange({ ...fill, clubs: count(clubs) })} />
        <NumberField label="Most of its country" value={fill.cap} min={1} onChange={(cap) => onChange({ ...fill, cap: count(cap) })} />
      </div>
    ) : (
      <div className="bgrid">
        <NumberField label="Country rank, one season" value={fill.seasonCoefficientRank} min={1} onChange={(seasonCoefficientRank) => onChange({ ...fill, seasonCoefficientRank: count(seasonCoefficientRank) })} />
        <NumberField label="Clubs" value={fill.clubs} min={1} onChange={(clubs) => onChange({ ...fill, clubs: count(clubs) })} />
      </div>
    );
  }
  const clubs = leagues.find((l) => l.value === fill.league)?.clubs;
  return (
    <SelectField
      label="League" value={fill.league} choices={leagues}
      hint={clubs === undefined ? undefined : `${plural(clubs, 'club')} in the database. They come in the order of the table as the season starts; a pot with fewer places takes the top.`}
      onChange={(league) => onChange({ ...fill, league })}
    />
  );
}

export interface EntryListProps {
  ctx: Ctx;
  /** What the list fills, in a few words: "Who enters". */
  legend: string;
  /** Path of the pot once its competition is built: who each row brings is read from it. */
  pot: string | null;
  /** Places the pot has, as the format says. */
  places: number;
  fills: readonly FillSpec[];
  leagues: Leagues;
  /** Paths of the design's own competitions, the one this list fills first. Their rows are not offered for copying. */
  own: readonly string[];
  /** The clubs the competition adds to nations' pools: shown and changed on a "clubs of a nation" row. */
  pool?: PoolEdit | undefined;
  onChange: (fills: FillSpec[]) => void;
}

/** The places named teams take: a new row of them starts after the last place another one names. */
function nextNamedPlace(fills: readonly FillSpec[]): number {
  return Math.max(1, ...fills.map((f) => ('teams' in f ? (f.firstSlot ?? 1) + f.teams.length : 1)));
}

export function EntryList({ ctx, legend, pot, places, fills, leagues, own, pool, onChange }: EntryListProps): ReactNode {
  const [open, setOpen] = useState<number | null>(null);
  const vm = entryListView(ctx, pot, fills);
  const self = own[0] ?? null;
  const sources = copySources(ctx, own);
  const swap = (i: number, by: -1 | 1): void => {
    const next = [...fills];
    const [row] = next.splice(i, 1);
    next.splice(i + by, 0, row!);
    onChange(next);
    setOpen(open === i ? i + by : open === i + by ? i : open);
  };
  const add = (kind: FillKind): void => {
    const league = [...fills].reverse().map(leagueOfFill).find((l) => l !== null) ?? leagues[0]?.value ?? 0;
    const fill = newFill(kind, { league, comp: tableChoices(ctx, self)[0]?.value ?? '', nation: nationChoices(ctx)[0]?.value ?? 0 });
    if ('teams' in fill) {
      // Named teams go first, as in stock: they name their places, and the rows after them fill what is left.
      const at = fills.reduce((last, f, i) => ('teams' in f ? i + 1 : last), 0);
      onChange([...fills.slice(0, at), { ...fill, firstSlot: nextNamedPlace(fills) }, ...fills.slice(at)]);
      setOpen(at);
    } else {
      onChange([...fills, fill]);
      setOpen(fills.length);
    }
  };
  const full = vm.live && vm.places !== null && vm.filled >= vm.places;
  return (
    <fieldset className="bgroup entries">
      <legend>{legend}{vm.live ? `: ${vm.filled} of ${vm.places} places` : `: a pot of ${places}`}</legend>
      {vm.live && vm.places !== null && (
        <div className={`entry-meter${full ? ' is-full' : ''}`} role="img" aria-label={`${vm.filled} of ${vm.places} places have a club as the files stand`}>
          <i style={{ width: `${vm.places === 0 ? 0 : Math.min(100, (100 * vm.filled) / vm.places)}%` }} />
        </div>
      )}
      {fills.length === 0 && <p className="bnote">Nobody enters yet. Add a way in below.</p>}
      {vm.rows.map((row, i) => (
        <div key={i} className={`entry${row.fallback ? ' is-fallback' : ''}`}>
          <div className="bwire">
            <button type="button" className="bwire-text" aria-expanded={open === i} title={`${row.action}: click to change it`} onClick={() => setOpen(open === i ? null : i)}>
              <b>{row.label}</b> {row.words}
            </button>
            <button type="button" className="bstep" aria-label="Earlier" title="Earlier" disabled={i === 0} onClick={() => swap(i, -1)}>↑</button>
            <button type="button" className="bstep" aria-label="Later" title="Later" disabled={i === fills.length - 1} onClick={() => swap(i, 1)}>↓</button>
            <button
              type="button" className="bremove" aria-label="Take this way in out" title="Take this way in out"
              onClick={() => {
                onChange(fills.filter((_, k) => k !== i));
                setOpen(null);
              }}
            >
              ×
            </button>
          </div>
          <EntryOutcomeView row={row} />
          {open === i && (
            <div className="entry-form">
              <FillForm ctx={ctx} fill={fills[i]!} leagues={leagues} self={self} pool={pool} places={places} onChange={(fill) => onChange(fills.map((f, k) => (k === i ? fill : f)))} />
            </div>
          )}
        </div>
      ))}
      {!vm.live && fills.length > 0 && <p className="bnote">The clubs are shown once it is built.</p>}
      <div className="entry-add">
        <select
          className="bchip-add" value="" aria-label="Add a way in"
          onChange={(e) => {
            if (e.currentTarget.value !== '') add(e.currentTarget.value as FillKind);
          }}
        >
          <option value="">+ add a way in</option>
          {ENTRY_KINDS.filter((k) => k.cloneOnly !== true).map((k) => <option key={k.kind} value={k.kind} title={k.about}>{k.label}</option>)}
        </select>
        {sources.length > 0 && (
          <select
            className="bchip-add" value="" aria-label="Copy the rows of a competition"
            onChange={(e) => {
              const copied = e.currentTarget.value === '' ? null : copiedFill(ctx, e.currentTarget.value);
              if (copied) {
                onChange(copied);
                setOpen(null);
              }
            }}
          >
            <option value="">Copy the rows of...</option>
            {sources.map((s) => <option key={s.path} value={s.path}>{s.label}</option>)}
          </select>
        )}
      </div>
      <p className="bnote">
        The order matters: each row takes the next free places, and a club that is in already does not come again. Copying takes the place of
        every row here.
      </p>
    </fieldset>
  );
}

/** For the kinds a block form shows by name. */
export function kindLabel(fill: FillSpec): string {
  return ENTRY_KINDS.find((k) => k.kind === fillKind(fill))!.label;
}
