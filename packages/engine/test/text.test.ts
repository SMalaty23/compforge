import { describe, expect, it } from 'vitest';
import { joinLines, splitLines } from '../src/index.ts';

/** The byte-order mark, built from its code so no invisible character sits in this file. */
const BOM = String.fromCharCode(0xfeff);

const roundTrip = (text: string): string => {
  const { lines, meta } = splitLines(text);
  return joinLines(lines, meta);
};

describe('splitLines / joinLines', () => {
  it('reads stock format: CRLF with a trailing CRLF', () => {
    const { lines, meta } = splitLines('0,0,FIFA,FIFA,-1\r\n1,1,UEFA, ,0\r\n');
    expect(lines).toEqual(['0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0']);
    expect(meta).toEqual({ eol: '\r\n', trailing: true, bom: false, mixedEol: false });
  });

  it('detects LF files and files without a trailing newline', () => {
    expect(splitLines('a\nb\n').meta).toMatchObject({ eol: '\n', trailing: true });
    expect(splitLines('a\r\nb').meta).toMatchObject({ eol: '\r\n', trailing: false });
    expect(splitLines('a\nb').lines).toEqual(['a', 'b']);
  });

  it('gives back the exact text for every uniform file', () => {
    const cases = [
      '', 'a', 'a\r\n', 'a\n', 'a\r\nb', 'a\r\nb\r\n', 'a\nb\n', 'a\n\nb\n', 'a\r\n\r\n', '\r\n', '\n', '\r\n\r\n',
      BOM, `${BOM}a\r\nb\r\n`, `${BOM}a\n`, 'a,b , c\r\n ,\r\n',
    ];
    for (const text of cases) expect(roundTrip(text), JSON.stringify(text)).toBe(text);
  });

  it('treats an empty file as zero lines, in stock format for anything added later', () => {
    const { lines, meta } = splitLines('');
    expect(lines).toEqual([]);
    expect(meta).toEqual({ eol: '\r\n', trailing: true, bom: false, mixedEol: false });
    expect(joinLines(['1'], meta)).toBe('1\r\n');
  });

  it('keeps blank lines as lines', () => {
    expect(splitLines('a\r\n\r\nb\r\n').lines).toEqual(['a', '', 'b']);
  });

  it('remembers a byte-order mark and writes it back', () => {
    expect(BOM.length).toBe(1);
    const { lines, meta } = splitLines(`${BOM}0\r\n1\r\n`);
    expect(lines).toEqual(['0', '1']);
    expect(meta.bom).toBe(true);
    expect(joinLines(lines, meta)).toBe(`${BOM}0\r\n1\r\n`);
    expect(splitLines('0\r\n1\r\n').meta.bom).toBe(false);
  });

  it('flags mixed line endings and normalises them to the more common one', () => {
    const { lines, meta } = splitLines('a\r\nb\nc\r\n');
    expect(lines).toEqual(['a', 'b', 'c']);
    expect(meta).toMatchObject({ eol: '\r\n', mixedEol: true, trailing: true });
    expect(joinLines(lines, meta)).toBe('a\r\nb\r\nc\r\n');
    expect(splitLines('a\nb\nc\r\n').meta).toMatchObject({ eol: '\n', mixedEol: true });
  });
});
