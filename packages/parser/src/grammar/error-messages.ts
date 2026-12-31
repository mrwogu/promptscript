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
  As,
  At,
  Bang,
  BooleanType,
  Colon,
  Comma,
  Dash,
  Dot,
  Enum,
  EnvVar,
  Equals,
  False,
  Identifier,
  Inherit,
  Into,
  LBrace,
  LBracket,
  LParen,
  Null,
  NumberLiteral,
  NumberType,
  PathReference,
  Question,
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

/** A word such as `name@host`, which can end a login that has a space in it. */
const LOGIN_END = /(?:^|\s)[^\s/"'@]+@[\w.-]/;

/** Whether a login can end behind the token in its line, so that the token can be a part of it. */
function isBeforeLoginEnd({ image, startOffset, tokenType }: IToken, source: string): boolean {
  if (image === '' || tokenType.name in SYMBOLS) return false;
  const end = startOffset + image.length;
  const [rest = ''] = source.slice(end, end + MAX_WORD_LENGTH).split('\n', 1);
  return LOGIN_END.test(rest);
}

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
  if (isBeforeLoginEnd(token, source)) return undefined;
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

/** A token which the source misses, behind the one before `at`. */
function tokenBefore(
  tokens: readonly IToken[],
  at: number,
  type: TokenType,
  image: string
): IToken {
  const { endOffset, endLine, endColumn } = tokens[at - 1]!;
  const column = endColumn! + 1;
  return createTokenInstance(
    type,
    image,
    endOffset!,
    endOffset!,
    endLine!,
    endLine!,
    column,
    column
  );
}

/** A mistake which the parser reports at another place, and the tokens which are right there. */
interface Repair {
  /** Where the tokens are added. */
  at: number;
  added: IToken[];
  /** How many tokens of the source they stand for. */
  dropped: number;
  text: ParseErrorText;
}

function commaRepairs(errors: readonly IRecognitionException[], places: TokenPlaces): Repair[] {
  // Only after the parser missed one is it worth to look for all of them
  if (!errors.some((error) => commaPlace(error, places) !== undefined)) return [];
  return missingCommas(places).map((at) => ({
    at,
    added: [tokenBefore(places.tokens, at, Comma, ',')],
    dropped: 0,
    text: missingComma(places, at),
  }));
}

const KEYS = new Set<TokenType>([Identifier, StringLiteral, StringType, NumberType, BooleanType]);
const MARKS = new Set<TokenType>([Question, Bang]);
/** Tokens which go on in the next line. */
const GOES_ON = new Set<TokenType>([As, At, Colon, Dash, Dot, Equals, Into, TemplateOpen]);

/** Whether the brace at `at` is the one of an "@override", which can hold a value alone. */
function opensOverride({ tokens }: TokenPlaces, at: number): boolean {
  let name = at - 1;
  while (tokens[name]?.tokenType === Dot || isName(tokens[name])) name--;
  return tokens[name]?.tokenType === At && tokens[name + 1]!.image === 'override';
}

/** Whether the token before `at` is still a part of "@header id". */
function isInHeader(tokens: readonly IToken[], at: number): boolean {
  const name = tokens[at - 1]?.image === 'header' ? at - 1 : at - 2;
  return tokens[name]?.image === 'header' && tokens[name - 1]?.tokenType === At;
}

/** Whether a field of a block or an object starts at `at`. */
function startsField(places: TokenPlaces, at: number): boolean {
  const { tokens, open } = places;
  const [before, token, brace] = [tokens[at - 1], tokens[at]!, open[at]];
  if (!before || brace?.tokenType !== LBrace || !KEYS.has(token.tokenType)) return false;
  if (before === brace) return !opensOverride(places, at - 1);
  if (before.tokenType === Comma) return true;
  const isNewLine = before.endLine! < token.startLine!;
  return isNewLine && !GOES_ON.has(before.tokenType) && !isInHeader(tokens, at);
}

/**
 * The place of the last word of a name which is written with spaces, or `at` when it is not.
 * Three words can also be a name, its value and the next name, so they are no such name.
 */
function nameEnd({ tokens }: TokenPlaces, at: number): number {
  let end = at;
  const isWord = (place: number): boolean => {
    const [token, next] = [tokens[place], tokens[place + 1]];
    if (!token || token.startLine !== tokens[at]!.startLine) return false;
    // "2nd" is a number and a name, a number alone is a value
    const isGlued = token.endOffset! + 1 === next?.startOffset && next.tokenType === Identifier;
    return token.tokenType === Identifier || (token.tokenType === NumberLiteral && isGlued);
  };
  while (isWord(end) && isWord(end + 1)) end++;
  return tokens[end + 1]?.tokenType === Colon && end !== at + 2 ? end : at;
}

/** Whether the token in a line below a name can only be the value of it. */
function isValueBelow({ tokenType }: IToken): boolean {
  return VALUE_STARTS.has(tokenType) && !KEYS.has(tokenType);
}

/** What is wrong with the field at `at` when it has no colon behind its name. */
function colonRepair(places: TokenPlaces, at: number): Repair | undefined {
  const { tokens, source } = places;
  const name = tokens[at]!;
  const behind = at + (MARKS.has(tokens[at + 1]?.tokenType as TokenType) ? 2 : 1);
  const next = tokens[behind];
  if (!next || next.tokenType === Colon) return undefined;
  const colon = tokenBefore(tokens, behind, Colon, ':');
  const textAt = ({ startLine, startColumn }: IToken, message: string): ParseErrorText => ({
    message,
    line: startLine!,
    column: startColumn!,
  });

  const isAlone =
    next.tokenType === RBrace ||
    next.tokenType === Comma ||
    (next.startLine! > name.endLine! && !isValueBelow(next));
  if (isAlone) {
    const added = [colon, tokenBefore(tokens, behind, Null, 'null')];
    // A string can be a value of a list with the wrong brackets. The "?" of an optional field is
    // also a sign of an address
    const shown = name.tokenType === StringLiteral ? undefined : shownText(name, source);
    const field = shown === undefined ? 'this name' : `"${shown}"`;
    const text = textAt(name, `Expected ":" and a value after ${field}.`);
    return { at: behind, added, dropped: 0, text };
  }
  const end = nameEnd(places, at);
  if (end > at) {
    const words = tokens.slice(at, end + 1).map((token) => shownText(token, source));
    const written = source.slice(name.startOffset, tokens[end]!.endOffset! + 1);
    const shown = words.includes(undefined) ? HIDDEN_TEXT : `"${shorten(written)}"`;
    const text = textAt(name, `A name with a space needs quotes, but found ${shown}.`);
    return { at: at + 1, added: [], dropped: end - at, text };
  }
  let equals = 0;
  while (tokens[behind + equals]?.tokenType === Equals) equals++;
  if (equals === 0 && !VALUE_STARTS.has(next.tokenType)) return undefined;
  const text = textAt(next, `Expected ":" but found ${found(next, source)}.`);
  return { at: behind, added: [colon], dropped: equals, text };
}

/** Every field which has no colon. The parser can report it at the brace around the field. */
function colonRepairs(errors: readonly IRecognitionException[], places: TokenPlaces): Repair[] {
  if (errors.length === 0) return [];
  const repairs: Repair[] = [];
  // A plain loop, flatMap makes an array for each token
  places.tokens.forEach((_, at) => {
    const repair = startsField(places, at) ? colonRepair(places, at) : undefined;
    if (repair) repairs.push(repair);
  });
  return repairs;
}

function repairTokens(tokens: readonly IToken[], repairs: readonly Repair[]): IToken[] {
  const fixed: IToken[] = [];
  let from = 0;
  for (const { at, added, dropped } of repairs) {
    for (; from < at; from++) fixed.push(tokens[from]!);
    fixed.push(...added);
    from = at + dropped;
  }
  for (; from < tokens.length; from++) fixed.push(tokens[from]!);
  return fixed;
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
 * The errors of a parse. One missing comma or colon makes several of them, so they are
 * added and the source is parsed once more for what is left. Without `parseAgain` they are not.
 */
export function describeParseErrors(
  errors: readonly IRecognitionException[],
  tokens: readonly IToken[],
  parseAgain: ((tokens: IToken[]) => readonly IRecognitionException[]) | undefined,
  source: string
): ParseErrorText[] {
  let places = placesOf(tokens, source);
  let left = errors;
  const described: ParseErrorText[] = [];
  // A field without a colon can hide that the commas are right, so they get a second try
  for (const repairsOf of parseAgain ? [commaRepairs, colonRepairs, commaRepairs] : []) {
    const repairs = repairsOf(left, places);
    if (repairs.length === 0) continue;
    const fixed = repairTokens(places.tokens, repairs);
    let remaining: readonly IRecognitionException[];
    try {
      remaining = parseAgain!(fixed);
    } catch {
      // With the repairs the parser goes deeper, maybe deeper than the stack allows
      continue;
    }
    const ours = new Set(repairs.flatMap(({ added }) => added));
    // A token which the parser does not accept was a wrong guess
    if (remaining.some((error) => ours.has(error.token))) continue;
    for (const { text } of repairs) described.push(text);
    places = placesOf(fixed, source);
    left = remaining;
  }
  // Recovery can report one mistake twice
  const seen = new Set<string>();
  return [...described, ...left.map((error) => describeParseError(error, places))]
    .filter(({ line, column, message }) => {
      const key = `${line}:${column}:${message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.line - b.line || a.column - b.column);
}
