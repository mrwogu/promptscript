/**
 * One letter with what composes with it: combining marks, Hangul vowel and
 * final jamo, halfwidth kana voicing marks and the Thai SARA AA of a split
 * SARA AM. The limit is the Stream-Safe one, so a long run of marks cannot make
 * normalization slow. A mark composes with no white space or line break, so each
 * of those is on its own and a mark after it keeps its position.
 */
export const LETTER_WITH_MARKS =
  /\s|[^](?:[\p{M}\u1160-\u11FF\uD7B0-\uD7FF\uFF9E\uFF9F]|(?<=\u0E4D\p{M}?)\u0E32){0,30}/gu;

/** ASCII text is already in NFKC form, so it needs no other reading. */
export const NON_ASCII = /[\u0080-\uFFFF]/;

/**
 * Text without any of these has only clusters of one code point, so its composed
 * form is the form made one code point at a time.
 */
export const CAN_COMPOSE = /[\p{M}\u0E33\u1160-\u11FF\uD7B0-\uD7FF\uFF9E\uFF9F]/u;

/** NFKC splits the Thai SARA AM in two, and the Thai patterns hold it whole. */
const SPLIT_SARA_AM = /\u0E4D(\p{M}?)\u0E32/u;

/** The composed NFKC form of one cluster of LETTER_WITH_MARKS. */
export function composeCluster(cluster: string): string {
  return cluster.length === 1 && cluster < '\u0080'
    ? cluster
    : cluster.normalize('NFKC').replace(SPLIT_SARA_AM, '$1\u0E33');
}

/** Text in NFKC form and where in the original text each of its characters comes from. */
export interface MatchText {
  text: string;
  sourceStarts: number[];
}

/**
 * NFKC-normalizes text one letter with its marks at a time, so fullwidth and
 * other compatibility forms ("Ｉgnore") match the ASCII patterns and decomposed
 * letters ("n" plus U+0301) match composed ones.
 */
export function normalizeForMatching(text: string): MatchText {
  let normalized = '';
  const sourceStarts: number[] = [];
  for (const { 0: cluster, index } of text.matchAll(LETTER_WITH_MARKS)) {
    normalized += composeCluster(cluster);
    while (sourceStarts.length < normalized.length) sourceStarts.push(index);
  }
  return { text: normalized, sourceStarts };
}
