import type { CustomPatternMatcherFunc, IToken } from 'chevrotain';

/**
 * A run of four or more quotes that opens a long fence: nothing but spaces
 * follows it on its line. The lookbehind makes the run start a quote run.
 */
const FENCE_OPENER = /(?<!")"{4,}(?=[ \t]*\r?\n)/y;
/** A run of quotes that can close a long fence: the first thing on its line. */
const FENCE_CLOSER = /(?<=\n)[ \t]*("{4,})(?!")/g;
const TRIPLE_QUOTED = /"""[\s\S]*?"""/y;

/** Closer end offsets by quote count, built once per tokenize call. */
const closerCache = new WeakMap<object, Map<number, number[]>>();

/**
 * Quote count of the long fence that starts at `offset`, if one does. Runs
 * whose length is a multiple of three are empty `"""` blocks, not fences.
 */
function openerAt(text: string, offset: number): number | undefined {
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
export const matchTextBlock: CustomPatternMatcherFunc = (text, offset, _tokens, groups) => {
  const length = openerAt(text, offset);
  if (length !== undefined) {
    let closers = closerCache.get(groups);
    if (!closers) {
      closers = indexClosers(text);
      closerCache.set(groups, closers);
    }
    const end = closerAfter(closers.get(length) ?? [], offset, length);
    if (end !== undefined) return [text.slice(offset, end)];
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

/**
 * First token that looks like the opener of a long fence but did not become one,
 * which means its closing line is missing.
 *
 * @internal
 */
export function findUnclosedFence(
  source: string,
  tokens: readonly IToken[]
): { token: IToken; length: number } | undefined {
  for (const token of tokens) {
    const length = openerAt(source, token.startOffset);
    if (length !== undefined && longFenceLength(token.image) === undefined) {
      return { token, length };
    }
  }
  return undefined;
}
