import {
  LIST_MARKERS,
  fenceColumnOf,
  indentWidth,
  removeFencedColumns,
  widthOf,
} from '@promptscript/core';
import { createIndentCleaner, fenceMarker, isListLine, type TextLine } from './code-fences.js';
import { stripListMarker } from './list-item.js';
import { blockText } from './node-text.js';

interface SourceLine extends TextLine {
  /** Set on a line of a fence without a closer. It is an entry of its own and takes no lines. */
  isAlone?: boolean;
}

interface TextEntry {
  lines: string[];
  /** The column where the text of its list item starts, when the line is one. */
  content: number;
  /** The columns of the marker, which is not in the entry. */
  removed: number;
  /** Whether it is a line of indented code with no item above it. */
  isCode: boolean;
}

/**
 * Split a text into entries, one for each line. Code, and the lines which belong to
 * the list item above them, stay in the entry above.
 *
 * @param readLine - The entry of a line, empty when the line is none
 */
export function textEntries(
  text: string,
  readLine: (line: string) => string = stripListMarker
): string[] {
  const entries: TextEntry[] = [];
  /** The entry which can take the next line. */
  let entry: TextEntry | undefined;
  let blanks: string[] = [];
  let fence = { count: 0, column: 0 };

  const add = (target: TextEntry, { kind, text: line, indented }: SourceLine): void => {
    const isInItem = indentWidth(line) >= target.content;
    // The code and the closer of a fence move as its opener does
    const isInFence = kind === 'close' || (kind === 'code' && !indented);
    const count = isInItem ? target.removed : 0;
    if (kind === 'open') fence = { count, column: fenceColumnOf(line) };
    const columns = isInFence ? fence.count : count;
    const isCode = isInFence && kind === 'code';
    for (const blank of blanks) target.lines.push(blank);
    target.lines.push(removeFencedColumns(line, columns, fence.column, isCode));
  };

  const start = (line: SourceLine, head: string): TextEntry => {
    const columns = itemColumns(line);
    if (line.kind === 'open') {
      fence = { count: columns.removed, column: fenceColumnOf(line.text) };
    }
    const started = { lines: [head], ...columns, isCode: line.indented === true };
    entries.push(started);
    return started;
  };

  for (const line of readLines(text)) {
    if (!line.text && line.kind === 'text') {
      blanks.push('');
      continue;
    }
    const head = readLine(line.text.trim());
    // A line of text which is no entry ends the one above
    const isPart = line.kind !== 'text' || head !== '';
    if (isPart && entry && belongsTo(entry, line)) add(entry, line);
    else entry = head ? start(line, head) : undefined;
    blanks = [];
  }
  return entries.map(({ lines }) => lines.join('\n'));
}

/**
 * The values of a text which has one on each line. Code is no list of values, so a
 * fence stays with the value above. A text which starts with code is one value, and
 * so is a list with other markers than dashes when it has a fence.
 */
export function textValues(text: string): string[] {
  const lines = readLines(text);
  if (lines.find((line) => line.text)?.indented) return [blockText(text)];
  if (lines.some((line) => line.kind !== 'text')) {
    return lines.some(isOtherItem) ? [blockText(text)] : textEntries(text);
  }
  return lines.map((line) => stripListMarker(line.text.trim())).filter((line) => line.length > 0);
}

/** Whether a line is an item of a list which keeps its marker, such as `1. a`. */
function isOtherItem({ kind, text }: SourceLine): boolean {
  const line = text.trim();
  return (kind === 'text' || kind === 'open') && isListLine(line) && stripListMarker(line) === line;
}

/** The lines of a text. A fence without a closer is none, so its lines are text at the margin. */
function readLines(text: string): SourceLine[] {
  const source = text.split('\n');
  const clean = createIndentCleaner(source);
  const lines: SourceLine[] = source.map((line, index) => clean(line, index));
  let isClosed = false;
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index] as SourceLine;
    const isInFence = line.kind === 'open' || (line.kind === 'code' && !line.indented);
    if (isInFence && !isClosed) {
      lines[index] = { kind: 'text', text: line.text.trim(), inList: false, isAlone: true };
    }
    if (line.kind !== 'code' || line.indented) isClosed = line.kind === 'close';
  }
  return lines;
}

/** Whether a line is code, or a part of the list item which the entry is. */
function belongsTo(entry: TextEntry, { kind, text, indented }: TextLine): boolean {
  if (indented) return !entry.isCode;
  if (kind === 'code' || kind === 'close') return true;
  // Without a closer a marker is text, which would open a fence in the item
  if (fenceMarker(text) !== undefined) return kind === 'open';
  return indentWidth(text) >= entry.content;
}

/** The columns of a list item. A fence without a closer has none, or it would take lines as code. */
function itemColumns({ kind, text, isAlone }: SourceLine): { content: number; removed: number } {
  const marker = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(text)?.[0];
  const isLoneFence = kind === 'text' && fenceMarker(text.replace(LIST_MARKERS, '')) !== undefined;
  if (marker === undefined || isAlone || isLoneFence) return { content: Infinity, removed: 0 };
  const content = widthOf(marker);
  return { content, removed: stripListMarker(marker) === '' ? content : 0 };
}
