import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { missingClubTables, nationalTeamsMade, projectCrests, type WorldClubCrest, type WorldData } from '@compforge/engine';
import { hasClubTables, loadClubTables, loadWorkspace, type Workspace } from './workspace/load.ts';
import { currentSource, readingBlocker, startRoute } from './workspace/source.ts';
import type { CrestPicture, CrestPut, KitLibrary, KitPicture, LibraryAdd, LibraryAdded, PictureColor, PreviewKitDesign } from './workspace/kits.ts';
import { libraryPicture } from './workspace/pictures.ts';
import { NO_OFFER, NO_READING, type Decision, type ReadingAsk, type ReadingOffer, type ReadingState } from './workspace/world.ts';
import { defaultBracketPath } from './model/bracket.ts';
import { defaultCompetitionPath } from './model/competition.ts';
import { createCtx, type Ctx } from './model/context.ts';
import { crestTeams, startBatch, withAnswer, type CrestBatch, type CrestRun } from './model/crest-run.ts';
import { limitsAdded, meterOf } from './model/limits.ts';
import { simplifyOverview } from './model/simplify.ts';
import { exportDryRun } from './model/simulate.ts';
import { defaultNationKey } from './model/world.ts';
import { checkProject } from './project/check.ts';
import { restoreDeleted } from './project/delete.ts';
import { EMPTY_PROJECT, madeClubsOf, parseProjectState, withoutSimplified, type ProjectState } from './project/design.ts';
import { exportBlocker, exportDirOf, exportFileCount, kitFilesBlocker, kitsToPaint, kitsWaiting, planExport, projectFile, tableFile } from './project/export.ts';
import { copyFolder, holdsOf, readProjectFile, type CopyReason } from './project/file.ts';
import { crestOnKits, dressedTeams, NATIONAL_DESIGN, previewKey } from './project/kits.ts';
import { readingsWanted } from './project/update.ts';
import { buildWorking, type Working } from './project/working.ts';
import { builderHref, parseHash, type Route } from './router.ts';
import { BracketScreen } from './ui/Bracket.tsx';
import { BuilderScreen } from './ui/Builder.tsx';
import type { SquadsUi } from './ui/NationBuild.tsx';
import { CompetitionScreen } from './ui/Competition.tsx';
import { deletedItems, type DeletionsUi } from './ui/Delete.tsx';
import { ImportScreen, NO_WORLD, type WorldState, type WorldUi } from './ui/Import.tsx';
import { KitsScreen, NO_KIT_PICTURES, type KitsUi } from './ui/Kits.tsx';
import { NationalTeamsScreen } from './ui/NationalTeams.tsx';
import type { ProjectPhase, ProjectUi } from './ui/ProjectMenu.tsx';
import { Shell, type ExportPhase, type ExportUi, type KitsOutcome, type SimplifierUi } from './ui/Shell.tsx';
import type { ScraperUi } from './ui/Reading.tsx';
import { SimulateScreen } from './ui/Simulate.tsx';
import type { UpdatesUi, UpdateTools } from './ui/Updates.tsx';
import { WorldScreen } from './ui/World.tsx';

/** What the World and Competition tabs go back to. Remembered across launches. */
interface Memory {
  world: string | null;
  competition: string | null;
}

const MEMORY_KEY = 'compforge.selection.v1';
/** Where the project is kept between launches. */
export const PROJECT_KEY = 'compforge.project.v1';

function readMemory(): Memory {
  try {
    const raw = JSON.parse(window.localStorage.getItem(MEMORY_KEY) ?? 'null') as Partial<Memory> | null;
    return {
      world: typeof raw?.world === 'string' ? raw.world : null,
      competition: typeof raw?.competition === 'string' ? raw.competition : null,
    };
  } catch {
    return { world: null, competition: null };
  }
}

/** The project that was open last time. It is kept in the app's own storage; an export also writes it out as project.json. */
function readProject(): ProjectState {
  try {
    return parseProjectState(JSON.parse(window.localStorage.getItem(PROJECT_KEY) ?? 'null'));
  } catch {
    return EMPTY_PROJECT;
  }
}

function store(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable. The app works the same without it.
  }
}

const NOT_EXPORTING: ExportPhase = { step: 'idle' };

/** How long the Kits screen's wish for pictures waits, so a colour that is being dragged is painted where it stops. */
const PAINT_AFTER_MS = 250;
/** The most designs the kit maker is asked for at once, and the most pictures that are kept. */
const PAINT_AT_ONCE = 24;
const PICTURES_KEPT = 400;
/** The most pictures of the kit library that are kept to show. */
const LIBRARY_PICTURES_KEPT = 200;
/** How often a reading of the real world that is running is asked how far it is. */
const READING_POLL = 2000;

/** The country a new competition goes to by default: the one open in World, when it is in the compdata tree. */
function builderHome(world: string | null): string {
  return world !== null && !world.startsWith('db:') && !world.startsWith('~') && world.includes('/') ? world : 'UEFA/ENGL';
}

/** Which of the tables a club has rows in a workspace still lacks, as a sentence; null when it has them all. */
function missingSquads(ws: Workspace): string | null {
  const missing = missingClubTables(ws.db);
  return missing.length === 0 ? null : `the database folder has no ${missing.map((m) => `${m}.txt`).join(', ')}`;
}

export interface ProjectProps {
  state: ProjectState;
  working: Working;
  /** A new project state and, when given, where to go next: a design to open in the Builder, or any address (`#/world/CAF/EGYP`). */
  onChange: (next: ProjectState, open?: string | null, address?: string) => void;
  phase: ExportPhase;
  onExport: () => void;
  /** Reading the tables a club has rows in, which making a club takes. Without it a screen cannot ask for them. */
  squads?: SquadsUi;
  /** Starting the project over and opening a project file (the top bar's Project button). */
  file?: ProjectUi;
}

/**
 * One screen for a workspace and a route. No effects and no globals, so the tests can
 * render any screen straight to a string. `ws` and `ctx` are the working data: the stock
 * files plus whatever the project adds. Without `project` there is nothing added,
 * without `world` the Import screen has no world database to show, and without `kits` the
 * Kits screen has no kit maker to ask for pictures.
 */
export function Screens({ ws, ctx, route, memory, project, world: worldDb, kits, scraper }: {
  ws: Workspace; ctx: Ctx; route: Route; memory: Memory; project?: ProjectProps; world?: WorldUi; kits?: KitsUi;
  /** The scraper's readings, for the strip under the top bar. */
  scraper?: ScraperUi;
}): ReactNode {
  const world = route.screen === 'world' && route.key !== null ? route.key : (memory.world ?? defaultNationKey(ctx));
  // Competition and Bracket follow the same "current competition": opening one in either moves both.
  const opened = (route.screen === 'competition' || route.screen === 'bracket') && route.path !== null ? route.path : null;
  const competition = opened ?? memory.competition ?? defaultCompetitionPath(ctx, world);
  const bracket = route.screen === 'bracket' && route.path !== null ? route.path : defaultBracketPath(ctx, competition, world);

  const state = project?.state ?? EMPTY_PROJECT;
  const working = project?.working ?? buildWorking(ws, state);
  const builder = route.screen === 'builder' ? route.design : null;
  const painted = kitsToPaint(working);
  const waiting = kitsWaiting(working);
  const exportUi: ExportUi = {
    // A kit that is written but whose pictures are not in the kit library would have a row and no textures.
    blocked: exportBlocker(working) ?? kitFilesBlocker(working, kits?.library ?? null),
    designs: state.designs.length,
    nations: (state.nations ?? []).length,
    clubs: working.clubs.length,
    // As crests.json counts them: the national teams the project's operations make.
    nationalTeams: nationalTeamsMade(working.operations),
    simplified: working.simplified.length,
    deleted: (state.deleted ?? []).length,
    files: exportFileCount(working),
    added: working.added,
    strings: working.strings.length,
    tables: working.tables.map((t) => tableFile(t.name)),
    kits: painted.kits,
    kitClubs: painted.clubs,
    kitsGenerated: painted.manifest?.kits.filter((k) => k.generated === true).length ?? 0,
    crestClubs: projectCrests(working.operations)?.clubs.length ?? 0,
    kitsWaiting: waiting,
    // FC 27's compdata limits against what the export writes, and whether it raises any for Live Editor (Samer, 9 Dec 2026).
    limits: ((added) => working.limits.map((use) => meterOf(use, added[use.limit] ?? 0)))(limitsAdded(working.limits, working.stockLimits)),
    liveEditor: working.liveEditor !== null,
    // The dry run of what would be written: the same run the Simulate season screen opens on.
    dryRun: () => exportDryRun(ctx),
    phase: project?.phase ?? NOT_EXPORTING,
    onConfirm: project?.onExport ?? (() => {}),
  };

  let page: ReactNode;
  switch (route.screen) {
    case 'world':
      page = <WorldScreen ctx={ctx} selected={world} {...(project ? { project: { state, working, onChange: project.onChange } } : {})} />;
      break;
    case 'competition':
      page = (
        <CompetitionScreen
          ctx={ctx} path={competition} view={route.view} focus={route.focus}
          project={project ? { state, working, onChange: project.onChange } : undefined}
        />
      );
      break;
    case 'bracket':
      page = <BracketScreen ctx={ctx} path={bracket} round={route.round} run={route.run ?? null} />;
      break;
    case 'builder':
      page = <BuilderScreen ctx={ctx} state={state} working={working} openId={route.design} home={builderHome(world)} onChange={project?.onChange ?? (() => {})} />;
      break;
    case 'import':
      page = (
        <ImportScreen
          ctx={ctx} world={worldDb ?? NO_WORLD} country={route.country} competition={route.competition}
          {...(project ? { project: { state, working, onChange: project.onChange, ...(project.squads ? { squads: project.squads } : {}) } } : {})}
        />
      );
      break;
    case 'kits':
      page = <KitsScreen ctx={ctx} team={route.team} kits={kits ?? NO_KIT_PICTURES} {...(project ? { project: { state, working, onChange: project.onChange } } : {})} />;
      break;
    case 'national':
      page = (
        <NationalTeamsScreen
          ctx={ctx} world={worldDb ?? NO_WORLD} group={route.group} nation={route.nation}
          {...(project ? { project: { state, working, onChange: project.onChange, ...(project.squads ? { squads: project.squads } : {}) } } : {})}
        />
      );
      break;
    default:
      page = <SimulateScreen ctx={ctx} route={route} world={world} />;
  }
  const nav = {
    world, competition, bracket, builder, kits: route.screen === 'kits' ? route.team : null,
    ...(route.screen === 'national' ? { national: { group: route.group, nation: route.nation } } : {}),
  };
  // The simplifier's list in the validator's panel: made when the panel is opened, and a simplification can be taken off from it.
  const simplifier: SimplifierUi = {
    overview: () => simplifyOverview(ctx, working.simplified),
    onUndo: project ? (path) => project.onChange(withoutSimplified(state, path, new Date().toISOString())) : undefined,
  };
  // The stock competitions the project deletes, listed in the validator's panel, each with Undo (Samer, 9 Dec 2026).
  const deletions: DeletionsUi = {
    items: deletedItems(state, working),
    onUndo: project ? (path) => project.onChange(restoreDeleted(ctx, state, path, new Date().toISOString())) : undefined,
  };
  return <Shell ws={ws} screen={route.screen} nav={nav} exportUi={exportUi} simplifier={simplifier} deletions={deletions} projectUi={project?.file} scraper={scraper}>{page}</Shell>;
}

type Load = { state: 'loading'; step: string } | { state: 'ready'; ws: Workspace } | { state: 'failed'; message: string };

export function App(): ReactNode {
  const [load, setLoad] = useState<Load>({ state: 'loading', step: 'Starting' });
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [memory, setMemory] = useState<Memory>(readMemory);
  const [project, setProject] = useState<ProjectState>(readProject);
  const [phase, setPhase] = useState<ExportPhase>(NOT_EXPORTING);
  const [worldDb, setWorldDb] = useState<WorldState>({ step: 'idle' });
  const [deciding, setDeciding] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);
  const [squads, setSquads] = useState<{ step: SquadsUi['step']; message: string | null }>({ step: 'idle', message: null });
  /** The squad tables are read once: true from the moment they are asked for. */
  const squadsAsked = useRef(false);

  const onChange = useCallback((next: ProjectState, open?: string | null, address?: string): void => {
    setProject(next);
    store(PROJECT_KEY, next);
    setPhase(NOT_EXPORTING);
    if (address !== undefined) window.location.hash = address;
    else if (open !== undefined) window.location.hash = builderHref(open);
  }, []);
  /** The project as it is now, for work that ends a while after it was started (the crests of every team). */
  const projectNow = useRef(project);
  projectNow.current = project;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const source = currentSource();
        let ws = await loadWorkspace(source, (step) => {
          if (!cancelled) setLoad({ state: 'loading', step });
        });
        // A project that makes clubs or national teams needs the squad tables before it can be built at all (CLAUDE.md section 4B).
        const saved = readProject();
        if (!cancelled && (madeClubsOf(saved).length > 0 || (saved.nationalTeams ?? []).length > 0)) {
          setLoad({ state: 'loading', step: 'Reading the squads' });
          squadsAsked.current = true;
          ws = await loadClubTables(source, ws);
          const missing = missingSquads(ws);
          // A folder that does not have them all: the clubs say so one by one, and they can be asked for again.
          if (missing !== null) squadsAsked.current = false;
          if (!cancelled) setSquads(missing === null ? { step: 'ready', message: null } : { step: 'failed', message: missing });
        }
        if (!cancelled) setLoad({ state: 'ready', ws });
      } catch (e) {
        if (!cancelled) setLoad({ state: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // The tables a club has rows in (squads, players, kits, tactics: about 12 MB) are read when a club is to be made, once.
  const loaded = useRef<Workspace | null>(null);
  loaded.current = load.state === 'ready' ? load.ws : null;
  const loadSquads = useCallback((): void => {
    const ws = loaded.current;
    if (ws === null || squadsAsked.current) return;
    if (hasClubTables(ws)) {
      setSquads({ step: 'ready', message: null });
      return;
    }
    squadsAsked.current = true;
    setSquads({ step: 'loading', message: null });
    void (async () => {
      try {
        const next = await loadClubTables(currentSource(), ws);
        const missing = missingSquads(next);
        // Nothing is gained by a workspace that still lacks one: it stays as it is, and the screen says which.
        if (missing !== null) throw new Error(missing);
        setLoad({ state: 'ready', ws: next });
        setSquads({ step: 'ready', message: null });
      } catch (e) {
        // It can be asked for again.
        squadsAsked.current = false;
        setSquads({ step: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, []);
  const squadsUi = useMemo<SquadsUi>(() => ({ ...squads, onLoad: loadSquads }), [squads, loadSquads]);

  // Started with an address to open on, and none in the address bar yet: go there.
  useEffect(() => {
    if (window.location.hash !== '' && window.location.hash !== '#') return undefined;
    let cancelled = false;
    void startRoute().then((address) => {
      if (!cancelled && address !== null) window.location.hash = address;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onHash = (): void => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Remember the last nation and competition that were opened.
  useEffect(() => {
    setMemory((prev) => {
      let next = prev;
      if (route.screen === 'world' && route.key !== null && route.key !== prev.world) next = { ...next, world: route.key };
      if ((route.screen === 'competition' || route.screen === 'bracket') && route.path !== null && route.path !== prev.competition) next = { ...next, competition: route.path };
      if (next !== prev) store(MEMORY_KEY, next);
      return next;
    });
  }, [route]);

  // The earlier readings a project is set against (SMART.md section 3), by snapshot id. They carry what is known about
  // their clubs today, so they are forgotten whenever the file is read again or a club is decided.
  const [readings, setReadings] = useState<ReadonlyMap<string, WorldData | { error: string }>>(() => new Map());
  const readingsAsked = useRef(new Set<string>());
  const readingsRound = useRef(0);
  const forgetReadings = useCallback((): void => {
    readingsRound.current += 1;
    readingsAsked.current = new Set();
    setReadings(new Map());
  }, []);

  const readWorld = useCallback((): void => {
    setWorldDb({ step: 'loading' });
    setDecideError(null);
    forgetReadings();
    void (async () => {
      try {
        setWorldDb({ step: 'done', load: await currentSource().world() });
      } catch (e) {
        setWorldDb({ step: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, [forgetReadings]);

  // The scraper's readings (Samer, 9 Dec 2026: the scraper is a part of CompForge, on buttons; 6 Dec 2026: "Only on a
  // button"). The data source starts one and says how far it is; the app asks again every two seconds while it runs,
  // on whatever screen is open, and the screens read the world database again when it ends.
  const [reading, setReading] = useState<ReadingState>(NO_READING);
  const [readingError, setReadingError] = useState<string | null>(null);
  const [offer, setOffer] = useState<ReadingOffer>(NO_OFFER);
  const readOffer = useCallback((): void => {
    void currentSource().readingOffer().then(setOffer, () => {});
  }, []);

  // A reading that was started before the page was opened again is followed from where it is.
  useEffect(() => {
    void currentSource().readingState().then(setReading, () => {});
  }, []);

  // The world database is read when the Import or the National teams screen is first opened, not when the app starts.
  const worldAsked = useRef(false);
  useEffect(() => {
    if ((route.screen !== 'import' && route.screen !== 'national' && route.screen !== 'kits') || worldAsked.current) return;
    worldAsked.current = true;
    if (route.screen !== 'kits') readWorld();
    readOffer();
  }, [route.screen, readWorld, readOffer]);

  const startReading = useCallback((ask: ReadingAsk): void => {
    setReadingError(null);
    void currentSource().startReading(ask, window.location.hash).then(setReading, (e: unknown) => setReadingError(e instanceof Error ? e.message : String(e)));
  }, []);
  const stopReading = useCallback((): void => {
    void currentSource().stopReading().then(setReading, (e: unknown) => setReadingError(e instanceof Error ? e.message : String(e)));
  }, []);
  const loadBundle = useCallback((file: File): void => {
    setReadingError(null);
    void (async () => {
      try {
        setReading(await currentSource().loadBundle(file.name, new Uint8Array(await file.arrayBuffer())));
      } catch (e) {
        setReadingError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const onDecide = useCallback((clubId: string, decision: Decision): void => {
    setDeciding(clubId);
    setDecideError(null);
    void (async () => {
      try {
        const load = await currentSource().decideClub(clubId, decision);
        forgetReadings();
        setWorldDb({ step: 'done', load });
      } catch (e) {
        setDecideError(e instanceof Error ? e.message : String(e));
      } finally {
        setDeciding(null);
      }
    })();
  }, [forgetReadings]);

  // The kit library (KITS.md): what is in it, read when a project makes clubs, and again when asked. A folder is
  // made in it for every made club that has none, so that Samer knows where its pictures go.
  const [kitLibrary, setKitLibrary] = useState<KitLibrary | null>(null);
  const [kitLibraryError, setKitLibraryError] = useState<string | null>(null);
  // The national teams the project makes have folders of their own too: their kits are made like a club's (Samer, 9 Dec 2026).
  const madeForLibrary = useMemo(
    () => [...madeClubsOf(project).map((c) => ({ team: c.spec.teamId, name: c.names.full })), ...(project.nationalTeams ?? []).map((t) => ({ team: t.spec.teamId, name: t.names.full }))],
    [project],
  );
  const madeKey = madeForLibrary.map((c) => c.team).join(',');
  const libraryClubs = useRef(madeForLibrary);
  libraryClubs.current = madeForLibrary;
  const reloadLibrary = useCallback(async (): Promise<void> => {
    try {
      setKitLibrary(await currentSource().kitLibrary(libraryClubs.current));
      setKitLibraryError(null);
    } catch (e) {
      setKitLibraryError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  const readLibrary = useCallback((): void => {
    void reloadLibrary();
  }, [reloadLibrary]);
  useEffect(() => {
    if (madeKey !== '') readLibrary();
  }, [madeKey, readLibrary]);

  // The crests the scraper read from the clubs' Wikipedia pages (KITS.md): read when the Kits screen is first opened, and
  // again with the library. One goes into the library only on Samer's click ("Use it as its crest").
  const [crests, setCrests] = useState<ReadonlyMap<string, WorldClubCrest> | null>(null);
  const [crestsError, setCrestsError] = useState<string | null>(null);
  const [crestPictures, setCrestPictures] = useState<ReadonlyMap<string, CrestPicture | { error: string }>>(() => new Map());
  const crestsAsked = useRef(false);
  const crestAsked = useRef(new Set<string>());
  const readCrests = useCallback((): void => {
    void currentSource().crests().then((load) => {
      // The pictures are asked for again: a crest can be another picture now, and a crest.png can have been dropped in by hand.
      crestAsked.current = new Set();
      setCrestPictures(new Map());
      setCrests(new Map(load.state === 'ready' ? load.clubs.map((c) => [c.club, c]) : []));
      setCrestsError(load.state === 'ready' ? null : load.message);
    }, (e: unknown) => setCrestsError(e instanceof Error ? e.message : String(e)));
  }, []);
  useEffect(() => {
    if (route.screen !== 'kits' || crestsAsked.current) return;
    crestsAsked.current = true;
    readCrests();
  }, [route.screen, readCrests]);
  const wantCrest = useCallback((club: string, team: number): void => {
    if (crestAsked.current.has(club)) return;
    crestAsked.current.add(club);
    void currentSource().crestPicture(club, team).then(
      (picture) => setCrestPictures((prev) => new Map(prev).set(club, picture)),
      (e: unknown) => setCrestPictures((prev) => new Map(prev).set(club, { error: e instanceof Error ? e.message : String(e) })),
    );
  }, []);
  const putCrest = useCallback(async (club: string, team: number, name: string, replace: boolean): Promise<void> => {
    const used = await currentSource().useCrest(club, team, name, replace);
    setCrests((prev) => {
      const entry = prev?.get(club);
      return entry === undefined ? prev : new Map(prev).set(club, { ...entry, crest: used.crest });
    });
    setCrestPictures((prev) => {
      const was = prev.get(club);
      return was === undefined || 'error' in was ? prev : new Map(prev).set(club, { ...was, library: 'same' });
    });
    // The folder has its crest.png now: the screen lists it, and a kit can name it.
    readLibrary();
  }, [readLibrary]);
  const lookAgain = useCallback((): void => {
    readLibrary();
    readCrests();
  }, [readLibrary, readCrests]);

  // Every team's crest from Wikipedia in one go (Samer, 10 Dec 2026: "a button that uses every team['s] crest.png
  // available ... instead of me having to click"): his click on "Use it as its crest", team after team. Then the
  // library and the crests are read again, and every kit that names no crest takes its team's crest.png ("Yes, those
  // kits too"). It goes on when the Kits screen is left; one runs at a time.
  const [crestRun, setCrestRun] = useState<CrestRun | null>(null);
  const crestRunNow = useRef<CrestRun | null>(null);
  crestRunNow.current = crestRun;
  const crestRunning = useRef(false);
  const runCrests = useCallback((batch: CrestBatch): void => {
    if (crestRunning.current || crests === null) return;
    crestRunning.current = true;
    const teams = crestTeams(dressedTeams(projectNow.current), crests, (team) => team.design === NATIONAL_DESIGN);
    let run = startBatch(crestRunNow.current, batch, teams, new Date());
    setCrestRun(run);
    void (async () => {
      const source = currentSource();
      try {
        for (const team of run.teams.filter((t) => t.outcome === 'waiting')) {
          run = { ...run, current: team.name };
          setCrestRun(run);
          let put: CrestPut | { failed: string };
          try {
            put = await source.putCrest(team.source, team.teamId, team.name, team.allow);
          } catch (e) {
            put = { failed: e instanceof Error ? e.message : String(e) };
          }
          run = withAnswer(run, team.teamId, put);
          setCrestRun(run);
        }
        let kits: CrestRun['kits'] = null;
        let error: string | null = null;
        try {
          const library = await source.kitLibrary(libraryClubs.current);
          setKitLibrary(library);
          setKitLibraryError(null);
          const pass = crestOnKits(projectNow.current, library);
          if (pass.state !== projectNow.current) onChange(pass.state);
          kits = { kits: pass.kits, teams: pass.teams };
        } catch (e) {
          error = `The kit library could not be read again, so no kit was given its crest: ${e instanceof Error ? e.message : String(e)}`;
        }
        // What is marked as his, and how each folder stands against its crest, has changed.
        readCrests();
        run = { ...run, step: 'done', current: null, kits, error, ended: new Date().toISOString() };
        setCrestRun(run);
      } finally {
        crestRunning.current = false;
      }
    })();
  }, [crests, onChange, readCrests]);
  const crestRunAway = useCallback((): void => {
    if (!crestRunning.current) setCrestRun(null);
  }, []);

  // While a reading runs it is asked how far it is. When it ends, what it read is in the world database: every screen
  // that has read the file reads it again (the earlier readings with it), and so does the Kits screen its crests.
  useEffect(() => {
    if (reading.step !== 'running') return undefined;
    const timer = window.setTimeout(() => {
      void currentSource().readingState().then((next) => {
        setReading(next);
        if (next.step === 'running') return;
        if (worldAsked.current) readWorld();
        if (crestsAsked.current) readCrests();
        readOffer();
      }, (e: unknown) => {
        setReading(NO_READING);
        setReadingError(`The reading could not be followed (${e instanceof Error ? e.message : String(e)}). It may still be running: "Read it again" shows what the world database holds.`);
      });
    }, READING_POLL);
    return () => window.clearTimeout(timer);
  }, [reading, readWorld, readCrests, readOffer]);

  const scraperUi = useMemo<ScraperUi>(() => {
    const cannot = readingBlocker();
    return {
      state: reading, offer, cannot, error: readingError,
      onStart: cannot === null ? startReading : null, onStop: cannot === null ? stopReading : null, onLoad: cannot === null ? loadBundle : null,
    };
  }, [reading, offer, readingError, startReading, stopReading, loadBundle]);
  // Samer's pick on the Kits screen: a picture into the library. It is in the library as read again when this is done,
  // so the screen shows it and a kit can name it at once.
  const addPicture = useCallback(async (add: LibraryAdd, file: Blob, replace: string | null): Promise<LibraryAdded> => {
    const ready = await libraryPicture(file, add.kind);
    let added: LibraryAdded;
    try {
      added = await currentSource().addKitPicture(add, replace, ready.bytes);
    } catch (e) {
      // Another picture is where it would go: the screen shows it, and the second click is offered.
      if ((e as { status?: number }).status === 409) await reloadLibrary();
      throw e;
    }
    await reloadLibrary();
    // A crest.png that came this way stands otherwise against the crest from Wikipedia now.
    if (add.kind === 'crest') readCrests();
    return ready.converted !== undefined ? { ...added, converted: ready.converted } : added;
  }, [reloadLibrary, readCrests]);

  // Pictures of the library to show, and the colours read from pictures of real kits, each asked for once.
  const [libraryFiles, setLibraryFiles] = useState<ReadonlyMap<string, string>>(() => new Map());
  const filesAsked = useRef(new Set<string>());
  const libraryStamp = useRef(new Map<string, number>());
  const wantFiles = useCallback((places: readonly string[]): void => {
    for (const place of places) {
      const at = kitLibrary?.clubs.flatMap((c) => c.files).find((f) => f.place === place)?.at ?? 0;
      // A picture that changed on disk is read again.
      if (filesAsked.current.has(place) && libraryStamp.current.get(place) === at) continue;
      filesAsked.current.add(place);
      libraryStamp.current.set(place, at);
      void currentSource().kitLibraryPicture(place).then((address) => {
        setLibraryFiles((prev) => {
          const next = new Map(prev);
          next.delete(place);
          next.set(place, address);
          for (const key of next.keys()) {
            if (next.size <= LIBRARY_PICTURES_KEPT) break;
            next.delete(key);
            filesAsked.current.delete(key);
          }
          return next;
        });
      }, () => filesAsked.current.delete(place));
    }
  }, [kitLibrary]);
  const [pictureColors, setPictureColors] = useState<ReadonlyMap<string, readonly PictureColor[] | { error: string }>>(() => new Map());
  const colorsAsked = useRef(new Map<string, number>());
  const wantColors = useCallback((places: readonly string[]): void => {
    for (const place of places) {
      const at = kitLibrary?.clubs.flatMap((c) => c.files).find((f) => f.place === place)?.at ?? 0;
      if (colorsAsked.current.get(place) === at) continue;
      colorsAsked.current.set(place, at);
      void currentSource().kitColors(place).then(
        (colors) => setPictureColors((prev) => new Map(prev).set(place, colors)),
        (e: unknown) => setPictureColors((prev) => new Map(prev).set(place, { error: e instanceof Error ? e.message : String(e) })),
      );
    }
  }, [kitLibrary]);

  // The kit maker's pictures (CLAUDE.md section 10). The Kits screen says which kits are on screen; the ones with no
  // picture yet are painted a moment later, a few at a time, and kept for as long as the app is open.
  const [kitPictures, setKitPictures] = useState<ReadonlyMap<string, KitPicture>>(() => new Map());
  const [kitError, setKitError] = useState<string | null>(null);
  const kitsWanted = useRef(new Map<string, PreviewKitDesign>());
  const kitsAsked = useRef(new Set<string>());
  const kitsTimer = useRef<number | null>(null);
  const kitsBusy = useRef(false);
  const paintWanted = useCallback((): void => {
    kitsTimer.current = null;
    if (kitsBusy.current || kitsWanted.current.size === 0) return;
    const batch = [...kitsWanted.current.entries()].slice(0, PAINT_AT_ONCE);
    for (const [key] of batch) {
      kitsWanted.current.delete(key);
      kitsAsked.current.add(key);
    }
    kitsBusy.current = true;
    void (async () => {
      try {
        const pictures = await currentSource().previewKits(batch.map(([, design]) => design));
        setKitPictures((prev) => {
          const next = new Map(prev);
          batch.forEach(([key], i) => {
            const picture = pictures[i];
            if (picture) next.set(key, picture);
          });
          // The oldest go first: a Map keeps the order its keys were put in.
          for (const key of next.keys()) {
            if (next.size <= PICTURES_KEPT) break;
            next.delete(key);
            kitsAsked.current.delete(key);
          }
          return next;
        });
        setKitError(null);
      } catch (e) {
        // They can be asked for again.
        for (const [key] of batch) kitsAsked.current.delete(key);
        kitsWanted.current.clear();
        setKitError(e instanceof Error ? e.message : String(e));
      } finally {
        kitsBusy.current = false;
        // What was wished for while the kit maker was painting.
        if (kitsWanted.current.size > 0 && kitsTimer.current === null) kitsTimer.current = window.setTimeout(paintWanted, PAINT_AFTER_MS);
      }
    })();
  }, []);
  const wantKits = useCallback((designs: readonly PreviewKitDesign[]): void => {
    // Only what is on screen now is worth painting: a wish from a moment ago that nobody is looking at any more is dropped.
    kitsWanted.current.clear();
    for (const design of designs) {
      const key = previewKey(design, kitLibrary);
      if (!kitsAsked.current.has(key)) kitsWanted.current.set(key, design);
    }
    if (kitsWanted.current.size === 0) return;
    if (kitsTimer.current !== null) window.clearTimeout(kitsTimer.current);
    kitsTimer.current = window.setTimeout(paintWanted, PAINT_AFTER_MS);
  }, [paintWanted, kitLibrary]);
  const kitsUi = useMemo<KitsUi>(() => ({
    pictures: kitPictures, error: kitError, onWant: wantKits,
    library: kitLibrary, libraryError: kitLibraryError, onLibrary: lookAgain,
    files: libraryFiles, onWantFiles: wantFiles,
    colors: pictureColors, onWantColors: wantColors,
    crests, crestsError, crestPictures, onWantCrest: wantCrest, onUseCrest: putCrest, onAddPicture: addPicture, scraper: scraperUi,
    crestRun, onRunCrests: runCrests, onCrestRunAway: crestRunAway,
  }), [
    kitPictures, kitError, wantKits, kitLibrary, kitLibraryError, lookAgain, libraryFiles, wantFiles, pictureColors, wantColors, crests, crestsError, crestPictures, wantCrest, putCrest,
    addPicture, scraperUi, crestRun, runCrests, crestRunAway,
  ]);

  // A new place starts at the top. Picking a round, an object on the board or a league of a country is not a new place.
  const place = route.screen === 'world' ? `world:${route.key}`
    : route.screen === 'competition' || route.screen === 'bracket' ? `${route.screen}:${route.path}`
      : route.screen === 'import' ? `import:${route.country}`
        : route.screen === 'kits' ? `kits:${route.team}` : route.screen;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [place]);

  const base = load.state === 'ready' ? load.ws : null;
  // Typing in the Builder stays quick: the fields follow `project` at once, the rebuild follows a moment later.
  const settled = useDeferredValue(project);
  const working = useMemo(() => (base ? buildWorking(base, settled) : null), [base, settled]);
  const ws = useMemo<Workspace | null>(
    () => (base && working ? { ...base, model: working.model, issues: working.issues, counts: working.counts } : null),
    [base, working],
  );
  // The screens read the database with the project's leagues written in, as an export would hand it to FET.
  const ctx = useMemo(() => (base && working ? createCtx(working.model, working.db, working.nameOverrides, working.groups) : null), [base, working]);

  // The earlier readings the project on screen needs are asked for one by one, each once.
  const snapshots = worldDb.step === 'done' && worldDb.load.state === 'ready' ? worldDb.load.snapshots ?? null : null;
  useEffect(() => {
    if (route.screen !== 'import' || snapshots === null) return;
    const round = readingsRound.current;
    for (const id of readingsWanted(project, snapshots, readings)) {
      if (readings.has(id) || readingsAsked.current.has(id)) continue;
      readingsAsked.current.add(id);
      const keep = (reading: WorldData | { error: string }): void => {
        if (round === readingsRound.current) setReadings((had) => new Map(had).set(id, reading));
      };
      void currentSource().snapshot(id).then(keep, (e: unknown) => keep({ error: e instanceof Error ? e.message : String(e) }));
    }
  }, [route.screen, project, snapshots, readings]);

  // What the update list needs worked out for a project that is not on screen: one a change would make.
  const updateTools = useMemo<UpdateTools | null>(
    () => (base ? { build: (state) => buildWorking(base, state), check: (state) => checkProject(base, state).check } : null),
    [base],
  );
  const updatesUi = useMemo<UpdatesUi>(() => ({ scraper: scraperUi, readings, tools: updateTools }), [scraperUi, readings, updateTools]);
  const worldUi = useMemo<WorldUi>(
    () => ({ state: worldDb, busy: deciding, error: decideError, onReload: readWorld, onDecide, updates: updatesUi, scraper: scraperUi }),
    [worldDb, deciding, decideError, readWorld, onDecide, updatesUi, scraperUi],
  );

  // A project that came to make clubs some other way (a project file that was opened) reads the squads too.
  const makesClubs = useMemo(() => madeClubsOf(project).length > 0 || (project.nationalTeams ?? []).length > 0, [project]);
  useEffect(() => {
    if (base && makesClubs && !hasClubTables(base)) loadSquads();
  }, [base, makesClubs, loadSquads]);

  const onExport = useCallback((): void => {
    if (!base || !working) return;
    const check = planExport(base, settled, working, new Date());
    if (!check.ok) {
      setPhase({ step: 'failed', message: check.reason });
      return;
    }
    setPhase({ step: 'writing' });
    void (async () => {
      try {
        const source = currentSource();
        let dir = '';
        // One file after the other, so a failure says which file it stopped at.
        for (const file of check.plan.files) {
          const written = await source.write(check.plan.folder, file.name, file.bytes);
          dir = exportDirOf(written, file.name);
        }
        const files = check.plan.files.length;
        if (check.plan.kits === 0 && check.plan.crests === 0) {
          setPhase({ step: 'done', dir, files });
          return;
        }
        // The kits the export lists are painted last, and the made clubs' crests written. The files are written either
        // way: what could not be made is said so, with the command that makes it later.
        setPhase({ step: 'painting', dir, files, kits: check.plan.kits, crests: check.plan.crests });
        let kits: KitsOutcome;
        try {
          kits = { painted: true, report: await source.paintKits(check.plan.folder) };
        } catch (e) {
          kits = { painted: false, why: e instanceof Error ? e.message : String(e) };
        }
        setPhase({ step: 'done', dir, files, kits, painted: { kits: check.plan.kits, crests: check.plan.crests } });
      } catch (e) {
        setPhase({ step: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, [base, settled, working]);

  // Starting the project over, and opening a project file (Samer, 9 Dec 2026: "Start project over"). The project that is
  // put aside is saved first, as an export's project.json in a folder of its own: when that cannot be written, nothing changes.
  const [projectPhase, setProjectPhase] = useState<ProjectPhase>({ step: 'idle' });
  const keepCopy = useCallback(async (why: CopyReason): Promise<string | null> => {
    if (!base || !working || holdsOf(settled) === null) return null;
    const file = projectFile(base, settled, working);
    return currentSource().write(copyFolder(new Date(), why), file.name, file.bytes);
  }, [base, settled, working]);
  /** Put the project aside, then put `next` in its place: what the World and Competition tabs remembered goes with it. */
  const replaceProject = useCallback((why: CopyReason, next: ProjectState, done: string): void => {
    setProjectPhase({ step: 'saving' });
    void (async () => {
      let copy: string | null;
      try {
        copy = await keepCopy(why);
      } catch (e) {
        setProjectPhase({ step: 'failed', text: `Nothing changed: the project could not be saved first (${e instanceof Error ? e.message : String(e)}).` });
        return;
      }
      const none: Memory = { world: null, competition: null };
      setMemory(none);
      store(MEMORY_KEY, none);
      onChange(next, undefined, builderHref(null));
      setProjectPhase({ step: 'done', text: done, copy });
    })();
  }, [keepCopy, onChange]);
  const projectUi = useMemo<ProjectUi>(() => ({
    holds: holdsOf(project),
    phase: projectPhase,
    onStartOver: () => replaceProject('start-over', EMPTY_PROJECT, 'Started over: the project is empty, back to stock FC 27.'),
    onPick: (name, text) => {
      const read = text === null ? { ok: false as const, why: 'it could not be read' } : readProjectFile(text);
      setProjectPhase(read.ok
        ? { step: 'picked', name, holds: holdsOf(read.state), dropped: read.dropped, state: read.state }
        : { step: 'failed', text: `${name} was not opened: ${read.why}.` });
    },
    onOpen: () => {
      if (projectPhase.step !== 'picked') return;
      const { name, holds, state } = projectPhase;
      replaceProject('opening', state, `Opened ${name}: ${holds === null ? 'it adds nothing to the stock data' : `your ${holds}`}.`);
    },
    onLeave: () => setProjectPhase({ step: 'idle' }),
  }), [project, projectPhase, replaceProject]);

  if (load.state === 'failed') {
    return (
      <div className="boot">
        <div className="boot-card">
          <div className="logo">Comp<span>Forge</span></div>
          <h1>The data could not be loaded</h1>
          <p className="boot-error">{load.message}</p>
          <p className="muted">CompForge reads the 11 compdata files from reference/stock and the database tables from reference/db. Nothing was changed on disk.</p>
        </div>
      </div>
    );
  }
  if (!ws || !ctx || !working) {
    return (
      <div className="boot" role="status" aria-live="polite">
        <div className="boot-card">
          <div className="logo">Comp<span>Forge</span></div>
          <p className="boot-step">{load.state === 'loading' ? load.step : 'Starting'}...</p>
        </div>
      </div>
    );
  }
  return (
    <Screens
      ws={ws} ctx={ctx} route={route} memory={memory} project={{ state: project, working, onChange, phase, onExport, squads: squadsUi, file: projectUi }} world={worldUi} kits={kitsUi}
      scraper={scraperUi}
    />
  );
}
