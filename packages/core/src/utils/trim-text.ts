const indentWidth = (line: string): number => line.length - line.trimStart().length;

/**
 * Trim a text, but keep the indentation of its first line when a later line has less.
 *
 * Then the indentation is part of the text: it can make an indented code block or a nested list
 * item. When no line has less, it is only the layout of the source, so it goes as with `trim()`.
 *
 * @param text - Text such as the value of a parsed text block
 * @returns The trimmed text
 * @internal Shared by the resolver and the formatters.
 */
export function trimText(text: string): string {
  const trimmed = text.trim();
  const start = indentWidth(text);
  const indent = text.slice(text.lastIndexOf('\n', start) + 1, start);
  if (indent === '') return trimmed;
  const [, ...rest] = trimmed.split('\n');
  const isDeeper = rest.some((line) => line.trim() !== '' && indentWidth(line) < indent.length);
  return isDeeper ? indent + trimmed : trimmed;
}
