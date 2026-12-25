import { describe, expect, it } from 'vitest';
import { trimOutsideCodeFences } from '../code-fences.js';

describe('trimOutsideCodeFences', () => {
  it.each([
    ['a nested list', 'Text\n\n- a\n  - b\n    - c\n- d', 'Text\n\n- a\n  - b\n    - c\n- d'],
    ['a numbered list', '1. a\n   - b\n2. c', '1. a\n   - b\n2. c'],
    ['a nested item below a short indent', '1. a\n  - b\n2. c', '1. a\n  - b\n2. c'],
    ['a nested item behind a blank line', '- a\n\n  - b', '- a\n\n  - b'],
    ['the lines of an item', '- a\n  more\n\n  text\n- b', '- a\n  more\n\n  text\n- b'],
    ['code in an item', '- a\n  ```\n  x\n    y\n  ```\n- b', '- a\n  ```\n  x\n    y\n  ```\n- b'],
    ['text in an item behind a tab', '- a\n\n\tmore\n- b', '- a\n\n\tmore\n- b'],
    ['tabs in code in an item', '- a\n  ```\n  \tx\n  ```', '- a\n  ```\n  \tx\n  ```'],
    ['a list with tabs', '- a\n\t- b', '- a\n\t- b'],
  ])('keeps %s', (_name, text, expected) => {
    expect(trimOutsideCodeFences(text)).toBe(expected);
  });

  it.each(
    Object.entries<[string, string]>({
      text: ['One\n    two\n\n   three', 'One\ntwo\n\nthree'],
      'a list that is indented as a whole': ['Text\n    - a\n      - b', 'Text\n- a\n  - b'],
      'a list with two sources': ['    - a\n      - b\n- c\n  - d', '- a\n  - b\n- c\n  - d'],
      'a nested item that is too deep': ['- a\n        - b\n          - c', '- a\n  - b\n    - c'],
      'a list that is indented with a tab': [
        '\t- a\n\t\t- b\n\n\t\t  c',
        '- a\n    - b\n\n      c',
      ],
      'a list with tabs behind spaces': ['  - a\n  \t- b', '- a\n  - b'],
      'a code block with tabs': ['a\n\t```\n\t\tx\n\t```', 'a\n```\n\tx\n```'],
      'text behind a list': ['    - a\n\n    text\n\n  more', '- a\n\ntext\n\nmore'],
      'text behind code in a list': [
        '  - a\n    ```\n    x\n    ```\n  b',
        '- a\n  ```\n  x\n  ```\nb',
      ],
      'a heading behind a list': ['    - a\n    # head\n    text', '- a\n# head\ntext'],
      'code behind a list': ['  - a\n  ```\n  x\n    y\n  ```', '- a\n```\nx\n  y\n```'],
      'code outside a list': ['a\n    ```\n    x\n      y\n    ```', 'a\n```\nx\n  y\n```'],
    })
  )('removes the uneven indentation of %s', (_name, [text, expected]) => {
    expect(trimOutsideCodeFences(text)).toBe(expected);
  });
});

describe('indented code outside a list', () => {
  it.each([
    [
      'after a blank line',
      'Run:\n\n    a\n      b\n\n    c\nd',
      'Run:\n\n    a\n      b\n\n    c\nd',
    ],
    ['after a heading and a blank line', '# Run\n\n    a', '# Run\n\n    a'],
    ['with two blank lines in it', 'Run:\n\n    a\n\n\n    b', 'Run:\n\n    a\n\n\n    b'],
    ['below text with uneven indentation', '  Run:\n\n      a', 'Run:\n\n    a'],
    ['below a line which goes on deeper', 'One\n    two\n\n    a', 'One\ntwo\n\n    a'],
    ['below a deeper paragraph', 'Intro\n\n   Run:\n\n    a', 'Intro\n\nRun:\n\n    a'],
    ['behind a list', '- x\n\nRun:\n\n    a', '- x\n\nRun:\n\n    a'],
    ['with tabs', 'Run:\n\n\ta\n\t\tb', 'Run:\n\n\ta\n\t\tb'],
  ])('is kept %s', (_name, text, expected) => {
    expect(trimOutsideCodeFences(text)).toBe(expected);
  });
});

describe('lines which are not indented code', () => {
  it.each([
    ['a list behind a heading', '## Rules\n    - never push', '## Rules\n- never push'],
    ['a fence behind a blank line', 'Run:\n\n    ```sh\n    ls\n    ```', 'Run:\n\n```sh\nls\n```'],
    ['a list behind a blank line', 'Run:\n\n    - a\n      - b', 'Run:\n\n- a\n  - b'],
  ])('reads %s', (_name, text, expected) => {
    expect(trimOutsideCodeFences(text)).toBe(expected);
  });
});
