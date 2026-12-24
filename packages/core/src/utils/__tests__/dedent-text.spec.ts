import { describe, expect, it } from 'vitest';
import { dedentLines, dedentText } from '../dedent-text.js';

describe('dedentLines', () => {
  it.each<[string, string[], string[]]>([
    ['the indentation of all lines', ['    a', '      b'], ['a', '  b']],
    ['columns, not characters', ['  - a', '', '\tb'], ['- a', '', '  b']],
    ['only the margin of a blank line', ['  a', '     ', ' ', '  b'], ['a', '   ', '', 'b']],
    ['nothing from blank lines alone', ['  ', '\t'], ['  ', '\t']],
    ['nothing at the end of a line', ['  a  ', '  '], ['a  ', '']],
  ])('removes %s', (_name, lines, expected) => {
    expect(dedentLines(lines)).toEqual(expected);
  });
});

describe('dedentText', () => {
  it.each(
    Object.entries<[string, string]>({
      'the common indentation': ['\n    a\n      b\n\n    c\n', 'a\n  b\n\nc'],
      'nothing below a first line at column 0': ['a:\n    b\n        c', 'a:\n    b\n        c'],
      'only what every line has': ['      a\n  b', '    a\nb'],
      tabs: ['\ta\n\t\tb', 'a\n\tb'],
      'the spaces of one line': ['  a  ', 'a'],
      'a byte order mark, which is not indentation': ['\uFEFFa\n  b', 'a\n  b'],
      'white space in blank lines': [
        '\n    A:\n\n        b\n      \n            \n        c\n',
        'A:\n\n    b\n\n\n    c',
      ],
      'white space in blank lines without a margin': ['a\n  \nb', 'a\n\nb'],
      'no carriage return': ['\r\n    A:\r\n\r\n        b\r\n', 'A:\r\n\r\n    b'],
      'the indentation of all lines after a byte order mark': ['\uFEFF    a\n    b', 'a\nb'],
      'blank text': [' \n  \n', ''],
      'empty text': ['', ''],
    })
  )('removes %s', (_name, [text, expected]) => {
    expect(dedentText(text)).toBe(expected);
  });

  it.each([
    ['text in its item', '  - a\n\n\tb', '- a\n\n  b'],
    ['text behind a marker with a tab', '  -\ta\n\n    b', '- a\n\n  b'],
    ['a first item above a line with less', '    - a\n\t  - b\n  c', '  - a\n    - b\nc'],
    ['an item below an item', '\t- a\n      - b', '- a\n  - b'],
    ['a tab in every line', '\t-\ta\n\t\tb', '-\ta\n\tb'],
    [
      'the recipe of a fence in a list',
      '  - a\n\n\t```make\n\tall:\n\t\tgo\n\t```\n\n\tb',
      '- a\n\n  ```make\n  all:\n  \tgo\n  ```\n\n  b',
    ],
    ['the recipe behind a marker', '  -\t~~~\n\t\tgo\n\t~~~~', '- ~~~\n  \tgo\n  ~~~~'],
    ['a shorter marker in a fence', '  ````\n  ```\n  \ta\n  ````', '````\n```\n\ta\n````'],
    ['a code span, which is no fence', '  - a\n\n\t```b```\n\n\tc', '- a\n\n  ```b```\n\n  c'],
    ['the tab of indented code', '  a\n\n  \tb', 'a\n\n\tb'],
    ['the tab of indented code below a list', '  - a\n\n  b\n\n  \tc', '- a\n\nb\n\n\tc'],
  ])('counts the columns of tabs and keeps %s', (_name, text, expected) => {
    expect(dedentText(text)).toBe(expected);
  });

  it('should read a text with very many lines', () => {
    const text = '  a\n'.repeat(150_000);

    const result = dedentText(text);

    expect(result.split('\n')).toHaveLength(150_000);
    expect(result.startsWith('a\na\n')).toBe(true);
  });
});
