import type { ILexingResult, IToken } from 'chevrotain';
import { ParseError, type CanonicalProgram } from '@promptscript/core';
import type { Comment } from './comments.js';
import { certainTokens, missingQuotes } from './lexer/open-quotes.js';
import { TextBlock } from './lexer/tokens.js';
import { parseTokensTolerant, readSource, toLexError } from './parse.js';
import { collectRanges, type NodeRanges, type OffsetRange } from './ranges.js';

export type { Comment } from './comments.js';
export type { NodeRanges, OffsetRange } from './ranges.js';

/** The types of the tokens which the editor gets. A spec compares them with the lexer. */
export const EDITOR_TOKEN_TYPES = [
  // Values
  'TextBlock',
  'StringLiteral',
  'NumberLiteral',
  'EnvVar',
  'True',
  'False',
  'Null',
  // Names and types
  'Identifier',
  'Range',
  'Enum',
  'StringType',
  'NumberType',
  'BooleanType',
  // Paths
  'PathReference',
  'RelativePath',
  'UrlPath',
  'SshPath',
  // Keywords
  'Meta',
  'Inherit',
  'Use',
  'As',
  'Into',
  'Extend',
  // Signs
  'At',
  'LBrace',
  'RBrace',
  'LBracket',
  'RBracket',
  'LParen',
  'RParen',
  'TemplateOpen',
  'TemplateClose',
  'Colon',
  'Comma',
  'Equals',
  'Question',
  'Bang',
  'Dot',
  'DotDot',
  'Dash',
] as const;

/** Type of a token, such as `Identifier`, `StringLiteral` or `TextBlock`. */
export type EditorTokenType = (typeof EDITOR_TOKEN_TYPES)[number];

/** A token of the source. White space and comments are no tokens. */
export interface EditorToken extends OffsetRange {
  readonly type: EditorTokenType;
  /** Set for a string or a text without its closing quotes. */
  readonly isOpen?: true;
}

/** A syntax error and the part of the source to mark. */
export interface EditorError {
  readonly message: string;
  readonly code: string;
  /** Empty only in an empty source. */
  readonly range: OffsetRange;
}

/** What an editor needs of a source, also while it is broken. */
export interface EditorParseResult {
  /**
   * The AST, also of a broken source. A field without a value and a list item without a text are
   * left out of it, their tokens are in `tokens`. Compile it only when `errors` is empty.
   */
  readonly ast: CanonicalProgram;
  readonly tokens: readonly EditorToken[];
  readonly comments: readonly Comment[];
  /** In source order, at most one for each line. Empty when `parse` accepts the source. */
  readonly errors: readonly EditorError[];
  /** The ranges of a node, by the `loc.offset` of the node. */
  readonly ranges: ReadonlyMap<number, NodeRanges>;
}

const UNKNOWN_FILE = '<unknown>';

/** The errors of a broken source, read so that open quotes do not break what is behind them. */
function recoveredErrors(source: string, lexResult: ILexingResult, file: string): ParseError[] {
  const { tokens } = lexResult;
  const open = tokens.flatMap((token) => {
    const quotes = missingQuotes(token);
    if (quotes === undefined) return [];
    const message =
      token.tokenType === TextBlock
        ? `Missing closing ${quotes} for the text block which starts here.`
        : 'This string is not closed.';
    return new ParseError(message, { file, line: token.startLine!, column: token.startColumn! });
  });
  const unread = lexResult.errors.map((error) => toLexError(error, source, file));
  const errors = [...open, ...unread, ...parseTokensTolerant(tokens, source, file).errors];

  const certain = certainTokens(tokens);
  if (certain.length === tokens.length) return errors;
  // Behind the last certain quotes a word of a text can look like an error, so one is enough
  const lastLine = certain.at(-1)!.endLine!;
  const known = errors.filter(({ location }) => location!.line <= lastLine);
  if (known.length > 0) return known;
  errors.sort((left, right) => left.location!.line - right.location!.line);
  return errors.slice(0, 1);
}

/** Turns errors into ranges, one for each line, because one mistake can make several errors. */
function toEditorErrors(
  source: string,
  errors: readonly ParseError[],
  tokens: readonly IToken[]
): EditorError[] {
  const lineStarts = [source.startsWith('\uFEFF') ? 1 : 0];
  for (const { 0: lineBreak, index } of source.matchAll(/\r\n|\r|\n/g)) {
    lineStarts.push(index + lineBreak.length);
  }
  const tokenAt = new Map(tokens.map((token) => [token.startOffset, token]));

  const rangeAt = (offset: number): OffsetRange => {
    // An error at the end of the file marks the last character
    const start = Math.max(0, Math.min(offset, source.length - 1));
    const token = tokenAt.get(start);
    if (!token) return { start, end: Math.min(start + 1, source.length) };
    const quotes = token.tokenType === TextBlock && missingQuotes(token);
    if (quotes) return { start, end: start + quotes.length };
    const [line = ''] = source.slice(start, token.endOffset! + 1).split(/[\r\n]/, 1);
    return { start, end: start + line.length };
  };

  const byLine = new Map<number, { message: string; code: string; offset: number }>();
  for (const { message, code, location } of errors) {
    const { line, column } = location!;
    const offset = lineStarts[line - 1]! + column - 1;
    const other = byLine.get(line);
    if (!other || offset < other.offset) byLine.set(line, { message, code, offset });
  }
  return [...byLine.values()]
    .sort((left, right) => left.offset - right.offset)
    .map(({ message, code, offset }) => ({ message, code, range: rangeAt(offset) }));
}

/** A text whose first heading is read as the title of its block starts below that heading. */
function addTitledTexts(ast: CanonicalProgram, ranges: Map<number, NodeRanges>): void {
  for (const { body } of [...ast.blocks, ...ast.extends]) {
    body.entries.forEach((entry, index) => {
      const title = body.entries[index - 1];
      if (entry.type !== 'TextEntry' || title?.type !== 'PresentationEntry') return;
      const text = title.source === 'legacy' && ranges.get(title.loc.offset!);
      if (text) ranges.set(entry.loc.offset!, text);
    });
  }
}

/**
 * Parse the text of an open file. It never throws, reads no files and always returns an AST.
 *
 * All ranges are 0-based offsets in UTF-16 code units and index `source` as it is given, so a
 * byte order mark and both characters of a CRLF count. The `line` and `column` of a `loc` are
 * 1-based, and a byte order mark has no column.
 *
 * @example
 * ```typescript
 * const { ast, ranges, errors } = parseForEditor('@identity {\n  role: "dev"\n  na\n}\n');
 * const block = ast.blocks[0]!;
 * ranges.get(block.loc.offset!)?.name; // { start: 1, end: 9 }
 * errors[0]?.range; // the "}" which came in place of a ":"
 * ```
 */
export function parseForEditor(
  source: string,
  { filename = UNKNOWN_FILE }: { filename?: string } = {}
): EditorParseResult {
  const { ast, comments, errors, syntax } = readSource(source, { filename, tolerant: true }).result;
  const { lexResult, cst, isRecovered, refused } = syntax!;
  const { tokens } = lexResult;
  const recovered = isRecovered ? recoveredErrors(source, lexResult, filename) : [];
  // In a broken declaration the visitor can miss what the recovery left out
  const known = recovered.length > 0 ? [...recovered, ...refused] : errors;
  const ranges = collectRanges(cst);
  addTitledTexts(ast!, ranges);
  return {
    ast: ast!,
    tokens: tokens.map((token) => ({
      type: token.tokenType.name as EditorTokenType,
      start: token.startOffset,
      end: token.endOffset! + 1,
      ...(missingQuotes(token) !== undefined && { isOpen: true as const }),
    })),
    comments,
    errors: toEditorErrors(source, known, tokens),
    ranges,
  };
}
