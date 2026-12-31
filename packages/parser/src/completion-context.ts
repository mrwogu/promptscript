import { BLOCK_TYPES } from '@promptscript/core';
import type { IToken } from 'chevrotain';
import {
  At,
  Bang,
  Colon,
  COMMENT_GROUP,
  Dash,
  Dot,
  Equals,
  LBrace,
  LBracket,
  LParen,
  Question,
  RBrace,
  RBracket,
  RParen,
  StringLiteral,
  TemplateOpen,
  TemplateClose,
  TextBlock,
  tokenize,
} from './lexer/index.js';
import { longFenceLength, openerAt } from './lexer/text-block.js';

/** @internal Position before the character at a UTF-16 offset. */
export type CompletionContext =
  | { kind: 'directive' }
  | { kind: 'field'; block: string; scope: 'block' | 'entry' }
  | { kind: 'path'; directive: 'use' | 'inherit' }
  | { kind: 'block' }
  | { kind: 'none' };

const NONE: CompletionContext = { kind: 'none' };

const ARGUMENT_DIRECTIVES: ReadonlySet<string> = new Set(['use', 'inherit', 'extend', 'override']);
/** Directives which cannot stand inside a block, unlike `@use` and `@header`. */
const TOP_LEVEL: ReadonlySet<string> = new Set([
  ...BLOCK_TYPES,
  'meta',
  'inherit',
  'extend',
  'override',
]);

/** Tokens behind which only a value can be written, or the rest of one. */
const BEFORE_VALUE = new Set([Colon, Equals, Dash, Dot, Question, Bang]);

/** Where the word which ends at `offset` starts. */
function wordStart(source: string, offset: number): number {
  // A walk back, because `/[\w-]*$/` would scan the whole text before the cursor
  let start = offset;
  while (start > 0 && /[\w-]/.test(source.charAt(start - 1))) start--;
  return start;
}

/** What can stand behind the target of `@extend` or `@override`. */
function targetContext(rest: string): CompletionContext | undefined {
  if (/^\s+[\w-]*$/.test(rest)) return { kind: 'block' };
  // Behind a dot follows a name of the target, which only the other file knows
  return /^\s+[\w-]+\.[\w.-]*[ \t]*$/.test(rest) ? NONE : undefined;
}

/** What follows `@use`, `@inherit`, `@extend` or `@override`. A partial path can hold an @. */
function argumentContext(
  source: string,
  tokens: readonly IToken[],
  offset: number
): CompletionContext | undefined {
  for (let i = tokens.length - 2; i >= 0; i--) {
    const token = tokens[i]!;
    if (token.tokenType === LBrace || token.tokenType === RBrace) break;
    if (token.tokenType !== At) continue;
    const name = tokens[i + 1]!;
    if (!ARGUMENT_DIRECTIVES.has(name.image)) continue;
    const rest = source.slice(name.endOffset! + 1, offset);
    if (name.image === 'use' || name.image === 'inherit') {
      return /^\s+[^\s{}()]*$/.test(rest) ? { kind: 'path', directive: name.image } : undefined;
    }
    return targetContext(rest);
  }
  return undefined;
}

/** Whether the offset is in a string or a text block which `token` starts in front of it. */
function isInText(source: string, token: IToken, offset: number): boolean {
  const type = token.tokenType;
  if (type !== StringLiteral && type !== TextBlock) return false;
  // Right behind a closing quote nothing can start. It can also be a third quote to come
  if (offset <= token.endOffset! + 1) return true;
  // Without a closer the lexer can fall back to a shorter string
  if (type === StringLiteral && source.startsWith('"""', token.startOffset)) return true;
  return !!openerAt(source, token.startOffset) && !longFenceLength(token.image);
}

/** Where the tokens in front of the offset leave the file. */
interface Nesting {
  readonly tokens: IToken[];
  readonly open: IToken[];
  /** Index of the last top level `@` at the start of a line. Nothing in front of it counts. */
  recovered: number;
  /** Index of the `@` of the directive which the open braces belong to. */
  directive: number;
  block: string | undefined;
  /** An `@extend` or `@override` of one entry, such as `skills.review`. */
  entry: boolean;
}

/** Number of `.name` segments which start at `index`. */
function dotsFrom(tokens: readonly IToken[], index: number): number {
  let count = 0;
  while (tokens[index + count * 2]?.tokenType === Dot) count++;
  return count;
}

/** Read which block the first brace behind a directive opens. */
function enterBlock(nesting: Nesting): void {
  const { tokens, directive } = nesting;
  if (directive < 0) return;
  const name = tokens[directive + 1]?.image;
  const operation = name === 'extend' || name === 'override';
  const depth = operation ? dotsFrom(tokens, directive + 3) : 0;
  const target = operation ? tokens[directive + 2]?.image : name;
  // A path of two dots ends inside of an entry, where no field list applies
  nesting.block = depth > 1 ? undefined : target;
  nesting.entry = depth === 1;
}

function readToken(nesting: Nesting, token: IToken, next: string): void {
  const { open, tokens } = nesting;
  const type = token.tokenType;
  if (type === At) {
    // A block which is not closed yet must not swallow the blocks below it
    if (token.startColumn === 1 && TOP_LEVEL.has(next)) {
      open.length = 0;
      nesting.recovered = tokens.length;
    }
    if (!open.length) nesting.directive = tokens.length;
  } else if (type === LBrace) {
    if (!open.length) enterBlock(nesting);
    open.push(token);
  } else if (type === LBracket || type === LParen || type === TemplateOpen) {
    open.push(token);
  } else if (type === RBrace || type === RBracket || type === RParen || type === TemplateClose) {
    open.pop();
    if (!open.length) {
      nesting.block = undefined;
      nesting.directive = -1;
    }
  }
  tokens.push(token);
}

/** Whether only a value can be written at `start`: in a list, or behind a key. */
function isAtValue({ tokens, open, recovered }: Nesting, start: number): boolean {
  if (open.some((t) => t.tokenType !== LBrace)) return true;
  let index = tokens.length - 1;
  while (index >= 0 && tokens[index]!.startOffset >= start) index--;
  return index >= recovered && BEFORE_VALUE.has(tokens[index]!.tokenType);
}

/** A directive behind an `@` which stands at `at`. */
function atContext(source: string, nesting: Nesting, at: number): CompletionContext {
  // Behind other characters the @ is part of an address
  if (at && !/[\s{}\uFEFF]/.test(source.charAt(at - 1))) return NONE;
  return isAtValue(nesting, at) ? NONE : { kind: 'directive' };
}

/** A field of the block, when a key can start at `start`. */
function fieldContext(
  source: string,
  nesting: Nesting,
  start: number,
  offset: number
): CompletionContext {
  const { open, block, entry } = nesting;
  if (!block || open.length + Number(entry) > 2) return NONE;
  // A key starts with a letter and stands apart, so `15`, `./src` and `a.b` are values
  if (start < offset && !/[A-Za-z_]/.test(source.charAt(start))) return NONE;
  if (start && !/[\s{},\])\uFEFF]/.test(source.charAt(start - 1))) return NONE;
  if (isAtValue(nesting, start)) return NONE;
  return { kind: 'field', block, scope: open.length === 2 || entry ? 'entry' : 'block' };
}

/**
 * Whether the text behind the name of a field has its separator already, as in `name:`,
 * `name?:` or `name !:`. An editor then inserts just the name.
 *
 * @internal
 */
export function hasFieldSeparator(textAfterName: string): boolean {
  return /^[ \t]*[:?!=]/.test(textAfterName);
}

function isInCommentOrBrokenText(
  source: string,
  { groups, errors }: ReturnType<typeof tokenize>,
  offset: number
): boolean {
  const comments = groups[COMMENT_GROUP]!;
  if (comments.some((t) => t.startOffset < offset && offset <= t.endOffset! + 1)) return true;
  // A single unfinished string has no token. The lexer reports its opener instead
  return errors.some(
    (e) => e.offset < offset && /["']/.test(source.slice(e.offset, e.offset + e.length))
  );
}

/** @internal Infer completions without requiring the surrounding program to parse. */
export function getCompletionContext(source: string, offset: number): CompletionContext {
  const result = tokenize(source);
  if (isInCommentOrBrokenText(source, result, offset)) return NONE;

  const nesting: Nesting = {
    tokens: [],
    open: [],
    recovered: 0,
    directive: -1,
    block: undefined,
    entry: false,
  };
  for (const [index, token] of result.tokens.entries()) {
    if (token.startOffset >= offset) break;
    if (isInText(source, token, offset)) return NONE;
    readToken(nesting, token, result.tokens[index + 1]?.image ?? '');
  }

  const argument = argumentContext(source, nesting.tokens, offset);
  if (argument) return argument;
  const start = wordStart(source, offset);
  if (source.charAt(start - 1) === '@') return atContext(source, nesting, start - 1);
  return nesting.open.length ? fieldContext(source, nesting, start, offset) : { kind: 'directive' };
}
