/**
 * A picture Samer gives the Kits screen, made ready for the kit library (src/workspace/pictures.ts).
 * A file the library takes as it is goes as it is; one of another kind is drawn by the browser and
 * saved as a PNG, which needs a browser and is tried in one (CLAUDE.md section 7). The bytes here
 * are made up: only their first bytes are a picture's.
 */
import { describe, expect, it } from 'vitest';
import { parseLibraryAdd } from '../dev/kits-data.ts';
import { fileWords, isLogoName, isSvg, libraryPicture, logoName } from '../src/workspace/pictures.ts';

const bytes = (...parts: (string | number[])[]): Uint8Array<ArrayBuffer> =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'made up');
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0], 'made up');
const WEBP = bytes('RIFF', [20, 0, 0, 0], 'WEBPVP8 ');
const SVG = bytes('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>');

describe('a picture Samer gives the Kits screen', () => {
  it('goes to the library as it is when it is of a kind the library takes for what it is to be', async () => {
    for (const kind of ['reference', 'crest', 'maker', 'sponsor'] as const) expect(await libraryPicture(new Blob([PNG]), kind)).toEqual({ bytes: PNG });
    expect(await libraryPicture(new Blob([JPEG]), 'reference')).toEqual({ bytes: JPEG });
    expect(await libraryPicture(new Blob([WEBP]), 'reference')).toEqual({ bytes: WEBP });
  });

  it('says what kind of file it was when it is saved as a PNG first', () => {
    expect(fileWords({ type: 'image/svg+xml', name: 'logo.svg' }, SVG)).toBe('an SVG drawing');
    expect(fileWords({ type: '' }, SVG)).toBe('an SVG drawing');
    expect(fileWords({ type: '', name: 'logo.SVG' }, bytes('x'))).toBe('an SVG drawing');
    expect(fileWords({ type: 'image/webp' }, WEBP)).toBe('a WebP picture');
    expect(fileWords({ type: 'image/jpeg' }, JPEG)).toBe('a JPEG picture');
    expect(fileWords({ type: 'image/avif' }, bytes([0, 0, 0, 28]))).toBe('an AVIF picture');
    expect(fileWords({ type: 'image/gif' }, bytes('GIF89a'))).toBe('a GIF picture');
    expect(fileWords({ type: '' }, bytes([1]))).toBe('a picture of another kind');
    expect(isSvg({ type: 'text/plain', name: 'notes.txt' }, bytes('an svg starts <svg>'))).toBe(false);
  });

  it('names a logo after its file, for Samer to change, as the dev server takes the name', () => {
    expect(logoName('adidas_logo.svg')).toBe('adidas logo');
    expect(logoName('Nile-Bank--2026.png')).toBe('Nile Bank 2026');
    expect(logoName('image.png')).toBe('image');
    expect(logoName('a:b*c?.webp')).toBe('a b c');
    expect(logoName('...png')).toBe('');
    const names = ['Puma', ' Nile Bank ', 'Nile Bank 2026', '', 'a/b', 'a\\b', 'x.', '..', 'x'.repeat(80), 'x'.repeat(81), 'Bank "1"'];
    expect(names.map(isLogoName)).toEqual([true, true, true, false, false, false, false, false, true, false, false]);
    // The dev server takes a name exactly when the screen does.
    for (const name of names) expect('add' in parseLibraryAdd(new URLSearchParams({ kind: 'sponsor', name })), JSON.stringify(name)).toBe(isLogoName(name));
  });
});
