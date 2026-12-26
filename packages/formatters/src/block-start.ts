import { indentWidth } from '@promptscript/core';
import { createLineTracker, isListLine } from './code-fences.js';
import { mapOutsideCodeSpans } from './code-spans.js';
import { mapParagraphs } from './paragraphs.js';

/** The end of a line. Markdown takes a lone carriage return for one too, but the last one ends no line. */
export const LINE_END = /\r?\n|\r(?!$)/;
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
const FOOTNOTE = /^\[\^[^\]\s]+\]:\s/;
/** The label of a link reference, and what is behind it. */
const LINK_REFERENCE = /^\[((?:\\.|[^[\]\\])+)\]:(.*)$/;
const LINK_TITLE = /^(?:"[^"]*"|'[^']*'|\([^()]*\))?$/;
/** A target which is one without a doubt: a scheme, a path or `<...>`. */
const LINK_TARGET = /^(?:[a-z][a-z\d+.-]+:\/\/\S|mailto:\S|<[^<>]*>$|\.{0,2}\/)/i;
/** A label in use: `[a]`, `[a][]` or the last part of `[text][a]`, but not `[a](url)` or `[a]:`. */
const USED_LABEL = /(?<!\\)\[((?:\\.|[^[\]\\])+)\](?!\(|:|\[(?!\]))/g;
/** The address of a link, in which brackets are no label. */
const LINK_ADDRESS = /\]\([^()\n]*\)/g;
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

function startsWithBlockTag(line: string): boolean {
  const tag = /^<\/?([a-z][a-z\d]*)(?:\s|\/?>|$)/i.exec(line)?.[1];
  return tag !== undefined && BLOCK_TAGS.has(tag.toLowerCase());
}

/** Other tags, such as `<b>` or `<rules>`, and HTML which ends on its line can follow a label. */
function opensHtml(line: string): boolean {
  if (startsWithBlockTag(line)) return true;
  return RAW_HTML.some(([open, close]) => open.test(line) && !close.test(line));
}

/** The label and the target of a line which Markdown reads as a link reference. */
function linkReference(line: string): { label: string; target: string } | undefined {
  const [, name = '', link = ''] = LINK_REFERENCE.exec(line) ?? [];
  const label = name.trim();
  const [target = ''] = /^(?:<[^<>]*>|\S+)/.exec(link.trim()) ?? [];
  const title = link.trim().slice(target.length).trim();
  return label && target && LINK_TITLE.test(title) ? { label, target } : undefined;
}

/** A label as Markdown compares it. */
function labelKey(label: string): string {
  return label.trim().replaceAll(/\s+/g, ' ').toLowerCase();
}

/** The labels which the text uses outside of code. None with HTML, where brackets are text. */
function usedLabels(lines: readonly string[]): Set<string> {
  const used = new Set<string>();
  if (lines.some((line) => line.includes('<'))) return used;
  const collect = (part: string): string => {
    for (const [, label = ''] of part.replaceAll(LINK_ADDRESS, '](').matchAll(USED_LABEL)) {
      used.add(labelKey(label));
    }
    return part;
  };
  mapParagraphs(lines, (paragraph) => mapOutsideCodeSpans(paragraph, collect));
  return used;
}

/**
 * Whether the text starts with a footnote or a link reference, which is only one below
 * a blank line. Markdown does not show a link reference, so `[Version]: 1.2.3` is text
 * unless its target is clearly a link or other text uses its label. One such line in the
 * text is enough to leave all of it behind the label.
 */
function startsWithDefinition(lines: readonly string[]): boolean {
  const first = String(lines[0]).trim();
  if (FOOTNOTE.test(first)) return true;
  if (linkReference(first) === undefined) return false;
  const references = lines.flatMap((line) => linkReference(line.trim()) ?? []);
  const unclear = references.filter(({ target }) => !LINK_TARGET.test(target));
  if (unclear.length === 0) return true;
  const labels = new Set(references.map(({ label }) => labelKey(label)));
  // Of two with the same label, Markdown takes the first
  if (labels.size < references.length) return false;
  const used = usedLabels(lines.map((line) => (linkReference(line.trim()) ? '' : line)));
  return unclear.every(({ label }) => used.has(labelKey(label)));
}

/** Whether the first line is text which Markdown would take for a link reference and not show. */
export function isHiddenText(text: string): boolean {
  const lines = text.split(LINE_END);
  const [first = ''] = lines;
  const isReference = indentWidth(first) < 4 && linkReference(first.trim()) !== undefined;
  return isReference && !startsWithDefinition(lines);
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
  const lines = text.split(LINE_END);
  if (lines.length === 1) return undefined;
  const [line = '', second = ''] = lines;
  const first = line.trim();
  // Text on the line above would take these in, or turn into a heading
  const needsBlank =
    indentWidth(line) >= 4 ||
    DASHES.test(first) ||
    EMPTY_ITEM.test(first) ||
    (isListLine(first) && LATER_NUMBER.test(first)) ||
    startsWithDefinition(lines) ||
    startsTable(first, second);
  if (needsBlank) return '\n\n';
  if (interruptsText(first)) return '\n';
  return startsUnderlined(lines) ? '\n\n' : undefined;
}

/** Whether a text is one paragraph, so it can stand in a link or in inline code. */
export function isParagraph(text: string): boolean {
  const lines = text.split(LINE_END).map((line) => line.trim());
  if (lines.length === 1) return true;
  return (
    ownLine(text) === undefined &&
    lines.every((line) => line !== '' && !interruptsText(line)) &&
    !lines.some((line, index) => startsTable(line, lines[index + 1] ?? ''))
  );
}

/** A fence on one line. With more backticks behind it, the line is inline code. */
const OPEN_FENCE = /^(?:`{3,}[^`]*$|~{3})/;
/** The number of a list item, which cannot be escaped in front of its first digit. */
const ITEM_NUMBER = /^(\d{1,9})(?=[.)](?:\s|$))/;
/** A link definition, which is not shown at all. */
const LINK_DEFINITION = /^\[(?:\\.|[^\]\\])+\]:/;

/**
 * A text of one line, as written on a line of its own below a block. It is no block behind
 * other text, so a mark at its start is escaped to stay text. Of a text with more lines, only
 * a line such as `[Version]: 1.2.3` is escaped, which Markdown would not show.
 */
export function plainLine(text: string): string {
  const line = text.trim();
  // The lines below it are then a part of its paragraph, where no link reference can start
  if (LINE_END.test(line))
    return isHiddenText(text) ? text.replace(/^(\s*)\[/, String.raw`$1\[`) : text;
  if (ITEM_NUMBER.test(line)) return line.replace(ITEM_NUMBER, '$1\\');
  // The rest of a fence could open inline code or struck text, which ends in a later value
  if (OPEN_FENCE.test(line))
    return line.replace(/^(?:`+|~+)/, (run) => run.replaceAll(/./g, String.raw`\$&`));
  const isMark =
    isListLine(line) ||
    EMPTY_ITEM.test(line) ||
    line.startsWith('>') ||
    HEADING.test(line) ||
    THEMATIC_BREAK.test(line) ||
    LINK_DEFINITION.test(line) ||
    RAW_HTML.some(([open, close]) => open.test(line) && !close.test(line));
  return isMark ? `\\${line}` : line;
}

/**
 * Whether the text starts with a list, a fence or indented code and has more lines.
 * Only there the indentation of the first line has a meaning.
 */
export function startsWithLevel(text: string): boolean {
  const [line = '', second] = text.split(LINE_END, 2);
  if (second === undefined) return false;
  const first = line.trim();
  return indentWidth(line) >= 4 || isListLine(first) || EMPTY_ITEM.test(first) || FENCE.test(first);
}

/**
 * Whether a list item starts below its `-`: its first line is deeper than a later
 * one, or has only dashes and would make a thematic break with the marker.
 */
export function startsBelowMarker(text: string): boolean {
  const [first = ''] = text.split(LINE_END, 1);
  return /^-[- \t]*-\s*$/.test(first) || (/^[ \t]/.test(text) && startsWithLevel(text));
}

/** Whether a line is a list item of the paragraph. Below prose, a list starts only with one. */
function hasList(paragraph: readonly string[]): boolean {
  return paragraph.some((line, index) =>
    index === 0
      ? isListLine(line) || EMPTY_ITEM.test(line)
      : isListLine(line) && !LATER_NUMBER.test(line)
  );
}

/** A tag alone on its line opens HTML too, but not below or behind other text. */
const LONE_TAG = /^<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?>$/i;

/** Whether HTML of more lines ends on the last one. */
function endsRawHtml(lines: readonly string[], last: string): boolean {
  return RAW_HTML.some(
    ([open, close]) => close.test(last) && lines.some((line) => open.test(line.trim()))
  );
}

/**
 * Whether the last line of a text is in a list, a quote, a heading, a table or another
 * block, which takes in what is written behind it. A fence is no such block here. The
 * text can be written behind other text, unless it starts with a blank line.
 */
export function endsInBlock(text: string): boolean {
  const lines = text.split(LINE_END);
  const track = createLineTracker(lines);
  let start = 0;
  let item: number | undefined;
  for (const [index, line] of lines.entries()) {
    const { kind, content } = track(line, index);
    if (kind !== 'text' || !line.trim()) start = index + 1;
    item = content;
  }
  // The lines below the last blank line or fence
  const indents = lines.slice(start).map(indentWidth);
  const paragraph = lines.slice(start).map((line) => line.trim());
  const last = paragraph.at(-1);
  if (last === undefined) return false;
  const isItem = isListLine(last) || EMPTY_ITEM.test(last);
  return (
    (isItem ? hasList(paragraph) : item !== undefined) ||
    (Number(indents[0]) >= 4 && Number(indents.at(-1)) >= 4) ||
    /^(?:>|#{1,6}(?:\s|$))/.test(last) ||
    THEMATIC_BREAK.test(last) ||
    (paragraph.length > 1 && HEADING_UNDERLINE.test(last)) ||
    FOOTNOTE.test(String(paragraph[0])) ||
    (startsWithDefinition(paragraph) &&
      paragraph.every((line) => linkReference(line) !== undefined)) ||
    endsRawHtml(lines, last) ||
    (start > 0 && LONE_TAG.test(String(paragraph[0]))) ||
    paragraph.some(
      (line, index) => startsWithBlockTag(line) || startsTable(paragraph[index - 1] ?? '', line)
    )
  );
}
