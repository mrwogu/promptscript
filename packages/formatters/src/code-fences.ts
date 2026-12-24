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
export function createFenceTracker(
  lines?: readonly string[]
): (line: string, index?: number) => FenceLine {
  const track = createLineTracker(lines);
  return (line, index) => track(line, index).kind;
}

/**
 * Whether a line below `from` closes the fence which is opened there. A closer
 * is indented as far as the fence. A bare fence which is less indented, but not
 * left of the list item at `floor`, closes it too, unless it opens a block of
 * its own.
 */
function closesLater(
  lines: readonly string[],
  from: number,
  fence: string,
  floor: number
): boolean {
  const column = indentWidth(lines[from] ?? '');
  let shallower: number | undefined;
  let isFirst = true;
  for (let index = from + 1; index < lines.length; index++) {
    const line = String(lines[index]);
    const trimmed = line.trim();
    if (!trimmed.startsWith(fence)) continue;
    const indent = indentWidth(line);
    if (indent > column + 3) continue;
    const isBare = MARKER.exec(trimmed)?.[1] === trimmed;
    if (isBare && indent >= column) return true;
    if (isBare && isFirst && indent >= floor) shallower = index;
    isFirst = false;
  }
  return shallower !== undefined && !opensBlock(lines.slice(shallower), fence);
}

/**
 * Whether the fence on the first line opens a block which reads well: no fence
 * stays open at the end, and its closer is not the opener of another block.
 */
function opensBlock(lines: readonly string[], fence: string): boolean {
  const next = lines.findIndex((line, index) => index > 0 && line.trim().startsWith(fence));
  const closer = (lines[next] ?? '').trim();
  return next > 0 && MARKER.exec(closer)?.[1] === closer && !endsInFence(lines);
}
/**
 * As `createFenceTracker`, with the list item of the line. With all `lines` and
 * the index of each, a fence indented by four columns or more is one only when
 * it is closed. Without a closer it would swallow the rest of the text.
 */
export function createLineTracker(
  lines?: readonly string[]
): (line: string, index?: number) => TrackedLine {
  let fence = '';
  // As in CommonMark, a closer is at most three columns deeper than its opener
  let closerLimit = 0;
  // Content columns of the list items around the line, the innermost last.
  let items: number[] = [];
  const kindOf = (line: string, position: number | undefined): FenceLine => {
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
    const floor = items.at(-1) ?? 0;
    const isIndented = indentWidth(line) >= floor + 4;
    if (isIndented && lines && position !== undefined) {
      if (!closesLater(lines, position, marker, floor)) return 'text';
    }
    fence = marker;
    closerLimit = Math.max(widthOf(line.slice(0, indentOf(line))), items.at(-1) ?? 0) + 3;
    return 'open';
  };
  return (line, index) => {
    const kind = kindOf(line, index);
    return { kind, content: items.at(-1) };
  };
}

/** The marker of the fenced code block which a line starts. */
export function fenceMarker(line: string): string | undefined {
  const trimmed = line.trim();
  const marker = MARKER.exec(trimmed)?.[1];
  // A backtick run with more backticks on the line is an inline code span.
  const isSpan = marker?.startsWith('`') && trimmed.includes('`', marker.length);
  return isSpan ? undefined : marker;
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
 * The margin of a text whose first line is indented code: some line below it is
 * less indented by four columns or more. A text which is indented as a whole has
 * no such line.
 */
function openingCodeMargin(lines: readonly string[]): number | undefined {
  const first = lines.find((line) => line.trim());
  if (first === undefined || indentWidth(first) < 4) return undefined;
  const track = createFenceTracker(lines);
  let margin = Infinity;
  for (const [index, line] of lines.entries()) {
    if (track(line, index) !== 'code' && line.trim()) margin = Math.min(margin, indentWidth(line));
  }
  return indentWidth(first) >= margin + 4 ? margin : undefined;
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
export function createIndentCleaner(
  lines?: readonly string[]
): (line: string, index?: number) => TextLine {
  const track = createFenceTracker(lines);
  let items: ListItem[] = [];
  let afterBlank = false;
  let fenceExcess = 0;
  let fenced = false;
  // A lifted heading leaves indented code first, with the margin only further down
  const opening = lines ? openingCodeMargin(lines) : undefined;
  // Indentation of the last line outside code, which indented code is measured from
  let margin: number | undefined = opening;
  let previousBlank = opening !== undefined;
  let inIndentedCode = false;

  // A fence is never indented code, unless it has no closer
  const startsFence = (line: string, index: number | undefined): boolean => {
    const marker = fenceMarker(line);
    if (!marker) return false;
    if (!lines || index === undefined) return true;
    return closesLater(lines, index, marker, items.at(-1)?.content ?? 0);
  };

  const isIndentedCode = (line: string, index: number | undefined): boolean => {
    if (fenced || margin === undefined || !line.trim()) return false;
    // A list behind a blank line stays a list, it only goes on in code
    if (!inIndentedCode && (!previousBlank || isListLine(line))) return false;
    const indent = indentWidth(line);
    if (indent < margin + 4 || items.some((item) => item.content <= indent)) return false;
    // The lookahead is the dearest check, so it is the last one
    return !startsFence(line, index);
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

  return (line, index) => {
    const isCode = isIndentedCode(line, index);
    previousBlank = !line.trim();
    if (isCode) {
      inIndentedCode = true;
      items = [];
      afterBlank = true;
      const text = removeCodeColumns(line, margin ?? 0).trimEnd();
      return { kind: 'code', text, inList: false, indented: true };
    }
    const kind = track(line, index);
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
    // A fence without a closer keeps its indentation, moved to the margin it would open
    const isLoneFence = kind === 'text' && fenceMarker(line) !== undefined;
    const excess = isBlank || isLoneFence ? 0 : excessOf(line, kind);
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
  const sourceLines = text.split('\n');
  const clean = createIndentCleaner(sourceLines);
  const result: string[] = [];
  let pendingBlanks = 0;
  let afterCode = false;
  for (const [index, source] of sourceLines.entries()) {
    const line = clean(source, index);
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
 * Trim a text and keep its meaning. The first heading of a block can be lifted as
 * its title, so the rest of the text starts with the blank line and the
 * indentation of what stood below it. A plain `trim` would move only that first
 * line: the opener of a fence would leave its closer behind, so a closed block
 * moves together. Indented code, a fence without a closer too, stays as written.
 */
export function trimText(text: string): string {
  const body = trimBlankLines(text);
  const lines = body.split('\n');
  const first = lines[0] ?? '';
  const indent = indentWidth(first);
  if (indent === 0) {
    const close = deeperCloser(lines);
    return close === undefined ? body : dedentBlock(lines, close, indentWidth(lines[close] ?? ''));
  }
  const track = createFenceTracker(lines);
  if (track(first, 0) === 'open') {
    const close = lines.findIndex((line, index) => index > 0 && track(line, index) === 'close');
    if (close > 0) return dedentBlock(lines, close, indent);
  }
  return openingCodeMargin(lines) === undefined ? body.trim() : body;
}

/** Move the lines up to the closer of the first fence left by `indent` columns. */
function dedentBlock(lines: readonly string[], close: number, indent: number): string {
  const block = lines.slice(0, close + 1).map((line) => removeCodeColumns(line, indent));
  return [...block, ...lines.slice(close + 1)].join('\n').trim();
}
