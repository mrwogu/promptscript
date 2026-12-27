const STRING = /"(?:[^"\\]|\\.)*"/;
const LINE_COMMENT = /\/\/.*/;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//;
const LAST_COMMA = /,(?=\s*[\]}])/;

/** Remove the matches which are not inside of a string. */
function without(text: string, ...patterns: RegExp[]): string {
  const source = [STRING, ...patterns].map((pattern) => pattern.source).join('|');
  return text.replaceAll(new RegExp(source, 'g'), (match) => (match.startsWith('"') ? match : ''));
}

/** Parse JSON which may have comments and a comma after the last entry. */
export function parseJsonc(text: string): unknown {
  const json = without(text.replace(/^\uFEFF/, ''), LINE_COMMENT, BLOCK_COMMENT);
  return JSON.parse(without(json, LAST_COMMA));
}
