export interface LineDiffEntry {
  kind: 'added' | 'removed';
  line: string;
}

/**
 * Upper bound on the Myers edit distance we search for. Sparse edits in a
 * long file have a small distance and stay exact; a wholesale rewrite of a
 * long file would need a quadratic trace, so past this bound we subdivide
 * the region at lines that are unique to both sides (patience anchors) and
 * retry each part, which keeps unchanged lines out of the result. When no
 * line is unique to both sides, the least frequent line common to both
 * sides is matched occurrence by occurrence instead, so repeated unchanged
 * lines (blank lines, closing braces) still stay out. Only a region with no
 * line in common at all is reported as removed then added.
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
interface Anchor {
  existingIndex: number;
  addedIndex: number;
}

/**
 * Lines occurring exactly once on both sides, reduced to the longest
 * subsequence that appears in the same order on both sides. Those lines are
 * unchanged, so the regions between them can be diffed independently.
 */
function uniqueAnchors(existing: string[], added: string[]): Anchor[] {
  const seen = new Map<
    string,
    { existingCount: number; existingIndex: number; addedCount: number; addedIndex: number }
  >();
  existing.forEach((line, index) => {
    const entry = seen.get(line) ?? {
      existingCount: 0,
      existingIndex: index,
      addedCount: 0,
      addedIndex: -1,
    };
    entry.existingCount++;
    seen.set(line, entry);
  });
  added.forEach((line, index) => {
    const entry = seen.get(line);
    if (entry) {
      entry.addedCount++;
      entry.addedIndex = index;
    }
  });
  const candidates = [...seen.values()]
    .filter((entry) => entry.existingCount === 1 && entry.addedCount === 1)
    .map((entry): Anchor => ({ existingIndex: entry.existingIndex, addedIndex: entry.addedIndex }))
    .sort((a, b) => a.existingIndex - b.existingIndex);
  return longestOrderedAnchors(candidates);
}

function longestOrderedAnchors(candidates: Anchor[]): Anchor[] {
  const tails: number[] = [];
  const previous: number[] = candidates.map(() => -1);
  candidates.forEach((candidate, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((candidates[tails[mid] ?? 0]?.addedIndex ?? 0) < candidate.addedIndex) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    previous[index] = low > 0 ? (tails[low - 1] ?? -1) : -1;
    tails[low] = index;
  });
  const anchors: Anchor[] = [];
  let index = tails.at(-1) ?? -1;
  while (index >= 0) {
    const candidate = candidates[index];
    if (candidate) {
      anchors.push(candidate);
    }
    index = previous[index] ?? -1;
  }
  return anchors.reverse();
}

/**
 * Anchors from the least frequent line common to both sides, matching its
 * occurrences in order. Used when no line is unique to both sides: the
 * matched occurrences are unchanged, and each region between them is
 * strictly smaller than the whole, so subdivision always terminates.
 */
function repeatedAnchors(existing: string[], added: string[]): Anchor[] {
  const occurrences = new Map<string, { existing: number[]; added: number[] }>();
  existing.forEach((line, index) => {
    const entry = occurrences.get(line) ?? { existing: [], added: [] };
    entry.existing.push(index);
    occurrences.set(line, entry);
  });
  added.forEach((line, index) => {
    occurrences.get(line)?.added.push(index);
  });
  let best: { existing: number[]; added: number[] } | null = null;
  for (const entry of occurrences.values()) {
    if (entry.added.length === 0) {
      continue;
    }
    if (
      best === null ||
      Math.max(entry.existing.length, entry.added.length) <
        Math.max(best.existing.length, best.added.length)
    ) {
      best = entry;
    }
  }
  if (best === null) {
    return [];
  }
  const matched = Math.min(best.existing.length, best.added.length);
  return Array.from({ length: matched }, (_, i): Anchor => ({
    existingIndex: best.existing[i] ?? 0,
    addedIndex: best.added[i] ?? 0,
  }));
}

function appendAll(entries: LineDiffEntry[], child: LineDiffEntry[]): void {
  for (const entry of child) {
    entries.push(entry);
  }
}

/** Bounds anchor subdivision so pathological inputs cannot recurse forever. */
const MAX_SUBDIVISION_DEPTH = 64;

function diffRegion(existingLines: string[], newLines: string[], depth = 0): LineDiffEntry[] {
  const { existing, added } = trimCommon(existingLines, newLines);
  const result = myersTrace(existing, added);
  if (result !== null) {
    return backtrack(existing, added, result.trace, result.distance);
  }
  let anchors: Anchor[] = [];
  if (depth < MAX_SUBDIVISION_DEPTH) {
    const unique = uniqueAnchors(existing, added);
    anchors = unique.length > 0 ? unique : repeatedAnchors(existing, added);
  }
  if (anchors.length === 0) {
    return [
      ...existing.map((line): LineDiffEntry => ({ kind: 'removed', line })),
      ...added.map((line): LineDiffEntry => ({ kind: 'added', line })),
    ];
  }
  const entries: LineDiffEntry[] = [];
  let existingStart = 0;
  let addedStart = 0;
  for (const anchor of anchors) {
    appendAll(
      entries,
      diffRegion(
        existing.slice(existingStart, anchor.existingIndex),
        added.slice(addedStart, anchor.addedIndex),
        depth + 1
      )
    );
    existingStart = anchor.existingIndex + 1;
    addedStart = anchor.addedIndex + 1;
  }
  appendAll(entries, diffRegion(existing.slice(existingStart), added.slice(addedStart), depth + 1));
  return entries;
}

export function diffLines(existingLines: string[], newLines: string[]): LineDiffEntry[] {
  return diffRegion(existingLines, newLines);
}
