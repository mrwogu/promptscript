export interface LineDiffEntry {
  kind: 'added' | 'removed';
  line: string;
}

/**
 * Line-level diff based on the longest common subsequence.
 *
 * Comparing lines by index reports every line below an inserted line as
 * changed, because all following lines shift by one. Matching lines by
 * content instead keeps unchanged lines out of the diff wherever they moved.
 *
 * Only added/removed lines are returned; unchanged lines are omitted.
 */
export function diffLines(existingLines: string[], newLines: string[]): LineDiffEntry[] {
  // Trim the common prefix/suffix first so the LCS table only covers the
  // region that actually changed.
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

  const existing = existingLines.slice(start, existingEnd);
  const added = newLines.slice(start, newEnd);

  // lengths[i][j] = LCS length of existing[i:] and added[j:].
  const lengths: Uint32Array[] = Array.from(
    { length: existing.length + 1 },
    () => new Uint32Array(added.length + 1)
  );
  for (let i = existing.length - 1; i >= 0; i--) {
    for (let j = added.length - 1; j >= 0; j--) {
      lengths[i][j] =
        existing[i] === added[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }

  const entries: LineDiffEntry[] = [];
  let i = 0;
  let j = 0;
  while (i < existing.length && j < added.length) {
    if (existing[i] === added[j]) {
      i++;
      j++;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      // Prefer removals first so a replaced line reads as "- old" then "+ new".
      entries.push({ kind: 'removed', line: existing[i] });
      i++;
    } else {
      entries.push({ kind: 'added', line: added[j] });
      j++;
    }
  }
  for (; i < existing.length; i++) {
    entries.push({ kind: 'removed', line: existing[i] });
  }
  for (; j < added.length; j++) {
    entries.push({ kind: 'added', line: added[j] });
  }
  return entries;
}
