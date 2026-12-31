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
  LBrace,
  LBracket,
  LParen,
  NumberLiteral,
  NumberType,
  Question,
  RBrace,
  RBracket,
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
  /** The fields it is in, the outermost first. */
  readonly owners: readonly Owner[];
}

/** A field, with how often each name stands in the object which holds it. */
interface Owner {
  readonly name: string;
  readonly names: ReadonlyMap<string, number>;
}

/** An object, list or argument list which is being read. */
interface Scope {
  readonly names: Map<string, number>;
  /** The field whose value is being read. */
  field: string | undefined;
}

const OPENERS = new Set([LBrace, LBracket, LParen]);
const CLOSERS = new Set([RBrace, RBracket, RParen]);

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

/** Keeps the stack of scopes, so that each atom knows its fields. */
function atomsOf(source: string): Atom[] {
  const tokens = readTokens(source);
  const atoms: Atom[] = [];
  const scopes: Scope[] = [{ names: new Map(), field: undefined }];
  const endValue = (index: number): void => {
    // A default still belongs to the field
    if (tokens[index + 1]?.tokenType !== Equals) scopes.at(-1)!.field = undefined;
  };
  tokens.forEach((token, index) => {
    const { tokenType } = token;
    if (OPENERS.has(tokenType)) scopes.push({ names: new Map(), field: undefined });
    if (CLOSERS.has(tokenType) && scopes.length > 1) {
      scopes.pop();
      endValue(index);
    }
    const text = spell(token);
    if (text === undefined || isImpliedMark(tokens, index)) return;
    const isName = !MARKS.has(tokenType) && isKey(tokens, index);
    if (isName) {
      const scope = scopes.at(-1)!;
      scope.field = text;
      scope.names.set(text, (scope.names.get(text) ?? 0) + 1);
    }
    const owners = scopes.flatMap(({ names, field }) =>
      field === undefined ? [] : [{ name: field, names }]
    );
    atoms.push({ text, token, owners });
    if (!isName && !MARKS.has(tokenType)) endValue(index);
  });
  return atoms;
}

function at(token: IToken, what: string, why = ''): SourceLoss {
  const line = token.startLine!;
  const column = token.startColumn!;
  return { message: `${what} at line ${line}, column ${column} ${why}`, line, column };
}

function describeLoss(written: Atom, printed: Atom | undefined): SourceLoss {
  const { token, owners } = written;
  const twice = [...owners].reverse().find(({ name, names }) => names.get(name)! > 1);
  if (twice) {
    return at(
      token,
      `A value of the field "${twice.name}"`,
      'would get lost. A field which stands twice keeps only its last value.'
    );
  }
  if (token.tokenType === NumberLiteral && printed?.token.tokenType === NumberLiteral) {
    return at(token, `The number ${token.image}`, `would be written as ${printed.token.image}.`);
  }
  return at(token, `\`${token.image.slice(0, 40)}\``, 'would get lost.');
}

/**
 * The printer puts a text into the title-only text before it, which parses to
 * the same program.
 */
function isJoinedTitle(title: Atom, text: Atom | undefined, printed: string | undefined): boolean {
  if (title.token.tokenType !== TextBlock || text?.token.tokenType !== TextBlock) return false;
  if (!title.text.startsWith('## ') || title.text.includes('\n')) return false;
  return printed === [title.text, text.text].filter(Boolean).join('\n');
}

function firstLoss(written: readonly Atom[], kept: readonly Atom[]): SourceLoss | undefined {
  let position = 0;
  for (let index = 0; index < written.length; index++, position++) {
    const atom = written[index]!;
    if (atom.text === kept[position]?.text) continue;
    if (!isJoinedTitle(atom, written[index + 1], kept[position]?.text)) {
      return describeLoss(atom, kept[position]);
    }
    index++;
  }
  return undefined;
}

/** The texts of the atoms, with each title joined to the text behind it. */
function joinTitles(atoms: readonly Atom[]): string[] {
  const texts: string[] = [];
  for (let index = 0; index < atoms.length; index++) {
    const { text } = atoms[index]!;
    const next = atoms[index + 1];
    const joined = [text, next?.text].filter(Boolean).join('\n');
    if (isJoinedTitle(atoms[index]!, next, joined)) {
      texts.push(joined);
      index++;
    } else {
      texts.push(text);
    }
  }
  return texts;
}

/** Equal when the printer only moved things, as it does with keys which are numbers. */
function bag(atoms: readonly Atom[]): string {
  return JSON.stringify(joinTitles(atoms).sort((a, b) => a.localeCompare(b)));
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
  const loss = bag(written) === bag(kept) ? undefined : firstLoss(written, kept);
  return loss ?? lostComment(source.comments, printed.comments);
}
