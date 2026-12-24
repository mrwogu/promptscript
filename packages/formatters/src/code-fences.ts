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

/** The content columns of the list items which a line starts. */
function listColumns(line: string): number[] {
  const trimmed = line.trim();
  const list = LIST_MARKERS.exec(trimmed)?.[0] ?? '';
  // `- - a` opens two items, each with a column of its own.
  return Array.from(list.matchAll(LIST_MARKER), ({ 0: item, index }) =>
    widthOf(line.slice(0, indentOf(line) + index + item.length))
  );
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

/** A line which starts with a fence marker, or a list marker and one. */
interface Mark {
  index: number;
  fence: string;
  indent: number;
}

/** A line which can open a fence, with the content column of its list item. */
interface Opener extends Mark {
  floor: number;
}

/** A search which found nothing, so a stricter one does not look there again. */
interface Failure {
  from: number;
  length: number;
  limit: number;
  end: number;
}

/** Where to start in the marks to see the ones below the line `from`. */
function firstBelow(marks: readonly Mark[], from: number): number {
  let low = 0;
  let high = marks.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((marks[middle] as Mark).index > from) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** For each line, the next line with text which is indented less. */
function nextLessIndented(lines: readonly string[], indents: readonly number[]): number[] {
  const next: number[] = [];
  const open: number[] = [];
  for (let index = lines.length - 1; index >= 0; index--) {
    if (!String(lines[index]).trim()) continue;
    const indent = indents[index] as number;
    while (open.length > 0 && (indents[open.at(-1) as number] as number) >= indent) open.pop();
    next[index] = open.at(-1) ?? lines.length;
    open.push(index);
  }
  return next;
}

/**
 * Whether an indented line opens a fence. It does so when the tracker would find
 * its closer: the first bare fence which is long enough, not too deep and in the
 * same list item. A shallower closer must not be indented code itself, and no
 * closer can be a line of another block. When only one of the two readings leaves
 * no fence open at the end, that one wins. Otherwise a closer which is indented
 * as far as the fence closes it, and a shallower one does so unless it reads as
 * the opener of its own block. All fences are indexed once.
 */
function createCloserSearch(
  lines: readonly string[]
): (from: number, fence: string, floor: number) => boolean {
  const bare: Record<string, Mark[]> = { '`': [], '~': [] };
  const labelled: Record<string, Mark[]> = { '`': [], '~': [] };
  const openers: Opener[] = [];
  // The list items as if no line were code, which is close enough to look ahead
  let items: number[] = [];
  const indents = lines.map(indentWidth);
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    const indent = indents[index] as number;
    const run = MARKER.exec(trimmed)?.[1];
    if (run)
      (run === trimmed ? bare : labelled)[run.charAt(0)]?.push({ index, fence: run, indent });
    if (!trimmed) continue;
    items = [...items.filter((item) => item <= indent), ...listColumns(line)];
    const opener = fenceMarker(trimmed.replace(LIST_MARKERS, ''));
    if (opener) openers.push({ index, fence: opener, indent, floor: items.at(-1) ?? 0 });
  }
  const lessIndented = nextLessIndented(lines, indents);
  const failures = new Map<Mark[], Failure>();

  /** The first line left of the list item, which ends it. */
  const itemEnd = (from: number, floor: number): number => {
    let index = from;
    while (index < lines.length && (indents[index] as number) >= floor) {
      index = lessIndented[index] as number;
    }
    return index;
  };

  const find = (
    marks: Record<string, Mark[]>,
    from: number,
    fence: string,
    limit: number,
    end: number
  ): Mark | undefined => {
    const list = marks[fence.charAt(0)] as Mark[];
    const failed = failures.get(list);
    const isKnown =
      failed !== undefined &&
      fence.length >= failed.length &&
      limit <= failed.limit &&
      end <= failed.end;
    for (let position = firstBelow(list, from); position < list.length; position++) {
      const mark = list[position] as Mark;
      if (mark.index >= end || (isKnown && mark.index > failed.from)) break;
      if (mark.indent <= limit && mark.fence.length >= fence.length) return mark;
    }
    failures.set(list, { from, length: fence.length, limit, end });
    return undefined;
  };

  // Whether the chain of blocks from an opener runs into a line, to walk it once
  const walked = new Map<number, { line: number; inside: boolean }>();

  /** Whether the line is inside a block, when the indented markers from `from` are text. */
  const isInBlock = (from: number, line: number): boolean => {
    const path: number[] = [];
    let inside = false;
    let position = firstBelow(openers, from);
    while (position < openers.length && (openers[position] as Opener).index < line) {
      const known = walked.get(position);
      if (known?.line === line) {
        inside = known.inside;
        break;
      }
      path.push(position);
      const { index, fence, indent, floor } = openers[position] as Opener;
      let end = index;
      if (indent < floor + 4) {
        const limit = Math.max(indent, floor) + 3;
        end = find(bare, index, fence, limit, itemEnd(index, floor))?.index ?? index;
      }
      if (end > line) {
        inside = true;
        break;
      }
      position = firstBelow(openers, end);
    }
    for (const visited of path) walked.set(visited, { line, inside });
    return inside;
  };

  /** The closer which can make a fence of an indented marker. */
  const closerOf = (
    from: number,
    fence: string,
    column: number,
    floor: number
  ): Mark | undefined => {
    const closer = find(bare, from, fence, column + 3, itemEnd(from, floor));
    if (!closer || (closer.indent < column && closer.indent > floor + 3)) return undefined;
    return isInBlock(from, closer.index) ? undefined : closer;
  };

  // For each opener, whether the text from it on can be read with no fence left open
  let closed: boolean[] | undefined;
  const isClosedBelow = (from: number): boolean => {
    if (!closed) {
      closed = [];
      /** Whether all is closed from the first opener below a line. */
      const rest = (line: number): boolean => closed?.[firstBelow(openers, line)] ?? true;
      for (let position = openers.length - 1; position >= 0; position--) {
        const { index, fence, indent, floor } = openers[position] as Opener;
        const end = itemEnd(index, floor);
        const isIndented = indent >= floor + 4;
        const closer = isIndented
          ? closerOf(index, fence, indent, floor)
          : find(bare, index, fence, Math.max(indent, floor) + 3, end);
        // A fence in a list item ends with the item
        let asFence = end < lines.length && rest(end - 1);
        if (closer) asFence = rest(closer.index);
        // An indented marker can be read as text too
        closed[position] = asFence || (isIndented && rest(index));
      }
    }
    return closed[firstBelow(openers, from)] ?? true;
  };

  /** Whether a fence reads as the opener of a block, with all below it closed. */
  const opensBlock = ({ index, fence, indent }: Mark, floor: number): boolean => {
    const limit = Math.max(indent, floor) + 3;
    const closer = find(bare, index, fence, limit, itemEnd(index, floor));
    if (!closer || find(labelled, index, fence, limit, closer.index)) return false;
    return isClosedBelow(closer.index);
  };

  return (from, fence, floor) => {
    const column = indents[from] as number;
    const closer = closerOf(from, fence, column, floor);
    if (!closer) return false;
    const asFence = isClosedBelow(closer.index);
    if (asFence !== isClosedBelow(from)) return asFence;
    if (closer.indent >= column) return true;
    if (find(labelled, from, fence, column + 3, closer.index)) return false;
    // A marker with text right above and a blank line below ends a block
    const { index } = closer;
    const hasTextAbove = String(lines[index - 1]).trim() !== '';
    const hasTextBelow =
      lines
        .slice(index + 1, index + 2)
        .join('')
        .trim() !== '';
    return (hasTextAbove && !hasTextBelow) || !opensBlock(closer, floor);
  };
}

/**
 * As `createFenceTracker`, with the list item of the line. With all `lines` and
 * the index of each, a fence indented by four columns or more is one only when
 * it is closed. Without a closer it would swallow the rest of the text.
 */
export function createLineTracker(
  lines?: readonly string[]
): (line: string, index?: number) => TrackedLine {
  const tracker = createTracker(lines);
  return tracker.track;
}

/** A line tracker which can also tell what it would do with a line. */
function createTracker(lines: readonly string[] | undefined): {
  track: (line: string, index?: number) => TrackedLine;
  opens: (line: string, index?: number) => boolean;
} {
  // Built for the first indented marker, most texts have none
  let isClosed: ReturnType<typeof createCloserSearch> | undefined;
  // A fence indented by four columns or more is one only when it is closed
  const isFence = (marker: string, column: number, floor: number, position?: number): boolean => {
    if (column < floor + 4 || position === undefined || !lines) return true;
    isClosed ??= createCloserSearch(lines);
    return isClosed(position, marker, floor);
  };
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
    items.push(...listColumns(line));
    const body = trimmed.replace(LIST_MARKERS, '');
    const marker = MARKER.exec(body)?.[1];
    // A backtick run with more backticks on the line is an inline code span.
    if (!marker || (marker.startsWith('`') && body.includes('`', marker.length))) return 'text';
    if (!isFence(marker, indentWidth(line), items.at(-1) ?? 0, position)) return 'text';
    fence = marker;
    closerLimit = Math.max(widthOf(line.slice(0, indentOf(line))), items.at(-1) ?? 0) + 3;
    return 'open';
  };
  return {
    track: (line, index) => {
      const kind = kindOf(line, index);
      return { kind, content: items.at(-1) };
    },
    opens: (line, index) => {
      const marker = fenceMarker(line);
      const column = indentWidth(line);
      let floor = 0;
      for (const item of items) if (item <= column) floor = item;
      return marker !== undefined && isFence(marker, column, floor, index);
    },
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
  const tracker = createTracker(lines);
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

  const isIndentedCode = (line: string, index: number | undefined): boolean => {
    if (fenced || margin === undefined || !line.trim()) return false;
    // A list behind a blank line stays a list, it only goes on in code
    if (!inIndentedCode && (!previousBlank || isListLine(line))) return false;
    const indent = indentWidth(line);
    if (indent < margin + 4 || items.some((item) => item.content <= indent)) return false;
    // A fence is never indented code, unless it has no closer
    return !tracker.opens(line, index);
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
    const { kind } = tracker.track(line, index);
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
