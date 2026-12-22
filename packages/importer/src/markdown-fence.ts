const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const OPENING_FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/;

const COMMENT_START = '<!--';
const COMMENT_END = '-->';
const CODE_SPAN = /`[^`]*`/g;

/**
 * A comment is left open when the line starts it (a CommonMark HTML block), or when a
 * `-->` follows later. Without that, `<!--` in a sentence would hide the rest of the file.
 */
function leavesCommentOpen(text: string, endsLater: boolean): boolean {
  const plain = text.replaceAll(CODE_SPAN, '');
  const start = plain.lastIndexOf(COMMENT_START);
  if (start <= plain.lastIndexOf(COMMENT_END)) return false;
  return endsLater || text.replace(LIST_MARKER, '').startsWith(COMMENT_START);
}

/** The code fence or HTML comment that is still open after this line, or null. */
function fenceAfter(line: string, open: string | null, endsLater: boolean): string | null {
  const text = line.trim();
  if (open === COMMENT_START) {
    return text.includes(COMMENT_END) && !leavesCommentOpen(text, endsLater) ? null : open;
  }
  if (open !== null) {
    const closes = text.startsWith(open) && text.replaceAll(open.charAt(0), '') === '';
    return closes ? null : open;
  }
  const fence = OPENING_FENCE.exec(text.replace(LIST_MARKER, ''))?.[0];
  if (fence) return fence;
  return leavesCommentOpen(text, endsLater) ? COMMENT_START : null;
}

/** The last line with a `-->` outside code fences, so that a diagram arrow does not count. */
function lastCommentEnd(lines: string[]): number {
  let fence: string | null = null;
  let last = -1;
  for (const [index, line] of lines.entries()) {
    if (fence === null && line.includes(COMMENT_END)) last = index;
    const next = fenceAfter(line, fence, false);
    // A comment marker does not change which lines are inside a code fence.
    fence = next === COMMENT_START ? null : next;
  }
  return last;
}

/** For each line, the code fence or comment that is still open after it, or null. */
export function openAfterLines(lines: string[]): (string | null)[] {
  const end = lastCommentEnd(lines);
  let open: string | null = null;
  return lines.map((line, index) => {
    open = fenceAfter(line, open, index < end);
    return open;
  });
}
