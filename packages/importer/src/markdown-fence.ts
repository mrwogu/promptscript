const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const OPENING_FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/;

const COMMENT_START = '<!--';
const COMMENT_END = '-->';
const CODE_SPAN = /`[^`]*`/g;

function leavesCommentOpen(text: string): boolean {
  const plain = text.replaceAll(CODE_SPAN, '');
  return plain.lastIndexOf(COMMENT_START) > plain.lastIndexOf(COMMENT_END);
}

/** The code fence or HTML comment that is still open after this line, or null. */
export function fenceAfter(line: string, open: string | null): string | null {
  const text = line.trim();
  if (open === COMMENT_START) {
    return text.includes(COMMENT_END) && !leavesCommentOpen(text) ? null : open;
  }
  if (open !== null) {
    const closes = text.startsWith(open) && text.replaceAll(open.charAt(0), '') === '';
    return closes ? null : open;
  }
  const fence = OPENING_FENCE.exec(text.replace(LIST_MARKER, ''))?.[0];
  if (fence) return fence;
  return leavesCommentOpen(text) ? COMMENT_START : null;
}
