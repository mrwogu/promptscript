import { createTokenInstance, type CstNode, type ILexingResult, type IToken } from 'chevrotain';
import { lexOpenQuotes } from '../lexer/open-quotes.js';
import {
  At,
  BooleanType,
  Colon,
  Comma,
  Dash,
  Equals,
  Extend,
  False,
  Identifier,
  Inherit,
  LBrace,
  LBracket,
  LParen,
  Meta,
  Bang,
  Null,
  NumberLiteral,
  NumberType,
  PathReference,
  Question,
  RBrace,
  RBracket,
  RelativePath,
  RParen,
  SshPath,
  StringLiteral,
  StringType,
  TextBlock,
  True,
  UrlPath,
  Use,
} from '../lexer/tokens.js';
import type { OffsetRange } from '../ranges.js';
import { acquireParser, releaseParser } from './parser-pool.js';

type TokenType = IToken['tokenType'];

const PATHS = new Set<TokenType>([PathReference, RelativePath, UrlPath, SshPath]);
const KEYS = new Set<TokenType>([Identifier, StringLiteral, StringType, NumberType, BooleanType]);
const MARKS = new Set<TokenType>([Question, Bang]);
const CLOSERS = new Map<TokenType, TokenType>([
  [RBrace, LBrace],
  [RBracket, LBracket],
  [RParen, LParen],
]);
const OPENERS = new Set<TokenType>(CLOSERS.values());
/** Tokens which cannot start a value, so before one of them the value is missing. */
const AFTER_VALUE = new Set<TokenType>([...CLOSERS.keys(), Comma, At]);
/** Tokens which end a value, so a name or a string behind one of them is the next key. */
const VALUE_ENDS = new Set<TokenType>([
  StringLiteral,
  NumberLiteral,
  TextBlock,
  True,
  False,
  Null,
  RBrace,
  RBracket,
]);
/** Tokens behind which a line goes on in the next one. */
const GOES_ON = new Set<TokenType>([Colon, Equals, Dash, Question, Bang, At]);

/** A name, or a keyword which stands where the name of a field does. */
const isKey = ({ tokenType, image }: IToken): boolean =>
  KEYS.has(tokenType) || /^[A-Za-z_][\w-]*$/.test(image);

const typeOf = (token: IToken | undefined): TokenType | undefined => token?.tokenType;
const isBefore = (token: IToken | undefined, line: number): boolean =>
  token === undefined || token.endLine! < line;

/** The open brackets. A closer also closes the brackets inside which were left open. */
class OpenBrackets {
  private readonly open: TokenType[] = [];
  /** How many of each kind are open, so that a closer without an opener needs no search. */
  private readonly counts = new Map<TokenType, number>();

  get last(): TokenType | undefined {
    return this.open.at(-1);
  }

  follow({ tokenType }: IToken): void {
    if (OPENERS.has(tokenType)) {
      this.open.push(tokenType);
      this.count(tokenType, 1);
    }
    const opener = CLOSERS.get(tokenType);
    if (!opener || !this.counts.get(opener)) return;
    let closed: TokenType;
    do {
      closed = this.open.pop()!;
      this.count(closed, -1);
    } while (closed !== opener);
  }

  private count(type: TokenType, change: number): void {
    this.counts.set(type, (this.counts.get(type) ?? 0) + change);
  }
}

/** For each place, whether a "}" behind it closes an open block before the next block starts. */
function findClosedBlocks(tokens: readonly IToken[]): boolean[] {
  const isClosed: boolean[] = [];
  // The lowest number of open braces from the place on, counted from the one which is open there
  let lowest = 0;
  for (let at = tokens.length - 1; at >= 0; at--) {
    const { tokenType, startColumn } = tokens[at]!;
    const startsBlock = tokenType === At && typeOf(tokens[at + 1]) !== Use;
    if (startsBlock && startColumn === 1) lowest = 0;
    if (tokenType === LBrace) lowest = Math.min(0, lowest + 1);
    if (tokenType === RBrace) lowest -= 1;
    isClosed[at] = lowest < 0;
  }
  return isClosed;
}

/** True for the "@" of a declaration which cannot stand inside of a block. */
function endsOpenBlock(
  tokens: readonly IToken[],
  at: number,
  declaration: IToken[],
  isClosed: readonly boolean[]
): boolean {
  const [name, next] = [tokens[at + 1], tokens[at + 2]];
  if (!isBefore(tokens[at - 1], tokens[at]!.startLine!)) return false;
  switch (typeOf(name)) {
    case Extend:
    case Inherit:
      return true;
    case Meta:
      return typeOf(next) === LBrace;
    case Use:
      // Every block but @meta can hold an import
      return typeOf(declaration[1]) === Meta || (tokens[at]!.startColumn === 1 && !isClosed[at]);
    case Identifier:
      return typeOf(next) === LBrace || name!.image === 'override';
    default:
      return false;
  }
}

/** True for an "@" which belongs to the path or the name before it. */
function isPartOfHeader(tokens: readonly IToken[], at: number): boolean {
  const before = tokens[at - 1];
  if (isBefore(before, tokens[at]!.startLine!)) return false;
  return [Use, Inherit, Extend, Identifier].includes(before!.tokenType);
}

/** The tokens of each declaration. What stands between two of them is left out. */
function splitDeclarations(tokens: readonly IToken[]): IToken[][] {
  const declarations: IToken[][] = [];
  const isClosed = findClosedBlocks(tokens);
  let open = new OpenBrackets();
  let current: IToken[] | undefined;
  tokens.forEach((token, at) => {
    const starts =
      token.tokenType === At &&
      (open.last === undefined
        ? !(current && isPartOfHeader(tokens, at))
        : endsOpenBlock(tokens, at, current!, isClosed));
    if (starts) {
      current = [];
      declarations.push(current);
      open = new OpenBrackets();
    }
    if (!current) return;
    current.push(token);
    open.follow(token);
    if (token.tokenType === RBrace && open.last === undefined) current = undefined;
  });
  return declarations;
}

/** The place behind the key at `at` and its mark and colon. */
function afterKey(tokens: readonly IToken[], at: number): { next: number; hasColon: boolean } {
  const mark = MARKS.has(typeOf(tokens[at + 1])!) ? 1 : 0;
  const hasColon = typeOf(tokens[at + 1 + mark]) === Colon;
  return { next: at + 1 + mark + (hasColon ? 1 : 0), hasColon };
}

/** The place behind the directive at `at` when it is not finished, else `at`. */
function skipDirective(tokens: readonly IToken[], at: number): number {
  const [sign, name, second, third] = tokens.slice(at, at + 4);
  if (typeOf(name) === Use) return at;
  const title = typeOf(second) === Identifier ? third : second;
  if (name?.image === 'header' && typeOf(title) === StringLiteral) return at;
  const isNamed = name !== undefined && isKey(name) && name.startLine === sign!.endLine;
  return isNamed ? at + 2 : at + 1;
}

/** The place behind the field at `at` when it is not finished, else `at`. */
function skipField(tokens: readonly IToken[], at: number): number {
  const key = afterKey(tokens, at);
  if (!key.hasColon) return key.next;
  const value = tokens[key.next];
  if (!value || AFTER_VALUE.has(value.tokenType)) return key.next;
  // The key of the next field is no value
  return isKey(value) && afterKey(tokens, key.next).hasColon ? key.next : at;
}

/** The place behind the entry at `at` when it is not finished, else `at`. */
function skipUnfinished(tokens: readonly IToken[], at: number): number {
  const token = tokens[at]!;
  if (token.tokenType === Dash) {
    // A string with a colon is the key of the next field
    const isItem = typeOf(tokens[at + 1]) === StringLiteral && typeOf(tokens[at + 2]) !== Colon;
    return isItem ? at : at + 1;
  }
  if (token.tokenType === At) return skipDirective(tokens, at);
  return isKey(token) ? skipField(tokens, at) : at;
}

/** True when an entry of a block or a map starts at `at`, or what is no more part of a value. */
function startsEntry(tokens: readonly IToken[], at: number): boolean {
  const before = tokens[at - 1]!;
  if (VALUE_ENDS.has(before.tokenType) && isKey(tokens[at]!)) return true;
  if (before.tokenType === LBrace || before.tokenType === Comma) return true;
  return isBefore(before, tokens[at]!.startLine!) && !GOES_ON.has(before.tokenType);
}

/** Leave out the entries of a block which are not finished, so that the ones behind them stay. */
function dropUnfinished(tokens: readonly IToken[]): IToken[] {
  const kept: IToken[] = [];
  const open = new OpenBrackets();
  let skipTo = 0;
  tokens.forEach((token, at) => {
    if (at < skipTo) return;
    const isEntry = open.last === LBrace && startsEntry(tokens, at);
    if (isEntry) skipTo = skipUnfinished(tokens, at);
    if (at < skipTo) return;
    const isKeyword = isEntry && isKey(token) && !KEYS.has(token.tokenType);
    kept.push(
      isKeyword
        ? { ...token, tokenType: Identifier, tokenTypeIdx: Identifier.tokenTypeIdx! }
        : token
    );
    open.follow(token);
  });
  return kept;
}

/** The type which the visitor reads the part of a path with. */
function pathTypeOf(raw: string): TokenType {
  if (raw.startsWith('@')) return PathReference;
  return /^(?:\.|$)/.test(raw) ? RelativePath : UrlPath;
}

/** Make one path token of what stands behind "@use" or "@inherit" when it is no path yet. */
function finishPaths(tokens: readonly IToken[], source: string): IToken[] {
  const finished: IToken[] = [];
  let end = 0;
  tokens.forEach((token, at) => {
    if (token.startOffset < end) return;
    finished.push(token);
    const isImport = [Use, Inherit].includes(token.tokenType) && typeOf(tokens[at - 1]) === At;
    if (!isImport || PATHS.has(typeOf(tokens[at + 1])!)) return;
    const behind = token.endOffset! + 1;
    const [, space = '', raw = ''] = /^([ \t]*)([^\s(){}#"']*)/.exec(
      source.slice(behind, behind + 1000)
    )!;
    const start = behind + space.length;
    end = start + raw.length;
    const line = token.startLine!;
    const column = token.endColumn! + 1 + space.length;
    finished.push(
      createTokenInstance(
        pathTypeOf(raw),
        raw,
        start,
        end - 1,
        line,
        line,
        column,
        column + raw.length - 1
      )
    );
  });
  return finished;
}

/** What the visitor reads from a node without a check. */
const REQUIRED: Record<string, readonly string[]> = {
  metaBlock: ['At'],
  inheritDecl: ['At', 'pathRef'],
  useDecl: ['At', 'pathRef'],
  inlineUse: ['At', 'pathRef'],
  block: ['At', 'Identifier'],
  extendBlock: ['At', 'dotPath'],
  overrideBlock: ['At', 'dotPath'],
  headerDirective: ['At', 'Identifier', 'StringLiteral'],
  restrictionItem: ['Dash', 'StringLiteral'],
  field: ['value'],
  enumType: ['Enum', 'StringLiteral'],
  rangeType: ['Range', 'NumberLiteral'],
  dotPath: ['Identifier'],
  paramArg: ['Identifier', 'value'],
  paramDef: ['Identifier', 'paramType'],
  templateExpr: ['TemplateOpen', 'Identifier'],
};
/** Nodes which are one of several things, so one has to be there. */
const CHOICES = new Set(['value', 'typeExpr', 'paramType', 'pathRef']);

const IMPORT_WORDS = new Set<TokenType>([Use, Inherit]);
const IMPORTS = new Set(['inheritDecl', 'useDecl', 'inlineUse']);

/**
 * The place up to which the source is read for sure: all in front of it is valid, and there is no
 * text and no string of several lines. Behind it the words of a text can look like an import,
 * because the quotes can be the other way round.
 */
function endOfCertain(source: string, { lexResult, brokenAt }: BrokenSource): number {
  const isLong = ({ tokenType, image }: IToken): boolean =>
    tokenType === TextBlock || (tokenType === StringLiteral && /[\r\n]/.test(image));
  return Math.min(
    brokenAt,
    lexResult.errors[0]?.offset ?? source.length,
    lexResult.tokens.find(isLong)?.startOffset ?? source.length
  );
}

/**
 * Remove the imports from `end` on, what the parser made up and what misses its needed parts.
 * False when nothing is left.
 */
function prune(node: CstNode, end: number): boolean {
  const { name, children } = node;
  for (const [key, elements] of Object.entries(children)) {
    const kept = elements.filter((element) =>
      'children' in element ? prune(element, end) : element.startOffset >= 0
    );
    if (kept.length > 0) children[key] = kept;
    else delete children[key];
  }
  const isNameless = name === 'field' && Object.keys(children).every((key) => key === 'value');
  const isHalfRange = name === 'rangeType' && children['NumberLiteral']?.length !== 2;
  if (isNameless || isHalfRange) return false;
  if (IMPORTS.has(name) && (children['At']?.[0] as IToken)?.startOffset >= end) return false;
  if (CHOICES.has(name) && Object.keys(children).length === 0) return false;
  return (REQUIRED[name] ?? []).every((key) => children[key]);
}

/** A node without any child. */
export const emptyNode = (name: string): CstNode => ({ name, children: {} });

/** Give a declaration without a body an empty one. */
function addBody({ name, children }: CstNode): void {
  if (name === 'block' || name === 'extendBlock') {
    children['LBrace'] ??= children['At']!;
    children['blockContent'] ??= [emptyNode('blockContent')];
  }
  if (name === 'overrideBlock') {
    children['overrideBody'] ??= [emptyNode('overrideBody')];
    const body = children['overrideBody'][0] as CstNode;
    if (!body.children['value']) body.children['blockContent'] ??= [emptyNode('blockContent')];
  }
}

interface ParsedDeclaration {
  cst: CstNode;
  /** Whether the parser took the tokens as they are. */
  isWhole: boolean;
}

const repaired = (cst: CstNode): ParsedDeclaration => ({ cst, isWhole: false });

/** Parse one declaration, and once more without its unfinished parts when it is broken. */
function parseDeclaration(tokens: IToken[], source: string): ParsedDeclaration {
  const [at, name, next] = tokens;
  if (typeOf(name) === Identifier && name!.image !== 'override' && typeOf(next) !== LBrace) {
    // Behind a "}" too much the titles of a block stand outside of it
    if (name!.image === 'header') return repaired(emptyNode('program'));
    // Without its "{" the parser does not see a block
    const block = { name: 'block', children: { At: [at!], Identifier: [name!] } };
    return repaired({ name: 'program', children: { block: [block] } });
  }
  const parser = acquireParser();
  try {
    parser.input = tokens;
    const cst = parser.program();
    if (parser.errors.length === 0) return { cst, isWhole: true };
    parser.input = dropUnfinished(finishPaths(tokens, source));
    return repaired(parser.program());
  } catch {
    // Nested deeper than the stack allows, so only this declaration is left out
    return repaired(emptyNode('program'));
  } finally {
    releaseParser(parser);
  }
}

/** What the strict parse of a broken source gives. */
export interface BrokenSource {
  lexResult: ILexingResult;
  /** Offset of the first token which the parser does not take. */
  brokenAt: number;
}

/** A broken source, read as far as it is known. */
export interface RecoveredSource {
  lexResult: ILexingResult;
  /** A program which the visitor can read without a check. */
  cst: CstNode;
  /** The declarations which do not parse as they are, so the program misses parts of them. */
  broken: readonly OffsetRange[];
}

/**
 * Read a source which does not parse. Each declaration is parsed on its own, so a broken one
 * does not change the others. Quotes are only read another way when the lexer misses some.
 */
export function recoverSource(source: string, strict: BrokenSource): RecoveredSource {
  const isUnclosed = strict.lexResult.errors.some(({ offset, length }) =>
    /["']/.test(source.slice(offset, offset + length))
  );
  const lexResult = isUnclosed ? lexOpenQuotes(source) : strict.lexResult;
  const end = endOfCertain(source, strict);
  const cst = emptyNode('program');
  const broken: OffsetRange[] = [];
  for (const tokens of splitDeclarations(lexResult.tokens)) {
    const { cst: declaration, isWhole } = parseDeclaration(tokens, source);
    const first = tokens[0]!.startOffset;
    const last = tokens.at(-1)!.endOffset! + 1;
    const losesImport =
      last > end &&
      tokens.some((token) => token.startOffset >= end && IMPORT_WORDS.has(token.tokenType));
    if (!isWhole || losesImport) broken.push({ start: first, end: last });
    for (const [key, elements] of Object.entries(declaration.children)) {
      for (const element of elements) {
        if (!('children' in element) || !prune(element, end)) continue;
        addBody(element);
        cst.children[key] ??= [];
        cst.children[key].push(element);
      }
    }
  }
  return { lexResult, cst, broken };
}
