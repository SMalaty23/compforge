const INT_RE = /^-?\d+$/;

/**
 * Strict integer parse for id-like cells. Only a plain decimal integer counts;
 * anything else (blank, padded with spaces, "1e3", "0x10") is NaN, so a damaged
 * cell is reported by the validator instead of being read as some other id.
 */
export function toInt(cell: string | undefined): number {
  return cell !== undefined && INT_RE.test(cell) ? Number(cell) : NaN;
}

/** Group rows by the integer in one column. Rows whose cell is not an integer are skipped. */
export function groupByInt<R extends readonly string[]>(rows: readonly R[], col: number): Map<number, R[]> {
  const out = new Map<number, R[]>();
  for (const row of rows) {
    const key = toInt(row[col]);
    if (Number.isNaN(key)) continue;
    const bucket = out.get(key);
    if (bucket) bucket.push(row);
    else out.set(key, [row]);
  }
  return out;
}

/** Thousands separators for messages: 5558 -> "5,558". */
export function fmt(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function plural(n: number, one: string, many = one + 's'): string {
  return `${fmt(n)} ${n === 1 ? one : many}`;
}
