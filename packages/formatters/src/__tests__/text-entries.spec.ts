import { describe, expect, it } from 'vitest';
import { bulletList } from '../list-item.js';
import { textEntries } from '../text-entries.js';

describe('textEntries', () => {
  it.each([
    ['prose', 'Never push.\nNever force.\n\nNever lie.'],
    ['list items', '- Never push.\n- Never force.\n\n- Never lie.'],
    ['uneven lines', 'Never push.\n  Never force.\n Never lie.'],
  ])('makes one entry of each line of %s', (_name, text) => {
    expect(textEntries(text)).toEqual(['Never push.', 'Never force.', 'Never lie.']);
  });

  it.each([
    ['nested items', '- a:\n  - b\n    - c\n- d', '- a:\n  - b\n    - c\n- d'],
    ['a wrapped line of an item', '- a\n  b\n- d', '- a\n  b\n- d'],
    ['a paragraph of an item', '- a\n\n  b\n- d', '- a\n\n  b\n- d'],
    ['items of a number', '1. a:\n   - b\n2. d', '- 1. a:\n     - b\n- 2. d'],
    [
      'indented code',
      'a:\n\n    b\n      c\n\n    c\n\nd',
      '- a:\n\n      b\n        c\n\n      c\n- d',
    ],
    ['indented code of an item', '- a:\n\n      b\n- d', '- a:\n\n      b\n- d'],
    ['a fence', 'a:\n```sh\nb\n  c\n\nc\n```\nd', '- a:\n  ```sh\n  b\n    c\n\n  c\n  ```\n- d'],
    ['a fence of an item', '- a:\n  ```sh\n  b\n  ```\n- d', '- a:\n  ```sh\n  b\n  ```\n- d'],
    ['a fence below a list', '- a:\n```sh\nb\n```\n- d', '- a:\n  ```sh\n  b\n  ```\n- d'],
    ['a fence behind a marker', '- ```sh\n  b\n  ```\n- d', '- ```sh\n  b\n  ```\n- d'],
    ['a fence at the start', '```sh\nb\n```\nd', '- ```sh\n  b\n  ```\n- d'],
    ['a marker with a tab', '-\ta:\n\t- b\n- d', '- a:\n  - b\n- d'],
  ])('keeps %s in one entry', (_name, text, expected) => {
    expect(bulletList(textEntries(text))).toBe(expected);
  });

  it('has no entry for a line which is read as none', () => {
    const readLine = (line: string): string => (line === '---' ? '' : line);

    expect(textEntries('a\n---\nb\n---', readLine)).toEqual(['a', 'b']);
  });
});
