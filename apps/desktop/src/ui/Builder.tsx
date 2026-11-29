/**
 * Builder screen (CLAUDE.md section 7.5). Pick a format, set it up in the inspector and
 * watch the board rebuild: every change makes the engine build the competition again, and
 * the blocks slide to where the new compdata puts them.
 *
 * A format is a template copied from a stock competition, so whatever is built here is
 * made of rows FC 27 itself uses. The screen holds no compdata knowledge of its own: it
 * edits a design (src/project/design.ts) and shows the model the engine makes of it.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_SORT, HALF_SEASON_SORT, SEASON, SORT_RULES, type CupEntry, type SeasonWindow, type ZoneCounts } from '@compforge/engine';
import { builderView, FORMATS, sortLabel, type BuilderVM, type Choice, type OpenDesign } from '../model/builder.ts';
import type { Ctx } from '../model/context.ts';
import type { FlowBlock, FlowVM } from '../model/flow.ts';
import { fitScale, layoutFlow } from '../model/flow-layout.ts';
import { plural } from '../model/format.ts';
import { newDesign } from '../project/defaults.ts';
import { partsOf, removeDesign, updateDesign, type Design, type DesignKind, type ProjectState } from '../project/design.ts';
import type { Working } from '../project/working.ts';
import { bracketHref, builderHref, competitionHref } from '../router.ts';
import { Guard } from './Crash.tsx';

// ---------------------------------------------------------------------------
// the board
// ---------------------------------------------------------------------------

function Block({ block, x, y, width, height }: { block: FlowBlock; x: number; y: number; width: number; height: number }): ReactNode {
  return (
    <div className={`fblock is-${block.kind}${block.tone ? ` tone-${block.tone}` : ''}`} style={{ left: x, top: y, width, height }}>
      <div className="fblock-head"><i className="fswatch" aria-hidden="true" /><b>{block.label}</b></div>
      <div className="fblock-body">
        <div className="fblock-title" title={block.title}>{block.title}</div>
        <div className="fblock-sub" title={block.sub}>{block.sub}</div>
        {block.dots.length > 0 && (
          <div className="fblock-dots" aria-hidden="true">{block.dots.map((tone, i) => <span key={i} className={`fdot tone-${tone}`} />)}</div>
        )}
      </div>
    </div>
  );
}

/** The padding of `.flow-scroll` on each side, which is not room for the board. */
const FLOW_SCROLL_PAD = 28;

export function FlowBoard({ vm, wide = false, onWide }: { vm: FlowVM; wide?: boolean; onWide?: (wide: boolean) => void }): ReactNode {
  const layout = layoutFlow(vm);
  const boxes = new Map(layout.boxes.map((b) => [b.key, b]));
  const wires = new Map(vm.wires.map((w) => [`${w.from}>${w.to}`, w]));
  const isExit = new Set(vm.blocks.filter((b) => b.band === 'exit').map((b) => b.key));
  // A board that is wider than its place is drawn smaller, down to half size; beyond that it scrolls.
  const scroll = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<number | null>(null);
  const [fit, setFit] = useState(true);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return undefined;
    const measure = (): void => setRoom(el.clientWidth - 2 * FLOW_SCROLL_PAD);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const scale = fit ? fitScale(layout.width, room) : 1;
  const tooWide = room !== null && layout.width > room;
  return (
    <div className="flow-frame">
      {(tooWide || wide) && (
        <div className="flow-tools">
          {tooWide && (
            <button type="button" className={`flow-tool${fit ? ' is-on' : ''}`} aria-pressed={fit} onClick={() => setFit(!fit)}>
              {fit ? `Fitted to the width (${Math.round(scale * 100)}%)` : 'Fit to the width'}
            </button>
          )}
          {onWide && (
            <button type="button" className={`flow-tool${wide ? ' is-on' : ''}`} aria-pressed={wide} onClick={() => onWide(!wide)}>
              {wide ? 'Show the side panels' : 'Use the whole window'}
            </button>
          )}
        </div>
      )}
    <div className="flow-scroll" ref={scroll}>
      <div className="flow" style={{ width: layout.width, height: layout.height, zoom: scale }}>
        <svg className="flow-wires" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.paths.map((p) => {
            const wire = wires.get(`${p.from}>${p.to}`)!;
            return <path key={`${p.from}>${p.to}`} d={p.path} className={`fwire${wire.tone ? ` tone-${wire.tone}` : ''}${wire.drawn ? ' is-drawn' : ''}`} />;
          })}
        </svg>
        {layout.paths.map((p) => {
          const wire = wires.get(`${p.from}>${p.to}`)!;
          // An exit says its count itself; between stages the count is the lines of advancement.
          if (wire.count < 2 || isExit.has(p.to)) return null;
          return <span key={`${p.from}>${p.to}`} className="fwire-count" style={{ left: p.labelX, top: p.labelY }}>×{wire.count}</span>;
        })}
        {vm.blocks.map((block) => {
          const box = boxes.get(block.key)!;
          return <Block key={block.key} block={block} x={box.x} y={box.y} width={box.width} height={box.height} />;
        })}
      </div>
    </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// inspector fields
// ---------------------------------------------------------------------------

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <label className="bfield">
      <span className="bfield-label">{label}</span>
      {children}
      {hint !== undefined && <span className="bfield-hint">{hint}</span>}
    </label>
  );
}

export function NumberField({ label, value, min, max, hint, onChange }: {
  label: string; value: number; min?: number; max?: number; hint?: string; onChange: (value: number) => void;
}): ReactNode {
  // What is being typed, while it is not a whole number yet (an emptied field, a lone minus). It is never passed on.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field label={label} {...(hint !== undefined ? { hint } : {})}>
      <input
        type="number" value={draft ?? (Number.isFinite(value) ? String(value) : '')} min={min} max={max}
        onChange={(e) => {
          const text = e.currentTarget.value;
          const n = Number(text);
          if (text !== '' && Number.isInteger(n)) {
            setDraft(null);
            onChange(n);
          } else {
            setDraft(text);
          }
        }}
        onBlur={() => setDraft(null)}
      />
    </Field>
  );
}

export function TextField({ label, value, hint, onChange }: { label: string; value: string; hint?: string; onChange: (value: string) => void }): ReactNode {
  return (
    <Field label={label} {...(hint !== undefined ? { hint } : {})}>
      <input type="text" value={value} spellCheck={false} onChange={(e) => onChange(e.currentTarget.value)} />
    </Field>
  );
}

export function SelectField<T extends string | number>({ label, value, choices, hint, onChange }: {
  label: string; value: T; choices: readonly Choice<T>[]; hint?: string; onChange: (value: T) => void;
}): ReactNode {
  const known = choices.some((c) => c.value === value);
  return (
    <Field label={label} {...(hint !== undefined ? { hint } : {})}>
      <select
        value={String(value)}
        onChange={(e) => {
          const picked = choices.find((c) => String(c.value) === e.currentTarget.value);
          if (picked) onChange(picked.value);
        }}
      >
        {/* A value that is not on the list (a saved project, a league that is gone) stays visible instead of silently changing. */}
        {!known && <option value={String(value)}>{String(value) === '' ? 'Pick one' : `${String(value)} (not found)`}</option>}
        {choices.map((c) => <option key={String(c.value)} value={String(c.value)}>{c.label}</option>)}
      </select>
    </Field>
  );
}

function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }): ReactNode {
  return (
    <label className="bcheck">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span>{label}</span>
    </label>
  );
}

const GAMES: readonly Choice<number>[] = [
  { value: 1, label: 'Once' }, { value: 2, label: 'Twice' }, { value: 3, label: '3 times' }, { value: 4, label: '4 times' },
];

const SEASONS: readonly (Choice & { window: SeasonWindow })[] = [
  { value: 'JUL', label: 'August to May', window: SEASON.JUL },
  { value: 'JAN', label: 'February to October', window: SEASON.JAN },
];

function SeasonField({ value, onChange }: { value: SeasonWindow; onChange: (window: SeasonWindow) => void }): ReactNode {
  const current = SEASONS.find((s) => s.window.firstDay === value.firstDay && s.window.lastDay === value.lastDay)?.value ?? 'JUL';
  return (
    <SelectField
      label="Season" value={current} choices={SEASONS}
      hint="Rounds are put on Saturdays across these months, with Wednesdays added when there are too many."
      onChange={(v) => onChange(SEASONS.find((s) => s.value === v)!.window)}
    />
  );
}

/** Tie-breakers in order: click one to take it out, pick one to add it at the end. */
function SortField({ value, onChange }: { value: readonly string[]; onChange: (rules: string[]) => void }): ReactNode {
  const left = SORT_RULES.filter((r) => !value.includes(r));
  return (
    <div className="bfield">
      <span className="bfield-label">Tie-breakers, in order</span>
      <div className="bchips">
        {value.map((rule) => (
          <button key={rule} type="button" className="bchip" title={`${rule}: click to take it out`} onClick={() => onChange(value.filter((r) => r !== rule))}>
            {sortLabel(rule)} <span aria-hidden="true">×</span>
          </button>
        ))}
        {left.length > 0 && (
          <select className="bchip-add" value="" aria-label="Add a tie-breaker" onChange={(e) => e.currentTarget.value !== '' && onChange([...value, e.currentTarget.value])}>
            <option value="">+ add</option>
            {left.map((rule) => <option key={rule} value={rule}>{sortLabel(rule)}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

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
  return [...vm.leagues, { value: -1, label: `A new league, id ${assetId} (not in the database yet)` }];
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
        hint={`${league ? `${league.label}, ${plural(league.clubs, 'club')} in the database.` : 'Not in the database yet.'} It is the league of the clubs, and has no competition of its own: Liga MX is league 341, played as tournaments 85 and 84.`}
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

const GROUP_COUNTS: readonly Choice<number>[] = [2, 4, 8, 16].map((n) => ({ value: n, label: `${n} groups` }));

function GroupsForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'groupsKnockout'>; edit: Edit<Of<'groupsKnockout'>> }): ReactNode {
  const o = design.options;
  const twoLegged = new Set(o.twoLegged ?? []);
  const clubs = o.enter.reduce((n, e) => n + e.clubs, 0);
  return (
    <>
      <EntryRows vm={vm} rounds={[o.enter]} drawn={false} onChange={(rounds) => edit({ enter: rounds[0] ?? [] })} />
      <div className="bgrid">
        <SelectField label="Groups" value={o.groups} choices={GROUP_COUNTS} onChange={(groups) => edit({ groups, groupSize: Math.max(3, Math.floor(clubs / groups)) })} />
        <NumberField label="Clubs per group" value={o.groupSize} min={3} onChange={(groupSize) => edit({ groupSize: Math.max(3, groupSize) })} />
        <SelectField label="Play each other" value={o.games} choices={GAMES} onChange={(games) => edit({ games })} />
      </div>
      <CheckField
        label="Semi-finals over two legs" checked={twoLegged.has(1)}
        onChange={(on) => edit({ twoLegged: on ? [...twoLegged, 1] : [...twoLegged].filter((n) => n !== 1) })}
      />
      <SeasonField value={o.season} onChange={(season) => edit({ season })} />
      <p className="bnote">The top two of each group go through and cross over: a group winner meets the runner-up of the group mirrored to it.</p>
    </>
  );
}

const PLACES: readonly Choice<number>[] = [{ value: 1, label: 'Its winner' }, { value: 2, label: 'Its top two' }];

function SuperCupForm({ vm, design, edit }: { vm: BuilderVM; design: Of<'superCup'>; edit: Edit<Of<'superCup'>> }): ReactNode {
  const o = design.options;
  const setSource = (i: number, change: Partial<{ comp: string; places: number }>): void =>
    edit({ from: o.from.map((s, k) => (k === i ? { ...s, ...change } : s)) });
  return (
    <>
      <fieldset className="bgroup">
        <legend>Who plays</legend>
        {o.from.map((source, i) => (
          <div className="bentry" key={i}>
            <SelectField label="From" value={source.comp} choices={vm.comps} onChange={(comp) => setSource(i, { comp })} />
            <SelectField label="Takes" value={source.places} choices={PLACES} onChange={(places) => setSource(i, { places })} />
            <button type="button" className="bremove" aria-label="Take this source out" title="Take this source out" disabled={o.from.length === 1} onClick={() => edit({ from: o.from.filter((_, k) => k !== i) })}>×</button>
          </div>
        ))}
        {o.from.length < 2 && vm.comps.length > 0 && (
          <button type="button" className="badd" onClick={() => edit({ from: [...o.from, { comp: vm.comps[0]!.value, places: 1 }] })}>+ another competition</button>
        )}
      </fieldset>
      <p className="bnote">
        The two clubs are read from last season&apos;s final places of those competitions, so each of them must keep its places (a league&apos;s
        &quot;final places kept&quot;, a cup&apos;s finalists) and has nobody to give in its very first season.
      </p>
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

function Inspector({ vm, open, state, onChange }: { vm: BuilderVM; open: OpenDesign; state: ProjectState; onChange: BuilderProps['onChange'] }): ReactNode {
  const { design } = open;
  const change = (next: (d: Design) => Design): void => onChange(updateDesign(state, design.id, next));
  // Each form edits the options of its own kind; the cast is the one place the kinds meet again.
  const edit = (options: object): void => change((d) => ({ ...d, options: { ...d.options, ...options } }) as Design);
  const number = design.kind === 'preseason' ? design.options.code : design.options.assetId;
  return (
    <aside className="binspector" aria-label="Inspector">
      <h2>{FORMATS.find((f) => f.kind === design.kind)?.label}</h2>
      {design.kind !== 'preseason' && (
        <TextField label="Name" value={design.name} hint="Shown in CompForge now. The game shows it once the string is added in FET." onChange={(name) => change((d) => ({ ...d, name }))} />
      )}
      <div className="bgrid">
        <SelectField label="Where" value={design.parent} choices={vm.parents} onChange={(parent) => change((d) => ({ ...d, parent }))} />
        <NumberField
          label={design.kind === 'preseason' ? 'Number (C...)' : design.kind === 'aperturaClausura' ? 'Asset id of the Apertura' : 'Asset id'} value={number} min={1}
          onChange={(n) => edit(design.kind === 'preseason' ? { code: n } : { assetId: n })}
        />
      </div>
      {design.kind === 'league' && <LeagueForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'aperturaClausura' && <AperturaClausuraForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'splitLeague' && <SplitLeagueForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'playoff' && <PlayoffForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'relegationPlayoff' && <RelegationPlayoffForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'cup' && <CupForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'groupsKnockout' && <GroupsForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'superCup' && <SuperCupForm vm={vm} design={design} edit={edit} />}
      {design.kind === 'preseason' && <PreseasonForm vm={vm} design={design} edit={edit} />}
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

function Palette({ vm, ctx, state, openId, home, onChange }: { vm: BuilderVM } & Pick<BuilderProps, 'ctx' | 'state' | 'openId' | 'home' | 'onChange'>): ReactNode {
  const [where, setWhere] = useState(home);
  const target = vm.parents.some((p) => p.value === where) ? where : (vm.parents[0]?.value ?? '');
  const add = (kind: DesignKind): void => {
    const design = newDesign(ctx, state, kind, target);
    onChange({ ...state, designs: [...state.designs, design] }, design.id);
  };
  return (
    <aside className="bpalette" aria-label="Formats and your competitions">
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

const SEVERITY: Readonly<Record<string, string>> = { error: 'Error', warn: 'Warning', info: 'Note' };

const BLOCK_WORDS: Readonly<Record<FlowBlock['kind'], string>> = {
  entry: 'Entry', table: 'League table', groups: 'Groups', knockout: 'Knockout round', 'two-leg': 'Two-leg tie', pots: 'Draw / pots', exit: 'Exit',
};

export function BuilderScreen({ ctx, state, working, openId, home, onChange }: BuilderProps): ReactNode {
  const vm = builderView(ctx, state, working, openId);
  const { open } = vm;
  // A long cup needs the room: the side panels can be folded away while looking at the board.
  const [wide, setWide] = useState(false);
  return (
    <main className={`builder${wide && open?.flow ? ' is-wide' : ''}`}>
      <Palette vm={vm} ctx={ctx} state={state} openId={openId} home={home} onChange={onChange} />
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
            {open.flow ? <FlowBoard vm={open.flow} wide={wide} onWide={setWide} /> : (
              <div className="berror" role="alert">
                <b>This cannot be built yet.</b>
                <span>{open.built.error}</span>
                <span className="muted">Change the settings on the right; the board comes back as soon as they work.</span>
              </div>
            )}
            {open.flow && <Writes vm={vm} open={open} />}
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
            <p className="muted">
              What you build shows up everywhere else too: in its country on the World screen, with its own tables, bracket and Structure board.
              Nothing is written until you press Export to FET, and the stock files are never changed.
            </p>
            {vm.rows.length > 0 && (
              <p className="bproject">
                <b>{plural(vm.rows.length, 'competition')} in this project.</b>{' '}
                {vm.project.added.map((a) => `+${a.lines.toLocaleString('en-GB')} ${a.file}`).join(' · ')}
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
          <Inspector vm={vm} open={open} state={state} onChange={onChange} />
        </Guard>
      )}
    </main>
  );
}
