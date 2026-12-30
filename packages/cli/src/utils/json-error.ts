/**
 * The error to throw for a file that could not be read as JSON. `JSON.parse` quotes
 * the text of the file in its message, and a settings file can hold a token, so a
 * syntax error gives neither its message nor itself as the cause.
 * @param prefix - What failed, without a colon.
 */
export function jsonFileError(prefix: string, error: unknown): Error {
  if (error instanceof SyntaxError) {
    const place = /\(line \d+ column \d+\)/.exec(error.message)?.[0];
    const reason = ['it is not valid JSON', place].filter(Boolean).join(' ');
    return new Error(`${prefix}: ${reason}`);
  }
  const reason = error instanceof Error ? error.message : String(error);
  return new Error(`${prefix}: ${reason}`, { cause: error });
}

/** Parse JSON text. A byte order mark, which some editors write, is ignored. */
export function parseJsonText(content: string): unknown {
  return JSON.parse(content.replace(/^\uFEFF/, '')) as unknown;
}

/** The problem of text which is valid JSON of another kind, such as a list. */
export const NOT_A_JSON_OBJECT = 'it does not hold a JSON object';

/** Why text could not be read as a JSON object, without any part of the text. */
export function jsonObjectProblem(content: string): string | undefined {
  try {
    const parsed = parseJsonText(content);
    const isObject = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
    return isObject ? undefined : NOT_A_JSON_OBJECT;
  } catch (error) {
    const place = /\(line (\d+) column (\d+)\)/.exec((error as Error).message);
    const where = place ? ` at line ${place[1]}, column ${place[2]}` : '';
    return `syntax error${where}; comments and trailing commas are not allowed`;
  }
}
