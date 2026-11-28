// Checksums of the reference fixtures (stock compdata, DB exports, kit samples, prototype).
//
//   node packages/engine/scripts/fixture-manifest.mjs            print what changed, exit 1 if anything did
//   node packages/engine/scripts/fixture-manifest.mjs --update   rewrite the manifest (only after replacing fixtures on purpose)
//
// The fixtures are read-only golden files (CLAUDE.md §0.2). test/fixtures.test.ts fails
// when one of them no longer matches this manifest, so an accidental edit cannot go unnoticed.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const manifestPath = path.resolve(here, '../test/fixtures.sha256.json');

export function hashFixtures(root = path.join(repo, 'reference')) {
  const out = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir).sort()) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else out[path.relative(repo, full).split(path.sep).join('/')] = createHash('sha256').update(readFileSync(full)).digest('hex');
    }
  };
  walk(root);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const current = hashFixtures();
  if (process.argv.includes('--update')) {
    writeFileSync(manifestPath, JSON.stringify(current, null, 2) + '\n');
    console.log(`Wrote ${Object.keys(current).length} checksums to ${path.relative(repo, manifestPath)}`);
  } else {
    const saved = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const names = [...new Set([...Object.keys(saved), ...Object.keys(current)])].sort();
    const changed = names.filter((n) => saved[n] !== current[n]);
    for (const n of changed) console.log(`${!(n in saved) ? 'NEW    ' : !(n in current) ? 'MISSING' : 'CHANGED'} ${n}`);
    console.log(changed.length === 0 ? `All ${names.length} fixtures match the manifest.` : `${changed.length} fixture(s) differ from the manifest.`);
    process.exitCode = changed.length === 0 ? 0 : 1;
  }
}
