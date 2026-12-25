import { indentWidth } from '@promptscript/core';
import { isListLine } from './code-fences.js';

const FENCE = /^(?:```|~~~)/;
const EMPTY_ITEM = /^(?:[-+*]|\d{1,9}[.)])$/;
/** A thematic break which would make a heading of the text above. */
const DASHES = /^-{3,}$/;
/** A list which does not count from one. The number of a list line has at most nine digits. */
const LATER_NUMBER = /^0*(?:[2-9]|[1-9]\d+|0(?=[.)]))[.)]\s/;
const HEADING = /^#{1,6}(?:\s|$)/;
const THEMATIC_BREAK = /^([-*_])(?:[ \t]*\1){2,}$/;
const HEADING_UNDERLINE = /^(?:=+|-+)$/;
const DELIMITER_CELL = /^:?-+:?$/;
/** The tags which open an HTML block of CommonMark, also below text. */
const BLOCK_TAGS = new Set(
  (
    'address article aside base basefont blockquote body caption center col colgroup dd details ' +
    'dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 ' +
    'head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option ' +
    'p param search section summary table tbody td tfoot th thead title tr track ul'
  ).split(' ')
);
/** HTML which goes on over blank lines until its end. */
const RAW_HTML: readonly (readonly [RegExp, RegExp])[] = [
  [/^<(?:pre|script|style|textarea)(?:[\s>]|$)/i, /<\/(?:pre|script|style|textarea)>/i],
  [/^<!--/, /--!?>/],
  [/^<\?/, /\?>/],
  [/^<!\[CDATA\[/, /\]\]>/],
];

/** Other tags, such as `<b>` or `<rules>`, and HTML which ends on its line can follow a label. */
function opensHtml(line: string): boolean {
  const tag = /^<\/?([a-z][a-z\d]*)(?:\s|\/?>|$)/i.exec(line)?.[1];
  if (tag && BLOCK_TAGS.has(tag.toLowerCase())) return true;
  return RAW_HTML.some(([open, close]) => open.test(line) && !close.test(line));
}

/** Whether a line starts a block, also right below a line of text. */
function interruptsText(line: string): boolean {
  return (
    (isListLine(line) && !LATER_NUMBER.test(line)) ||
    line.startsWith('>') ||
    FENCE.test(line) ||
    HEADING.test(line) ||
    THEMATIC_BREAK.test(line) ||
    opensHtml(line)
  );
}

function tableCells(line: string): string[] {
  const row = line.replaceAll(/\\./g, '__').trim();
  return row
    .slice(row.startsWith('|') ? 1 : 0, row.endsWith('|') ? -1 : row.length)
    .split('|')
    .map((cell) => cell.trim());
}

/** Whether a table starts the text. A label would add a cell to its header. */
function startsTable(first: string, second: string): boolean {
  if (!first.includes('|')) return false;
  const delimiter = tableCells(second);
  return (
    delimiter.every((cell) => DELIMITER_CELL.test(cell)) &&
    delimiter.length === tableCells(first).length
  );
}

/** Whether the first paragraph is a heading, underlined with `===` or `---`. */
function startsUnderlined(lines: readonly string[]): boolean {
  for (const line of lines.slice(1)) {
    const text = line.trim();
    if (indentWidth(line) < 4 && HEADING_UNDERLINE.test(text)) return true;
    if (!text || interruptsText(text)) return false;
  }
  return false;
}

/**
 * The line breaks in front of a text which has to start on a line of its own: a
 * fence, a list, a heading, a table or another Markdown block with more lines
 * below. Undefined for other texts, and for a text of one line.
 */
export function ownLine(text: string): '\n' | '\n\n' | undefined {
  const lines = text.split('\n');
  if (lines.length === 1) return undefined;
  const [line = '', second = ''] = lines;
  const first = line.trim();
  // Text on the line above would take these in, or turn into a heading
  const needsBlank =
    indentWidth(line) >= 4 ||
    DASHES.test(first) ||
    EMPTY_ITEM.test(first) ||
    (isListLine(first) && LATER_NUMBER.test(first)) ||
    startsTable(first, second);
  if (needsBlank) return '\n\n';
  if (interruptsText(first)) return '\n';
  return startsUnderlined(lines) ? '\n\n' : undefined;
}

/**
 * Whether the text starts with a list, a fence or indented code and has more lines.
 * Only there the indentation of the first line has a meaning.
 */
export function startsWithLevel(text: string): boolean {
  const [line = '', second] = text.split('\n', 2);
  if (second === undefined) return false;
  const first = line.trim();
  return indentWidth(line) >= 4 || isListLine(first) || EMPTY_ITEM.test(first) || FENCE.test(first);
}

/**
 * Whether a list item starts below its `-`: its first line is deeper than a later
 * one, or has only dashes and would make a thematic break with the marker.
 */
export function startsBelowMarker(text: string): boolean {
  const [first = ''] = text.split('\n', 1);
  return /^-[- \t]*-\s*$/.test(first) || (/^[ \t]/.test(text) && startsWithLevel(text));
}
