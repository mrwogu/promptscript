import { createFenceTracker, isListLine } from './code-fences.js';

/**
 * Apply `transform` to the parts of a paragraph that are outside inline code
 * spans. Code spans open and close with backtick runs of the same length. An
 * escaped backtick opens none.
 */
function mapOutsideCodeSpans(line: string, transform: (part: string) => string): string {
  if (!line.includes('`')) return transform(line);
  let output = '';
  let index = 0;
  let textStart = 0;
  while (index < line.length) {
    if (line[index] !== '`') {
      // A backslash takes the next character with it.
      index += line[index] === '\\' ? 2 : 1;
      continue;
    }
    let runEnd = index;
    while (line[runEnd] === '`') runEnd++;
    const fence = line.slice(index, runEnd);
    const close = findClosingBacktickRun(line, runEnd, fence.length);
    if (close === -1) {
      index = runEnd;
      continue;
    }
    output += transform(line.slice(textStart, index)) + line.slice(index, close + fence.length);
    index = close + fence.length;
    textStart = index;
  }
  return output + transform(line.slice(textStart));
}

/**
 * Escape `__` (bold) and the `*` of glob paths such as `src/*`, as Prettier
 * does. Inline code is kept as written.
 */
export function escapeOutsideCodeSpans(text: string): string {
  return mapOutsideCodeSpans(text, (part) =>
    part.replaceAll('__', String.raw`\_\_`).replaceAll('/*', String.raw`/\*`)
  );
}

/** Escape the text of Markdown that is not in a code block. */
export function escapeOutsideCode(text: string): string {
  return mapParagraphs(text.split('\n'), escapeOutsideCodeSpans).join('\n');
}

/** As `escapeOutsideCodeSpans`, but a single `__` such as in `__dirname` stays. */
export function escapePairsOutsideCodeSpans(text: string): string {
  return mapOutsideCodeSpans(text, (part) =>
    part
      // __name__ -> \_\_name\_\_ (prevents bold)
      .replaceAll(/__([^_\n]+)__/g, String.raw`\_\_$1\_\_`)
      .replaceAll('/*', String.raw`/\*`)
  );
}

/** Blank lines, headings, table rows and rules are never part of a paragraph. */
const NO_PARAGRAPH = /^\s*(?:$|#{1,6}(?:\s|$)|\||([-*_=])(?:\s*\1){2,}\s*$)/;
const QUOTE = /^\s*>/;

/**
 * Apply `transform` to every paragraph outside code blocks. A code span can go
 * over the lines of a paragraph, but not over its end, so a lone backtick has
 * no effect on the text behind it. `transform` must keep the number of lines.
 */
export function mapParagraphs(
  lines: readonly string[],
  transform: (paragraph: string) => string
): string[] {
  const track = createFenceTracker();
  const result: string[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length > 0) result.push(...transform(paragraph.join('\n')).split('\n'));
    paragraph = [];
  };

  for (const line of lines) {
    if (track(line) !== 'text') {
      flush();
      result.push(line);
      continue;
    }
    const isAlone = NO_PARAGRAPH.test(line);
    const startsQuote = QUOTE.test(line) && !QUOTE.test(paragraph.at(-1) ?? '');
    if (isAlone || startsQuote || isListLine(line)) flush();
    paragraph.push(line);
    if (isAlone) flush();
  }
  flush();
  return result;
}

function findClosingBacktickRun(line: string, from: number, length: number): number {
  let index = from;
  while (index < line.length) {
    if (line[index] !== '`') {
      index++;
      continue;
    }
    let runEnd = index;
    while (line[runEnd] === '`') runEnd++;
    if (runEnd - index === length) return index;
    index = runEnd;
  }
  return -1;
}
