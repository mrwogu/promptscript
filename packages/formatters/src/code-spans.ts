import { mapParagraphs } from './paragraphs.js';

/**
 * Apply `transform` to the parts of a paragraph that are outside inline code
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

/** A character behind a backslash, or a run of underscores that can be bold. */
const UNDERSCORES = /\\[^\n]|_{2,}/g;

const escapeUnderscores = (text: string): string =>
  text.replaceAll(UNDERSCORES, (run) =>
    run.startsWith('_') ? String.raw`\_`.repeat(run.length) : run
  );

const escapeGlobs = (text: string): string => text.replaceAll('/*', String.raw`/\*`);

/**
 * Escape `__` (bold) and the `*` of glob paths such as `src/*`, as Prettier
 * does. Inline code and escaped text are kept as written.
 */
export function escapeOutsideCodeSpans(text: string): string {
  return mapOutsideCodeSpans(text, (part) => escapeGlobs(escapeUnderscores(part)));
}

/**
 * As `escapeOutsideCodeSpans`, but a `__` that is alone on its line, such as in
 * `__dirname`, stays as written. It has no partner, so it is never bold.
 */
export function escapePairsOutsideCodeSpans(text: string): string {
  const escapeLine = (line: string): string => {
    const runs = (line.match(UNDERSCORES) ?? []).filter((run) => run.startsWith('_'));
    return escapeGlobs(runs.length > 1 ? escapeUnderscores(line) : line);
  };
  return mapOutsideCodeSpans(text, (part) => part.split('\n').map(escapeLine).join('\n'));
}

/** Escape the text of Markdown that is not in a code block. */
export function escapeOutsideCode(text: string): string {
  return mapParagraphs(text.split('\n'), escapeOutsideCodeSpans).join('\n');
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
