import { describe, expect, it } from 'vitest';
import type { Value } from '../../types/index.js';
import { skillTools, splitToolList, toolListItem } from '../tool-list.js';

const LOC = { file: 'a.prs', line: 1, column: 1 };

describe('splitToolList', () => {
  it('should split on commas and trim items', () => {
    expect(splitToolList(' Read, Grep ,Execute')).toEqual(['Read', 'Grep', 'Execute']);
  });

  it('should keep commas inside parentheses', () => {
    expect(splitToolList('Read, Bash(git add:*, git commit:*), Grep')).toEqual([
      'Read',
      'Bash(git add:*, git commit:*)',
      'Grep',
    ]);
  });

  it('should drop empty items and ignore a stray closing parenthesis', () => {
    expect(splitToolList('Read, , ), Grep,')).toEqual(['Read', ')', 'Grep']);
  });
});

describe('splitToolList with lines', () => {
  it.each([
    ['Read\nWrite', ['Read', 'Write']],
    ['- Read\r\n- Bash(git add:*, git commit:*)\n-\n', ['Read', 'Bash(git add:*, git commit:*)']],
    ['Bash(\nWrite', ['Bash(', 'Write']],
    ['-flag', ['-flag']],
  ])('splits %j', (value, items) => {
    expect(splitToolList(value)).toEqual(items);
  });
});

describe('splitToolList with parentheses over lines', () => {
  it.each([
    ['Bash(git add:*,\n git commit:*), Read', ['Bash(git add:*, git commit:*)', 'Read']],
    ['Bash(a\r\n\r\n  (b)\n)', ['Bash(a (b) )']],
    ['Bash(git\nWrite', ['Bash(git', 'Write']],
    ['Bash(git\nWrite\nEdit(x)', ['Bash(git', 'Write', 'Edit(x)']],
  ])('splits %j', (value, items) => {
    expect(splitToolList(value)).toEqual(items);
  });
});

describe('splitToolList markers', () => {
  it.each([
    ["Bash(printf '%s'\n- foo)", ["Bash(printf '%s' - foo)"]],
    ['Read,\n  - Write\n- - x', ['Read', 'Write', 'x']],
    ['Read, - Write,-\n-flag', ['Read', 'Write', '-flag']],
    ['Bash(a \t\nb)', ['Bash(a b)']],
  ])('splits %j', (value, items) => {
    expect(splitToolList(value)).toEqual(items);
  });

  it('reads a name it returned as the same name', () => {
    for (const value of ['-  - B', 'a,- - b', '(\n- x)', ') - (\n- y', '-,a,-']) {
      for (const item of splitToolList(value)) expect(splitToolList(item)).toEqual([item]);
    }
  });

  it('reads a long pattern over many lines', () => {
    const items = splitToolList(`Bash(${'a\n'.repeat(50000)})`);

    expect(items).toHaveLength(1);
  }, 5000);
});

describe('toolListItem', () => {
  it.each([
    ['Read', 'Read'],
    ['- Read,', 'Read'],
    ['Bash(a:*,\n b:*)', 'Bash(a:*, b:*)'],
    ["Bash(echo ':)', x)", "Bash(echo ':)', x)"],
    [" Bash(echo ':)', x)\n", "Bash(echo ':)', x)"],
    ["Bash(echo ':)', x, y)", "Bash(echo ':)', x, y)"],
    ["Bash(echo '),x')", "Bash(echo '),x')"],
    ['Bash(echo "),x")', 'Bash(echo "),x")'],
    [`Bash(git commit -m "don't")`, `Bash(git commit -m "don't")`],
    ["- Bash(echo ':)', x)", "Bash(echo ':)', x)"],
    [" - - Bash(echo ':)', x)", "Bash(echo ':)', x)"],
    ["-, Bash(echo ':)', x)", "Bash(echo ':)', x)"],
  ])('reads %j as one tool', (item, name) => {
    expect(toolListItem(item)).toBe(name);
  });

  // An item that we can not read for sure is kept as written.
  it('keeps two patterns with a quoted parenthesis in one item', () => {
    const item = "Bash(echo ':)', x), Bash(echo ':)', y)";

    expect(toolListItem(item)).toBe(item);
  });

  it.each([
    'Read, Write',
    'Bash(a:*), Bash(b:*)',
    "Bash(echo don't, x), Bash(echo won't)",
    'Bash((a), b), Read',
    "Read, Bash(echo ':)', x)",
    "Bash(echo ':)', x), Bash(b)",
    'a), b',
    "Bash(':)',\nx)",
    ',',
    '',
  ])('reads no single tool in %j', (item) => {
    expect(toolListItem(item)).toBeUndefined();
  });
});

describe('skillTools', () => {
  it.each<[Value | undefined, string[] | undefined]>([
    [
      ['Read', 'Bash(a b)'],
      ['Read', 'Bash(a b)'],
    ],
    [[], []],
    [['', 'Read', ' '], ['Read']],
    ['Read Grep', ['Read', 'Grep']],
    ['Read, Bash(git add:*, x (y z)) Grep', ['Read', 'Bash(git add:*, x (y z))', 'Grep']],
    ['Read Bash(git add', ['Read', 'Bash(git', 'add']],
    ['Read) Grep', ['Read)', 'Grep']],
    [{ type: 'TextContent', value: '- Read\n- Grep', loc: LOC }, ['Read', 'Grep']],
    ['  ', undefined],
    [5, undefined],
    [undefined, undefined],
  ])('should read %j', (value, expected) => {
    expect(skillTools(value)).toEqual(expected);
  });
});
