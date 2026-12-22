import { fenceAfter } from './markdown-fence.js';

const BULLET = /^([-*+]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
/** Lines that start a block of their own, so they are never joined to the line before. */
const BLOCK_START = /^(?:#{1,6}(?:\s|$)|>|<|\||```|~~~|=+$)/;
const THEMATIC_BREAK = /^(?:-{3,}|\*{3,}|_{3,})$/;
const TABLE_DELIMITER = /^[|: -]+$/;
const HARD_BREAK = /(?: {2}|\\)$/;
const CODE_INDENT = 4;

interface SourceLine {
  /** The line with leading tabs expanded to spaces. */
  raw: string;
  indent: number;
  text: string;
  /** Inside a code fence, including the closing line. */
  verbatim: boolean;
  table: boolean;
}

interface OpenItem {
  lines: string[];
  /** Indent of the bullet, or null for a paragraph. */
  bullet: number | null;
  /** Source column of the item text. It is removed from continuation lines. */
  column: number;
  /** Indent of continuation lines in the emitted item. */
  pad: string;
  /** Whether soft-wrapped text may be joined to the last line. */
  open: boolean;
}

interface SplitState {
  items: (string | null)[];
  current: OpenItem | null;
  blanks: number;
  /** Smallest bullet indent. Only bullets at this indent start a new item. */
  base: number;
}

function isDelimiterRow(text: string): boolean {
  return text.includes('|') && text.includes('-') && TABLE_DELIMITER.test(text);
}

function readLines(content: string): SourceLine[] {
  let fence: string | null = null;
  const lines = content.split(/\r?\n/).map((line): SourceLine => {
    const raw = line.replace(/^[ \t]+/, (space) => space.replaceAll('\t', '    '));
    const text = raw.trim();
    const verbatim = fence !== null;
    fence = fenceAfter(line, fence);
    return { raw, indent: raw.length - raw.trimStart().length, text, verbatim, table: false };
  });
  lines.forEach((line, index) => {
    if (line.verbatim) return;
    const hasPipe = line.text.includes('|');
    line.table =
      line.text.startsWith('|') ||
      isDelimiterRow(line.text) ||
      (hasPipe && isDelimiterRow(lines[index + 1]?.text ?? '')) ||
      (hasPipe && lines[index - 1]?.table === true);
  });
  return lines;
}

function isThematicBreak(line: SourceLine): boolean {
  return THEMATIC_BREAK.test(line.text.replaceAll(/[ \t]/g, ''));
}

function acceptsText(line: SourceLine, text: string): boolean {
  return !line.table && !BLOCK_START.test(text) && !HARD_BREAK.test(line.raw);
}

function flush(state: SplitState): void {
  const item = state.current;
  state.current = null;
  if (!item) return;
  const start = item.lines.findIndex((line) => line !== '');
  if (start < 0) return;
  const [first, ...rest] = item.lines.slice(start);
  const padded = rest.map((line) => (line === '' ? '' : item.pad + line));
  state.items.push([first, ...padded].join('\n'));
}

function startItem(state: SplitState, line: SourceLine): void {
  flush(state);
  const bullet = line.indent <= state.base ? BULLET.exec(line.text) : null;
  if (!bullet) {
    state.current = {
      lines: [line.text],
      bullet: null,
      column: line.indent,
      pad: '  ',
      open: acceptsText(line, line.text),
    };
    return;
  }
  const [, marker = '', space = ' ', rest = ''] = bullet;
  const ordered = /\d/.test(marker);
  state.current = {
    lines: [ordered ? `${marker} ${rest}` : rest],
    bullet: line.indent,
    column: line.indent + marker.length + (space.length > CODE_INDENT ? 1 : space.length),
    pad: ' '.repeat(ordered ? marker.length + 3 : 2),
    open: acceptsText(line, rest),
  };
}

function belongsTo(state: SplitState, item: OpenItem, line: SourceLine): boolean {
  if (item.bullet === null) {
    const base = Number.isFinite(state.base) ? state.base : 0;
    const startsList = line.indent <= state.base && BULLET.test(line.text);
    return !startsList && (state.blanks === 0 || line.indent >= base + CODE_INDENT);
  }
  if (line.indent > item.bullet) return true;
  // A lazy continuation line of the bullet.
  const plain = !line.table && !BLOCK_START.test(line.text) && !BULLET.test(line.text);
  return state.blanks === 0 && item.open && plain;
}

function continueItem(state: SplitState, item: OpenItem, line: SourceLine): void {
  const rel = line.raw.slice(Math.min(line.indent, item.column));
  const isCode = rel.length - rel.trimStart().length >= CODE_INDENT;
  const last = item.lines.length - 1;
  const joins =
    item.open &&
    state.blanks === 0 &&
    item.lines[last] !== '' &&
    !isCode &&
    !line.table &&
    !BLOCK_START.test(line.text) &&
    !BULLET.test(line.text);
  if (joins) {
    item.lines[last] = `${item.lines[last]} ${rel.trimStart()}`;
  } else {
    if (state.blanks > 0) item.lines.push('');
    item.lines.push(rel);
  }
  item.open = !isCode && acceptsText(line, line.text);
}

function addLine(state: SplitState, line: SourceLine): void {
  const item = state.current;
  if (line.verbatim && item) {
    const code = line.raw.slice(Math.min(line.indent, item.column));
    item.lines.push(line.text === '' ? '' : code);
    item.open = false;
    return;
  }
  if (line.text === '') {
    state.blanks++;
    return;
  }
  if (isThematicBreak(line)) {
    const nested = item !== null && line.indent > (item.bullet ?? state.base);
    if (!nested) {
      flush(state);
      state.items.push(null);
    }
  } else if (item && belongsTo(state, item, line)) {
    continueItem(state, item, line);
  } else {
    startItem(state, line);
  }
  state.blanks = 0;
}

/**
 * Split Markdown into list items. Bullets at the smallest indent and prose paragraphs
 * start items. Everything nested stays in its item. A thematic break is returned as null.
 */
export function splitMarkdownItems(content: string): (string | null)[] {
  const lines = readLines(content);
  const indents = lines
    .filter((line) => !line.verbatim && !isThematicBreak(line) && BULLET.test(line.text))
    .map((line) => line.indent);
  const state: SplitState = { items: [], current: null, blanks: 0, base: Math.min(...indents) };
  for (const line of lines) addLine(state, line);
  flush(state);
  return state.items;
}
