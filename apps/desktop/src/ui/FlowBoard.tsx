/**
 * The Builder's board (CLAUDE.md section 7.5): blocks at the places the layout gives them,
 * wires between them. Because a block keeps its key from one rebuild to the next, the
 * stylesheet slides it to its new place instead of redrawing the board.
 *
 * A board that is put together by hand is the same board with `edit`: a block or a wire
 * can be picked, a wire is drawn by dragging from the dot on a block's right edge to
 * another block, and a stage is moved by dragging it sideways. All of that is pointer
 * work on this one component; what a drag means is decided by whoever passed `edit`.
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { FlowBlock, FlowVM } from '../model/flow.ts';
import { columnLeft, columnUnder, fitScale, FLOW, insertColumnAt, layoutFlow } from '../model/flow-layout.ts';
import { JobChips } from './bits.tsx';

/** What is picked on a board that is being put together: a block, or the wires between two blocks. */
export type Picked = { kind: 'block'; id: string } | { kind: 'link'; from: string; to: string } | null;

export interface FlowEdit {
  picked: Picked;
  onPick: (picked: Picked) => void;
  /** A wire was dragged from one block to another. */
  onConnect: (from: string, to: string) => void;
  /** A stage block was dragged to another column. */
  onMove: (id: string, column: number) => void;
  /** Blocks that can be moved sideways (the stages) and blocks that have clubs to give (everything but an exit). */
  movable: ReadonlySet<string>;
  giving: ReadonlySet<string>;
  /** Where a block dragged from the palette would land: a column to mark, or null. */
  dropColumn: number | null;
}

/** `pointer` is the pointer that started the drag: no other pointer (a second finger, a pen) moves or ends it. */
type Drag =
  | { kind: 'wire'; pointer: number; from: string; x: number; y: number; over: string | null }
  | { kind: 'move'; pointer: number; id: string; startX: number; moved: boolean; column: number };

function Block({ block, x, y, width, height, state, onPointerDown, onPick }: {
  block: FlowBlock; x: number; y: number; width: number; height: number; state: string;
  onPointerDown?: (e: ReactPointerEvent<HTMLDivElement>) => void;
  /** On a board that is being put together: pick this block from the keyboard. */
  onPick?: () => void;
}): ReactNode {
  return (
    <div
      className={`fblock is-${block.kind}${block.tone ? ` tone-${block.tone}` : ''}${block.problem ? ' has-problem' : ''}${state}`}
      style={{ left: x, top: y, width, height }} data-block={block.key} onPointerDown={onPointerDown}
      {...(onPick ? {
        role: 'button', tabIndex: 0, 'aria-label': `${block.label}: ${block.title}`,
        onKeyDown: (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onPick();
        },
      } : {})}
    >
      <div className="fblock-head"><i className="fswatch" aria-hidden="true" /><b>{block.label}</b></div>
      <div className="fblock-body">
        <div className="fblock-title" title={block.title}>{block.title}</div>
        <div className="fblock-sub" title={block.sub}>{block.sub}</div>
        {block.jobs && block.jobs.length > 0 && <div className="fblock-jobs" title={block.why}><JobChips chips={block.jobs} /></div>}
        {block.problem && <div className="fblock-problem" title={block.problem}>{block.problem}</div>}
        {block.dots.length > 0 && (
          <div className="fblock-dots" aria-hidden="true">{block.dots.map((tone, i) => <span key={i} className={`fdot tone-${tone}`} />)}</div>
        )}
      </div>
    </div>
  );
}

/** The padding of `.flow-scroll` on each side, which is not room for the board. */
const FLOW_SCROLL_PAD = 28;

/**
 * The stage column a point of the window would drop a new block at, or null when the
 * point is not over a board. For drags that start outside the board (the palette).
 */
export function boardColumnAt(clientX: number, clientY: number): number | null {
  const scroll = document.querySelector('.flow-scroll');
  const flow = scroll?.querySelector<HTMLElement>('.flow');
  if (!scroll || !flow) return null;
  const outer = scroll.getBoundingClientRect();
  if (clientX < outer.left || clientX > outer.right || clientY < outer.top || clientY > outer.bottom) return null;
  const inner = flow.getBoundingClientRect();
  const scale = Number(flow.dataset.scale ?? '1') || 1;
  return insertColumnAt((clientX - inner.left) / scale, Number(flow.dataset.columns ?? '0'));
}

export function FlowBoard({ vm, wide = false, onWide, edit }: { vm: FlowVM; wide?: boolean; onWide?: (wide: boolean) => void; edit?: FlowEdit }): ReactNode {
  const layout = layoutFlow(vm);
  const boxes = new Map(layout.boxes.map((b) => [b.key, b]));
  const wires = new Map(vm.wires.map((w) => [`${w.from}>${w.to}`, w]));
  const isExit = new Set(vm.blocks.filter((b) => b.band === 'exit').map((b) => b.key));
  // A board that is wider than its place is drawn smaller, down to half size; beyond that it scrolls.
  const scroll = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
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
  // Room for one more column while something is being dropped or moved, so the last gap can be aimed at.
  const width = edit ? Math.max(layout.width, columnLeft(vm.columns) + FLOW.gapX) : layout.width;
  const height = edit ? Math.max(layout.height, 120) : layout.height;
  const scale = fit ? fitScale(width, room) : 1;
  const tooWide = room !== null && width > room;

  // --- dragging: a wire out of a block, or a stage to another column ---
  const [drag, setDrag] = useState<Drag | null>(null);
  const live = useRef<{ drag: Drag | null; edit: FlowEdit | undefined; scale: number; columns: number }>({ drag: null, edit, scale, columns: vm.columns });
  live.current = { drag, edit, scale, columns: vm.columns };
  const toBoard = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = flow.current?.getBoundingClientRect();
    const s = live.current.scale;
    return rect ? { x: (clientX - rect.left) / s, y: (clientY - rect.top) / s } : { x: 0, y: 0 };
  };
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return undefined;
    // The block under the pointer. Its dot sits on its edge as an element of its own, and counts as the block.
    const blockAt = (e: PointerEvent): string | null => {
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-block], [data-port]') as HTMLElement | null;
      return hit?.dataset.block ?? hit?.dataset.port ?? null;
    };
    const onMove = (e: PointerEvent): void => {
      const now = live.current.drag;
      if (!now || e.pointerId !== now.pointer) return;
      const point = toBoard(e.clientX, e.clientY);
      if (now.kind === 'wire') {
        const over = blockAt(e);
        setDrag({ ...now, x: point.x, y: point.y, over: over !== now.from ? over : null });
      } else {
        const moved = now.moved || Math.abs(e.clientX - now.startX) > 6;
        setDrag({ ...now, moved, column: columnUnder(point.x, live.current.columns) });
      }
    };
    const onUp = (e: PointerEvent): void => {
      const now = live.current.drag;
      if (now && e.pointerId !== now.pointer) return;
      const handlers = live.current.edit;
      setDrag(null);
      if (!now || !handlers) return;
      if (now.kind === 'wire') {
        const over = blockAt(e);
        if (over !== null && over !== now.from) handlers.onConnect(now.from, over);
      } else if (now.moved) {
        handlers.onMove(now.id, now.column);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // The handlers read what is current through `live`, so they are set up once per drag.
  }, [dragging]);

  const startWire = (key: string) => (e: ReactPointerEvent<HTMLSpanElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const point = toBoard(e.clientX, e.clientY);
    setDrag({ kind: 'wire', pointer: e.pointerId, from: key, x: point.x, y: point.y, over: null });
  };
  const pressBlock = (key: string) => (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!edit || e.button !== 0) return;
    e.stopPropagation();
    edit.onPick({ kind: 'block', id: key });
    if (edit.movable.has(key)) setDrag({ kind: 'move', pointer: e.pointerId, id: key, startX: e.clientX, moved: false, column: vm.blocks.find((b) => b.key === key)?.column ?? 0 });
  };

  // Where a stage that is being moved would go: the far edge of the column it is held over. Over its own column, nowhere.
  const heldFrom = drag?.kind === 'move' ? (vm.blocks.find((b) => b.key === drag.id)?.column ?? 0) : 0;
  const marker = drag?.kind === 'move'
    ? (drag.moved && drag.column !== heldFrom ? drag.column + (drag.column > heldFrom ? 1 : 0) : null)
    : (edit?.dropColumn ?? null);
  const wireFrom = drag?.kind === 'wire' ? boxes.get(drag.from) : undefined;
  const linkPicked = (from: string, to: string): boolean => edit?.picked?.kind === 'link' && edit.picked.from === from && edit.picked.to === to;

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
      <div className={`flow-scroll${edit ? ' is-editable' : ''}${drag ? ' is-dragging' : ''}`} ref={scroll} onPointerDown={edit ? () => edit.onPick(null) : undefined}>
        <div className="flow" ref={flow} style={{ width, height, zoom: scale }} data-scale={scale} data-columns={vm.columns}>
          <svg className="flow-wires" width={width} height={height} aria-hidden="true">
            {layout.paths.map((p) => {
              const wire = wires.get(`${p.from}>${p.to}`)!;
              const cls = `fwire${wire.tone ? ` tone-${wire.tone}` : ''}${wire.drawn ? ' is-drawn' : ''}${wire.broken ? ' is-broken' : ''}${linkPicked(p.from, p.to) ? ' is-picked' : ''}`;
              return <path key={`${p.from}>${p.to}`} d={p.path} className={cls} />;
            })}
            {edit && layout.paths.map((p) => (
              // A wide, unseen line over each wire: something to click on.
              <path
                key={`hit:${p.from}>${p.to}`} d={p.path} className="fwire-hit" data-link={`${p.from}>${p.to}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  edit.onPick({ kind: 'link', from: p.from, to: p.to });
                }}
              />
            ))}
            {wireFrom && drag?.kind === 'wire' && (
              <path className="fwire is-new" d={`M${wireFrom.x + wireFrom.width},${wireFrom.y + wireFrom.height / 2} L${Math.round(drag.x)},${Math.round(drag.y)}`} />
            )}
          </svg>
          {marker !== null && (
            <span className="fmarker" style={{ left: columnLeft(marker) - FLOW.gapX / 2, top: layout.stageTop, height: Math.max(layout.stageHeight, 96) }} aria-hidden="true" />
          )}
          {layout.paths.map((p) => {
            const wire = wires.get(`${p.from}>${p.to}`)!;
            // An exit says its count itself; between stages the count is the lines of advancement.
            if (wire.count < 2 || isExit.has(p.to)) return null;
            return <span key={`${p.from}>${p.to}`} className="fwire-count" style={{ left: p.labelX, top: p.labelY }}>×{wire.count}</span>;
          })}
          {vm.blocks.map((block) => {
            const box = boxes.get(block.key)!;
            const state = edit
              ? `${edit.picked?.kind === 'block' && edit.picked.id === block.key ? ' is-picked' : ''}${drag?.kind === 'wire' && drag.over === block.key ? ' is-target' : ''}${drag?.kind === 'move' && drag.moved && drag.id === block.key ? ' is-moving' : ''}`
              : '';
            return (
              <Block
                key={block.key} block={block} x={box.x} y={box.y} width={box.width} height={box.height} state={state}
                {...(edit ? { onPointerDown: pressBlock(block.key), onPick: () => edit.onPick({ kind: 'block', id: block.key }) } : {})}
              />
            );
          })}
          {edit && vm.blocks.filter((b) => edit.giving.has(b.key)).map((block) => {
            const box = boxes.get(block.key)!;
            const below = block.band === 'entry';
            return (
              <span
                key={`port:${block.key}`} className="fport" data-port={block.key} title="Drag to another block to wire them"
                style={below ? { left: box.x + box.width / 2 - 7, top: box.y + box.height - 7 } : { left: box.x + box.width - 7, top: box.y + box.height / 2 - 7 }}
                onPointerDown={startWire(block.key)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
