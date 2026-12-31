import type { CustomPatternMatcherFunc, IToken } from 'chevrotain';

/**
 * A run of four or more quotes that opens a long fence: nothing but spaces
 * follows it on its line. The lookbehind makes the run start a quote run.
 */
const FENCE_OPENER = /(?<!")"{4,}(?=[ \t]*\r?\n)/y;
/** A run of quotes that can close a long fence: the first thing on its line. */
const FENCE_CLOSER = /(?<=\n)[ \t]*("{4,})(?!")/g;
/** @internal */
export const TRIPLE_QUOTED = /"""[\s\S]*?"""/y;
/** Six, nine, ... quotes at the end of a line: empty blocks that look like a fence. */
const EMPTY_BLOCKS_RUN = /(?<!")(?:"""){2,}(?=[ \t]*(?:\r?\n|$))/y;
/** A line that opens a block, which text rarely holds. */
const BLOCK_HEADER_LINE = /^[ \t]*@\w[^\n{]*\{[ \t]*\r?$/m;

/** A line after which quotes open a text: a block header or a field name. */
const OPENS_TEXT_LINE = /^[ \t]*(?:@\w[^\n{]*\{[ \t]*(?:#.*)?|[\w-]+:)$/;
/** Quotes at the start of a line. */
const LINE_QUOTES = /^[ \t]*("{3,})/gm;

/** Closer end offsets by quote count, built once per tokenize call. */
const closerCache = new WeakMap<object, Map<number, number[]>>();

/**
 * Quote count of the long fence that starts at `offset`, if one does. Runs
 * whose length is a multiple of three are empty `"""` blocks, not fences.
 *
 * @internal
 */
export function openerAt(text: string, offset: number): number | undefined {
  FENCE_OPENER.lastIndex = offset;
  const length = FENCE_OPENER.exec(text)?.[0].length;
  return length !== undefined && length % 3 !== 0 ? length : undefined;
}

function indexClosers(text: string): Map<number, number[]> {
  const closers = new Map<number, number[]>();
  for (const match of text.matchAll(FENCE_CLOSER)) {
    const length = match[1]!.length;
    const ends = closers.get(length) ?? [];
    ends.push(match.index + match[0].length);
    closers.set(length, ends);
  }
  return closers;
}

/** First closer that starts after `offset`; `ends` is sorted. */
function closerAfter(ends: number[], offset: number, length: number): number | undefined {
  let low = 0;
  let high = ends.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ends[middle]! - length > offset) high = middle;
    else low = middle + 1;
  }
  return ends[low];
}

/**
 * Match a text block: a long fence when it has its closing line, otherwise the
 * triple quoted form, so sources without a closing line keep their meaning.
 *
 * @internal
 */
export const matchTextBlock: CustomPatternMatcherFunc = (
  text,
  offset,
  _tokens,
  groups
): RegExpExecArray | null => {
  const length = openerAt(text, offset);
  if (length !== undefined) {
    let closers = closerCache.get(groups);
    if (!closers) {
      closers = indexClosers(text);
      closerCache.set(groups, closers);
    }
    const end = closerAfter(closers.get(length) ?? [], offset, length);
    if (end !== undefined) return [text.slice(offset, end)] as RegExpExecArray;
  }
  TRIPLE_QUOTED.lastIndex = offset;
  return TRIPLE_QUOTED.exec(text);
};

/**
 * Quote count of a `TextBlock` token image that uses a long fence, or
 * `undefined` for the triple quoted form.
 *
 * @internal
 */
export function longFenceLength(image: string): number | undefined {
  const length = openerAt(image, 0);
  return length !== undefined && image.endsWith('"'.repeat(length)) ? length : undefined;
}

/** A problem with quotes that probably caused a parse to fail. */
export interface QuoteHint {
  message: string;
  token: IToken;
  /** True when no other quotes in the source can be the cause. */
  certain: boolean;
}

function unclosedFence(source: string, tokens: readonly IToken[]): QuoteHint | undefined {
  let closedBefore = false;
  let runsOn: IToken | undefined;
  let closedByOpener: IToken | undefined;
  for (const token of tokens) {
    const length = openerAt(source, token.startOffset);
    if (length === undefined) continue;
    if (longFenceLength(token.image) !== undefined) {
      closedBefore = true;
      if (closerOpensText(token.image, length)) closedByOpener ??= token;
      if (BLOCK_HEADER_LINE.test(token.image)) runsOn ??= token;
      continue;
    }
    const fence = '"'.repeat(length);
    return {
      message:
        `Unclosed text block fence ${fence}. Close it with a line that starts with exactly ` +
        `${fence}. A text line that starts with the same quotes closes the block early, ` +
        'so use a longer fence for such text.',
      token: runsOn ?? token,
      certain: !closedBefore && !source.includes('"""', token.startOffset + length),
    };
  }
  return closedByOpener && misplacedCloser(source, closedByOpener);
}

/**
 * True when the closing quotes look like the opener of the next text, and the
 * text holds the shorter run that was meant to close this one.
 */
function closerOpensText(image: string, length: number): boolean {
  const body = image.slice(length, -length).trimEnd();
  return (
    OPENS_TEXT_LINE.test(body.slice(body.lastIndexOf('\n') + 1)) &&
    Array.from(body.matchAll(LINE_QUOTES)).some((match) => match[1]!.length < length)
  );
}

function misplacedCloser(source: string, token: IToken): QuoteHint {
  const fence = '"'.repeat(openerAt(source, token.startOffset)!);
  return {
    message:
      `The text block fence ${fence} may only close where the next text opens one. ` +
      `If its text should end earlier, close it there with a line that starts with exactly ${fence}.`,
    token,
    certain: false,
  };
}

function emptyBlocksRun(source: string, tokens: readonly IToken[]): QuoteHint | undefined {
  for (const token of tokens) {
    EMPTY_BLOCKS_RUN.lastIndex = token.startOffset;
    const run = EMPTY_BLOCKS_RUN.exec(source)?.[0];
    if (run) {
      return {
        message: `${run} is read as empty """ blocks, not a fence. Use a fence of 4, 5 or 7 quotes.`,
        token,
        certain: false,
      };
    }
  }
  return undefined;
}

/**
 * Explain the quotes that probably made a source fail to parse.
 *
 * @internal
 */
export function findQuoteHint(source: string, tokens: readonly IToken[]): QuoteHint | undefined {
  return unclosedFence(source, tokens) ?? emptyBlocksRun(source, tokens);
}
