/**
 * One letter with what composes with it: combining marks, Hangul vowel and
 * final jamo, halfwidth kana voicing marks and the Thai SARA AA of a split
 * SARA AM. The limit is the Stream-Safe one, so a long run of marks cannot make
 * normalization slow.
 */
const LETTER_WITH_MARKS =
  /[^](?:[\p{M}\u1160-\u11FF\uD7B0-\uD7FF\uFF9E\uFF9F]|(?<=\u0E4D\p{M}?)\u0E32){0,30}/gu;

/** ASCII text is already in NFKC form. */
export const NON_ASCII = /[\u0080-\uFFFF]/;

/** NFKC splits the Thai SARA AM in two, and the Thai patterns hold it whole. */
const SPLIT_SARA_AM = /\u0E4D(\p{M}?)\u0E32/u;

/** Text in NFKC form and where in the original text each of its characters comes from. */
export interface MatchText {
  text: string;
  sourceStarts: number[];
  sourceEnds: number[];
}

/**
 * NFKC-normalizes text one letter with its marks at a time, so fullwidth and
 * other compatibility forms ("Ｉgnore") match the ASCII patterns and decomposed
 * letters ("n" plus U+0301) match composed ones.
 *
 * @returns The normalized text, or undefined for ASCII text, which is that form already
 */
export function normalizeForMatching(text: string): MatchText | undefined {
  if (!NON_ASCII.test(text)) return undefined;
  let normalized = '';
  const sourceStarts: number[] = [];
  const sourceEnds: number[] = [];
  for (const { 0: letter, index } of text.matchAll(LETTER_WITH_MARKS)) {
    normalized +=
      letter.length === 1 && letter < '\u0080'
        ? letter
        : letter.normalize('NFKC').replace(SPLIT_SARA_AM, '$1\u0E33');
    while (sourceStarts.length < normalized.length) {
      sourceStarts.push(index);
      sourceEnds.push(index + letter.length);
    }
  }
  return { text: normalized, sourceStarts, sourceEnds };
}
