/**
 * Rules the app's source must keep (CLAUDE.md section 2):
 *  - the UI never imports the engine's Node-only entry or any Node module;
 *  - the UI makes no network calls: the only `fetch` is the dev-server stand-in for the
 *    Rust commands, behind `import.meta.env.DEV`;
 *  - view models and the project stay free of React, so they run anywhere the engine runs;
 *  - the Rust side writes in one place only: a new file of an export (CLAUDE.md section 0.2).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { EXPORT_DIRS } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { APP_DIR } from './helpers.ts';

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const rel = (file: string): string => path.relative(APP_DIR, file).split(path.sep).join('/');
const src = walk(path.join(APP_DIR, 'src'));
const code = src.filter((f) => /\.(ts|tsx)$/.test(f));
const read = (file: string): string => readFileSync(file, 'utf8');

/** Byte-order mark and zero-width characters, built from their codes so none sits in this file. */
const INVISIBLE = [0xfeff, 0x200b, 0x200c, 0x200d, 0x2060].map((c) => String.fromCharCode(c));
/** Combining marks: what a unicode escape turns into when a tool decodes it on the way to disk. */
const COMBINING = /\p{M}/u;

describe('app source', () => {
  it('never imports the Node-only engine entry or a Node module', () => {
    const offenders = code.filter((f) => /from\s+['"](@compforge\/engine\/node|node:[^'"]+)['"]|require\(/.test(read(f)));
    expect(offenders.map(rel)).toEqual([]);
  });

  it('makes no network calls outside the dev-only data source', () => {
    const offenders = code.filter((f) => /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/.test(read(f)));
    expect(offenders.map(rel)).toEqual(['src/workspace/source.ts']);
    expect(read(path.join(APP_DIR, 'src/workspace/source.ts'))).toMatch(/import\.meta\.env\.DEV/);
  });

  it('keeps the view models and the project free of React and of the browser', () => {
    const models = code.filter((f) => rel(f).startsWith('src/model/') || rel(f).startsWith('src/project/'));
    expect(models.length).toBeGreaterThan(9);
    expect(models.map(rel)).toEqual(expect.arrayContaining(['src/model/flow.ts', 'src/project/working.ts', 'src/project/export.ts']));
    const offenders = models.filter((f) => /from\s+['"]react|\bwindow\.|\bdocument\.|localStorage/.test(read(f)));
    expect(offenders.map(rel)).toEqual([]);
  });

  it('holds no invisible or combining characters', () => {
    const files = [...code, ...src.filter((f) => f.endsWith('.css')), ...walk(path.join(APP_DIR, 'test')), ...walk(path.join(APP_DIR, 'dev'))];
    const offenders = files.filter((f) => {
      const text = read(f);
      return INVISIBLE.some((ch) => text.includes(ch)) || COMBINING.test(text);
    });
    expect(offenders.map(rel)).toEqual([]);
  });

  it('uses no TypeScript that cannot be stripped (enum, namespace)', () => {
    const offenders = code.filter((f) => /^\s*(export\s+)?(const\s+)?enum\s|^\s*(export\s+)?namespace\s/m.test(read(f)));
    expect(offenders.map(rel)).toEqual([]);
  });

  it('names no competition, club or nation in code: names come from the language strings', () => {
    // A guard against a quick hard-coded label creeping into a screen. Comments and test data are fine.
    const banned = /['"`](Premier League|EFL Championship|Champions League|Europa League|England|Scotland|Arsenal)['"`]/;
    const offenders = code.filter((f) => banned.test(read(f)));
    expect(offenders.map(rel)).toEqual([]);
  });
});

describe('the Tauri shell', () => {
  const lib = read(path.join(APP_DIR, 'src-tauri/src/lib.rs'));
  /** What ships: everything above the Rust tests (those tidy up the folder they write into). */
  const shipped = lib.slice(0, lib.indexOf('#[cfg(test)]'));
  const conf = JSON.parse(read(path.join(APP_DIR, 'src-tauri/tauri.conf.json'))) as { app: { security: { csp: string } } };
  const capability = JSON.parse(read(path.join(APP_DIR, 'src-tauri/capabilities/default.json'))) as { permissions: string[] };

  it('writes in one place only: a new file of an export, never over one that is there', () => {
    expect(shipped.length).toBeGreaterThan(1000);
    // Nothing that replaces, removes, moves or copies a file.
    expect(shipped).not.toMatch(/fs::write|File::create|remove_file|remove_dir|rename\(|fs::copy|\.truncate\(|\.append\(|set_len|set_permissions/);
    // One file is opened for writing, and only as a new one.
    expect(shipped.match(/OpenOptions/g)).toHaveLength(1);
    expect(shipped).toMatch(/OpenOptions::new\(\)\s*\.write\(true\)\s*\.create_new\(true\)/);
    expect(shipped.match(/create_dir/g)).toHaveLength(1);
    const commands = [...shipped.matchAll(/#\[tauri::command\]\s+(?:async )?fn (\w+)/g)].map((match) => match[1]);
    expect(commands.sort()).toEqual(['list_data', 'paint_export', 'read_data_file', 'start_route', 'write_export_file']);
    expect(shipped).toMatch(/fs::read\(/);
  });

  it('runs only the kit painter on a checked export folder without overwriting files', () => {
    const paint = shipped.slice(shipped.indexOf('async fn paint_export'), shipped.indexOf('async fn write_export_file'));
    expect(paint).toContain('export_target(&exports_root()?, &reference_root(), &folder, "kits.json")?');
    expect(paint).toContain('join("../../../tools/kits/kits.py")');
    expect(paint).toContain('cmd.arg("paint").arg(target.parent().unwrap()).output()');
    expect(paint).not.toMatch(/--again|--out/);
  });

  it('never lets an export into the reference data, and takes plain names only', () => {
    expect(shipped).toMatch(/is inside the reference data, which is never written to/);
    expect(shipped).toMatch(/fn write_export_file[\s\S]+export_target\(&exports_root\(\)\?, &reference_root\(\), folder, file\)\?;\s+write_new\(&path, bytes\)\?;/);
    expect(shipped).toMatch(/fn export_target[\s\S]+is_export_folder\(folder\)[\s\S]+is_export_file\(file\)[\s\S]+starts_with\(resolved\(reference\)\)/);
  });

  it('takes a file of an export at the top of its folder or in one of the two folders it is sorted into', () => {
    // The Rust side spells the two folders out for itself. They are the engine's.
    const folders = Object.values(EXPORT_DIRS).map((dir) => `"${dir}"`).join(', ');
    expect(shipped).toContain(`const EXPORT_SUBFOLDERS: [&str; 2] = [${folders}];`);
    expect(shipped.match(/EXPORT_SUBFOLDERS/g)).toHaveLength(2);
    // One folder deep at most, and what is in it is a plain file name.
    expect(shipped).toMatch(/fn is_export_file[\s\S]+file\.split_once\('\/'\)[\s\S]+None => is_export_name\(file\),\s+Some\(\(folder, name\)\) => EXPORT_SUBFOLDERS\.contains\(&folder\) && is_export_name\(name\),/);
  });

  it('gives the webview no plugins and no way to reach the network', () => {
    expect(capability.permissions).toEqual(['core:default']);
    const connect = /connect-src ([^;]+)/.exec(conf.app.security.csp)?.[1] ?? '';
    expect(connect.split(/\s+/).sort()).toEqual(['http://ipc.localhost', 'ipc:']);
  });
});
