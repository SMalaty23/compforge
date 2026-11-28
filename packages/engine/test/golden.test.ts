/**
 * THE GOLDEN TEST (CLAUDE.md §0.3). Parsing the stock FC 27 files and writing them
 * back unchanged must give byte-identical files. This must pass on every commit.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILES, parse, serialize } from '../src/index.ts';
import { encodeText } from '../src/node.ts';
import { loadStock, STOCK_DIR } from './helpers.ts';

describe('golden: stock FC 27 compdata round-trips byte-identical', () => {
  const loaded = loadStock();
  const out = serialize(parse(loaded.files));

  it('has all 11 stock files', () => {
    expect(Object.keys(loaded.files).sort()).toEqual([...FILES].sort());
  });

  for (const f of FILES) {
    it(`${f}.txt`, () => {
      const original = readFileSync(path.join(STOCK_DIR, `${f}.txt`));
      const written = encodeText(out[f]!, loaded.encodings[f]!);
      expect(written.length).toBe(original.length);
      expect(written.equals(original)).toBe(true);
    });
  }

  it('a second pass gives the same text again', () => {
    expect(serialize(parse(out))).toEqual(out);
  });
});
