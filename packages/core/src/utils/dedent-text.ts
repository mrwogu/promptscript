/**
 * Remove the common indentation of all lines and trim the text.
 *
 * The first line counts too, so give it raw text: after a `trim()` the first
 * line has no indentation and nothing is removed from the lines below.
 *
 * @param text - Text as written in the source
 * @returns Text without its common indentation
 * @internal Used by the resolver and formatters for Markdown bodies.
 */
export function dedentText(text: string): string {
  const lines = text.split('\n');
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => line.length - line.trimStart().length);
  const margin = Math.min(...indents);
  return Number.isFinite(margin)
    ? lines
        .map((line) => line.slice(margin))
        .join('\n')
        .trim()
    : '';
}
