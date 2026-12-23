import { createFenceTracker } from './code-fences.js';

/**
 * Apply `transform` to the parts of a line that are outside inline code
 * spans. Code spans open and close with backtick runs of the same length. An
 * escaped backtick opens none.
 */
export function mapOutsideCodeSpans(line: string, transform: (part: string) => string): string {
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

/** Escape the lines of a Markdown text that are not in a code block. */
export function escapeOutsideCode(text: string): string {
  const track = createFenceTracker();
  return text
    .split('\n')
    .map((line) => (track(line) === 'text' ? escapeOutsideCodeSpans(line) : line))
    .join('\n');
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
