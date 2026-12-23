import { describe, expect, it } from 'vitest';
import { splitToolList } from '../tool-list.js';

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
