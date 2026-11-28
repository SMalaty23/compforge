/**
 * Where the raw file bytes come from.
 *
 * In the app that is Tauri: two read-only Rust commands (src-tauri/src/lib.rs). The UI
 * makes no network calls (CLAUDE.md section 2). The one `fetch` below exists only in
 * development builds, where `npm run dev` in a plain browser tab asks the local Vite
 * server for the same bytes (dev/reference-data.ts). It is compiled out of the real app.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';

export type DataKind = 'compdata' | 'db';

export interface DataListing {
  compdataDir: string;
  dbDir: string;
  /** File names without `.txt`. */
  compdata: string[];
  db: string[];
}

export interface DataSource {
  /** Shown in the footer, so it is always clear where the data on screen came from. */
  label: string;
  list(): Promise<DataListing>;
  read(kind: DataKind, name: string): Promise<Uint8Array>;
}

const tauriSource: DataSource = {
  label: 'desktop app',
  list: () => invoke<DataListing>('list_data'),
  read: async (kind, name) => new Uint8Array(await invoke<ArrayBuffer>('read_data_file', { kind, name })),
};

const devServerSource: DataSource = {
  label: 'dev server',
  list: async () => {
    const res = await fetch('/__reference/list');
    if (!res.ok) throw new Error(`dev server: ${res.status} ${res.statusText}`);
    return (await res.json()) as DataListing;
  },
  read: async (kind, name) => {
    const res = await fetch(`/__reference/${kind}/${encodeURIComponent(name)}`);
    if (!res.ok) throw new Error(`dev server: ${name}.txt: ${res.status} ${res.statusText}`);
    return new Uint8Array(await res.arrayBuffer());
  },
};

/**
 * The address the desktop app was asked to open on (the `COMPFORGE_START` environment
 * variable, e.g. `#/bracket/UEFA/C223`), or null. A browser tab has its own address bar.
 */
export async function startRoute(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return (await invoke<string | null>('start_route')) ?? null;
  } catch {
    return null;
  }
}

export function currentSource(): DataSource {
  if (isTauri()) return tauriSource;
  if (import.meta.env.DEV) return devServerSource;
  throw new Error('CompForge reads its data through the desktop app. Open it with "npm run app" instead of a browser.');
}
