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
  let column = indentWidth(line);
  return Array.from(list.matchAll(LIST_MARKER), ([item]) => {
    column = widthOf(item, column);
    return column;
  });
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
 * The markers of one kind below a line, added from the end of the text up, so
 * the last one added is the nearest. A Fenwick tree over indentation and length
 * finds the nearest one which is long enough and not too deep without a scan.
 */
function createMarkIndex(size: number): {
  add: (length: number, indent: number, index: number) => void;
  first: (length: number, limit: number) => number | undefined;
} {
  const nearest = new Map<number, number>();
  return {
    add: (length, indent, index) => {
      for (let x = indent + 1; x <= size; x += x & -x) {
        for (let y = size - length + 1; y <= size; y += y & -y) {
          nearest.set(x * (size + 1) + y, index);
        }
      }
    },
    first: (length, limit) => {
      let found: number | undefined;
      for (let x = Math.min(limit + 1, size); x > 0; x &= x - 1) {
        for (let y = size - length + 1; y > 0; y &= y - 1) {
          const index = nearest.get(x * (size + 1) + y);
          if (index !== undefined && (found === undefined || index < found)) found = index;
        }
      }
      return found;
    },
  };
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

/** What the lookahead knows of each line. All of it is read from the end of the text. */
interface FenceIndex {
  indents: number[];
  /** Set on a line which can open a fence, as the next labelled marker is. */
  closers: (number | undefined)[];
  labels: (number | undefined)[];
  /** Whether the text from the line on can be read with no fence left open. */
  closed: boolean[];
  /** The next blank line or heading, the next text and the next heading. */
  breaks: number[];
  texts: number[];
  headings: number[];
}

/** For each line, the next one from it on which matches. */
function nextWhere(
  lines: readonly string[],
  matches: (line: string, index: number) => boolean
): number[] {
  const next: number[] = [];
  next[lines.length] = lines.length;
  for (let index = lines.length - 1; index >= 0; index--) {
    next[index] = matches(String(lines[index]), index) ? index : (next[index + 1] as number);
  }
  return next;
}

function indexFences(lines: readonly string[]): FenceIndex {
  const indents = lines.map(indentWidth);
  const runs = lines.map((line) => MARKER.exec(line.trim())?.[1]);
  const openers = lines.map((line) => fenceMarker(line.trim().replace(LIST_MARKERS, '')));
  // Each marker needs its place in the index, also one behind a list marker
  const size = lines.reduce((most, _line, index) => {
    const run = runs[index] ?? openers[index];
    return run ? Math.max(most, run.length, (indents[index] as number) + 1) : most;
  }, 1);
  const createKinds = (): Record<string, ReturnType<typeof createMarkIndex>> => ({
    '`': createMarkIndex(size),
    '~': createMarkIndex(size),
  });
  const bare = createKinds();
  const labelled = createKinds();
  const closers: (number | undefined)[] = [];
  const labels: (number | undefined)[] = [];
  const closed: boolean[] = [];
  closed[lines.length] = true;

  for (let index = lines.length - 1; index >= 0; index--) {
    const trimmed = String(lines[index]).trim();
    const indent = indents[index] as number;
    closed[index] = closed[index + 1] as boolean;
    const opener = openers[index];
    if (opener) {
      const kind = opener.charAt(0);
      // As in the tracker, a fence behind a list marker is measured from the item
      const limit = Math.max(indent, listColumns(String(lines[index])).at(-1) ?? 0) + 3;
      const closer = bare[kind]?.first(opener.length, limit);
      closers[index] = closer;
      labels[index] = labelled[kind]?.first(opener.length, limit);
      // A fence behind a list marker is a block of its own, as a labelled one is
      if (LIST_MARKERS.test(trimmed)) labelled[kind]?.add(opener.length, indent, index);
      // An indented marker can be read as text too
      const asText = indent >= 4 && (closed[index + 1] as boolean);
      closed[index] = asText || (closer !== undefined && (closed[closer + 1] as boolean));
    }
    const run = runs[index];
    if (run) (run === trimmed ? bare : labelled)[run.charAt(0)]?.add(run.length, indent, index);
  }
  const trimmed = lines.map((line) => line.trim());
  const breaks = nextWhere(trimmed, (text) => !text || HEADING.test(text));
  const texts = nextWhere(trimmed, (text) => text !== '');
  // An indented heading is code
  const headings = nextWhere(trimmed, (text, index) => {
    return (indents[index] as number) < 4 && HEADING.test(text);
  });
  return { indents, closers, labels, closed, breaks, texts, headings };
}

/**
 * Whether an indented line opens a fence. It does so when the tracker would find
 * its closer: the first bare fence which is long enough, not too deep and in the
 * same list item. A closer which is indented as far as the fence closes it,
 * unless only the reading of the line as text leaves no fence open at the end.
 * A shallower closer is one when no blank line or heading stands before it, or
 * when it follows code which is not left of the fence. Otherwise it is one only
 * if the text reads better so, and in doubt the line is text.
 * The text is indexed once, from its end.
 */
function createCloserSearch(lines: readonly string[]): (from: number, floor: number) => boolean {
  const { indents, closers, labels, closed, breaks, texts, headings } = indexFences(lines);
  const lessIndented = nextLessIndented(lines, indents);

  /** The first line below `from` which is left of the column. */
  const endOf = (from: number, column: number): number => {
    let index = from;
    while (index < lines.length && (indents[index] as number) >= column) {
      index = lessIndented[index] as number;
    }
    return index;
  };

  /** What the shape of the text tells, before it matters which reading is clean. */
  const byShape = (from: number, closer: number, floor: number): boolean | undefined => {
    const column = indents[from] as number;
    const depth = indents[closer] as number;
    const label = labels[from] ?? lines.length;
    // A block with its code is one, whatever stands behind it
    const holdsCode = (breaks[from + 1] as number) >= closer;
    if (depth >= column) {
      const hasCode = (texts[from + 1] as number) < closer && endOf(from, column) > closer;
      if (holdsCode || hasCode) return true;
      // A heading and then a labelled fence: the closer belongs to that fence
      if (label < closer) return false;
      // The closer opens a block with its own code, so it is not the end of this one
      const end = closers[closer];
      const opensOwn =
        end !== undefined &&
        end > closer + 1 &&
        (breaks[closer + 1] as number) >= end &&
        endOf(closer, depth) >= end;
      return opensOwn ? false : undefined;
    }
    if (holdsCode) return true;
    // Indented code further down is no closer, nor is the closer of a labelled block
    if (depth > floor + 3 || label < closer) return false;
    const isBelowCode = closer > from + 1 && String(lines[closer - 1]).trim() !== '';
    return isBelowCode && endOf(from, column) >= closer ? true : undefined;
  };

  return (from, floor) => {
    const closer = closers[from];
    // A fence which ends with its list item has no closer
    if (closer === undefined || closer >= endOf(from, floor)) return false;
    const known = byShape(from, closer, floor);
    if (known !== undefined) return known;
    const isShallower = (indents[closer] as number) < (indents[from] as number);
    const asFence = closed[closer + 1] as boolean;
    // As text the line lets its closer open a block, which must not take a heading
    const takesHeading = (headings[closer] as number) < (closers[closer] ?? 0);
    if (asFence !== closed[from + 1]) return asFence || (!isShallower && takesHeading);
    // Neither reading is clean, or the closer would open a block with a label in it
    return !isShallower || !asFence || (labels[closer] ?? Infinity) < (closers[closer] ?? Infinity);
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
  leave: (column: number) => void;
} {
  // Built for the first indented marker, most texts have none
  let isClosed: ReturnType<typeof createCloserSearch> | undefined;
  // A fence indented by four columns or more is one only when it is closed
  const isFence = (column: number, floor: number, position?: number): boolean => {
    if (column < floor + 4 || position === undefined || !lines) return true;
    isClosed ??= createCloserSearch(lines);
    return isClosed(position, floor);
  };
  let fence = '';
  // As in CommonMark, a closer is at most three columns deeper than its opener
  let closerLimit = 0;
  // Content columns of the list items around the line, the innermost last.
  let items: number[] = [];
  /** End the list items right of the column, and a fence in them. */
  const leave = (column: number): void => {
    const open = items.filter((item) => item <= column);
    if (open.length < items.length) fence = '';
    items = open;
  };
  const kindOf = (line: string, position: number | undefined): FenceLine => {
    const trimmed = line.trim();
    if (trimmed) leave(indentWidth(line));
    if (fence) {
      const marker = MARKER.exec(trimmed)?.[1];
      const isCloser = widthOf(line.slice(0, indentOf(line))) <= closerLimit;
      if (isCloser && marker?.startsWith(fence) && marker === trimmed) {
        fence = '';
        return 'close';
      }
      return 'code';
    }
    items = items.concat(listColumns(line));
    const body = trimmed.replace(LIST_MARKERS, '');
    const marker = MARKER.exec(body)?.[1];
    // A backtick run with more backticks on the line is an inline code span.
    if (!marker || (marker.startsWith('`') && body.includes('`', marker.length))) return 'text';
    if (!isFence(indentWidth(line), items.at(-1) ?? 0, position)) return 'text';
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
      const floor = items.reduce((max, item) => (item <= column ? Math.max(max, item) : max), 0);
      return marker !== undefined && isFence(column, floor, index);
    },
    leave,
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

/** The column behind a text. A tab goes to the next tab stop of four. */
function widthOf(text: string, start = 0): number {
  let column = start;
  for (const char of text) column += char === '\t' ? 4 - (column % 4) : 1;
  return column;
}

/** Width of the indentation of a line in columns. */
export function indentWidth(line: string): number {
  return widthOf(line.slice(0, indentOf(line)));
}

/** The column of a fence, which can stand behind list markers. */
export function fenceColumnOf(line: string): number {
  const text = line.trimStart();
  const markers = LIST_MARKERS.exec(text)?.[0] ?? '';
  return widthOf(line.slice(0, indentOf(line) + markers.length));
}

/** Remove columns from the indentation of a text line, tabs become spaces. */
function removeColumns(line: string, count: number): string {
  if (count === 0) return line;
  return ' '.repeat(Math.max(0, indentWidth(line) - count)) + line.trimStart();
}

/** Remove columns from the indentation of a code line. The tabs behind them stay. */
function removeCodeColumns(line: string, count: number): string {
  const limit = indentOf(line);
  let index = 0;
  while (index < limit && widthOf(line.slice(0, index + 1)) <= count) index++;
  const rest = index < limit ? count - widthOf(line.slice(0, index)) : 0;
  return rest > 0 ? removeColumns(line.slice(index), rest) : line.slice(index);
}

/**
 * Write the tabs behind the list markers of a line as spaces before the line moves
 * left by `count` columns. Unless it moves by whole tab stops, such a tab would
 * reach another column than the lines of its item.
 */
function spaceMarkers(line: string, count: number): string {
  const start = indentOf(line);
  const markers = LIST_MARKERS.exec(line.slice(start))?.[0] ?? '';
  let column = indentWidth(line);
  if (Math.min(count, column) % 4 === 0 || !markers.includes('\t')) return line;
  const spaced = Array.from(markers, (char) => {
    const from = column;
    column = widthOf(char, from);
    return char === '\t' ? ' '.repeat(column - from) : char;
  });
  return line.slice(0, start) + spaced.join('') + line.slice(start + markers.length);
}

/** Move a line that is not code left by `count` columns. Its tabs stay if they still fit. */
export function removeTextColumns(line: string, count: number): string {
  const spaced = spaceMarkers(line, count);
  const moved = removeCodeColumns(spaced, count);
  const isExact = indentWidth(moved) === Math.max(0, indentWidth(line) - count);
  return isExact ? moved : removeColumns(spaced, count);
}

/**
 * Move a code line of a fence at `column` left by `count` columns. Tabs behind the
 * column are code. Moved by no whole tab stops they would stand elsewhere, so the
 * line is split at the column, and what is left of a tab there becomes spaces.
 * The markers of the fence only move.
 */
export function removeFencedColumns(
  line: string,
  count: number,
  column: number,
  kind: FenceLine = 'code'
): string {
  if (kind !== 'code') return removeTextColumns(line, count);
  if (count % 4 === 0 || column < count || indentWidth(line) < column) {
    return removeCodeColumns(line, count);
  }
  let index = 0;
  while (widthOf(line.slice(0, index)) < column) index++;
  const spare = widthOf(line.slice(0, index)) - column;
  return ' '.repeat(column - count + spare) + line.slice(index);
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
  let fenceColumn = 0;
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
      tracker.leave(indentWidth(line));
      afterBlank = true;
      const text = removeCodeColumns(line, margin ?? 0).trimEnd();
      return { kind: 'code', text, inList: false, indented: true };
    }
    const { kind } = tracker.track(line, index);
    fenced = kind === 'open' || kind === 'code';
    if (kind === 'code' || kind === 'close') {
      // Only a paragraph goes on without a blank line, a code block does not.
      afterBlank = true;
      const text = removeFencedColumns(line, fenceExcess, fenceColumn, kind).trimEnd();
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
    if (kind === 'open') {
      fenceExcess = excess;
      fenceColumn = fenceColumnOf(line);
    }
    afterBlank = isBlank;
    return {
      kind,
      text: removeColumns(spaceMarkers(line, excess), excess).trimEnd(),
      inList: items.length > 0,
    };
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
  const column = Math.max(indent, fenceColumnOf(lines[0] ?? ''));
  // The first and the last line are the markers of the fence
  const block = lines.slice(0, close + 1).map((line, index) => {
    const kind = index > 0 && index < close ? 'code' : 'open';
    return removeFencedColumns(line, indent, column, kind);
  });
  return [...block, ...lines.slice(close + 1)].join('\n').trim();
}
