/**
 * Line-level text handling shared by the compdata files (CSV) and the FET DB exports (TSV).
 *
 * The golden rule (CLAUDE.md §0.3): load -> save unchanged must give back the same bytes.
 * So nothing here "cleans" a file. Line ending, trailing newline and BOM are detected
 * per file and written back exactly as found.
 */

export type Eol = '\r\n' | '\n';

export interface TextMeta {
  /** Line ending used when the file is written back. */
  eol: Eol;
  /** The file ended with a line ending. */
  trailing: boolean;
  /** The file started with a byte-order mark (kept on write). */
  bom: boolean;
  /**
   * The file mixed CRLF and LF. This is the one case that cannot be written back
   * byte-identically: every line gets `eol` (the more common ending). The validator warns.
   */
  mixedEol: boolean;
}

/** Stock FC 27 files: CRLF, trailing CRLF, no BOM (CLAUDE.md §4). Used for files that are created new. */
export const DEFAULT_TEXT_META: Readonly<TextMeta> = { eol: '\r\n', trailing: true, bom: false, mixedEol: false };

const BOM = String.fromCharCode(0xfeff);

function count(haystack: string, needle: string): number {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

export function splitLines(text: string): { lines: string[]; meta: TextMeta } {
  const bom = text.startsWith(BOM);
  const body = bom ? text.slice(1) : text;
  if (body === '') return { lines: [], meta: { ...DEFAULT_TEXT_META, bom } };

  const crlf = count(body, '\r\n');
  const lf = count(body, '\n') - crlf;
  const mixedEol = crlf > 0 && lf > 0;
  // No line break at all: nothing to preserve, so fall back to the stock ending.
  const eol: Eol = crlf === 0 && lf > 0 ? '\n' : crlf >= lf ? '\r\n' : '\n';

  const lines = mixedEol ? body.split(/\r\n|\n/) : body.split(eol);
  const trailing = body.endsWith('\n');
  if (trailing) lines.pop();
  return { lines, meta: { eol, trailing, bom, mixedEol } };
}

export function joinLines(lines: readonly string[], meta: TextMeta): string {
  return (meta.bom ? BOM : '') + lines.join(meta.eol) + (meta.trailing && lines.length > 0 ? meta.eol : '');
}
