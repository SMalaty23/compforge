/**
 * Kits screen (CLAUDE.md section 10, KITS.md): the kits of the clubs CompForge makes.
 *
 * Samer's rule: every kit must look like the club's real kit. So a kit is started from a
 * picture of the real kit in the club's folder of the kit library, its colours are picked among
 * the ones read from that picture, and it is written on export only once it has all its pieces:
 * the picture, the crest, the maker's logo, its sponsors (or the word that it has none) and the
 * colour of its numbers. Until then it is a draft and says what it still needs, and its slot
 * keeps the kit of the club it is made like. Nothing is painted by rule.
 *
 * The pictures are the kit maker's own (tools/kits): the shirt's texture laid out flat as it
 * goes into the game, with the sponsors painted in, and the shirt cut out of it, front and back,
 * with crest and logo on the chest. The pictures of the library, and the colours read from them,
 * come the same way. The screen asks for all of it through `KitsUi`, which the app wires to its
 * data source; it makes no call of its own.
 *
 * A club's crest can come from its Wikipedia page (Samer, 6 Dec 2026): the scraper reads it into
 * the world database ("Read the crests of Egypt's clubs", a button of this screen since 9 Dec
 * 2026), and the club's folder shows it with "Use it as its crest", which copies it into the
 * folder as crest.png. Nothing is put there without that click, and a crest.png of another
 * picture is replaced only on a second one. "Use every crest from Wikipedia" on the bar does that
 * click for every team in one go (Samer, 10 Dec 2026), and says what it passed over and why: a
 * crest.png of another picture and a badge to look at each wait for a button of their own.
 *
 * Pictures go into the library from the screen too (Samer, 8 Dec 2026: "make it easier to put the
 * kits in the library, like a button"). The club's folder has a tile for its crest and for each of
 * its five kits, and a kit's card has a way to add a maker's or a sponsor's logo: a picture is
 * chosen, dropped onto the tile or pasted into it (Ctrl+V), and the dev server puts it in under the
 * name the library knows it by (home.png, crest.png, makers/<name>.png) once the kit maker has
 * looked at it. A picture that would take another's place is shown beside it first and goes in
 * only on a second click. What is Claude's: the tiles, that a file of another kind is saved as a
 * PNG first, and the words.
 *
 * A change is shown at once and written into the project a moment later: writing twenty clubs
 * into the tables again takes about half a second, too long for every step of a colour that is
 * being dragged.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  KIT_NUMBER_DARK, KIT_NUMBER_LIGHT, KIT_PATTERNS, KIT_SLOTS, KIT_SPONSOR_DEFAULTS, KIT_SPONSOR_PLACES, kitSlotName,
  type ClubKit, type KitColors, type KitPartColor, type KitPattern, type KitSponsor, type KitSponsorPlace,
} from '@compforge/engine';
import type { Ctx } from '../model/context.ts';
import { byWhy, crestGroups, crestsToPut, crestTeams, type CrestBatch, type CrestOutcome, type CrestRun, type CrestRunTeam } from '../model/crest-run.ts';
import { plural } from '../model/format.ts';
import {
  clearAllKits, clearKits, clubFolder, crestOf, kitRow, movedPicture, NATIONAL_DESIGN, needsWords, planKits, previewDesign, previewKey, removeKit, setKit, slotOfPicture, slotPicture, sourceColors, startKit,
  withColor, withPattern, withPiece, withSponsors, type KitClub, type KitRow, type KitsPlan,
} from '../project/kits.ts';
import type { ProjectState } from '../project/design.ts';
import { generateAll, generateClub, generatedClubs, ownColors, seeded, type OwnColorsFrom } from '../project/generate.ts';
import { importHref, kitsHref } from '../router.ts';
import type { WorldClubCrest } from '@compforge/engine';
import { KIT_PICTURE_NAMES, type CrestPicture, type KitLibrary, type KitPicture, type LibraryAdd, type LibraryAdded, type PictureColor, type PreviewKitDesign } from '../workspace/kits.ts';
import { isLogoName, logoName, pictureAddress } from '../workspace/pictures.ts';
import { PAGES_A_CREST, PAGES_A_NATIONAL_TEAM, pagesWords } from '../workspace/world.ts';
import { Dotted } from './bits.tsx';
import type { ProjectHandle } from './NationBuild.tsx';
import { ReadButton, type ScraperUi } from './Reading.tsx';
import { whenText } from './Simplify.tsx';

/** What the screen gets from the kit maker and the kit library, and what it can ask for. */
export interface KitsUi {
  /** The kit maker's pictures of designs, by `previewKey`. */
  pictures: ReadonlyMap<string, KitPicture>;
  /** Why the kit maker could not paint, or null. */
  error: string | null;
  /** The designs that are on screen now. The ones with no picture yet are painted. */
  onWant: (designs: readonly PreviewKitDesign[]) => void;
  /** What is in the kit library, or null while it is not read. */
  library: KitLibrary | null;
  /** Why the library could not be read, or null. */
  libraryError: string | null;
  /** Read the library again: after pictures were dropped into it. */
  onLibrary: () => void;
  /** Pictures of the library by their place, as addresses an `<img>` can show. */
  files: ReadonlyMap<string, string>;
  onWantFiles: (places: readonly string[]) => void;
  /** The main colours of pictures of the library by their place, or why they could not be read. */
  colors: ReadonlyMap<string, readonly PictureColor[] | { error: string }>;
  onWantColors: (places: readonly string[]) => void;
  /** The crests the scraper read from the clubs' Wikipedia pages, by the club's id in the world database; null while they are not read. */
  crests: ReadonlyMap<string, WorldClubCrest> | null;
  /** Why the crests could not be read, or null. */
  crestsError: string | null;
  /** A crest's picture, and how the club's crest.png stands against it, by the club's id in the world database. */
  crestPictures: ReadonlyMap<string, CrestPicture | { error: string }>;
  onWantCrest: (club: string, team: number) => void;
  /** Samer's click: the crest into the club's folder as crest.png. Rejects with a sentence. `replace` is his second click on another crest.png. */
  onUseCrest: (club: string, team: number, name: string, replace: boolean) => Promise<void>;
  /**
   * Samer's pick: a picture he chose, dropped or pasted into the kit library, as what `add` says.
   * `replace` is the picture it goes in place of (his second click), or null. Resolves once the
   * library is read again; rejects with a sentence.
   */
  onAddPicture: (add: LibraryAdd, file: Blob, replace: string | null) => Promise<LibraryAdded>;
  /** The scraper, on buttons: a country's crests, a national team's badge. Left out: nothing can be read from here. */
  scraper?: ScraperUi;
  /** The button that puts every team's crest from Wikipedia in (Samer, 10 Dec 2026): how its last run went, or null. */
  crestRun: CrestRun | null;
  /** Run it: every team, the teams whose folder has another crest.png ("Replace these"), the crests to look at ("Put these in too"). Null: it cannot run here. */
  onRunCrests: ((batch: CrestBatch) => void) | null;
  /** Put its summary away. */
  onCrestRunAway: () => void;
}

/** A screen with no kit maker and no library behind it. */
export const NO_KIT_PICTURES: KitsUi = {
  pictures: new Map(), error: null, onWant: () => {},
  library: null, libraryError: null, onLibrary: () => {},
  files: new Map(), onWantFiles: () => {},
  colors: new Map(), onWantColors: () => {},
  crests: null, crestsError: null, crestPictures: new Map(), onWantCrest: () => {}, onUseCrest: async () => {},
  onAddPicture: async () => {
    throw new Error('There is no kit library behind this screen.');
  },
  crestRun: null, onRunCrests: null, onCrestRunAway: () => {},
};

/** How long a change waits before it is written into the project. */
const WRITE_AFTER_MS = 500;

const PATTERN_WORDS: Readonly<Record<KitPattern, string>> = {
  plain: 'Plain', stripes: 'Stripes', hoops: 'Hoops', halves: 'Halves', sash: 'Sash', chevron: 'Chevron',
  pinstripes: 'Pinstripes', centre: 'Centre stripe', twin: 'Twin stripes', quarters: 'Quarters',
  checks: 'Checkerboard', band: 'Chest band', yoke: 'Shoulder yoke', cross: 'Cross',
};
const PLACE_WORDS: Readonly<Record<KitSponsorPlace, string>> = {
  front: 'Front', back: 'Back', sleeve_left: 'Sleeve on the left of the texture', sleeve_right: 'Sleeve on the right of the texture',
};

const cap = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);
const kitTitle = (slot: number): string => `${cap(kitSlotName(slot))} kit`;
const fileName = (place: string): string => place.slice(place.lastIndexOf('/') + 1);
const isColors = (v: readonly PictureColor[] | { error: string } | undefined): v is readonly PictureColor[] => Array.isArray(v);

function Swatch({ color, title }: { color: string; title?: string }): ReactNode {
  return <span className="kit-swatch" style={{ background: color }} title={title ?? color} aria-hidden="true" />;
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
// a picture into the library
// ---------------------------------------------------------------------------

/** What putting a picture in came to, or why it did not: a sentence, amber when something is wrong. */
interface Said {
  text: string;
  warn: boolean;
}

const FROM_PAGE = 'A picture dragged out of a web page comes as its address, and CompForge fetches nothing. Save the picture and drop the file, or copy the picture (right-click it, Copy image) and paste it here with Ctrl+V.';
const NOT_A_PICTURE = 'That is no picture. Copy the picture itself (right-click it, Copy image), click here and paste it with Ctrl+V.';

/** The file a drop or a paste brings; why it brings none that can go in; or null when it brings nothing to look at. */
function fileOf(data: DataTransfer | null, from: 'drop' | 'paste'): File | Said | null {
  if (data === null) return null;
  const file = data.files[0] ?? Array.from(data.items).find((item) => item.kind === 'file')?.getAsFile() ?? null;
  if (file !== null) return file;
  if (from === 'drop') return [...data.types].some((t) => t === 'text/uri-list' || t === 'text/html') ? { text: FROM_PAGE, warn: true } : null;
  // A paste of words into the page is not for here.
  return [...data.types].some((t) => t === 'text/html' || t === 'text/uri-list') ? { text: NOT_A_PICTURE, warn: true } : null;
}

/**
 * Where a picture can be given: a button that opens the file picker, and the whole of it a place
 * to drop a file onto, or to click and paste one into (Ctrl+V). A file of any kind of picture is
 * taken; the app saves one the library does not take as a PNG first.
 */
function PictureDrop({ label, pick, disabled, className, onFile, onSaid, children }: {
  /** What it is for, for a screen reader: "Home kit: choose, drop or paste a picture". */
  label: string;
  /** The button that opens the file picker. */
  pick: string;
  disabled: boolean;
  className?: string;
  onFile: (file: File) => void;
  /** Why what was dropped or pasted cannot go in. */
  onSaid: (said: Said) => void;
  children?: ReactNode;
}): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const wanted = (types: readonly string[]): boolean => types.some((t) => t === 'Files' || t === 'text/uri-list');
  const got = (found: File | Said | null): boolean => {
    if (found === null) return false;
    if (found instanceof File) onFile(found);
    else onSaid(found);
    return true;
  };
  return (
    <div
      className={`kit-drop${over ? ' is-over' : ''}${disabled ? ' is-busy' : ''}${className !== undefined ? ` ${className}` : ''}`}
      tabIndex={0} role="group" aria-label={label} title="Choose a picture, drop one here, or click here and paste one (Ctrl+V)"
      onDragOver={(e) => {
        if (disabled || !wanted([...e.dataTransfer.types])) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) got(fileOf(e.dataTransfer, 'drop'));
      }}
      onPaste={(e) => {
        if (!disabled && got(fileOf(e.clipboardData, 'paste'))) e.preventDefault();
      }}
    >
      {children}
      <input
        ref={input} type="file" accept="image/*" hidden tabIndex={-1}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file !== undefined) onFile(file);
        }}
      />
      <button type="button" className="imp-btn kit-drop-pick" disabled={disabled} onClick={() => input.current?.click()}>{pick}</button>
    </div>
  );
}

/** What putting a picture in came to, in a sentence: where it is, what it went in place of, and what the kit maker says about it. */
function addedWords(title: string, added: LibraryAdded, where: (place: string) => string): Said {
  const instead = added.replaced !== null ? `, in place of ${where(added.replaced)}` : '';
  const size = added.width !== null && added.height !== null ? ` (${added.width} × ${added.height} pixels)` : '';
  return {
    text: [`${title}: in as ${where(added.place)}${instead}${size}.`, added.converted, ...added.warnings].filter((t) => t !== undefined && t !== '').join(' '),
    warn: added.warnings.length > 0,
  };
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * A maker's or a sponsor's logo from a file, for a kit's card: the picture is shown with the name
 * it is to have in the library (from its file's name, to change), and goes in on a click. A name
 * the library has already is a second click on that logo: the new one goes in its place, on every
 * kit that has it. Once it is in, the kit has it (`onAdded`).
 */
function LogoAdd({ kind, ui, taken, onAdded }: { kind: 'maker' | 'sponsor'; ui: KitsUi; taken: readonly string[]; onAdded: (place: string) => void }): ReactNode {
  const folder = kind === 'maker' ? 'makers' : 'sponsors';
  const what = kind === 'maker' ? "maker's logo" : "sponsor's logo";
  const [staged, setStaged] = useState<{ file: File; name: string; address: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const take = (file: File): void => {
    setSaid(null);
    setStaged({ file, name: logoName(file.name), address: null });
    pictureAddress(file).then((address) => setStaged((s) => (s !== null && s.file === file ? { ...s, address } : s)), () => undefined);
  };
  const name = staged?.name.trim() ?? '';
  const ok = isLogoName(name);
  const place = `${folder}/${name}.png`;
  const there = ok ? taken.find((p) => p.toLowerCase() === place.toLowerCase()) : undefined;
  const put = (): void => {
    if (staged === null || !ok || busy) return;
    setBusy(true);
    setSaid(null);
    ui.onAddPicture({ kind, name }, staged.file, there ?? null).then((added) => {
      setBusy(false);
      setStaged(null);
      setSaid(addedWords(cap(what), added, (p) => p));
      onAdded(added.place);
    }, (e: unknown) => {
      setBusy(false);
      setSaid({ text: `It was not put in. ${errorText(e)}`, warn: true });
    });
  };
  return (
    <div className="kit-logo-add">
      {staged === null ? (
        <PictureDrop
          className="is-inline" label={`A ${what} from a file: choose, drop or paste a picture`} pick={`Add a ${what} from a file...`} disabled={busy}
          onFile={take} onSaid={setSaid}
        />
      ) : (
        <div className="kit-staged" role="group" aria-label={`The new ${what}`}>
          <figure className="kit-thumb">
            {staged.address !== null ? <img src={staged.address} alt={`The new ${what}`} /> : <span className="kit-thumb-blank" aria-hidden="true" />}
            <figcaption>{staged.file.name}</figcaption>
          </figure>
          <div className="kit-staged-said">
            <label className="bfield">
              <span className="bfield-label">Its name in the library</span>
              <input
                type="text" value={staged.name} maxLength={80} autoFocus
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setStaged((s) => (s === null ? s : { ...s, name: value }));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') put();
                }}
              />
            </label>
            {!ok && <span className="bfield-hint">{'A name is up to 80 letters, without \\ / : * ? " < > | and not ending in a dot.'}</span>}
            <p>
              <button type="button" className="imp-btn is-primary" disabled={busy || !ok} onClick={put}>
                {busy ? 'Putting it in...' : there !== undefined ? `Put it in place of ${there}` : ok ? `Put it in as ${place}` : 'Put it in'}
              </button>{' '}
              <button type="button" className="imp-btn is-quiet" disabled={busy} onClick={() => setStaged(null)}>Leave it</button>
            </p>
            {there !== undefined && <span className="bfield-hint">The library has {there} already: this one goes in its place, on every kit that has it.</span>}
          </div>
        </div>
      )}
      {said !== null && <p className={said.warn ? 'imp-note is-warn' : 'kit-said'} role={said.warn ? 'alert' : 'status'}>{said.text}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// sidebar
// ---------------------------------------------------------------------------

/** A club's kits in a word or two, for the list. */
function clubTag(club: KitClub): string {
  if (club.kits.length === 0) return 'no kits yet';
  const real = club.kits.filter((k) => k.real && !k.generated).length;
  const generated = club.kits.filter((k) => k.real && k.generated).length;
  const drafts = club.kits.filter((k) => !k.real).length;
  return [real > 0 && `${real} real`, generated > 0 && `${generated} generated`, drafts > 0 && plural(drafts, 'draft')].filter(Boolean).join(' · ');
}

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
            const home = club.kits.find((k) => k.real)?.painted.colors;
            return (
              <a
                key={club.teamId} href={kitsHref(club.teamId)}
                className={`side-nation${club.teamId === selected ? ' is-selected' : ''}${club.kits.some((k) => k.real) ? '' : ' is-empty'}`}
                aria-current={club.teamId === selected ? 'page' : undefined}
              >
                <span className="side-nation-name">
                  {home !== undefined && <span className="kit" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${home.body} 0 58%, ${home.trim} 58% 100%)` }} />}
                  {club.name}
                </span>
                <span className="side-nation-tag">{clubTag(club)}</span>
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

/** The picture of the real kit beside the kit maker's two pictures of ours. */
function KitArt({ painted, picture, reference, referenceName, label, failed }: {
  painted: ClubKit['colors'] & { body: string; trim: string };
  picture: KitPicture | undefined; reference: string | undefined; referenceName: string | undefined; label: string; failed: boolean;
}): ReactNode {
  // While another colour is being painted the last picture stays, dimmed, so the card does not jump.
  const [last, setLast] = useState<KitPicture | undefined>(picture);
  useEffect(() => {
    if (picture !== undefined) setLast(picture);
  }, [picture]);
  const shown = picture ?? last;
  return (
    <div className={`kitcard-art${shown !== undefined && picture === undefined ? ' is-stale' : ''}${referenceName !== undefined ? ' has-reference' : ''}`}>
      {referenceName !== undefined && (
        <figure className="kitcard-ref">
          {reference !== undefined ? <img src={reference} alt={`${label}: the picture of the real kit`} /> : <div className="kitcard-blank-ref" aria-hidden="true" />}
          <figcaption>The real kit · {referenceName}</figcaption>
        </figure>
      )}
      {shown === undefined ? (
        <div className="kitcard-waiting">
          <div className="kitcard-blank" style={{ background: painted.body, borderColor: painted.trim }} aria-hidden="true" />
          <p className="muted" role="status">{failed ? 'No picture: the kit maker did not paint it.' : 'The kit maker is painting it...'}</p>
        </div>
      ) : (
        <>
          <figure className="kitcard-shirt">
            <img src={shown.shirt} alt={`${label}: the shirt, front and back`} />
            <figcaption>Ours, front and back</figcaption>
          </figure>
          <figure className="kitcard-flat">
            <img src={shown.flat} alt={`${label}: the shirt's texture, laid out flat`} />
            <figcaption>The texture, flat</figcaption>
          </figure>
        </>
      )}
    </div>
  );
}

/** The colours read from the picture of the real kit, each a button that sets a colour of the kit. */
function PictureChips({ colors, onPick }: { colors: readonly PictureColor[]; onPick: (color: string) => void }): ReactNode {
  return (
    <span className="kit-chips">
      {colors.map((c) => (
        <button
          key={c.color} type="button" className="kit-chip" onClick={() => onPick(c.color)}
          title={`${c.color}, ${Math.round(c.share * 100)}% of the picture${c.background ? ' (maybe its background)' : ''}`}
        >
          <Swatch color={c.color} />
        </button>
      ))}
    </span>
  );
}

/** One colour of a kit: the colour itself, the picture's colours to pick from, and a way back for a colour that can be left out. */
function ColorField({ label, value, picked, unpicked, chips, fromPicture, onChange }: {
  label: string; value: string; picked: boolean;
  /** What the colour is while none is picked ("as the shirt"); left out for a colour that is always picked. */
  unpicked?: string;
  chips: readonly PictureColor[];
  /** The colour is one read from the picture of the real kit. */
  fromPicture: boolean;
  onChange: (color: string | null) => void;
}): ReactNode {
  return (
    <div className="kit-color">
      <label className="bfield">
        <span className="bfield-label">{label}{fromPicture && <span className="kit-from"> · from the picture</span>}</span>
        <span className="kit-color-pick">
          <input type="color" value={value} onChange={(e) => onChange(e.currentTarget.value)} />
          <code>{value}</code>
        </span>
      </label>
      {chips.length > 0 && <PictureChips colors={chips} onPick={onChange} />}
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

/** A choice among pictures of the library, or none. */
function PlaceField({ label, value, places, none, onChange }: { label: string; value: string | undefined; places: readonly string[]; none: string; onChange: (place: string | undefined) => void }): ReactNode {
  const listed = value !== undefined && !places.includes(value) ? [value, ...places] : places;
  return (
    <label className="bfield">
      <span className="bfield-label">{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value === '' ? undefined : e.currentTarget.value)}>
        <option value="">{none}</option>
        {listed.map((p) => <option key={p} value={p}>{fileName(p)}{places.includes(p) ? '' : ' (not in the library)'}</option>)}
      </select>
    </label>
  );
}

function SponsorsField({ kit, sponsors, ui, onChange, onEdit }: {
  kit: ClubKit; sponsors: readonly string[]; ui: KitsUi; onChange: (kit: ClubKit) => void;
  /** A change to the kit as it is when the change is made: for a logo that went into the library a moment after it was given. */
  onEdit?: (change: (kit: ClubKit) => ClubKit) => void;
}): ReactNode {
  const listed = kit.pieces?.sponsors;
  const set = (next: KitSponsor[] | undefined): void => onChange(withSponsors(kit, next));
  const change = (i: number, more: Partial<KitSponsor>): void => {
    const next = [...(listed ?? [])];
    const merged = { ...next[i]!, ...more };
    // A width or place that is taken out is the default for where the logo is.
    for (const key of ['width', 'at', 'color'] as const) if (merged[key] === undefined) delete merged[key];
    next[i] = merged;
    set(next);
  };
  return (
    <fieldset className="kit-sponsors">
      <legend>Sponsors</legend>
      {listed === undefined && <p className="bfield-hint">Nobody has said yet whether this kit has a sponsor.</p>}
      {listed !== undefined && listed.length === 0 && <p className="bfield-hint">No sponsor on this kit.</p>}
      {(listed ?? []).map((s, i) => {
        const at = KIT_SPONSOR_DEFAULTS[s.on];
        return (
          <div key={i} className="kit-sponsor">
            <PlaceField label={`Sponsor ${i + 1}`} value={s.logo} places={sponsors} none="(choose a logo)" onChange={(logo) => logo !== undefined && change(i, { logo })} />
            <label className="bfield">
              <span className="bfield-label">Where</span>
              <select value={s.on} onChange={(e) => change(i, { on: e.currentTarget.value as KitSponsorPlace, width: undefined, at: undefined })}>
                {KIT_SPONSOR_PLACES.map((p) => <option key={p} value={p}>{PLACE_WORDS[p]}</option>)}
              </select>
            </label>
            <label className="bfield">
              <span className="bfield-label">How wide (of the {s.on.startsWith('sleeve') ? "sleeve's round" : "shirt's width"})</span>
              <input type="number" min={0.05} max={1} step={0.05} value={s.width ?? at.width} onChange={(e) => change(i, { width: Number(e.currentTarget.value) })} />
            </label>
            <label className="bfield">
              <span className="bfield-label">How far down (0 at the shoulder, 1 at the hem)</span>
              <input type="number" min={0} max={1} step={0.02} value={s.at ?? at.at} onChange={(e) => change(i, { at: Number(e.currentTarget.value) })} />
            </label>
            <div className="kit-color">
              <label className="bfield">
                <span className="bfield-label">In one colour</span>
                <span className="kit-color-pick">
                  <input type="color" value={s.color ?? '#ffffff'} onChange={(e) => change(i, { color: e.currentTarget.value })} />
                  <code>{s.color ?? 'its own colours'}</code>
                </span>
              </label>
              {s.color !== undefined && <button type="button" className="more" onClick={() => change(i, { color: undefined })}>Its own colours again</button>}
            </div>
            <button type="button" className="imp-btn is-quiet" onClick={() => set((listed ?? []).filter((_, j) => j !== i))}>Take it off</button>
          </div>
        );
      })}
      <div className="kit-sponsor-add">
        {sponsors.length > 0
          ? <button type="button" className="imp-btn" onClick={() => set([...(listed ?? []), { logo: sponsors[0]!, on: 'front' }])}>Add a sponsor</button>
          : <span className="bfield-hint">The library has no sponsor&apos;s logo yet: add one from a file, a PNG on a see-through background.</span>}
        {listed === undefined && <button type="button" className="imp-btn is-quiet" onClick={() => set([])}>This kit has no sponsor</button>}
        {listed !== undefined && <button type="button" className="more" onClick={() => set(undefined)}>Nobody has said yet</button>}
      </div>
      {onEdit !== undefined && (
        <LogoAdd
          kind="sponsor" ui={ui} taken={sponsors}
          // Once it is in the library the kit has it on the front, unless it had that logo already.
          onAdded={(logo) => onEdit((k) => ((k.pieces?.sponsors ?? []).some((s) => s.logo === logo) ? k : withSponsors(k, [...(k.pieces?.sponsors ?? []), { logo, on: 'front' }])))}
        />
      )}
    </fieldset>
  );
}

function KitCard({ club, row, picture, failed, ui, pictures, crests, restart, onChange, onEdit, onRemove }: {
  club: KitClub; row: KitRow; picture: KitPicture | undefined; failed: boolean; ui: KitsUi;
  /** The pictures and the crests of the club's folder. */
  pictures: readonly string[]; crests: readonly string[];
  /** A kit with no picture of the real kit, whose slot has one in the folder: it can be started again from it. */
  restart?: { place: string; onDo: (colors: readonly PictureColor[]) => void };
  /** Left out: the kit is shown and cannot be changed. */
  onChange?: (kit: ClubKit) => void;
  /** A change to the kit as it is when the change is made: for a logo that went into the library a moment after it was given. */
  onEdit?: (change: (kit: ClubKit) => ClubKit) => void;
  onRemove?: () => void;
}): ReactNode {
  const { kit, painted } = row;
  const title = kitTitle(row.slot);
  const reference = kit.pieces?.reference;
  const read = reference === undefined ? undefined : ui.colors.get(reference);
  const chips = isColors(read) ? read : [];
  const fromPicture = (color: string): boolean => chips.some((c) => c.color.toLowerCase() === color.toLowerCase());
  const color = (part: keyof KitColors) => (value: string | null): void => onChange?.(withColor(kit, part, value));
  const part = (key: 'sleeves' | 'panels') => (value: KitPartColor): void => {
    const { [key]: _was, ...rest } = kit;
    onChange?.(value === 'second' ? { ...rest, [key]: 'second' } : rest);
  };
  const { body, shorts, trim, socks = body, shortsTrim = trim, socksTrim = trim } = painted.colors;
  const sided = painted.pattern === 'halves' || painted.pattern === 'sash';
  const makers = (ui.library?.makers ?? []).map((f) => f.place);
  const sponsors = (ui.library?.sponsors ?? []).map((f) => f.place);
  const maker = kit.pieces?.maker;
  return (
    <section className={`kitcard${row.real ? ' is-real' : ' is-draft'}`} aria-label={`${club.name}, ${title.toLowerCase()}`}>
      <header className="kitcard-head">
        <h3>{title}</h3>
        {row.real
          ? row.generated
            ? <span className="kit-status is-generated">Generated: written on export</span>
            : <span className="kit-status is-real">Real: written on export</span>
          : <span className="kit-status is-draft">Draft: not written</span>}
        {onRemove && (
          <TwoClicks label="Take it out" again="Click again: this kit is lost" careful={kit.pieces !== undefined} title={`Its slot has ${club.like.name}'s kit again`} onDo={onRemove} />
        )}
      </header>
      {row.generated && (
        <p className="kit-generated">
          Made by the generator{row.slot === 0 ? " in the club's own colours" : ', in colours unlike the home kit'}, with a pattern picked at random.
          It is written on export as it is: {kit.pieces?.crest !== undefined ? "with the club's crest" : "with no crest (the club's folder had no crest.png)"}, a blank maker&apos;s logo and no sponsor.
          A picture of the real kit can take its place.
        </p>
      )}
      {!row.real && (
        <p className="kit-needs">
          It still needs {needsWords(row)}. Until it has {row.needs.length + row.missing.length === 1 ? 'it' : 'them'}, the club wears {club.like.name}&apos;s {row.name} kit in the game.
        </p>
      )}
      {restart !== undefined && (() => {
        const colors = ui.colors.get(restart.place);
        return (
          <p className="kit-restart">
            <button
              type="button" className="imp-btn is-primary" disabled={!isColors(colors) || colors.length === 0}
              title={colors === undefined ? 'Its colours are being read' : isColors(colors) ? "Plain, in the picture's colours: what this kit has now is replaced" : colors.error}
              onClick={() => isColors(colors) && restart.onDo(colors)}
            >
              {`Start it again from ${fileName(restart.place)}${colors === undefined ? ' (reading its colours...)' : ''}`}
            </button>{' '}
            <span className="bfield-hint">Its colours now were not read from a picture of the real kit.</span>
          </p>
        );
      })()}
      {read !== undefined && !isColors(read) && <p className="imp-note is-warn">The colours of the picture could not be read: {read.error}</p>}
      <KitArt
        painted={painted.colors} picture={picture} label={`${club.name}, ${title.toLowerCase()}`} failed={failed}
        reference={reference === undefined ? undefined : ui.files.get(reference)} referenceName={reference === undefined ? undefined : fileName(reference)}
      />
      <svg viewBox="0 0 244 90" width="100%" height="88" role="img" aria-label="Shorts and socks colour preview">
        <path fill={shorts} stroke="#ffffff44" d="M35 10h84l9 62-43 6-8-34-8 34-43-6Z" />
        <path fill={shortsTrim} d="M35 10h84v8H35zM26 72l1-6 43 6-1 6zM85 78l-1-6 43-6 1 6z" />
        {[155, 191].map(x => (
          <g key={x} transform={`translate(${x} 10)`}>
            <path fill={socks} stroke="#ffffff44" d="M0 0h22l-4 49 12 11q3 7-5 8H6L3 60Z" />
            <path fill={socksTrim} d="M0 0h22v7H0zM1 11h20v3H1z" />
          </g>
        ))}
      </svg>
      {onChange && (
        <>
          <div className="kitcard-form">
            <PlaceField label="The picture of the real kit" value={reference} places={pictures} none="(none yet)" onChange={(p) => onChange(withPiece(kit, 'reference', p))} />
            <label className="bfield">
              <span className="bfield-label">Pattern</span>
              <select value={painted.pattern} onChange={(e) => onChange(withPattern(kit, e.currentTarget.value as KitPattern))}>
                {KIT_PATTERNS.map((p) => <option key={p} value={p}>{PATTERN_WORDS[p]}</option>)}
              </select>
            </label>
            <ColorField label="Shirt" value={painted.colors.body} picked chips={chips} fromPicture={fromPicture(painted.colors.body)} onChange={color('body')} />
            <ColorField
              label={painted.pattern === 'plain' ? 'Second colour' : `Second colour (the ${PATTERN_WORDS[painted.pattern].toLowerCase()})`}
              value={painted.colors.second} picked={kit.colors.second !== undefined} unpicked="as the shirt" chips={chips} fromPicture={fromPicture(painted.colors.second)} onChange={color('second')}
            />
            <ColorField label="Collar and cuffs" value={painted.colors.trim} picked={kit.colors.trim !== undefined} unpicked="as the shirt" chips={chips} fromPicture={fromPicture(painted.colors.trim)} onChange={color('trim')} />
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
            <ColorField label="Shorts" value={painted.colors.shorts} picked={kit.colors.shorts !== undefined} unpicked="as the shirt" chips={chips} fromPicture={fromPicture(painted.colors.shorts)} onChange={color('shorts')} />
            <ColorField label="Shorts trim" value={shortsTrim} picked={kit.colors.shortsTrim !== undefined} unpicked="as the collar" chips={chips} fromPicture={fromPicture(shortsTrim)} onChange={color('shortsTrim')} />
            <ColorField label="Socks" value={socks} picked={kit.colors.socks !== undefined} unpicked="as the shirt" chips={chips} fromPicture={fromPicture(socks)} onChange={color('socks')} />
            <ColorField label="Sock trim" value={socksTrim} picked={kit.colors.socksTrim !== undefined} unpicked="as the collar" chips={chips} fromPicture={fromPicture(socksTrim)} onChange={color('socksTrim')} />
            <div className="kit-color">
              <ColorField
                label="Numbers and names" value={painted.colors.number} picked={kit.colors.number !== undefined} chips={chips} fromPicture={fromPicture(painted.colors.number)}
                onChange={color('number')}
                {...(kit.colors.number === undefined ? { unpicked: 'not set: pick the colour the real kit has' } : {})}
              />
              <span className="kit-number-quick">
                <button type="button" className="more" onClick={() => color('number')(KIT_NUMBER_LIGHT)}>Light ({KIT_NUMBER_LIGHT})</button>
                <button type="button" className="more" onClick={() => color('number')(KIT_NUMBER_DARK)}>Dark ({KIT_NUMBER_DARK})</button>
              </span>
            </div>
          </div>
          <div className="kitcard-form kit-pieces">
            <PlaceField label="Crest" value={kit.pieces?.crest} places={crests} none="(none yet)" onChange={(p) => onChange(withPiece(kit, 'crest', p))} />
            <PlaceField label="Maker's logo" value={maker} places={makers} none="(none yet)" onChange={(p) => onChange(withPiece(kit, 'maker', p))} />
            {onEdit !== undefined && <LogoAdd kind="maker" ui={ui} taken={makers} onAdded={(logo) => onEdit((k) => withPiece(k, 'maker', logo))} />}
            {maker !== undefined && (
              <div className="kit-color">
                <label className="bfield">
                  <span className="bfield-label">The logo in one colour</span>
                  <span className="kit-color-pick">
                    <input type="color" value={kit.pieces?.makerColor ?? '#ffffff'} onChange={(e) => onChange(withPiece(kit, 'makerColor', e.currentTarget.value))} />
                    <code>{kit.pieces?.makerColor ?? 'its own colours'}</code>
                  </span>
                </label>
                {chips.length > 0 && <PictureChips colors={chips} onPick={(c) => onChange(withPiece(kit, 'makerColor', c))} />}
                {kit.pieces?.makerColor !== undefined && <button type="button" className="more" onClick={() => onChange(withPiece(kit, 'makerColor', undefined))}>Its own colours again</button>}
              </div>
            )}
          </div>
          <SponsorsField kit={kit} sponsors={sponsors} ui={ui} onChange={onChange} {...(onEdit !== undefined ? { onEdit } : {})} />
        </>
      )}
      <p className="kitcard-row">
        {row.real ? 'Its row in teamkits.txt' : 'Its row in teamkits.txt, once it is real'}: <Swatch color={row.row.prim} /> {row.row.prim} {row.row.primPercent}% of the shirt
        {/* A shirt of one colour has it in both cells, as the game's own kits do: said once here. */}
        {row.row.sec !== row.row.prim && <>{' · '}<Swatch color={row.row.sec} /> {row.row.sec} {row.row.secPercent}%</>}
        {' · '}shorts <Swatch color={row.row.shorts} /> {row.row.shorts}
        {' · '}numbers <Swatch color={row.row.number} /> {row.row.number}
        {' · '}the league&apos;s patch on the right sleeve
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// one club
// ---------------------------------------------------------------------------

const NO_DRAFTS: ReadonlyMap<number, ClubKit> = new Map();

/** The wikis of other languages a crest can come from (the scraper's CREST_LANGUAGES), by name. */
const WIKI_LANGUAGES: Readonly<Record<string, string>> = { ar: 'Arabic' };

/** The language of the wiki a page is on, by name; null for the English one, or an address that is not a wiki's. */
function wikiLanguage(page: string | null): string | null {
  if (page === null) return null;
  try {
    const host = new URL(page).hostname;
    if (!host.endsWith('.wikipedia.org')) return null;
    const code = host.slice(0, -'.wikipedia.org'.length);
    return code === 'en' ? null : WIKI_LANGUAGES[code] ?? code;
  } catch {
    return null;
  }
}

/** The last part of an address, as the wiki names a file there. */
const fileOfPage = (page: string): string => decodeURIComponent(page.slice(page.lastIndexOf(':') + 1)).replaceAll('_', ' ');

/**
 * A club whose crest nobody has looked for yet, with the scraper's button for it (Samer, 9 Dec 2026: the scraper is a
 * part of CompForge, on buttons). A club's crest is read with the crests of every club of its country; a national
 * team's badge with its team's article.
 */
function ReadCrest({ club, entry, ui }: { club: KitClub; entry: WorldClubCrest; ui: KitsUi }): ReactNode {
  const lead = <p className="hint kits-wikicrest-none">No crest has been read for it from its Wikipedia page yet.</p>;
  const { scraper } = ui;
  const country = entry.country;
  if (scraper === undefined || country === null) return lead;
  if (club.design === NATIONAL_DESIGN) {
    return (
      <div className="kits-wikicrest-read">
        {lead}
        <ReadButton
          scraper={scraper} ask={{ kind: 'national', countries: [country], again: false }} label="Read its badge from Wikipedia"
          cost={`From Wikipedia: its team's article and the badge at its top: ${pagesWords(PAGES_A_NATIONAL_TEAM)}.`}
        />
      </div>
    );
  }
  const name = scraper.offer.countries.find((c) => c.id === country)?.name ?? country;
  const clubs = Math.max(1, [...(ui.crests?.values() ?? [])].filter((c) => c.country === country).length);
  return (
    <div className="kits-wikicrest-read">
      {lead}
      <ReadButton
        scraper={scraper} ask={{ kind: 'crests', countries: [country], again: false }} label={`Read the crests of ${name}'s clubs`}
        cost={`From Wikipedia: the crest at the top of each club's page, ${plural(clubs, 'club')} of ${name}: ${pagesWords(clubs * PAGES_A_CREST)}.`}
      />
    </div>
  );
}

/**
 * The club's crest from its Wikipedia page, as the scraper read it, and "Use it as its crest".
 * What is Claude's: where it is shown, the words, and that a crest the kit maker would refuse is
 * shown with why and not offered.
 */
function WikiCrest({ club, ui, project }: { club: KitClub; ui: KitsUi; project: boolean }): ReactNode {
  const entry = ui.crests?.get(club.source);
  const crest = entry?.crest ?? null;
  const picture = ui.crestPictures.get(club.source);
  const shownPicture = picture !== undefined && !('error' in picture) ? picture : undefined;
  // A crest with no see-through background goes in with the white around it cleared, when the kit maker can (Samer, 9 Dec 2026).
  const solid = crest !== null && crest.file !== null && crest.seeThrough !== true;
  const cleared = shownPicture?.cleared;
  const usable = crest !== null && crest.file !== null && (solid ? cleared !== undefined : crest.note === null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const { onWantCrest, onUseCrest } = ui;
  const shown = crest?.file ?? null;
  // Asked for again whenever it is missing: the app forgets the pictures when it reads the crests again.
  const missing = picture === undefined;
  useEffect(() => {
    if (shown !== null && missing) onWantCrest(club.source, club.teamId);
  }, [shown, missing, club.source, club.teamId, onWantCrest]);

  if (ui.crests === null) {
    return ui.crestsError !== null ? <p className="imp-note is-warn">Its crest from Wikipedia cannot be shown: {ui.crestsError}</p> : null;
  }
  if (entry === undefined) return null;
  if (crest === null) return <ReadCrest club={club} entry={entry} ui={ui} />;
  if (crest.file === null) {
    return <p className="imp-note kits-wikicrest-none">No crest from Wikipedia: {crest.note ?? 'its page gave none'}.</p>;
  }
  const use = (replace: boolean): void => {
    setBusy(true);
    setFailed(null);
    onUseCrest(club.source, club.teamId, club.name, replace).then(
      () => setBusy(false),
      (e: unknown) => {
        setBusy(false);
        setFailed(e instanceof Error ? e.message : String(e));
      },
    );
  };
  const library = picture === undefined || 'error' in picture ? undefined : picture.library;
  const name = crest.page !== null ? fileOfPage(crest.page) : 'its crest';
  const language = wikiLanguage(crest.page);
  // While the button for every team runs, it is the one that puts crests in.
  const batch = ui.crestRun?.step === 'running';
  return (
    <div className="kits-wikicrest" aria-label="Its crest from Wikipedia">
      <figure className="kit-thumb">
        {shownPicture !== undefined ? <img src={shownPicture.address} alt={`${club.name}: its crest on Wikipedia${cleared ? ', its white cleared' : ''}`} /> : <span className="kit-thumb-blank" aria-hidden="true" />}
        <figcaption>{cleared ? 'From Wikipedia, white cleared' : 'From Wikipedia'}</figcaption>
      </figure>
      <div className="kits-wikicrest-said">
        <p>
          Its crest on its {language !== null ? `${language} ` : ''}Wikipedia page:{' '}
          {crest.page !== null ? <a href={crest.page} target="_blank" rel="noreferrer">{name}</a> : name}
          {crest.width !== null && crest.height !== null && <>, {crest.width} × {crest.height} pixels</>}.
          {crest.page !== null && <span className="muted"> Its page says who made it and under which licence.</span>}
        </p>
        {picture !== undefined && 'error' in picture && <p className="imp-note is-warn">The picture cannot be shown: {picture.error}</p>}
        {solid && picture === undefined && <p className="hint" role="status">It has no see-through background: the kit maker is looking whether the white around it can be cleared...</p>}
        {solid && cleared !== undefined && (
          <p>
            Its picture on Wikipedia sits on white ({cleared.color}), with no see-through background. CompForge made the white around the badge see-through,
            {` ${Math.round(cleared.share * 100)}% of the picture`}: what is shown here is what goes into the folder.
          </p>
        )}
        {solid && cleared !== undefined && cleared.warnings.map((w) => <p key={w} className="imp-note is-warn">Look at this: {w}</p>)}
        {solid && shownPicture?.refused !== undefined && <p className="imp-note is-warn">{shownPicture.refused}</p>}
        {!solid && !usable && <p className="imp-note is-warn">{crest.note ?? 'The kit maker would refuse it.'}</p>}
        {usable && library === 'same' && <p className="kit-status is-real">This is its crest.png</p>}
        {usable && project && library === 'none' && (
          <p>
            <button type="button" className="imp-btn is-primary" disabled={busy || batch} onClick={() => use(false)}>{busy ? 'Putting it into the folder...' : 'Use it as its crest'}</button>{' '}
            <span className="bfield-hint">{cleared ? 'It goes into the folder as crest.png, with its white cleared.' : 'It is copied into the folder as crest.png.'}</span>
          </p>
        )}
        {usable && project && library === 'other' && (
          <p>
            {busy || batch
              ? <button type="button" className="imp-btn" disabled>{busy ? 'Putting it into the folder...' : 'Use it in place of crest.png'}</button>
              : <TwoClicks label="Use it in place of crest.png" again="Click again: crest.png is replaced" careful title="The crest.png in the folder is another picture" onDo={() => use(true)} />}{' '}
            <span className="bfield-hint">The folder has a crest.png already, and it is another picture.</span>
          </p>
        )}
        {failed !== null && <p className="imp-note is-warn" role="alert">It was not put into the folder: {failed}</p>}
      </div>
    </div>
  );
}

/** A piece of the club's folder that has a tile: its crest, or the picture of a kit. */
interface FolderPiece {
  key: string;
  /** "Crest", "Home kit". */
  title: string;
  add: LibraryAdd;
  /** The picture it has in the folder now. */
  place: string | undefined;
}

/** The club's folder in the kit library, and what is in it: a tile for its crest and for each of its kits, where a picture goes in. */
function FolderNote({ club, ui, project, onMoved }: {
  club: KitClub; ui: KitsUi; project: boolean;
  /** A picture of a kit went in place of one of another kind of file, so it has another name: the kits that showed the old one show it. */
  onMoved: (from: string, to: string) => void;
}): ReactNode {
  const [busy, setBusy] = useState<string | null>(null);
  const [staged, setStaged] = useState<{ piece: FolderPiece; file: File; address: string | null } | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const folder = clubFolder(ui.library, club.teamId);
  if (ui.library === null) {
    return ui.libraryError !== null
      ? <p className="imp-note is-warn" role="alert">The kit library could not be read: {ui.libraryError}</p>
      : <p className="muted" role="status">Reading the kit library...</p>;
  }
  if (folder === undefined) return <p className="imp-note is-warn">The kit library has no folder for this club. Press &quot;Look in the library again&quot; and it is made.</p>;
  const places = folder.files.map((f) => f.place);
  const pieces: FolderPiece[] = [
    { key: 'crest', title: 'Crest', add: { kind: 'crest', team: club.teamId, club: club.name }, place: crestOf(folder) },
    ...KIT_PICTURE_NAMES.map((name): FolderPiece => ({
      key: name, title: kitTitle(KIT_SLOTS[name]), add: { kind: 'reference', team: club.teamId, club: club.name, slot: name }, place: slotPicture(places, KIT_SLOTS[name]),
    })),
  ];
  const onTiles = new Set(pieces.map((p) => p.place));
  const others = places.filter((p) => !onTiles.has(p));
  const sep = ui.library.root.includes('\\') ? '\\' : '/';

  const put = (piece: FolderPiece, file: File, replace: string | null): void => {
    setBusy(piece.key);
    setSaid(null);
    ui.onAddPicture(piece.add, file, replace).then((added) => {
      setBusy(null);
      setStaged((s) => (s !== null && s.file === file ? null : s));
      if (added.replaced !== null && added.replaced !== added.place) onMoved(added.replaced, added.place);
      setSaid(addedWords(piece.title, added, fileName));
    }, (e: unknown) => {
      setBusy(null);
      // Another picture was there after all (put in by hand since the library was read): it is on the tile now, and this one waits beside it for a second click.
      if ((e as { status?: number }).status === 409 && replace === null) {
        setStaged({ piece, file, address: null });
        pictureAddress(file).then((address) => setStaged((s) => (s !== null && s.file === file ? { ...s, address } : s)), () => undefined);
      } else {
        // Asked again it would be refused again.
        setStaged((s) => (s !== null && s.file === file ? null : s));
      }
      setSaid({ text: `${piece.title}: it was not put in. ${errorText(e)}`, warn: true });
    });
  };
  const take = (piece: FolderPiece) => (file: File): void => {
    setSaid(null);
    if (piece.place === undefined) {
      setStaged(null);
      put(piece, file, null);
      return;
    }
    // Another picture is there: the new one is shown beside it, and goes in its place only on a second click.
    setStaged({ piece, file, address: null });
    pictureAddress(file).then((address) => setStaged((s) => (s !== null && s.file === file ? { ...s, address } : s)), () => undefined);
  };
  // The picture a staged one would replace, as the folder is now.
  const instead = staged === null ? undefined : pieces.find((p) => p.key === staged.piece.key)?.place;

  return (
    <section className="kits-folder" aria-label="Its folder in the kit library">
      <p>
        Its folder in the kit library: <code>{ui.library.root}{sep}{folder.folder.replaceAll('/', sep)}</code>
      </p>
      <WikiCrest club={club} ui={ui} project={project} />
      <div className="kit-slots">
        {pieces.map((piece) => {
          const picture = piece.place !== undefined ? ui.files.get(piece.place) : undefined;
          const thumb = (
            <figure className="kit-thumb">
              {piece.place === undefined
                ? <span className="kit-thumb-blank is-empty" aria-hidden="true">+</span>
                : picture !== undefined ? <img src={picture} alt={`${club.name}: ${fileName(piece.place)}`} /> : <span className="kit-thumb-blank" aria-hidden="true" />}
              <figcaption><b>{piece.title}</b> · {piece.place !== undefined ? fileName(piece.place) : 'none yet'}</figcaption>
            </figure>
          );
          if (!project) return <div key={piece.key} className="kit-drop">{thumb}</div>;
          return (
            <PictureDrop
              key={piece.key} label={`${piece.title}: choose, drop or paste a picture`} disabled={busy !== null}
              pick={busy === piece.key ? 'Putting it in...' : piece.place === undefined ? 'Choose a picture...' : 'Another picture...'}
              onFile={take(piece)} onSaid={(s) => setSaid({ ...s, text: `${piece.title}: ${s.text}` })}
            >
              {thumb}
            </PictureDrop>
          );
        })}
      </div>
      {others.length > 0 && (
        <div className="kits-thumbs" aria-label="Its other pictures">
          {others.map((place) => (
            <figure key={place} className="kit-thumb">
              {ui.files.get(place) !== undefined ? <img src={ui.files.get(place)} alt={`${club.name}: ${fileName(place)}`} /> : <span className="kit-thumb-blank" aria-hidden="true" />}
              <figcaption>{fileName(place)}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {staged !== null && (
        <div className="kit-staged" role="group" aria-label={`The new picture: ${staged.piece.title}`}>
          <figure className="kit-thumb">
            {staged.address !== null ? <img src={staged.address} alt={`The new picture: ${staged.piece.title}`} /> : <span className="kit-thumb-blank" aria-hidden="true" />}
            <figcaption>The new one · {staged.file.name}</figcaption>
          </figure>
          <div className="kit-staged-said">
            <p>
              {instead !== undefined
                ? `${staged.piece.title}: the folder has ${fileName(instead)} already. The new picture can go in its place${staged.piece.add.kind === 'reference' ? ', and the kits that show it then show the new one' : ''}.`
                : `${staged.piece.title}: the new picture.`}
            </p>
            <p>
              <button type="button" className="imp-btn is-primary" disabled={busy !== null} onClick={() => put(staged.piece, staged.file, instead ?? null)}>
                {busy !== null ? 'Putting it in...' : instead !== undefined ? `Put it in place of ${fileName(instead)}` : 'Put it in'}
              </button>{' '}
              <button type="button" className="imp-btn is-quiet" disabled={busy !== null} onClick={() => setStaged(null)}>Leave it</button>
            </p>
          </div>
        </div>
      )}
      {said !== null && <p className={said.warn ? 'imp-note is-warn' : 'kit-said'} role={said.warn ? 'alert' : 'status'}>{said.text}</p>}
      <p className="hint">
        {project
          ? 'A picture goes in on its tile: choose one, drop one onto the tile, or click the tile and paste one (Ctrl+V). It is put into the folder under its kit\'s name (home.png, away.jpg), the crest as crest.png. A crest is a PNG on a see-through background; a WebP or an SVG is saved as a PNG first. A picture that would take another\'s place waits for a second click. Pictures put into the folder by hand count too (named home, away, goalkeeper or keeper or gk, third or fourth): press "Look in the library again" after.'
          : 'A picture of a real kit is named by its kit: home, away, goalkeeper (or keeper, gk), third or fourth, as a png, jpg or webp (home.jpg, away-back.png). Press "Look in the library again" after dropping pictures in.'}
      </p>
    </section>
  );
}

function ClubPage({ club, project, ui }: { club: KitClub; project: ProjectHandle | undefined; ui: KitsUi }): ReactNode {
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

  const rows = useMemo<KitRow[]>(() => club.kits.map((row) => {
    const draft = drafts.get(row.slot);
    if (draft === undefined) return row;
    try {
      return kitRow(draft, ui.library);
    } catch {
      return row;
    }
  }), [club, drafts, ui.library]);

  const folder = clubFolder(ui.library, club.teamId);
  const crest = crestOf(folder);
  // Pictures of kits are every picture of the folder but its crest; a crest is a PNG that is not named for a kit.
  const pictures = useMemo(() => (folder?.files ?? []).map((f) => f.place).filter((p) => p !== crest), [folder, crest]);
  const crests = useMemo(() => (folder?.files ?? []).map((f) => f.place).filter((p) => p.toLowerCase().endsWith('.png') && slotOfPicture(p) === null), [folder]);
  // The picture a kit of a slot starts from: the first of its name, a picture of the front before one of the back.
  const pictureFor = (slot: number): string | undefined => slotPicture(pictures, slot);
  const starters = club.free.flatMap((slot) => {
    const place = pictureFor(slot);
    return place === undefined ? [] : [{ slot, place }];
  });
  // A kit with no picture of the real kit (one painted by the rule of 6 Dec 2026, say) can start again from its slot's picture.
  const restarts = new Map(rows.filter((r) => r.kit.pieces?.reference === undefined).flatMap((r) => {
    const place = pictureFor(r.slot);
    return place === undefined ? [] : [[r.slot, place] as const];
  }));

  // The kit maker's pictures of what is on screen, the library's pictures and the colours read from the pictures of real kits.
  const designs = useMemo(() => rows.map((row) => previewDesign(row.kit, ui.library)), [rows, ui.library]);
  const wanted = designs.map((d) => previewKey(d, ui.library)).join('\n');
  const { onWant, onWantFiles, onWantColors } = ui;
  useEffect(() => {
    // `designs` is what `wanted` was made from: the pictures are asked for again only when another one is needed.
    if (designs.length > 0) onWant(designs);
  }, [wanted, onWant]);
  const references = [...new Set([...rows.map((r) => r.kit.pieces?.reference), ...starters.map((s) => s.place), ...restarts.values()].filter((p): p is string => p !== undefined && pictures.includes(p)))];
  const shownFiles = [...new Set([...references, ...(folder?.files ?? []).map((f) => f.place)])];
  const filesKey = shownFiles.join('\n');
  const colorsKey = references.join('\n');
  useEffect(() => {
    if (shownFiles.length > 0) onWantFiles(shownFiles);
  }, [filesKey, onWantFiles]);
  useEffect(() => {
    if (references.length > 0) onWantColors(references);
  }, [colorsKey, onWantColors]);

  // What the generator takes for the club's own colours: the world database's, else the ones read from its crest.
  const crestRead = crest === undefined || club.colors.length > 0 ? undefined : ui.colors.get(crest);
  const own = ownColors(club.colors, isColors(crestRead) ? crestRead : undefined);
  const ownReady = club.colors.length > 0 || crest === undefined || crestRead !== undefined;
  const crestWanted = club.colors.length === 0 && crest !== undefined ? crest : '';
  useEffect(() => {
    if (crestWanted !== '') onWantColors([crestWanted]);
  }, [crestWanted, onWantColors]);
  const hasGenerated = rows.some((row) => row.generated);

  const can = project !== undefined;
  const madeByHand = rows.some((row) => row.kit.pieces !== undefined);
  /** A change to a kit as it is when the change is made, what is waiting to be written included. */
  const edit = (slot: number) => (fn: (kit: ClubKit) => ClubKit): void => {
    const current = waiting.current.get(slot) ?? latest.current.club.kits.find((r) => r.slot === slot)?.kit;
    if (current !== undefined) change(fn(current));
  };
  return (
    <>
      <header className="page-head">
        <h1>{club.name}</h1>
        <p className="page-sub">
          <Dotted parts={[`team ${club.teamId}`, `made like ${club.like.name}`, club.league]} />
        </p>
      </header>
      <FolderNote club={club} ui={ui} project={can} onMoved={(from, to) => write((state) => movedPicture(state, from, to))} />
      {club.error !== null && <p className="imp-note is-warn" role="alert">Its kits cannot be written: {club.error}</p>}
      {ui.error !== null && (
        <p className="imp-note is-warn" role="alert">
          The kit maker could not paint the pictures: {ui.error}{' '}
          <button type="button" className="more" onClick={() => onWant(designs)}>Try again</button>
        </p>
      )}
      {rows.length === 0 && (
        <p className="imp-note">
          No kit of its own yet: in the game it wears {club.like.name}&apos;s kits, under its own team id.
        </p>
      )}
      {rows.length > 0 && (
        <div className="kits-cards">
          {rows.map((row) => (
            <KitCard
              key={row.slot} club={club} row={row} picture={ui.pictures.get(previewKey(designs[rows.indexOf(row)]!, ui.library))} failed={ui.error !== null}
              ui={ui} pictures={pictures} crests={crests}
              {...(can ? { onChange: change, onEdit: edit(row.slot), onRemove: () => write((state) => removeKit(state, club.design, club.source, row.slot)) } : {})}
              {...(can && restarts.has(row.slot)
                ? { restart: { place: restarts.get(row.slot)!, onDo: (colors: readonly PictureColor[]) => write((state) => setKit(state, club.design, club.source, startKit(row.slot, restarts.get(row.slot)!, colors, crest))) } }
                : {})}
            />
          ))}
        </div>
      )}
      {can && (
        <div className="imp-plan-foot">
          {starters.map(({ slot, place }) => {
            const read = ui.colors.get(place);
            return (
              <button
                key={slot} type="button" className="imp-btn is-primary" disabled={!isColors(read) || read.length === 0}
                title={read === undefined ? 'Its colours are being read' : isColors(read) ? `Plain, in the picture's colours; the rest is yours to set` : read.error}
                onClick={() => isColors(read) && write((state) => setKit(state, club.design, club.source, startKit(slot, place, read, crest)))}
              >
                {`Start the ${kitSlotName(slot)} kit from ${fileName(place)}${read === undefined ? ' (reading its colours...)' : ''}`}
              </button>
            );
          })}
          <TwoClicks
            label={`${hasGenerated ? 'Generate its kits again' : 'Generate its kits'}${ownReady ? '' : " (reading its crest's colours...)"}`}
            again="Click again: its generated kits are made anew" careful={hasGenerated}
            title="Home, away and goalkeeper, each with a pattern picked at random; a kit started from a picture of the real kit stays"
            onDo={() => ownReady && write((state) => generateClub(state, club.design, club.source, { colors: own.colors, ...(crest !== undefined ? { crest } : {}) }, seeded(Date.now() >>> 0)))}
          />
          {rows.length > 0 && (
            <TwoClicks
              label="Take its kits off" again="Click again: its kits are lost" careful={madeByHand}
              title={`It has the kit rows of ${club.like.name} again`}
              onDo={() => write((state) => clearKits(state, club.design, club.source))}
            />
          )}
        </div>
      )}
      {can && <p className="hint">{generatorWords(own.from, own.colors)}</p>}
      {starters.length === 0 && club.free.length > 0 && (
        <p className="hint">
          To start {rows.length === 0 ? 'a kit' : 'another kit'}, put a picture of the real kit on its tile above ({club.free.map(kitSlotName).join(', ')}): choose one, drop one or paste one.
        </p>
      )}
      <p className="hint">
        A change is written into the project a moment after it is made. An export writes a row into teamkits.txt for each real kit and lists it in kits.json;
        the kit maker then paints its textures, crest and maker&apos;s logo into the export&apos;s kits folder, in a folder named {club.teamId}.
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// the screen
// ---------------------------------------------------------------------------

/** Where the generator takes a club's colours from, in words. */
function generatorWords(from: OwnColorsFrom, colors: readonly string[]): string {
  const said = colors.join(', ');
  if (from === 'source') return `Generated kits take the club's own colours from the world database (${said}): the home kit in them, the away and goalkeeper kits in colours unlike it.`;
  if (from === 'crest') return `The world database has no colours for this club, so generated kits take the colours read from its crest (${said}).`;
  return 'Neither the world database nor a crest gives this club colours, so a generated home kit has colours picked at random; the away and goalkeeper kits are unlike it.';
}

function About(): ReactNode {
  return (
    <details className="kits-about">
      <summary>What makes a kit real, and what is painted</summary>
      <ul>
        <li>Samer&apos;s rule (KITS.md): every kit must look like the club&apos;s real kit. A kit is started from a picture of the real kit in the club&apos;s folder of the kit library, and its colours are picked among the ones read from that picture.</li>
        <li>A kit is written on export only when it has its picture, the club&apos;s crest, the maker&apos;s logo, its sponsors (or the word that it has none) and the colour of its numbers. Until then it is a draft, and its slot keeps the kit of the club it is made like.</li>
        <li>The shirt is painted on the texture of the sample kit FET exported (Egypt&apos;s away kit), with the sponsors painted in. Seams, fabric and the label at the hem are the sample&apos;s.</li>
        <li>Crest and maker&apos;s logo are textures of their own, made from the library&apos;s pictures; the game puts them on the shirt. Where, and how large, is not known: the pictures here show them where shirts usually have them.</li>
        <li>Where a sponsor sits on the back and on a sleeve, and which way round, is read off the texture and not yet seen in the game.</li>
        <li>With the default kit_0 sample installed, export paints shorts and socks for each shirt. The shorts colour also goes into the teamkits row.</li>
        <li>A kit&apos;s row in teamkits.txt is the sample kit&apos;s row with its own colours and the club&apos;s league on the right sleeve; chest number and captain&apos;s armband are as the club it is made like has them.</li>
        <li>Kits can also be generated, for every club at once or one club at a time (Samer, 9 Dec 2026): the home kit in the club&apos;s own colours (the world database&apos;s, or read from its crest), the away and goalkeeper kits in colours unlike it, each kit with a pattern picked at random. A generated kit is written on export as it is, in its own slot, with the club&apos;s crest when its folder has one, a blank maker&apos;s logo and no sponsor. A kit started from a picture of the real kit is never replaced by one.</li>
      </ul>
    </details>
  );
}

// ---------------------------------------------------------------------------
// every team's crest from Wikipedia
// ---------------------------------------------------------------------------

/** How many names of a group are shown before "and N more". */
const NAMES_SHOWN = 12;

/** The teams of a group by name, each a link to its page; the first few, and the rest on a click. */
function TeamNames({ teams }: { teams: readonly CrestRunTeam[] }): ReactNode {
  const [all, setAll] = useState(false);
  const shown = all ? teams : teams.slice(0, NAMES_SHOWN);
  const more = teams.length - shown.length;
  return (
    <span className="kits-crestrun-names">
      {shown.map((t, i) => <span key={t.teamId}>{i > 0 && ', '}<a href={kitsHref(t.teamId)}>{t.name}</a></span>)}
      {more > 0 && <> <button type="button" className="more" onClick={() => setAll(true)}>and {more} more</button></>}
    </span>
  );
}

/** The teams of a group that were passed over, a line for each reason: the teams, then why. */
function WhyList({ teams }: { teams: readonly CrestRunTeam[] }): ReactNode {
  return (
    <ul className="kits-crestrun-why">
      {byWhy(teams).map(({ why, teams: same }) => <li key={why}><TeamNames teams={same} />{why !== '' && <>: {why}</>}</li>)}
    </ul>
  );
}

/** What each batch does, while it runs. */
const BATCH_WORDS: Readonly<Record<CrestBatch, string>> = {
  all: 'Putting in the crests from Wikipedia',
  replace: 'Putting the crests from Wikipedia in place of the other crest.png',
  look: 'Putting in the crests you looked at',
};

/** The heading of each group of the summary. */
const GROUP_WORDS: Readonly<Record<Exclude<CrestOutcome, 'waiting'>, string>> = {
  in: 'In as crest.png',
  look: 'To look at',
  other: 'Another crest.png in their folder',
  failed: 'Failed',
  refused: 'The kit maker would refuse them',
  unread: 'No crest read from Wikipedia yet',
  none: 'No crest on Wikipedia',
  unknown: 'Not tied to the world database',
  same: 'Already their crest.png',
};

/** The scraper's buttons for the teams whose crest nobody has read yet: the clubs of their countries, and the national teams' articles. */
function ReadUnread({ teams, ui }: { teams: readonly CrestRunTeam[]; ui: KitsUi }): ReactNode {
  const { scraper } = ui;
  if (scraper === undefined) return null;
  const countries = [...new Set(teams.filter((t) => !t.national && t.country !== null).map((t) => t.country!))];
  const nations = [...new Set(teams.filter((t) => t.national && t.country !== null).map((t) => t.country!))];
  const nameOf = (code: string): string => scraper.offer.countries.find((c) => c.id === code)?.name ?? code;
  const clubs = [...(ui.crests?.values() ?? [])].filter((c) => c.country !== null && countries.includes(c.country)).length;
  const names = countries.map(nameOf);
  return (
    <>
      {countries.length > 0 && (
        <ReadButton
          scraper={scraper} ask={{ kind: 'crests', countries, again: false }}
          label={names.length === 1 ? `Read the crests of ${names[0]}'s clubs` : `Read the crests of the clubs of ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`}
          cost={`From Wikipedia: the crest at the top of each club's page, ${plural(Math.max(1, clubs), 'club')}: ${pagesWords(Math.max(1, clubs) * PAGES_A_CREST)}.`}
        />
      )}
      {nations.length > 0 && (
        <ReadButton
          scraper={scraper} ask={{ kind: 'national', countries: nations, again: false }}
          label={nations.length === 1 ? `Read the badge of ${teams.find((t) => t.national)!.name}` : `Read the badges of these ${nations.length} national teams`}
          cost={`From Wikipedia: each team's article and the badge at its top: ${pagesWords(nations.length * PAGES_A_NATIONAL_TEAM)}.`}
        />
      )}
    </>
  );
}

/**
 * How the button that puts every team's crest from Wikipedia in went (Samer, 10 Dec 2026): while it runs, how far it is;
 * then what went in, what the kits took up, and every team it passed over with why. A crest.png of another picture is
 * replaced, and a badge to look at is put in, only with a button of their own and a second click ("One more button",
 * "Show them, one button"). The words are Claude's.
 */
function CrestRunPanel({ run, ui, word }: { run: CrestRun; ui: KitsUi; word: string }): ReactNode {
  if (run.step === 'running') {
    const share = run.asked === 0 ? 1 : Math.min(1, run.answered / run.asked);
    return (
      <section className="kits-crestrun" role="status" aria-label="Crests from Wikipedia">
        <div className="read-row">
          <span className="read-bar" role="progressbar" aria-valuemin={0} aria-valuemax={run.asked} aria-valuenow={run.answered} aria-label={`${run.answered} of ${run.asked}`}>
            <span style={{ width: `${(share * 100).toFixed(1)}%` }} />
          </span>
          <span>{BATCH_WORDS[run.batch]}: {run.answered} of {run.asked}{run.current !== null ? ` · ${run.current}` : ''}</span>
        </div>
        <span className="muted">You can leave this screen: it goes on. Then the kits that name no crest take their {word}&apos;s crest.png.</span>
      </section>
    );
  }
  const groups = crestGroups(run);
  const went = groups.find((g) => g.outcome === 'in')?.teams ?? [];
  const cleared = went.filter((t) => t.cleared === true).length;
  const replaced = went.filter((t) => t.replaced === true).length;
  const runBatch = ui.onRunCrests;
  // What the kits took up, said after what went in.
  const kitsLine = run.kits === null ? null : (
    <p>
      {run.kits.kits === 0
        ? `No kit was changed: every kit of a ${word} with a crest.png names a crest already.`
        : `Kits: ${plural(run.kits.kits, 'kit')} of ${plural(run.kits.teams, word)} named no crest and ${run.kits.kits === 1 ? 'names its' : 'name their'} ${word}'s crest.png now.`}
    </p>
  );
  return (
    <section className="kits-crestrun is-done" aria-label="Crests from Wikipedia">
      <header className="kits-crestrun-head">
        <b>Crests from Wikipedia</b>
        <span className="muted">{run.ended !== null ? whenText(run.ended) : ''}</span>
        <button type="button" className="more" aria-label="Put it away" onClick={ui.onCrestRunAway}>×</button>
      </header>
      {run.error !== null && <p className="imp-note is-warn" role="alert">{run.error}</p>}
      {went.length === 0 && <p>No crest went in this time.</p>}
      {went.length === 0 && kitsLine}
      {groups.map(({ outcome, teams }) => (
        <div key={outcome} className={`kits-crestrun-group is-${outcome}`}>
          <p>
            <b>{GROUP_WORDS[outcome]}</b> · {plural(teams.length, word)}
            {outcome === 'in' && (cleared > 0 || replaced > 0) && ` (${[
              cleared > 0 && `${cleared} with ${cleared === 1 ? 'its' : 'their'} white cleared`, replaced > 0 && `${replaced} in place of another crest.png`,
            ].filter(Boolean).join(', ')})`}
            {(outcome === 'in' || outcome === 'other' || outcome === 'unread' || outcome === 'same') && <>: <TeamNames teams={teams} /></>}
            {outcome === 'look' && (teams.length === 1
              ? ': the kit maker cleared the white around it, and says some white inside it went see-through too. This is what would go in:'
              : ': the kit maker cleared the white around them, and says some white inside them went see-through too. This is what would go in:')}
          </p>
          {(outcome === 'failed' || outcome === 'refused' || outcome === 'none' || outcome === 'unknown') && <WhyList teams={teams} />}
          {outcome === 'look' && (
            <>
              <div className="kits-thumbs">
                {teams.map((t) => (
                  <figure key={t.teamId} className="kit-thumb" title={(t.warnings ?? []).join(' ')}>
                    {t.picture !== undefined ? <img src={t.picture} alt={`${t.name}: its crest with its white cleared`} /> : <span className="kit-thumb-blank" aria-hidden="true" />}
                    <figcaption><a href={kitsHref(t.teamId)}>{t.name}</a></figcaption>
                  </figure>
                ))}
              </div>
              <details className="kits-crestrun-fold">
                <summary>What the kit maker says</summary>
                <ul className="kits-crestrun-why">{teams.map((t) => <li key={t.teamId}><b>{t.name}</b>: {(t.warnings ?? []).join(' ')}</li>)}</ul>
              </details>
            </>
          )}
          {outcome === 'look' && runBatch !== null && (
            <p>
              <TwoClicks
                label={teams.length === 1 ? 'Put it in too' : `Put these ${teams.length} in too`} again={teams.length === 1 ? 'Click again: it goes in' : `Click again: these ${teams.length} go in`} careful
                title="As shown here: with the white around them cleared, and the white inside that went with it" onDo={() => runBatch('look')}
              />{' '}
              <span className="bfield-hint">Or open a {word} and put its crest in there, or drop a crest.png of your own on its tile.</span>
            </p>
          )}
          {outcome === 'other' && runBatch !== null && (
            <p>
              <TwoClicks
                label={`Replace ${teams.length === 1 ? 'this crest.png' : `these ${teams.length} crest.png`}`} again={teams.length === 1 ? 'Click again: crest.png is replaced' : `Click again: ${teams.length} crest.png are replaced`} careful
                title="The crest from Wikipedia goes in place of each" onDo={() => runBatch('replace')}
              />{' '}
              <span className="bfield-hint">
                {teams.length === 1 ? 'Its crest.png stays as it is until then; the crest from Wikipedia goes in its place.' : 'Their crest.png stays as it is until then; the crest from Wikipedia goes in place of each.'}
                {` Open a ${word} to compare the two first.`}
              </span>
            </p>
          )}
          {outcome === 'unread' && (
            <>
              <ReadUnread teams={teams} ui={ui} />
              <p className="hint">Once they are read, press &quot;Use every crest from Wikipedia&quot; again.</p>
            </>
          )}
          {outcome === 'in' && kitsLine}
        </div>
      ))}
    </section>
  );
}

export function KitsScreen({ ctx, team, project, kits }: { ctx: Ctx; team: number | null; project?: ProjectHandle; kits: KitsUi }): ReactNode {
  const state = project?.state;
  const working = project?.working;
  const plan = useMemo<KitsPlan>(
    () => (state ? planKits(ctx, state, working, kits.library) : { clubs: [], real: 0, generated: 0, drafts: 0, dressed: 0 }),
    [ctx, state, working, kits.library],
  );
  const open = team === null ? plan.clubs[0] : plan.clubs.find((c) => c.teamId === team);
  // The crests whose colours a batch needs: those of the clubs the world database has no colours for.
  const crestsToRead = plan.clubs.filter((c) => c.colors.length === 0).flatMap((c) => crestOf(clubFolder(kits.library, c.teamId)) ?? []);
  const crestsKey = crestsToRead.join('\n');
  const { onWantColors } = kits;
  useEffect(() => {
    if (crestsToRead.length > 0) onWantColors(crestsToRead);
  }, [crestsKey, onWantColors]);
  const crestsLeft = crestsToRead.filter((place) => kits.colors.get(place) === undefined).length;
  // The teams the button for every crest from Wikipedia would put one in for: a picture is read, and the folder has no crest.png.
  const fromWikipedia = useMemo(() => (kits.crests === null ? null : crestTeams(plan.clubs, kits.crests, (t) => t.design === NATIONAL_DESIGN)), [plan.clubs, kits.crests]);
  const toPut = fromWikipedia === null ? 0 : crestsToPut(fromWikipedia, (id) => crestOf(clubFolder(kits.library, id)) !== undefined, kits.crestRun);
  const crestsRunning = kits.crestRun?.step === 'running';
  useEffect(() => {
    // A picture dropped beside a tile would have the browser open it in place of the app. A tile that takes it says so first.
    const beside = (e: DragEvent): void => {
      if (e.defaultPrevented || e.dataTransfer === null || !e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', beside);
    window.addEventListener('drop', beside);
    return () => {
      window.removeEventListener('dragover', beside);
      window.removeEventListener('drop', beside);
    };
  }, []);

  if (plan.clubs.length === 0) {
    return (
      <div className="world">
        <main className="world-main">
          <header className="page-head">
            <h1>Kits</h1>
            <p className="page-sub">The real kits of the clubs CompForge makes</p>
          </header>
          <div className="empty-state">
            <p className="empty-title">No clubs to make kits for yet.</p>
            <p>Kits are made for the clubs CompForge makes. Import a league and make its clubs on the <a href={importHref()}>Import screen</a>; they are listed here then.</p>
          </div>
        </main>
      </div>
    );
  }
  const withKits = plan.clubs.filter((c) => c.kits.length > 0).length;
  // National teams are teams and not clubs: the bar says so when it has any (Samer, 9 Dec 2026).
  const word = plan.clubs.some((c) => c.design === NATIONAL_DESIGN) ? 'team' : 'club';
  return (
    <div className="world">
      <Sidebar plan={plan} selected={open?.teamId ?? null} />
      <main className="world-main kits-main">
        <div className="kits-bar">
          <span>
            <b>Kits</b>{' '}
            <Dotted parts={[plural(plan.clubs.length, word), `${plan.real} real ${plan.real === 1 ? 'kit' : 'kits'}`, plan.generated > 0 && `${plan.generated} generated`, plan.drafts > 0 && plural(plan.drafts, 'draft')]} />
          </span>
          {project && kits.onRunCrests !== null && (
            <button
              type="button" className="imp-btn" disabled={crestsRunning || kits.crests === null}
              title={kits.crests === null
                ? kits.crestsError ?? 'The crests read from Wikipedia are being read'
                : `The crest each ${word}'s Wikipedia page has goes into its folder as crest.png, its white cleared where it sits on white; then every kit that names no crest takes its ${word}'s crest.png. A crest.png of another picture, and a badge to look at, wait for a button of their own.`}
              onClick={() => kits.onRunCrests?.('all')}
            >
              {crestsRunning ? 'Putting the crests in...' : `Use every crest from Wikipedia${toPut > 0 ? ` (${toPut} to put in)` : ''}`}
            </button>
          )}
          {project && (
            <TwoClicks
              label={`${generatedClubs(project.state) > 0 ? 'Generate the kits again' : 'Generate kits'} for ${plan.clubs.length === 1 ? `the ${word}` : `all ${plan.clubs.length} ${word}s`}${crestsLeft > 0 ? ` (reading the colours of ${plural(crestsLeft, 'crest')}...)` : ''}`}
              again="Click again: every generated kit is made anew" careful={generatedClubs(project.state) > 0}
              title="Each club's home, away and goalkeeper kits, each with a pattern picked at random; kits started from a picture of the real kit stay"
              onDo={() => {
                if (crestsLeft > 0) return;
                project.onChange(generateAll(project.state, (club) => {
                  const crest = crestOf(clubFolder(kits.library, club.spec.teamId));
                  const read = crest === undefined ? undefined : kits.colors.get(crest);
                  const own = ownColors(sourceColors(club.spec), isColors(read) ? read : undefined);
                  return { colors: own.colors, ...(crest !== undefined ? { crest } : {}) };
                }, Date.now() >>> 0));
              }}
            />
          )}
          <button type="button" className="imp-btn" onClick={kits.onLibrary}>Look in the library again</button>
          {project && withKits > 0 && (
            <TwoClicks
              label={`Take the kits off ${withKits === 1 ? `the ${word}` : `all ${withKits} ${word}s`}`}
              again="Click again to take them off: every kit is lost" careful
              title="Every club has the kit rows of the club it is made like again"
              onDo={() => project.onChange(clearAllKits(project.state))}
            />
          )}
        </div>
        {kits.crestRun !== null && <CrestRunPanel run={kits.crestRun} ui={kits} word={word} />}
        <About />
        {open ? (
          <ClubPage key={`${open.design}:${open.source}`} club={open} project={project} ui={kits} />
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
