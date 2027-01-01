// An open string or comment goes to the end, or a search would start again at each of its quotes
const STRING = /"(?:[^"\\]|\\[\s\S])*"?/;
const LINE_COMMENT = /\/\/.*/;
const BLOCK_COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/;
const COMMENT = /^\/(?:\/|\*[\s\S]*\*\/$)/;
const LAST_COMMA = /,(?=\s*[\]}])/;

/** Parse JSON which may have comments and a comma after the last entry. */
export function parseJsonc(text: string): unknown {
  const comments = new RegExp(
    [STRING, LINE_COMMENT, BLOCK_COMMENT].map(({ source }) => source).join('|'),
    'g'
  );
  // The space keeps the text on both sides apart. An open comment stays, so that the parse fails.
  const plain = text
    .replace(/^\uFEFF/, '')
    .replaceAll(comments, (match) => (COMMENT.test(match) ? ' ' : match));
  const commas = new RegExp(`${STRING.source}|${LAST_COMMA.source}`, 'g');
  return JSON.parse(plain.replaceAll(commas, (match) => (match === ',' ? '' : match)));
}
