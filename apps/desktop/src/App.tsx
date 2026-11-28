import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadWorkspace, type Workspace } from './workspace/load.ts';
import { currentSource, startRoute } from './workspace/source.ts';
import { defaultBracketPath } from './model/bracket.ts';
import { defaultCompetitionPath } from './model/competition.ts';
import { createCtx, type Ctx } from './model/context.ts';
import { defaultNationKey } from './model/world.ts';
import { parseHash, type Route } from './router.ts';
import { BracketScreen } from './ui/Bracket.tsx';
import { CompetitionScreen } from './ui/Competition.tsx';
import { Placeholder } from './ui/Placeholder.tsx';
import { Shell } from './ui/Shell.tsx';
import { WorldScreen } from './ui/World.tsx';

/** What the World and Competition tabs go back to. Remembered across launches. */
interface Memory {
  world: string | null;
  competition: string | null;
}

const MEMORY_KEY = 'compforge.selection.v1';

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

function writeMemory(memory: Memory): void {
  try {
    window.localStorage.setItem(MEMORY_KEY, JSON.stringify(memory));
  } catch {
    // Storage can be unavailable. The app works the same without it.
  }
}

/**
 * One screen for a workspace and a route. No effects and no globals, so the tests can
 * render any screen straight to a string.
 */
export function Screens({ ws, ctx, route, memory }: { ws: Workspace; ctx: Ctx; route: Route; memory: Memory }): ReactNode {
  const world = route.screen === 'world' && route.key !== null ? route.key : (memory.world ?? defaultNationKey(ctx));
  // Competition and Bracket follow the same "current competition": opening one in either moves both.
  const opened = (route.screen === 'competition' || route.screen === 'bracket') && route.path !== null ? route.path : null;
  const competition = opened ?? memory.competition ?? defaultCompetitionPath(ctx, world);
  const bracket = route.screen === 'bracket' && route.path !== null ? route.path : defaultBracketPath(ctx, competition, world);

  let page: ReactNode;
  switch (route.screen) {
    case 'world':
      page = <WorldScreen ctx={ctx} selected={world} />;
      break;
    case 'competition':
      page = <CompetitionScreen ctx={ctx} path={competition} view={route.view} focus={route.focus} />;
      break;
    case 'bracket':
      page = <BracketScreen ctx={ctx} path={bracket} round={route.round} />;
      break;
    default:
      page = <Placeholder screen={route.screen} />;
  }
  return <Shell ws={ws} screen={route.screen} nav={{ world, competition, bracket }}>{page}</Shell>;
}

type Load = { state: 'loading'; step: string } | { state: 'ready'; ws: Workspace } | { state: 'failed'; message: string };

export function App(): ReactNode {
  const [load, setLoad] = useState<Load>({ state: 'loading', step: 'Starting' });
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [memory, setMemory] = useState<Memory>(readMemory);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const ws = await loadWorkspace(currentSource(), (step) => {
          if (!cancelled) setLoad({ state: 'loading', step });
        });
        if (!cancelled) setLoad({ state: 'ready', ws });
      } catch (e) {
        if (!cancelled) setLoad({ state: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
      if (next !== prev) writeMemory(next);
      return next;
    });
  }, [route]);

  // A new place starts at the top. Picking a round or an object on the board is not a new place.
  const place = route.screen === 'world' ? `world:${route.key}` : route.screen === 'competition' || route.screen === 'bracket' ? `${route.screen}:${route.path}` : route.screen;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [place]);

  const ws = load.state === 'ready' ? load.ws : null;
  const ctx = useMemo(() => (ws ? createCtx(ws.model, ws.db) : null), [ws]);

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
  if (!ws || !ctx) {
    return (
      <div className="boot" role="status" aria-live="polite">
        <div className="boot-card">
          <div className="logo">Comp<span>Forge</span></div>
          <p className="boot-step">{load.state === 'loading' ? load.step : 'Starting'}...</p>
        </div>
      </div>
    );
  }
  return <Screens ws={ws} ctx={ctx} route={route} memory={memory} />;
}
