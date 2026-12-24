import { readFileSync } from 'node:fs';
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

const TAB_CASES = readFileSync(new URL('./fixtures/dedent-tabs.txt', import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')
  .slice(1)
  .map((row) => {
    const text = row.replaceAll('¶', '\n').replaceAll('→', '\t').replaceAll('␣', '\u00A0');
    return text.split(' | ');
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

  it('keeps the levels of a list above a line with less', () => {
    expect(dedentText('    - a\n\t  - b\n  c')).toBe('  - a\n    - b\nc');
  });

  it.each(TAB_CASES)('counts the columns of tabs and keeps %s', (_name, text = '', expected) => {
    expect(dedentText(text)).toBe(expected);
  });

  it('should read a text with very many lines', { timeout: 30_000 }, () => {
    const text = '  a\n'.repeat(150_000);

    const result = dedentText(text);

    expect(result.split('\n')).toHaveLength(150_000);
    expect(result.startsWith('a\na\n')).toBe(true);
  });

  it('should read many lines below an item of many markers', { timeout: 30_000 }, () => {
    const text = `  ${'- '.repeat(10_000)}x${'\n  p'.repeat(100_000)}`;

    const result = dedentText(text);

    expect(result.split('\n')).toHaveLength(100_001);
    expect(result.endsWith('\np\np')).toBe(true);
  });
});
