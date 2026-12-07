/**
 * The Structure view of the Competition screen (CLAUDE.md section 7): stages as columns,
 * groups as cards, a line for every advancement between two groups. Clicking a stage or a
 * group focuses it: its lines light up and the inspector shows what the files say about it.
 *
 * The focus is part of the address, so every state of the board is a plain link.
 *
 * Every stage and every card says what it is for (SMART.md §1, Samer's paper): its jobs as
 * chips, and a sentence in its tooltip, in the inspector and in the list under the board.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import {
  boardView, inspectorView, type BoardCard, type BoardColumn, type BoardVM, type FlowLine, type InspectorVM,
} from '../model/board.ts';
import { BOARD, layoutBoard, type BoardLayout, type CardBox } from '../model/board-layout.ts';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import { competitionHref } from '../router.ts';
import { JobChips } from './bits.tsx';
import { FileCard } from './FileCard.tsx';

const KIND_WORDS: Readonly<Record<BoardCard['kind'], string>> = { table: 'Table', tie: 'Tie', pot: 'Pot', group: 'Group' };

/** What is lit on the board for a focus: the picked cards, and the cards one line away from them. */
function lit(vm: BoardVM, focus: InspectorVM | null): { picked: Set<number>; linked: Set<number> } {
  const picked = new Set<number>();
  const linked = new Set<number>();
  if (!focus) return { picked, linked };
  for (const column of vm.columns) {
    for (const card of column.cards) {
      // A stage picks all of its cards; a section (a group that holds groups) picks the groups inside it.
      if (column.key === focus.key || card.key === focus.key || card.key.startsWith(`${focus.key}/`)) picked.add(card.id);
    }
  }
  for (const edge of vm.edges) {
    if (picked.has(edge.from) && !picked.has(edge.to)) linked.add(edge.to);
    if (picked.has(edge.to) && !picked.has(edge.from)) linked.add(edge.from);
  }
  return { picked, linked };
}

function cardTip(column: BoardColumn, card: BoardCard): string {
  const where = [column.name || column.short, card.short, card.name].filter((s) => s !== '').join(' / ');
  const flows = [...card.arrives.map((a) => `from ${a}`), ...card.leaves.map((l) => `to ${l}`)];
  const facts = [where, ...card.detail, ...flows].join(' · ');
  return card.why === '' ? facts : `${card.jobs.map((j) => j.label).join(' + ')}. ${card.why}\n${facts}`;
}

function Card({ card, column, box, href, state, index }: {
  card: BoardCard; column: BoardColumn; box: CardBox; href: string; state: 'picked' | 'linked' | 'plain' | 'faded'; index: number;
}): ReactNode {
  const chips = [...card.arrives.map((a) => `← ${a}`), ...card.leaves.map((l) => `→ ${l}`)];
  return (
    <a
      href={href}
      className={`bcard is-${card.kind} is-${state}${box.mini ? ' is-mini' : ''}`}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height, ['--i' as string]: index }}
      title={cardTip(column, card)}
      aria-current={state === 'picked' ? 'true' : undefined}
    >
      <span className="bcard-title">
        <span className="bcard-code">{card.short}</span>
        {card.name !== '' && <span className="bcard-name">{card.name}</span>}
        {box.mini && card.name === '' && <span className="bcard-name is-quiet">{plural(card.slots, 'slot')}</span>}
        {box.mini && <JobChips chips={card.jobs} small />}
      </span>
      {!box.mini && <span className="bcard-detail">{KIND_WORDS[card.kind]} · {card.detail.join(' · ')}</span>}
      {!box.mini && card.jobs.length > 0 && <span className="bcard-jobs"><JobChips chips={card.jobs} /></span>}
      {!box.mini && card.dots.length > 0 && (
        <span className="bcard-dots" aria-hidden="true">
          {card.dots.map((tone, i) => <span key={i} className={`bdot tone-${tone}`} />)}
        </span>
      )}
      {!box.mini && chips.length > 0 && <span className="bcard-chips">{chips.join('  ')}</span>}
    </a>
  );
}

function Board({ vm, layout, path, focus }: { vm: BoardVM; layout: BoardLayout; path: string; focus: InspectorVM | null }): ReactNode {
  const { picked, linked } = lit(vm, focus);
  const boxes = new Map(layout.cards.map((b) => [b.id, b]));
  const counts = new Map(vm.edges.map((e) => [`${e.from}>${e.to}`, e]));
  // Clicking what is already picked lets go of it.
  const hrefFor = (key: string): string => competitionHref(path, 'structure', focus?.key === key ? null : key);

  // A wide board scrolls sideways. What is picked is brought into sight: after a link from
  // the inspector, or when the inspector opens and takes the room the card was in.
  const scroller = useRef<HTMLDivElement>(null);
  const pickedKey = focus?.key ?? null;
  useEffect(() => {
    if (pickedKey === null) return;
    const target = scroller.current?.querySelector('[aria-current="true"]');
    if (target instanceof HTMLElement) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [pickedKey]);

  return (
    <div className="board-scroll" ref={scroller}>
      <div className="board" style={{ width: layout.width, height: layout.height }}>
        <svg className="board-edges" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.edges.map((edge, i) => {
            const data = counts.get(`${edge.from}>${edge.to}`)!;
            const on = picked.has(edge.from) || picked.has(edge.to);
            const state = focus ? (on ? ' is-on' : ' is-dim') : '';
            const dashed = edge.back || data.drawn;
            // pathLength makes a solid line one unit long, so one animation draws them all at the same pace.
            // A dashed line keeps its real length (its dashes are in pixels) and fades in instead.
            return (
              <path
                key={i}
                d={edge.path}
                pathLength={dashed ? undefined : 1}
                className={`bedge${edge.back ? ' is-back' : ''}${data.drawn ? ' is-drawn' : ''}${state}`}
                style={{ ['--i' as string]: boxes.get(edge.from)?.column ?? 0 }}
              />
            );
          })}
        </svg>
        {layout.edges.map((edge, i) => {
          const data = counts.get(`${edge.from}>${edge.to}`)!;
          if (data.count < 2) return null;
          const on = picked.has(edge.from) || picked.has(edge.to);
          return (
            <span key={i} className={`bedge-count${focus && !on ? ' is-dim' : ''}`} style={{ left: edge.labelX, top: edge.labelY }} title={`${data.count} lines of advancement`}>
              ×{data.count}
            </span>
          );
        })}
        {vm.columns.map((column, i) => {
          const box = layout.columns[i]!;
          const body = (
            <>
              <span className="bcol-name">{column.name || column.short || 'Groups'}</span>
              <span className="bcol-tags">
                {[column.name !== '' ? column.short : '', ...column.tags].filter((t) => t !== '').map((tag) => <span key={tag} className="btag">{tag}</span>)}
              </span>
              <span className="bcol-jobs"><JobChips chips={column.jobs} /></span>
            </>
          );
          const style = { left: box.x, width: box.width, height: BOARD.head - 8, ['--i' as string]: i };
          const tip = column.why === '' ? undefined : column.why;
          return column.key === ''
            ? <div key={column.id} className="bcol-head" style={style} title={tip}>{body}</div>
            : <a key={column.id} href={hrefFor(column.key)} className={`bcol-head${focus?.key === column.key ? ' is-picked' : ''}`} style={style} title={tip} aria-current={focus?.key === column.key ? 'true' : undefined}>{body}</a>;
        })}
        {vm.columns.flatMap((column, i) => column.cards.map((card) => {
          const state = picked.has(card.id) ? 'picked' : linked.has(card.id) ? 'linked' : focus ? 'faded' : 'plain';
          return <Card key={card.id} card={card} column={column} box={boxes.get(card.id)!} href={hrefFor(card.key)} state={state} index={i} />;
        }))}
      </div>
    </div>
  );
}

function Flow({ title, lines, more, path, empty }: { title: string; lines: FlowLine[]; more: number; path: string; empty: string }): ReactNode {
  return (
    <section className="insp-block">
      <h3>{title}</h3>
      {lines.length === 0 ? <p className="muted">{empty}</p> : (
        <ul className="insp-flow">
          {lines.map((line, i) => (
            <li key={i}>{line.key !== null ? <a href={competitionHref(path, 'structure', line.key)}>{line.text}</a> : line.text}</li>
          ))}
          {more > 0 && <li className="muted">and {more.toLocaleString('en-GB')} more, all in the lines below</li>}
        </ul>
      )}
    </section>
  );
}

function Inspector({ focus, path }: { focus: InspectorVM; path: string }): ReactNode {
  const total = focus.files.reduce((n, f) => n + f.lines.length, 0);
  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="insp-head">
        <span className="insp-code">{focus.code}</span>
        <a className="insp-close" href={competitionHref(path, 'structure')} aria-label="Let go of this object">×</a>
      </div>
      <h2>{focus.name || (focus.level === 'stage' ? 'Stage' : 'Group')}</h2>
      <p className="muted">{focus.facts.join(' · ')}</p>
      {focus.why !== '' && (
        <section className="insp-block insp-why">
          <h3>What it is for</h3>
          <p className="insp-jobs"><JobChips chips={focus.jobs} /></p>
          <p>{focus.why}</p>
        </section>
      )}
      <Flow title="Teams arrive from" lines={focus.arrives} more={focus.moreArrives} path={path} empty={focus.level === 'group' ? 'Nothing fills this group.' : 'No advancement into this stage.'} />
      <Flow title="Teams go to" lines={focus.leaves} more={focus.moreLeaves} path={path} empty={focus.level === 'group' ? 'No advancement out of this group.' : 'No advancement out of this stage.'} />
      <section className="insp-block">
        <h3>Settings <span className="muted">{plural(focus.settings.length, 'line')}</span></h3>
        {focus.settings.length === 0 ? <p className="muted">None of its own.</p> : (
          <table className="insp-settings">
            <tbody>
              {focus.settings.map((s, i) => (
                <tr key={i}>
                  <th scope="row">{s.key}</th>
                  <td>{s.value}{s.refers !== null && <span className="insp-refers"> {s.refers}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="insp-block">
        <h3>Lines in the files <span className="muted">{total.toLocaleString('en-GB')}</span></h3>
        <div className="insp-files">{focus.files.map((file) => <FileCard key={file.file} file={file} shown={8} />)}</div>
      </section>
    </aside>
  );
}

/** Every stage with its jobs and its sentence, in order: the board's own columns as a list to read. */
function StageList({ vm, path, focus }: { vm: BoardVM; path: string; focus: InspectorVM | null }): ReactNode {
  const stages = vm.columns.filter((column) => column.why !== '');
  if (stages.length === 0) return null;
  return (
    <section className="stage-why" aria-label="What every stage is for">
      <h3>What every stage is for</h3>
      <ol>
        {stages.map((column) => {
          const code = column.short || 'Groups';
          const head = (
            <>
              <span className="stage-why-code">{code}</span>
              {column.name !== '' && <span className="stage-why-name">{column.name}</span>}
            </>
          );
          return (
            <li key={column.id} className={focus?.key === column.key && column.key !== '' ? 'is-picked' : undefined}>
              <span className="stage-why-head">
                {column.key === '' ? head : <a href={competitionHref(path, 'structure', column.key)}>{head}</a>}
                <JobChips chips={column.jobs} />
              </span>
              <span className="stage-why-text">{column.why}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function StructureView({ ctx, path, focus }: { ctx: Ctx; path: string; focus: string | null }): ReactNode {
  const vm = boardView(ctx, path);
  if (!vm) return null;
  const layout = layoutBoard(vm);
  const inspector = inspectorView(ctx, path, focus);
  return (
    <div className="structure">
      <div className="structure-main">
        <p className="hint">
          The shape of this competition in the files: {vm.summary.join(' · ')}. Stages run left to right and each card is a group.
          Click a stage or a group to see what it is for, what arrives, what leaves, its settings and its exact lines.
        </p>
        {vm.smart.length > 0 && <p className="hint smart-line">What the stages are for: {vm.smart.join(' · ')}. Every stage and card carries its job; the sentences are under the board.</p>}
        <p className="board-legend">
          <span><i className="bedge-key" /> advancement</span>
          <span><i className="bedge-key is-drawn" /> a draw</span>
          <span><i className="bedge-key is-back" /> back to an earlier stage</span>
          <span><i className="bkind is-table" /> table</span>
          <span><i className="bkind is-tie" /> tie</span>
          <span><i className="bkind is-pot" /> pot</span>
        </p>
        {focus !== null && inspector === null && <p className="insp-missing">Nothing at "{focus}" in this competition.</p>}
        <Board vm={vm} layout={layout} path={path} focus={inspector} />
        <StageList vm={vm} path={path} focus={inspector} />
      </div>
      {inspector && <Inspector focus={inspector} path={path} />}
    </div>
  );
}
