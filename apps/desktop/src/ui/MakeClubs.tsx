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
import { missingClubTables, type WorldData } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { ordinal, plural } from '../model/format.ts';
import { makeClubs, planClubs, setLastAs, setRival, unmakeClubs, type ClubsPlan, type ClubToMake, type LikeChoice, type MadeRow } from '../project/clubs.ts';
import { builderHref } from '../router.ts';
import type { ProjectHandle } from './NationBuild.tsx';

const fmt = (n: number): string => n.toLocaleString('en-GB');

const likeLabel = (club: LikeChoice): string => `${club.name}${club.overall === null ? '' : ` · ${club.overall}`}`;

/** "20000 to 20019", or the one id. */
const span = (ids: readonly number[]): string => {
  const [low, high] = [Math.min(...ids), Math.max(...ids)];
  return low === high ? String(low) : `${low} to ${high}`;
};

/** What the source gives a club, in a few words. */
function sourceGives(row: ClubToMake): string {
  const squad = row.listed === 0 ? "no squad list: the like-club's players stay, under their own names" : `${plural(row.listed, 'player')} on its squad list`;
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

function Made({ rows, rivals, left, onRival, onLast, onRemove }: {
  rows: readonly MadeRow[];
  /** The clubs a rival is picked from: the clubs of the league, by name. */
  rivals: readonly { id: number; name: string }[];
  /** The clubs that have left the league, whose place of last season a club can take. */
  left: ClubsPlan['lastFree'];
  onRival: (source: string, rival: number | null) => void;
  onLast: (source: string, from: string | null) => void;
  onRemove: (source: string) => void;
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
            <details>
              <summary>
                <span className="mk-made-name"><b>{row.name}</b> <span className="mk-code">{row.abbr3}</span></span>
                <span className="mk-made-about">
                  team {row.teamId} · like {row.like.name} · {row.rival === null ? 'no rival' : `rival ${row.rival.name}${row.rival.picked ? '' : ' (not picked)'}`} · {row.listed === 0
                    ? `${plural(row.players, 'player')}, the like-club's`
                    : `${plural(row.players, 'player')}: ${row.listed} of its list${row.players > row.listed ? `, ${row.players - row.listed} the like-club's` : ''}`}
                </span>
              </summary>
              <div className="mk-made-more">
                {row.error !== null && <p className="mk-error" role="alert">It is not written yet: {row.error}.</p>}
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
            </details>
          </li>
        );
      })}
    </ul>
  );
}

export function MakeClubsPanel({ ctx, world, project, design }: { ctx: Ctx; world: WorldData; project: ProjectHandle; design: string }): ReactNode {
  const { state, working, squads } = project;
  const plan = useMemo(() => planClubs(ctx, state, world, working, design), [ctx, state, world, working, design]);
  const [likes, setLikes] = useState<ReadonlyMap<string, number>>(new Map());
  /** A click on "Make" that waits for the squad tables. */
  const [waiting, setWaiting] = useState(false);
  const [said, setSaid] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const ready = missingClubTables(ctx.db).length === 0;

  const make = (): void => {
    const done = makeClubs(ctx, state, world, working, design, likes);
    if (!done.ok) {
      setSaid({ tone: 'warn', text: done.why });
      return;
    }
    setSaid(done.failed.length === 0
      ? { tone: 'ok', text: `Made ${plural(done.made, 'club')}.` }
      : { tone: 'warn', text: `Made ${plural(done.made, 'club')}. Not made: ${done.failed.map((f) => `${f.name} (${f.why})`).join('; ')}.` });
    project.onChange(done.state);
  };
  // The squads arrive a moment after they are asked for: the clubs are made then.
  useEffect(() => {
    if (!waiting || !ready) return;
    setWaiting(false);
    make();
    // `make` reads what this render has; it runs once, when the tables are in.
  }, [waiting, ready]);

  if (!plan || (plan.toMake.length === 0 && plan.made.length === 0 && plan.toReview === 0)) return null;

  const onMake = (): void => {
    setSaid(null);
    if (ready) make();
    else if (squads) {
      setWaiting(true);
      squads.onLoad();
    } else setSaid({ tone: 'warn', text: 'The squad tables are not read, and this window cannot read them.' });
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
            A made club keeps the like-club&apos;s stadium, city, kits, crest, ratings and tactics; its players have the like-club&apos;s abilities and looks, with generic faces.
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
          <Made
            rows={plan.made} rivals={plan.rivalChoices} left={plan.lastFree}
            onRival={(source, rival) => project.onChange(setRival(ctx, state, plan.design, source, rival))}
            onLast={(source, from) => project.onChange(setLastAs(ctx, state, world, plan.design, source, from))}
            onRemove={(source) => project.onChange(unmakeClubs(ctx, state, plan.design, new Set([source])))}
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
