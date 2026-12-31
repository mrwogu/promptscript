import {
  Lexer,
  type CustomPatternMatcherFunc,
  type CustomPatternMatcherReturn,
  type ILexingResult,
  type IToken,
  type TokenType,
} from 'chevrotain';
import { lex, PSLexer } from './lexer.js';
import { longFenceLength, matchTextBlock, openerAt } from './text-block.js';
import { allTokens, StringLiteral, TextBlock } from './tokens.js';

/** A line at the left edge which starts a declaration. */
const DECLARATION_LINE = /^@(?:(?:use|inherit)[ \t]+[@./\w]|\w[\w \t.-]*\{)/gm;
/** Closing brackets, also with a comment behind them. */
const ONLY_CLOSERS = /^[\]})][\]}), \t]*(?:#.*)?$/;
const STRING = new RegExp(StringLiteral.PATTERN as RegExp, 'y');
const REST_OF_LINE = /[^\r\n]*/y;

/** What can touch a closing quote. Behind an opening one the text starts. */
const TOUCHES_CLOSER = /[\s,\])}:=?!#]/y;
/** What comes before an opening quote on its line: a field name, a dash, a bracket or a comma. */
const BEFORE_STRING = /(?:[\w"'][?!]?:|^\s*-|[[,(])$/;
/** The name of a field, alone or with a value on the same line. */
const FIELD_LINE = /^(?:"[^"]*"|'[^']*'|[\w-]+)[?!]?:(?:\s*["'\d[{]|$)/;

const SPACE_AND_COMMENTS = /(?:\s+|#[^\n]*)*/y;
/** The end of the source, a bracket, a separator, a declaration, a string or a list item. */
const CODE = /$|[}\]),=@"']|-[ \t]*["']/y;
const FIELD_KEY = /[\w-]+[?!]?[ \t]*:[ \t]*/y;
/** Values behind a key. More words on the line are a sentence, unless they are the next key. */
const FIELD_VALUES = [
  /["'\d[{$\r\n#-]|$/y,
  /[\w-]+[ \t]*(?:[(,=}\]#\r\n]|$)/y,
  /[\w-]+[ \t]+[\w-]+[?!]?:/y,
];
/** A word or a dash alone on its line can be an entry which is being typed. */
const TYPED_ENTRY = /(?:[\w-]+[?!]?|-)[ \t]*(?:[\r\n]|$)/y;

type Verdict = 'closed' | 'open' | 'undecided';

/** What is known about the end of a string or a text, the payload of its token. */
interface QuoteState {
  /** The closing quotes when they are not in the source. */
  readonly missing?: string;
  /** Whether the end can also be another one. */
  readonly isUndecided?: boolean;
}

const stateOf = ({ payload }: IToken): QuoteState => (payload ?? {}) as QuoteState;

/** What the matchers know about the whole source, read once for each run of the lexer. */
interface SourceFacts {
  /** Offsets of the declaration lines which come behind a closed block, in order. */
  readonly starts: readonly number[];
  /** The kinds of quotes of which one is left over. */
  readonly open: ReadonlySet<string>;
}

const factsCache = new WeakMap<object, SourceFacts>();

function lineStart(text: string, offset: number): number {
  // A negative place would find a line break at the start of the text
  return offset === 0 ? 0 : text.lastIndexOf('\n', offset - 1) + 1;
}

function matchesAt(pattern: RegExp, text: string, offset: number): boolean {
  pattern.lastIndex = offset;
  return pattern.test(text);
}

function endOfMatch(pattern: RegExp, text: string, offset: number): number {
  pattern.lastIndex = offset;
  return pattern.test(text) ? pattern.lastIndex : offset;
}

/** True when the last line above `offset`, without blank ones and comments, closes a block. */
function isBehindBlock(text: string, offset: number): boolean {
  let end = offset;
  while (end > 0) {
    const from = lineStart(text, end - 1);
    const line = text.slice(from, end).trim();
    if (line !== '' && !line.startsWith('#')) return ONLY_CLOSERS.test(line);
    end = from;
  }
  return false;
}

function factsOf(text: string, run: object): SourceFacts {
  let facts = factsCache.get(run);
  if (!facts) {
    const starts = Array.from(text.matchAll(DECLARATION_LINE), ({ index }) => index);
    const { errors } = PSLexer.tokenize(text);
    const unread = errors.map(({ offset, length }) => text.slice(offset, offset + length)).join('');
    const left = new Set<string>();
    for (const [quote] of text.replace(/\\./g, '').matchAll(/"{3,}|["']/g)) {
      const kind = quote.slice(0, 3);
      if (!left.delete(kind)) left.add(kind);
    }
    facts = {
      starts: starts.filter((start) => isBehindBlock(text, start)),
      open: new Set([...left, ...['"', "'"].filter((quote) => unread.includes(quote))]),
    };
    factsCache.set(run, facts);
  }
  return facts;
}

/** The first declaration behind a closed block from `offset` on, or the end of the text. */
function nextStart(text: string, { starts }: SourceFacts, offset: number): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (starts[middle]! < offset) low = middle + 1;
    else high = middle;
  }
  return starts[low] ?? text.length;
}

/** True when a sentence stands at `offset`, the place behind a closing quote. */
function isSentence(text: string, offset: number): boolean {
  const at = endOfMatch(SPACE_AND_COMMENTS, text, offset);
  if (matchesAt(CODE, text, at) || matchesAt(TYPED_ENTRY, text, at)) return false;
  const value = endOfMatch(FIELD_KEY, text, at);
  return value === at || !FIELD_VALUES.some((pattern) => matchesAt(pattern, text, value));
}

/** True when what stands above `closer` is code or a comment, or when there is nothing. */
function isBelowCode(text: string, start: number, closer: number): boolean {
  const end = start + text.slice(start, closer).trimEnd().length;
  const line = text.slice(Math.max(start, lineStart(text, end)), end).trim();
  const isBlock = line.startsWith('@') && line.endsWith('{');
  return line === '' || line.startsWith('#') || isBlock || FIELD_LINE.test(line);
}

/** Quotes with a closer, which can also be the start of the next string or text. */
interface Quoted {
  readonly start: number;
  readonly closer: number;
  readonly end: number;
  /** Whether quotes of this kind are left over in the source. */
  readonly hasOpen: boolean;
  /** Whether the place of the closer is one where such quotes start. */
  readonly isOpener: boolean;
}

/**
 * Decide whether the quotes at `closer` close what starts at `start`, or open the next string or
 * text because the closing ones are missing.
 *
 * A mistake somewhere else must not open closed quotes, because then the words of a text are read
 * as declarations. So quotes are only open when all signs say so. When the signs do not agree,
 * the text stays whole.
 */
function judge(text: string, facts: SourceFacts, quoted: Quoted): Verdict {
  const { start, closer, end, hasOpen, isOpener } = quoted;
  const isTouched = end < text.length && !matchesAt(TOUCHES_CLOSER, text, end);
  const sentence = isTouched || isSentence(text, end);
  if (sentence && hasOpen) return isOpener ? 'open' : 'undecided';
  const hasBlock = nextStart(text, facts, start) < closer;
  // Two mistakes can hide each other, so quotes which are all closed are no proof
  const isClear = !sentence && !hasOpen;
  const isSuspect = isClear ? hasBlock && isOpener : hasBlock || isOpener;
  return isSuspect || isTouched ? 'undecided' : 'closed';
}

/**
 * The next quotes of a text from `offset` on which end their line, as the ones of another text
 * do. A loop, because a pattern reads a long run of quotes again from each of them.
 */
function nextFence(text: string, offset: number): number | undefined {
  let start = text.indexOf('"""', offset);
  while (start >= 0) {
    let end = start + 3;
    while (text[end] === '"') end++;
    while (text[end] === ' ' || text[end] === '\t') end++;
    if (end === text.length || text[end] === '\n' || text[end] === '\r') return start;
    start = text.indexOf('"""', end);
  }
  return undefined;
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
  state: QuoteState
): CustomPatternMatcherReturn {
  const match: CustomPatternMatcherReturn = [text.slice(start, end)];
  match.payload = state;
  return match;
}

/** The match of quotes which are closed or can be. */
function closedToken(image: string, verdict: Verdict): CustomPatternMatcherReturn {
  const match: CustomPatternMatcherReturn = [image];
  match.payload = { isUndecided: verdict === 'undecided' } satisfies QuoteState;
  return match;
}

const matchString: CustomPatternMatcherFunc = (text, offset, _tokens, groups) => {
  const quote = text[offset]!;
  if (quote !== '"' && quote !== "'") return null;
  STRING.lastIndex = offset;
  const image = STRING.exec(text)?.[0];
  if (image !== undefined) {
    if (!image.includes('\n')) return [image];
    const end = offset + image.length;
    const closer = end - 1;
    const facts = factsOf(text, groups);
    const before = text.slice(lineStart(text, closer), closer).trimEnd();
    // With one end of a text inside, the string starts in front of that text
    const cutsText = image.split('"""').length % 2 === 0;
    const isOnOwnLine = before === '' && nextStart(text, facts, offset) > closer;
    const quoted = {
      start: offset,
      closer,
      end,
      hasOpen: cutsText || facts.open.has(quote),
      isOpener: image.includes('"""') || isOnOwnLine || BEFORE_STRING.test(before),
    };
    // No string ends in front of a quote, so there the next string or text starts
    const verdict = text[end] === quote ? 'open' : judge(text, facts, quoted);
    if (verdict !== 'open') return closedToken(image, verdict);
  }
  REST_OF_LINE.lastIndex = offset;
  const [line] = REST_OF_LINE.exec(text)!;
  return openToken(text, offset, offset + line.length, { missing: quote });
};

const matchText: CustomPatternMatcherFunc = (text, offset, tokens, groups) => {
  if (!text.startsWith('"""', offset)) return null;
  const quotes = '"'.repeat(openerAt(text, offset) ?? 3);
  const start = offset + quotes.length;
  const image = matchTextBlock(text, offset, tokens, groups)?.[0];
  const facts = factsOf(text, groups);
  // A fence without its closing line is read as """, which is not what was meant
  if (image !== undefined && (longFenceLength(image) ?? 3) === quotes.length) {
    if (!image.includes('\n')) return [image];
    const end = offset + image.length;
    const closer = end - quotes.length;
    const isOpener = isBelowCode(text, start, closer);
    const verdict = judge(text, facts, {
      start,
      closer,
      end,
      hasOpen: facts.open.has('"""'),
      isOpener,
    });
    if (verdict !== 'open') return closedToken(image, verdict);
    const limit = Math.min(lineStart(text, closer), nextStart(text, facts, start));
    return openToken(text, offset, endOfText(text, start, limit), { missing: quotes });
  }
  const next = nextStart(text, facts, start);
  const fence = nextFence(text, start);
  // Behind the quotes of another text the next declaration can be one of its words
  const isFirst = fence !== undefined && fence < next;
  const isUndecided = isFirst && !isBelowCode(text, start, fence);
  const limit = isFirst ? lineStart(text, fence) : next;
  return openToken(text, offset, endOfText(text, start, limit), { missing: quotes, isUndecided });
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

/** The closing quotes of a string or a text when they are missing in the source. */
export function missingQuotes(token: IToken): string | undefined {
  return stateOf(token).missing;
}

/**
 * The tokens up to the first quotes for which it is not clear whether they are closed. Behind
 * them the words of a text can look like declarations.
 */
export function certainTokens(tokens: IToken[]): IToken[] {
  const last = tokens.findIndex((token) => stateOf(token).isUndecided);
  return last < 0 ? tokens : tokens.slice(0, last + 1);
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
    token.image += missingQuotes(token) ?? '';
  }
  return result;
}
