/**
 * The list markers at the start of a line without its indentation.
 *
 * @internal Shared by dedentText and the formatters.
 */
export const LIST_MARKERS = /^(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)+/;

/**
 * The column behind a text. A tab goes to the next tab stop of four.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function widthOf(text: string, start = 0): number {
  let column = start;
  for (const char of text) column += char === '\t' ? 4 - (column % 4) : 1;
  return column;
}

/**
 * Width of the indentation of a line in columns.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function indentWidth(line: string): number {
  return widthOf(line.slice(0, indentOf(line)));
}

/**
 * The column of a fence, which can stand behind list markers.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function fenceColumnOf(line: string): number {
  const text = line.slice(indentOf(line));
  const markers = LIST_MARKERS.exec(text)?.[0] ?? '';
  return widthOf(line.slice(0, indentOf(line) + markers.length));
}

/**
 * Remove columns from the indentation of a text line, tabs become spaces.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function removeColumns(line: string, count: number): string {
  if (count === 0) return line;
  return ' '.repeat(Math.max(0, indentWidth(line) - count)) + line.slice(indentOf(line));
}

/**
 * Remove columns from the indentation of a code line. The tabs behind them stay.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function removeCodeColumns(line: string, count: number): string {
  const limit = indentOf(line);
  let index = 0;
  let column = 0;
  while (index < limit) {
    const next = widthOf(line.charAt(index), column);
    if (next > count) break;
    column = next;
    index++;
  }
  // A tab across the margin is counted from its place in the line
  const isCut = index < limit && column < count;
  return isCut ? removeColumns(line, count) : line.slice(index);
}

/**
 * Write the tabs behind the list markers of a line as spaces before the line moves
 * left by `count` columns. Unless it moves by whole tab stops, such a tab would
 * reach another column than the lines of its item.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function expandMarkerTabs(line: string, count: number): string {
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

/**
 * Move a line that is not code left by `count` columns. Its tabs stay if they still fit.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function removeTextColumns(line: string, count: number): string {
  const spaced = expandMarkerTabs(line, count);
  const moved = removeCodeColumns(spaced, count);
  const isExact = indentWidth(moved) === Math.max(0, indentWidth(line) - count);
  return isExact ? moved : removeColumns(spaced, count);
}

/**
 * Move a code line of a fence at `column` left by `count` columns. Tabs behind the
 * column are code. Moved by no whole tab stops they would stand elsewhere, so the
 * line is split at the column, and what is left of a tab there becomes spaces.
 * The markers of the fence only move.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function removeFencedColumns(
  line: string,
  count: number,
  column: number,
  isCode = true
): string {
  if (!isCode) return removeTextColumns(line, count);
  if (count % 4 === 0 || column < count || indentWidth(line) < column) {
    return removeCodeColumns(line, count);
  }
  let index = 0;
  let width = 0;
  while (width < column) width = widthOf(line.charAt(index++), width);
  return ' '.repeat(width - count) + line.slice(index);
}

/**
 * Number of spaces and tabs at the start of a line. Other white space, such as a
 * no-break space, is text in Markdown.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function indentOf(line: string): number {
  return /^[ \t]*/.exec(line)?.[0].length ?? 0;
}

/**
 * Whether a line has only the characters of a fence marker, and as many or more.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function isRunOf(marker: string, text: string): boolean {
  return text.startsWith(marker) && !text.replaceAll(marker.charAt(0), '');
}

/**
 * What a line is to its indentation.
 *
 * @internal Shared by dedentText and the formatters.
 */
export type LineReader = (
  line: string,
  index: number
) => { kind: 'open' | 'close' | 'code' | 'text'; inList: boolean };

/**
 * Move all lines left by `margin` columns. The tabs of code stay, in a fence and
 * in the indented code outside a list, unless the margin ends inside a tab.
 *
 * @internal Shared by dedentText and the formatters.
 */
export function removeMargin(lines: readonly string[], margin: number, read: LineReader): string[] {
  if (margin === 0) return [...lines];
  let column = 0;
  let marker = '';
  return lines.map((line, index) => {
    const { kind, inList } = read(line, index);
    if (kind === 'open') {
      column = fenceColumnOf(line);
      marker = /`{3,}|~{3,}/.exec(line)?.[0] ?? '';
    }
    if (kind === 'text' && !inList) return removeCodeColumns(line, margin);
    // A marker which is too deep to end the fence must stay so
    const isCode = kind === 'code' && !isRunOf(marker, line.trim());
    return removeFencedColumns(line, margin, column, isCode);
  });
}
