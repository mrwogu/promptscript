/** What a line is: a fence marker, a line of fenced code, or plain markdown. */
export type FenceLine = 'open' | 'close' | 'code' | 'text';

const MARKER = /^(`{3,}|~{3,})/;
const LIST_MARKER = /(?:[-*+]|\d{1,9}[.)])[ \t]+/g;
const HEADING = /^\s*#{1,6}(?:\s|$)/;
const LIST_MARKERS = /^(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)+/;

/** Whether a line starts a list item. */
export function isListLine(line: string): boolean {
  return LIST_MARKERS.test(line.trimStart());
}

/** What a line is, and the column where the text of its list item starts. */
export interface TrackedLine {
  kind: FenceLine;
  content?: number;
}

/**
 * Follow fenced code blocks line by line. As in CommonMark, only a fence of the
 * same character, at least as long and with nothing after it, closes a block,
 * so `~~~` inside a backtick fence is code. A fence in a list item, on the line
 * of the marker or below it, also ends with its item.
 */
export function createFenceTracker(): (line: string) => FenceLine {
  const track = createLineTracker();
  return (line) => track(line).kind;
}

/** As `createFenceTracker`, with the list item of the line. */
export function createLineTracker(): (line: string) => TrackedLine {
  let fence = '';
  // As in CommonMark, a closer is at most three columns deeper than its opener
  let closerLimit = 0;
  // Content columns of the list items around the line, the innermost last.
  let items: number[] = [];
  const kindOf = (line: string): FenceLine => {
    const trimmed = line.trim();
    if (trimmed) {
      const column = indentWidth(line);
      const open = items.filter((item) => item <= column);
      if (open.length < items.length) fence = '';
      items = open;
    }
    if (fence) {
      const marker = MARKER.exec(trimmed)?.[1];
      const isCloser = widthOf(line.slice(0, indentOf(line))) <= closerLimit;
      if (isCloser && marker?.startsWith(fence) && marker === trimmed) {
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
    closerLimit = Math.max(widthOf(line.slice(0, indentOf(line))), items.at(-1) ?? 0) + 3;
    return 'open';
  };
  return (line) => {
    const kind = kindOf(line);
    return { kind, content: items.at(-1) };
  };
}

/** Whether a line starts a fenced code block. */
function opensFence(line: string): boolean {
  const trimmed = line.trim();
  const marker = MARKER.exec(trimmed)?.[1];
  // A backtick run with more backticks on the line is an inline code span.
  return !!marker && !(marker.startsWith('`') && trimmed.includes('`', marker.length));
}

/** Width of a text in columns. A tab goes to the next tab stop of four. */
function widthOf(text: string): number {
  let column = 0;
  for (const char of text) column += char === '\t' ? 4 - (column % 4) : 1;
  return column;
}

/** Width of the indentation of a line in columns. */
export function indentWidth(line: string): number {
  return widthOf(line.slice(0, indentOf(line)));
}

/** Remove columns from the indentation of a text line, tabs become spaces. */
function removeColumns(line: string, count: number): string {
  if (count === 0) return line;
  return ' '.repeat(Math.max(0, indentWidth(line) - count)) + line.trimStart();
}

/** Remove columns from the indentation of a code line. The tabs behind them stay. */
export function removeCodeColumns(line: string, count: number): string {
  const limit = indentOf(line);
  let index = 0;
  while (index < limit && widthOf(line.slice(0, index + 1)) <= count) index++;
  const rest = index < limit ? count - widthOf(line.slice(0, index)) : 0;
  return rest > 0 ? removeColumns(line.slice(index), rest) : line.slice(index);
}

/** Number of leading white space characters of a line. */
export function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** A list item around a line, in columns of the source. */
interface ListItem {
  marker: number;
  content: number;
  /** Columns that do not belong to the list. */
  excess: number;
}

/** A line without the indentation that has no meaning. */
export interface TextLine {
  kind: FenceLine;
  text: string;
  /** Whether the line belongs to a list item. */
  inList: boolean;
  /** Set on a line of indented code. */
  indented?: boolean;
}

/**
 * Remove uneven indentation line by line. Text from more than one source can be
 * indented in different ways, so text and fenced code outside a list lose theirs.
 * Indented code, which follows a blank line, keeps the four or more columns it has
 * over the text above. A fence or a list is one at any indentation. In a
 * list the indentation is the nesting: only the part that the whole list has in
 * common is removed, and a nested item that is so deep that Markdown does not
 * read it as an item moves back below its parent.
 */
export function createIndentCleaner(): (line: string) => TextLine {
  const track = createFenceTracker();
  let items: ListItem[] = [];
  let afterBlank = false;
  let fenceExcess = 0;
  let fenced = false;
  // Indentation of the last line outside code, which indented code is measured from
  let margin: number | undefined;
  let previousBlank = false;
  let inIndentedCode = false;

  const isIndentedCode = (line: string): boolean => {
    if (fenced || margin === undefined || !line.trim() || opensFence(line)) return false;
    // A list behind a blank line stays a list, it only goes on in code
    if (!inIndentedCode && (!previousBlank || isListLine(line))) return false;
    const indent = indentWidth(line);
    return indent >= margin + 4 && items.every((item) => item.content > indent);
  };

  const excessOf = (line: string, kind: FenceLine): number => {
    const indent = indentWidth(line);
    const parents = items.filter((item) => item.content <= indent);
    const parent = parents.at(-1);
    if (isListLine(line)) {
      const sibling = items[parents.length];
      let excess = indent;
      if (sibling && sibling.marker <= indent) excess = sibling.excess;
      else if (parent) {
        const isTooDeep = indent - parent.content >= 4;
        excess = isTooDeep ? indent - parent.content + parent.excess : parent.excess;
      }
      const content = widthOf(/^\s*\S+\s+/.exec(line)?.[0] ?? '');
      items = [...parents, { marker: indent, content, excess }];
      return excess;
    }
    // Without a blank line, text that is not indented still belongs to the item.
    const endsItems = afterBlank || kind === 'open' || HEADING.test(line);
    if (endsItems) items = parents;
    return Math.min(indent, items.at(-1)?.excess ?? indent);
  };

  return (line) => {
    const isCode = isIndentedCode(line);
    previousBlank = !line.trim();
    if (isCode) {
      inIndentedCode = true;
      items = [];
      afterBlank = true;
      const text = removeCodeColumns(line, margin ?? 0).trimEnd();
      return { kind: 'code', text, inList: false, indented: true };
    }
    const kind = track(line);
    fenced = kind === 'open' || kind === 'code';
    if (kind === 'code' || kind === 'close') {
      // Only a paragraph goes on without a blank line, a code block does not.
      afterBlank = true;
      const text = removeCodeColumns(line, fenceExcess).trimEnd();
      return { kind, text, inList: items.length > 0 };
    }
    const isBlank = !line.trim();
    if (!isBlank) {
      inIndentedCode = false;
      margin = indentWidth(line);
    }
    const excess = isBlank ? 0 : excessOf(line, kind);
    if (kind === 'open') fenceExcess = excess;
    afterBlank = isBlank;
    return { kind, text: removeColumns(line, excess).trimEnd(), inList: items.length > 0 };
  };
}

/**
 * Remove uneven indentation and collapse blank lines. Fenced code keeps its own
 * indentation and blank lines, and a list keeps its nesting.
 */
export function trimOutsideCodeFences(text: string): string {
  const clean = createIndentCleaner();
  const result: string[] = [];
  let pendingBlanks = 0;
  let afterCode = false;
  for (const source of text.split('\n')) {
    const line = clean(source);
    if (line.kind === 'text' && !line.text) {
      if (result.length > 0) pendingBlanks++;
      continue;
    }
    // Every blank line counts inside indented code
    const blanks = afterCode && line.indented ? pendingBlanks : Math.min(pendingBlanks, 1);
    for (let count = 0; count < blanks; count++) result.push('');
    pendingBlanks = 0;
    afterCode = line.indented === true;
    result.push(line.text);
  }
  return result.join('\n');
}

/** Drop blank lines at both ends. The first line keeps its indentation. */
export function trimBlankLines(text: string): string {
  return text.replace(/^(?:[ \t\r]*\n)+/, '').trimEnd();
}

/**
 * Where the closer of a fence is, when the fence opens at the margin on the
 * first line and only a closer more than three columns deeper can end it. The
 * parser trims a text, so an indented block which starts it loses the
 * indentation of its opener and of no other line. A bare fence at the margin
 * closes the block as CommonMark reads it, unless a fence then stays open.
 */
function deeperCloser(lines: readonly string[]): number | undefined {
  const opener = MARKER.exec(lines[0] ?? '')?.[1];
  if (!opener || createFenceTracker()(lines[0] ?? '') !== 'open') return undefined;
  let closer: number | undefined;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();
    const marker = MARKER.exec(trimmed)?.[1];
    if (!marker?.startsWith(opener)) continue;
    const column = indentWidth(line);
    if (column <= 3) {
      if (marker === trimmed && !endsInFence(lines)) return undefined;
      break;
    }
    if (marker !== trimmed) continue;
    if (closer === undefined || column < indentWidth(lines[closer] ?? '')) closer = index;
  }
  return closer;
}

function endsInFence(lines: readonly string[]): boolean {
  const track = createFenceTracker();
  let kind: FenceLine = 'text';
  for (const line of lines) kind = track(line);
  return kind === 'open' || kind === 'code';
}

/**
 * Trim a text without breaking a fenced code block which it starts with. The
 * first heading of a block can be lifted as its title, so the rest of the text
 * starts with the blank line and the indentation in front of the fence. A plain
 * `trim` would move the opener to the margin and leave the closer behind, so the
 * whole block moves together.
 */
export function trimText(text: string): string {
  const lines = text.replace(/^(?:[ \t\r]*\n)+/, '').split('\n');
  const first = lines[0] ?? '';
  let indent = indentWidth(first);
  let close: number | undefined;
  if (indent === 0) {
    close = deeperCloser(lines);
    if (close === undefined) return text.trim();
    indent = indentWidth(lines[close] ?? '');
  } else {
    const track = createFenceTracker();
    if (track(first) !== 'open') return text.trim();
    close = lines.findIndex((line, index) => index > 0 && track(line) === 'close');
  }
  const block = lines.slice(0, close + 1).map((line) => removeCodeColumns(line, indent));
  return [...block, ...lines.slice(close + 1)].join('\n').trim();
}
