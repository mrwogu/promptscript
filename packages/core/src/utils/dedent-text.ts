import {
  indentOf,
  indentWidth,
  isRunOf,
  type LineReader,
  LIST_MARKERS,
  removeCodeColumns,
  removeMargin,
  widthOf,
} from './indent-columns.js';
import { trimText } from './trim-text.js';

/** The marker of a fence, as on its own line or behind list markers. */
function fenceOf(text: string): string | undefined {
  return /^(?:`{3,}(?=[^`]*$)|~{3,})/.exec(text.replace(LIST_MARKERS, ''))?.[0];
}

/** The columns behind each list marker of a line, where the texts of its items start. */
function itemColumnsOf(line: string): number[] {
  const markers = LIST_MARKERS.exec(line.slice(indentOf(line)))?.[0] ?? '';
  let column = indentWidth(line);
  return markers.split(/(?<=[ \t])(?![ \t])/).map((marker) => {
    column = widthOf(marker, column);
    return column;
  });
}

const HTML_BLOCK_TAGS = [
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details',
  'dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header',
  'hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param',
  'pre|script|search|section|style|summary|table|tbody|td|textarea|tfoot|th|thead|title|tr',
  'track|ul',
].join('|');
/** The start of an HTML block which ends a paragraph. Other tags are part of its text. */
const HTML_BLOCK = new RegExp(String.raw`^<(?:[?!]|/?(?:${HTML_BLOCK_TAGS})(?:\s|/?>|$))`, 'i');

/** Whether a line without its indentation is a rule, such as `---` or `* * *`. */
function isRule(text: string): boolean {
  return /^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(text);
}

/** Whether a line starts a block which can't go on with the text of the list item above. */
function startsBlock(text: string): boolean {
  return (
    /^(?:#{1,6}(?:\s|$)|>)/.test(text) ||
    isRule(text) ||
    fenceOf(text) !== undefined ||
    HTML_BLOCK.test(text)
  );
}

/** Whether a line which is not below a paragraph is deep enough for code, in its `item` or outside. */
function isIndentedCode(line: string, margin: number, item: number | undefined): boolean {
  if (item !== undefined) return indentWidth(line) >= item + 4;
  return indentWidth(removeCodeColumns(line, margin)) >= 4;
}

/**
 * Follow the fences and lists of a text, whose lines are indented by `margin` or more,
 * as far as its indentation needs it.
 */
function createReader(margin: number): LineReader {
  // The marker of the open fence, and where the text of its list item starts
  let fence: { marker: string; item: number } | undefined;
  // Where the texts of the open list items start
  let items: number[] = [];
  let afterParagraph = false;
  return (line) => {
    const text = line.trim();
    const indent = indentWidth(line);
    // A line in front of the item ends its fence too
    if (fence !== undefined && (!text || indent >= fence.item)) {
      const isCloser = indent < fence.item + 4 && isRunOf(fence.marker, text);
      if (isCloser) fence = undefined;
      return { kind: isCloser ? 'close' : 'code', inList: items.length > 0 };
    }
    const isList = LIST_MARKERS.test(text) && !isRule(text);
    const isBlock = startsBlock(text);
    const isBelowParagraph = afterParagraph;
    // The next line of a paragraph stays in its item, however it is indented
    if (text && (isList || isBlock || !isBelowParagraph)) {
      items = items.filter((column) => column <= indent);
    }
    if (isList) items = [...items, ...itemColumnsOf(line)];
    const item = items.at(-1);
    const isText = isList || isBelowParagraph || !isIndentedCode(line, margin, item);
    afterParagraph = text !== '' && isText && !startsBlock(text.replace(LIST_MARKERS, ''));

    const marker = fenceOf(text);
    fence = marker === undefined ? undefined : { marker, item: item ?? margin };
    // Nor is a line right below a paragraph indented code
    const inList = items.length > 0 || isBelowParagraph;
    return { kind: fence === undefined ? 'text' : 'open', inList };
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
