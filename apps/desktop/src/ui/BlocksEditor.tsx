/**
 * Putting a competition together from blocks (CLAUDE.md section 7.5): the palette of
 * blocks, and the inspector of whatever is picked on the board (a block, the wires
 * between two blocks, or nothing: then the competition itself).
 *
 * Nothing here knows compdata. The board is a list of blocks and wires (the engine's
 * `BlocksOptions`), changed through `project/blocks.ts`; what it means and what is still
 * wrong with it is the engine's word (`model/blocks-flow.ts`).
 */
import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  blockOutputs, DEFAULT_SORT, isEntryBlock, isStageBlock,
  type Block, type BlocksOptions, type BlockWire, type CollectorKeep, type ContinentalLabel, type ExitBlock, type ExitKind, type FillSpec, type KnockoutPairing,
} from '@compforge/engine';
import { rowOrder, rowsOfBlock, type BlockRowsVM, type BoardRowsVM, type RowFileVM, type RowLineVM, type RowSourceVM } from '../model/block-rows.ts';
import { EXIT_WORDS, ROUND_CHOICES, takeWords, type BlocksFlow, type FlowLink } from '../model/blocks-flow.ts';
import type { BuilderVM, Choice } from '../model/builder.ts';
import type { Ctx } from '../model/context.ts';
import type { ContinentalExitVM, ExitWayVM } from '../model/continental.ts';
import { entryKindInfo, fillKind, type BoardEntries } from '../model/entries.ts';
import { fold, ordinalRanges, plural } from '../model/format.ts';
import { teamName } from '../model/names.ts';
import {
  blockOf, BLOCK_PALETTE, connect, moveBlock, moveWire, removeBlock, removeWire, setBlock, setLeague, setWire, stagesOf, type PaletteKind,
} from '../project/blocks.ts';
import type { ContinentalTarget } from '../project/continental.ts';
import { Dotted } from './bits.tsx';
import { EntryOutcomeView, FillForm, type PoolEdit } from './EntryList.tsx';
import { CheckField, GAMES, NumberField, SeasonField, SelectField, SortField } from './fields.tsx';
import { boardColumnAt, type Picked } from './FlowBoard.tsx';
import { TeamPicker } from './TeamPicker.tsx';

// ---------------------------------------------------------------------------
// the palette
// ---------------------------------------------------------------------------

const STAGE_KINDS: ReadonlySet<PaletteKind> = new Set(['table', 'groups', 'knockout', 'twoLeg', 'pot', 'collector']);

/**
 * The blocks that can be put on the board. Click one to add it at the end, or drag it
 * onto the board: a stage lands in the gap it is dropped on.
 */
export function BlockPalette({ compType, onAdd, onDragOver }: {
  compType: BlocksOptions['compType'];
  /** `column` is where a stage block was dropped; left out, it goes last. */
  onAdd: (kind: PaletteKind, column?: number) => void;
  /** The column a dragged stage block is over, for the board's marker; null when it is not over the board. */
  onDragOver: (column: number | null) => void;
}): ReactNode {
  const [ghost, setGhost] = useState<{ label: string; x: number; y: number } | null>(null);
  const press = (kind: PaletteKind, label: string) => (e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    // Only the pointer that picked the block up carries it.
    const pointer = e.pointerId;
    let moved = false;
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer) return;
      moved ||= Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6;
      if (!moved) return;
      setGhost({ label, x: ev.clientX, y: ev.clientY });
      onDragOver(STAGE_KINDS.has(kind) ? boardColumnAt(ev.clientX, ev.clientY) : null);
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointer) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setGhost(null);
      onDragOver(null);
      if (ev.type === 'pointercancel') return;
      if (!moved) return onAdd(kind);
      const column = boardColumnAt(ev.clientX, ev.clientY);
      // Let go anywhere else and nothing is added.
      if (column !== null) onAdd(kind, STAGE_KINDS.has(kind) ? column : undefined);
      return undefined;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  return (
    <div className="bblocks" aria-label="Blocks">
      {BLOCK_PALETTE.filter((item) => item.only === undefined || item.only === compType).map((item) => (
        <button
          key={item.kind} type="button" className="bformat bblock" title={`${item.about} Click to add it, or drag it onto the board.`} data-block-kind={item.kind}
          onPointerDown={press(item.kind, item.label)}
          // The pointer is handled above; this is the keyboard's way in (a click that no pointer made).
          onClick={(e) => e.detail === 0 && onAdd(item.kind)}
        >
          <i className={`fswatch is-${item.swatch}`} aria-hidden="true" />
          <span>{item.label}</span>
        </button>
      ))}
      {ghost && <span className="bghost" style={{ left: ghost.x + 12, top: ghost.y + 12 }} aria-hidden="true">{ghost.label}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// the inspector
// ---------------------------------------------------------------------------

interface EditProps {
  ctx: Ctx;
  vm: BuilderVM;
  options: BlocksOptions;
  flow: BlocksFlow;
  setOptions: (next: BlocksOptions) => void;
  onPick: (picked: Picked) => void;
  /** Who every entry brings as the files stand, once the board is built. */
  entries?: BoardEntries;
  /** Path of the competition the board was built into, when it is. */
  self?: string | null;
  /** The clubs the competition adds to nations' pools: changed on a "clubs of a nation" entry. */
  pool?: PoolEdit | undefined;
  /** The lines every block writes, once the board is built (SMART.md section 6). */
  rows?: BoardRowsVM;
  /** What a continental exit needs of the project around its board. */
  continental?: ContinentalEdit | undefined;
}

/**
 * A continental exit and the rest of the project: where it can lead and what it asks of that
 * competition, and the one thing a board changes outside itself, on a click: the row put among
 * that competition's ways in.
 */
export interface ContinentalEdit {
  view: (block: ExitBlock) => ContinentalExitVM;
  add: (target: ContinentalTarget, fill: FillSpec) => void;
}

/** A block as the board names it: "League", "Semi-finals", "Draw". */
function blockName(flow: BlocksFlow, id: string): string {
  const b = flow.vm.blocks.find((x) => x.key === id);
  return b ? b.title : id;
}

function wireWords(options: BlocksOptions, wire: BlockWire): string {
  const source = blockOf(options, wire.from);
  if (!source) return '';
  return takeWords(source, wire.first ?? 1, wire.count ?? blockOutputs(source) - (wire.first ?? 1) + 1);
}

const PAIRINGS: readonly Choice[] = [
  { value: 'seeded', label: 'First against last: 1 v 8, 2 v 7...' },
  { value: 'halves', label: 'First half against second: 1 v 5, 2 v 6...' },
  { value: 'inOrder', label: 'As they come: 1 v 2, 3 v 4...' },
];
const LEGS: readonly Choice<number>[] = [{ value: 1, label: 'One game' }, { value: 2, label: 'Two legs' }];
/** What the clubs of a collector are ranked by: the key its pot carries (the EURO's, the World Cup's). */
const KEEPS: readonly Choice[] = [
  { value: 'points', label: 'Their points in the groups (advance_pointskeep, as the EURO)' },
  { value: 'record', label: 'Their whole record in the groups (advance_standingskeep, as the World Cup)' },
];

/**
 * What the size of a collector means for the export: stock has two sizes, and any other is a
 * warning of the validator (Samer, 7 Dec 2026: "Any size"). `on` is how many of its clubs go on.
 */
export function collectorSizeWords(clubs: number, on: number): string {
  const stock = 'the best 4 of 6 (the EURO) and the best 8 of 12 (the World Cup)';
  if (on <= 0) return `Stock ranks clubs across groups in two sizes: ${stock}. Any other size can be built; the validator then warns at export, because nobody has seen the game play it.`;
  if (on >= clubs) return 'All of its clubs go on: it only puts them in order.';
  if (clubs === 6 && on === 4) return 'The best 4 of 6 is the size the EURO has.';
  if (clubs === 12 && on === 8) {
    return "The best 8 of 12 is the World Cup's size. There they go on through a stage of their own with a key that a board does not write "
      + '(advance_2026_wc_third_place_setup), so the validator warns at export. The format "Groups, then knockout" copies the World Cup whole.';
  }
  return `The best ${on} of ${clubs} is a size stock does not have (stock: ${stock}). It can be built; the validator warns at export, because nobody has seen the game play it. Try it in the game.`;
}

const EXITS: readonly Choice[] = (['champion', 'promotion', 'promotionPlayoff', 'relegationPlayoff', 'relegation', 'continental'] as const).map((value) => ({ value, label: EXIT_WORDS[value].label.replace('Exit · ', '') }));

/** Named clubs: the ones chosen, and a search over the database to add more. */
export function ClubPicker({ ctx, teams, onChange, label = 'Clubs, in the order they take their places', exclude, about }: {
  ctx: Ctx; teams: readonly number[]; onChange: (teams: number[]) => void;
  label?: string;
  /** Clubs that cannot be picked. */
  exclude?: ReadonlySet<number>;
  /** A few words on a club, shown with it: where it plays now. */
  about?: (team: number) => string;
}): ReactNode {
  const [query, setQuery] = useState('');
  const needle = fold(query.trim());
  const found = needle.length < 2 ? [] : [...ctx.teams.keys()]
    .filter((id) => !teams.includes(id) && !exclude?.has(id))
    .map((id) => ({ id, name: teamName(ctx, id) }))
    .filter((t) => fold(t.name).includes(needle) || String(t.id) === needle)
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    .slice(0, 8);
  return (
    <div className="bfield">
      <span className="bfield-label">{label}</span>
      <div className="bchips">
        {teams.map((id) => (
          <button key={id} type="button" className="bchip" title={`Team ${id}${about ? `, ${about(id)}` : ''}: click to take it out`} onClick={() => onChange(teams.filter((t) => t !== id))}>
            {teamName(ctx, id)} <span aria-hidden="true">×</span>
          </button>
        ))}
        {teams.length === 0 && <span className="muted">None yet.</span>}
      </div>
      <input type="text" value={query} spellCheck={false} placeholder="Find a club by name" aria-label="Find a club by name" onChange={(e) => setQuery(e.currentTarget.value)} />
      {found.length > 0 && (
        <div className="bfound">
          {found.map((t) => (
            <button key={t.id} type="button" className="bchip" onClick={() => onChange([...teams, t.id])}>
              + {t.name}{about && about(t.id) !== '' ? <span> · {about(t.id)}</span> : null}
            </button>
          ))}
        </div>
      )}
      {needle.length >= 2 && found.length === 0 && <span className="bfield-hint">No club of the database has that in its name.</span>}
    </div>
  );
}

/** The wires that fill a block, in the order they fill it. */
function ComesIn({ options, flow, block, setOptions, onPick, entries }: EditProps & { block: Block }): ReactNode {
  const into = options.wires.filter((w) => w.to === block.id);
  if (block.type !== 'exit' && !isStageBlock(block)) return null;
  const status = flow.report.blocks[block.id];
  const seated = entries?.pots.get(block.id);
  const fromEntries = into.filter((w) => {
    const source = blockOf(options, w.from);
    return source !== undefined && isEntryBlock(source);
  }).length;
  return (
    <fieldset className="bgroup">
      <legend>{block.type === 'exit' ? 'What it is about' : `Comes in${status ? `: ${status.filled} of ${status.slots} places` : ''}`}</legend>
      {seated && (
        <>
          <div className={`entry-meter${seated.filled >= seated.places ? ' is-full' : ''}`} role="img" aria-label={`${seated.filled} of ${seated.places} places have a club as the files stand`}>
            <i style={{ width: `${seated.places === 0 ? 0 : Math.min(100, (100 * seated.filled) / seated.places)}%` }} />
          </div>
          <p className="entry-say">As the files stand, {seated.filled} of {seated.places} places have a club when the season starts.</p>
        </>
      )}
      {into.length === 0 && <p className="bnote">Nothing yet. Drag from the dot on another block onto this one.</p>}
      {into.map((w, i) => {
        // A wire that cannot work brings nothing in: it says why instead of being counted.
        const wrong = flow.report.wires[w.id]?.problems[0];
        return (
        <div className="bwire" key={w.id}>
          <button
            type="button" className={`bwire-text${wrong ? ' is-broken' : ''}`} title={wrong ? `Not counted: ${wrong}` : 'Open these wires'}
            onClick={() => onPick({ kind: 'link', from: w.from, to: w.to })}
          >
            <b>{wireWords(options, w)}</b> of {blockName(flow, w.from)}{wrong ? ' (not counted)' : ''}
          </button>
          {isStageBlock(block) && (
            <>
              <button type="button" className="bstep" aria-label="Earlier" title="Earlier" disabled={i === 0} onClick={() => setOptions(moveWire(options, w.id, -1))}>↑</button>
              <button type="button" className="bstep" aria-label="Later" title="Later" disabled={i === into.length - 1} onClick={() => setOptions(moveWire(options, w.id, 1))}>↓</button>
            </>
          )}
          <button type="button" className="bremove" aria-label="Take this wire out" title="Take this wire out" onClick={() => setOptions(removeWire(options, w.id))}>×</button>
          {entries?.rows.get(w.from) && <div className="bwire-brings"><EntryOutcomeView row={entries.rows.get(w.from)!} /></div>}
        </div>
        );
      })}
      {block.type === 'knockout' && into.length > 1 && <p className="bnote">The order matters: the clubs are paired as they are counted here, from the top.</p>}
      {block.type !== 'knockout' && fromEntries > 1 && (
        <p className="bnote">The order matters: each entry takes the next free places, and a club that is in already does not come again.</p>
      )}
    </fieldset>
  );
}

/** A run of a continental exit's places, in words: "1st – 2nd of League", "The winner of Final". */
function wayWords(flow: BlocksFlow, way: ExitWayVM): string {
  return way.of === 'final' ? `The winner of ${blockName(flow, way.source)}` : `${ordinalRanges(way.places)} of ${blockName(flow, way.source)}`;
}

/** Whether the competition an exit leads into has the row one of its ways asks for, and the button that puts it there. */
function WayIn({ way, view, flow, onAdd }: { way: ExitWayVM; view: ContinentalExitVM; flow: BlocksFlow; onAdd: (fill: FillSpec) => void }): ReactNode {
  const { target } = view;
  const name = target?.label ?? '';
  const open = target ? <a className="blink" href={target.href}>Open {name}</a> : null;
  const board = target?.ways === 'board';
  let status: ReactNode;
  switch (way.state) {
    case 'nowhere':
      status = <p className="entry-say is-open">Pick the competition these places lead into.</p>;
      break;
    case 'unsaid':
      status = <p className="entry-say is-open">Pick the league to fall back on first: the row names it.</p>;
      break;
    case 'unbuilt':
      status = <p className="entry-say">It can be put into {name} once this board is finished and built.</p>;
      break;
    case 'there':
      status = (
        <>
          <p className="entry-say is-fallback">✓ It is among the ways into {name}. {open}</p>
          {way.brings !== null && <p className="entry-say">{way.brings}</p>}
        </>
      );
      break;
    case 'several':
      status = <p className="entry-say is-open">{name} has {way.rows} rows of this kind, and together they say something else. Change them there. {open}</p>;
      break;
    case 'differs':
      status = (
        <>
          <p className="entry-say is-open">{name} has this instead: {way.has}.</p>
          {board
            ? <p className="entry-say">It is put together from blocks: change that entry on its own board. {open}</p>
            : <button type="button" className="bcheck-btn" onClick={() => way.fill && onAdd(way.fill)}>Change that row to this one</button>}
        </>
      );
      break;
    default:
      status = board ? (
        <p className="entry-say is-open">
          {name} is put together from blocks, so its ways in are entry blocks on its own board. Put this one there: &quot;Entry · {way.row?.entry.charAt(0).toLowerCase()}{way.row?.entry.slice(1)}&quot;. {open}
        </p>
      ) : (
        <>
          <button type="button" className="bcheck-btn" onClick={() => way.fill && onAdd(way.fill)}>Add it to the ways into {name}</button>
          <p className="entry-say">Nothing is written into {name} until you press it. The row goes in front of the rows that bring a whole league, so it has a place.</p>
        </>
      );
  }
  return (
    <div className="bway">
      <p className="bway-what"><b>{wayWords(flow, way)}</b></p>
      {way.row && <p className="bnote">{way.row.words}. It is written there as {way.row.action}.</p>}
      {status}
      {way.warn !== null && <p className="entry-say is-open">{way.warn}</p>}
      <p className="bnote">{way.labelWords}</p>
    </div>
  );
}

/**
 * A continental exit (Samer, 7 Dec 2026: "Exit adds the way in"), what is picked on it: the
 * competition of the project its places lead into, and the league to fall back on for the
 * winner of a final.
 */
function ContinentalForm({ vm, options, block, setOptions, continental }: EditProps & { block: ExitBlock }): ReactNode {
  const view = continental?.view(block);
  const ofFinal = options.compType === 'CUP' || (view?.ways.some((way) => way.of === 'final') ?? false) || block.backupLeague !== undefined;
  const targets: Choice[] = [
    { value: '', label: 'Pick a competition' },
    ...(view?.targets ?? []),
    ...(view?.gone ? [{ value: view.gone, label: `${view.gone} · not in this project any more` }] : []),
  ];
  return (
    <>
      <SelectField
        label="Leads into" value={block.into ?? ''} choices={targets}
        hint="A competition of this project that sits under a confederation and takes its clubs by ways in: a league phase, a group cup, two cups that hang together, or a cup from blocks."
        onChange={(into) => setOptions(setBlock(options, block.id, (b) => {
          const { into: _old, ...rest } = b as ExitBlock;
          return into === '' ? rest : { ...rest, into };
        }))}
      />
      {view && view.targets.length === 0 && (
        <p className="entry-say is-open">
          This project has no competition these places can lead into yet. Add one under a confederation from the formats on the left:
          &quot;League phase, then knockout&quot;, &quot;Groups, then knockout&quot;, &quot;Two cups that hang together&quot;, or a cup from blocks.
        </p>
      )}
      {ofFinal && (
        <SelectField
          label="When the winner is in already" value={block.backupLeague ?? 0}
          choices={[{ value: 0, label: options.compType === 'LEAGUE' ? 'The next club of its own league' : 'Not said' }, ...vm.leagues.map((l) => ({ value: l.value, label: `The next club of ${l.label}` }))]}
          hint="The winner of the final is in that competition already when it also came in by its league place. The best-placed club of this league that is not in comes instead."
          onChange={(league) => setOptions(setBlock(options, block.id, (b) => {
            const { backupLeague: _old, ...rest } = b as ExitBlock;
            return league === 0 ? rest : { ...rest, backupLeague: league };
          }))}
        />
      )}
      {view && (
        <SelectField
          label="Label next to these places" value={view.label.value} choices={view.label.choices}
          hint={'The game shows it in the table. Stock has two such labels: acl on three league tables, uel on two cup finals. Their texts are the game\'s own '
            + '(CM_Standings_Label_ACL, _UEL; that a label shows the string of its name is read off the names). The game has no text for an African cup, '
            + 'and a text changed in FET changes on every table that has the label.'}
          onChange={(label) => setOptions(setBlock(options, block.id, (b) => {
            const { label: _old, ...rest } = b as ExitBlock;
            return label === '' ? rest : { ...rest, label: label as ContinentalLabel };
          }))}
        />
      )}
    </>
  );
}

/**
 * A continental exit, what it asks of the other competition: for each run of its places the
 * row that brings those clubs in, whether that competition has it, and the button that adds it.
 */
function ContinentalWays({ flow, block, continental }: EditProps & { block: ExitBlock }): ReactNode {
  const view = continental?.view(block);
  return (
    <>
      <fieldset className="bgroup">
        <legend>The way in it asks for</legend>
        {!view && <p className="bnote">Shown in the Builder.</p>}
        {view && view.ways.length === 0 && <p className="bnote">Wire places of a league table into it, or the winner of the final: drag from the dot on that block onto this one.</p>}
        {view?.ways.map((way) => (
          <WayIn key={`${way.of}:${way.source}`} way={way} view={view} flow={flow} onAdd={(fill) => view.target && continental?.add(view.target, fill)} />
        ))}
      </fieldset>
      <p className="bnote">
        In this competition it writes the label next to its places and nothing else. What brings these clubs into the other one is a row of that
        competition, read when a season starts. What the game does with the label besides showing it is not known.
      </p>
    </>
  );
}

function BlockForm(props: EditProps & { block: Block }): ReactNode {
  const { ctx, vm, options, block, setOptions } = props;
  const set = (change: object): void => setOptions(setBlock(options, block.id, (b) => ({ ...b, ...change }) as Block));
  switch (block.type) {
    case 'table':
      return (
        <div className="bgrid">
          <NumberField label="Clubs" value={block.clubs} min={2} max={64} onChange={(clubs) => set({ clubs })} />
          <SelectField label="Play each other" value={block.games} choices={GAMES} onChange={(games) => set({ games })} />
        </div>
      );
    case 'groups':
      return (
        <div className="bgrid">
          <NumberField label="Groups" value={block.groups} min={1} onChange={(groups) => set({ groups })} />
          <NumberField label="Clubs per group" value={block.size} min={2} onChange={(size) => set({ size })} />
          <SelectField label="Play each other" value={block.games} choices={GAMES} onChange={(games) => set({ games })} />
        </div>
      );
    case 'knockout':
      return (
        <>
          <div className="bgrid">
            <NumberField label="Ties" value={block.ties} min={1} hint={`${plural(2 * Math.max(0, block.ties), 'club')} play.`} onChange={(ties) => set({ ties })} />
            <SelectField label="Each tie is" value={block.legs} choices={LEGS} onChange={(legs) => set({ legs })} />
          </div>
          <SelectField
            label="Who meets whom" value={block.pairing} choices={PAIRINGS}
            // The first club of a pair takes slot 1 of the tie: the home side of a one-game tie, and over
            // two legs the side that is at home in the return game (CONFIRMED, Samer; CLAUDE.md section 4.4).
            hint={`Counted in the order the clubs come in (below). ${block.legs === 1 ? 'The first club of each pair is at home.' : 'The second club of each pair is at home first, the first club in the return game.'}`}
            onChange={(pairing) => set({ pairing: pairing as KnockoutPairing })}
          />
          <SelectField
            label="Which round it is" value={block.round ?? ''} choices={ROUND_CHOICES}
            hint="The final is the last tie whose winner goes nowhere else; the rounds before it follow."
            onChange={(round) => setOptions(setBlock(options, block.id, (b) => {
              const { round: _old, ...rest } = b as Extract<Block, { type: 'knockout' }>;
              return round === '' ? rest : { ...rest, round };
            }))}
          />
        </>
      );
    case 'pot':
      return (
        <>
          <NumberField label="Clubs" value={block.clubs} min={1} onChange={(clubs) => set({ clubs })} />
          <CheckField label="Shuffled before its places are read: a draw" checked={block.drawn} onChange={(drawn) => set({ drawn })} />
        </>
      );
    case 'collector':
      return (
        <>
          <p className="bnote">
            A pot nobody plays in. It takes one place of every group (wire the third place of the groups into it), ranks those clubs against each other and
            hands them on best first: its place 1 is the best of them. The clubs in the places that no wire takes on are out.
          </p>
          <NumberField label="Clubs it ranks" value={block.clubs} min={2} hint="One from every group: as many as the group stage has groups." onChange={(clubs) => set({ clubs })} />
          <SelectField
            label="Ranked by" value={block.keep ?? 'points'} choices={KEEPS}
            hint="Then by goal difference, goals scored and wins, as both such pots of stock. The dry run reads the first choice as the points alone; what the game makes of the two keys is not known."
            onChange={(keep) => setOptions(setBlock(options, block.id, (b) => {
              const { keep: _old, ...rest } = b as Extract<Block, { type: 'collector' }>;
              return keep === 'points' ? rest : { ...rest, keep: keep as CollectorKeep };
            }))}
          />
          <p className="bnote">{collectorSizeWords(block.clubs, props.flow.report.blocks[block.id]?.taken ?? 0)}</p>
          <p className="bnote">
            A club that comes in by its rank can be of any group, so it can meet a club of its own group again straight after the groups, as in the EURO.
            &quot;Play it 200 times&quot; under the board says how often.
          </p>
        </>
      );
    case 'entryLeague':
      return (
        <>
          <SelectField
            label="League" value={block.league} choices={vm.leagues}
            hint="Every club of this league in the database comes in."
            onChange={(league) => set({ league, clubs: Math.max(1, vm.leagues.find((l) => l.value === league)?.clubs ?? block.clubs) })}
          />
          <NumberField label="Clubs it brings" value={block.clubs} min={1} hint="How many places it takes. It must be the number of clubs the league has in the game." onChange={(clubs) => set({ clubs })} />
        </>
      );
    case 'entryClubs':
      return <TeamPicker ctx={ctx} teams={block.teams} leagues={vm.leagues} onChange={(teams) => set({ teams })} />;
    case 'entryRule':
      return (
        <>
          <p className="bnote">{entryKindInfo(fillKind(block.fill)).about} It writes {entryKindInfo(fillKind(block.fill)).action}.</p>
          <FillForm ctx={ctx} fill={block.fill} leagues={vm.leagues} self={props.self ?? null} pool={props.pool} onChange={(fill) => set({ fill })} />
          <CheckField
            label="A fallback: it takes no place of its own, and only counts when the entries before it come up short"
            checked={block.spare === true}
            onChange={(spare) => setOptions(setBlock(options, block.id, (b) => {
              const { spare: _old, ...rest } = b as Extract<Block, { type: 'entryRule' }>;
              return spare ? { ...rest, spare: true } : rest;
            }))}
          />
        </>
      );
    case 'exit': {
      const moves = block.exit === 'promotion' || block.exit === 'promotionPlayoff' || block.exit === 'relegation' || block.exit === 'relegationPlayoff';
      const up = block.exit === 'promotion' || block.exit === 'promotionPlayoff';
      return (
        <>
          <SelectField label="What happens to these clubs" value={block.exit} choices={EXITS} onChange={(exit) => set({ exit: exit as ExitKind })} />
          {moves && (
            <SelectField
              label={up ? 'The league above' : 'The league below'} value={block.league ?? 0} choices={[{ value: 0, label: 'Not said' }, ...vm.leagues]}
              onChange={(league) => setOptions(setBlock(options, block.id, (b) => {
                const { league: _old, ...rest } = b as Extract<Block, { type: 'exit' }>;
                return league === 0 ? rest : { ...rest, league };
              }))}
            />
          )}
          {block.exit === 'continental' && <ContinentalForm {...props} block={block} />}
        </>
      );
    }
  }
}

const BLOCK_TITLES: Readonly<Record<Block['type'], string>> = {
  table: 'League table', groups: 'Groups', knockout: 'Knockout round', pot: 'Draw / pots', collector: 'Collector', entryLeague: 'Entry from a league',
  entryClubs: 'Entry of picked teams', entryRule: 'Entry', exit: 'Exit',
};

/** The heading of a picked block: a rule entry is named by its way in. */
function blockHeading(block: Block): string {
  if (block.type === 'knockout' && block.legs === 2) return 'Two-leg tie';
  if (block.type !== 'entryRule') return BLOCK_TITLES[block.type];
  const label = entryKindInfo(fillKind(block.fill)).label;
  return `Entry: ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

function Problems({ list }: { list: readonly string[] }): ReactNode {
  if (list.length === 0) return null;
  return <ul className="btodo" role="alert">{list.map((p, i) => <li key={i}>{p.charAt(0).toUpperCase() + p.slice(1)}.</li>)}</ul>;
}

// ---------------------------------------------------------------------------
// the rows a block writes
// ---------------------------------------------------------------------------

/** Lines of one source that a file card shows before "Show all". */
const ROWS_SHOWN = 4;

/** Where the rows of a group are in the loaded files, in a sentence. */
function RowsFrom({ source, count }: { source: RowSourceVM; count: number }): ReactNode {
  if (source.kind === 'none') return <p className="brows-from">{count === 1 ? 'No row like it is' : 'No rows like these are'} in the loaded files.</p>;
  const where = (
    <>
      <a href={source.href} title="Its lines in the files">{source.name}</a>
      {source.otherKind && `, on another kind of ${source.otherKind}`}
    </>
  );
  if (source.kind === 'same') return <p className="brows-from">{count === 1 ? 'The same row is' : `The same ${count.toLocaleString('en-GB')} rows are`} in {where}.</p>;
  return <p className="brows-from">Like <code>{source.row}</code> in {where}: the value here is this board&apos;s own.</p>;
}

/** One line as it is written, with its number in the file and the block it names. */
function RowLine({ line, width, flow, onPick, file }: { line: RowLineVM; width: number; flow: BlocksFlow; onPick: (picked: Picked) => void; file?: boolean }): ReactNode {
  return (
    <span className="file-line">
      <span className="file-no">{file ? `${line.file} ` : ''}{String(line.line).padStart(width, ' ')}</span>
      {line.text}
      {line.also !== null && (
        <>
          {'  '}
          <button type="button" className="brows-also" title="Open that block" onClick={() => onPick({ kind: 'block', id: line.also! })}>→ {blockName(flow, line.also)}</button>
        </>
      )}
      {'\n'}
    </span>
  );
}

const widthOf = (lines: readonly RowLineVM[]): number => String(Math.max(0, ...lines.map((l) => l.line))).length;

/** The lines a block writes into one file, by the stock competition rows like them are in. */
function RowsCard({ file, flow, onPick }: { file: RowFileVM; flow: BlocksFlow; onPick: (picked: Picked) => void }): ReactNode {
  const [all, setAll] = useState(false);
  const folded = file.groups.some((g) => g.lines.length > ROWS_SHOWN);
  const width = widthOf(file.groups.flatMap((g) => g.lines));
  return (
    <section className="file-card brows-file" aria-label={`${file.file}.txt`}>
      <div className="file-head">
        <span className="file-name">{file.file}.txt</span>
        <span className="file-why"><Dotted parts={[file.why, plural(file.count, 'line')]} /></span>
      </div>
      {file.groups.map((group, i) => {
        const shown = all ? group.lines : group.lines.slice(0, ROWS_SHOWN);
        return (
          <div className="brows-group" key={i}>
            <RowsFrom source={group.source} count={group.lines.length} />
            <pre className="file-lines">
              {shown.map((line) => <RowLine key={line.line} line={line} width={width} flow={flow} onPick={onPick} />)}
              {shown.length < group.lines.length && <span className="brows-rest">{' '.repeat(width)} and {plural(group.lines.length - shown.length, 'more line')}{'\n'}</span>}
            </pre>
          </div>
        );
      })}
      {folded && (
        <button type="button" className="more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? 'Show fewer lines' : `Show all ${file.count.toLocaleString('en-GB')} lines`}
        </button>
      )}
    </section>
  );
}

/** The lines of a block, or of the competition itself: a count for each file, then the lines. */
function RowsFiles({ of, flow, onPick, rows }: { of: string; flow: BlocksFlow; onPick: (picked: Picked) => void; rows: BlockRowsVM }): ReactNode {
  return (
    <>
      <div className="bwrites" aria-label="Lines for each file">
        {rows.files.map((f) => <span key={f.file} className="bwrite">+{f.count.toLocaleString('en-GB')} {f.file}</span>)}
      </div>
      {/* A card keeps "Show all" to itself: it starts folded again for another block. */}
      <div className="insp-files">{rows.files.map((f) => <RowsCard key={`${of}:${f.file}`} file={f} flow={flow} onPick={onPick} />)}</div>
    </>
  );
}

/** Why a board's rows are not listed, in a sentence. Null when they are. */
function rowsUnlisted(rows: BoardRowsVM | undefined): string | null {
  if (rows === undefined || rows.state === 'unbuilt') return 'Listed once the board is finished and built.';
  if (rows.state === 'changed') return `Not listed: ${rows.why}.`;
  return null;
}

/** What a block that writes no line of its own says instead. */
function noRowsWords(block: Block): string {
  if (block.type === 'exit') {
    if (block.exit === 'continental') {
      return block.label === 'none'
        ? 'No line in this competition. Its row is a line of the competition these places lead into (above).'
        : 'No line of its own. The label next to its places is a line of the block they are places of (below), and its row is a line of the competition these places lead into (above).';
    }
    return block.exit === 'champion'
      ? 'No line of its own. That these places are the champion is written on the block they are places of.'
      : 'No line of its own: it names no league, or another exit names the same one first. What its places mean is written on the block they are places of.';
  }
  return 'No line of its own.';
}

/**
 * The exact lines a block writes, file by file, each with the stock competition its row is
 * in (SMART.md section 6, Samer's paper), and after them the lines other blocks write about it.
 */
function BlockRows({ block, flow, onPick, rows }: EditProps & { block: Block }): ReactNode {
  const unlisted = rowsUnlisted(rows);
  if (unlisted !== null || rows === undefined) {
    return (
      <fieldset className="bgroup brows">
        <legend>Rows it writes</legend>
        <p className="bnote">{unlisted}</p>
      </fieldset>
    );
  }
  const mine = rowsOfBlock(rows, block.id);
  return (
    <>
      <fieldset className="bgroup brows">
        <legend>Rows it writes: {mine.count === 0 ? 'none' : plural(mine.count, 'line')}</legend>
        {mine.count === 0 ? <p className="bnote">{noRowsWords(block)}</p> : <RowsFiles of={block.id} flow={flow} onPick={onPick} rows={mine} />}
      </fieldset>
      {mine.aboutCount > 0 && (
        <details className="brows-about" open={mine.count === 0}>
          <summary>Rows other blocks write about it: {plural(mine.aboutCount, 'line')}</summary>
          {mine.about.map((said) => (
            <div className="brows-group" key={said.by}>
              <p className="brows-from">
                Written by <button type="button" className="blink" onClick={() => onPick({ kind: 'block', id: said.by })}>{blockName(flow, said.by)}</button>:
              </p>
              <pre className="file-lines">
                {said.lines.map((line) => <RowLine key={`${line.file}:${line.line}`} line={{ ...line, also: null }} width={widthOf(said.lines)} flow={flow} onPick={onPick} file />)}
              </pre>
            </div>
          ))}
        </details>
      )}
    </>
  );
}

/**
 * Every block of the board with its count of lines, and the lines that are the competition's
 * own. Together they are the whole competition, which is what "Writes on export" counts.
 */
function BoardRows({ vm, options, flow, onPick, rows }: EditProps): ReactNode {
  const unlisted = rowsUnlisted(rows);
  if (unlisted !== null || rows === undefined || rows.state !== 'listed') {
    return (
      <fieldset className="bgroup brows">
        <legend>Rows by block</legend>
        <p className="bnote">{unlisted}</p>
      </fieldset>
    );
  }
  const counted = (vm.open?.writes ?? []).reduce((n, w) => n + w.lines, 0);
  const pointing = Math.max(0, counted - rows.total);
  return (
    <fieldset className="bgroup brows">
      <legend>Rows by block: {plural(rows.total, 'line')}</legend>
      <ul className="brows-list">
        {rowOrder(options).map((id) => {
          const shown = flow.vm.blocks.find((b) => b.key === id);
          const count = rowsOfBlock(rows, id).count;
          return (
            <li key={id}>
              <button type="button" className="blink" title="Open the block and its rows" onClick={() => onPick({ kind: 'block', id })}>{shown?.title || id}</button>
              <span className="brows-kind">{shown?.label ?? ''}</span>
              <span className="brows-count">{count === 0 ? 'no line of its own' : plural(count, 'line')}</span>
            </li>
          );
        })}
      </ul>
      <details className="brows-about">
        <summary>The competition itself: {plural(rows.competition.count, 'line')}</summary>
        <RowsFiles of="competition" flow={flow} onPick={onPick} rows={rows.competition} />
      </details>
      <p className="bnote">
        Together they are every line of the competition, none twice. Pick a block to see its lines and where each is in the stock files.
        {pointing > 0 && ` "Writes on export" also counts ${plural(pointing, 'line')} of other competitions that point at this one.`}
      </p>
    </fieldset>
  );
}

function PickedBlock(props: EditProps & { block: Block }): ReactNode {
  const { options, flow, block, setOptions, onPick, entries } = props;
  const stages = stagesOf(options);
  const column = isStageBlock(block) ? stages.indexOf(block) : -1;
  const brings = isEntryBlock(block) ? entries?.rows.get(block.id) : undefined;
  return (
    <aside className="binspector" aria-label="Inspector">
      <button type="button" className="bback" onClick={() => onPick(null)}>‹ The competition</button>
      <h2>{blockHeading(block)}</h2>
      <Problems list={flow.report.blocks[block.id]?.problems ?? []} />
      <BlockForm {...props} />
      {isEntryBlock(block) && (
        <fieldset className="bgroup">
          <legend>Who it brings, as the files stand</legend>
          {brings ? <EntryOutcomeView row={brings} /> : <p className="bnote">Shown once the board is built and this entry is wired to a pot or a table.</p>}
          {brings && brings.clubs.length === 0 && brings.state === 'applied' && !brings.fallback && <p className="entry-say">Nobody: every club it names is in already, or it has none to give.</p>}
        </fieldset>
      )}
      <ComesIn {...props} />
      {block.type === 'exit' && block.exit === 'continental' && <ContinentalWays {...props} block={block} />}
      <BlockRows {...props} />
      {column !== -1 && stages.length > 1 && (
        <div className="bgrid">
          <button type="button" className="badd" disabled={column === 0} onClick={() => setOptions(moveBlock(options, block.id, column - 1))}>‹ Earlier</button>
          <button type="button" className="badd" disabled={column === stages.length - 1} onClick={() => setOptions(moveBlock(options, block.id, column + 1))}>Later ›</button>
        </div>
      )}
      <button
        type="button" className="bdelete"
        onClick={() => {
          setOptions(removeBlock(options, block.id));
          onPick(null);
        }}
      >
        Remove this block and its wires
      </button>
    </aside>
  );
}

/** What the numbers of a wire count, by the kind of block it comes out of. */
function countingHint(source: Block): string {
  switch (source.type) {
    case 'knockout': return `A round gives its ${plural(source.ties, 'winner')} first (1 to ${source.ties}), then its losers (${source.ties + 1} to ${2 * source.ties}).`;
    case 'groups': return `Groups give the winners of all ${source.groups} groups first, then the runners-up, and so on.`;
    case 'pot': return source.drawn ? 'The pot is shuffled first, so its places are a draw.' : 'The places of the pot, in the order it was filled.';
    case 'collector': return 'The places of a collector are a ranking: 1 is the best of its clubs. The places that go on are 1 to n, with no gap.';
    default: return 'The places of the table, from the top.';
  }
}

function PickedLink(props: EditProps & { link: FlowLink }): ReactNode {
  const { options, flow, link, setOptions, onPick } = props;
  const source = blockOf(options, link.from);
  const target = blockOf(options, link.to);
  if (!source || !target) return null;
  const outputs = blockOutputs(source);
  return (
    <aside className="binspector" aria-label="Inspector">
      <button type="button" className="bback" onClick={() => onPick(null)}>‹ The competition</button>
      <h2>Wire</h2>
      <p className="bnote">
        From <button type="button" className="blink" onClick={() => onPick({ kind: 'block', id: source.id })}>{blockName(flow, source.id)}</button> to{' '}
        <button type="button" className="blink" onClick={() => onPick({ kind: 'block', id: target.id })}>{blockName(flow, target.id)}</button>.
      </p>
      {link.wires.map((w) => {
        const first = w.first ?? 1;
        const count = w.count ?? outputs - first + 1;
        return (
          <fieldset className="bgroup" key={w.id}>
            <legend>{wireWords(options, w) || 'Nothing'}</legend>
            <Problems list={flow.report.wires[w.id]?.problems ?? []} />
            {isEntryBlock(source) ? <p className="bnote">An entry brings all of its clubs.</p> : (
              <>
                <div className="bgrid">
                  <NumberField label="From number" value={first} min={1} max={outputs} onChange={(n) => setOptions(setWire(options, w.id, { first: n, count }))} />
                  <NumberField label="How many" value={count} min={1} max={outputs} onChange={(n) => setOptions(setWire(options, w.id, { first, count: n }))} />
                </div>
                {source.type === 'knockout' && (
                  <div className="bgrid">
                    <button type="button" className="badd" onClick={() => setOptions(setWire(options, w.id, { first: 1, count: source.ties }))}>The winners</button>
                    <button type="button" className="badd" onClick={() => setOptions(setWire(options, w.id, { first: source.ties + 1, count: source.ties }))}>The losers</button>
                  </div>
                )}
              </>
            )}
            <button
              type="button" className="bdelete"
              onClick={() => {
                setOptions(removeWire(options, w.id));
                if (link.wires.length === 1) onPick(null);
              }}
            >
              Take this wire out
            </button>
          </fieldset>
        );
      })}
      {!isEntryBlock(source) && (
        <>
          <p className="bnote">{countingHint(source)}</p>
          <button
            type="button" className="badd"
            title="Another run of clubs between the same two blocks, for clubs that are not next to each other"
            onClick={() => setOptions(connect(options, source.id, target.id).options)}
          >
            + another run of clubs
          </button>
        </>
      )}
    </aside>
  );
}

/** The inspector of whatever is picked on the board, or null when nothing is: then the competition's own form is shown. */
export function PickedInspector(props: EditProps & { picked: Picked }): ReactNode {
  const { picked, options, flow } = props;
  if (picked?.kind === 'block') {
    const block = blockOf(options, picked.id);
    return block ? <PickedBlock {...props} block={block} /> : null;
  }
  if (picked?.kind === 'link') {
    const link = flow.links.find((l) => l.from === picked.from && l.to === picked.to);
    return link ? <PickedLink {...props} link={link} /> : null;
  }
  return null;
}

/** How many final places are kept for next season. -1 leaves it to the engine, which does what stock does. */
const KEPT: readonly Choice<number>[] = [
  { value: -1, label: 'As stock: the finalists of a cup, the champion of a league with a final, the top four of a table' },
  { value: 0, label: 'Nothing' },
  ...[1, 2, 3, 4, 5, 6, 8, 10].map((n) => ({ value: n, label: n === 1 ? '1 place' : `${n} places` })),
];

const KINDS: readonly Choice[] = [
  { value: 'LEAGUE', label: 'A league: league tables, with or without rounds after them' },
  { value: 'CUP', label: 'A cup: pots, groups and knockout rounds' },
];

/** The competition's own settings, shown while nothing is picked on the board. */
export function BlocksForm(props: EditProps): ReactNode {
  const { vm, options, flow, setOptions, onPick } = props;
  const todo: { text: string; pick: Picked }[] = [
    ...flow.report.problems.map((text) => ({ text, pick: null })),
    ...options.blocks.flatMap((b) => (flow.report.blocks[b.id]?.problems ?? []).map((text) => ({ text: `${blockName(flow, b.id)}: ${text}`, pick: { kind: 'block', id: b.id } as Picked }))),
    ...options.wires.flatMap((w) => (flow.report.wires[w.id]?.problems ?? []).map((text) => ({ text: `Wire from ${blockName(flow, w.from)}: ${text}`, pick: { kind: 'link', from: w.from, to: w.to } as Picked }))),
  ];
  // Its own new league is the last choice, not one of the leagues of the database.
  const leagueChoices: Choice<number>[] = [
    ...vm.leagues.filter((l) => !(l.value === options.assetId && vm.written.has(options.assetId))),
    { value: -1, label: `A new league, id ${options.assetId} (CompForge writes it into the database)` },
  ];
  return (
    <>
      <SelectField
        label="It is" value={options.compType} choices={KINDS}
        onChange={(compType) => {
          const { leagueId: _old, ...rest } = options;
          setOptions(compType === 'LEAGUE' ? { ...rest, compType: 'LEAGUE', leagueId: options.leagueId ?? vm.leagues[0]?.value ?? options.assetId } : { ...rest, compType: 'CUP' });
        }}
      />
      {options.compType === 'LEAGUE' && (
        <SelectField
          label="Played in the league" value={options.leagueId !== undefined && leagueChoices.some((l) => l.value === options.leagueId) ? options.leagueId : -1} choices={leagueChoices}
          hint="The league of the database whose statistics it keeps (ClearLeagueStats, UpdateLeagueStats). The entry that brings its clubs follows."
          onChange={(league) => setOptions(setLeague(options, league === -1 ? options.assetId : league, vm.leagues.find((l) => l.value === league)?.clubs ?? 0))}
        />
      )}
      {todo.length > 0 ? (
        <fieldset className="bgroup">
          <legend>To finish: {plural(todo.length, 'thing')}</legend>
          <ul className="btodo">
            {todo.map((t, i) => (
              <li key={i}>{t.pick ? <button type="button" className="blink" onClick={() => onPick(t.pick)}>{t.text}</button> : t.text}</li>
            ))}
          </ul>
        </fieldset>
      ) : <p className="bnote">Every place is filled: it can be built.</p>}
      <SortField value={options.sort ?? DEFAULT_SORT} onChange={(sort) => setOptions({ ...options, sort })} />
      <SelectField
        label="Final places kept for next season" value={options.recordPlaces ?? -1} choices={KEPT}
        hint="What a super cup or another competition can read next season (UpdateTable). They are read from the final when there is one, else from the first table."
        onChange={(places) => {
          const { recordPlaces: _old, ...rest } = options;
          setOptions(places === -1 ? rest : { ...rest, recordPlaces: places });
        }}
      />
      <SeasonField value={options.season} onChange={(season) => setOptions({ ...options, season })} />
      <BoardRows {...props} />
      <p className="bnote">
        Drag a block from the left onto the board, or click it. Drag from the dot on a block to another block to wire them. Click a block or a wire
        to change it; drag a stage sideways to move it. Every round of every stage gets a date in order, on Saturdays across the season.
      </p>
    </>
  );
}
