/**
 * Tracks which lines are inside a code fence or an HTML comment. It knows only as much
 * about containers as needed: the list item that a fence or a comment belongs to.
 */

const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const OPENING_FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/;

const COMMENT_START = '<!--';
const COMMENT_END = '-->';
const CODE_SPAN = /`[^`]*`/g;
/** A fence may be indented by less than this, in its container. */
const CODE_INDENT = 4;

export interface LineState {
  /** The line continues a fence or a comment of an earlier line. */
  inside: boolean;
  /** A fence or a comment is still open after the line. */
  open: boolean;
}

interface OpenBlock {
  /** The fence that closes the block, or `<!--` for a comment. */
  marker: string;
  /** Content column of the list item that holds the block, 0 outside lists. */
  column: number;
}

function indentOf(line: string): number {
  const space = line.length - line.trimStart().length;
  return line.slice(0, space).replaceAll('\t', '    ').length;
}

/**
 * The comment that the text after `from` leaves open. A comment in the middle of a line
 * ends with its paragraph, so without a `-->` there, `<!--` is only text.
 */
function openedComment(
  line: string,
  from: number,
  column: number,
  endsLater: boolean
): OpenBlock | null {
  // Code spans hide an opening marker, but not the end of a comment.
  const plain = line.replaceAll(CODE_SPAN, (span) => ' '.repeat(span.length));
  let start = plain.indexOf(COMMENT_START, from);
  while (start >= 0) {
    const end = line.indexOf(COMMENT_END, start + 2);
    if (end < 0) break;
    start = plain.indexOf(COMMENT_START, end + COMMENT_END.length);
  }
  if (start < 0) return null;
  const startsLine = line.trimStart().replace(LIST_MARKER, '').startsWith(COMMENT_START);
  // A comment that starts its line is a block of its own, and can hold blank lines.
  if (startsLine) return { marker: COMMENT_START, column };
  return endsLater ? { marker: COMMENT_START, column: 0 } : null;
}

/** The block after a line that continues it. */
function continued(block: OpenBlock, line: string, endsLater: boolean): OpenBlock | null {
  if (block.marker === COMMENT_START) {
    const end = line.indexOf(COMMENT_END);
    if (end < 0) return block;
    return openedComment(line, end + COMMENT_END.length, block.column, endsLater);
  }
  const text = line.trim();
  const closes =
    indentOf(line) - block.column < CODE_INDENT &&
    text.startsWith(block.marker) &&
    text.replaceAll(block.marker.charAt(0), '') === '';
  return closes ? null : block;
}

/** For each line, whether a `-->` follows before the paragraph ends. */
function commentEndsAhead(lines: string[]): boolean[] {
  const ahead = new Array<boolean>(lines.length);
  let found = false;
  for (let index = lines.length - 1; index >= 0; index--) {
    ahead[index] = found;
    const text = lines[index]!.trim();
    if (text === '' || OPENING_FENCE.test(text.replace(LIST_MARKER, ''))) found = false;
    else if (text.includes(COMMENT_END)) found = true;
  }
  return ahead;
}

export function scanLines(lines: string[]): LineState[] {
  const ahead = commentEndsAhead(lines);
  let block: OpenBlock | null = null;
  // Content column of the last list item.
  let list = 0;
  return lines.map((line, index): LineState => {
    const text = line.trim();
    const indent = indentOf(line);
    // A block ends with its list item.
    if (block && text !== '' && indent < block.column) block = null;
    if (block) {
      block = continued(block, line, ahead[index]!);
      return { inside: true, open: block !== null };
    }
    if (text === '') return { inside: false, open: false };

    const marker = LIST_MARKER.exec(text)?.[0];
    if (marker) list = indent + marker.length;
    else if (indent < list) list = 0;

    const fence = OPENING_FENCE.exec(text.slice(marker?.length ?? 0))?.[0];
    const isCode = !marker && indent - list >= CODE_INDENT;
    if (fence && !isCode) block = { marker: fence, column: list };
    else block = openedComment(line, 0, list, ahead[index]!);
    return { inside: false, open: block !== null };
  });
}
