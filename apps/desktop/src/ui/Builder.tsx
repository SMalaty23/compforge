/**
 * Builder screen (CLAUDE.md section 7.5). Pick a format, set it up in the inspector and
 * watch the board rebuild: every change makes the engine build the competition again, and
 * the blocks slide to where the new compdata puts them.
 *
 * A format is a template copied from a stock competition, so whatever is built here is
 * made of rows FC 27 itself uses. The screen holds no compdata knowledge of its own: it
 * edits a design (src/project/design.ts) and shows the model the engine makes of it.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_QUALIFIERS, DEFAULT_SORT, FORMAT_RUNS, HALF_SEASON_SORT, isStageBlock, LEAGUE_PHASE_SIZES, type BlocksOptions, type CupEntry, type ZoneCounts } from '@compforge/engine';
import { boardRowsView, type BoardRowsVM } from '../model/block-rows.ts';
import { blocksFlow, type BlocksFlow } from '../model/blocks-flow.ts';
import { continentalExitView } from '../model/continental.ts';
import {
  builderView, cupPairView, FORMATS, leaguePhaseView, nearestGroupCount, phaseSizeKey, THROUGH,
  type BuilderVM, type Choice, type LastSeasonPart, type OpenDesign, type Original,
} from '../model/builder.ts';
import type { Ctx } from '../model/context.ts';
import { boardEntries, nationChoices, tableChoices, type BoardEntries } from '../model/entries.ts';
import type { FlowBlock } from '../model/flow.ts';
import { formatCheckView, type FormatCheckVM } from '../model/format-check.ts';
import { dayLabel, plural } from '../model/format.ts';
import { pickerNote } from '../model/picker.ts';
import { addBlock, connect, makeBlock, moveBlock, removeBlock, removeWire, type PaletteKind } from '../project/blocks.ts';
import { addWayIn, continentalTargets } from '../project/continental.ts';
import { newDesign } from '../project/defaults.ts';
import { partsOf, removeDesign, updateDesign, withLastSeason, withPool, type Design, type DesignKind, type ProjectState } from '../project/design.ts';
import type { Working } from '../project/working.ts';
import { bracketHref, builderHref, competitionHref } from '../router.ts';
import { Guard } from './Crash.tsx';
import { CheckField, GAMES, NumberField, SeasonField, SelectField, SortField, TextField } from './fields.tsx';
import { BlockPalette, BlocksForm, PickedInspector, type ContinentalEdit } from './BlocksEditor.tsx';
import { ReplacesBox } from './Delete.tsx';
import { EntryList, type PoolEdit } from './EntryList.tsx';
import { FlowBoard, type Picked } from './FlowBoard.tsx';
import { ImportedNote } from './ImportedNote.tsx';
import { LeagueRowForm } from './LeagueRow.tsx';
import { PickerNoteLine } from './PickerNote.tsx';
import { Simplifier } from './Simplify.tsx';
import { TeamPicker } from './TeamPicker.tsx';
import { WORLD_REGIONS, WORLD_ROUTE, nationsLeagueTeams, arabCupTeams, asianCupTeams, copaTeams, worldCupTeams } from '@compforge/engine';

function ZoneFields({ zones, onChange }: { zones: ZoneCounts; onChange: (zones: ZoneCounts) => void }): ReactNode {
  const set = (key: Exclude<keyof ZoneCounts, 'champion'>) => (n: number): void => onChange({ ...zones, [key]: Math.max(0, n) });
  return (
    <fieldset className="bgroup">
      <legend>Table zones: where each place goes</legend>
      <CheckField label="1st is the champion" checked={zones.champion} onChange={(champion) => onChange({ ...zones, champion })} />
      <div className="bgrid">
        <NumberField label="Go up" value={zones.promotion} min={0} onChange={set('promotion')} />
        <NumberField label="Promotion play-off" value={zones.promotionPlayoff} min={0} onChange={set('promotionPlayoff')} />
        <NumberField label="May go down" value={zones.relegationPlayoff} min={0} onChange={set('relegationPlayoff')} />
        <NumberField label="Go down" value={zones.relegation} min={0} onChange={set('relegation')} />
      </div>
    </fieldset>
  );
}

// ---------------------------------------------------------------------------
// inspector: one form per format
// ---------------------------------------------------------------------------

type Edit<D extends Design> = (options: Partial<D['options']>) => void;
type Of<K extends DesignKind> = Extract<Design, { kind: K }>;

const NONE: Choice<number> = { value: 0, label: 'None' };

function leagueChoices(vm: BuilderVM, assetId: number): Choice<number>[] {
  // Its own new league is the last choice, not one of the leagues of the database.
  return [...vm.leagues.filter((l) => !(l.value === assetId && vm.written.has(assetId))), { value: -1, label: `A new league, id ${assetId} (CompForge writes it into the database)` }];
}

function LeagueSource({ vm, design, edit }: { vm: BuilderVM; design: Of<'league'> | Of<'splitLeague'>; edit: (o: { leagueId?: number; teams?: number }) => void }): ReactNode {
  const { options } = design;
  return (
    <SelectField
      label="Clubs come from" value={options.leagueId ?? -1} choices={leagueChoices(vm, options.assetId)}
      hint="The league in the database whose clubs fill the table (FillFromLeague)."
      onChange={(league) => {
        const clubs = vm.leagues.find((l) => l.value === league)?.clubs ?? 0;
        // Picking a league also takes its club count, since the table must hold exactly its clubs.
        const next: { leagueId?: number; teams?: number } = league === -1 ? {} : { leagueId: league };
        if (clubs >= 2) next.teams = clubs;
        edit(league === -1 ? { ...next, leagueId: undefined } : next);
      }}
    />
  );
}

function LeagueForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'league'>; edit: Edit<Of<'league'>> }): ReactNode {
  const o = design.options;
  const links: Choice<number>[] = [NONE, ...vm.leagues];
  return (
    <>
      <LeagueSource vm={vm} design={design} edit={(next) => edit(next)} />
      <div className="bgrid">
        <NumberField label="Clubs" value={o.teams} min={2} max={64} onChange={(teams) => edit({ teams, recordPlaces: Math.min(o.recordPlaces, teams) })} />
        <SelectField label="Play each other" value={o.games} choices={GAMES} onChange={(games) => edit({ games })} />
      </div>
      <ZoneFields zones={o.zones} onChange={(zones) => edit({ zones })} />
      <div className="bgrid">
        <SelectField label="League above" value={o.promotesTo ?? 0} choices={links} onChange={(id) => edit({ promotesTo: id === 0 ? undefined : id })} />
        <SelectField label="League below" value={o.relegatesTo ?? 0} choices={links} onChange={(id) => edit({ relegatesTo: id === 0 ? undefined : id })} />
      </div>
      <SortField value={o.sort ?? DEFAULT_SORT} onChange={(sort) => edit({ sort })} />
      <NumberField
        label="Final places kept for next season" value={o.recordPlaces} min={0} max={o.teams}
        hint="What a super cup or another competition can read next season (UpdateTable)."
        onChange={(recordPlaces) => edit({ recordPlaces })}
      />
      <SeasonField value={o.season} onChange={(season) => edit({ season })} />
    </>
  );
}

const TITLE_ROUNDS: readonly Choice[] = [
  { value: 'playIn', label: 'Top 10: 7th to 10th play in, then quarter-finals (Liga MX)' },
  { value: 'top8', label: 'Top 8: quarter-finals, semi-finals, final' },
  { value: 'top4', label: 'Top 4: semi-finals and a final' },
  { value: 'top2', label: 'Top 2: a final' },
];

const YEARS: readonly Choice[] = [
  { value: 'JUL', label: 'Apertura July to December, Clausura January to May (Liga MX)' },
  { value: 'JAN', label: 'Apertura January to May, Clausura July to December (Argentina)' },
];

function AperturaClausuraForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'aperturaClausura'>; edit: Edit<Of<'aperturaClausura'>> }): ReactNode {
  const o = design.options;
  const league = vm.leagues.find((l) => l.value === o.leagueId);
  const [apertura, clausura] = partsOf(design);
  return (
    <>
      <NumberField label="Asset id of the Clausura" value={o.clausuraId} min={1} onChange={(clausuraId) => edit({ clausuraId })} />
      <NumberField
        label="League both are played in" value={o.leagueId} min={1}
        hint={`${vm.written.has(o.leagueId) ? 'A new league: CompForge writes it into the database (below).' : league ? `${league.label}, ${plural(league.clubs, 'club')} in the database.` : 'Not in the database yet.'} It is the league of the clubs, and has no competition of its own: Liga MX is league 341, played as tournaments 85 and 84.`}
        onChange={(leagueId) => edit({ leagueId, ...((vm.leagues.find((l) => l.value === leagueId)?.clubs ?? 0) >= 2 ? { teams: vm.leagues.find((l) => l.value === leagueId)!.clubs } : {}) })}
      />
      <div className="bgrid">
        <NumberField label="Clubs" value={o.teams} min={2} max={64} onChange={(teams) => edit({ teams })} />
        <SelectField label="Play each other" value={o.games} choices={GAMES} onChange={(games) => edit({ games })} />
      </div>
      <SelectField label="For the title" value={o.finals} choices={TITLE_ROUNDS} onChange={(finals) => edit({ finals: finals as Of<'aperturaClausura'>['options']['finals'] })} />
      <CheckField label="Quarter-finals, semi-finals and final over two legs" checked={o.twoLegged} onChange={(twoLegged) => edit({ twoLegged })} />
      <SortField value={o.sort ?? HALF_SEASON_SORT} onChange={(sort) => edit({ sort })} />
      <SelectField label="The year" value={o.start} choices={YEARS} onChange={(start) => edit({ start: start as 'JUL' | 'JAN' })} />
      <p className="bnote">
        Two competitions are made: {apertura?.name || 'the Apertura'} (C{o.assetId}) and {clausura?.name || 'the Clausura'} (C{o.clausuraId}). The board shows the
        Apertura; the Clausura is built the same way. The title rounds are played on Thursdays and Sundays at the end of each tournament.
      </p>
    </>
  );
}

function SplitLeagueForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'splitLeague'>; edit: Edit<Of<'splitLeague'>> }): ReactNode {
  const o = design.options;
  return (
    <>
      <LeagueSource vm={vm} design={design} edit={(next) => edit(next.teams !== undefined ? { ...next, top: Math.floor(next.teams / 2) } : next)} />
      <div className="bgrid">
        <NumberField label="Clubs" value={o.teams} min={4} max={64} onChange={(teams) => edit({ teams, top: Math.min(o.top, teams - 2) })} />
        <SelectField label="Before the split" value={o.games} choices={GAMES} onChange={(games) => edit({ games })} />
        <NumberField label="Clubs in the top table" value={o.top} min={2} max={o.teams - 2} onChange={(top) => edit({ top, recordPlaces: Math.min(o.recordPlaces, top) })} />
        <SelectField label="After the split" value={o.secondGames} choices={GAMES} onChange={(secondGames) => edit({ secondGames })} />
      </div>
      <fieldset className="bgroup">
        <legend>Bottom table</legend>
        <div className="bgrid">
          <NumberField label="May go down" value={o.relegationPlayoff} min={0} onChange={(relegationPlayoff) => edit({ relegationPlayoff: Math.max(0, relegationPlayoff) })} />
          <NumberField label="Go down" value={o.relegation} min={0} onChange={(relegation) => edit({ relegation: Math.max(0, relegation) })} />
        </div>
      </fieldset>
      <SortField value={o.sort ?? DEFAULT_SORT} onChange={(sort) => edit({ sort })} />
      <NumberField label="Final places kept for next season" value={o.recordPlaces} min={0} max={o.top} hint="Taken from the top table." onChange={(recordPlaces) => edit({ recordPlaces })} />
      <SeasonField value={o.season} onChange={(season) => edit({ season })} />
      <p className="bnote">Points carry over on the second stage and the standings on each table, as the Scottish Premiership has it.</p>
    </>
  );
}

const PLAYOFF_FORMATS: readonly Choice[] = [
  { value: 'semis', label: 'Four clubs: semi-finals and a final' },
  { value: 'eliminator', label: 'Six clubs: two eliminators first (FC 27)' },
];

function PlayoffForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'playoff'>; edit: Edit<Of<'playoff'>> }): ReactNode {
  const o = design.options;
  const clubs = o.format === 'eliminator' ? 6 : 4;
  return (
    <>
      <SelectField label="League table" value={o.table} choices={vm.tables} hint="The table whose places play off. The league gets a link to this play-off." onChange={(table) => edit({ table })} />
      <SelectField label="Format" value={o.format} choices={PLAYOFF_FORMATS} onChange={(format) => edit({ format: format as 'semis' | 'eliminator' })} />
      <NumberField
        label="Best place that plays off" value={o.first} min={1}
        hint={`Places ${o.first} to ${o.first + clubs - 1} take part. Mark them as "Promotion play-off" on the league.`}
        onChange={(first) => edit({ first: Math.max(1, first) })}
      />
      <SelectField label="The winner goes up to" value={o.promotesTo} choices={vm.leagues} onChange={(promotesTo) => edit({ promotesTo })} />
      <p className="bnote">Dates follow the league: the play-off starts in the week after its last round.</p>
    </>
  );
}

function RelegationPlayoffForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'relegationPlayoff'>; edit: Edit<Of<'relegationPlayoff'>> }): ReactNode {
  const o = design.options;
  return (
    <>
      <fieldset className="bgroup">
        <legend>Club of the higher league</legend>
        <SelectField label="Table" value={o.upper.table} choices={vm.tables} onChange={(table) => edit({ upper: { ...o.upper, table } })} />
        <NumberField label="Place" value={o.upper.place} min={1} onChange={(place) => edit({ upper: { ...o.upper, place: Math.max(1, place) } })} />
      </fieldset>
      <fieldset className="bgroup">
        <legend>Club of the lower league</legend>
        <SelectField label="Table" value={o.lower.table} choices={vm.tables} onChange={(table) => edit({ lower: { ...o.lower, table } })} />
        <NumberField label="Place" value={o.lower.place} min={1} onChange={(place) => edit({ lower: { ...o.lower, place: Math.max(1, place) } })} />
      </fieldset>
      <div className="bgrid">
        <SelectField label="Winner plays in" value={o.promotesTo} choices={vm.leagues} onChange={(promotesTo) => edit({ promotesTo })} />
        <SelectField label="Loser plays in" value={o.relegatesTo} choices={vm.leagues} onChange={(relegatesTo) => edit({ relegatesTo })} />
      </div>
      <p className="bnote">Two legs, after both leagues have finished.</p>
    </>
  );
}

const PAIRINGS: readonly Choice[] = [
  { value: 'seeded', label: 'Seeded: one pot, the top places wait (Scottish Cup)' },
  { value: 'draw', label: 'A draw before every round (FA Cup)' },
];

/** Who joins a cup: a league and its club count per row; in a drawn cup also the round it joins at. */
function EntryRows({ vm, rounds, drawn, onChange }: {
  vm: BuilderVM; rounds: readonly (readonly CupEntry[])[]; drawn: boolean; onChange: (rounds: CupEntry[][]) => void;
}): ReactNode {
  const flat = rounds.flatMap((list, round) => list.map((entry) => ({ round, entry })));
  const write = (rows: { round: number; entry: CupEntry }[]): void => {
    const count = drawn ? Math.max(1, ...rows.map((r) => r.round + 1)) : 1;
    onChange(Array.from({ length: count }, (_, round) => rows.filter((r) => (drawn ? r.round : 0) === round).map((r) => r.entry)));
  };
  const clubsOf = (league: number): number => vm.leagues.find((l) => l.value === league)?.clubs ?? 0;
  return (
    <fieldset className="bgroup">
      <legend>{drawn ? 'Who enters, and from which round' : 'Who enters'}</legend>
      {flat.map((row, i) => (
        <div className="bentry" key={i}>
          <SelectField
            label="League" value={row.entry.league} choices={vm.leagues}
            onChange={(league) => write(flat.map((r, k) => (k === i ? { round: r.round, entry: { league, clubs: clubsOf(league) || r.entry.clubs } } : r)))}
          />
          <NumberField label="Clubs" value={row.entry.clubs} min={1} onChange={(clubs) => write(flat.map((r, k) => (k === i ? { ...r, entry: { ...r.entry, clubs: Math.max(1, clubs) } } : r)))} />
          {drawn && <NumberField label="Round" value={row.round + 1} min={1} onChange={(n) => write(flat.map((r, k) => (k === i ? { ...r, round: Math.max(0, n - 1) } : r)))} />}
          <button type="button" className="bremove" aria-label="Take this league out" title="Take this league out" disabled={flat.length === 1} onClick={() => write(flat.filter((_, k) => k !== i))}>×</button>
        </div>
      ))}
      <button
        type="button" className="badd"
        onClick={() => {
          const league = vm.leagues.find((l) => !flat.some((r) => r.entry.league === l.value)) ?? vm.leagues[0];
          if (league) write([...flat, { round: drawn ? Math.max(0, ...flat.map((r) => r.round)) + 1 : 0, entry: { league: league.value, clubs: Math.max(1, league.clubs) } }]);
        }}
      >
        + another league
      </button>
    </fieldset>
  );
}

function CupForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'cup'>; edit: Edit<Of<'cup'>> }): ReactNode {
  const o = design.options;
  const drawn = o.pairing === 'draw';
  const twoLegged = new Set(o.twoLegged ?? []);
  return (
    <>
      <SelectField
        label="Pairing" value={o.pairing} choices={PAIRINGS}
        onChange={(pairing) => edit({ pairing: pairing as 'draw' | 'seeded', enter: pairing === 'seeded' ? [o.enter.flat()] : o.enter })}
      />
      <EntryRows vm={vm} rounds={o.enter} drawn={drawn} onChange={(enter) => edit({ enter })} />
      <CheckField
        label="Semi-finals over two legs" checked={twoLegged.has(1)}
        onChange={(on) => edit({ twoLegged: on ? [...twoLegged, 1] : [...twoLegged].filter((n) => n !== 1) })}
      />
      <SeasonField value={o.season} onChange={(season) => edit({ season })} />
      <p className="bnote">
        {drawn
          ? 'Rounds, ties and byes are worked out from who joins where: only the first round has byes, as in the FA Cup.'
          : 'When the clubs are not 2, 4, 8, 16... the lowest places of the pot play a first round and the top places wait. Which club holds which place of the pot is decided by the game.'}
      </p>
    </>
  );
}

/** The clubs each of a design's competitions adds to nations' pools, with how to change them (ENTRY.md §2.10). */
type Pools = (part: number) => PoolEdit | undefined;

function GroupsForm({ ctx, vm, open, design, edit, pools }: { ctx: Ctx; vm: BuilderVM; open: OpenDesign; design: Of<'groupsKnockout'>; edit: Edit<Of<'groupsKnockout'>>; pools: Pools }): ReactNode {
  const o = design.options;
  const twoLegged = new Set(o.twoLegged ?? []);
  const clubs = o.enter.reduce((n, e) => n + e.clubs, 0);
  const through = vm.open?.through ?? null;
  // Whole leagues are dealt out again when the number of groups changes. With other ways in, the groups keep their size.
  const sizeFor = (groups: number): number => (o.fill ? o.groupSize : Math.max(3, Math.floor(clubs / groups)));
  const q = o.qualifiers;
  const goldField = () => copaTeams(ctx.db).CONCACAF.slice(0, 16);
  const otherCups = <>
    <CheckField label="UEFA Nations League" checked={!!o.nationsLeague}
      onChange={on => edit({ arabCup: undefined, worldCup: undefined, copaAmerica: undefined, goldCup: undefined,
        asianCup: undefined, nationsLeague: on ? nationsLeagueTeams(ctx.db) : undefined })} />
    <CheckField label="Arab Cup" checked={!!o.arabCup}
      onChange={on => edit({ nationsLeague: undefined, worldCup: undefined, copaAmerica: undefined, goldCup: undefined, asianCup: undefined,
        arabCup: on ? arabCupTeams(ctx.db) : undefined })} />
    <CheckField label="Concacaf Gold Cup" checked={!!o.goldCup}
      onChange={on => edit({ nationsLeague: undefined, arabCup: undefined, worldCup: undefined, copaAmerica: undefined, asianCup: undefined, goldCup: on ? goldField() : undefined })} />
    <CheckField label="AFC Asian Cup" checked={!!o.asianCup}
      onChange={on => edit({ nationsLeague: undefined, arabCup: undefined, worldCup: undefined, copaAmerica: undefined, goldCup: undefined, asianCup: on ? asianCupTeams(ctx.db) : undefined })} />
  </>;
  if (o.nationsLeague) return <>{otherCups}
    <p className="bnote">UEFA 2026/27 - {o.nationsLeague.flat().length}/54 teams. Home and away every two years.
      League A sends eight teams to the quarterfinals. All three promotion playoff rounds are played.
      Each edition starts with the same groups, regardless of playoff results.</p>
    <button type="button" className="imp-btn" onClick={() => edit({ nationsLeague: nationsLeagueTeams(ctx.db) })}>Reload entrants from National teams</button>
    {o.nationsLeague.map((teams, i) => <details key={i}><summary>League {'ABCD'[Math.floor(i / 4)]}{1 + i % 4} ({teams.length}/{i < 12 ? 4 : 3})</summary>
      <ol>{teams.map(id => <li key={id}>{ctx.teams.get(id)?.name ?? id}</li>)}</ol></details>)}
  </>;
  if (o.arabCup) return <>{otherCups}
    <p className="bnote">The ten highest-rated sides enter directly. Six preliminary winners complete four groups of four in December 2029.</p>
    <button type="button" className="imp-btn" onClick={() => edit({ arabCup: arabCupTeams(ctx.db) })}>Reload entrants from National teams</button>
    <ol>{o.arabCup.map((id, i) => <li key={id}>{ctx.teams.get(id)?.name ?? id} ({i < 10 ? 'direct' : 'preliminary'})</li>)}</ol>
  </>;
  if (o.goldCup || o.asianCup) {
    const gold = o.goldCup;
    return <>{otherCups}
      <p className="bnote">{gold ? 'The 16 highest-rated available Concacaf sides play four groups of four. Four semifinalists and the two quarterfinal losers with the best group records qualify for Copa América.' :
        'The 2027 Asian Cup draw. The top two in each group and the four best third-placed sides advance to the round of 16.'}</p>
      <button type="button" className="imp-btn" onClick={() => edit(gold ? { goldCup: goldField() } : { asianCup: asianCupTeams(ctx.db) })}>Reload entrants from National teams</button>
      {(gold ? [gold] : o.asianCup!).map((teams, g) => <details key={g}><summary>{gold ? 'Entrants' : 'Group ' + String.fromCharCode(65 + g)} ({teams.length})</summary>
        <ol>{teams.map(id => <li key={id}>{ctx.teams.get(id)?.name ?? id}</li>)}</ol></details>)}
    </>;
  }
  const worldToggle = <CheckField label="World Cup with six confederation qualifying routes" checked={!!o.worldCup}
    onChange={on => edit({ copaAmerica: undefined, worldCup: on ? worldCupTeams(ctx.db) : undefined })} />;
  const copa = o.copaAmerica;
  const copaToggle = <CheckField label="Copa América" checked={!!copa}
    onChange={on => edit({ worldCup: undefined, copaAmerica: on ? copaTeams(ctx.db) : undefined })} />;
  const goldSource = vm.rows.find(row => row.design.kind === 'groupsKnockout' && row.design.options.goldCup);
  if (copa) return <>
    {copaToggle}
    <p className="bnote">All ten CONMEBOL teams enter the finals. Six Concacaf guests join them in four groups of four, followed by quarterfinals, semifinals, third place and the final.</p>
    <p>{copa.CONMEBOL.length} South American teams and {copa.CONCACAF.length} Concacaf teams available</p>
    <button type="button" className="imp-btn" onClick={() => {
      const next = copaTeams(ctx.db);
      edit({ copaAmerica: { ...next, qualified: copa.qualified?.filter(id => next.CONCACAF.includes(id)) } });
    }}>Reload entrants from National teams</button>
    {goldSource ? <p className="bnote">Six places come automatically from {goldSource.design.name}: four semifinalists and the two quarterfinal losers with the best group records.</p> : <>
    <CheckField label="Choose the six Gold Cup qualifiers" checked={copa.qualified !== undefined}
      onChange={on => edit({ copaAmerica: { ...copa, qualified: on ? [] : undefined } })} />
    {copa.qualified ? <fieldset><legend>Gold Cup qualifiers ({copa.qualified.length}/6)</legend>
      {copa.CONCACAF.map(id => <CheckField key={id} label={ctx.teams.get(id)?.name ?? String(id)}
        checked={copa.qualified!.includes(id)} onChange={on => {
          const selected = copa.qualified!;
          edit({ copaAmerica: { ...copa, qualified: on ? [...selected, id] : selected.filter(team => team !== id) } });
        }} />)}</fieldset> : <p className="bnote">Career qualifying uses six groups. Every available Concacaf team plays, and each group winner qualifies.</p>}</>}
  </>;
  if (o.worldCup) return <>
    {worldToggle}{copaToggle}{otherCups}
    <p className="bnote">Every host must qualify. The six regions award 46 places. Six playoff teams compete for the last two.
      Direct qualifiers draw from regional pots. Each finals group has one or two UEFA teams. A playoff winner can meet another team from its region. The 2030 finals use the game's 12-group World Cup bracket.</p>
    <button type="button" className="imp-btn" onClick={() => edit({ worldCup: worldCupTeams(ctx.db) })}>Reload entrants from National teams</button>
    {WORLD_REGIONS.map(region => <details key={region} className="bgroup">
      <summary>{region} · {o.worldCup![region].length} entrants</summary>
      <p>{WORLD_ROUTE[region]}</p>
      <ol>{o.worldCup![region].map(id => <li key={id}>{ctx.teams.get(id)?.name ?? id}</li>)}</ol>
    </details>)}
  </>;
  const toggle = <CheckField label="Play qualifiers and finals in one competition" checked={!!q}
    onChange={on => edit({ qualifiers: on ? DEFAULT_QUALIFIERS : undefined,
      ...(on && !o.fill?.length && !o.enter.length ? { fill: [{ teams: [] }] } : {}),
    })} />;
  if (q) {
    const small = Math.floor(q.entrants / q.groups);
    const largeGroups = q.entrants % q.groups;
    return <>
      {worldToggle}{copaToggle}{otherCups}
      {toggle}
      <div className="bgrid">
        <NumberField label="Qualifying places" value={q.entrants} min={25}
          onChange={entrants => edit({ qualifiers: { ...q, entrants } })} />
        <SelectField label="Qualifying groups" value={q.groups}
          choices={[6, 8, 12, 24].map(value => ({ value, label: `${value} groups · top ${24 / value} qualify` }))}
          onChange={groups => edit({ qualifiers: { ...q, groups } })} />
      </div>
      <p className="bnote">{largeGroups > 0 ? `${largeGroups} groups of ${small + 1} and ` : ''}{q.groups - largeGroups} groups of {small} play home and away.
        {' '}The top {24 / q.groups} in each reach the finals draw. Six groups of four play once. The top two and the four best thirds reach the round of 16.</p>
      <EntryList ctx={ctx} legend="Who enters qualifying" places={q.entrants} pot={potOf(open.built.path)}
        fills={o.fill ?? o.enter.map(e => ({ league: e.league }))} leagues={vm.leagues} own={open.built.paths}
        pool={pools(0)} onChange={fill => edit({ fill })} />
      <details className="bgroup"><summary>Qualifying windows and finals dates</summary>
        <p className="bnote">The first edition starts in 2026 and repeats every four years. Smaller groups finish as soon as each pair has played twice.</p>
        <div className="bgrid">{q.days.map((day, i) => <NumberField key={i} label={`Window ${1 + Math.floor(i / 2)} · matchday ${i + 1}`}
          value={day} min={0} hint={dayLabel(day)} onChange={next => edit({ qualifiers: {
            ...q, days: q.days.map((d, j) => i === j ? next : d),
          } })} />)}</div>
        <NumberField label="First day of the finals" value={q.finalsDay} min={0}
          hint={`${dayLabel(q.finalsDay)} · final on ${dayLabel(q.finalsDay + 31)}`}
          onChange={finalsDay => edit({ qualifiers: { ...q, finalsDay } })} />
      </details>
    </>;
  }
  return (
    <>
      {worldToggle}{copaToggle}{otherCups}
      {toggle}
      {o.fill ? (
        <>
          <EntryList
            ctx={ctx} legend="Who enters" pot={potOf(open.built.path)} places={o.groups * o.groupSize} fills={o.fill} leagues={vm.leagues} own={open.built.paths}
            pool={pools(0)} onChange={(fill) => edit({ fill })}
          />
          <p className="bnote">
            The pot has a place for every place of the groups ({o.groups} × {o.groupSize}).{' '}
            <button type="button" className="blink" onClick={() => edit({ fill: undefined })}>Back to whole leagues only</button>
          </p>
        </>
      ) : (
        <>
          <EntryRows vm={vm} rounds={[o.enter]} drawn={false} onChange={(rounds) => edit({ enter: rounds[0] ?? [] })} />
          <p className="bnote">
            <button type="button" className="blink" onClick={() => edit({ fill: o.enter.map((e) => ({ league: e.league })) })}>
              Other ways in
            </button>
            : named teams, the first clubs of another competition, a league with a cap for its country.
          </p>
        </>
      )}
      <SelectField
        label="Into the knockout" value={o.through ?? 'crossed'} choices={THROUGH}
        hint="The ways the game's own competitions have, and no other. Each is a copy of one of them."
        onChange={(next) => {
          // A way has its own numbers of groups: the nearest one is taken, and the clubs are dealt out again.
          const groups = nearestGroupCount(next, o.groups);
          edit({ through: next === 'crossed' ? undefined : next, groups, ...(groups === o.groups ? {} : { groupSize: sizeFor(groups) }) });
        }}
      />
      <div className="bgrid">
        <SelectField label="Groups" value={o.groups} choices={through?.counts ?? []} onChange={(groups) => edit({ groups, groupSize: sizeFor(groups) })} />
        <NumberField label="Clubs per group" value={o.groupSize} min={3} onChange={(groupSize) => edit({ groupSize: Math.max(3, groupSize) })} />
        <SelectField label="Play each other" value={o.games} choices={GAMES} onChange={(games) => edit({ games })} />
      </div>
      <CheckField
        label="Semi-finals over two legs" checked={twoLegged.has(1)}
        onChange={(on) => edit({ twoLegged: on ? [...twoLegged, 1] : [...twoLegged].filter((n) => n !== 1) })}
      />
      <SeasonField value={o.season} onChange={(season) => edit({ season })} />
      {through && <p className="bnote">{through.lines.join(' ')} Copied from <CopiedFrom original={through.original} /></p>}
    </>
  );
}

/** The stock competition a format is copied from, as a link to its bracket while it is still in the tree. */
function CopiedFrom({ original }: { original: Original }): ReactNode {
  // No full stop after the name: the game's own names can end in one ("European Champ.").
  return original.path !== null ? <a href={bracketHref(original.path)}>{original.name}</a> : original.name;
}

/** The pot a format's clubs come out of, once the competition at `path` is built: its first stage's one group. */
const potOf = (path: string | null | undefined): string | null => (path === null || path === undefined ? null : `${path}/S1/G1`);

function LeaguePhaseForm({ ctx, vm, open, design, edit, pools }: { ctx: Ctx; vm: BuilderVM; open: OpenDesign; design: Of<'leaguePhase'>; edit: Edit<Of<'leaguePhase'>>; pools: Pools }): ReactNode {
  const o = design.options;
  const view = leaguePhaseView(ctx, o);
  return (
    <>
      <SelectField
        label="Size" value={view.size} choices={view.sizes}
        hint="The sizes the game's own competitions have, and no other. Each is a copy of one of them."
        onChange={(key) => {
          const size = LEAGUE_PHASE_SIZES.find((s) => phaseSizeKey(s.clubs, s.games) === key);
          // Another size is another original: its pot is ranked as that one ranks its own, until it is said otherwise.
          if (size) edit({ clubs: size.clubs, games: size.games, potSort: undefined });
        }}
      />
      <EntryList ctx={ctx} legend="Who enters" pot={potOf(open.built.path)} places={o.clubs} fills={o.fill} leagues={vm.leagues} own={open.built.paths} pool={pools(0)} onChange={(fill) => edit({ fill })} />
      <SelectField
        label="The pot is ranked by" value={o.potSort ?? view.potSort} choices={view.potSorts}
        hint="The clubs take the table's places in that order. The UEFA cups rank their pot by coefficient, the women's Champions League by team rating."
        onChange={(potSort) => edit({ potSort })}
      />
      <SeasonField value={o.season} onChange={(season) => edit({ season })} />
      <p className="bnote">{view.lines.join(' ')} Copied from <CopiedFrom original={view.original} /></p>
    </>
  );
}

function CupPairForm({ ctx, vm, open, design, edit, pools }: { ctx: Ctx; vm: BuilderVM; open: OpenDesign; design: Of<'cupPair'>; edit: Edit<Of<'cupPair'>>; pools: Pools }): ReactNode {
  const o = design.options;
  const view = cupPairView(ctx);
  const [upper, lower] = open.built.paths;
  return (
    <>
      <EntryList ctx={ctx} legend="Who enters the upper cup" pot={potOf(upper)} places={view.places} fills={o.upperFill} leagues={vm.leagues} own={open.built.paths} pool={pools(0)} onChange={(upperFill) => edit({ upperFill })} />
      <fieldset className="bgroup">
        <legend>The lower cup</legend>
        <TextField label="Name" value={o.lowerName} onChange={(lowerName) => edit({ lowerName })} />
        <NumberField label="Asset id" value={o.lowerId} min={1} onChange={(lowerId) => edit({ lowerId })} />
      </fieldset>
      <EntryList
        ctx={ctx} legend="Who enters the lower cup" pot={potOf(lower)} places={view.places} fills={o.lowerFill} leagues={vm.leagues}
        own={lower === undefined ? open.built.paths : [lower, ...open.built.paths.filter((p) => p !== lower)]} pool={pools(1)} onChange={(lowerFill) => edit({ lowerFill })}
      />
      <SeasonField value={o.season} onChange={(season) => edit({ season })} />
      <p className="bnote">
        {view.lines.join(' ')} A club that is in the upper cup does not come into the lower one: the lower cup waits for it (advance_teamcompdependency).
        The board shows the upper cup. Copied from <CopiedFrom original={view.upper} /> and <CopiedFrom original={view.lower} />
      </p>
    </>
  );
}

const PLACES: readonly Choice<number>[] = [{ value: 1, label: 'Its winner' }, { value: 2, label: 'Its top two' }];

/** What a super cup's source can give: nothing to say when it keeps the places that are asked of it. */
export function keptHint(kept: number | undefined, asked: number): string {
  if (kept === undefined || kept >= asked) return '';
  return kept === 0
    ? 'It keeps no place of its table, so nobody can come from it.'
    : `It keeps only ${plural(kept, 'place')} of its table: ${plural(asked, 'club')} cannot come from it.`;
}

function SuperCupForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'superCup'>; edit: Edit<Of<'superCup'>> }): ReactNode {
  const o = design.options;
  const setSource = (i: number, change: Partial<{ comp: string; places: number }>): void =>
    edit({ from: o.from.map((s, k) => (k === i ? { ...s, ...change } : s)) });
  // What each competition keeps of its table is said with its name: only those places can be read.
  const choices = vm.comps.map((c) => ({ value: c.value, label: `${c.label} · keeps ${c.places === 0 ? 'no place' : plural(c.places, 'place')}` }));
  return (
    <>
      <fieldset className="bgroup">
        <legend>Who plays</legend>
        {o.from.map((source, i) => {
          const hint = keptHint(vm.comps.find((c) => c.value === source.comp)?.places, source.places);
          return (
            <div key={i}>
              <div className="bentry">
                <SelectField label="From" value={source.comp} choices={choices} onChange={(comp) => setSource(i, { comp })} />
                <SelectField label="Takes" value={source.places} choices={PLACES} onChange={(places) => setSource(i, { places })} />
                <button type="button" className="bremove" aria-label="Take this source out" title="Take this source out" disabled={o.from.length === 1} onClick={() => edit({ from: o.from.filter((_, k) => k !== i) })}>×</button>
              </div>
              {hint !== '' && <p className="entry-say is-open">{hint}</p>}
            </div>
          );
        })}
        {o.from.length < 2 && vm.comps.length > 0 && (
          <button type="button" className="badd" onClick={() => edit({ from: [...o.from, { comp: vm.comps[0]!.value, places: 1 }] })}>+ another competition</button>
        )}
      </fieldset>
      <p className="bnote">
        The two clubs are read from last season&apos;s final places of those competitions (initteams.txt), so each of them must keep its
        places: a league&apos;s &quot;final places kept&quot;, a cup&apos;s finalists. A competition of the game has last season&apos;s clubs in
        them. One made here says who they were under &quot;Last season&quot; in its own settings; with nobody there, nobody comes from it in
        the first season.
      </p>
    </>
  );
}

const ORDINALS = ['1st', '2nd', '3rd'];
const ordinal = (n: number): string => ORDINALS[n - 1] ?? `${n}th`;

/** What the list of last season's places is called, by how many places the competition keeps. */
export function lastSeasonLabel(places: number): string {
  if (places === 1) return 'Who won it last season';
  if (places === 2) return "Last season's winner, then the runner-up";
  return `Who finished 1st to ${ordinal(places)} last season, the winner first`;
}

/**
 * Last season's final places of the competitions a design makes (ENTRY.md §5.4, Samer's paper):
 * what another competition reads when a season starts. Set by hand with the team picker, champion
 * first, for as many places as the competition keeps.
 */
export function LastSeasonForm({ ctx, vm, parts, onChange }: {
  ctx: Ctx; vm: Pick<BuilderVM, 'leagues'>; parts: readonly LastSeasonPart[]; onChange: (part: number, teams: number[]) => void;
}): ReactNode {
  if (parts.length === 0) return null;
  return (
    <>
      {parts.map((p) => (
        <fieldset className="bgroup" key={p.part}>
          <legend>{p.label === '' ? 'Last season' : `Last season: ${p.label}`}</legend>
          <TeamPicker
            ctx={ctx} teams={p.teams} leagues={vm.leagues} max={p.places}
            label={lastSeasonLabel(p.places)}
            onChange={(teams) => onChange(p.part, teams)}
          />
          <p className="bfield-hint">
            {p.teams.length === 0
              ? `${plural(p.places, 'place')} of its table ${p.places === 1 ? 'is' : 'are'} kept from one season to the next, and nobody is in ${p.places === 1 ? 'it' : 'them'} yet.`
              : `${p.teams.length} of the ${plural(p.places, 'place')} it keeps ${p.teams.length === 1 ? 'has' : 'have'} a team.`}
            {' '}Another competition reads them when a season starts, as a super cup takes the winner. A place with nobody gives nobody in the
            first season. From the second season on they are the places the season before ended in.
          </p>
        </fieldset>
      ))}
    </>
  );
}

function PreseasonForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'preseason'>; edit: Edit<Of<'preseason'>> }): ReactNode {
  const o = design.options;
  const left = vm.leagues.filter((l) => !o.refLeagues.includes(l.value));
  return (
    <>
      <div className="bfield">
        <span className="bfield-label">Leagues whose clubs can be invited</span>
        <div className="bchips">
          {o.refLeagues.map((league) => (
            <button key={league} type="button" className="bchip" title="Take this league out" onClick={() => edit({ refLeagues: o.refLeagues.filter((l) => l !== league) })}>
              {vm.leagues.find((l) => l.value === league)?.label ?? league} <span aria-hidden="true">×</span>
            </button>
          ))}
          {left.length > 0 && (
            <select className="bchip-add" value="" aria-label="Add a league" onChange={(e) => e.currentTarget.value !== '' && edit({ refLeagues: [...o.refLeagues, Number(e.currentTarget.value)] })}>
              <option value="">+ add</option>
              {left.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          )}
        </div>
      </div>
      <NumberField label="Invitations go out on day" value={o.inviteDay} min={0} hint="A day number as in the schedule: day 0 is Sunday 28 December 2025. Games follow 7, 11 and 15 days later." onChange={(inviteDay) => edit({ inviteDay: Math.max(0, inviteDay) })} />
      <CheckField label="Women's competition" checked={o.women === true} onChange={(women) => edit({ women })} />
      <p className="bnote">Stock shape: 8 clubs, 3 games each. It has no name string in stock, so it has none here.</p>
    </>
  );
}

/** Asks twice: the first click arms it, the second removes. Looking away disarms it. */
function RemoveButton({ onRemove }: { onRemove: () => void }): ReactNode {
  const [armed, setArmed] = useState(false);
  return (
    <button type="button" className={`bdelete${armed ? ' is-armed' : ''}`} onClick={() => (armed ? onRemove() : setArmed(true))} onBlur={() => setArmed(false)}>
      {armed ? 'Click again to remove it' : 'Remove this competition'}
    </button>
  );
}

/** Shown in place of the inspector when a design's settings cannot be drawn, so it can at least be taken out. */
export function BrokenInspector({ message, onRemove }: { message: string; onRemove: () => void }): ReactNode {
  return (
    <aside className="binspector" aria-label="Inspector">
      <h2>These settings cannot be shown</h2>
      <p className="bnote">
        Something in this competition is not in the shape CompForge expects ({message}). It may have been saved by an older version. The rest
        of the project is untouched.
      </p>
      <RemoveButton onRemove={onRemove} />
    </aside>
  );
}

/** One competition's pool as a form changes it: what the view model has for it, and the change written into the design. */
function poolEdit(open: OpenDesign, part: number, change: (next: (d: Design) => Design) => void): PoolEdit | undefined {
  const pool = open.pools[part];
  return pool ? { list: pool.list, clubs: pool.clubs, error: pool.error, onChange: (nation, teams) => change((d) => withPool(d, part, nation, teams)) } : undefined;
}

/** What the forms of a hand-built competition need besides the design: its board, and how to change and pick on it. */
interface BoardEdit {
  ctx: Ctx;
  flow: BlocksFlow;
  setOptions: (next: BlocksOptions) => void;
  onPick: (picked: Picked) => void;
  entries: BoardEntries;
  self: string | null;
  rows: BoardRowsVM;
}

function Inspector({ ctx, vm, open, state, working, onChange, board }: {
  ctx: Ctx; vm: BuilderVM; open: OpenDesign; state: ProjectState; working: Working; onChange: BuilderProps['onChange']; board: BoardEdit | null;
}): ReactNode {
  const { design } = open;
  const change = (next: (d: Design) => Design): void => onChange(updateDesign(state, design.id, next));
  // Each form edits the options of its own kind; the cast is the one place the kinds meet again.
  const edit = (options: object): void => change((d) => ({ ...d, options: { ...d.options, ...options } }) as Design);
  const number = design.kind === 'preseason' ? design.options.code : design.options.assetId;
  const pools: Pools = (part) => poolEdit(open, part, change);
  return (
    <aside className="binspector" aria-label="Inspector">
      <h2>{FORMATS.find((f) => f.kind === design.kind)?.label}</h2>
      {design.kind !== 'preseason' && (
        <TextField label={design.kind === 'cupPair' ? 'Name of the upper cup' : 'Name'} value={design.name} hint="Shown in CompForge now. The game shows it once the string is added in FET." onChange={(name) => change((d) => ({ ...d, name }))} />
      )}
      <div className="bgrid">
        <SelectField label="Where" value={design.parent} choices={vm.parents} onChange={(parent) => change((d) => ({ ...d, parent }))} />
        <NumberField
          label={design.kind === 'preseason' ? 'Number (C...)' : design.kind === 'aperturaClausura' ? 'Asset id of the Apertura' : design.kind === 'cupPair' ? 'Asset id of the upper cup' : 'Asset id'} value={number} min={1}
          onChange={(n) => edit(design.kind === 'preseason' ? { code: n } : { assetId: n })}
        />
      </div>
      <ReplacesBox ctx={ctx} state={state} working={working} design={design.id} onChange={(next) => onChange(next)} />
      {design.kind === 'league' && <LeagueForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'aperturaClausura' && <AperturaClausuraForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'splitLeague' && <SplitLeagueForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'playoff' && <PlayoffForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'relegationPlayoff' && <RelegationPlayoffForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'cup' && <CupForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'groupsKnockout' && <GroupsForm ctx={ctx} vm={vm} open={open} design={design} edit={edit} pools={pools} />}
      {design.kind === 'leaguePhase' && <LeaguePhaseForm ctx={ctx} vm={vm} open={open} design={design} edit={edit} pools={pools} />}
      {design.kind === 'cupPair' && <CupPairForm ctx={ctx} vm={vm} open={open} design={design} edit={edit} pools={pools} />}
      {design.kind === 'superCup' && <SuperCupForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'preseason' && <PreseasonForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'blocks' && board && (
        <BlocksForm ctx={board.ctx} vm={vm} options={design.options} flow={board.flow} setOptions={board.setOptions} onPick={board.onPick} entries={board.entries} self={board.self} rows={board.rows} />
      )}
      <LastSeasonForm ctx={ctx} vm={vm} parts={open.lastSeason} onChange={(part, teams) => change((d) => withLastSeason(d, part, teams))} />
      {design.imported && <ImportedNote imported={design.imported} made={design.clubs ?? []} />}
      {open.league && (
        <LeagueRowForm ctx={ctx} row={open.league} choices={design.league ?? {}} onChange={(league) => change((d) => ({ ...d, league }) as Design)} />
      )}
      <RemoveButton onRemove={() => onChange(removeDesign(state, design.id), null)} />
    </aside>
  );
}

// ---------------------------------------------------------------------------
// the screen
// ---------------------------------------------------------------------------

export interface BuilderProps {
  /** The working model: stock plus everything designed so far. */
  ctx: Ctx;
  state: ProjectState;
  working: Working;
  /** The design that is open, by id. */
  openId: string | null;
  /** Where a new competition goes unless told otherwise: the country that is open in World. */
  home: string;
  /** A new project state, and (when given) the design to open next: an id, or null for none. */
  onChange: (next: ProjectState, open?: string | null, address?: string) => void;
}

function Palette({ vm, ctx, state, openId, home, onChange, blocks }: { vm: BuilderVM; blocks: ReactNode } & Pick<BuilderProps, 'ctx' | 'state' | 'openId' | 'home' | 'onChange'>): ReactNode {
  const [where, setWhere] = useState(home);
  const target = vm.parents.some((p) => p.value === where) ? where : (vm.parents[0]?.value ?? '');
  const add = (kind: DesignKind): void => {
    const design = newDesign(ctx, state, kind, target);
    onChange({ ...state, designs: [...state.designs, design] }, design.id);
  };
  return (
    <aside className="bpalette" aria-label="Formats and your competitions">
      {blocks !== null && (
        <>
          <h2>Blocks</h2>
          {blocks}
        </>
      )}
      <h2>Formats</h2>
      <label className="bfield">
        <span className="bfield-label">Add to</span>
        <select value={target} onChange={(e) => setWhere(e.currentTarget.value)}>
          {vm.parents.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
      </label>
      <div className="bformats">
        {FORMATS.map((format) => (
          <button key={format.kind} type="button" className="bformat" title={format.about} onClick={() => add(format.kind)}>
            <i className={`fswatch is-${format.kind}`} aria-hidden="true" />
            <span>{format.label}</span>
          </button>
        ))}
      </div>
      <h2>Yours</h2>
      {vm.rows.length === 0 ? <p className="hint">Nothing yet. Pick a format above.</p> : (
        <nav className="bdesigns" aria-label="Your competitions">
          {vm.rows.map((row) => (
            <a key={row.design.id} href={builderHref(row.design.id)} className={`bdesign${row.design.id === openId ? ' is-open' : ''}${row.built.error ? ' is-broken' : ''}`} aria-current={row.design.id === openId ? 'true' : undefined}>
              <span className="bdesign-name">{row.design.kind === 'preseason' ? `C${row.design.options.code}` : row.design.name || 'No name yet'}</span>
              <span className="bdesign-where">{row.built.error ? 'Cannot be built yet' : row.where}</span>
            </a>
          ))}
        </nav>
      )}
    </aside>
  );
}

function Writes({ vm, open }: { vm: BuilderVM; open: OpenDesign }): ReactNode {
  const { renumbered } = vm.project;
  return (
    <div className="bwrites">
      <span className="muted">Writes on export:</span>
      {open.writes.map((w) => <span key={w.file} className="bwrite">+{w.lines.toLocaleString('en-GB')} {w.file}</span>)}
      {renumbered.objects > 0 && (
        <span className="muted">
          · ids assigned, and {plural(renumbered.objects, 'later id')} renumbered for you ({renumbered.lines.toLocaleString('en-GB')} lines across the files)
        </span>
      )}
    </div>
  );
}

/** What playing a competition many times over found (KNOCKOUT.md), sentence by sentence. */
export function FormatReport({ vm }: { vm: FormatCheckVM }): ReactNode {
  return (
    <ul className={`bcheck-lines${vm.found ? ' is-found' : ''}`}>
      {vm.lines.map((line, i) => <li key={i}>{line}</li>)}
      {vm.rematch && <li><a href={vm.rematch.href}>See the run with seed {vm.rematch.seed} on the bracket</a></li>}
    </ul>
  );
}

/**
 * "Play it 200 times": the dry run of this one competition, many times over, for a design
 * with a group stage. Samer's paper asks for the count; the button is the Builder's.
 */
function FormatCheck({ ctx, parts }: { ctx: Ctx; parts: OpenDesign['checkable'] }): ReactNode {
  // What was counted, and of which model: any change to the project makes it stale.
  const [done, setDone] = useState<{ model: Ctx['model']; reports: ReadonlyMap<string, FormatCheckVM> } | null>(null);
  if (parts.length === 0) return null;
  const reports = done !== null && done.model === ctx.model ? done.reports : new Map<string, FormatCheckVM>();
  const play = (path: string): void => {
    const report = formatCheckView(ctx, path);
    if (report) setDone({ model: ctx.model, reports: new Map([...reports, [path, report]]) });
  };
  return (
    <section className="bcheck" aria-label="This format, played many times over">
      {parts.map((part) => {
        const report = reports.get(part.path);
        return (
          <div key={part.path} className="bcheck-part">
            {report ? <FormatReport vm={report} /> : (
              <>
                <button type="button" className="bcheck-btn" onClick={() => play(part.path)}>
                  Play {part.label !== '' ? `the ${part.label}` : 'it'} {FORMAT_RUNS} times
                </button>
                <span className="bcheck-hint">
                  Counts how often two clubs of one group meet again straight after the groups, and whether a place ever stays empty.
                  It is the dry run: approximate, not FC&apos;s engine.
                </span>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}

const SEVERITY: Readonly<Record<string, string>> = { error: 'Error', warn: 'Warning', info: 'Note' };

const BLOCK_WORDS: Readonly<Record<FlowBlock['kind'], string>> = {
  entry: 'Entry', table: 'League table', groups: 'Groups', knockout: 'Knockout round', 'two-leg': 'Two-leg tie', pots: 'Draw / pots', exit: 'Exit',
};

export function BuilderScreen({ ctx, state, working, openId, home, onChange }: BuilderProps): ReactNode {
  const vm = builderView(ctx, state, working, openId);
  const { open } = vm;
  // A long cup needs the room: the side panels can be folded away while looking at the board.
  const [wide, setWide] = useState(false);

  // A competition put together from blocks: its board is drawn from the design itself, so it is there while it is not finished.
  const hand = open?.design.kind === 'blocks' ? open.design : null;
  const handOptions = hand?.options ?? null;
  const flow = useMemo(() => (handOptions ? blocksFlow(ctx, handOptions) : null), [ctx, handOptions]);
  const [picked, setPicked] = useState<Picked>(null);
  const [dropColumn, setDropColumn] = useState<number | null>(null);
  /** Why the last wire that was tried could not be made. */
  const [whyNot, setWhyNot] = useState<string | null>(null);
  const handId = hand?.id ?? null;
  useEffect(() => {
    setPicked(null);
    setWhyNot(null);
  }, [handId]);
  const setOptions = (next: BlocksOptions): void => {
    if (hand) onChange(updateDesign(state, hand.id, (d) => ({ ...d, options: next }) as Design));
  };
  // Who every entry of the board brings as the files stand: read from the competition it was built into.
  const builtPath = open?.built.path ?? null;
  const entries = useMemo(() => boardEntries(ctx, handOptions, builtPath), [ctx, handOptions, builtPath]);
  // The lines every block writes: read from the same competition, with the stock competition each row is in.
  const rows = useMemo(() => boardRowsView(ctx, handOptions, builtPath, {
    own: working.designs.flatMap((d) => d.paths),
    simplified: working.simplified.some((s) => s.competition === builtPath && s.error === null),
  }), [ctx, handOptions, builtPath, working]);
  const board: BoardEdit | null = flow ? { ctx, flow, setOptions, onPick: setPicked, entries, self: builtPath, rows } : null;
  const addFromPalette = (kind: PaletteKind, column?: number): void => {
    if (!hand) return;
    const top = vm.leagues[0];
    // A continental exit leads into the one competition of the project it can lead into, when there is exactly one.
    const leads = kind === 'continental' ? continentalTargets(state, hand.id) : [];
    const block = makeBlock(hand.options, kind, {
      league: hand.options.leagueId ?? top?.value ?? 0, clubs: top?.clubs ?? 16,
      comp: tableChoices(ctx, builtPath)[0]?.value ?? '', nation: nationChoices(ctx)[0]?.value ?? 0,
      ...(leads.length === 1 ? { into: leads[0]!.path } : {}),
    });
    setOptions(addBlock(hand.options, block, column));
    setPicked({ kind: 'block', id: block.id });
  };
  // Delete takes out what is picked, unless something is being typed.
  useEffect(() => {
    if (!hand || picked === null) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      e.preventDefault();
      if (picked.kind === 'block') setOptions(removeBlock(hand.options, picked.id));
      else setOptions(hand.options.wires.filter((w) => w.from === picked.from && w.to === picked.to).reduce((o, w) => removeWire(o, w.id), hand.options));
      setPicked(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // A board is one competition: the clubs it adds to nations' pools are changed on its "clubs of a nation" entries.
  const boardPool = open && hand ? poolEdit(open, 0, (next) => onChange(updateDesign(state, hand.id, next))) : undefined;
  // A continental exit of the board: where it can lead, what it asks of that competition, and the one click that changes another design.
  const continental: ContinentalEdit | undefined = hand ? {
    view: (block) => continentalExitView(ctx, state, hand, hand.options, block, builtPath),
    add: (target, fill) => onChange(addWayIn(state, target, fill)),
  } : undefined;
  const pickedInspector = hand && flow && picked !== null
    ? (
      <PickedInspector
        ctx={ctx} vm={vm} options={hand.options} flow={flow} setOptions={setOptions} onPick={setPicked} picked={picked}
        entries={entries} self={builtPath} pool={boardPool} rows={rows} continental={continental}
      />
    )
    : null;

  return (
    <main className={`builder${wide && (open?.flow || flow) ? ' is-wide' : ''}`}>
      <Palette
        vm={vm} ctx={ctx} state={state} openId={openId} home={home} onChange={onChange}
        blocks={hand ? <BlockPalette compType={hand.options.compType} onAdd={addFromPalette} onDragOver={setDropColumn} /> : null}
      />
      <section className="bmain">
        {open ? (
          <>
            <header className="bhead">
              <h1>{open.design.kind === 'preseason' ? `C${open.design.options.code}` : open.design.name || 'No name yet'}</h1>
              <span className="muted">{open.crumbs}</span>
              {open.parts.map((part) => (
                <span className="bhead-links" key={part.path}>
                  {part.label !== '' && <b>{part.label}</b>}
                  <a href={competitionHref(part.path)}>Tables</a>
                  <a href={competitionHref(part.path, 'structure')}>Structure</a>
                  <a href={bracketHref(part.path)}>Bracket</a>
                  <a href={competitionHref(part.path, 'data')}>Compdata</a>
                </span>
              ))}
            </header>
            {hand && flow ? (
              <>
                <FlowBoard
                  vm={flow.vm} wide={wide} onWide={setWide}
                  edit={{
                    picked, onPick: setPicked, dropColumn,
                    onConnect: (from, to) => {
                      const made = connect(hand.options, from, to);
                      setOptions(made.options);
                      setWhyNot(made.why);
                      if (made.wire !== null) setPicked({ kind: 'link', from, to });
                    },
                    onMove: (id, column) => setOptions(moveBlock(hand.options, id, column)),
                    movable: new Set(hand.options.blocks.filter(isStageBlock).map((b) => b.id)),
                    giving: new Set(hand.options.blocks.filter((b) => b.type !== 'exit').map((b) => b.id)),
                  }}
                />
                {whyNot !== null && <p className="bwhy" role="status">Those two cannot be wired: {whyNot}.</p>}
                {flow.open > 0 && (
                  <p className="bopen" role="status">
                    <b>Not finished: {plural(flow.open, 'thing')} to put right.</b> They are marked on the board and listed on the right. It is built as soon as every place is filled.
                  </p>
                )}
                {flow.open === 0 && open.built.error !== null && (
                  <div className="berror" role="alert"><b>This cannot be built yet.</b><span>{open.built.error}</span></div>
                )}
              </>
            ) : open.flow ? <FlowBoard vm={open.flow} wide={wide} onWide={setWide} /> : (
              <div className="berror" role="alert">
                <b>This cannot be built yet.</b>
                <span>{open.built.error}</span>
                <span className="muted">Change the settings on the right; the board comes back as soon as they work.</span>
              </div>
            )}
            {open.flow && <Writes vm={vm} open={open} />}
            {open.flow && <FormatCheck ctx={ctx} parts={open.checkable} />}
            {/* What is built is built like its stock original (Samer: "Stock shape, Simplify button"), so it gets the same note and button. */}
            {open.flow && open.parts.map((part) => (
              <Simplifier key={part.path} ctx={ctx} path={part.path} label={part.label} project={{ state, working, onChange }} />
            ))}
            {/* A competition of national teams the career's picker would not list (the archive "international menus"; Samer: "Note it, build nothing"). */}
            {open.flow && open.parts.map((part) => {
              const note = pickerNote(ctx, part.path);
              return note === null ? null : <PickerNoteLine key={`picker:${part.path}`} note={note} label={open.parts.length > 1 ? part.label : null} />;
            })}
            {open.issues.length > 0 && (
              <ul className="bissues" aria-label="What the validator says about this competition">
                {open.issues.map((issue, i) => (
                  <li key={i} className="bissue"><b className={`issue-sev sev-${issue.sev}`}>{SEVERITY[issue.sev]}</b><span>{issue.msg}</span></li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="bwelcome">
            <h1>Builder</h1>
            <p>
              Pick a format on the left to start a competition. Each format is copied from a real FC 27 competition, so what you build is made of the
              same rows the game&apos;s own competitions use. Set it up on the right and watch the board change.
            </p>
            <p>
              For a shape none of them has, pick <b>From blocks</b>: drag blocks onto the board, pull a wire from the dot on one block to the next,
              and it is built as soon as every place is filled. A country that is not in the game yet is added from its page on the World screen.
            </p>
            <p className="muted">
              What you build shows up everywhere else too: in its country on the World screen, with its own tables, bracket and Structure board.
              Nothing is written until you press Export to FET, and the stock files are never changed.
            </p>
            {vm.rows.length > 0 && (
              <p className="bproject">
                <b>{plural(vm.rows.length, 'competition')} in this project.</b>{' '}
                {vm.project.added.map((a) => `${a.lines > 0 ? '+' : ''}${a.lines.toLocaleString('en-GB')} ${a.file}`).join(' · ')}
                {vm.project.strings > 0 && ` · ${plural(vm.project.strings, 'name')} to add in FET`}
              </p>
            )}
            <div className="blegend" aria-label="What the blocks on the board mean">
              {(['entry', 'table', 'groups', 'knockout', 'two-leg', 'pots', 'exit'] as const).map((kind) => (
                <span key={kind}><i className={`fswatch is-${kind}`} aria-hidden="true" /> {BLOCK_WORDS[kind]}</span>
              ))}
            </div>
          </div>
        )}
      </section>
      {open && (
        <Guard key={open.design.id} fallback={(message) => <BrokenInspector message={message} onRemove={() => onChange(removeDesign(state, open.design.id), null)} />}>
          {pickedInspector ?? <Inspector ctx={ctx} vm={vm} open={open} state={state} working={working} onChange={onChange} board={board} />}
        </Guard>
      )}
    </main>
  );
}
