/**
 * The error to throw for a file that could not be read as JSON. `JSON.parse` quotes
 * the text of the file in its message, and a settings file can hold a token, so a
 * syntax error gives neither its message nor itself as the cause.
 * @param prefix - What failed, without a colon.
 */
export function jsonFileError(prefix: string, error: unknown): Error {
  if (error instanceof SyntaxError) {
    const place = /\(line \d+ column \d+\)/.exec(error.message)?.[0];
    return new Error(`${prefix}: it is not valid JSON${place ? ` ${place}` : ''}`);
  }
  const reason = error instanceof Error ? error.message : String(error);
  return new Error(`${prefix}: ${reason}`, { cause: error });
}
