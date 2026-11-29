import { readFileSync } from 'node:fs';
import path from 'node:path';
import { FILES, serialize } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { buildWorkspace, decodeBytes, decodeFile, encodeText } from '../src/workspace/load.ts';
import { startRoute } from '../src/workspace/source.ts';
import { STOCK_DIR, stockWorkspace } from './helpers.ts';

describe('decodeBytes', () => {
  it('reads UTF-8 and keeps a byte-order mark in the text', () => {
    expect(decodeBytes(new TextEncoder().encode('Türkiye'))).toBe('Türkiye');
    const withBom = decodeBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]));
    expect(withBom.length).toBe(2);
    expect(withBom.charCodeAt(0)).toBe(0xfeff);
  });

  it('falls back to one character per byte when the bytes are not UTF-8, so nothing is lost', () => {
    const bytes = new Uint8Array([0x41, 0xe9, 0xff, 0x80]);
    const text = decodeBytes(bytes);
    expect([...text].map((c) => c.charCodeAt(0))).toEqual([0x41, 0xe9, 0xff, 0x80]);
  });

  it('copes with a file larger than one chunk', () => {
    const bytes = new Uint8Array(100_000).fill(0xe9);
    expect(decodeBytes(bytes).length).toBe(100_000);
  });
});

describe('encodeText', () => {
  it('writes a file back the way it was read, whichever way that was', () => {
    const utf8 = new TextEncoder().encode('Türkiye\r\n');
    expect(decodeFile(utf8).encoding).toBe('utf8');
    expect([...encodeText(decodeFile(utf8).text, 'utf8')]).toEqual([...utf8]);

    const odd = new Uint8Array([0x41, 0xe9, 0xff, 0x80, 0x0d, 0x0a]);
    const read = decodeFile(odd);
    expect(read.encoding).toBe('latin1');
    expect([...encodeText(read.text, read.encoding)]).toEqual([...odd]);
  });

  it('keeps a byte-order mark that was there', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, 0x41]);
    expect([...encodeText(decodeFile(withBom).text, 'utf8')]).toEqual([...withBom]);
  });

  it('refuses to put a character into a one-byte file that has no byte for it', () => {
    expect(() => encodeText('Łódź', 'latin1')).toThrow(/cannot be written to a file that is not UTF-8/);
  });
});

describe('the stock workspace', () => {
  const ws = stockWorkspace();

  it('loads all 11 files and validates clean, as the engine does on its own', () => {
    expect(ws.missingFiles).toEqual([]);
    expect(ws.model.nodes.size).toBe(1925);
    expect(ws.counts.errors).toBe(0);
    expect(ws.counts.warnings).toBe(0);
  });

  it('loads only the database tables the screens read', () => {
    expect([...ws.db.tables.keys()].sort()).toEqual(['languagestrings1', 'languagestrings2', 'leagues', 'leagueteamlinks', 'nations', 'teams']);
    expect(ws.db.strings?.get('TrophyName_Abbr15_13')).toBe('Premier League');
  });

  it('decoding the way the app does still round-trips every stock file byte for byte', () => {
    const files: Record<string, string> = {};
    const original: Record<string, Buffer> = {};
    for (const f of FILES) {
      original[f] = readFileSync(path.join(STOCK_DIR, `${f}.txt`));
      files[f] = decodeBytes(new Uint8Array(original[f]));
    }
    const out = serialize(buildWorkspace(files, [], { source: 'test', compdataDir: '', dbDir: '' }).model);
    for (const f of FILES) expect(Buffer.from(out[f] ?? '', 'utf8').equals(original[f]!), `${f}.txt`).toBe(true);
  });

  it('reports a missing file instead of failing', () => {
    const ws2 = buildWorkspace({ compobj: '0,0,FIFA,FIFA,-1\r\n' }, [], { source: 'test', compdataDir: '', dbDir: '' });
    expect(ws2.missingFiles).toContain('settings');
    expect(ws2.counts.errors).toBeGreaterThan(0);
  });
});

describe('the start address', () => {
  it('belongs to the desktop app: anywhere else there is none', async () => {
    // The app asks Rust for COMPFORGE_START; a browser tab or a test has its own address.
    expect(await startRoute()).toBeNull();
  });
});
