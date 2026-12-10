/**
 * The update list on the Import screen (SMART.md §3), rendered to HTML: the panel as the app
 * hands it a project, the world database, the snapshots that are kept and where a reading
 * stands. The tests render once, so nothing is clicked here. What a click does is
 * `applyUpdate`, `withCheck`, `undoUpdate` and `previewUpdate`, which are called here the way
 * the panel calls them; the click itself is looked at in a browser pane.
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { WorldData } from '@compforge/engine';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { EMPTY_PROJECT, type ProjectState, type UpdateCheck } from '../src/project/design.ts';
import { applyUpdate, planUpdate, previewUpdate, rowsChanged, tickedByDefault, undoUpdate, withCheck, withReading } from '../src/project/update.ts';
import type { Working } from '../src/project/working.ts';
import { importHref, parseHash } from '../src/router.ts';
import { NO_WORLD } from '../src/ui/Import.tsx';
import { whenText } from '../src/ui/Simplify.tsx';
import { againstWords, checkWords, NO_UPDATES, planWords, RowsView, takenWords, UpdatesPanel, type UpdatesUi } from '../src/ui/Updates.tsx';
import type { Ctx } from '../src/model/context.ts';
import { NO_SCRAPER, type ScraperUi } from '../src/ui/Reading.tsx';
import { crawlPages, NO_OFFER, NO_READING, pagesWords, type ReadingOffer, type ReadingState, type Snapshots } from '../src/workspace/world.ts';
import { clubWorkspace } from './helpers.ts';
import { visibleText } from './render.ts';
import { at, FIRST, readingAfter, readingBefore, teamOf, twoLeagues } from './update-helpers.ts';

const A = '20261201T100000Z-aaaaaaaa';
const B = '20261207T100000Z-bbbbbbbb';
const TAKEN_A = '2026-12-01T10:00:00Z';
const TAKEN_B = '2026-12-07T10:00:00Z';
/** Two readings are kept, and the file is as the newer one has the world. */
const KEPT: Snapshots = {
  current: B,
  kept: [{ id: A, taken: TAKEN_A, what: '1 country, 2 competitions, 16 clubs' }, { id: B, taken: TAKEN_B, what: '1 country, 2 competitions, 17 clubs' }],
};
const FILE = 'C:\\somewhere\\data\\world.db';
const AT = '2026-12-07T12:00:00.000Z';
const LATER = '2026-12-07T13:00:00.000Z';
const CLEAN: UpdateCheck = { errors: 0, warnings: 1, dryRun: { problems: 0, warnings: 0 }, lines: [] };

// A project is built once however often it is rendered.
const built = new WeakMap<ProjectState, { working: Working; ctx: Ctx }>();
function builtOf(state: ProjectState): { working: Working; ctx: Ctx } {
  let made = built.get(state);
  if (!made) built.set(state, (made = at(state)));
  return made;
}

/** The panel alone. */
function panel(state: ProjectState, world: WorldData, snapshots: Snapshots | null, updates: Partial<UpdatesUi> = {}): string {
  const { working, ctx } = builtOf(state);
  return renderToString(
    <UpdatesPanel ctx={ctx} world={world} snapshots={snapshots} project={{ state, working, onChange: () => {} }} updates={{ ...NO_UPDATES, ...updates }} />,
  );
}
const words = (...args: Parameters<typeof panel>): string => visibleText(panel(...args));

/** The Import screen as the app renders it, with a project. */
function screen(hash: string, state: ProjectState, world: WorldData, snapshots: Snapshots | null, updates?: Partial<UpdatesUi>): string {
  const { working, ctx } = builtOf(state);
  const base = clubWorkspace();
  const props: ProjectProps = { state, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} };
  return renderToString(
    <Screens
      ws={{ ...base, model: working.model, issues: working.issues, counts: working.counts }} ctx={ctx} route={parseHash(hash)}
      memory={{ world: null, competition: null }} project={props}
      world={{
        ...NO_WORLD,
        state: { step: 'done', load: { state: 'ready', file: FILE, world, ...(snapshots ? { snapshots } : {}) } },
        ...(updates ? { updates: { ...NO_UPDATES, ...updates } } : {}),
      }}
    />,
  );
}

/** The scraper as the app hands it: a reading's state, what the buttons would read, and a start that does nothing here. */
const scraper = (state: Partial<ReadingState> = {}, more: Partial<ScraperUi> = {}, offer: Partial<ReadingOffer> = {}): ScraperUi => ({
  ...NO_SCRAPER, onStart: () => {}, onStop: () => {}, state: { ...NO_READING, ...state },
  offer: { ...NO_OFFER, update: { countries: ['EG'], without: [] }, ...offer }, now: () => new Date('2026-12-07T10:16:00.000Z'), ...more,
});
/** The project that says it was built from the first reading, and the earlier reading as the app has read it. */
const named = withReading(twoLeagues(), A);
const readings = new Map<string, WorldData | { error: string }>([[A, readingBefore()]]);
const tools = { build: (state: ProjectState): Working => builtOf(state).working, check: (): UpdateCheck => CLEAN };

describe('the update list on the Import screen', () => {
  it('is at the top of the screen, above the country and its leagues', () => {
    const page = visibleText(screen(importHref('EG', FIRST), named, readingAfter(), KEPT, { readings, tools }));
    expect(page).toContain('Updates The real world moves on. What changed is listed here, and nothing is applied until you say so.');
    expect(page.indexOf('Updates The real world')).toBeGreaterThan(-1);
    expect(page.indexOf('Updates The real world')).toBeLessThan(page.indexOf('Egypt 2 competitions · 17 clubs · from test'));
    expect(page).toContain('14 changes wait: 11 automatic, 1 that needs you, 2 on the queue. 11 are ticked.');
    // The league's own panel says what differs and points up here: it has no button of its own any more.
    expect(page).toContain('The update list at the top of this screen brings it up to date, change by change.');
    expect(page).not.toContain('Bring it up to date');
  });

  it('is there for a country code the file does not have, too', () => {
    const page = visibleText(screen('#/import/QQ', named, readingAfter(), KEPT, { readings, tools }));
    expect(page).toContain('Nothing at "QQ".');
    expect(page.indexOf('14 changes wait')).toBeGreaterThan(-1);
    expect(page.indexOf('14 changes wait')).toBeLessThan(page.indexOf('Nothing at "QQ".'));
  });

  it('is there with nothing to press when the app hands it no way to read or apply', () => {
    const html = screen(importHref('EG', FIRST), named, readingAfter(), KEPT);
    // The earlier reading is not read, and nothing here can ask for it.
    expect(visibleText(html)).toContain('Reading the earlier reading your project is set against...');
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary" disabled="">Check for updates<\/button>/);
  });

  it('is not there without a project', () => {
    const html = renderToString(
      <Screens
        ws={clubWorkspace()} ctx={builtOf(EMPTY_PROJECT).ctx} route={parseHash(importHref('EG', FIRST))} memory={{ world: null, competition: null }}
        world={{ ...NO_WORLD, state: { step: 'done', load: { state: 'ready', file: FILE, world: readingAfter(), snapshots: KEPT } } }}
      />,
    );
    expect(visibleText(html)).toContain('Egypt 2 competitions');
    expect(html).not.toContain('aria-label="Updates"');
  });
});

describe('the list between two readings', () => {
  const html = panel(named, readingAfter(), KEPT, { readings, tools });
  const text = visibleText(html);

  it('says which two readings it is the difference of', () => {
    expect(text).toContain(`Your project is built from the reading of ${whenText(TAKEN_A)}. The world database is as the reading of ${whenText(TAKEN_B)} has it: `
      + 'the list is what changed between the two, where it touches your project.');
  });

  it('lists the changes under the paper\'s kinds, in the paper\'s order', () => {
    const titles = [...html.matchAll(/<section class="upd-group" aria-label="([^"]+)"><h3 class="upd-group-title">[^<]+<!-- --> <span class="muted">· <!-- -->(\d+)</g)].map((m) => `${m[1]} · ${m[2]}`);
    expect(titles).toEqual([
      'Club promoted / relegated · 6', 'New club appears · 1', 'Club renamed / new short name · 1', 'New season final tables · 2',
      'Kit / sponsor / kit-maker change · 1', 'Club removed / dissolved · 1', 'New season · 2',
    ]);
    expect(text).toContain('Automatic Iron Bridge went up from Second Division (tier 2) to First Division (tier 1).');
    expect(text).toContain('Automatic Falcon Reach went down from First Division (tier 1) to Second Division (tier 2).');
    expect(text).toContain('Queue Quartz Mill is new: it is in Second Division, and the source did not have the club before.');
    expect(text).toContain('Automatic Lotus Quay is called Lotus Quay United now.');
    expect(text).toContain('Queue Blue Harbour: shirt sponsor Blue Freight (was Harbour Lines).');
    expect(text).toContain('Needs you Pearl Divers is not in Second Division any more, and in no league the source has.');
  });

  it('ticks the automatic ones and leaves the others for Samer', () => {
    expect(text).toContain('14 changes wait: 11 automatic, 1 that needs you, 2 on the queue. 11 are ticked.');
    expect(html.match(/<input type="checkbox"/g)).toHaveLength(14);
    expect(html.match(/<input type="checkbox" checked=""/g)).toHaveLength(11);
    // A change that waits for him is not ticked: the new club, the name on the shirt, the club that is gone.
    for (const waits of ['Quartz Mill is new', 'Blue Harbour: shirt sponsor', 'Pearl Divers is not in']) {
      expect(html).toMatch(new RegExp(`<input type="checkbox"/><span class="imp-pill [a-z-]+" title="[^"]+">[^<]+</span><span class="upd-text">${waits}`));
    }
    expect(html).toContain('<button type="button" class="imp-btn is-primary">Apply <!-- -->11 changes</button>');
    expect(text).toContain('Tick all Only the automatic ones Untick all Show the rows of the 11 ticked changes');
    expect(text).toContain('They are applied as one batch: the rows are written again, then the validator and a dry run of two seasons look at the project. '
      + 'The batch goes into the history below, and one click takes it back.');
  });

  it('says what each change does, and has the rows a click away', () => {
    expect(text).toContain('What it does leagueteamlinks.txt: its row is written with league 1336 (First Division)');
    expect(text).toContain('The league badge on the sleeves of its kits is left as it is.');
    expect(html.match(/Show the rows it touches/g)).toHaveLength(14);
    // Every change of this list is one the reading names, so none has the line that says otherwise.
    expect(text).not.toContain('It is not among what changed between the two readings');
    expect(text).not.toContain('are in your project already');
  });

  it('says what an update does not cover', () => {
    expect(text).toContain('What an update does not cover');
    expect(text).toContain('Clubs between a league you imported and a league of the game: an update moves a club only between two leagues that are both imported.');
    expect(text).toContain("The league badge on a kit's sleeve: it is left as it is when a club changes league.");
  });

  it('cannot apply while the game\'s data is not there to build from', () => {
    const waiting = panel(named, readingAfter(), KEPT, { readings });
    expect(waiting).toContain('<button type="button" class="imp-btn is-primary" disabled="">Apply <!-- -->11 changes</button>');
    expect(visibleText(waiting)).toContain("The game's data is not loaded yet, so nothing can be applied.");
    expect(waiting.match(/<button type="button" class="more" disabled="">Show the rows it touches<\/button>/g)).toHaveLength(14);
  });
});

describe('which reading the list is set against', () => {
  it('waits for the earlier reading while it is being read, and lists nothing until then', () => {
    const html = panel(named, readingAfter(), KEPT, { tools });
    expect(html).toContain('<p class="upd-against muted" role="status">Reading the earlier reading your project is set against...</p>');
    expect(html).not.toContain('upd-group');
    expect(visibleText(html)).not.toContain('changes wait');
    expect(visibleText(html)).not.toContain('Nothing to apply');
  });

  it('has nothing to apply when the project is built from the newest reading', () => {
    const state = withReading(twoLeagues(), A);
    const text = words(state, readingBefore(), { current: A, kept: [KEPT.kept[0]!] }, { tools });
    expect(text).toContain(`Your project is built from the newest reading (${whenText(TAKEN_A)}).`);
    expect(text).toContain('Your 2 imported leagues are as the world database has the real world today. Nothing to apply.');
    expect(text).not.toContain('Note the newest reading');
  });

  it('offers to note the newest reading when the project agrees with it and names none', () => {
    const html = panel(twoLeagues(), readingBefore(), { current: A, kept: [KEPT.kept[0]!] }, { tools });
    const text = visibleText(html);
    expect(text).toContain(`Your project names no reading, and is as the newest one has the real world (${whenText(TAKEN_A)}).`);
    expect(text).toContain('Nothing to apply.');
    expect(html).toContain('<button type="button" class="imp-btn">Note the newest reading</button>');
    expect(text).toContain('Your project is as the newest reading has the real world, and names no reading yet. Noted, the next update is set against this one.');
  });

  it('finds the kept reading a project agrees with when it names none', () => {
    const text = words(twoLeagues(), readingAfter(), KEPT, { readings, tools });
    expect(text).toContain(`Your project names no reading. It is as the reading of ${whenText(TAKEN_A)} has the real world, so the list is what changed since then, where it touches your project.`);
    expect(text).toContain('14 changes wait: 11 automatic, 1 that needs you, 2 on the queue. 11 are ticked.');
    expect(text).not.toContain('It is not among what changed between the two readings');
  });

  it('sets the project against the file alone when no reading is kept, and says that it cannot say what changed', () => {
    const text = words(twoLeagues(), readingAfter(), { current: null, kept: [] }, { tools });
    expect(text).toContain('No reading is kept yet: the world database was last filled before a snapshot was kept of every reading. '
      + 'So the list is your project set against the world database as it is today: it says what differs, and cannot say what changed. '
      + 'The next reading keeps the database as it is now before it changes anything.');
    // Without a reading nobody says that Quartz Mill is new: it is noted on its league.
    expect(text).toContain('14 changes wait: 12 automatic, 1 that needs you, 1 on the queue. 12 are ticked.');
    expect(text).toContain('Decided about clubs since · 1 Automatic Second Division: Quartz Mill is in the league in the file and is not in the game: it is noted on the league.');
    expect(text).toContain('Lotus Quay is called Lotus Quay United in the file.');
  });

  it('says so when the reading a project names is not kept any more', () => {
    const gone = '20251101T100000Z-cccccccc';
    const state = withReading(twoLeagues(), gone);
    // The one kept reading that is not the file's own was read, and the project is not as it has the world.
    const other = new Map<string, WorldData | { error: string }>([[A, readingAfter()]]);
    const text = words(state, readingAfter(), KEPT, { readings: other, tools });
    expect(text).toContain(`The reading your project was built from (${gone}) is not kept any more, and your project is as none of the kept ones has the real world. `
      + 'So the list is your project set against the world database as it is today: it says what differs, and cannot say what changed.');
    expect(text).toContain('14 changes wait: 12 automatic, 1 that needs you, 1 on the queue.');
  });

  it('words every way a reading is found', () => {
    const state = named;
    expect(againstWords({ how: 'reading', id: A, world: null }, KEPT, state)).toBe('Reading the earlier reading your project is set against...');
    expect(againstWords({ how: 'gone', id: null, world: null, error: 'the file is damaged' }, KEPT, state))
      .toContain(`The reading your project was built from (${A}) could not be read (the file is damaged), and your project is as none of the kept ones has the real world.`);
    expect(againstWords({ how: 'none', id: null, world: null }, KEPT, twoLeagues()))
      .toContain('Your project names no reading, and is as none of the last 2 kept ones has the real world.');
    // A reading that is not among the kept ones is called by its id.
    expect(againstWords({ how: 'named', id: A, world: readingBefore() }, { current: B, kept: [KEPT.kept[1]!] }, state))
      .toBe(`Your project is built from snapshot ${A}. The world database is as the reading of ${whenText(TAKEN_B)} has it: the list is what changed between the two, where it touches your project.`);
    expect(againstWords({ how: 'named', id: A, world: readingBefore() }, { current: null, kept: [KEPT.kept[0]!] }, state))
      .toContain('The world database is as a later reading has it');
  });

  it('tells two readings of one minute apart by the second', () => {
    // Two bundles loaded by hand, two seconds apart: to the minute the two are one time.
    const first = '2026-12-07T10:00:00Z';
    const second = '2026-12-07T10:00:02Z';
    const close: Snapshots = { current: B, kept: [{ id: A, taken: first, what: 'load one.json' }, { id: B, taken: second, what: 'load two.json' }] };
    expect(whenText(first)).toBe(whenText(second));
    const when = takenWords(close, [A, B]);
    expect(when(A)).toBe(`${whenText(first)}:00`);
    expect(when(B)).toBe(`${whenText(first)}:02`);
    expect(againstWords({ how: 'named', id: A, world: readingBefore() }, close, named))
      .toBe(`Your project is built from the reading of ${when(A)}. The world database is as the reading of ${when(B)} has it: the list is what changed between the two, where it touches your project.`);
    // One reading alone and two of different minutes keep the short time; a reading that is not kept has none.
    expect(takenWords(close, [B, B])(B)).toBe(whenText(second));
    expect(againstWords({ how: 'named', id: B, world: readingAfter() }, close, named)).toBe(`Your project is built from the newest reading (${whenText(second)}).`);
    expect(takenWords(KEPT, [A, B])(A)).toBe(whenText(TAKEN_A));
    expect(takenWords(KEPT, [A, 'gone'])('gone')).toBeNull();
    expect(takenWords(null, [A])(A)).toBeNull();
  });
});

describe('"Check for updates"', () => {
  const idle = (more: Partial<UpdatesUi> = {}): string => panel(named, readingAfter(), KEPT, { readings, tools, ...more });
  const cost = `From Wikipedia: Egypt again, every page asked for again: ${pagesWords(crawlPages(readingAfter(), ['EG']))}.`;

  it('says what a reading fetches and how long it takes before it is pressed, and that nothing is fetched until then', () => {
    expect(cost).toMatch(/^From Wikipedia: Egypt again, every page asked for again: about \d+ pages, one every 3 seconds: (a few seconds|about (a|\d+) minutes?)\.$/);
    const html = idle({ scraper: scraper() });
    expect(html).toContain('<button type="button" class="imp-btn is-primary">Check for updates</button>');
    expect(visibleText(html)).toContain(`Check for updates ${cost} Nothing is fetched unless you press it.`);
  });

  it('cannot be pressed when no country has a seed, nor where the app cannot start the scraper, and says why', () => {
    const none = idle({ scraper: scraper({}, {}, { update: { countries: [], without: [] } }) });
    expect(none).toContain('<button type="button" class="imp-btn is-primary" disabled="">Check for updates</button>');
    expect(visibleText(none)).toContain('No country of the world database has a seed yet. Read a country first: "Read a country" on the left.');
    const html = idle({ scraper: scraper({}, { onStart: null, cannot: 'This window cannot run the scraper yet.' }) });
    expect(html).toContain('<button type="button" class="imp-btn is-primary" disabled="">Check for updates</button>');
    expect(visibleText(html)).toContain('Check for updates This window cannot run the scraper yet.');
  });

  it('says when the pages on this PC are read and the network is asked for nothing', () => {
    const text = visibleText(idle({ scraper: scraper({}, {}, { offline: true }) }));
    expect(text).toContain('From the pages kept on this PC (COMPFORGE_REFRESH_OFFLINE is set), not from Wikipedia: Egypt again, every page asked for again');
    expect(text).not.toContain('Nothing is fetched unless you press it.');
  });

  it('follows a reading that is running: how far it is, and the scraper\'s newest lines', () => {
    const lines = ['one', 'two', 'three', 'four', 'five'];
    const running = scraper({
      kind: 'update', step: 'running', what: 'Egypt again', countries: ['EG'], started: '2026-12-07T10:15:00.000Z', lines,
      progress: { done: 12, total: null, item: 'Al Ahly SC', unit: 'pages' },
    });
    const html = idle({ scraper: running });
    expect(html).toContain('<button type="button" class="imp-btn is-primary" disabled="">Reading...</button>');
    const text = visibleText(html);
    expect(text).toContain('12 pages read · last: Al Ahly SC Stop');
    expect(text).toContain(`Started ${whenText('2026-12-07T10:15:00.000Z')}. You can leave this screen: the reading goes on, and the bar under the top bar follows it.`);
    expect(html).toContain('<pre class="read-lines">three\nfour\nfive</pre>');
  });

  it('says how a reading ended, in the scraper\'s own words', () => {
    const lines = [
      'Egypt: 31 pages, 0 asked for', 'Kept the database as it was before this reading: snapshot 20261201T100000Z-aaaaaaaa',
      'Snapshot 20261207T100000Z-bbbbbbbb: the database as it is now (C:\\somewhere\\data\\snapshots)',
    ];
    const done = { kind: 'update' as const, step: 'done' as const, what: 'Egypt again', countries: ['EG'], started: '2026-12-07T10:15:00.000Z', ended: '2026-12-07T10:21:00.000Z' };
    const text = visibleText(idle({ scraper: scraper({ ...done, lines }) }));
    expect(text).toContain(`Read ${whenText('2026-12-07T10:21:00.000Z')}: Egypt again. Kept the database as it was before this reading: snapshot 20261201T100000Z-aaaaaaaa `
      + 'Snapshot 20261207T100000Z-bbbbbbbb: the database as it is now (C:\\somewhere\\data\\snapshots)');
    expect(text).not.toContain('31 pages');
    // A reading that found nothing new says so the same way.
    const same = visibleText(idle({ scraper: scraper({ ...done, lines: ['a line', 'Nothing changed in what the database says about the world: it is as snapshot X has it.'] }) }));
    expect(same).toContain('Nothing changed in what the database says about the world: it is as snapshot X has it.');
    expect(same).not.toContain('a line');
  });

  it('says why a reading stopped, and can be pressed again', () => {
    const html = idle({
      scraper: scraper({ kind: 'update', step: 'failed', what: 'Egypt again', countries: ['EG'], started: '2026-12-07T10:15:00.000Z', message: 'The crawl stopped, and nothing was loaded.', lines: ['403 for a page', 'The crawl stopped, and nothing was loaded.'] }),
    });
    expect(visibleText(html)).toContain('The reading stopped: Egypt again. The crawl stopped, and nothing was loaded.');
    expect(html).toContain('role="alert"');
    expect(visibleText(html)).toContain('What the scraper said 403 for a page The crawl stopped, and nothing was loaded.');
    expect(html).toContain('<button type="button" class="imp-btn is-primary">Check for updates</button>');
  });

  it('waits while the scraper reads something else', () => {
    const html = idle({ scraper: scraper({ kind: 'national', step: 'running', what: 'the men\'s national teams', countries: [], started: '2026-12-07T10:15:00.000Z' }) });
    expect(html).toContain('<button type="button" class="imp-btn is-primary" disabled="">Check for updates</button>');
    expect(visibleText(html)).toContain('Waits: the scraper is reading the men\'s national teams. One reading runs at a time.');
  });

  it('names the countries a reading leaves as they are, and why a reading could not be started', () => {
    const world: WorldData = { ...readingAfter(), countries: [...readingAfter().countries, { ...readingAfter().countries[0]!, id: 'ZZ', name: 'Nowhere' }] };
    const text = visibleText(panel(named, world, KEPT, { readings, tools, scraper: scraper({}, { error: 'The dev server did not answer.' }, { update: { countries: ['EG'], without: ['ZZ'] } }) }));
    expect(text).toContain('Not read again: Nowhere. The scraper has no seed for it: it came in as a bundle written by hand, and a newer bundle is loaded with "Load a bundle file" on the left. Or read it from Wikipedia with "Read a country".');
    expect(text).toContain('The dev server did not answer.');
  });
});

describe('a batch on the screen', () => {
  const world = readingAfter();
  const { working, ctx } = builtOf(named);
  const env = { ctx, world, working };
  const plan = planUpdate(env, named, readingBefore(), { from: A, to: B });
  const done = applyUpdate(env, named, readingBefore(), plan, tickedByDefault(plan), AT);
  const applied = withCheck(done.state, done.batch!.id, CLEAN);

  it('is the newest thing in the history, with what the checks said and one click to undo it', () => {
    const html = panel(applied, world, KEPT, { readings, tools });
    const text = visibleText(html);
    expect(text).toContain(`11 changes applied ${whenText(AT)}`);
    expect(text).toContain('Validator: no error, 1 warning. Dry run of two seasons: nothing to fix.');
    expect(html).toContain('<div class="upd-batch is-ok">');
    expect(html).toContain('<button type="button" class="imp-btn is-quiet">Undo</button>');
    expect(text).toContain('The 11 changes Automatic Falcon Reach went down from First Division (tier 1) to Second Division (tier 2).');
    expect(text).toContain('Automatic Iron Bridge went up from Second Division (tier 2) to First Division (tier 1). Automatic Juniper Hill went up');
    // What was not ticked is still listed, and the project still names the older reading until nothing is left.
    expect(applied.world).toEqual({ snapshot: A });
    expect(text).toContain('3 changes wait: 1 that needs you, 2 on the queue. 0 are ticked.');
    expect(html).toContain('<button type="button" class="imp-btn is-primary" disabled="">Apply <!-- -->0 changes</button>');
    expect(text).toContain('11 changes of the reading are in your project already.');
  });

  it('is amber when the checks found something, and says that the export is held', () => {
    const broken: UpdateCheck = { errors: 2, warnings: 0, dryRun: null, lines: ['First Division: its table has 8 places and its league 9 clubs.', 'Second Division: a place nobody fills.'] };
    const html = panel(withCheck(done.state, done.batch!.id, broken), world, KEPT, { readings, tools });
    expect(html).toContain('<div class="upd-batch is-warn">');
    const text = visibleText(html);
    expect(text).toContain('Validator: 2 errors. The dry run was not played. The export is held until that is repaired.');
    expect(text).toContain('First Division: its table has 8 places and its league 9 clubs. Second Division: a place nobody fills.');
    // It is still one click to take back.
    expect(html).toContain('<button type="button" class="imp-btn is-quiet">Undo</button>');
  });

  it('says that it was not checked while no check is noted on it', () => {
    expect(words(done.state, world, KEPT, { readings, tools })).toContain('It was not checked.');
  });

  it('stays in the history when it is undone, and the whole list is back', () => {
    const undone = undoUpdate(applied, LATER);
    const html = panel(undone, world, KEPT, { readings, tools });
    const text = visibleText(html);
    expect(html).toContain('<div class="upd-batch is-undone">');
    expect(text).toContain(`11 changes applied ${whenText(AT)}`);
    expect(text).toContain(`Undone ${whenText(LATER)}.`);
    expect(text).not.toContain('What it left as it was');
    expect(html).not.toContain('>Undo</button>');
    expect(text).toContain('14 changes wait: 11 automatic, 1 that needs you, 2 on the queue. 11 are ticked.');
  });

  it('moves the project on to the newest reading once nothing is left, and folds older batches away', () => {
    const env2 = { ...builtOf(applied), world };
    const rest = planUpdate(env2, applied, readingBefore(), { from: A, to: B });
    const all = applyUpdate(env2, applied, readingBefore(), rest, new Set(rest.items.map((i) => i.key)), LATER);
    const state = withCheck(all.state, all.batch!.id, CLEAN);
    expect(state.world).toEqual({ snapshot: B });
    const html = panel(state, world, KEPT, { readings, tools });
    const text = visibleText(html);
    expect(text).toContain(`Your project is built from the newest reading (${whenText(TAKEN_B)}).`);
    expect(text).toContain('Your 2 imported leagues are as the world database has the real world today. Nothing to apply.');
    expect(text).toContain(`3 changes applied ${whenText(LATER)} · built from ${whenText(TAKEN_A)} before, from ${whenText(TAKEN_B)} after`);
    // Two readings of one minute are told apart by the second there too.
    const close: Snapshots = { current: B, kept: [{ ...KEPT.kept[0]!, taken: TAKEN_B }, { ...KEPT.kept[1]!, taken: '2026-12-07T10:00:41Z' }] };
    expect(visibleText(panel(state, world, close, { readings, tools }))).toContain(`built from ${whenText(TAKEN_B)}:00 before, from ${whenText(TAKEN_B)}:41 after`);
    expect(text).toContain(`History · 2 batches 11 changes applied ${whenText(AT)}`);
    // Only the newest batch can be undone.
    expect(html.match(/>Undo<\/button>/g)).toHaveLength(1);
  });

  it('words what the checks said', () => {
    expect(checkWords(null)).toEqual({ ok: false, text: 'It was not checked.' });
    expect(checkWords({ errors: 0, warnings: 0, dryRun: { problems: 0, warnings: 0 }, lines: [] })).toEqual({ ok: true, text: 'Validator: no error. Dry run of two seasons: nothing to fix.' });
    expect(checkWords({ errors: 1, warnings: 3, dryRun: null, lines: [] })).toEqual({ ok: false, text: 'Validator: 1 error, 3 warnings. The dry run was not played. The export is held until that is repaired.' });
    expect(checkWords({ errors: 0, warnings: 0, dryRun: null, lines: [] })).toEqual({ ok: true, text: 'Validator: no error. The dry run was not played.' });
    expect(checkWords({ errors: 0, warnings: 0, dryRun: { problems: 7, warnings: 1 }, lines: [] })).toEqual({ ok: false, text: 'Validator: no error. Dry run of two seasons: 7 problems, 1 warning.' });
    expect(checkWords({ errors: 0, warnings: 2, dryRun: { problems: 0, warnings: 1 }, lines: [] })).toEqual({ ok: false, text: 'Validator: no error, 2 warnings. Dry run of two seasons: 1 warning.' });
  });

  it('words the counts of a plan', () => {
    expect(planWords(plan, 11)).toBe('14 changes wait: 11 automatic, 1 that needs you, 2 on the queue. 11 are ticked.');
    expect(planWords(plan, 14)).toBe('14 changes wait: 11 automatic, 1 that needs you, 2 on the queue. All are ticked.');
    expect(planWords(plan, 1)).toBe('14 changes wait: 11 automatic, 1 that needs you, 2 on the queue. 1 is ticked.');
    const one = { ...plan, items: plan.items.filter((i) => i.key === 'renamed:test:lotus') };
    expect(planWords(one, 1)).toBe('1 change waits: 1 automatic. It is ticked.');
    expect(planWords(one, 0)).toBe('1 change waits: 1 automatic. 0 are ticked.');
  });
});

describe('the rows a change touches, on the screen', () => {
  const world = readingAfter();
  const { working, ctx } = builtOf(named);
  const env = { ctx, world, working };
  const plan = planUpdate(env, named, readingBefore(), { from: A, to: B });
  const rowsOf = (keys: ReadonlySet<string>) => rowsChanged(working, builtOf(previewUpdate(env, named, plan, keys)).working);

  it('shows a row that stays cell by cell, named by its club and never by its row key', () => {
    const rows = rowsOf(new Set(['moved:test:iron']));
    const html = renderToString(<RowsView result={rows} />);
    const text = visibleText(html);
    const iron = teamOf(named, 'iron');
    expect(text).toContain('squadfiles/leagueteamlinks.txt 5 rows changed');
    expect(html).toContain(`<b>teamid ${iron}</b>  <span>leagueid<!-- --> <del>9003</del> → <ins>1336</ins></span><span> · <!-- -->currenttableposition<!-- --> <del>1</del> → <ins>6</ins></span>`);
    // One club that goes up alone leaves nine clubs for eight places, and compdata is only written without an error: the view says so, and what to do.
    expect([rows.compdata, rows.held]).toEqual([false, 'after']);
    expect(text).toContain('The compdata files are not compared: with only what is looked at here applied, the validator has an error, and compdata is only written without one. '
      + 'Changes that belong together, like the clubs that go up and the clubs that go down for them, show their compdata lines when they are looked at together: '
      + 'tick them and press "Show the rows of the ticked changes". The tables and the names are below.');
    // Its rival follows its league: a rivalry nobody picked is between clubs of one league.
    expect(html).toMatch(new RegExp(`squadfiles/teams.txt</span><span class="file-why">3 rows changed</span></div><pre class="file-lines"><span class="file-line upd-row-changed">  <b>teamid ${iron}</b>  <span>rivalteam`));
    // It finished last season in the league it came from, which its row said already: that cell does not change.
    expect(html).not.toContain('prevleagueid');
    expect(html).not.toContain('artificialkey');
    // A preview notes nothing in the project: no batch, no line in its log.
    const preview = previewUpdate(env, named, plan, new Set(['moved:test:iron']));
    expect(preview.updates).toBeUndefined();
    expect(preview.log).toEqual(named.log);
    expect(preview.world).toEqual(named.world);
  });

  it('counts what changes, comes and goes in each file, and folds long lists away', () => {
    const rows = rowsOf(new Set(plan.items.map((i) => i.key)));
    const html = renderToString(<RowsView result={rows} />);
    const text = visibleText(html);
    // The four names of the club that went, the four of the new one, and the two that are another now (the full name and the 15-letter one).
    expect([rows.compdata, rows.held]).toEqual([true, undefined]);
    expect(text).not.toContain('The compdata files are not compared');
    expect(text).toContain('strings_to_add.txt 2 rows changed, 4 new, 4 gone');
    expect(html).toContain(`<b>stringid TeamName_${teamOf(named, 'lotus')}</b>  <span>sourcetext<!-- --> <del>Lotus Quay</del> → <ins>Lotus Quay United</ins></span>`);
    // Clubs that are written in another order get other row keys, which is said once and not shown as a change.
    expect(text).toContain('squadfiles/leagueteamlinks.txt 12 rows changed, 1 new, 1 gone 10 rows get another row key ( artificialkey ): the clubs CompForge makes are written in another order, and a row key is the next free number.');
    expect(text).toContain('Show all 14 rows');
    expect(text).toContain('compdata/initteams.txt 4 new, 4 gone');
    // Lines of a compdata file have nothing to name them: last season's champion is the line as it is written.
    expect(html).toMatch(new RegExp(`<span class="file-line upd-row-in">\\+(?:<!-- -->)? <ins>\\d+,0,${teamOf(named, 'blue')}</ins>`));
  });

  it('says why when the rows cannot be worked out, and when no row of an export changes', () => {
    expect(visibleText(renderToString(<RowsView result={{ error: 'the tables are not read yet' }} />)).trim()).toBe('The rows could not be worked out: the tables are not read yet');
    expect(visibleText(renderToString(<RowsView result={{ files: [], compdata: true }} />)).trim()).toBe('No row of an export changes: it is noted in the project only.');
    expect(visibleText(renderToString(<RowsView result={{ files: [], compdata: false, held: 'before' }} />)))
      .toContain('The compdata files are not compared: the validator has an error in your project as it is, and compdata is only written without one. The tables and the names are below.');
    expect(visibleText(renderToString(<RowsView result={{ files: [], compdata: false, held: 'both' }} />))).toContain('the validator has an error before and after the change, and compdata');
  });
});

describe('a project with nothing an update could change', () => {
  it('says so, and still has the button', () => {
    const html = panel(EMPTY_PROJECT, readingAfter(), KEPT, { scraper: scraper(), tools });
    const text = visibleText(html);
    expect(text).toContain('Your project has no league that was imported from the world database, so there is nothing an update could change. A league is imported below, under its country.');
    expect(html).toContain('<button type="button" class="imp-btn is-primary">Check for updates</button>');
    expect(text).not.toContain('Nothing to apply');
  });
});
