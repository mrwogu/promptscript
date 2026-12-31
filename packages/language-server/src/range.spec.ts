import { describe, expect, it } from 'vitest';
import { splitLines, toRange } from './range.js';

const at = (line: number, column: number) => ({ file: 'a.prs', line, column });
const span = (line: number, start: number, end: number) => ({
  start: { line, character: start },
  end: { line, character: end },
});

describe('toRange', () => {
  const lines = splitLines('@meta {\r\n  id: "a b"\n}\n');

  it('covers the word which starts at the location', () => {
    expect(toRange(at(1, 1), lines)).toEqual(span(0, 0, 5));
    expect(toRange(at(2, 3), lines)).toEqual(span(1, 2, 4));
  });

  it('covers a string or a single character', () => {
    expect(toRange(at(2, 7), lines)).toEqual(span(1, 6, 11));
    expect(toRange(at(1, 7), lines)).toEqual(span(0, 6, 7));
  });

  it('underlines the last character for a location behind the line', () => {
    expect(toRange(at(1, 8), lines)).toEqual(span(0, 6, 7));
    expect(toRange(at(9, 9), lines)).toEqual(span(3, 0, 0));
  });

  it('underlines one character of a gap', () => {
    expect(toRange(at(2, 1), lines)).toEqual(span(1, 0, 1));
  });

  it('covers both halves of a character outside the basic plane', () => {
    expect(toRange(at(1, 1), ['\u{1F600}'])).toEqual(span(0, 0, 2));
    expect(toRange(at(1, 9), ['a \u{1F600}'])).toEqual(span(0, 2, 4));
  });

  it('skips the byte order mark, which the columns of the parser do not count', () => {
    expect(toRange(at(1, 1), ['\uFEFF@meta {', '}'])).toEqual(span(0, 1, 6));
    expect(toRange(at(2, 1), ['\uFEFF@meta {', '}'])).toEqual(span(1, 0, 1));
  });

  it('underlines the only character of a line', () => {
    expect(toRange(at(1, 9), ['a'])).toEqual(span(0, 0, 1));
  });

  it('takes the first line without a location', () => {
    expect(toRange(undefined, lines)).toEqual(span(0, 0, 5));
  });
});
