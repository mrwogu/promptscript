import { scanLines, type LineState } from './markdown-fence.js';

const BULLET = /^([-*+]|\d{1,9}[.)])(?:([ \t]+)([^ \t].*)?)?$/;
/** Lines that start a block of their own, so they are never joined to the line before. */
const BLOCK_START = /^(?:#{1,6}(?:\s|$)|>|<|\||```|~~~|=+$|\[[^\]]*\]:\s)/;
const FENCE = /^(?:`{3}|~{3})/;
const THEMATIC_BREAK = /^(?:-{3,}|\*{3,}|_{3,})$/;
const TABLE_DELIMITER = /^[|: -]+$/;
const HARD_BREAK = /(?: {2}|\\)$/;
const CODE_INDENT = 4;

interface SourceLine {
  /** The line as written. */
  source: string;
  /** The line with leading tabs expanded to spaces. */
  raw: string;
  indent: number;
  text: string;
  /** Inside a code fence, including the closing line. */
  verbatim: boolean;
  table: boolean;
  /** Opens a code fence, or is a comment with only comments between it and such a line. */
  startsFence: boolean;
}

interface OpenItem {
  lines: string[];
  /** Indent of the bullet, or null for a paragraph. */
  bullet: number | null;
  /** Source column of the item text. It is removed from continuation lines. */
  column: number;
  /**
   * Indent of continuation lines in the emitted item. The formatters indent them by the bullet,
   * so only the marker of an ordered item is left to add.
   */
  pad: string;
  /** Whether soft-wrapped text may be joined to the last line. */
  open: boolean;
  /** Whether the last line belongs to an indented code block. */
  code: boolean;
  /** Columns to remove from the lines of a fence. A fence can start left of the item text. */
  fenceColumn: number;
}

/** A list item, or a paragraph that stands between lists. */
export interface MarkdownItem {
  text: string;
  isBullet: boolean;
}

interface SplitState {
  items: (MarkdownItem | null)[];
  current: OpenItem | null;
  blanks: number;
}

function isDelimiterRow(text: string): boolean {
  return text.includes('|') && text.includes('-') && TABLE_DELIMITER.test(text);
}

function markFenceStarts(lines: SourceLine[], states: LineState[]): void {
  let startsFence = false;
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]!;
    if (line.verbatim || line.text === '') continue;
    const { open } = states[index]!;
    const isComment = line.text.startsWith('<!--') && (open || line.text.endsWith('-->'));
    if (!isComment) startsFence = open && FENCE.test(line.text);
    line.startsFence = startsFence;
  }
}

function readLines(content: string): SourceLine[] {
  const sourceLines = content.split(/\r?\n/);
  const states = scanLines(sourceLines);
  const lines = sourceLines.map((line, index): SourceLine => {
    const raw = line.replace(/^[ \t]+/, (space) => space.replaceAll('\t', '    '));
    const text = raw.trim();
    return {
      source: line,
      raw,
      indent: raw.length - raw.trimStart().length,
      text,
      verbatim: states[index]!.inside,
      table: false,
      startsFence: false,
    };
  });
  markFenceStarts(lines, states);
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

/** Remove the indent of the surrounding item, but keep the other tabs of the code. */
function stripColumns(source: string, columns: number): string {
  let width = 0;
  let index = 0;
  while (width < columns && (source[index] === ' ' || source[index] === '\t')) {
    width += source[index] === '\t' ? CODE_INDENT : 1;
    index++;
  }
  return ' '.repeat(Math.max(width - columns, 0)) + source.slice(index);
}

/** The code indent is written as spaces, or a tab behind the item indent would lose it. */
function codeLine(source: string, column: number): string {
  return ' '.repeat(CODE_INDENT) + stripColumns(source, column + CODE_INDENT);
}

function flush(state: SplitState): void {
  const item = state.current;
  state.current = null;
  if (!item) return;
  const start = item.lines.findIndex((line) => line !== '');
  if (start < 0) return;
  const [first, ...rest] = item.lines.slice(start);
  const padded = rest.map((line) => (line === '' ? '' : item.pad + line));
  const text = [first, ...padded].join('\n').trimEnd();
  state.items.push({ text, isBullet: item.bullet !== null });
}

/** Two trailing spaces are a hard line break, so they stay on the line. */
function withBreak(line: SourceLine, text: string): string {
  return line.raw.endsWith('  ') ? `${text}  ` : text;
}

function startParagraph(line: SourceLine): OpenItem {
  // After a blank line, four spaces make a code block. Its indent is part of it.
  const code = line.indent >= CODE_INDENT;
  const column = code ? line.indent - CODE_INDENT : line.indent;
  return {
    lines: [code ? line.raw : withBreak(line, line.text)],
    bullet: null,
    column,
    fenceColumn: column,
    pad: '',
    open: !code && acceptsText(line, line.text),
    code,
  };
}

function startBullet(line: SourceLine, bullet: RegExpExecArray): OpenItem {
  const [, marker = '', space = ' ', rest = ''] = bullet;
  const ordered = /\d/.test(marker);
  // With more than four spaces, the text is a code block behind the marker.
  const code = space.length > CODE_INDENT;
  const column = line.indent + marker.length + (code ? 1 : space.length);
  const text = withBreak(line, code ? `${' '.repeat(space.length - 1)}${rest}` : rest);
  return {
    lines: [ordered ? `${marker} ${text}` : text],
    bullet: line.indent,
    column,
    fenceColumn: column,
    pad: ordered ? ' '.repeat(marker.length + 1) : '',
    open: !code && acceptsText(line, rest),
    code,
  };
}

function startItem(state: SplitState, line: SourceLine): void {
  const level = state.current?.bullet ?? null;
  flush(state);
  const bullet = BULLET.exec(line.text);
  if (!bullet) {
    state.current = startParagraph(line);
    return;
  }
  const item = startBullet(line, bullet);
  // A sibling with one stray space stays on the level of its list.
  if (level !== null && line.indent === level + 1) item.bullet = level;
  state.current = item;
}

function belongsTo(state: SplitState, item: OpenItem, line: SourceLine): boolean {
  if (item.bullet === null) {
    // A list ends the paragraph, whatever its indent is.
    const isCode = line.indent >= item.column + CODE_INDENT;
    if (item.code) return isCode || (state.blanks === 0 && !BULLET.test(line.text));
    const startsList = BULLET.test(line.text) && !isCode;
    return !startsList && (state.blanks === 0 || isCode);
  }
  // Code below an item is often written without the indent that it needs.
  if (line.startsFence) return true;
  // A deeper line is nested. A bullet needs two columns more, one space is a slip.
  const needed = BULLET.test(line.text) ? 2 : 1;
  if (line.indent >= item.bullet + needed) return true;
  // A lazy continuation line of the bullet.
  const plain = !line.table && !BLOCK_START.test(line.text) && !BULLET.test(line.text);
  return state.blanks === 0 && item.open && plain;
}

/** Indented code after a blank line, or a further line of it. */
function isCodeLine(state: SplitState, item: OpenItem | null, line: SourceLine): boolean {
  if (!item) return false;
  return line.indent >= item.column + CODE_INDENT && (state.blanks > 0 || item.code);
}

function continueItem(state: SplitState, item: OpenItem, line: SourceLine): void {
  const rel = line.raw.slice(Math.min(line.indent, item.column));
  // Only a blank line starts a code block. Deep indent alone is a wrapped line.
  const deep = rel.length - rel.trimStart().length >= CODE_INDENT;
  const isCode = deep && (state.blanks > 0 || item.code);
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
    // Inside code every blank line counts, between paragraphs one is enough.
    const blanks = isCode && item.code ? state.blanks : Math.min(state.blanks, 1);
    for (let count = 0; count < blanks; count++) item.lines.push('');
    item.lines.push(isCode ? codeLine(line.source, item.column) : rel);
  }
  item.fenceColumn = joins ? item.column : Math.min(line.indent, item.column);
  item.code = isCode;
  item.open = !isCode && acceptsText(line, line.text);
}

function addLine(state: SplitState, line: SourceLine): void {
  const item = state.current;
  if (line.verbatim && item) {
    const code = stripColumns(line.source, item.fenceColumn);
    item.lines.push(line.text === '' ? '' : code);
    item.open = false;
    return;
  }
  if (line.text === '') {
    state.blanks++;
    return;
  }
  if (isThematicBreak(line) && !isCodeLine(state, item, line)) {
    const nested = item !== null && line.indent > (item.bullet ?? item.column);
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
 * Split Markdown into list items. Bullets and prose paragraphs start items. Everything nested stays in its item. A thematic break is returned as null.
 */
export function splitTypedItems(content: string): (MarkdownItem | null)[] {
  const lines = readLines(content);
  const state: SplitState = { items: [], current: null, blanks: 0 };
  for (const line of lines) addLine(state, line);
  flush(state);
  return state.items;
}
