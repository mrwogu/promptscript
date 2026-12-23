import { describe, expect, it } from 'vitest';
import { escapeOutsideCodeSpans } from '../code-spans.js';

describe('escapeOutsideCodeSpans', () => {
  it.each([
    ['text', '__a__ in src/*', String.raw`\_\_a\_\_ in src/\*`],
    ['a code span', '`__a__` __b__', '`__a__` \\_\\_b\\_\\_'],
    ['escaped backticks', '\\`__a__\\`', '\\`\\_\\_a\\_\\_\\`'],
    ['a span behind an escaped backslash', '\\\\`__a__`', '\\\\`__a__`'],
    ['three backslashes', '\\\\\\`__a__`', '\\\\\\`\\_\\_a\\_\\_`'],
    ['a backslash inside a span', '`a\\` __b__', '`a\\` \\_\\_b\\_\\_'],
    ['the rest of a run behind an escaped backtick', '\\```__a__``', '\\```__a__``'],
    ['a backslash at the end', '__a__\\', '\\_\\_a\\_\\_\\'],
  ])('reads %s', (_name, text, expected) => {
    expect(escapeOutsideCodeSpans(text)).toBe(expected);
  });
});
