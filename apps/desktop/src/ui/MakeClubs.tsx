/**
 * Making the clubs of an imported league that the game does not have (CLAUDE.md sections 4B
 * and 9). Samer decided that CompForge makes them through FET's tables: each like a club of
 * the game, with the players of its squad list under their real names.
 *
 * The panel lists what would be made and like which club, makes them at one click, and
 * lists what was made with what stayed the like-club's. The tables a club has rows in (the
 * squads, about 12 MB) are read the first time a club is made.
 *
 * A made club's rival is picked here (Samer asked for real rivals on 4 Dec 2026; the source
 * names none): among the clubs of its league, with the rule's choice until somebody picks.
 * So is the club whose place of last season it takes, for a club that was not in the league
 * last season (Samer, 4 Dec 2026: a club that came out of a merger takes the place of the
 * club it came out of).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { FILLER_CLUB_SIZE, missingClubTables, type WorldData } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { ordinal, plural } from '../model/format.ts';
import {
  fillClubs, madePlayers, makeClubs, planClubs, rateClubs, setClubRating, setLastAs, setLevel, setRival, unmakeClubs, type ClubsPlan, type ClubToMake, type FillResult,
  type LevelChoice, type LikeChoice, type MadePlayer, type MadeRow, type RateResult,
} from '../project/clubs.ts';
import type { MadeClub, ProjectState } from '../project/design.ts';
import { builderHref } from '../router.ts';
import type { ProjectHandle } from './NationBuild.tsx';

const fmt = (n: number): string => n.toLocaleString('en-GB');

const likeLabel = (club: LikeChoice): string => `${club.name}${club.overall === null ? '' : ` · ${club.overall}`}`;

/** "20000 to 20019", or the one id. */
const span = (ids: readonly number[]): string => {
  const [low, high] = [Math.min(...ids), Math.max(...ids)];
  return low === high ? String(low) : `${low} to ${high}`;
};

/** What the source gives a club, in a few words. Where its list has nobody, and up to 27 players, it gets fillers (Samer, 10 Dec 2026). */
function sourceGives(row: ClubToMake): string {
  const squad = row.listed === 0
    ? `no squad list: ${FILLER_CLUB_SIZE} fillers`
    : `${plural(row.listed, 'player')} on its squad list${row.listed < FILLER_CLUB_SIZE ? `, fillers up to ${FILLER_CLUB_SIZE}` : ''}`;
  const lacks = [!row.colors && 'colours', !row.founded && 'founding year'].filter((w): w is string => typeof w === 'string');
  return lacks.length === 0 ? squad : `${squad}; no ${lacks.join(' and no ')}`;
}

function ToMake({ plan, likes, onLike }: { plan: ClubsPlan; likes: ReadonlyMap<string, number>; onLike: (club: string, like: number) => void }): ReactNode {
  return (
    <table className="mk-table">
      <thead>
        <tr>
          <th className="mk-place" scope="col" title="Its place in the league's table as the season starts">#</th>
          <th scope="col">Club</th>
          <th scope="col">Made like</th>
          <th scope="col">From the source</th>
        </tr>
      </thead>
      <tbody>
        {plan.toMake.map((row) => {
          const like = likes.get(row.id) ?? row.like;
          return (
            <tr key={row.id}>
              <td className="mk-place">{row.place}</td>
              <th scope="row">{row.name}</th>
              <td>
                {plan.choices.length === 0 ? <span className="muted">no club to make it like</span> : (
                  <select value={like ?? ''} aria-label={`The club of the game ${row.name} is made like`} onChange={(e) => onLike(row.id, Number(e.currentTarget.value))}>
                    {plan.choices.map((c) => <option key={c.id} value={c.id}>{likeLabel(c)}</option>)}
                  </select>
                )}
              </td>
              <td className="mk-about">{sourceGives(row)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A made club's players in a few words: "27 players: 14 of its list, 13 fillers", and the like-club's under their own names, when it has any. */
function squadWords(row: MadeRow): string {
  const kept = row.players - row.listed - row.fillers;
  const parts = [row.listed > 0 ? `${row.listed} of its list` : '', row.fillers > 0 ? plural(row.fillers, 'filler') : '', kept > 0 ? `${kept} the like-club's` : ''].filter((s) => s !== '');
  if (parts.length === 1 && kept > 0) return `${plural(row.players, 'player')}, the like-club's names`;
  if (parts.length === 1 && row.fillers > 0) return `${plural(row.players, 'player')}, all fillers`;
  return `${plural(row.players, 'player')}: ${parts.join(', ')}`;
}

/** What a club's rival is while nobody picks one, with who says so: the first choice of its list. */
function unpickedLabel(row: MadeRow): string {
  const rival = row.unpicked;
  if (rival === null) return 'Not picked';
  if (rival.by === 'named') return `Not picked: ${rival.name}, which has it as its rival`;
  if (rival.by === 'like') return `Not picked: ${rival.name}, made like the rival of ${row.like.name}`;
  return `Not picked: ${rival.name}, the rival of ${row.like.name} in the game`;
}

/** Where a made club finished last season: as the project has it, and what the file says when that is something else. */
function lastLine(row: MadeRow): string {
  if (row.lastPlace === row.lastInFile) {
    if (row.lastPlace === null) return "Last season: the source has no place for it, so the like-club's stays.";
    const where = row.lastLeague !== null ? ` of ${row.lastLeague}, the league it came from` : '';
    return `Last season: ${ordinal(row.lastPlace)}${where}${row.lastPlace === 1 ? ', the champions' : ''}${row.lastFrom ? `, the place of ${row.lastFrom.name}` : ''}.`;
  }
  const file = row.lastInFile === null ? 'the file has no place for it' : `the file has it ${ordinal(row.lastInFile)}`;
  const mine = row.lastPlace === null ? "your project has the like-club's place" : `your project has it ${ordinal(row.lastPlace)}`;
  return `Last season: ${file}, ${mine}. The update list at the top of this screen settles it.`;
}

/** "60–78", the range of a league's team ratings. */
const range = (ratings: readonly number[]): string => (ratings.length === 0 ? 'no clubs' : `${Math.min(...ratings)}–${Math.max(...ratings)}`);
const levelLabel = (l: LevelChoice): string => `${l.name} · ${range(l.ratings)}`;

/** How strong the made league is: the league of the game it is rated like (PLAYERS.md §4.1), and the clubs whose players are not rated yet. */
function Level({ plan, busy, onLevel, onRate }: { plan: ClubsPlan; busy: boolean; onLevel: (level: number) => void; onRate: () => void }): ReactNode {
  const level = plan.level;
  const figures = plan.made.map((row) => row.levelRating).filter((r): r is number => r !== null);
  return (
    <div className="mk-level">
      <label className="mk-rival">
        <span>Ratings like</span>
        <select value={level?.id ?? ''} disabled={busy || plan.levels.length === 0} aria-label="The league of the game the made clubs are rated like" onChange={(e) => onLevel(Number(e.currentTarget.value))}>
          {level === null && <option value="">no league picked</option>}
          {plan.levels.map((l) => <option key={l.id} value={l.id}>{levelLabel(l)}</option>)}
        </select>
        {level !== null && !level.picked && <span className="muted">the league its row is made like</span>}
      </label>
      {level !== null && (
        <p className="muted">
          The made clubs take the team ratings of {level.name}, strongest first, in the order they were made in{figures.length > 0 ? ` (${figures.join(', ')})` : ''}.
          {' '}Each club&apos;s players are rated around it, as the game&apos;s squads are: the eleven about 0.7 above, the bench 3.5 below, the reserves 8.6 below,
          each moved by up to 2 points. A player plays like a real player of his position at his rating, and no two made players have the same one.
        </p>
      )}
      {plan.unrated > 0 && (
        <div className="imp-note is-warn">
          <p>
            {plan.unrated === plan.made.length ? (plan.unrated === 1 ? 'Its players are' : `The players of all ${plan.unrated} clubs are`) : `The players of ${plural(plan.unrated, 'club')} are`}
            {' '}still copies of the like-club&apos;s players, each with one {level?.name ?? 'like-club'} player&apos;s exact abilities.
          </p>
          <button type="button" className="imp-btn is-primary" disabled={busy || level === null} onClick={onRate}>
            {busy ? 'Rating the players...' : `Rate ${plan.unrated === 1 ? 'its players' : `the players of these ${plan.unrated} clubs`}${level === null ? '' : ` like ${level.name}`}`}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Clubs made before fillers (Samer, 10 Dec 2026: "A button"): they keep the like-club's players under their own names where
 * their lists have nobody, until the button gives them fillers.
 */
function FillersNote({ plan, busy, onFill }: { plan: ClubsPlan; busy: boolean; onFill: () => void }): ReactNode {
  if (plan.toFill === 0) return null;
  const kept = plan.made.reduce((n, row) => n + row.players - row.listed - row.fillers, 0);
  const short = plan.made.filter((row) => row.players < FILLER_CLUB_SIZE).length;
  const country = plan.country ?? 'the league\'s country';
  return (
    <div className="imp-note is-warn">
      <p>
        {plan.toFill === 1 ? 'One club was' : `${plan.toFill} clubs were`} made before fillers:
        {kept > 0 ? ` ${plural(kept, 'player')} of ${plan.likeLeague?.name ?? 'the like-clubs'} ${kept === 1 ? 'stands' : 'stand'} where ${kept === 1 ? 'its list has' : 'their lists have'} nobody, under ${kept === 1 ? 'his' : 'their'} own ${kept === 1 ? 'name' : 'names'}` : ''}
        {kept > 0 && short > 0 ? ', and' : ''}
        {short > 0 ? ` ${plural(short, 'club')} ${short === 1 ? 'has' : 'have'} fewer than ${FILLER_CLUB_SIZE} players` : ''}.
        {' '}Fillers are made-up players of {country}: each one&apos;s first and last name come from two different real players of {country}. Such a player
        becomes a filler with the same place, number and rating, and a squad is filled up to {FILLER_CLUB_SIZE}.
      </p>
      <button type="button" className="imp-btn is-primary" disabled={busy} onClick={onFill}>
        {busy ? 'Reading the squads of the game...' : `Give ${plan.toFill === 1 ? 'this club' : `these ${plan.toFill} clubs`} fillers`}
      </button>
    </div>
  );
}

const PLACE_WORD: Readonly<Record<MadePlayer['place'], string>> = { eleven: 'eleven', bench: 'bench', reserve: 'reserve' };

/** A made club's players (PLAYERS.md §4.5): position, rating, potential, age, and the player of the game each plays like. */
function Squad({ players }: { players: readonly MadePlayer[] }): ReactNode {
  if (players.length === 0) return <p className="muted">Its players are listed once the squads of the game are read.</p>;
  return (
    <table className="mk-table mk-squad">
      <thead>
        <tr>
          <th scope="col" className="mk-place" title="Shirt number">#</th>
          <th scope="col">Player</th>
          <th scope="col" title="Main position">Pos</th>
          <th scope="col" title="Eleven, bench or reserve, by the team sheet">Place</th>
          <th scope="col" className="mk-num" title="Overall rating">Rat</th>
          <th scope="col" className="mk-num" title="Potential">Pot</th>
          <th scope="col" className="mk-num" title="Age on 1 July 2026">Age</th>
          <th scope="col">Plays like</th>
        </tr>
      </thead>
      <tbody>
        {players.map((p) => (
          <tr key={p.playerId}>
            <td className="mk-place">{p.number}</td>
            <th scope="row">
              {p.name}
              {p.filler && <span className="mk-filler" title="A made-up player where the squad list has nobody">filler</span>}
            </th>
            <td>{p.position}</td>
            <td className="muted">{PLACE_WORD[p.place]}</td>
            <td className="mk-num">{p.rating ?? '–'}</td>
            <td className="mk-num">{p.potential ?? '–'}</td>
            <td className="mk-num">{p.age ?? '–'}</td>
            <td className="mk-about">
              {p.model === null ? <span className="muted">his like-player, a copy</span> : (
                <>
                  {p.model.name}, {p.model.club}
                  {p.model.rating !== p.rating && p.rating !== null && <span className="muted"> ({p.model.rating}, moved to {p.rating})</span>}
                </>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A made club's rating: what the level gives it, or one typed over it until it is taken back. */
function RatingField({ row, busy, onRating }: { row: MadeRow; busy: boolean; onRating: (rating: number | null) => void }): ReactNode {
  const shown = row.rating ?? row.levelRating;
  const [draft, setDraft] = useState(shown === null ? '' : String(shown));
  useEffect(() => setDraft(shown === null ? '' : String(shown)), [shown]);
  const value = Number(draft);
  const valid = draft.trim() !== '' && Number.isInteger(value) && value >= 1 && value <= 99;
  return (
    <form className="mk-rating" onSubmit={(e) => { e.preventDefault(); if (valid && value !== row.rating) onRating(value); }}>
      <label className="mk-rival">
        <span>Its rating</span>
        <input type="number" min={1} max={99} step={1} value={draft} disabled={busy} aria-label={`The rating of ${row.name}`} onChange={(e) => setDraft(e.currentTarget.value)} />
      </label>
      <button type="submit" className="imp-btn is-quiet" disabled={busy || !valid || value === row.rating}>Rate it so</button>
      {row.ratingTyped ? (
        <>
          <span className="muted">typed{row.levelRating !== null ? `; the level gives it ${row.levelRating}` : ''}</span>
          <button type="button" className="more" disabled={busy} onClick={() => onRating(null)}>Take it back</button>
        </>
      ) : row.rating === null ? (
        <span className="muted">its players are not rated yet</span>
      ) : (
        <span className="muted">what the level gives its place{row.overall !== null && row.overall !== row.rating ? `; its eleven work out to ${row.overall}` : ''}</span>
      )}
    </form>
  );
}

/** A made club, folded or open; its squad is worked out only while it is open. */
function MadeItem({ row, children, players }: { row: MadeRow; children: ReactNode; players: () => readonly MadePlayer[] }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      {children}
      {open && (
        <div className="mk-made-squad">
          <Squad players={players()} />
        </div>
      )}
    </details>
  );
}

function Made({ rows, rivals, left, busy, onRival, onLast, onRating, onRemove, playersOf }: {
  rows: readonly MadeRow[];
  /** The clubs a rival is picked from: the clubs of the league, by name. */
  rivals: readonly { id: number; name: string }[];
  /** The clubs that have left the league, whose place of last season a club can take. */
  left: ClubsPlan['lastFree'];
  /** True while a rating waits for the squads to be read. */
  busy: boolean;
  onRival: (source: string, rival: number | null) => void;
  onLast: (source: string, from: string | null) => void;
  onRating: (source: string, rating: number | null) => void;
  onRemove: (source: string) => void;
  /** A made club's players, as the tables have them. */
  playersOf: (source: string) => readonly MadePlayer[];
}): ReactNode {
  return (
    <ul className="mk-made">
      {rows.map((row) => {
        const picked = row.rival?.picked ? row.rival : null;
        // A rival that was picked is on its list, wherever it plays.
        const choices = picked && !rivals.some((c) => c.id === picked.id) ? [...rivals, { id: picked.id, name: picked.name }] : rivals;
        // Only a club the source has no place for can take another's, and only a place nobody else took.
        const places = row.lastOwn ? [] : left.filter((c) => c.takenBy === null || c.takenBy === row.source);
        return (
          <li key={row.source} className={row.error !== null ? 'is-broken' : undefined}>
            <MadeItem row={row} players={() => playersOf(row.source)}>
              <summary>
                <span className="mk-made-name"><b>{row.name}</b> <span className="mk-code">{row.abbr3}</span></span>
                <span className="mk-made-about">
                  {row.rating === null ? 'not rated' : `rated ${row.rating}${row.ratingTyped ? ' (typed)' : ''}`} · team {row.teamId} · like {row.like.name}
                  {' '}· {row.rival === null ? 'no rival' : `rival ${row.rival.name}${row.rival.picked ? '' : ' (not picked)'}`} · {squadWords(row)}
                </span>
              </summary>
              <div className="mk-made-more">
                {row.error !== null && <p className="mk-error" role="alert">It is not written yet: {row.error}.</p>}
                <RatingField row={row} busy={busy} onRating={(rating) => onRating(row.source, rating)} />
                <label className="mk-rival">
                  <span>Its rival</span>
                  <select
                    value={picked?.id ?? ''} aria-label={`The rival of ${row.name}`}
                    onChange={(e) => onRival(row.source, e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}
                  >
                    <option value="">{unpickedLabel(row)}</option>
                    {choices.filter((c) => c.id !== row.teamId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <p className="muted">{lastLine(row)}</p>
                {places.length > 0 && (
                  <label className="mk-rival">
                    <span>It takes the place of</span>
                    <select
                      value={row.lastFrom?.id ?? ''} aria-label={`The club whose place of last season ${row.name} takes`}
                      onChange={(e) => onLast(row.source, e.currentTarget.value === '' ? null : e.currentTarget.value)}
                    >
                      <option value="">no club</option>
                      {places.map((c) => <option key={c.id} value={c.id}>{c.name}, {ordinal(c.place)} last season</option>)}
                    </select>
                  </label>
                )}
                {row.notes.length > 0 && <ul>{row.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
                <button type="button" className="imp-btn is-quiet" onClick={() => onRemove(row.source)}>Take it out</button>
              </div>
            </MadeItem>
          </li>
        );
      })}
    </ul>
  );
}

/** Something that waits for the squad tables, done with what the render has once they are in. */
type Pending = { kind: 'make' } | { kind: 'rate' } | { kind: 'fill' } | { kind: 'level'; level: number } | { kind: 'rating'; source: string; rating: number | null };

export function MakeClubsPanel({ ctx, world, project, design }: { ctx: Ctx; world: WorldData; project: ProjectHandle; design: string }): ReactNode {
  const { state, working, squads } = project;
  const plan = useMemo(() => planClubs(ctx, state, world, working, design), [ctx, state, world, working, design]);
  const [likes, setLikes] = useState<ReadonlyMap<string, number>>(new Map());
  /** A click that waits for the squad tables. */
  const [pending, setPending] = useState<Pending | null>(null);
  const waiting = pending !== null;
  const [said, setSaid] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const ready = missingClubTables(ctx.db).length === 0;

  const make = (): void => {
    const done = makeClubs(ctx, state, world, working, design, likes);
    if (!done.ok) {
      setSaid({ tone: 'warn', text: done.why });
      return;
    }
    const unrated = done.unrated === undefined ? '' : ` Their players are not rated yet: ${done.unrated}`;
    const fillers = done.fillers > 0 ? ` ${plural(done.fillers, 'filler')} stand where their lists have nobody.` : '';
    setSaid(done.failed.length === 0 && unrated === ''
      ? { tone: 'ok', text: `Made ${plural(done.made, 'club')}, their players rated like ${plan?.level?.name ?? 'the level'}.${fillers}` }
      : { tone: 'warn', text: `Made ${plural(done.made, 'club')}.${fillers}${done.failed.length > 0 ? ` Not made: ${done.failed.map((f) => `${f.name} (${f.why})`).join('; ')}.` : ''}${unrated}` });
    project.onChange(done.state);
  };
  /** What giving fillers did, said on the panel. */
  const filled = (done: FillResult): void => {
    if (!done.ok) {
      setSaid({ tone: 'warn', text: done.why });
      return;
    }
    const what = [done.renamed > 0 ? `${plural(done.renamed, 'player')} under the like-club's names ${done.renamed === 1 ? 'is a filler' : 'are fillers'} now` : '', done.added > 0 ? `${plural(done.added, 'filler')} came in` : '']
      .filter((s) => s !== '').join(', and ');
    const trouble = [...done.failed, ...(done.unrated !== undefined ? [`Not rated: ${done.unrated}`] : [])];
    setSaid({ tone: trouble.length > 0 ? 'warn' : 'ok', text: `Fillers for ${plural(done.clubs, 'club')}: ${what}.${trouble.length > 0 ? ` ${trouble.join(' ')}` : ''}` });
    project.onChange(done.state);
  };
  /** What a rating did, said on the panel. */
  const rated = (done: RateResult, what: string): void => {
    if (!done.ok) {
      setSaid({ tone: 'warn', text: done.why });
      return;
    }
    setSaid({ tone: 'ok', text: done.rated === 0 ? `${what}: nothing to rate again.` : `${what}: the players of ${plural(done.rated, 'club')} rated.` });
    project.onChange(done.state);
  };
  const run = (action: Pending): void => {
    if (action.kind === 'make') make();
    else if (action.kind === 'fill') filled(fillClubs(ctx, state, world, working, design));
    else if (action.kind === 'rate') rated(rateClubs(ctx, state, working, design), `Rated like ${plan?.level?.name ?? 'the level'}`);
    else if (action.kind === 'level') rated(setLevel(ctx, state, working, design, action.level), 'The level changed');
    else rated(setClubRating(ctx, state, working, design, action.source, action.rating), action.rating === null ? 'Back to what the level gives it' : `Rated ${action.rating}`);
  };
  // The squads arrive a moment after they are asked for: the click is done then.
  useEffect(() => {
    if (pending === null || !ready) return;
    setPending(null);
    run(pending);
    // `run` reads what this render has; it runs once, when the tables are in.
  }, [pending, ready]);

  if (!plan || (plan.toMake.length === 0 && plan.made.length === 0 && plan.toReview === 0)) return null;

  const act = (action: Pending): void => {
    setSaid(null);
    if (ready) run(action);
    else if (squads) {
      setPending(action);
      squads.onLoad();
    } else setSaid({ tone: 'warn', text: 'The squad tables are not read, and this window cannot read them.' });
  };
  const onMake = (): void => act({ kind: 'make' });
  const byClub = new Map((state.designs.find((d) => d.id === design)?.clubs ?? []).map((c): [string, MadeClub] => [c.source, c]));
  const playersOf = (source: string): readonly MadePlayer[] => {
    const club = byClub.get(source);
    return club ? madePlayers(ctx, state as ProjectState, club) : [];
  };
  const failedToRead = waiting && squads?.step === 'failed';
  const reading = waiting && !failedToRead;
  const players = plan.made.reduce((n, row) => n + row.players, 0);

  return (
    <section className="mk" aria-label="Clubs that are not in the game">
      <h3 className="budget-title">Clubs that are not in the game</h3>

      {plan.toMake.length > 0 && (
        <>
          <p>
            {plural(plan.toMake.length, 'club')} of this league {plan.toMake.length === 1 ? 'is' : 'are'} not in the game. CompForge can make {plan.toMake.length === 1 ? 'it' : 'them'} in
            FET&apos;s tables: each one like a club of {plan.likeLeague?.name ?? 'the game'}, with the players of its squad list under their real names.
          </p>
          <ToMake plan={plan} likes={likes} onLike={(club, like) => setLikes(new Map(likes).set(club, like))} />
          <p className="muted">
            The clubs are in the order of {plan.order}, laid over the clubs of {plan.likeLeague?.name ?? 'the league'} from the strongest down (the number is the club&apos;s rating).
            A made club keeps the like-club&apos;s stadium, city, kits, crest and tactics. Its rating comes from {plan.level?.name ?? 'the league it is rated like'}, and each
            of its players plays like a real player of his position at his rating; their looks are the like-players&apos;, with generic faces.
            {' '}Where its list has nobody, and up to {FILLER_CLUB_SIZE} players, it gets fillers: made-up players of {plan.country ?? 'its country'}, each with a first
            and a last name from two different real players of {plan.country ?? 'that country'}, rated like the others.
            {' '}{plan.lastSeason === null
              ? "The source has no one final order of last season, so a made club's place of last season is the like-club's as well."
              : plan.lastGroups === ''
                ? `Its place of last season is read from ${plan.lastSeason}; a club that is not in that table keeps the like-club's.`
                : `Its place of last season is read from ${plan.lastSeason}, which ended in groups: ${plan.lastGroups}. A club that was not in it keeps the like-club's.`}
          </p>
          <div className="imp-plan-foot">
            <button type="button" className="imp-btn is-primary" disabled={reading || plan.choices.length === 0} onClick={onMake}>
              {reading ? 'Reading the squads of the game...' : `Make ${plan.toMake.length === 1 ? 'this club' : `these ${plan.toMake.length} clubs`}`}
            </button>
            {!ready && !reading && <span className="muted">The squads of the game are read first (about 12 MB), which takes a moment.</span>}
          </div>
          {failedToRead && (
            <p className="imp-note is-warn" role="alert">
              The squads could not be read: {squads?.message}. <button type="button" className="more" onClick={onMake}>Try again</button>
            </p>
          )}
        </>
      )}
      {plan.toReview > 0 && (
        <p className="muted">
          {plural(plan.toReview, 'club')} still {plan.toReview === 1 ? 'has' : 'have'} to be looked at below. A club can be made once it is said that it is not in the game.
        </p>
      )}
      {said !== null && <p className={`imp-note is-${said.tone}`} role="status">{said.text}</p>}

      {plan.made.length > 0 && (
        <>
          <p>
            <b>{plural(plan.made.length, 'club')} made by CompForge</b>: team {plan.made.length === 1 ? 'id' : 'ids'} {span(plan.made.map((r) => r.teamId))}, {fmt(players)} players.
            {' '}They are in <a href={builderHref(plan.design)}>its league</a>, and an export writes them into the tables for FET.
          </p>
          <Level plan={plan} busy={waiting} onLevel={(level) => act({ kind: 'level', level })} onRate={() => act({ kind: 'rate' })} />
          <FillersNote plan={plan} busy={waiting} onFill={() => act({ kind: 'fill' })} />
          <Made
            rows={plan.made} rivals={plan.rivalChoices} left={plan.lastFree} busy={waiting}
            onRival={(source, rival) => project.onChange(setRival(ctx, state, plan.design, source, rival))}
            onLast={(source, from) => project.onChange(setLastAs(ctx, state, world, plan.design, source, from))}
            onRating={(source, rating) => act({ kind: 'rating', source, rating })}
            onRemove={(source) => project.onChange(unmakeClubs(ctx, state, plan.design, new Set([source])))}
            playersOf={playersOf}
          />
          <p className="muted">
            Open a club to pick its rival among the clubs of its league. The source names no rivals, so until one is picked a club has the club that picked it,
            else the club that is made like its like-club&apos;s rival, else the like-club&apos;s own rival.
            {plan.lastFree.length > 0 && plan.made.some((row) => !row.lastOwn)
              ? ' A club that was not in the league last season can take the place of a club that has left it, as a club that came out of a merger does: open it to pick whose.'
              : ''}
          </p>
          <div className="imp-plan-foot">
            <button type="button" className="imp-btn is-quiet" onClick={() => project.onChange(unmakeClubs(ctx, state, plan.design))}>Take them all out</button>
            <span className="muted">
              Each has four names to add in FET (strings_to_add.txt). Its ids stay as they are for as long as it is in the project.
            </span>
          </div>
        </>
      )}
    </section>
  );
}
