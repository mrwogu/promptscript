import type { SourceLocation } from '@promptscript/core';
import type { Range } from 'vscode-languageserver';

/** A string, a name with an optional `@`, or any other single character. */
// `u`, so one character can be two UTF-16 code units
const WORD = /^(?:"[^"]*"?|@?[\w-]+|\S)/u;
const BOM = '\uFEFF';

export function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/**
 * The only place which turns a parser location into an LSP range. The parser gives no
 * end position yet, so the range covers the word which starts at the location.
 */
export function toRange(location: SourceLocation | undefined, lines: readonly string[]): Range {
  const line = Math.min(Math.max((location?.line ?? 1) - 1, 0), lines.length - 1);
  const text = lines[line]!;
  // The lexer does not count the byte order mark of the first line
  const skipped = line === 0 && text.startsWith(BOM) ? BOM.length : 0;
  let start = Math.min(Math.max((location?.column ?? 1) - 1, 0) + skipped, text.length);
  // An error behind the last character still needs something to underline
  if (start === text.length && start > 0) {
    start -= (text.codePointAt(start - 2) ?? 0) > 0xff_ff ? 2 : 1;
  }
  const word = WORD.exec(text.slice(start))?.[0];
  const end = Math.min(start + (word?.length ?? 1), text.length);
  return { start: { line, character: start }, end: { line, character: end } };
}
