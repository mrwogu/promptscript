/**
 * Remove the common indentation of all lines and trim the text.
 *
 * The first line counts too, so give it raw text: after a `trim()` the first
 * line has no indentation and nothing is removed from the lines below. White
 * space alone on a line is removed, but not the carriage return of its end.
 *
 * @param text - Text as written in the source
 * @returns Text without its common indentation
 * @internal Used by the resolver and formatters for Markdown bodies.
 */
export function dedentText(text: string): string {
  // A byte order mark is not text, and would count as a line without indentation
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => line.search(/[^ \t]/));
  // No spread here, a long text has more lines than a call can have arguments
  const margin = indents.reduce((least, indent) => Math.min(least, indent), Infinity);
  return Number.isFinite(margin)
    ? lines
        .map((line) => (line.trim() ? line.slice(margin) : line.replaceAll(/[^\r]+/g, '')))
        .join('\n')
        .trim()
    : '';
}
