import {
  indentWidth,
  type LineReader,
  LIST_MARKERS,
  removeMargin,
  widthOf,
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

/** Follow the fences and lists of a text as far as its indentation needs it. */
function createReader(): LineReader {
  let fence: string | undefined;
  // Where the text of the outermost list item starts
  let content = Infinity;
  let afterBlank = false;
  return (line) => {
    const text = line.trim();
    if (fence !== undefined) {
      const isCloser = text.startsWith(fence) && !text.replaceAll(fence.charAt(0), '');
      if (isCloser) fence = undefined;
      return { kind: isCloser ? 'close' : 'code', inList: content < Infinity };
    }
    const isList = LIST_MARKERS.test(text);
    if (text && (isList || afterBlank) && indentWidth(line) < content) {
      content = isList ? contentColumnOf(line) : Infinity;
    }
    afterBlank = !text;
    fence = fenceOf(text);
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
  const indents = lines
    .filter((line) => line.trim())
    .map((line) => widthOf(line.slice(0, line.search(/[^ \t]/))));
  // No spread here, a long text has more lines than a call can have arguments
  const margin = indents.reduce((least, indent) => Math.min(least, indent), Infinity);
  return Number.isFinite(margin) ? removeMargin(lines, margin, createReader()) : [...lines];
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
