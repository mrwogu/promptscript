import {
  Lexer,
  type CustomPatternMatcherFunc,
  type CustomPatternMatcherReturn,
  type ILexingResult,
  type IToken,
  type TokenType,
} from 'chevrotain';
import { lex } from './lexer.js';
import { longFenceLength, matchTextBlock, openerAt } from './text-block.js';
import { allTokens, StringLiteral, TextBlock } from './tokens.js';

/** A line at the left edge which starts a declaration, so no open quotes go on behind it. */
const DECLARATION_LINE = /^@(?:(?:use|inherit)[ \t]+[@./\w]|\w[\w \t.-]*\{)/gm;
const STRING = new RegExp(StringLiteral.PATTERN as RegExp, 'y');
const REST_OF_LINE = /[^\r\n]*/y;
/** What can follow a closing quote. Behind an opening one the text starts. */
const AFTER_CLOSER = /[\s,\])}:=?!#]/;
/** What comes before an opening quote on its line: a field name, a dash, a bracket or a comma. */
const BEFORE_STRING = /[\w"'][?!]?:[ \t]*$|^[ \t]*-[ \t]*$|[[,(][ \t]*$/;
/** A line which has nothing but the start of a block or of a field. */
const BEFORE_TEXT = /^[ \t]*(?:@\w[^{]*\{|["'\w-]+[?!]?:)[ \t]*$/;
/** What stands below a closed text: a bracket, a declaration, a list item or a field. */
const CODE = /^(?:$|[}\]),@"]|-[ \t]*["']|["'\w-]+[?!]?:)/;
const ONLY_CLOSERS = /^[ \t]*[\]})][\]}), \t]*$/;

/** Offset of the first declaration line from `offset` on, or of the end of the text. */
function nextDeclaration(text: string, offset: number): number {
  DECLARATION_LINE.lastIndex = offset;
  return DECLARATION_LINE.exec(text)?.index ?? text.length;
}

function lineStart(text: string, offset: number): number {
  return text.lastIndexOf('\n', offset - 1) + 1;
}

/** True when the quotes at `at` which seem to close something open the next string or text. */
function isOpener(text: string, at: number, length: number, before: RegExp): boolean {
  const next = text[at + length];
  if (next !== undefined && !AFTER_CLOSER.test(next)) return true;
  return before.test(text.slice(lineStart(text, at), at));
}

/** True when the last line with text above the one of `at` starts a block or a field. */
function isBelowOpener(text: string, at: number): boolean {
  const from = lineStart(text, at);
  if (text.slice(from, at).trim() !== '') return false;
  const above = text.slice(0, from).trimEnd();
  return BEFORE_TEXT.test(above.slice(lineStart(above, above.length)));
}

/** True when the first line below the quotes at `at` can only be a text. */
function isAboveText(text: string, at: number, length: number): boolean {
  const below = text.slice(at + length).trimStart();
  return !CODE.test(below);
}

/** The end of an open text before `limit`, without the lines which only close brackets. */
function endOfText(text: string, start: number, limit: number): number {
  let end = limit;
  let at = limit;
  while (at > start) {
    const from = Math.max(start, lineStart(text, at - 1));
    const line = text.slice(from, at).trim();
    // Below the closed block there can be comments, above it a "#" is a heading of the text
    const isBelow = end === limit && line.startsWith('#');
    if (ONLY_CLOSERS.test(line)) end = from;
    else if (line !== '' && !isBelow) break;
    at = from;
  }
  return start + text.slice(start, end).trimEnd().length;
}

/** The quotes which close the text are added, so that it reads like any other one. */
function openToken(
  text: string,
  start: number,
  end: number,
  quotes: string
): CustomPatternMatcherReturn {
  const match: CustomPatternMatcherReturn = [text.slice(start, end)];
  match.payload = quotes;
  return match;
}

const matchString: CustomPatternMatcherFunc = (text, offset) => {
  const quote = text[offset]!;
  if (quote !== '"' && quote !== "'") return null;
  STRING.lastIndex = offset;
  const image = STRING.exec(text)?.[0];
  if (image !== undefined) {
    const closer = offset + image.length - 1;
    const isOpen =
      image.includes('\n') &&
      (isOpener(text, closer, 1, BEFORE_STRING) || nextDeclaration(text, offset) < closer);
    if (!isOpen) return [image];
  }
  REST_OF_LINE.lastIndex = offset;
  const line = REST_OF_LINE.exec(text)![0].trimEnd();
  return openToken(text, offset, offset + line.length, quote);
};

const matchText: CustomPatternMatcherFunc = (text, offset, tokens, groups) => {
  if (!text.startsWith('"""', offset)) return null;
  const quotes = '"'.repeat(openerAt(text, offset) ?? 3);
  const start = offset + quotes.length;
  const image = matchTextBlock(text, offset, tokens, groups)?.[0];
  let limit = text.length;
  // A fence without its closing line is read as """, which is not what was meant
  if (image !== undefined && (longFenceLength(image) ?? 3) === quotes.length) {
    const closer = offset + image.length - quotes.length;
    if (!image.includes('\n')) return [image];
    if (isOpener(text, closer, quotes.length, BEFORE_TEXT)) limit = lineStart(text, closer);
    else if (
      nextDeclaration(text, start) > closer ||
      !(isBelowOpener(text, closer) || isAboveText(text, closer, quotes.length))
    ) {
      return [image];
    }
  }
  limit = Math.min(limit, nextDeclaration(text, start));
  return openToken(text, offset, endOfText(text, start, limit), quotes);
};

const OPEN_MATCHERS = new Map<TokenType, CustomPatternMatcherFunc>([
  [StringLiteral, matchString],
  [TextBlock, matchText],
]);

const OpenQuotesLexer = new Lexer(
  allTokens.map((type) => {
    const exec = OPEN_MATCHERS.get(type);
    if (!exec) return type;
    return { ...type, PATTERN: { exec }, LINE_BREAKS: true, START_CHARS_HINT: ['"', "'"] };
  }),
  { positionTracking: 'full' }
);

/** True for a string or a text whose closing quotes are missing in the source. */
export function isOpen(token: IToken): boolean {
  return typeof token.payload === 'string';
}

/**
 * Read a source in which quotes are not closed. An open string ends with its line and an open
 * text before the next declaration, so the declarations behind them keep their meaning.
 */
export function lexOpenQuotes(source: string): ILexingResult {
  const result = lex(OpenQuotesLexer, source);
  for (const token of result.tokens) {
    // The messages of the parser compare token types, which are copies in this lexer
    if (token.tokenType.name === TextBlock.name) token.tokenType = TextBlock;
    if (token.tokenType.name === StringLiteral.name) token.tokenType = StringLiteral;
    if (isOpen(token)) token.image += token.payload;
  }
  return result;
}
