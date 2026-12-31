import type { IToken } from 'chevrotain';
import type { Comment } from './comments.js';
import {
  At,
  Bang,
  BooleanType,
  Colon,
  Dash,
  Enum,
  Equals,
  NumberLiteral,
  NumberType,
  Question,
  RParen,
  StringLiteral,
  StringType,
  TextBlock,
} from './lexer/tokens.js';
import { longFenceLength } from './lexer/text-block.js';
import { readTokens } from './parse.js';

/** Something the author wrote which the printed text does not hold. */
export interface SourceLoss {
  message: string;
  line: number;
  column: number;
}

/** One thing the author wrote, spelled the same way however it was laid out. */
interface Atom {
  readonly text: string;
  readonly token: IToken;
  /** Name of the field it is, or follows. */
  readonly field: string | undefined;
}

const ESCAPED: Record<string, string> = { n: '\n', t: '\t', r: '\r' };
/** Layout and grouping are left to the comparison of the parsed programs. */
const MARKS = new Set([At, Bang, Dash, Equals, Question]);
const WORD = /^[A-Za-z_./@$-]/;
const SIMPLE_TYPES = new Set([StringType, NumberType, BooleanType]);

/** Digit by digit, so that two numbers which round to the same float stay apart. */
function spellNumber(image: string): string {
  const [whole, fraction = ''] = image.split('.');
  let end = fraction.length;
  while (fraction[end - 1] === '0') end--;
  const digits = whole!.replace(/^(-?)0+(?=\d)/, '$1');
  return end === 0 ? digits : `${digits}.${fraction.slice(0, end)}`;
}

function spell(token: IToken): string | undefined {
  const { tokenType, image } = token;
  if (tokenType === NumberLiteral) return spellNumber(image);
  if (tokenType === StringLiteral) {
    return image
      .slice(1, -1)
      .replace(/\\([ntr"'\\])/g, (_match, escaped: string) => ESCAPED[escaped] ?? escaped);
  }
  if (tokenType === TextBlock) {
    const fence = longFenceLength(image) ?? 3;
    const lines = image.slice(fence, -fence).split('\n');
    return lines
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line !== '')
      .join('\n');
  }
  return MARKS.has(tokenType) || WORD.test(image) ? image : undefined;
}

/** The `?` of `name?: type = value` says nothing new, the printer leaves it out. */
function isImpliedMark(tokens: readonly IToken[], index: number): boolean {
  if (tokens[index]!.tokenType !== Question || tokens[index + 1]?.tokenType !== Colon) return false;
  const type = tokens[index + 2]?.tokenType;
  let end = index + 2;
  if (type === Enum) {
    while (end < tokens.length && tokens[end]!.tokenType !== RParen) end++;
  } else if (type === undefined || !SIMPLE_TYPES.has(type)) {
    return false;
  }
  return tokens[end + 1]?.tokenType === Equals;
}

function isKey(tokens: readonly IToken[], index: number): boolean {
  let next = index + 1;
  while (tokens[next]?.tokenType === Question || tokens[next]?.tokenType === Bang) next++;
  return tokens[next]?.tokenType === Colon;
}

function atomsOf(source: string): Atom[] {
  const tokens = readTokens(source);
  const atoms: Atom[] = [];
  let field: string | undefined;
  tokens.forEach((token, index) => {
    const text = spell(token);
    if (text === undefined || isImpliedMark(tokens, index)) return;
    if (isKey(tokens, index)) field = text;
    atoms.push({ text, token, field });
  });
  return atoms;
}

function at(token: IToken, what: string): SourceLoss {
  const line = token.startLine!;
  const column = token.startColumn!;
  return { message: `${what.replace('{at}', `at line ${line}, column ${column}`)}.`, line, column };
}

function describeLoss(written: Atom, printed: Atom | undefined): SourceLoss {
  const { token, field } = written;
  const isNumber = token.tokenType === NumberLiteral;
  if (isNumber && printed?.token.tokenType === NumberLiteral) {
    return at(token, `The number ${token.image} {at} would be written as ${printed.token.image}`);
  }
  if (field === undefined) return at(token, `\`${token.image.slice(0, 40)}\` {at} would get lost`);
  return at(
    token,
    `A value of the field "${field}" {at} would get lost. ` +
      'A field which stands twice keeps only its last value'
  );
}

function lostComment(
  written: readonly Comment[],
  printed: readonly Comment[]
): SourceLoss | undefined {
  const left = new Map<string, number>();
  for (const { text } of printed) {
    left.set(text.trimEnd(), (left.get(text.trimEnd()) ?? 0) + 1);
  }
  for (const { text, kind, loc } of written) {
    if (kind !== 'comment') continue;
    const count = left.get(text.trimEnd()) ?? 0;
    if (count === 0) {
      return {
        message: `The comment at line ${loc.line}, column ${loc.column} would get lost.`,
        line: loc.line,
        column: loc.column,
      };
    }
    left.set(text.trimEnd(), count - 1);
  }
  return undefined;
}

/**
 * Compare a source with its printed form token by token. The parser itself drops
 * some of what was written, so equal programs do not prove that nothing is gone.
 */
export function findSourceLoss(
  source: { text: string; comments: readonly Comment[] },
  printed: { text: string; comments: readonly Comment[] }
): SourceLoss | undefined {
  const written = atomsOf(source.text);
  const kept = atomsOf(printed.text);
  const index = written.findIndex((atom, position) => atom.text !== kept[position]?.text);
  if (index !== -1) return describeLoss(written[index]!, kept[index]);
  return lostComment(source.comments, printed.comments);
}
