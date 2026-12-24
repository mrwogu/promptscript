import { describe, expect, it } from 'vitest';
import { trimText } from '../trim-text.js';

describe('trimText', () => {
  it.each([
    ['code before text', '    a\n    b\n\nc', '    a\n    b\n\nc'],
    ['blank lines before the code', '\n  \n    a\n\nc\n  ', '    a\n\nc'],
    ['tabs', '\ta\nb', '\ta\nb'],
    ['a tab above fewer columns of spaces', '\ta\n  b', '\ta\n  b'],
    ['a byte order mark before the indent', '\uFEFF    a\nb', '    a\nb'],
    ['CRLF endings', '\r\n    a\r\n\r\nb\r\n', '    a\r\n\r\nb'],
  ])('keeps the indent of the first line for %s', (_name, text, expected) => {
    expect(trimText(text)).toBe(expected);
  });

  it.each([
    ['one line', '  a  ', 'a'],
    ['one line with blank lines', '\n  a\n  \n', 'a'],
    ['an indent that all lines have', '  a\n  b', 'a\n  b'],
    ['a tab above the same columns of spaces', '\ta\n    b', 'a\n    b'],
    ['spaces above a deeper tab', '  a\n\tb', 'a\n\tb'],
    ['a deeper second line', 'a\n  b\n', 'a\n  b'],
    ['a byte order mark, which is no indent', '\uFEFFa\nb', 'a\nb'],
    ['empty text', '', ''],
    ['blank text', ' \n\t\n', ''],
    ['a blank line at the start', '\na\nb', 'a\nb'],
  ])('trims %s', (_name, text, expected) => {
    expect(trimText(text)).toBe(expected);
  });
});
