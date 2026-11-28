/**
 * The reference fixtures are read-only (CLAUDE.md §0.2). The golden test compares a
 * file with itself, so it cannot notice a fixture that was edited by accident.
 * This test can: every fixture must still match its recorded checksum.
 *
 * Replaced a fixture on purpose? Run: npm run fixtures:update -w @compforge/engine
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { hashFixtures } from '../scripts/fixture-manifest.mjs';

const manifestPath = path.join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures.sha256.json');

describe('reference fixtures are untouched', () => {
  const saved = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, string>;
  const current = hashFixtures() as Record<string, string>;

  it('no fixture was added or removed', () => {
    expect(Object.keys(current).sort()).toEqual(Object.keys(saved).sort());
  });

  it('no fixture changed', () => {
    const changed = Object.keys(saved).filter((name) => saved[name] !== current[name]);
    expect(changed).toEqual([]);
  });

  it('covers the stock compdata, the DB exports and the kit samples', () => {
    const names = Object.keys(saved);
    expect(names.filter((n) => n.startsWith('reference/stock/')).length).toBe(11);
    expect(names.filter((n) => n.startsWith('reference/db/')).length).toBe(18);
    expect(names.filter((n) => n.startsWith('reference/kits/')).length).toBe(18);
    expect(names).toContain('reference/compdata.js');
  });
});
