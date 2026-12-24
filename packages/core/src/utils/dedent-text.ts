import {
  fenceColumnOf,
  indentWidth,
  type LineReader,
  LIST_MARKERS,
  removeMargin,
} from './indent-columns.js';
import { trimText } from './trim-text.js';

/** The marker of a fence, as on its own line or behind list markers. */
function fenceOf(text: string): string | undefined {
  return /^(?:`{3,}(?=[^`]*$)|~{3,})/.exec(text.replace(LIST_MARKERS, ''))?.[0];
}

/** Where the text behind the first list marker of a line starts. */
function contentColumnOf(line: string): number {
  return indentWidth(line.replace(/\S+/, (marker) => ' '.repeat(marker.length)));
}

/** Whether a line without its indentation is a rule, such as `---` or `* * *`. */
function isRule(text: string): boolean {
  return /^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(text);
}

/** Whether a line has only the characters of a fence marker, and as many or more. */
function isRunOf(marker: string, text: string): boolean {
  return text.startsWith(marker) && !text.replaceAll(marker.charAt(0), '');
}

/** Whether a line starts a block which can't go on with the text of the list item above. */
function startsBlock(text: string): boolean {
  return /^(?:#{1,6}(?:\s|$)|>)/.test(text) || isRule(text) || fenceOf(text) !== undefined;
}

interface OpenFence {
  marker: string;
  /** Where the text of its list item starts, a line in front of it ends the fence */
  item: number;
  /** Its end must start in front of this column */
  limit: number;
}

/** The fence which a line opens, in a list whose text starts at `content` or in none. */
function openedFence(line: string, content: number, margin: number): OpenFence | undefined {
  const text = line.trim();
  const marker = fenceOf(text);
  if (marker === undefined) return undefined;
  if (content === Infinity) return { marker, item: 0, limit: margin + 4 };
  const column = fenceColumnOf(line);
  return { marker, item: LIST_MARKERS.test(text) ? column : content, limit: column + 4 };
}

/**
 * Follow the fences and lists of a text, whose lines are indented by `margin` or more,
 * as far as its indentation needs it.
 */
function createReader(margin: number): LineReader {
  let fence: OpenFence | undefined;
  // Where the text of the outermost list item starts
  let content = Infinity;
  let afterBlank = false;
  return (line) => {
    const text = line.trim();
    const indent = indentWidth(line);
    // A line in front of the item ends its fence too
    const isOutside = fence !== undefined && text !== '' && indent < fence.item;
    if (fence !== undefined && !isOutside) {
      const isCloser = indent < fence.limit && isRunOf(fence.marker, text);
      if (isCloser) fence = undefined;
      return { kind: isCloser ? 'close' : 'code', inList: content < Infinity };
    }
    const isList = LIST_MARKERS.test(text) && !isRule(text);
    const canEnd = isList || afterBlank || isOutside || startsBlock(text);
    if (text && canEnd && indent < content) content = isList ? contentColumnOf(line) : Infinity;
    afterBlank = !text;

    fence = openedFence(line, content, margin);
    return { kind: fence === undefined ? 'text' : 'open', inList: content < Infinity };
  };
}

/**
 * Remove the common indentation of all lines, and nothing else. It is counted in
 * columns, a tab goes to the next tab stop of four.
 *
 * @internal Used by the parser and the prompt targets.
 */
export function dedentLines(lines: readonly string[]): string[] {
  const indents = lines.filter((line) => line.trim()).map(indentWidth);
  // No spread here, a long text has more lines than a call can have arguments
  const margin = indents.reduce((least, indent) => Math.min(least, indent), Infinity);
  return Number.isFinite(margin) ? removeMargin(lines, margin, createReader(margin)) : [...lines];
}

/**
 * Remove the common indentation of all lines and trim the text. The first line
 * keeps what it has more than a line below it, as in `trimText`.
 *
 * The first line counts too, so give it raw text: after a `trim()` the first
 * line has no indentation and nothing is removed from the lines below. White
 * space alone on a line is removed, but not the carriage return of its end.
 *
 * @param text - Text as written in the source
 * @returns Text without its common indentation
 * @internal Used by the resolver and formatters for Markdown bodies.
 */
export function dedentText(text: string): string {
  // A byte order mark is not text, and would count as a line without indentation
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  const moved = dedentLines(lines).map((line, index) =>
    line.trim() ? line : lines[index]?.replaceAll(/[^\r]+/g, '')
  );
  return trimText(moved.join('\n'));
}
