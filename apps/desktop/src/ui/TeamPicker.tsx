/**
 * The team picker (ENTRY.md §5.3, Samer's paper): named teams, in the order they take their
 * places. Find a team by name, short name, id, nation or league; tick several and add them
 * in one go; paste a list of names or ids; or take a league's clubs as a list to change.
 *
 * What a team is found by and how a pasted line is matched is `model/teams.ts`. Nothing is
 * matched by likeness alone: a pasted name that is not exactly a team's is asked about.
 */
import { useState, type ReactNode } from 'react';
import { teamsOfGroup } from '@compforge/engine';
import type { Choice } from '../model/builder.ts';
import { allGroups } from '../project/national.ts';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import { club } from '../model/members.ts';
import { leagueTeams, matchPasted, searchTeams, teamInfo, TEAM_FILTERS, type PastedLine, type TeamFilter, type TeamInfo } from '../model/teams.ts';
import { KitBadge } from './bits.tsx';

/** "Premier League · England · 84": where a team plays, its nation and its rating. */
export function teamAbout(team: TeamInfo | null): string {
  if (!team) return '';
  return [team.leagueName, team.nationName, team.overall === null ? '' : String(team.overall)].filter((part) => part !== '').join(' · ');
}

type Reviewed = PastedLine & { pick: number | null };

export function TeamPicker({ ctx, teams, onChange, leagues, label = 'Teams, in the order they take their places', max, ordered = true, blocked }: {
  ctx: Ctx;
  teams: readonly number[];
  onChange: (teams: number[]) => void;
  /** Leagues whose clubs can be taken as a list. */
  leagues: readonly Choice<number>[];
  label?: string;
  /** The most teams the list holds. What is added beyond it is left out, the first ones first. */
  max?: number;
  /** False for a list whose order is not the picker's to give (a pool is in the order of its file): no numbers, no moving. */
  ordered?: boolean;
  /** Why a team cannot be added, in a few words, or null when it can. A team that cannot is shown and says why. */
  blocked?: (team: number) => string | null;
}): ReactNode {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<TeamFilter>('all');
  const [ticked, setTicked] = useState<readonly number[]>([]);
  const [pasted, setPasted] = useState('');
  const [review, setReview] = useState<Reviewed[] | null>(null);

  const room = max === undefined ? Infinity : Math.max(0, max - teams.length);
  const why = (id: number): string | null => blocked?.(id) ?? null;
  /** What the last list that was added in one go left out, in a sentence. */
  const [leftOut, setLeftOut] = useState<string | null>(null);
  const add = (ids: readonly number[]): void => {
    const wanted = ids.filter((id, i) => !teams.includes(id) && ids.indexOf(id) === i);
    const fresh = wanted.filter((id) => why(id) === null).slice(0, room);
    const refused = wanted.filter((id) => why(id) !== null);
    setLeftOut(refused.length === 0 ? null : `Left out: ${refused.slice(0, 4).map((id) => `${club(ctx, id).name} (${why(id)})`).join(', ')}${refused.length > 4 ? ` and ${refused.length - 4} more` : ''}.`);
    if (fresh.length > 0) onChange([...teams, ...fresh]);
  };
  const move = (index: number, by: -1 | 1): void => {
    const next = [...teams];
    const [team] = next.splice(index, 1);
    next.splice(index + by, 0, team!);
    onChange(next);
  };
  const { found, more } = searchTeams(ctx, query, filter);
  // A group of nations adds its men's national teams in one go (Samer, 9 Dec 2026: named teams, "sort them"), the strongest
  // first: when the list has fewer places left than the group has teams, the best of them go in (Claude's).
  const rating = (id: number): number => ctx.teams.get(id)?.overall ?? 0;
  const groups = allGroups(ctx).map((g) => ({ id: g.id, name: g.name, teams: [...teamsOfGroup(ctx.db, g)].sort((a, b) => rating(b) - rating(a) || a - b) }));
  const shown = found.filter((team) => !teams.includes(team.id));
  const tickedShown = ticked.filter((id) => !teams.includes(id));
  const settled = review?.filter((line) => line.team !== null || line.pick !== null) ?? [];

  return (
    <div className="bfield tpick">
      <span className="bfield-label">{label}</span>
      {teams.length === 0 ? <span className="muted">None yet.</span> : (
        <ol className="tpick-list">
          {teams.map((id, i) => (
            <li key={id} title={`Team ${id}`}>
              {ordered && <span className="tpick-n">{i + 1}</span>}
              <KitBadge club={club(ctx, id)} />
              <span className="tpick-name">{club(ctx, id).name}<small>{teamAbout(teamInfo(ctx, id))}</small></span>
              {ordered && (
                <>
                  <button type="button" className="bstep" aria-label={`${club(ctx, id).name}: earlier`} title="Earlier" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="bstep" aria-label={`${club(ctx, id).name}: later`} title="Later" disabled={i === teams.length - 1} onClick={() => move(i, 1)}>↓</button>
                </>
              )}
              <button type="button" className="bremove" aria-label={`Take ${club(ctx, id).name} out`} title="Take it out" onClick={() => onChange(teams.filter((t) => t !== id))}>×</button>
            </li>
          ))}
        </ol>
      )}
      {room === 0 && <span className="bfield-hint">Every place has a team. Take one out to put another in.</span>}
      {/* The ways to add a team are left out when the list is full. */}
      {room > 0 && (
        <>
          <div className="tpick-find">
            <input
              type="text" value={query} spellCheck={false} placeholder="Find a team: name, id, nation or league" aria-label="Find a team"
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
            <select value={filter} aria-label="Which teams" onChange={(e) => setFilter(e.currentTarget.value as TeamFilter)}>
              {TEAM_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>
          {shown.length > 0 && (
            <ul className="tpick-found">
              {shown.map((team) => {
                const no = why(team.id);
                // A team that cannot be added is still shown, so that a search for it does not look like it found nothing.
                if (no !== null) {
                  return (
                    <li key={team.id} className="is-blocked" title={`Team ${team.id}: ${no}`}>
                      <span className="tpick-add" aria-disabled="true">
                        <KitBadge club={club(ctx, team.id)} />
                        <span className="tpick-name">{team.name}<small>Cannot be added: {no}</small></span>
                      </span>
                    </li>
                  );
                }
                return (
                  <li key={team.id}>
                    <input
                      type="checkbox" checked={ticked.includes(team.id)} aria-label={`Tick ${team.name}`}
                      onChange={(e) => setTicked(e.currentTarget.checked ? [...ticked, team.id] : ticked.filter((id) => id !== team.id))}
                    />
                    <button type="button" className="tpick-add" title={`Team ${team.id}: add it`} onClick={() => add([team.id])}>
                      <KitBadge club={club(ctx, team.id)} />
                      <span className="tpick-name">+ {team.name}<small>{teamAbout(team)}</small></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {more > 0 && <span className="bfield-hint">And {more} more: type more of the name.</span>}
          {leftOut !== null && <span className="bfield-hint">{leftOut}</span>}
          {query.trim().length >= 2 && found.length === 0 && <span className="bfield-hint">No team of the database is found by that.</span>}
          {tickedShown.length > 0 && (
            <button
              type="button" className="badd"
              onClick={() => {
                add(tickedShown);
                setTicked([]);
              }}
            >
              + add the {plural(tickedShown.length, 'ticked team')}
            </button>
          )}
          <details className="tpick-more">
            <summary>Paste a list</summary>
            <textarea
              value={pasted} rows={4} spellCheck={false} aria-label="Names or team ids, one per line" placeholder="Names or team ids, one per line"
              onChange={(e) => {
                setPasted(e.currentTarget.value);
                setReview(null);
              }}
            />
            <button type="button" className="badd" disabled={pasted.trim() === ''} onClick={() => setReview(matchPasted(ctx, pasted, filter).map((line) => ({ ...line, pick: null })))}>
              Read the list
            </button>
            {review !== null && (
              <div className="tpick-review">
                {review.filter((line) => line.team === null).map((line) => (
                  <div key={line.text} className="tpick-line">
                    <span>&quot;{line.text}&quot; is not the name of one team.{line.candidates.length === 0 ? ' Nothing is like it.' : ' Is it:'}</span>
                    <div className="bfound">
                      {line.candidates.map((team) => (
                        <button
                          key={team.id} type="button" className={`bchip${line.pick === team.id ? ' is-picked' : ''}`} aria-pressed={line.pick === team.id} title={teamAbout(team)}
                          onClick={() => setReview(review.map((other) => (other === line ? { ...line, pick: line.pick === team.id ? null : team.id } : other)))}
                        >
                          {/* Two teams of one name (a club's men and women) are told apart by where they play. */}
                          {line.candidates.some((other) => other !== team && other.name === team.name) && team.leagueName !== '' ? `${team.name} · ${team.leagueName}` : team.name}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <button
                  type="button" className="badd" disabled={settled.length === 0}
                  onClick={() => {
                    add(settled.map((line) => line.team?.id ?? line.pick!));
                    // What was not settled stays in the box, to be typed again.
                    setPasted(review.filter((line) => line.team === null && line.pick === null).map((line) => line.text).join('\n'));
                    setReview(null);
                  }}
                >
                  + add {plural(settled.length, 'team')} of {plural(review.length, 'line')}
                </button>
              </div>
            )}
          </details>
          <label className="tpick-seed">
            <span className="bfield-label">Seed from a league: its clubs as a list to change</span>
            <select
              value="" aria-label="Seed from a league"
              onChange={(e) => {
                if (e.currentTarget.value !== '') add(leagueTeams(ctx, Number(e.currentTarget.value)));
              }}
            >
              <option value="">Pick a league</option>
              {leagues.map((league) => <option key={league.value} value={league.value}>{league.label}</option>)}
            </select>
          </label>
          {groups.length > 0 && (
            <label className="tpick-seed tpick-group">
              <span className="bfield-label">Add a group&apos;s national teams: the men&apos;s national teams of its nations, the game&apos;s and the ones made here, the strongest first</span>
              <select
                value="" aria-label="Add a group's national teams"
                onChange={(e) => {
                  const group = groups.find((g) => g.id === e.currentTarget.value);
                  if (group) add(group.teams);
                }}
              >
                <option value="">Pick a group</option>
                {groups.map((g) => <option key={g.id} value={g.id} disabled={g.teams.length === 0}>{g.name} · {plural(g.teams.length, 'national team')}</option>)}
              </select>
            </label>
          )}
        </>
      )}
    </div>
  );
}
