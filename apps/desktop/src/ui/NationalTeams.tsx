/**
 * The National teams screen (Samer, 9 Dec 2026: "lets make it so we can [add] more national teams to
 * the game and sort them when we want to make competitions like an africa only one an arab one").
 *
 * Groups of nations on the left: every confederation, "Arab" (the Arab League's 22), and the groups the
 * project makes. A group lists its nations with their men's national teams: the game's, the project's,
 * or none yet, and what the scraper read for it from Wikipedia. A nation opens to its team: made, or
 * what making it would do (its id from the language strings or Samer's pick, the team it is made like,
 * the level its made players are rated around, and its squad). A whole group can be made in one go.
 *
 * The layout and the words are Claude's; Samer's answers are in CLAUDE.md §12. The rules are in
 * `project/national.ts` and the engine's national.ts.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { menNationalTeams, NATIONAL_SQUAD_SIZE, type NationalMember, type NationGroup, type WorldData } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import type { GroupDesign, ProjectState } from '../project/design.ts';
import {
  allGroups, fillNationalTeam, freeTeamIdOf, groupSummary, makeNationalTeam, makeNationalTeams, nationNameOf, nationRows, nextGroupId, planNationalTeam, remakeNationalTeam, scraperCodesOf, unmakeNationalTeam,
  withGroup, withoutGroup, type NationRow,
} from '../project/national.ts';
import type { Working } from '../project/working.ts';
import { kitsHref, nationalHref } from '../router.ts';
import { PAGES_A_NATIONAL_TEAM, pagesWords } from '../workspace/world.ts';
import type { WorldUi } from './Import.tsx';
import type { SquadsUi } from './NationBuild.tsx';
import { NO_SCRAPER, ReadButton, type ScraperUi } from './Reading.tsx';

export interface NationalProject {
  state: ProjectState;
  working: Working;
  onChange: (next: ProjectState, open?: string | null, address?: string) => void;
  squads?: SquadsUi;
}

const POSITION_WORDS: Readonly<Record<string, string>> = { GK: 'Goalkeeper', DF: 'Defender', MF: 'Midfielder', FW: 'Forward' };
const FROM_WORDS: Readonly<Record<NationalMember['from'], string>> = {
  current: 'called up last', recent: 'a recent call-up', game: 'stands in: the game has him, the list does not',
  filler: 'a filler: made up where the list has nobody',
};

/** The world database's data, when it is read. */
function worldOf(world: WorldUi): WorldData | null {
  return world.state.step === 'done' && world.state.load.state === 'ready' ? world.state.load.world : null;
}

export function NationalTeamsScreen({ ctx, world, group: groupId, nation, project }: {
  ctx: Ctx; world: WorldUi; group: string | null; nation: number | null; project?: NationalProject;
}): ReactNode {
  const groups = allGroups(ctx);
  const group = groups.find((g) => g.id === groupId) ?? groups.find((g) => g.id === 'conf:CAF') ?? groups[0];
  const data = worldOf(world);
  const state = project?.state ?? { version: 1 as const, designs: [] };
  const rows = useMemo(() => (group ? nationRows(ctx, state, data, group) : []), [ctx, state, data, group]);
  if (!group) {
    return (
      <div className="world">
        <main className="world-main"><div className="empty-state"><p className="empty-title">No nations.</p><p>nations.txt is not read.</p></div></main>
      </div>
    );
  }
  const open = nation === null ? null : rows.find((r) => r.nation === nation) ?? null;
  return (
    <div className="world">
      <Groups ctx={ctx} groups={groups} selected={group.id} state={state} onNew={project ? () => {
        const id = nextGroupId(project.state);
        project.onChange(withGroup(project.state, { id, name: 'New group', nations: [] }), null, nationalHref(id));
      } : null} />
      <main className="world-main nat-main">
        <header className="page-head">
          <h1>{group.name}</h1>
          <span className="page-sub">{groupSummary(rows)}</span>
        </header>
        <WorldNote ctx={ctx} world={world} data={data} group={group} />
        {project && group.id.startsWith('g') && <GroupEditor ctx={ctx} group={group as GroupDesign} project={project} />}
        {project && <MakeGroup ctx={ctx} rows={rows} data={data} project={project} />}
        <NationList rows={rows} group={group} open={open?.nation ?? null} />
        {open && <NationPanel ctx={ctx} row={open} data={data} project={project} group={group} scraper={world.scraper ?? NO_SCRAPER} key={open.nation} />}
      </main>
    </div>
  );
}

function Groups({ ctx, groups, selected, state, onNew }: { ctx: Ctx; groups: NationGroup[]; selected: string; state: ProjectState; onNew: (() => void) | null }): ReactNode {
  const teams = new Map(menNationalTeams(ctx.db).map((t) => [t.nation, t.teamId]));
  const own = new Set((state.groups ?? []).map((g) => g.id));
  return (
    <aside className="sidebar" aria-label="Groups of nations">
      <span className="side-label">Confederations and groups</span>
      {groups.map((g) => {
        const have = g.nations.filter((n) => teams.has(n)).length;
        return (
          <a key={g.id} href={nationalHref(g.id)} className={`side-nation${g.id === selected ? ' is-selected' : ''}`} aria-current={g.id === selected ? 'page' : undefined}>
            <span className="side-nation-name">{g.name}{own.has(g.id) && <small className="muted"> · yours</small>}</span>
            <span className="side-nation-tag" title={`${have} of its ${plural(g.nations.length, 'nation')} ${have === 1 ? 'has' : 'have'} a men's national team`}>{have}/{g.nations.length}</span>
          </a>
        );
      })}
      {onNew && <button type="button" className="more" onClick={onNew}>+ New group</button>}
      <p className="side-none">A group&apos;s national teams can be added in one go to a competition&apos;s named teams in the Builder (&quot;Pick teams&quot;).</p>
    </aside>
  );
}

/** What reading these national teams costs, in words. */
const nationalCost = (teams: number, again: boolean): string =>
  `From Wikipedia: the articles of ${plural(teams, "men's national team")} with their players and badges${again ? ', every page asked for again' : ''}: ${pagesWords(teams * PAGES_A_NATIONAL_TEAM)}.`;

/**
 * What the world database has of the men's national teams, and the scraper's buttons to read them (Samer, 9 Dec 2026:
 * the scraper "NEEDS TO BE APART OF COMPFORGE"). All of them, or again: all, or the group's on screen.
 */
function WorldNote({ ctx, world, data, group }: { ctx: Ctx; world: WorldUi; data: WorldData | null; group: NationGroup }): ReactNode {
  const scraper = world.scraper ?? NO_SCRAPER;
  const seedTeams = scraper.offer.nationalTeams;
  const all = seedTeams > 0 ? seedTeams : 212;
  const readAll = (again: boolean, label: string, primary: boolean): ReactNode => (
    <ReadButton scraper={scraper} ask={{ kind: 'national', countries: 'all', again }} label={label} primary={primary} cost={nationalCost(all, again)} />
  );
  if (world.state.step === 'loading') return <p className="imp-note">Reading the world database...</p>;
  if (world.state.step === 'failed') return <p className="imp-note is-warn">The world database could not be read: {world.state.message}</p>;
  if (world.state.step === 'done' && world.state.load.state === 'none') {
    return (
      <section className="imp-plan nat-read" aria-label="Read the national teams">
        <p className="imp-note is-warn">{world.state.load.message}</p>
        {readAll(false, "Read the men's national teams", true)}
      </section>
    );
  }
  if (data === null) return null;
  const teams = data.nationalTeams ?? [];
  if (teams.length === 0) {
    return (
      <section className="imp-plan nat-read" aria-label="Read the national teams">
        <p>The world database has no national team yet. The scraper reads every men&apos;s national team from its Wikipedia article: the players called up last, its FIFA ranking, its captain, the colours of its first kit and its badge.</p>
        {readAll(false, "Read the men's national teams", true)}
      </section>
    );
  }
  const listed = teams.filter((t) => t.squad.some((p) => p.called === 'current')).length;
  const codes = scraperCodesOf(ctx, scraper.offer.countries, group.nations);
  return (
    <section className="imp-plan nat-read" aria-label="Read the national teams">
      <p>
        The world database has {plural(teams.length, "men's national team")} read from Wikipedia, {listed} of them with the players called up last.{' '}
        <button type="button" className="more" onClick={world.onReload}>Read it again</button>
      </p>
      <details className="read-fold">
        <summary>Read them from Wikipedia again: new call-ups, rankings, badges</summary>
        {codes.length > 0 && codes.length < all && (
          <ReadButton scraper={scraper} ask={{ kind: 'national', countries: codes, again: true }} label={`Read ${group.name}'s again`} cost={nationalCost(codes.length, true)} />
        )}
        {readAll(true, `Read all ${all} again`, false)}
      </details>
    </section>
  );
}

function GroupEditor({ ctx, group, project }: { ctx: Ctx; group: GroupDesign; project: NationalProject }): ReactNode {
  const [query, setQuery] = useState('');
  const [sure, setSure] = useState(false);
  const all = [...ctx.nations.values()].filter((n) => n.iso !== '').sort((a, b) => a.name.localeCompare(b.name));
  const needle = query.trim().toLowerCase();
  const found = needle === '' ? [] : all.filter((n) => n.name.toLowerCase().includes(needle) && !group.nations.includes(n.id)).slice(0, 12);
  const set = (next: Partial<GroupDesign>): void => project.onChange(withGroup(project.state, { ...group, ...next }));
  return (
    <section className="imp-plan nat-group" aria-label="This group">
      <h3 className="budget-title">Your group</h3>
      <label className="nat-field">
        <span>Name</span>
        <input type="text" value={group.name} onChange={(e) => set({ name: e.currentTarget.value })} />
      </label>
      <label className="nat-field">
        <span>Add a nation</span>
        <input type="search" value={query} placeholder="Find a nation" onChange={(e) => setQuery(e.currentTarget.value)} />
      </label>
      {found.length > 0 && (
        <div className="bfound">
          {found.map((n) => (
            <button key={n.id} type="button" className="bchip" onClick={() => set({ nations: [...group.nations, n.id] })}>+ {n.name}</button>
          ))}
        </div>
      )}
      {group.nations.length > 0 && (
        <div className="bfound">
          {group.nations.map((n) => (
            <button key={n} type="button" className="bchip is-picked" title="Take it out of the group" onClick={() => set({ nations: group.nations.filter((x) => x !== n) })}>
              {nationNameOf(ctx, n)} ×
            </button>
          ))}
        </div>
      )}
      <p className="hint">A group is only a list of nations: taking it out changes no competition, which keeps the teams it was given.</p>
      <button
        type="button" className="imp-btn is-quiet"
        onClick={() => (sure ? project.onChange(withoutGroup(project.state, group.id), null, nationalHref('conf:CAF')) : setSure(true))}
      >
        {sure ? 'Click again: the group is taken out' : 'Take the group out'}
      </button>
    </section>
  );
}

function MakeGroup({ ctx, rows, data, project }: { ctx: Ctx; rows: NationRow[]; data: WorldData | null; project: NationalProject }): ReactNode {
  const [from, setFrom] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const can = rows.filter((r) => r.team === null);
  if (can.length === 0) return null;
  const squadsReady = project.squads === undefined || project.squads.step === 'ready';
  const start = /^\d{1,6}$/.test(from.trim()) ? Number(from.trim()) : undefined;
  const freeId = freeTeamIdOf(ctx);
  return (
    <section className="imp-plan" aria-label="Make the group's national teams">
      <h3 className="budget-title">Make its national teams</h3>
      <p>
        {plural(can.length, 'nation')} of this group {can.length === 1 ? 'has' : 'have'} no men&apos;s national team. Each is made from the players its Wikipedia article
        calls up, as one is made below, with the id the game&apos;s language strings name for it.
      </p>
      <label className="nat-field">
        <span>For a nation the strings name no team for, ids from</span>
        <input type="text" inputMode="numeric" value={from} placeholder="e.g. 90000" onChange={(e) => setFrom(e.currentTarget.value)} />
      </label>
      {/* Samer, 10 Dec 2026: "just tell should it pick the free one ... the next free number that works". */}
      {start === undefined ? (
        <span className="nat-free">
          <span>A nation the strings name no team for is left out unless it has an id. Should those take the next free team ids, from <b>{freeId}</b>?</span>
          <button type="button" className="imp-btn" onClick={() => setFrom(String(freeId))}>Use the next free ids</button>
        </span>
      ) : (
        <span className="hint">
          {start === freeId ? 'They take the next free team ids from there, one after another.' : 'They take the lowest free team ids from there, one after another.'}
          {' '}An id in a table, or one the game&apos;s strings name another team under, is passed over.
        </span>
      )}
      <span className="hint">Made clubs start at 20000; the free block runs from 16832 to 100080.</span>
      {!squadsReady && project.squads && <SquadsNote squads={project.squads} />}
      <div className="imp-plan-foot">
        <button
          type="button" className="imp-btn is-primary" disabled={!squadsReady}
          onClick={() => {
            const result = makeNationalTeams(ctx, project.state, data, can.map((r) => r.nation), start);
            const failed = result.failed.map((f) => `${f.name}: ${f.why}`);
            setSaid(`Made ${plural(result.made.length, 'national team')}.${failed.length > 0 ? ` Not made: ${failed.slice(0, 6).join('; ')}${failed.length > 6 ? `; and ${failed.length - 6} more` : ''}.` : ''}`);
            if (result.made.length > 0) project.onChange(result.state);
          }}
        >
          Make the {plural(can.length, 'national team')}
        </button>
      </div>
      {said !== null && <p className="imp-note">{said}</p>}
    </section>
  );
}

function SquadsNote({ squads }: { squads: SquadsUi }): ReactNode {
  if (squads.step === 'loading') return <p className="imp-note">Reading the squads (about 12 MB)...</p>;
  return (
    <p className="imp-note is-warn">
      A national team&apos;s players are in the squad tables, which are not read yet.{squads.message ? ` ${squads.message}` : ''}{' '}
      <button type="button" className="more" onClick={squads.onLoad}>Read the squads</button>
    </p>
  );
}

function NationList({ rows, group, open }: { rows: NationRow[]; group: NationGroup; open: number | null }): ReactNode {
  if (rows.length === 0) return <p className="muted">This group has no nation yet.</p>;
  return (
    <table className="mk-table nat-list">
      <thead>
        <tr>
          <th scope="col">Nation</th>
          <th scope="col">Men&apos;s national team</th>
          <th scope="col">Wikipedia</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const listed = r.world?.squad.filter((p) => p.called === 'current').length ?? 0;
          return (
            <tr key={r.nation} className={r.nation === open ? 'is-open' : ''}>
              <th scope="row"><a href={nationalHref(group.id, r.nation)}>{r.name}</a></th>
              <td>
                {r.team === null ? <span className="muted">none yet</span> : (
                  <>
                    {r.team.name}
                    <small className="muted"> · {r.team.made ? 'made here' : 'in the game'}{r.team.overall !== null ? ` · ${r.team.overall}` : ''}</small>
                  </>
                )}
              </td>
              <td className="muted">{r.world === null ? 'not read' : listed > 0 ? `${listed} called up` : 'no list'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SquadTable({ members }: { members: readonly NationalMember[] }): ReactNode {
  return (
    <table className="mk-table mk-squad nat-squad">
      <thead>
        <tr>
          <th scope="col" className="mk-place" title="Shirt number">#</th>
          <th scope="col">Player</th>
          <th scope="col" title="Position the list gives">Pos</th>
          <th scope="col">Club, as the list writes it</th>
          <th scope="col" className="mk-num" title="Overall rating">Rat</th>
          <th scope="col">Who he is</th>
        </tr>
      </thead>
      <tbody>
        {members.map((m) => (
          <tr key={m.playerId} className={m.plays ? '' : 'is-reserve'}>
            <td className="mk-place">{m.number}</td>
            <th scope="row">{m.name}</th>
            <td title={m.group ? POSITION_WORDS[m.group] : ''}>{m.group ?? '–'}</td>
            <td className="muted">{m.club ?? '–'}</td>
            <td className="mk-num">{m.overall ?? '–'}</td>
            <td className="muted">
              {m.existing ? `in the game (player ${m.playerId})` : m.from === 'filler' ? `a filler, made up (player ${m.playerId})` : `made for it (player ${m.playerId})`}
              {m.from !== 'current' && m.from !== 'filler' && ` · ${FROM_WORDS[m.from]}`}
              {!m.plays && ' · in reserve'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NationPanel({ ctx, row, data, project, group, scraper }: { ctx: Ctx; row: NationRow; data: WorldData | null; project?: NationalProject; group: NationGroup; scraper: ScraperUi }): ReactNode {
  const made = (project?.state.nationalTeams ?? []).find((t) => t.spec.nation === row.nation);
  if (row.team !== null && !made) {
    return (
      <section className="imp-plan" aria-label={row.name}>
        <h3 className="budget-title">{row.name}</h3>
        <p>In the game: {row.team.name} (team {row.team.teamId}{row.team.overall !== null ? `, rated ${row.team.overall}` : ''}). CompForge leaves the game&apos;s own national teams as they are.</p>
      </section>
    );
  }
  if (made && project) return <MadePanel ctx={ctx} row={row} data={data} project={project} group={group} />;
  return <PlanPanel ctx={ctx} row={row} data={data} project={project} scraper={scraper} />;
}

/** The scraper's button for one nation's team: its article and its badge (`national <code>`). Nothing when the scraper knows no code for it. */
function ReadOneTeam({ ctx, row, scraper }: { ctx: Ctx; row: NationRow; scraper: ScraperUi }): ReactNode {
  const code = scraperCodesOf(ctx, scraper.offer.countries, [row.nation])[0];
  if (code === undefined) return null;
  return (
    <ReadButton
      scraper={scraper} ask={{ kind: 'national', countries: [code], again: row.world !== null }}
      label={row.world === null ? 'Read its team from Wikipedia' : 'Read its team again'} cost={nationalCost(1, row.world !== null)}
    />
  );
}

function likeChoices(ctx: Ctx, state?: ProjectState): { value: number; label: string }[] {
  // Only the game's own national teams: one the project makes could be taken out, and the team made like it with it.
  const own = new Set((state?.nationalTeams ?? []).map((t) => t.spec.teamId));
  return menNationalTeams(ctx.db)
    .filter((t) => !own.has(t.teamId))
    .map((t) => ({ value: t.teamId, label: `${ctx.teams.get(t.teamId)?.name ?? t.name} · ${Number.isNaN(t.overall) ? '–' : t.overall}` }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function PlanPanel({ ctx, row, data, project, scraper }: { ctx: Ctx; row: NationRow; data: WorldData | null; project?: NationalProject; scraper: ScraperUi }): ReactNode {
  const [pick, setPick] = useState('');
  const [like, setLike] = useState<number | undefined>(undefined);
  const [level, setLevel] = useState('');
  const teamId = /^\d{1,6}$/.test(pick.trim()) ? Number(pick.trim()) : undefined;
  const typed = /^\d{1,2}$/.test(level.trim()) ? Number(level.trim()) : undefined;
  const state = project?.state ?? { version: 1 as const, designs: [] };
  const plan = useMemo(
    () => planNationalTeam(ctx, state, data, row.nation, { ...(teamId !== undefined ? { teamId } : {}), ...(like !== undefined ? { like } : {}), ...(typed !== undefined ? { level: typed } : {}) }),
    [ctx, state, data, row.nation, teamId, like, typed],
  );
  const needsId = plan.stringIds.length === 0;
  const squadsReady = project?.squads === undefined || project.squads.step === 'ready';
  return (
    <section className="imp-plan nat-plan" aria-label={`Make ${row.name}'s national team`}>
      <h3 className="budget-title">{row.name}: make its national team</h3>
      {row.world === null
        ? (
          <>
            <p className="imp-note is-warn">
              The world database has no article of {row.name}&apos;s national team: the nation&apos;s best players of the game stand in, and fillers, made-up players
              of {row.name}, where it has too few.
            </p>
            <ReadOneTeam ctx={ctx} row={row} scraper={scraper} />
          </>
        )
        : (
          <p>
            From <a href={row.world.url ?? '#'} target="_blank" rel="noreferrer">its Wikipedia article</a>: {plural(row.world.squad.filter((p) => p.called === 'current').length, 'player')} called up
            last{row.world.fifaRank ? `, FIFA ranking ${row.world.fifaRank}` : ''}{row.world.captain ? `, captain ${row.world.captain}` : ''}
            {(row.world.colors ?? []).length > 0
              ? <>, and its first kit in {(row.world.colors ?? []).map((c) => <span key={c} className="nat-swatch" style={{ background: c }} title={c} aria-label={c} />)}, which its rows in teams.txt and its generated kits take.</>
              : <>. Its article draws no kit, so teams.txt keeps the colours of the team it is made like.</>}
          </p>
        )}
      {!squadsReady && project?.squads && <SquadsNote squads={project.squads} />}
      <div className="nat-choices">
        <div className="nat-field">
          <span>Team id</span>
          {needsId ? (
            <>
              <input type="text" inputMode="numeric" value={pick} placeholder="Pick one" onChange={(e) => setPick(e.currentTarget.value)} />
              <small className="muted">The game&apos;s language strings name no team for {row.name}, so its id is yours to pick. Its four names then go to strings_to_add.txt.</small>
              {/* Samer, 10 Dec 2026: "just tell should it pick the free one ... the next free number that works". */}
              {teamId === undefined ? (
                <span className="nat-free">
                  <span>Should it take the next free team id, <b>{plan.freeId}</b>?</span>
                  <button type="button" className="imp-btn" onClick={() => setPick(String(plan.freeId))}>Use {plan.freeId}</button>
                </span>
              ) : teamId === plan.freeId ? (
                <small className="muted">The next free team id: in no table, and the game&apos;s strings name no team under it.</small>
              ) : null}
            </>
          ) : (
            <>
              <strong>{plan.teamId}</strong>
              <small className="muted">
                The game&apos;s strings name team {plan.stringIds[0]!.teamId} &quot;{plan.stringIds[0]!.text}&quot;{plan.stringIds[0]!.by === 'code' ? ' (its three letters are the FIFA code)' : ''}, a team the game no
                longer has: this id is used, and its names are the game&apos;s own.
              </small>
            </>
          )}
        </div>
        <label className="nat-field">
          <span>Made like</span>
          <select value={like ?? plan.like} onChange={(e) => setLike(Number(e.currentTarget.value))}>
            {likeChoices(ctx, state).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <small className="muted">Its stadium, tactics and kits until it has kits of its own come from this national team.</small>
        </label>
        <label className="nat-field">
          <span>Level of its made players</span>
          <input type="text" inputMode="numeric" value={level} placeholder={String(plan.level)} onChange={(e) => setLevel(e.currentTarget.value)} />
          <small className="muted">
            The players the game does not have are rated around {plan.level}, like real players of their position (PLAYERS.md). Left empty: what its place in FIFA&apos;s ranking gives
            by the game&apos;s own national teams (league 78 keeps that place), else the middle rating of its players of the game.
          </small>
        </label>
      </div>
      {plan.members.length > 0 && <SquadTable members={plan.members} />}
      {plan.notes.length > 0 && <ul className="imp-plan-lines">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {plan.error !== null && <p className="imp-note is-warn">{plan.error}</p>}
      {project && (
        <div className="imp-plan-foot">
          <button
            type="button" className="imp-btn is-primary" disabled={plan.spec === null || !squadsReady}
            onClick={() => {
              const result = makeNationalTeam(ctx, project.state, data, row.nation, {
                ...(teamId !== undefined ? { teamId } : {}), ...(like !== undefined ? { like } : {}), ...(typed !== undefined ? { level: typed } : {}),
              });
              if (result.ok) project.onChange(result.state);
            }}
          >
            Make it
          </button>
          <span className="muted">It goes into league 78 and the list of national teams; its made players are kept in the free agents too.</span>
        </div>
      )}
    </section>
  );
}

function MadePanel({ ctx, row, data, project, group }: { ctx: Ctx; row: NationRow; data: WorldData | null; project: NationalProject; group: NationGroup }): ReactNode {
  const team = (project.state.nationalTeams ?? []).find((t) => t.spec.nation === row.nation)!;
  const built = project.working.nationalTeams.find((t) => t.source === team.source);
  const [level, setLevel] = useState(String(team.level));
  const [sure, setSure] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const squadsReady = project.squads === undefined || project.squads.step === 'ready';
  const remake = (choices: { like?: number; level?: number | null }): void => {
    const result = remakeNationalTeam(ctx, project.state, data, team.source, choices);
    if (result.ok) {
      setSaid(null);
      project.onChange(result.state);
    } else {
      setSaid(result.why);
    }
  };
  const made = team.members.filter((m) => !m.existing).length;
  return (
    <section className="imp-plan nat-plan" aria-label={`${team.names.full}, made here`}>
      <h3 className="budget-title">{team.names.full}: made here</h3>
      <p>
        Team {team.spec.teamId}, made like {ctx.teams.get(team.spec.like)?.name ?? `team ${team.spec.like}`}: {plural(team.members.length, 'player')},{' '}
        {made} of them made for it{made > 0 ? ' and kept in the free agents too' : ''}.{' '}
        {team.inStrings ? 'Its names are the game\'s own strings.' : 'Its four names go to strings_to_add.txt.'}{' '}
        Its kits are on the <a href={kitsHref(team.spec.teamId)}>Kits screen</a>.
      </p>
      {built?.error && <p className="imp-note is-warn">It cannot be written: {built.error}</p>}
      {team.spec.squad.length < NATIONAL_SQUAD_SIZE && (
        // Samer, 10 Dec 2026: fillers up to "26 a national team". A team made before them keeps its squad until this is pressed.
        <div className="imp-note is-warn">
          <p>
            It has {plural(team.spec.squad.length, 'player')}: it was made before fillers. A national team made now has {NATIONAL_SQUAD_SIZE}, with fillers, made-up players
            of {row.name}, where its list has nobody. Filled up, its players stay as they are and {NATIONAL_SQUAD_SIZE - team.spec.squad.length} fillers come in, in reserve.
          </p>
          {!squadsReady && project.squads && <SquadsNote squads={project.squads} />}
          <button
            type="button" className="imp-btn is-primary" disabled={!squadsReady}
            onClick={() => {
              const result = fillNationalTeam(ctx, project.state, data, team.source);
              if (result.ok) {
                setSaid(null);
                project.onChange(result.state);
              } else {
                setSaid(result.why);
              }
            }}
          >
            Fill it up to {NATIONAL_SQUAD_SIZE} with fillers
          </button>
        </div>
      )}
      <div className="nat-choices">
        <label className="nat-field">
          <span>Made like</span>
          <select value={team.spec.like} onChange={(e) => remake({ like: Number(e.currentTarget.value) })}>
            {likeChoices(ctx, project.state).map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
        <div className="nat-field">
          <span>Level of its made players</span>
          <span className="mk-rating">
            <input type="text" inputMode="numeric" value={level} onChange={(e) => setLevel(e.currentTarget.value)} aria-label="Level" />
            <button type="button" className="imp-btn" disabled={!/^\d{1,2}$/.test(level.trim())} onClick={() => remake({ level: Number(level.trim()) })}>Rate them so</button>
            {team.levelTyped && <button type="button" className="imp-btn is-quiet" onClick={() => remake({ level: null })}>Take it back</button>}
          </span>
          <small className="muted">{team.levelTyped ? 'Typed.' : 'Worked out: from its place in FIFA\'s ranking, else the middle rating of its players of the game.'}</small>
        </div>
      </div>
      {said !== null && <p className="imp-note is-warn">{said}</p>}
      <SquadTable members={team.members} />
      {team.notes.length > 0 && <ul className="imp-plan-lines">{team.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="imp-plan-foot">
        <button
          type="button" className="imp-btn is-quiet"
          onClick={() => (sure ? project.onChange(unmakeNationalTeam(project.state, team.source), null, nationalHref(group.id, row.nation)) : setSure(true))}
        >
          {sure ? 'Click again: it is taken out, with its made players' : 'Take it out'}
        </button>
      </div>
    </section>
  );
}
