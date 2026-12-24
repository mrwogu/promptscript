import { describe, expect, it } from 'vitest';
import {
  fenceColumnOf,
  indentWidth,
  removeColumns,
  removeFencedColumns,
  removeMargin,
  removeTextColumns,
} from '../indent-columns.js';

describe('indentWidth', () => {
  it.each([
    ['no indentation', 'a', 0],
    ['spaces', '   a', 3],
    ['a tab', '\ta', 4],
    ['a tab behind spaces', '  \ta', 4],
    ['spaces behind a tab', '\t  a', 6],
  ])('measures %s', (_name, line, expected) => {
    expect(indentWidth(line)).toBe(expected);
  });
});

describe('fenceColumnOf', () => {
  it.each([
    ['a fence on its own', '\t```', 4],
    ['a fence behind a marker and a tab', '  -\t```', 4],
    ['a fence behind two markers', '- 1. ```', 5],
  ])('finds %s', (_name, line, expected) => {
    expect(fenceColumnOf(line)).toBe(expected);
  });
});

describe('removeColumns', () => {
  it.each([
    ['nothing', '\ta', 0, '\ta'],
    ['a part of a tab', '\ta', 1, '   a'],
    ['no more than the line has', '  a', 4, 'a'],
  ])('removes %s', (_name, line, count, expected) => {
    expect(removeColumns(line, count)).toBe(expected);
  });
});

describe('removeFencedColumns', () => {
  it.each([
    ['nothing', '\t\tx', 0, 0, '\t\tx'],
    ['whole tab stops', '\t\t\tx', 4, 6, '\t\tx'],
    ['a part of a tab', '\t\t\tx', 6, 8, '  \tx'],
    ['spaces and a part of a tab', '  \t\tx', 3, 3, ' \tx'],
    ['no whole tab stop before spaces', '\t\t  a', 7, 10, '   a'],
    ['no whole tab stop before a tab', '\t\t\tb', 7, 10, '     b'],
    ['more than the line has', '  x', 6, 8, 'x'],
    ['more than the fence has', '\t\tx', 6, 4, '  x'],
    ['no tab of code behind a dash', '  -\tx', 2, 0, '-\tx'],
  ])('removes %s', (_name, line, count, column, expected) => {
    expect(removeFencedColumns(line, count, column)).toBe(expected);
  });

  it('moves the marker of a fence as text', () => {
    expect(removeFencedColumns('  -\t```', 2, 4, false)).toBe('- ```');
  });
});

describe('removeTextColumns', () => {
  it.each([
    ['writes a tab behind a marker as spaces', '  -\ta', 2, '- a'],
    ['writes the tabs behind each marker as spaces', '  -\t1. \ta', 2, '- 1.  a'],
    ['keeps the tab of an item which moves by whole tab stops', '\t-\ta', 4, '-\ta'],
    ['keeps the tab of an item which does not move', '-\ta', 2, '-\ta'],
    ['keeps a tab in the text of the item', '  - a\tb', 2, '- a\tb'],
    ['writes a tab which no longer fits as spaces', '  \ta', 2, '  a'],
  ])('%s', (_name, line, count, expected) => {
    expect(removeTextColumns(line, count)).toBe(expected);
  });
});

describe('removeMargin', () => {
  const read =
    (kinds: ('open' | 'close' | 'code' | 'text')[], inList: boolean) =>
    (_line: string, index: number) => ({ kind: kinds[index] ?? ('text' as const), inList });

  it('returns the lines as they are without a margin', () => {
    expect(removeMargin(['\ta', 'b '], 0, read([], false))).toEqual(['\ta', 'b ']);
  });

  it('keeps the tabs of code in a fence', () => {
    const lines = ['  -\t```', '\t\ta', '\t```'];

    const result = removeMargin(lines, 2, read(['open', 'code', 'close'], true));

    expect(result).toEqual(['- ```', '  \ta', '  ```']);
  });

  it('keeps the tab of a line outside a list, which can be code', () => {
    expect(removeMargin(['  \ta'], 2, read([], false))).toEqual(['\ta']);
    expect(removeMargin(['  \ta'], 2, read([], true))).toEqual(['  a']);
  });

  it('should read a line with a very long indentation', () => {
    const line = `${' '.repeat(200_000)}a`;

    expect(removeMargin([line], 199_999, read(['open'], true))).toEqual([' a']);
    expect(removeMargin([line], 199_999, read(['code'], true))).toEqual([' a']);
  });
});
