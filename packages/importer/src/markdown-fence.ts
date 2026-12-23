/**
 * Tracks which lines are inside a code fence or an HTML comment. It knows only as much
 * about containers as needed: the list items that a fence or a comment can belong to.
 */

const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const OPENING_FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/;

const COMMENT_START = '<!--';
const COMMENT_END = '-->';
const CODE_SPAN = /`[^`]*`/g;
const FENCE_LIKE = /^(?:`{3}|~{3})/;
/** After such a line, or after a blank one, an indented line is code. */
const HEADING = /^#{1,6}\s/;
/** A fence may be indented by less than this, in its container. */
const CODE_INDENT = 4;

export interface LineState {
  /** The line continues a fence or a comment of an earlier line. */
  inside: boolean;
  /** A fence or a comment is still open after the line. */
  open: boolean;
  /** The line is inside a list item that started above it. */
  nested: boolean;
}

interface OpenBlock {
  /** The fence that closes the block, or `<!--` for a comment. */
  marker: string;
  /** Content column of the list item that holds the block, 0 outside lists. */
  column: number;
  /** Indent of the opening line, a closer may be indented as much. */
  indent?: number;
  /** Its closer is written left of the list item, so a dedent does not end it. */
  dedented?: boolean;
}

/** The indent of a line, with tabs as four spaces. */
export function indentOf(line: string): number {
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

/** A closer has only marker characters, and is not indented like code. */
function closesFence(block: OpenBlock, line: string): boolean {
  const text = line.trim();
  const indent = indentOf(line);
  return (
    (indent - block.column < CODE_INDENT || indent <= (block.indent ?? 0)) &&
    text.startsWith(block.marker) &&
    text.replaceAll(block.marker.charAt(0), '') === ''
  );
}

/** The block after a line that continues it. */
function continued(block: OpenBlock, line: string, endsLater: boolean): OpenBlock | null {
  if (block.marker === COMMENT_START) {
    const end = line.indexOf(COMMENT_END);
    if (end < 0) return block;
    return openedComment(line, end + COMMENT_END.length, block.column, endsLater);
  }
  return closesFence(block, line) ? null : block;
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

/** The column behind a list marker, with tab stops of four. */
function markerEnd(indent: number, marker: string): number {
  let column = indent;
  for (const char of marker) {
    column += char === '\t' ? CODE_INDENT - (column % CODE_INDENT) : 1;
  }
  // With more than four spaces the content is code, one column behind the marker.
  const bare = indent + marker.trimEnd().length;
  return column - bare > CODE_INDENT ? bare + 1 : column;
}

/**
 * Whether a fence that goes left of its list item is still closed. The closer is
 * inside the item, or follows without a blank line.
 */
function closerFollows(lines: string[], from: number, block: OpenBlock): boolean {
  let blank = false;
  for (let index = from; index < lines.length; index++) {
    const line = lines[index]!;
    const text = line.trim();
    blank ||= text === '';
    if (closesFence(block, line)) return !blank || indentOf(line) >= block.column;
    // Shorter or other markers are code. The same marker with more text opens a new fence.
    const rest = text.replace(LIST_MARKER, '');
    const isBare = rest.replaceAll(block.marker.charAt(0), '') === '';
    if (rest.startsWith(block.marker) && (rest !== text || !isBare)) return false;
  }
  return false;
}

/** The block, or null when the line is left of its list item and so ends both. */
function atLine(lines: string[], index: number, block: OpenBlock): OpenBlock | null {
  const line = lines[index]!;
  if (block.dedented || line.trim() === '' || indentOf(line) >= block.column) return block;
  const goesOn = block.marker !== COMMENT_START && closerFollows(lines, index, block);
  return goesOn ? { ...block, dedented: true } : null;
}

export function scanLines(lines: string[]): LineState[] {
  const ahead = commentEndsAhead(lines);
  let block: OpenBlock | null = null;
  // Content columns of the open list items, the innermost last.
  const columns: number[] = [];
  // Whether the last line lets an indented code block start, or is part of one.
  let breaks = true;
  let code = false;
  return lines.map((line, index): LineState => {
    const text = line.trim();
    const indent = indentOf(line);
    if (block) block = atLine(lines, index, block);
    if (block) {
      block = continued(block, line, ahead[index]!);
      breaks = block === null;
      return { inside: true, open: block !== null, nested: columns.length > 0 };
    }
    if (text === '') {
      breaks = true;
      return { inside: false, open: false, nested: columns.length > 0 };
    }

    const marker = LIST_MARKER.exec(text)?.[0];
    const startsBlock =
      breaks || marker !== undefined || FENCE_LIKE.test(text) || text.startsWith(COMMENT_START);
    // A line left of an item ends it, unless it lazily continues its text.
    while ((startsBlock || HEADING.test(text)) && indent < (columns.at(-1) ?? 0)) columns.pop();

    const nested = columns.length > 0;
    let column = columns.at(-1) ?? 0;
    code = indent - column >= CODE_INDENT && (breaks || code);
    breaks = HEADING.test(text);
    if (code) return { inside: false, open: false, nested };

    if (marker) {
      column = markerEnd(indent, marker);
      columns.push(column);
    }
    const fence = OPENING_FENCE.exec(text.slice(marker?.length ?? 0))?.[0];
    block = fence
      ? { marker: fence, column, indent }
      : openedComment(line, 0, column, ahead[index]!);
    return { inside: false, open: block !== null, nested };
  });
}
