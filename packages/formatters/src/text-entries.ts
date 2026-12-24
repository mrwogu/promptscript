import { fenceColumnOf, indentWidth, removeFencedColumns, widthOf } from '@promptscript/core';
import { createIndentCleaner, fenceMarker, type TextLine } from './code-fences.js';
import { stripListMarker } from './list-item.js';

interface TextEntry {
  lines: string[];
  /** The column where the text of its list item starts, when the line is one. */
  content: number;
  /** The columns of the marker, which is not in the entry. */
  removed: number;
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
  const source = text.split('\n');
  const clean = createIndentCleaner(source);
  const entries: TextEntry[] = [];
  let blanks: string[] = [];
  let fence = { count: 0, column: 0 };

  const add = (entry: TextEntry, { kind, text: line, indented }: TextLine): void => {
    const isInItem = indentWidth(line) >= entry.content;
    // The code and the closer of a fence move as its opener does
    const isInFence = kind === 'close' || (kind === 'code' && !indented);
    const count = isInItem ? entry.removed : 0;
    if (kind === 'open') fence = { count, column: fenceColumnOf(line) };
    const columns = isInFence ? fence.count : count;
    const isCode = isInFence && kind === 'code';
    entry.lines.push(...blanks, removeFencedColumns(line, columns, fence.column, isCode));
  };

  for (const [index, sourceLine] of source.entries()) {
    const line = clean(sourceLine, index);
    if (!line.text && line.kind === 'text') {
      blanks.push('');
      continue;
    }
    const entry = entries.at(-1);
    if (entry && belongsTo(entry, line)) {
      add(entry, line);
    } else {
      const head = readLine(line.text.trim());
      const columns = itemColumns(line.text);
      if (head) entries.push({ lines: [head], ...columns });
      if (line.kind === 'open') {
        fence = { count: columns.removed, column: fenceColumnOf(line.text) };
      }
    }
    blanks = [];
  }
  return entries.map(({ lines }) => lines.join('\n'));
}

/** Whether a line is code, or a part of the list item which the entry is. */
function belongsTo(entry: TextEntry, { kind, text, indented }: TextLine): boolean {
  if (indented || kind === 'code' || kind === 'close') return true;
  const opensFence = kind === 'open' && fenceMarker(text) !== undefined;
  return opensFence || indentWidth(text) >= entry.content;
}

function itemColumns(line: string): { content: number; removed: number } {
  const marker = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(line)?.[0];
  if (marker === undefined) return { content: Infinity, removed: 0 };
  const content = widthOf(marker);
  return { content, removed: stripListMarker(marker) === '' ? content : 0 };
}
