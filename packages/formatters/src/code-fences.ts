/** What a line is: a fence marker, a line of fenced code, or plain markdown. */
export type FenceLine = 'open' | 'close' | 'code' | 'text';

const MARKER = /^(`{3,}|~{3,})/;
const LIST_MARKER = /(?:[-*+]|\d{1,9}[.)])[ \t]+/g;
const LIST_MARKERS = /^(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)+/;

/** Whether a line starts a list item. */
export function isListLine(line: string): boolean {
  return LIST_MARKERS.test(line.trimStart());
}

/**
 * Follow fenced code blocks line by line. As in CommonMark, only a fence of the
 * same character, at least as long and with nothing after it, closes a block,
 * so `~~~` inside a backtick fence is code. A fence in a list item, on the line
 * of the marker or below it, also ends with its item.
 */
export function createFenceTracker(): (line: string) => FenceLine {
  let fence = '';
  // Content columns of the list items around the line, the innermost last.
  let items: number[] = [];
  return (line) => {
    const trimmed = line.trim();
    if (trimmed) {
      const column = widthOf(line.slice(0, indentOf(line)));
      const open = items.filter((item) => item <= column);
      if (open.length < items.length) fence = '';
      items = open;
    }
    if (fence) {
      const marker = MARKER.exec(trimmed)?.[1];
      if (marker?.startsWith(fence) && marker === trimmed) {
        fence = '';
        return 'close';
      }
      return 'code';
    }
    const list = LIST_MARKERS.exec(trimmed)?.[0] ?? '';
    // `- - a` opens two items, each with a column of its own.
    for (const { 0: item, index } of list.matchAll(LIST_MARKER)) {
      items.push(widthOf(line.slice(0, indentOf(line) + index + item.length)));
    }
    const body = trimmed.slice(list.length);
    const marker = MARKER.exec(body)?.[1];
    // A backtick run with more backticks on the line is an inline code span.
    if (!marker || (marker.startsWith('`') && body.includes('`', marker.length))) return 'text';
    fence = marker;
    return 'open';
  };
}

/** Width of a text in columns. A tab goes to the next tab stop of four. */
function widthOf(text: string): number {
  let column = 0;
  for (const char of text) column += char === '\t' ? 4 - (column % 4) : 1;
  return column;
}

/** Number of leading white space characters of a line. */
export function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Remove the indentation of the opening fence from a line of its code. */
export function stripFenceIndent(line: string, fenceIndent: number): string {
  return line.slice(Math.min(indentOf(line), fenceIndent));
}

/**
 * Trim every line and collapse blank lines. Fenced code keeps its own
 * indentation and blank lines.
 */
export function trimOutsideCodeFences(text: string): string {
  const track = createFenceTracker();
  const result: string[] = [];
  let fenceIndent = 0;
  let pendingBlank = false;
  for (const line of text.split('\n')) {
    const kind = track(line);
    // The closer follows the code, so a fence in a list item stays closed there.
    if (kind === 'code' || kind === 'close') {
      result.push(stripFenceIndent(line, fenceIndent).trimEnd());
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      pendingBlank = result.length > 0;
      continue;
    }
    if (kind === 'open') fenceIndent = indentOf(line);
    if (pendingBlank) result.push('');
    pendingBlank = false;
    result.push(trimmed);
  }
  return result.join('\n');
}
