import { widthOf } from './indent-columns.js';

/**
 * Trim a text, but keep the indentation of its first line when a later line has less.
 *
 * Then the indentation is part of the text: it can make an indented code block or a nested list
 * item. When no line has less, it is only the layout of the source, so it goes as with `trim()`.
 *
 * @param text - Text such as the value of a parsed text block, or the body of a Markdown file
 * @returns The trimmed text
 * @internal Shared by the resolver and the formatters.
 */
export function trimText(text: string): string {
  const trimmed = text.trim();
  const end = text.length - text.trimStart().length;
  let start = end;
  while (text[start - 1] === ' ' || text[start - 1] === '\t') start--;
  if (start === end) return trimmed;
  const indent = text.slice(start, end);
  const [, ...rest] = trimmed.split('\n');
  const isDeeper = rest.some(
    (line) => line.trim() !== '' && widthOf(line.slice(0, line.search(/[^ \t]/))) < widthOf(indent)
  );
  return isDeeper ? indent + trimmed : trimmed;
}
