export interface LineDiffEntry {
  kind: 'added' | 'removed';
  line: string;
}

/**
 * Upper bound on the Myers edit distance we search for. Sparse edits in a
 * long file have a small distance and stay exact; a wholesale rewrite of a
 * long file would need a quadratic trace, so past this bound we fall back to
 * reporting the whole changed region as removed then added.
 */
const MAX_EDIT_DISTANCE = 2000;

function trimCommon(
  existingLines: string[],
  newLines: string[]
): { existing: string[]; added: string[] } {
  let start = 0;
  while (
    start < existingLines.length &&
    start < newLines.length &&
    existingLines[start] === newLines[start]
  ) {
    start++;
  }
  let existingEnd = existingLines.length;
  let newEnd = newLines.length;
  while (
    existingEnd > start &&
    newEnd > start &&
    existingLines[existingEnd - 1] === newLines[newEnd - 1]
  ) {
    existingEnd--;
    newEnd--;
  }
  return {
    existing: existingLines.slice(start, existingEnd),
    added: newLines.slice(start, newEnd),
  };
}

/**
 * Myers O(ND) search. Returns the V-array trace (trace[d] holds x values for
 * k = -d..d) and the edit distance, or null when the distance exceeds
 * MAX_EDIT_DISTANCE. Memory is O(D^2) in the edit distance D, not O(N*M) in
 * the file sizes, so sparse edits in long files stay cheap.
 */
function myersStep(
  v: Int32Array,
  offset: number,
  k: number,
  d: number,
  existing: string[],
  added: string[]
): number {
  let x: number;
  if (k === -d || (k !== d && (v[offset + k - 1] ?? 0) < (v[offset + k + 1] ?? 0))) {
    x = v[offset + k + 1] ?? 0;
  } else {
    x = (v[offset + k - 1] ?? 0) + 1;
  }
  let y = x - k;
  while (x < existing.length && y < added.length && existing[x] === added[y]) {
    x++;
    y++;
  }
  v[offset + k] = x;
  return x;
}

function myersTrace(
  existing: string[],
  added: string[]
): { trace: Int32Array[]; distance: number } | null {
  const max = existing.length + added.length;
  const offset = max;
  const v = new Int32Array(2 * max + 1);
  v[offset + 1] = 0;
  const trace: Int32Array[] = [];
  for (let d = 0; d <= Math.min(max, MAX_EDIT_DISTANCE); d++) {
    trace.push(v.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      const x = myersStep(v, offset, k, d, existing, added);
      if (x >= existing.length && x - k >= added.length) {
        return { trace, distance: d };
      }
    }
  }
  return null;
}

function backtrack(
  existing: string[],
  added: string[],
  trace: Int32Array[],
  distance: number
): LineDiffEntry[] {
  const entries: LineDiffEntry[] = [];
  let x = existing.length;
  let y = added.length;
  for (let d = distance; d > 0; d--) {
    const v = trace[d] ?? new Int32Array(0);
    const at = (k: number): number => v[k + d] ?? 0;
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
    }
    if (x === prevX) {
      entries.push({ kind: 'added', line: added[y - 1] ?? '' });
      y--;
    } else {
      entries.push({ kind: 'removed', line: existing[x - 1] ?? '' });
      x--;
    }
  }
  return entries.reverse();
}

/**
 * Line-level diff matching lines by content.
 *
 * Comparing lines by index reports every line below an inserted line as
 * changed, because all following lines shift by one. Matching lines by
 * content instead keeps unchanged lines out of the diff wherever they moved.
 *
 * Only added/removed lines are returned; unchanged lines are omitted.
 */
export function diffLines(existingLines: string[], newLines: string[]): LineDiffEntry[] {
  const { existing, added } = trimCommon(existingLines, newLines);
  const result = myersTrace(existing, added);
  if (result === null) {
    return [
      ...existing.map((line): LineDiffEntry => ({ kind: 'removed', line })),
      ...added.map((line): LineDiffEntry => ({ kind: 'added', line })),
    ];
  }
  return backtrack(existing, added, result.trace, result.distance);
}
