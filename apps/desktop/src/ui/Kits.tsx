/**
 * Kits screen (CLAUDE.md section 10): the painted kits of the clubs CompForge makes. A club is
 * painted a home, an away and a goalkeeper kit from its colours by rule, all clubs at once or
 * one at a time, and every kit can then be changed by hand: its pattern, its colours, its
 * sleeves and side panels.
 *
 * The pictures are the kit maker's own (tools/kits): the shirt's texture laid out flat as it
 * goes into the game, and the shirt cut out of it, front and back. The screen asks for them
 * through `KitsUi`, which the app wires to its data source; it makes no call of its own.
 *
 * A change is shown at once and written into the project a moment later: writing twenty clubs
 * into the tables again takes about half a second, too long for every step of a colour that is
 * being dragged.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KIT_PATTERNS, KIT_SLOTS, kitSlotName, type ClubKit, type KitColors, type KitPartColor, type KitPattern, type PaintedKit } from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import {
  kitRow, newKit, paintAll, paintClub, pictureKey, planKits, removeKit, setKit, unpaintAll, unpaintClub, withColor, withPattern,
  type DefaultKit, type KitClub, type KitFrom, type KitRow, type KitsPlan,
} from '../project/kits.ts';
import type { MadeClub, ProjectState } from '../project/design.ts';
import { importHref, kitsHref } from '../router.ts';
import type { KitPicture } from '../workspace/kits.ts';
import { Dotted } from './bits.tsx';
import type { ProjectHandle } from './NationBuild.tsx';

/** The kit maker's pictures as the screen gets them, and the one thing it can ask for. */
export interface KitsUi {
  /** The pictures that are there, by what makes two kits the same picture (`pictureKey`). */
  pictures: ReadonlyMap<string, KitPicture>;
  /** Why the kit maker could not paint, or null. */
  error: string | null;
  /** The kits that are on screen now. The ones with no picture yet are painted. */
  onWant: (kits: readonly PaintedKit[]) => void;
}

/** A screen with no kit maker behind it. */
export const NO_KIT_PICTURES: KitsUi = { pictures: new Map(), error: null, onWant: () => {} };

/** How long a change waits before it is written into the project. */
const WRITE_AFTER_MS = 500;

const PATTERN_WORDS: Readonly<Record<KitPattern, string>> = {
  plain: 'Plain', stripes: 'Stripes', hoops: 'Hoops', halves: 'Halves', sash: 'Sash', chevron: 'Chevron',
};

const cap = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);
const kitTitle = (slot: number): string => `${cap(kitSlotName(slot))} kit`;

function Swatch({ color, title }: { color: string; title?: string }): ReactNode {
  return <span className="kit-swatch" style={{ background: color }} title={title ?? color} aria-hidden="true" />;
}

/** Where a kit's colours come from, in words. */
function fromWords(from: KitFrom | null, club: KitClub, slot: number): string {
  if (from === 'source') return "The club's own colours, from the world database.";
  if (from === 'like-club') return `The colours of ${club.like.name}'s ${kitSlotName(slot)} kit: the source has none for this club.`;
  if (from === 'made-up') return 'Made up from the home kit: no source names it.';
  // The rule paints a home, an away and a goalkeeper kit; any other kit is one that was added here.
  if (!club.rule?.some((d) => d.kit.slot === slot)) return `Added by hand: the rule paints no ${kitSlotName(slot)} kit.`;
  return 'Changed by hand.';
}

/**
 * A button for what cannot be taken back. When something made by hand would be lost
 * (`careful`), the first click says so and the second does it, as "Remove this competition"
 * does in the Builder.
 */
function TwoClicks({ label, again, careful, title, onDo }: { label: string; again: string; careful: boolean; title?: string; onDo: () => void }): ReactNode {
  const [armed, setArmed] = useState(false);
  const click = (): void => {
    if (careful && !armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    onDo();
  };
  return (
    <button type="button" className={`imp-btn is-quiet${armed ? ' is-armed' : ''}`} {...(title !== undefined ? { title } : {})} onClick={click} onBlur={() => setArmed(false)}>
      {armed ? again : label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// sidebar
// ---------------------------------------------------------------------------

function Sidebar({ plan, selected }: { plan: KitsPlan; selected: number | null }): ReactNode {
  // The clubs of one competition together, in the order the competitions are in the project.
  const leagues: { name: string; clubs: KitClub[] }[] = [];
  for (const club of plan.clubs) {
    const last = leagues[leagues.length - 1];
    if (last && last.name === club.league) last.clubs.push(club);
    else leagues.push({ name: club.league, clubs: [club] });
  }
  return (
    <aside className="sidebar" aria-label="Clubs CompForge makes">
      {leagues.map((league) => (
        <div key={`${league.name}:${league.clubs[0]!.teamId}`} className="side-confed">
          <span className="side-label">{league.name}</span>
          {league.clubs.map((club) => {
            const home = club.kits?.find((k) => k.slot === KIT_SLOTS.home)?.painted.colors;
            return (
              <a
                key={club.teamId} href={kitsHref(club.teamId)}
                className={`side-nation${club.teamId === selected ? ' is-selected' : ''}${club.kits === null ? ' is-empty' : ''}`}
                aria-current={club.teamId === selected ? 'page' : undefined}
              >
                <span className="side-nation-name">
                  {home !== undefined && <span className="kit" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${home.body} 0 58%, ${home.trim} 58% 100%)` }} />}
                  {club.name}
                </span>
                <span className="side-nation-tag">{club.kits === null ? 'not painted' : plural(club.kits.length, 'kit')}</span>
              </a>
            );
          })}
        </div>
      ))}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// one kit
// ---------------------------------------------------------------------------

/** The kit maker's two pictures of a kit, or what stands in for them until they are there. */
function KitArt({ painted, picture, label, failed }: { painted: PaintedKit; picture: KitPicture | undefined; label: string; failed: boolean }): ReactNode {
  // While another colour is being painted the last picture stays, dimmed, so the card does not jump.
  const [last, setLast] = useState<KitPicture | undefined>(picture);
  useEffect(() => {
    if (picture !== undefined) setLast(picture);
  }, [picture]);
  const shown = picture ?? last;
  if (shown === undefined) {
    return (
      <div className="kitcard-art is-waiting">
        <div className="kitcard-blank" style={{ background: painted.colors.body, borderColor: painted.colors.trim }} aria-hidden="true" />
        <p className="muted" role="status">{failed ? 'No picture: the kit maker did not paint it.' : 'The kit maker is painting it...'}</p>
      </div>
    );
  }
  return (
    <div className={`kitcard-art${picture === undefined ? ' is-stale' : ''}`}>
      <figure className="kitcard-shirt">
        <img src={shown.shirt} alt={`${label}: the shirt, front and back`} />
        <figcaption>Front and back</figcaption>
      </figure>
      <figure className="kitcard-flat">
        <img src={shown.flat} alt={`${label}: the shirt's texture, laid out flat`} />
        <figcaption>The texture, flat</figcaption>
      </figure>
    </div>
  );
}

/** One colour of a kit: the colour itself, and for a colour that can be left out, a way back to that. */
function ColorField({ label, value, picked, unpicked, onChange }: {
  label: string; value: string; picked: boolean;
  /** What the colour is while none is picked ("as the shirt"); left out for a colour that is always picked. */
  unpicked?: string;
  onChange: (color: string | null) => void;
}): ReactNode {
  return (
    <div className="kit-color">
      <label className="bfield">
        <span className="bfield-label">{label}</span>
        <span className="kit-color-pick">
          <input type="color" value={value} onChange={(e) => onChange(e.currentTarget.value)} />
          <code>{value}</code>
        </span>
      </label>
      {unpicked !== undefined && (picked
        ? <button type="button" className="more" onClick={() => onChange(null)}>{cap(unpicked)} again</button>
        : <span className="bfield-hint">{cap(unpicked)}</span>)}
    </div>
  );
}

const PARTS: readonly { value: KitPartColor; label: string }[] = [{ value: 'body', label: "The shirt's colour" }, { value: 'second', label: 'The second colour' }];

function PartField({ label, value, onChange }: { label: string; value: KitPartColor; onChange: (value: KitPartColor) => void }): ReactNode {
  return (
    <label className="bfield">
      <span className="bfield-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.currentTarget.value === 'second' ? 'second' : 'body')}>
        {PARTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
    </label>
  );
}

function KitCard({ club, row, picture, failed, onChange, onRemove }: {
  club: KitClub; row: KitRow; picture: KitPicture | undefined; failed: boolean;
  /** Left out: the kit is shown and cannot be changed. */
  onChange?: (kit: ClubKit) => void;
  onRemove?: () => void;
}): ReactNode {
  const { kit, painted } = row;
  const title = kitTitle(row.slot);
  const color = (part: keyof KitColors) => (value: string | null): void => onChange?.(withColor(kit, part, value));
  const part = (key: 'sleeves' | 'panels') => (value: KitPartColor): void => {
    const { [key]: _was, ...rest } = kit;
    onChange?.(value === 'second' ? { ...rest, [key]: 'second' } : rest);
  };
  const sided = painted.pattern === 'halves' || painted.pattern === 'sash';
  const two = painted.pattern !== 'plain' || painted.sleeves === 'second' || painted.panels === 'second';
  return (
    <section className="kitcard" aria-label={`${club.name}, ${title.toLowerCase()}`}>
      <header className="kitcard-head">
        <h3>{title}</h3>
        <span className="muted">{fromWords(row.from, club, row.slot)}</span>
        {onRemove && <button type="button" className="imp-btn is-quiet" onClick={onRemove}>Take it out</button>}
      </header>
      <KitArt painted={painted} picture={picture} label={`${club.name}, ${title.toLowerCase()}`} failed={failed} />
      {onChange && (
        <div className="kitcard-form">
          <label className="bfield">
            <span className="bfield-label">Pattern</span>
            <select value={painted.pattern} onChange={(e) => onChange(withPattern(kit, e.currentTarget.value as KitPattern))}>
              {KIT_PATTERNS.map((p) => <option key={p} value={p}>{PATTERN_WORDS[p]}</option>)}
            </select>
          </label>
          <ColorField label="Shirt" value={painted.colors.body} picked onChange={color('body')} />
          <ColorField
            label={painted.pattern === 'plain' ? 'Second colour' : `Second colour (the ${PATTERN_WORDS[painted.pattern].toLowerCase()})`}
            value={painted.colors.second} picked={kit.colors.second !== undefined} unpicked="as the shirt" onChange={color('second')}
          />
          <ColorField label="Collar and cuffs" value={painted.colors.trim} picked={kit.colors.trim !== undefined} unpicked="as the shirt" onChange={color('trim')} />
          <PartField label="Sleeves" value={painted.sleeves} onChange={part('sleeves')} />
          <PartField label="Side panels" value={painted.panels} onChange={part('panels')} />
          {sided && (
            <label className="kit-check">
              <input
                type="checkbox" checked={painted.mirror}
                onChange={(e) => {
                  const { mirror: _was, ...rest } = kit;
                  onChange(e.currentTarget.checked ? { ...rest, mirror: true } : rest);
                }}
              />
              <span>The other way round</span>
            </label>
          )}
          <ColorField label="Shorts" value={painted.colors.shorts} picked={kit.colors.shorts !== undefined} unpicked="as the shirt" onChange={color('shorts')} />
          <ColorField label="Numbers and names" value={painted.colors.number} picked={row.numberPicked} unpicked="by rule: light on a dark shirt, dark on a light one" onChange={color('number')} />
        </div>
      )}
      {!two && painted.colors.second !== painted.colors.body && onChange && (
        <p className="hint">The second colour shows once the kit has a pattern, or sleeves or side panels in it.</p>
      )}
      <p className="kitcard-row">
        Its row in teamkits.txt: <Swatch color={row.row.prim} /> {row.row.prim} {row.row.primPercent}% of the shirt
        {/* A shirt of one colour has it in both cells, as the game's own kits do: said once here. */}
        {row.row.sec !== row.row.prim && <>{' · '}<Swatch color={row.row.sec} /> {row.row.sec} {row.row.secPercent}%</>}
        {' · '}shorts <Swatch color={row.row.shorts} /> {row.row.shorts}
        {' · '}numbers <Swatch color={row.row.number} /> {row.row.number}
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// one club
// ---------------------------------------------------------------------------

const NO_DRAFTS: ReadonlyMap<number, ClubKit> = new Map();

/** The kits of a club the way the rule would paint it, as rows the cards can show. */
function ruleRows(rule: readonly DefaultKit[]): KitRow[] {
  return rule.map((d) => kitRow(d.kit, rule));
}

function ClubPage({ ctx, club, project, kits }: { ctx: Ctx; club: KitClub; project: ProjectHandle | undefined; kits: KitsUi }): ReactNode {
  // What was changed and is not written into the project yet, by kit slot.
  const [drafts, setDrafts] = useState<ReadonlyMap<number, ClubKit>>(NO_DRAFTS);
  const waiting = useRef<ReadonlyMap<number, ClubKit>>(NO_DRAFTS);
  const timer = useRef<number | null>(null);
  // The newest project and club, for a write that happens a moment after the change.
  const latest = useRef({ project, club });
  useEffect(() => {
    latest.current = { project, club };
  });

  /** Write what is waiting into the project, with one more change on top when there is one. */
  const write = useCallback((more?: (state: ProjectState) => ProjectState): void => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const { project: handle, club: now } = latest.current;
    const changed = waiting.current;
    waiting.current = NO_DRAFTS;
    if (!handle || (changed.size === 0 && more === undefined)) return;
    let next = handle.state;
    for (const kit of changed.values()) next = setKit(next, now.design, now.source, kit);
    if (more) next = more(next);
    setDrafts(NO_DRAFTS);
    if (next !== handle.state) handle.onChange(next);
  }, []);
  // Leaving the club, or the screen, writes what is still waiting.
  useEffect(() => () => write(), [write]);

  const change = (kit: ClubKit): void => {
    waiting.current = new Map(waiting.current).set(kit.slot, kit);
    setDrafts(waiting.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => write(), WRITE_AFTER_MS);
  };

  const rows = useMemo<KitRow[]>(() => {
    if (club.kits === null) return club.rule === null ? [] : ruleRows(club.rule);
    return club.kits.map((row) => {
      const draft = drafts.get(row.slot);
      if (draft === undefined) return row;
      try {
        return kitRow(draft, club.rule);
      } catch {
        return row;
      }
    });
  }, [club, drafts]);

  // The pictures of what is on screen.
  const wanted = rows.map((row) => pictureKey(row.painted)).join('\n');
  const { onWant } = kits;
  useEffect(() => {
    // `rows` is what `wanted` was made from: the pictures are asked for again only when another one is needed.
    if (rows.length > 0) onWant(rows.map((row) => row.painted));
  }, [wanted, onWant]);

  const painted = club.kits !== null;
  const can = project !== undefined;
  // A kit that is not as the rule gives it was changed or added by hand: taking the kits off would lose it.
  const byHand = painted && rows.some((row) => row.from === null);
  return (
    <>
      <header className="page-head">
        <h1>{club.name}</h1>
        <p className="page-sub">
          <Dotted parts={[`team ${club.teamId}`, `made like ${club.like.name}`, club.league]} />
        </p>
      </header>
      <p className="kits-colors">
        {club.colors.length > 0 ? (
          <>The world database has {club.colors.length === 1 ? 'one colour' : `${club.colors.length} colours`} for it: {club.colors.map((c) => <span key={c} className="kits-color"><Swatch color={c} /> {c}</span>)}</>
        ) : (
          <>The world database has no colours for it, so by rule it is painted in the colours of {club.like.name}, the club it is made like.</>
        )}
      </p>
      {club.error !== null && <p className="imp-note is-warn" role="alert">Its kits cannot be written: {club.error}</p>}
      {kits.error !== null && (
        <p className="imp-note is-warn" role="alert">
          The kit maker could not paint the pictures: {kits.error}{' '}
          <button type="button" className="more" onClick={() => onWant(rows.map((row) => row.painted))}>Try again</button>
        </p>
      )}

      {painted ? (
        <>
          <div className="kits-cards">
            {rows.map((row) => (
              <KitCard
                key={row.slot} club={club} row={row} picture={kits.pictures.get(pictureKey(row.painted))} failed={kits.error !== null}
                {...(can ? { onChange: change } : {})}
                {...(can && row.slot !== KIT_SLOTS.home ? { onRemove: () => write((state) => removeKit(state, club.design, club.source, row.slot)) } : {})}
              />
            ))}
          </div>
          {can && (
            <div className="imp-plan-foot">
              {club.free.map((slot) => (
                <button
                  key={slot} type="button" className="imp-btn"
                  onClick={() => write((state) => {
                    // From the club as it is once what was waiting is written: a new away kit goes with the home kit of now.
                    const now = madeClub(state, club);
                    const kit = now === undefined ? null : newKit(ctx, now, slot);
                    return kit === null ? state : setKit(state, club.design, club.source, kit);
                  })}
                >
                  {`Add ${slot === KIT_SLOTS.away ? 'an' : 'a'} ${kitSlotName(slot)} kit`}
                </button>
              ))}
              {club.rule !== null && byHand && (
                <TwoClicks
                  label="Paint it by rule again" again="Click again: what was changed by hand is lost" careful
                  title="Home, away and goalkeeper kit as the rule gives them; what was changed by hand is lost"
                  onDo={() => write((state) => paintClub(ctx, state, club.design, club.source))}
                />
              )}
              <TwoClicks
                label="Take its painted kits off" again="Click again: what was changed by hand is lost" careful={byHand}
                title={`It has the kit rows of ${club.like.name} again`}
                onDo={() => write((state) => unpaintClub(state, club.design, club.source))}
              />
            </div>
          )}
          <p className="hint">
            A change is written into the project a moment after it is made. An export writes a row for each of these kits into teamkits.txt and lists them in kits.json;
            the kit maker then paints their textures into the export&apos;s kits folder, in a folder named {club.teamId}.
          </p>
        </>
      ) : (
        <>
          <p className="imp-note">
            Not painted: it has the kit rows of {club.like.name} under its own team id, and no textures of its own.
          </p>
          {club.rule === null ? (
            <p className="imp-note is-warn">
              There is nothing to paint its kits from: the world database has no colours for it, and {club.like.name} has no home kit in teamkits.txt (or that table is not read yet).
            </p>
          ) : (
            <>
              <p><b>What the rule would paint it</b>: a home, an away and a goalkeeper kit. Each can be changed once it is painted.</p>
              <div className="kits-cards">
                {rows.map((row) => <KitCard key={row.slot} club={club} row={row} picture={kits.pictures.get(pictureKey(row.painted))} failed={kits.error !== null} />)}
              </div>
              {can && (
                <div className="imp-plan-foot">
                  <button type="button" className="imp-btn is-primary" onClick={() => write((state) => paintClub(ctx, state, club.design, club.source))}>Paint these kits</button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

/** The club as a project has it. */
function madeClub(state: ProjectState, club: KitClub): MadeClub | undefined {
  return state.designs.find((d) => d.id === club.design)?.clubs?.find((c) => c.source === club.source);
}

// ---------------------------------------------------------------------------
// the screen
// ---------------------------------------------------------------------------

function About(): ReactNode {
  return (
    <details className="kits-about">
      <summary>What is painted, and what is not</summary>
      <ul>
        <li>The shirt is painted: its pattern and colours, on the texture of the sample kit FET exported (Egypt&apos;s away kit). Seams, fabric and the label at the hem are the sample&apos;s.</li>
        <li>Shorts and socks are not painted yet: each needs a sample set of its own. The colour of the shorts is written into the kit&apos;s row.</li>
        <li>The crest and the maker&apos;s logo are blank until there are pictures for them.</li>
        <li>A painted kit&apos;s row in teamkits.txt is the sample kit&apos;s row with its own colours; chest number and captain&apos;s armband are as the club it is made like has them.</li>
        <li>A club with painted kits has those kits and no other. Away and goalkeeper kits are made up by rule, because no source names them: change them where they are wrong.</li>
      </ul>
    </details>
  );
}

export function KitsScreen({ ctx, team, project, kits }: { ctx: Ctx; team: number | null; project?: ProjectHandle; kits: KitsUi }): ReactNode {
  const state = project?.state;
  const working = project?.working;
  const plan = useMemo<KitsPlan>(() => (state ? planKits(ctx, state, working) : { clubs: [], painted: 0, kits: 0, toPaint: 0 }), [ctx, state, working]);
  const open = team === null ? plan.clubs[0] : plan.clubs.find((c) => c.teamId === team);

  if (plan.clubs.length === 0) {
    return (
      <div className="world">
        <main className="world-main">
          <header className="page-head">
            <h1>Kits</h1>
            <p className="page-sub">Shirts painted from club colours</p>
          </header>
          <div className="empty-state">
            <p className="empty-title">No clubs to paint kits for yet.</p>
            <p>Kits are painted for the clubs CompForge makes. Import a league and make its clubs on the <a href={importHref()}>Import screen</a>; they are listed here then.</p>
          </div>
        </main>
      </div>
    );
  }
  return (
    <div className="world">
      <Sidebar plan={plan} selected={open?.teamId ?? null} />
      <main className="world-main kits-main">
        <div className="kits-bar">
          <span>
            <b>Kits</b>{' '}
            <Dotted parts={[plural(plan.clubs.length, 'club'), `${plan.painted} painted`, plan.kits > 0 && plural(plan.kits, 'kit')]} />
          </span>
          {project && plan.toPaint > 0 && (
            <button type="button" className="imp-btn is-primary" onClick={() => project.onChange(paintAll(ctx, project.state))}>
              {plan.painted === 0
                ? `Paint kits for ${plan.toPaint === 1 ? 'the club' : `all ${plan.toPaint} clubs`}`
                : `Paint kits for the ${plan.toPaint === 1 ? 'club that has' : `${plan.toPaint} clubs that have`} none`}
            </button>
          )}
          {project && plan.painted > 0 && (
            <TwoClicks
              label={`Take the painted kits off ${plan.painted === 1 ? 'the club' : `all ${plan.painted} clubs`}`}
              again="Click again to take them off: what was changed by hand is lost" careful
              title="Every club has the kit rows of the club it is made like again"
              onDo={() => project.onChange(unpaintAll(project.state))}
            />
          )}
        </div>
        <About />
        {open ? (
          <ClubPage key={`${open.design}:${open.source}`} ctx={ctx} club={open} project={project} kits={kits} />
        ) : (
          <div className="empty-state">
            <p className="empty-title">Nothing at "{team}".</p>
            <p>No club CompForge makes has that team id. Choose one on the left.</p>
          </div>
        )}
      </main>
    </div>
  );
}
