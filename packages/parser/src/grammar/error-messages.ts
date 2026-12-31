import {
  createTokenInstance,
  defaultParserErrorProvider,
  EOF,
  type IParserErrorMessageProvider,
  type IRecognitionException,
  type IToken,
  type TokenType,
} from 'chevrotain';
import {
  At,
  BooleanType,
  Colon,
  Comma,
  Dot,
  Enum,
  EnvVar,
  False,
  Identifier,
  Inherit,
  LBrace,
  LBracket,
  LParen,
  Null,
  NumberLiteral,
  NumberType,
  PathReference,
  Range,
  RBrace,
  RBracket,
  RelativePath,
  RParen,
  SshPath,
  StringLiteral,
  StringType,
  TemplateOpen,
  TextBlock,
  True,
  UrlPath,
  Use,
} from '../lexer/tokens.js';

/** The longest piece of the source which a message repeats. */
const SHOWN_LENGTH = 40;

const SYMBOLS: Record<string, string> = {
  LBrace: '{',
  RBrace: '}',
  LBracket: '[',
  RBracket: ']',
  LParen: '(',
  RParen: ')',
  Colon: ':',
  Comma: ',',
  Equals: '=',
  At: '@',
};

const NAMES: Record<string, string> = {
  Identifier: 'a name',
  StringLiteral: 'a string',
  NumberLiteral: 'a number',
  EOF: 'the end of the file',
};

const BRACKETS = [
  { open: LBrace, close: RBrace, inside: 'block' },
  { open: LBracket, close: RBracket, inside: 'list' },
  { open: LParen, close: RParen, inside: 'parameters' },
];

// Sets, because every token of the source is looked up
const OPENERS = new Set<TokenType>(BRACKETS.map((b) => b.open));
const CLOSERS = new Set<TokenType>(BRACKETS.map((b) => b.close));

function wanted(type: TokenType): string {
  const symbol = SYMBOLS[type.name];
  return symbol ? `"${symbol}"` : (NAMES[type.name] ?? type.name);
}

/** Write control and format characters as escapes, so they cannot change the output. */
export function visible(text: string): string {
  return text.replace(
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    (character) => String.raw`\u${character.codePointAt(0)!.toString(16).padStart(4, '0')}`
  );
}

/** One line of a text and not too long, cut between characters. */
function shorten(text: string): string {
  const [line = ''] = text.split(/\r?\n/, 1);
  const cut = Array.from(line).slice(0, SHOWN_LENGTH).join('');
  return `${visible(cut)}${cut === text ? '' : '...'}`;
}

/** Text with one of these can have a login or a token in it. The "@" of a block or a path is no sign. */
export const MAY_HAVE_LOGIN = /.[@?#%]|:\/\//s;
/** An address without its query of which the host and path are clear. */
const CLEAR_ADDRESS = /^(?:[^\s%"'\\]*@|[a-z+]+:\/\/)?([\w.-]+(?::\d+)?(?:\/[\w./~-]*)?)$/i;
const HIDDEN_TEXT = 'text which is not shown, because it can contain a login or a token';
/** The longest rest of a word which is read. A token in a longer one is not shown. */
const MAX_WORD_LENGTH = 1000;

/** The whole word around a token, when a login can be in it. One word can be several tokens. */
function hiddenWord({ image, startOffset, tokenType }: IToken, source: string): string | undefined {
  if (image === '' || tokenType.name in SYMBOLS) return undefined;
  const end = startOffset + image.length;
  const before = source.slice(Math.max(0, startOffset - MAX_WORD_LENGTH), startOffset);
  const [after = ''] = source.slice(end, end + MAX_WORD_LENGTH).split(/\s/, 1);
  const word = `${before.split(/\s/).at(-1)}${image}${after}`;
  const isLong = word.length - image.length >= MAX_WORD_LENGTH;
  return isLong || MAY_HAVE_LOGIN.test(word) ? word : undefined;
}

/** The host and path of a quoted address, when they are clear. */
function clearAddress(word: string): string | undefined {
  if (!/^["'].*["']$/s.test(word)) return undefined;
  const text = word.slice(1, -1);
  const [address = ''] = text.split(/[?#]/, 1);
  return /[\s@]/.test(text.slice(address.length)) ? undefined : CLEAR_ADDRESS.exec(address)?.[1];
}

/**
 * The text of a token as a message may repeat it, or nothing when it can have a login in it. Every
 * piece of the source in a message has to come from here.
 */
function shownText(token: IToken, source: string): string | undefined {
  const word = hiddenWord(token, source);
  if (word !== undefined) {
    const address = clearAddress(word);
    return address && shorten(address);
  }
  // A string token keeps its quotes, one or three at each end
  const quotes = /^(?:"""|["'])/.exec(token.image)?.[0].length ?? 0;
  return shorten(token.image.slice(quotes, token.image.length - quotes).trim());
}

/** The name behind an "@" as a message repeats it. */
function nameOf(token: IToken, source: string): string {
  const name = shownText(token, source);
  return name === undefined ? 'a name which is not shown' : `"@${name.replace('@', '')}"`;
}

/** The token as a message repeats it, without the quotes of a string. */
function found(token: IToken, source: string): string {
  if (token.tokenType === EOF) return 'the end of the file';
  const text = shownText(token, source);
  return text === undefined ? HIDDEN_TEXT : `"${text}"`;
}

function unexpected(token: IToken, source: string): string {
  return token.tokenType === RBrace
    ? 'Unexpected "}". No block is open here.'
    : `Unexpected ${found(token, source)}. Expected a block such as "@identity { ... }".`;
}

/**
 * The texts of the parser for mistakes which need no look at the other tokens. `sourceOf` is
 * called once for each of them.
 */
export function createErrorMessages(sourceOf: () => string): IParserErrorMessageProvider {
  return {
    ...defaultParserErrorProvider,
    buildMismatchTokenMessage: ({ expected, actual }) =>
      expected === EOF
        ? unexpected(actual, sourceOf())
        : `Expected ${wanted(expected)} but found ${found(actual, sourceOf())}.`,
    buildNoViableAltMessage: ({ actual, previous, ruleName }) => {
      const source = sourceOf();
      const text = found(actual[0]!, source);
      if (ruleName === 'value') return `Expected a value but found ${text}.`;
      if (ruleName === 'pathRef') {
        return `Expected a path after ${nameOf(previous, source)} but found ${text}.`;
      }
      return `Unexpected ${text}.`;
    },
  };
}

interface TokenPlaces {
  source: string;
  tokens: readonly IToken[];
  index: ReadonlyMap<IToken, number>;
  /** For each token, and for the end, the innermost bracket which is open before it. */
  open: readonly (IToken | undefined)[];
  /** The place of the closer of each bracket which has one. */
  closer: ReadonlyMap<IToken, number>;
  lastAt: number;
}

/** Read the tokens once, so that each error is described without reading them again. */
function placesOf(tokens: readonly IToken[], source: string): TokenPlaces {
  const index = new Map<IToken, number>();
  const open: (IToken | undefined)[] = [];
  const closer = new Map<IToken, number>();
  const stack: IToken[] = [];
  let lastAt = -1;
  tokens.forEach((token, i) => {
    index.set(token, i);
    open.push(stack.at(-1));
    if (OPENERS.has(token.tokenType)) stack.push(token);
    else if (CLOSERS.has(token.tokenType)) {
      const opener = stack.pop();
      if (opener) closer.set(opener, i);
    }
    if (token.tokenType === At) lastAt = i;
  });
  open.push(stack.at(-1));
  return { source, tokens, index, open, closer, lastAt };
}

/** "@name" which is followed by something else than the start of its block. */
function missingBlockStart({ tokens, source }: TokenPlaces, at: number): string | undefined {
  const [sign, name, next] = [tokens[at], tokens[at + 1], tokens[at + 2]];
  // "@override" is the only name which a second name may follow
  const complete = next?.tokenType === LBrace;
  const isBlockName = name?.tokenType === Identifier && name.image !== 'override';
  if (sign?.tokenType !== At || !isBlockName || complete) return undefined;
  const after = next ? ` but found ${found(next, source)}.` : ', but the file ends here.';
  return `Expected "{" after ${nameOf(name, source)}${after}`;
}

/** Tokens which an "@" can be glued to when both are meant as one value. */
const WORDS = new Set<TokenType>([Identifier, NumberLiteral, StringLiteral]);

const PATHS = new Set<TokenType>([PathReference, RelativePath, UrlPath, SshPath]);

/** A name, or a keyword which may stand where a name does. */
const isName = (token: IToken | undefined): boolean => /^[A-Za-z_][\w-]*$/.test(token?.image ?? '');

/** Whether the "@" at `at` begins "@name {", "@name a.b {" or "@inherit path". */
function startsBlock(tokens: readonly IToken[], at: number): boolean {
  const name = tokens[at + 1];
  if (name?.tokenType === Inherit) {
    const path = tokens[at + 2];
    return !!path && PATHS.has(path.tokenType);
  }
  if (!isName(name)) return false;
  let next = at + 2;
  // "@extend" and "@override" name their target before the brace
  if (isName(tokens[next])) {
    next++;
    while (tokens[next]?.tokenType === Dot && isName(tokens[next + 1])) next += 2;
  }
  return tokens[next]?.tokenType === LBrace;
}

/** The text for an "@" at a place where no block or "@use" can be meant. */
function describeAt(at: IToken, index: number, places: TokenPlaces): string | undefined {
  const { tokens, open, source } = places;
  const [before, next] = [tokens[index - 1], tokens[index + 1]];
  if (!before || next?.tokenType === Use) return undefined;
  const sameLine = before.endLine === at.startLine;
  const glued = before.endOffset! + 1 === at.startOffset && WORDS.has(before.tokenType);
  if (glued || (sameLine && before.tokenType === Colon)) return 'A value with "@" needs quotes.';
  const brace = open[index];
  // Only a block which starts its line shows that the one before was not closed
  // Text such as "@Injectable()" is no block
  if (sameLine || brace?.tokenType !== LBrace || !next || !startsBlock(tokens, index)) {
    return undefined;
  }
  return `The "{" on line ${brace.startLine} is still open where ${nameOf(next, source)} starts.`;
}

/** A clearer text for the mistakes which show only with the tokens around them. */
function describeInContext(
  error: IRecognitionException,
  places: TokenPlaces,
  atEnd: boolean
): string | undefined {
  const { tokens, lastAt } = places;
  // A token which the parser made up is at no place
  const index = atEnd ? tokens.length : (places.index.get(error.token) ?? -1);
  const open = places.open[index];
  if (atEnd && open) {
    const { close, inside } = BRACKETS.find((b) => b.open === open.tokenType)!;
    return (
      `Missing ${wanted(close)} for the "${open.image}" on line ${open.startLine}. ` +
      `The file ends inside the ${inside}.`
    );
  }

  if (error.token.tokenType === At) {
    const text = describeAt(error.token, index, places);
    if (text) return text;
  }
  // The "@" before the reported token, or the token itself
  const headerAt = atEnd ? lastAt : index;
  const header = open ? undefined : missingBlockStart(places, headerAt);
  if (header) return header;
  return atEnd
    ? error.message.replace('found the end of the file.', 'the file ends here.')
    : undefined;
}

export interface ParseErrorText {
  message: string;
  line: number;
  column: number;
}

/** The closers of the places where items are separated by commas. */
const SEPARATED = [RBracket, RParen];

const VALUE_STARTS = new Set<TokenType>([
  StringLiteral,
  NumberLiteral,
  EnvVar,
  True,
  False,
  Null,
  TextBlock,
  Identifier,
  LBracket,
  LBrace,
  Range,
  Enum,
  StringType,
  NumberType,
  BooleanType,
  TemplateOpen,
]);

/** Whether a further item of the list or the parameters starts at `at`. */
function startsItem(places: TokenPlaces, at: number): boolean {
  const token = places.tokens[at];
  const open = places.open[at];
  if (!token || !open) return false;
  const named = places.tokens[at + 1]?.tokenType === Colon;
  // "name:" in a list is the next field, so there the "]" is what is missing
  if (open.tokenType === LBracket) return !named && VALUE_STARTS.has(token.tokenType);
  const inEnum = places.tokens[places.index.get(open)! - 1]?.tokenType === Enum;
  if (inEnum) return token.tokenType === StringLiteral;
  return named && token.tokenType === Identifier;
}

/** The place of the token where the parser missed a "," or the closer. */
function commaPlace(error: IRecognitionException, places: TokenPlaces): number | undefined {
  const missed = SEPARATED.some((type) =>
    error.message.startsWith(`Expected ${wanted(type)} but found`)
  );
  const at = places.index.get(error.token);
  return missed && at && startsItem(places, at) ? at : undefined;
}

/** The text for a "," which is missing before the token at `at`. */
function missingComma({ tokens, open, source }: TokenPlaces, at: number): ParseErrorText {
  const before = tokens[at - 1]!;
  const { close } = BRACKETS.find((b) => b.open === open[at]!.tokenType)!;
  return {
    message: `Expected "," or ${wanted(close)} but found ${found(tokens[at]!, source)}.`,
    line: before.endLine!,
    column: before.endColumn! + 1,
  };
}

/** The last token of the item which starts at `at`. */
function itemEnd({ tokens, closer }: TokenPlaces, at: number): number {
  let end = at;
  // "name: value" and "range(...)" go on behind their first token. A loop, a broken
  // source can chain any number of them
  for (;;) {
    const next = tokens[end + 1]?.tokenType;
    if (next === Colon) end += 2;
    else if (next === LParen) end += 1;
    else break;
  }
  const token = tokens[end];
  if (!token) return end;
  // "{{ name }}" is three tokens
  if (token.tokenType === TemplateOpen) return end + 2;
  return closer.get(token) ?? end;
}

/** Every place in a list or in parameters where a "," is missing between two items. */
function missingCommas(places: TokenPlaces): number[] {
  const commas: number[] = [];
  places.tokens.forEach((token, i) => {
    if (token.tokenType !== LBracket && token.tokenType !== LParen) return;
    // Only the items of this bracket, so that no token is read for two of them
    const isItem = (at: number): boolean => places.open[at] === token && startsItem(places, at);
    let at = i + 1;
    while (isItem(at)) {
      let next = itemEnd(places, at) + 1;
      if (places.tokens[next]?.tokenType === Comma) next++;
      else if (isItem(next)) commas.push(next);
      at = next;
    }
  });
  // The lists inside a list are read after it
  return commas.sort((a, b) => a - b);
}

function commaBefore(tokens: readonly IToken[], at: number): IToken {
  const { endOffset, endLine, endColumn } = tokens[at - 1]!;
  const column = endColumn! + 1;
  return createTokenInstance(
    Comma,
    ',',
    endOffset!,
    endOffset!,
    endLine!,
    endLine!,
    column,
    column
  );
}

/** The text and the place of a parser error. */
function describeParseError(error: IRecognitionException, places: TokenPlaces): ParseErrorText {
  const comma = commaPlace(error, places);
  if (comma !== undefined) return missingComma(places, comma);
  const atEnd = error.token.tokenType === EOF;
  const last = places.tokens.at(-1);
  return {
    message: describeInContext(error, places, atEnd) ?? error.message,
    // The end of the file has no token, so the place is behind the last one
    line: atEnd ? (last?.endLine ?? 1) : error.token.startLine!,
    column: atEnd ? (last?.endColumn ?? 0) + 1 : error.token.startColumn!,
  };
}

/**
 * The errors of a parse. One missing comma makes several of them, so the commas are
 * added and the source is parsed once more for what is left.
 */
export function describeParseErrors(
  errors: readonly IRecognitionException[],
  tokens: readonly IToken[],
  parseAgain: (tokens: IToken[]) => readonly IRecognitionException[],
  source: string
): ParseErrorText[] {
  let places = placesOf(tokens, source);
  let left = errors;
  const described: ParseErrorText[] = [];
  // Only after the parser missed one is it worth to look for all of them
  const missed = errors.some((error) => commaPlace(error, places) !== undefined);
  const commas = missed ? missingCommas(places) : [];
  if (commas.length > 0) {
    const added = new Map(commas.map((at) => [at, commaBefore(tokens, at)]));
    // A plain loop, flatMap makes an array for each token
    const fixed: IToken[] = [];
    tokens.forEach((token, i) => {
      const comma = added.get(i);
      if (comma) fixed.push(comma);
      fixed.push(token);
    });
    let remaining: readonly IRecognitionException[] | undefined;
    try {
      remaining = parseAgain(fixed);
    } catch {
      // With the commas the parser goes deeper, maybe deeper than the stack allows
    }
    const ours = new Set(added.values());
    // A comma which the parser does not accept was a wrong guess
    if (remaining && !remaining.some((error) => ours.has(error.token))) {
      described.push(...commas.map((at) => missingComma(places, at)));
      places = placesOf(fixed, source);
      left = remaining;
    }
  }
  // Recovery can report one mistake twice
  const seen = new Set<string>();
  return [...described, ...left.map((error) => describeParseError(error, places))].filter(
    ({ line, column, message }) => {
      const key = `${line}:${column}:${message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }
  );
}
