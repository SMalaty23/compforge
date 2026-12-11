/**
 * The Kits screen rendered to HTML, through the same `Screens` the app renders (CLAUDE.md
 * section 10, KITS.md). The kit maker's pictures, the kit library and the colours of its
 * pictures are handed in as data, so no dev server and no Python is needed. The clubs and the
 * library are made up (made-helpers.ts and below).
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KIT_NUMBER_LIGHT, type ClubKit, type WorldClubCrest, type WorldCrest } from '@compforge/engine';
import type { CrestRun, CrestRunTeam } from '../src/model/crest-run.ts';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { teamName } from '../src/model/names.ts';
import type { ProjectState } from '../src/project/design.ts';
import { kitsToPaint, kitsWaiting } from '../src/project/export.ts';
import { generateAll } from '../src/project/generate.ts';
import { previewDesign, previewKey, setKit, startKit } from '../src/project/kits.ts';
import { kitsHref, parseHash } from '../src/router.ts';
import { NO_KIT_PICTURES, type KitsUi } from '../src/ui/Kits.tsx';
import { NO_SCRAPER } from '../src/ui/Reading.tsx';
import type { KitLibrary, PictureColor } from '../src/workspace/kits.ts';
import { NO_OFFER } from '../src/workspace/world.ts';
import type { Workspace } from '../src/workspace/load.ts';
import { clubWorkspace, stockCtx, stockWorkspace } from './helpers.ts';
import { at, clubOf, LEAGUE, madeProject } from './made-helpers.ts';
import { visibleText } from './render.ts';

const base = clubWorkspace();
const state = madeProject();
const [STARS, NILE] = [20000, 20001];
const FOLDER = 'clubs/20001 Nile City';
const HOME = `${FOLDER}/home.jpg`;
const AWAY = `${FOLDER}/away.png`;
const CREST = `${FOLDER}/crest.png`;
const PUMA = 'makers/Puma.png';
const BANK = 'sponsors/Nile Bank.png';
const LIBRARY: KitLibrary = {
  root: 'C:\\compforge\\data\\kits\\library',
  clubs: [
    { team: STARS, folder: 'clubs/20000 Delta Stars', files: [] },
    { team: NILE, folder: FOLDER, files: [{ place: AWAY, size: 4000, at: 3 }, { place: CREST, size: 900, at: 1 }, { place: HOME, size: 5000, at: 2 }] },
  ],
  makers: [{ place: PUMA, size: 700, at: 4 }],
  sponsors: [{ place: BANK, size: 800, at: 5 }],
};
const READ: PictureColor[] = [{ color: '#cc0000', share: 0.41 }, { color: '#111111', share: 0.08 }, { color: '#ffffff', share: 0.48, background: true }];
const realHome = (): ClubKit => ({
  ...startKit(0, HOME, READ, CREST),
  colors: { body: '#cc0000', second: '#111111', trim: '#111111', number: KIT_NUMBER_LIGHT },
  pieces: { reference: HOME, crest: CREST, maker: PUMA, sponsors: [{ logo: BANK, on: 'front' }] },
});
const withHome = setKit(state, LEAGUE, clubOf(state, NILE).source, realHome());
const withBoth = setKit(withHome, LEAGUE, clubOf(state, NILE).source, startKit(1, AWAY, READ, CREST));
const LIB: Partial<KitsUi> = { library: LIBRARY };

/** The Kits screen with a project open, as the app renders it: every screen reads the working data. */
function page(hash: string, project: ProjectState, kits: Partial<KitsUi> = LIB): string {
  const { working, ctx } = at(project);
  const inProject: Workspace = { ...base, model: working.model, issues: working.issues, counts: working.counts };
  const props: ProjectProps = { state: project, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} };
  return renderToString(
    <Screens ws={inProject} ctx={ctx} route={parseHash(hash)} memory={{ world: null, competition: null }} project={props} kits={{ ...NO_KIT_PICTURES, ...kits }} />,
  );
}
const words = (hash: string, project: ProjectState, kits: Partial<KitsUi> = LIB): string => visibleText(page(hash, project, kits));

describe('Kits screen', () => {
  it('is a screen of its own in the navigation, and its tab keeps the club that is open', () => {
    const stock = renderToString(<Screens ws={stockWorkspace()} ctx={stockCtx()} route={parseHash('#/world/UEFA/ENGL')} memory={{ world: null, competition: null }} />);
    expect(stock).toMatch(/<a href="#\/kits" class="">Kits<\/a>/);
    expect(page('#/kits', state)).toMatch(/<a href="#\/kits" class="is-on" aria-current="page">Kits<\/a>/);
    expect(page(kitsHref(NILE), state)).toMatch(/<a href="#\/kits\/20001" class="is-on" aria-current="page">Kits<\/a>/);
  });

  it('says where kits come from when the project makes no club', () => {
    const empty = renderToString(<Screens ws={stockWorkspace()} ctx={stockCtx()} route={parseHash('#/kits')} memory={{ world: null, competition: null }} />);
    expect(visibleText(empty)).toContain('No clubs to make kits for yet. Kits are made for the clubs CompForge makes. Import a league and make its clubs on the Import screen ; they are listed here then.');
    expect(empty).toContain('<a href="#/import">Import screen</a>');
    expect(empty).not.toContain('class="sidebar"');
  });

  it('lists the made clubs, and paints nothing by rule', () => {
    const html = page('#/kits', state);
    const text = visibleText(html);
    expect(html).toContain('<span class="side-label">Nile league</span>');
    expect(html.match(/<a href="#\/kits\/\d+" class="side-nation/g)).toHaveLength(4);
    expect(text).toContain('Delta Stars no kits yet Nile City no kits yet Delta Port no kits yet Canal Bank of Sinai no kits yet');
    expect(text).toContain('Kits 4 clubs · 0 real kits');
    expect(html).toContain('>Look in the library again</button>');
    for (const gone of ['Paint kits for', 'Paint these kits', 'by rule', 'Made up', 'Take the kits off']) expect(html).not.toContain(gone);
    // With no club named the first one is open.
    expect(html).toMatch(/<a href="#\/kits\/20000" class="side-nation is-selected is-empty" aria-current="page">/);
    expect(text).toContain(`Delta Stars team 20000 · made like ${teamName(at(state).ctx, clubOf(state, STARS).spec.like)} · Nile league`);
    expect(text).toContain(`No kit of its own yet: in the game it wears ${teamName(at(state).ctx, clubOf(state, STARS).spec.like)}'s kits, under its own team id.`);
  });

  it('shows the club\'s folder in the library and starts a kit from a picture of the real kit', () => {
    const html = page(kitsHref(NILE), state, { ...LIB, colors: new Map([[HOME, READ]]) });
    const text = visibleText(html);
    expect(text).toContain('Its folder in the kit library: C:\\compforge\\data\\kits\\library\\clubs\\20001 Nile City');
    // A tile for the crest and for each kit, with the picture the folder has for it.
    expect(text).toContain('Crest · crest.png Another picture... Home kit · home.jpg Another picture... Away kit · away.png Another picture... + Goalkeeper kit · none yet Choose a picture... + Third kit · none yet Choose a picture... + Fourth kit · none yet Choose a picture...');
    // One button for each kit the folder has a picture of; one whose colours are not read yet waits for them.
    expect(html).toContain('>Start the home kit from home.jpg</button>');
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary" disabled="" title="Its colours are being read">Start the away kit from away.png \(reading its colours\.\.\.\)<\/button>/);
    // Delta Stars has no picture: it is told where they go.
    const stars = words(kitsHref(STARS), state);
    expect(stars).toContain('+ Crest · none yet Choose a picture... + Home kit · none yet Choose a picture...');
    expect(stars).toContain('To start a kit, put a picture of the real kit on its tile above (home, away, goalkeeper, third, fourth): choose one, drop one or paste one.');
    expect(stars).not.toContain('Start the');
  });

  it('has a tile for its crest and each of its kits where a picture goes in, and a way to add a logo on a kit\'s card', () => {
    const html = page(kitsHref(NILE), withBoth, { ...LIB, colors: new Map([[HOME, READ], [AWAY, READ]]) });
    const text = visibleText(html);
    // Six tiles, each a place to drop or paste a picture into, with a button that opens the file picker.
    expect(html.match(/<div class="kit-drop" tabindex="0" role="group" aria-label="[^"]+: choose, drop or paste a picture"/g)).toHaveLength(6);
    for (const title of ['Crest', 'Home kit', 'Away kit', 'Goalkeeper kit', 'Third kit', 'Fourth kit']) expect(html).toContain(`aria-label="${title}: choose, drop or paste a picture"`);
    expect(text).toContain('A picture goes in on its tile: choose one, drop one onto the tile, or click the tile and paste one (Ctrl+V).');
    expect(text).toContain('A picture that would take another\'s place waits for a second click.');
    // On each kit's card a maker's logo and a sponsor's logo can come from a file too: two kits, two of each.
    expect(text.split("Add a maker's logo from a file...").length - 1).toBe(2);
    expect(text.split("Add a sponsor's logo from a file...").length - 1).toBe(2);
    expect(html.match(/<input type="file" accept="image\/\*" hidden="" tabindex="-1"\/>/g)).toHaveLength(6 + 2 * 2);
    // A club with no kit has the six tiles and nothing else to pick a file with.
    expect(page(kitsHref(STARS), state).match(/<input type="file"/g)).toHaveLength(6);
  });

  it('a draft says what it still needs, and that the club wears the like-club\'s kit until then', () => {
    const like = teamName(at(state).ctx, clubOf(state, NILE).spec.like);
    const html = page(kitsHref(NILE), withBoth, { ...LIB, colors: new Map([[HOME, READ], [AWAY, READ]]) });
    const text = visibleText(html);
    expect(text).toContain('Kits 4 clubs · 1 real kit · 1 draft');
    expect(text).toContain('Nile City 1 real · 1 draft');
    expect(text).toContain('Home kit Real: written on export');
    expect(text).toContain(`Away kit Draft: not written Take it out It still needs the maker's logo, its sponsors (or that it has none) and the colour of its numbers and names. Until it has them, the club wears ${like}'s away kit in the game.`);
    // The colours read from the picture are offered on every colour, and the ones that came from it say so.
    expect(text).toContain('Shirt · from the picture #cc0000');
    expect(html.match(/class="kit-chip"/g)!.length).toBeGreaterThan(10);
    // Everything that can be changed: the picture, the pattern, the colours, the pieces, the sponsors.
    for (const label of ['Pinstripes', 'Quarters', 'Checkerboard', 'Shorts trim', 'Socks', 'Sock trim', 'Shorts and socks colour preview']) {
      expect(html).toContain(label);
    }
    expect(html.match(/<span class="bfield-label">Pattern<\/span>/g)).toHaveLength(2);
    expect(html).toContain('<option value="clubs/20001 Nile City/home.jpg" selected="">home.jpg</option>');
    expect(html).toContain('<option value="makers/Puma.png" selected="">Puma.png</option>');
    expect(text).toContain('Sponsors Sponsor 1');
    expect(text).toContain('Nobody has said yet whether this kit has a sponsor.');
    expect(html).toContain('>This kit has no sponsor</button>');
    expect(text).toContain('Numbers and names #dcdcdc Not set: pick the colour the real kit has Light (#dcdcdc) Dark (#0c0c0c)');
    expect(text).toContain("Its row in teamkits.txt: #cc0000 93% of the shirt · #111111 6% · shorts #cc0000 · numbers #dcdcdc · the league's patch on the right sleeve");
    expect(text).toContain("Its row in teamkits.txt, once it is real:");
  });

  it("shows the picture of the real kit beside the kit maker's pictures of ours", () => {
    const key = previewKey(previewDesign(realHome(), LIBRARY), LIBRARY);
    const pictures = new Map([[key, { flat: 'data:image/png;base64,RkxBVA==', shirt: 'data:image/png;base64,U0hJUlQ=' }]]);
    const files = new Map([[HOME, 'data:image/jpeg;base64,SE9NRQ==']]);
    const html = page(kitsHref(NILE), withHome, { ...LIB, pictures, files });
    expect(html).toContain('<img src="data:image/jpeg;base64,SE9NRQ==" alt="Nile City, home kit: the picture of the real kit"/>');
    expect(html).toContain('<img src="data:image/png;base64,U0hJUlQ=" alt="Nile City, home kit: the shirt, front and back"/>');
    expect(html).toContain('<img src="data:image/png;base64,RkxBVA==" alt="Nile City, home kit: the shirt&#x27;s texture, laid out flat"/>');
    expect(visibleText(html)).toContain('The real kit · home.jpg');
  });

  it('says so when the kit maker could not paint, or the library could not be read', () => {
    const why = 'The kit maker is a Python tool, and "python" was not found.';
    const html = page(kitsHref(NILE), withHome, { ...LIB, error: why });
    expect(visibleText(html)).toContain(`The kit maker could not paint the pictures: ${why} Try again`);
    expect(html).toContain('No picture: the kit maker did not paint it.');
    const blind = words(kitsHref(NILE), withHome, { library: null, libraryError: 'The desktop window cannot run the kit maker yet.' });
    expect(blind).toContain('The kit library could not be read: The desktop window cannot run the kit maker yet.');
    // Without the library a kit that names pictures is still real by its pieces; the library is checked before an export.
    expect(blind).toContain('Home kit Real: written on export');
    expect(words(kitsHref(NILE), withHome, { library: null })).toContain('Reading the kit library...');
  });

  describe("a club's crest from its Wikipedia page", () => {
    const nile = clubOf(state, NILE).source;
    const PAGE = 'https://en.wikipedia.org/wiki/File:Nile_City_FC_logo.svg';
    const crest = (more: Partial<WorldCrest> = {}): WorldCrest => ({
      file: 'crests/test_nile-0123456789ab.png', source: 'https://upload.wikimedia.org/wikipedia/en/thumb/a/ab/Nile_City_FC_logo.svg/250px-Nile_City_FC_logo.svg.png',
      page: PAGE, width: 250, height: 333, seeThrough: true, sha256: 'ab'.repeat(32), fetched: '2026-12-08T10:00:00Z', note: null, approved: false, ...more,
    });
    const crests = (c: WorldCrest | null): Partial<KitsUi> => ({ crests: new Map([[nile, { club: nile, name: 'Nile City', country: 'EG', crest: c }]]) });
    const shown = (library: 'none' | 'same' | 'other'): Partial<KitsUi> => ({ crestPictures: new Map([[nile, { address: 'data:image/png;base64,Q1JFU1Q=', library }]]) });

    it('is shown in its folder with one button that puts it there', () => {
      const html = page(kitsHref(NILE), state, { ...LIB, ...crests(crest()), ...shown('none') });
      const text = visibleText(html);
      expect(html).toContain('<img src="data:image/png;base64,Q1JFU1Q=" alt="Nile City: its crest on Wikipedia"/>');
      expect(text).toContain('From Wikipedia Its crest on its Wikipedia page: Nile City FC logo.svg , 250 × 333 pixels. Its page says who made it and under which licence.');
      expect(html).toContain(`<a href="${PAGE}" target="_blank" rel="noreferrer">Nile City FC logo.svg</a>`);
      expect(html).toContain('>Use it as its crest</button>');
      expect(text).toContain('It is copied into the folder as crest.png.');
    });

    it('says when the crest is from the Arabic Wikipedia, which a page with none sends the scraper on to', () => {
      const arabic = crest({ page: 'https://ar.wikipedia.org/wiki/ملف:Nile_City.png', source: 'https://upload.wikimedia.org/wikipedia/ar/1/17/Nile_City.png', width: 240, height: 240 });
      const text = words(kitsHref(NILE), state, { ...LIB, ...crests(arabic), ...shown('none') });
      expect(text).toContain('Its crest on its Arabic Wikipedia page: Nile City.png , 240 × 240 pixels.');
      expect(text).toContain('Use it as its crest');
    });

    it('asks for a second click before it replaces another crest.png, and says when it is there already', () => {
      const other = page(kitsHref(NILE), state, { ...LIB, ...crests(crest()), ...shown('other') });
      expect(other).toContain('>Use it in place of crest.png</button>');
      expect(visibleText(other)).toContain('The folder has a crest.png already, and it is another picture.');
      expect(other).not.toContain('>Use it as its crest</button>');
      const same = page(kitsHref(NILE), state, { ...LIB, ...crests(crest({ approved: true })), ...shown('same') });
      expect(visibleText(same)).toContain('This is its crest.png');
      expect(same).not.toContain('Use it');
    });

    it('clears the white around a crest that has no see-through background, and offers that (Samer, 9 Dec 2026)', () => {
      const solid = crest({ seeThrough: false, note: 'The kit maker would refuse it: it has no see-through background (every pixel of it is solid), so it would show as a square on the shirt.' });
      // While the kit maker is at it.
      expect(words(kitsHref(NILE), state, { ...LIB, ...crests(solid) })).toContain('It has no see-through background: the kit maker is looking whether the white around it can be cleared...');
      const cleared: Partial<KitsUi> = { crestPictures: new Map([[nile, { address: 'data:image/png;base64,Q0xFQVJFRA==', library: 'none', cleared: { color: '#ffffff', share: 0.61, warnings: [] } }]]) };
      const html = page(kitsHref(NILE), state, { ...LIB, ...crests(solid), ...cleared });
      const text = visibleText(html);
      expect(html).toContain('<img src="data:image/png;base64,Q0xFQVJFRA==" alt="Nile City: its crest on Wikipedia, its white cleared"/>');
      expect(text).toContain('From Wikipedia, white cleared');
      expect(text).toContain('Its picture on Wikipedia sits on white (#ffffff), with no see-through background. CompForge made the white around the badge see-through, 61% of the picture: what is shown here is what goes into the folder.');
      expect(html).toContain('>Use it as its crest</button>');
      expect(text).toContain('It goes into the folder as crest.png, with its white cleared.');
      expect(text).not.toContain('square on the shirt');
    });

    it('is not offered when the kit maker would refuse it, or when there is none', () => {
      const refused = crest({ seeThrough: false, note: 'The kit maker would refuse it: it has no see-through background (every pixel of it is solid), so it would show as a square on the shirt.' });
      const why = 'The crest has no see-through background, and its background is not one plain colour: 80% of its edge is near #ffffff (it takes 97%).';
      const not: Partial<KitsUi> = { crestPictures: new Map([[nile, { address: 'data:image/png;base64,Q1JFU1Q=', library: 'none', refused: why }]]) };
      const text = words(kitsHref(NILE), state, { ...LIB, ...crests(refused), ...not });
      // The folder of this made-up library has a crest.png of its own, which is shown under it.
      expect(text).toContain(`${why} Crest · crest.png Another picture... Home kit · home.jpg`);
      expect(text).not.toContain('Use it');
      const none = crest({ file: null, width: null, height: null, seeThrough: null, sha256: null, page: null, note: 'its Wikipedia page has no picture at the top of its infobox' });
      expect(words(kitsHref(NILE), state, { ...LIB, ...crests(none) })).toContain(
        'No crest from Wikipedia: its Wikipedia page has no picture at the top of its infobox. Crest · crest.png',
      );
      // Not looked for yet: a button reads the crests of its country's clubs (Samer, 9 Dec 2026: the scraper is a part of CompForge).
      const notRead = words(kitsHref(NILE), state, { ...LIB, ...crests(null), scraper: { ...NO_SCRAPER, onStart: () => {}, offer: { ...NO_OFFER, countries: [{ id: 'EG', name: 'Egypt', confederation: 'CAF', seed: 'tools', leagues: [] }] } } });
      expect(notRead).toContain('No crest has been read for it from its Wikipedia page yet. Read the crests of Egypt\'s clubs From Wikipedia: the crest at the top of each club\'s page, 1 club of Egypt: about 1 page, one every 3 seconds: a few seconds. Nothing is fetched unless you press it.');
      expect(notRead).not.toContain('npm');
      // Without the scraper (a screen that has none) it only says so.
      expect(words(kitsHref(NILE), state, { ...LIB, ...crests(null) })).toContain('No crest has been read for it from its Wikipedia page yet.');
      expect(words(kitsHref(NILE), state, { ...LIB, crestsError: 'The desktop window cannot read the world database yet.' })).toContain(
        'Its crest from Wikipedia cannot be shown: The desktop window cannot read the world database yet.',
      );
      // A club the world database does not know, or crests that are not read yet: nothing is said.
      expect(words(kitsHref(NILE), state, LIB)).not.toContain('Wikipedia');
    });
  });

  it('an address that names no made club says so', () => {
    const text = words('#/kits/99', withHome);
    expect(text).toContain('Nothing at "99". No club CompForge makes has that team id. Choose one on the left.');
    expect(text).toContain('Nile City 1 real');
  });
});

describe('Kits screen, generated kits (Samer, 9 Dec 2026)', () => {
  const generated = generateAll(state, (club) => ({ colors: [...(club.spec.colors ?? [])], ...(club.spec.teamId === NILE ? { crest: CREST } : {}) }), 7);

  it('offers to generate every club\'s kits, and one club\'s', () => {
    const html = page('#/kits', state);
    expect(html).toContain('>Generate kits for all 4 clubs</button>');
    expect(html).toContain('>Generate its kits</button>');
    // A club the world database has colours for says so; one with none, and no crest, says that its home colours are picked at random.
    expect(words(kitsHref(NILE), state)).toContain("Generated kits take the club's own colours from the world database (#cc0000, #ffffff): the home kit in them, the away and goalkeeper kits in colours unlike it.");
    expect(words(kitsHref(STARS), state)).toContain('Neither the world database nor a crest gives this club colours, so a generated home kit has colours picked at random');
  });

  it('waits for the colours of a crest when the world database has none', () => {
    // Delta Stars has a crest in its folder and no colours of its own.
    const library: KitLibrary = { ...LIBRARY, clubs: [{ team: STARS, folder: 'clubs/20000 Delta Stars', files: [{ place: 'clubs/20000 Delta Stars/crest.png', size: 900, at: 1 }] }, ...LIBRARY.clubs.slice(1)] };
    expect(page('#/kits', state, { library })).toContain("(reading the colours of 1 crest...)");
    expect(page(kitsHref(STARS), state, { library })).toContain(">Generate its kits (reading its crest&#x27;s colours...)</button>");
    const read = new Map([['clubs/20000 Delta Stars/crest.png', [{ color: '#00843d', share: 0.7 }, { color: '#ffffff', share: 0.2 }]]]);
    expect(words(kitsHref(STARS), state, { library, colors: read })).toContain('The world database has no colours for this club, so generated kits take the colours read from its crest (#00843d, #ffffff).');
  });

  it('shows generated kits as written on export, each in its slot, and offers to make them anew', () => {
    const html = page(kitsHref(NILE), generated);
    const text = visibleText(html);
    expect(text).toContain('Kits 4 clubs · 0 real kits · 12 generated');
    expect(text).toContain('Nile City 3 generated');
    expect(html.match(/Generated: written on export/g)).toHaveLength(3);
    expect(text).toContain("Home kit Generated: written on export");
    expect(text).toContain("Made by the generator in the club's own colours, with a pattern picked at random. It is written on export as it is: with the club's crest, a blank maker's logo and no sponsor.");
    expect(text).toContain('Away kit Generated: written on export');
    expect(text).toContain('Made by the generator, in colours unlike the home kit, with a pattern picked at random.');
    expect(html).toContain('>Generate the kits again for all 4 clubs</button>');
    expect(html).toContain('>Generate its kits again</button>');
    expect(text).not.toContain('Draft: not written');
    // Without a crest in its folder a generated kit says so.
    expect(words(kitsHref(STARS), generated)).toContain("with no crest (the club's folder had no crest.png)");
  });

  it('is counted on the Export panel', () => {
    const { working } = at(generated);
    expect(kitsWaiting(working).bare).toBe(0);
    const paint = kitsToPaint(working);
    expect(paint.manifest!.kits.filter((k) => k.generated === true)).toHaveLength(12);
  });
});

describe('Kits screen, every crest from Wikipedia in one go (Samer, 10 Dec 2026)', () => {
  const source = (team: number): string => clubOf(state, team).source;
  const [PORT, CANAL] = [20002, 20003];
  const seen: WorldCrest = {
    file: 'crests/test_x-0123456789ab.png', source: null, page: null, width: 250, height: 250, seeThrough: true, sha256: 'ab'.repeat(32), fetched: '2026-12-08T10:00:00Z', note: null, approved: false,
  };
  const none: WorldCrest = { ...seen, file: null, width: null, height: null, seeThrough: null, sha256: null, note: 'its Wikipedia page has no picture at the top of its infobox' };
  const crests = new Map<string, WorldClubCrest>(([[STARS, seen], [NILE, seen], [PORT, null], [CANAL, none]] as const).map(([team, crest]) => [source(team), { club: source(team), name: String(team), country: 'EG', crest }]));
  const RUNS: Partial<KitsUi> = { ...LIB, crests, onRunCrests: () => {} };
  const team = (teamId: number, name: string, more: Partial<CrestRunTeam>): CrestRunTeam => ({
    design: LEAGUE, source: more.source ?? source(teamId), teamId, name, outcome: 'in', why: null, country: 'EG', national: false, allow: { replace: false, look: false }, ...more,
  });
  const run = (more: Partial<CrestRun>): CrestRun => ({
    step: 'done', batch: 'all', asked: 3, answered: 3, current: null, teams: [], kits: null, error: null, started: '2026-12-10T09:00:00Z', ended: '2026-12-10T09:01:00Z', ...more,
  });

  it('has one button for every team, which says how many crests it would put in', () => {
    // Delta Stars has a crest read and no crest.png; Nile City's folder has one already.
    expect(page('#/kits', state, RUNS)).toContain('>Use every crest from Wikipedia (1 to put in)</button>');
    const fewer = page('#/kits', state, { ...RUNS, crests: new Map([...crests].filter(([club]) => club !== source(STARS))) });
    expect(fewer).toContain('>Use every crest from Wikipedia</button>');
    // While the crests are read it waits, and where nothing can run it is not there.
    expect(page('#/kits', state, { ...RUNS, crests: null })).toContain('<button type="button" class="imp-btn" disabled="" title="The crests read from Wikipedia are being read">Use every crest from Wikipedia</button>');
    expect(page('#/kits', state, LIB)).not.toContain('Use every crest');
  });

  it('shows how far it is while it runs, and the click on one club waits for it', () => {
    const running = run({ step: 'running', asked: 3, answered: 1, current: 'Nile City', ended: null });
    const html = page(kitsHref(NILE), state, { ...RUNS, crestRun: running, crestPictures: new Map([[source(NILE), { address: 'data:image/png;base64,Q1JFU1Q=', library: 'other' }]]) });
    const text = visibleText(html);
    expect(text).toContain('Putting in the crests from Wikipedia: 1 of 3 · Nile City');
    expect(html).toContain('role="progressbar" aria-valuemin="0" aria-valuemax="3" aria-valuenow="1"');
    expect(html).toMatch(/<button type="button" class="imp-btn" disabled="" title="[^"]+">Putting the crests in\.\.\.<\/button>/);
    expect(html).toContain('<button type="button" class="imp-btn" disabled="">Use it in place of crest.png</button>');
    expect(text).toContain('You can leave this screen: it goes on.');
  });

  it('says what went in, what the kits took up, and every club it passed over with why', () => {
    const done = run({
      kits: { kits: 3, teams: 2 },
      teams: [
        team(STARS, 'Delta Stars', { outcome: 'in', cleared: true }),
        team(NILE, 'Nile City', { outcome: 'look', warnings: ['The crest: some white inside it went see-through too, about 13% of the picture in one patch.'], picture: 'data:image/png;base64,Q0xFQVJFRA==' }),
        team(PORT, 'Delta Port', { outcome: 'other', why: 'clubs/20002 Delta Port/crest.png is another picture' }),
        team(CANAL, 'Canal Bank of Sinai', { outcome: 'unread', why: 'no crest has been read for it from Wikipedia yet' }),
        team(20004, 'Harbour Town', { source: 'test:harbour', outcome: 'refused', why: 'its edge is not one plain colour' }),
      ],
    });
    const scraper = { ...NO_SCRAPER, onStart: () => {}, offer: { ...NO_OFFER, countries: [{ id: 'EG', name: 'Egypt', confederation: 'CAF', seed: 'tools' as const, leagues: [] }] } };
    const html = page('#/kits', state, { ...RUNS, crestRun: done, scraper });
    const text = visibleText(html);
    expect(text).toContain('Crests from Wikipedia');
    expect(text).toContain("Kits: 3 kits of 2 clubs named no crest and name their club's crest.png now.");
    expect(text).toContain('In as crest.png · 1 club (1 with its white cleared): Delta Stars');
    expect(text).toContain('To look at · 1 club: the kit maker cleared the white around it, and says some white inside it went see-through too. This is what would go in:');
    expect(html).toContain('<img src="data:image/png;base64,Q0xFQVJFRA==" alt="Nile City: its crest with its white cleared"/>');
    expect(html).toContain('>Put it in too</button>');
    expect(text).toContain('Another crest.png in their folder · 1 club: Delta Port');
    expect(html).toContain('>Replace this crest.png</button>');
    expect(text).toContain('Its crest.png stays as it is until then; the crest from Wikipedia goes in its place.');
    expect(text).toContain('The kit maker would refuse them · 1 club Harbour Town : its edge is not one plain colour');
    expect(text).toContain('No crest read from Wikipedia yet · 1 club: Canal Bank of Sinai');
    expect(html).toContain('>Read the crests of Egypt&#x27;s clubs</button>');
    expect(text).toContain('Once they are read, press "Use every crest from Wikipedia" again.');
    // Each club links to its page, and the summary can be put away.
    expect(html).toContain(`<a href="${kitsHref(PORT)}">Delta Port</a>`);
    expect(html).toContain('aria-label="Put it away"');
    // The groups that wait for Samer come right after what went in.
    expect(text.indexOf('To look at')).toBeLessThan(text.indexOf('Another crest.png'));
    expect(text.indexOf('Another crest.png')).toBeLessThan(text.indexOf('No crest read'));
  });

  it('says so when nothing went in, when no kit needed its crest, and what failed', () => {
    const text = words('#/kits', state, { ...RUNS, crestRun: run({ kits: { kits: 0, teams: 0 }, teams: [team(NILE, 'Nile City', { outcome: 'same' })] }) });
    expect(text).toContain('No crest went in this time.');
    expect(text).toContain('No kit was changed: every kit of a club with a crest.png names a crest already.');
    expect(text).toContain('Already their crest.png · 1 club: Nile City');
    const failed = words('#/kits', state, {
      ...RUNS, crestRun: run({ error: 'The kit library could not be read again, so no kit was given its crest: dev server: 500', teams: [team(NILE, 'Nile City', { outcome: 'failed', why: 'dev server: 500' })] }),
    });
    expect(failed).toContain('The kit library could not be read again, so no kit was given its crest: dev server: 500');
    expect(failed).toContain('Failed · 1 club Nile City : dev server: 500');
  });
});
