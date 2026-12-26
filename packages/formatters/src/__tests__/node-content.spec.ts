import { describe, expect, it } from 'vitest';
import type { Value } from '@promptscript/core';
import { listItem } from '../list-item.js';
import { blockText, joinValues, labelled, nodeContent } from '../node-text.js';

const loc = { file: '/home/me/project.prs', line: 1, column: 1 };
const text = { type: 'TextContent', value: ' TXT ', loc };
const node = (fields: Record<string, unknown>): Value => ({ loc, ...fields }) as unknown as Value;

describe('nodeContent', () => {
  it.each([
    [
      { type: 'MixedContent', text, properties: { z: '2' } },
      { text: 'TXT', z: '2' },
    ],
    [{ type: 'MixedContent', text, properties: {} }, 'TXT'],
    [{ type: 'MixedContent', text, properties: { text: 'own' } }, { text: ['TXT', 'own'] }],
    [
      { type: 'MixedContent', properties: { z: '2' }, listItems: ['a'] },
      { z: '2', items: ['a'] },
    ],
    [{ type: 'ObjectContent', properties: { z: '2' } }, { z: '2' }],
    [
      { type: 'ObjectContent', properties: { items: 'own' }, listItems: ['a'] },
      { items: ['a', 'own'] },
    ],
    [
      { type: 'ObjectContent', properties: { items: ['b', 'c'] }, listItems: ['a'] },
      { items: ['a', 'b', 'c'] },
    ],
    [{ type: 'ObjectContent', properties: {}, listItems: ['a'] }, ['a']],
    [{ type: 'ArrayContent', elements: ['a'] }, ['a']],
  ])('returns the values of %j', (fields, expected) => {
    expect(nodeContent(node(fields))).toEqual(expected);
  });

  it.each([
    null,
    'text',
    ['a'],
    { type: 'MixedContent' },
    { type: 'MixedContent', properties: { z: '1' } },
    { type: 'other', properties: {} },
  ])('leaves the map %j of the author', (value) => {
    expect(nodeContent(value as unknown as Value)).toBeUndefined();
  });
});

describe('joinValues', () => {
  it.each([
    [['a', 'b'], 'a, b'],
    [['a\n```', 'b'], 'a\n```\nb'],
    [['a', '```\nx\n```'], 'a,\n```\nx\n```'],
  ])('joins %j with every fence on its own line', (values, expected) => {
    expect(joinValues(values)).toBe(expected);
  });
});

describe('joinValues with a block in the middle', () => {
  it.each([
    [['a', '> b\n> c', 'd', 'e'], 'a,\n> b\n> c\n\nd, e'],
    [['- a\n- b', 'c'], '- a\n- b\n\nc'],
    [['Text.\n\n## Rules', 'c'], 'Text.\n\n## Rules\n\nc'],
    [['- a\n- b', '- c\n- d', 'e'], '- a\n- b\n\n- c\n- d\n\ne'],
    [['> a\n> b', '> c', 'd'], '> a\n> b\n\n\\> c, d'],
    [['```\na\n```', '- b', 'c'], '```\na\n```\n\\- b, c'],
    [['- a\n- b', '<x>\ny\n</x>', 'c'], '- a\n- b\n\n<x>\ny\n</x>\n\nc'],
    [['- a\n- b\nEnd.', 'c'], '- a\n- b\nEnd., c'],
  ])('starts the value behind it in %j on its own', (values, expected) => {
    expect(joinValues(values)).toBe(expected);
  });

  it.each([
    ['> 5', '\\> 5'],
    ['# channel', '\\# channel'],
    ['- a', '\\- a'],
    ['+ 1', '\\+ 1'],
    ['-', '\\-'],
    ['2024. Year', '2024\\. Year'],
    ['1) one', '1\\) one'],
    ['---', '\\---'],
    ['```js', '\\`\\`\\`js'],
    ['~~~', '\\~\\~\\~'],
    ['<!-- n', '\\<!-- n'],
    ['  # x', '\\# x'],
    ['# x\n', '\\# x'],
    ['[x]: y', '\\[x]: y'],
    ['[x](y)', '[x](y)'],
    ['<!-- n -->', '<!-- n -->'],
    ['```a```', '```a```'],
    ['<rules>', '<rules>'],
    ['#5', '#5'],
    ['-5', '-5'],
    ['1.5 GB', '1.5 GB'],
    ['**a**', '**a**'],
  ])('keeps the line %j text below a block', (value, expected) => {
    expect(joinValues(['- a\n- b', value])).toBe(`- a\n- b\n\n${expected}`);
    expect(joinValues(['```\na\n```', value])).toBe(`\`\`\`\na\n\`\`\`\n${expected}`);
  });

  it.each([
    [[], ''],
    [['> 5', 'b'], '> 5, b'],
    [['a', '> 5', '- b', '# c', 'd'], 'a, > 5, - b, # c, d'],
    [['a\nb', 'c'], 'a\nb, c'],
  ])('keeps %j on the line', (values, expected) => {
    expect(joinValues(values)).toBe(expected);
  });

  it.each([
    [['a\n```', '- b'], 'a\n```\n- b'],
    [['a\n~~~\n```', '# b'], 'a\n~~~\n```\n# b'],
    [['a\n```', '- b', '# c'], 'a\n```\n- b\n# c'],
    [['```\na', '- b\n- c', '# d'], '```\na\n- b\n- c\n# d'],
    [['a\n```', 'b', '```', '# c'], 'a\n```\nb\n```\n\\# c'],
    [['- a\n- b', '# c\r~~~\rd', '# e'], '- a\n- b\n\n# c\r~~~\rd\n# e'],
    [['a\n```', '```', '# b'], 'a\n```\n```\n\\# b'],
    [['a\n```', '```\n\n- b\n- c', '# d'], 'a\n```\n```\n\n- b\n- c\n\n\\# d'],
  ])('writes no escape into an open fence in %j', (values, expected) => {
    expect(joinValues(values)).toBe(expected);
  });

  it.each([
    [['```\nx', '~~~', '```', '# h'], '```\nx\n~~~\n```\n\\# h'],
    // A later marker makes the indented line a fence, so the `~~~` below it is code
    [['a\n      ```\n~~~', '    ```', '# h', 'b'], 'a\n      ```\n~~~\n    ```\n\\# h, b'],
  ])('ends an open fence with a later value in %j', (values, expected) => {
    expect(joinValues(values)).toBe(expected);
  });

  it.each([
    ['- a\n\n  ```', '\n'],
    ['1. a\n   ~~~\n   ```', '\n'],
    ['a\n\n    ```', '\n\n'],
    ['- a\n\n      ```', '\n\n'],
  ])('escapes a mark below %j, where no fence is open', (text, separator) => {
    expect(joinValues([text, '# b'])).toBe(`${text}${separator}\\# b`);
  });

  it.each(['# x\ry', '- x\r- y', '# x\r\ny'])('keeps the lines of %j', (value) => {
    expect(joinValues(['- a\n- b', value])).toBe(`- a\n- b\n\n${value}`);
  });

  it.each([
    [['p', '```\rcode', '# h'], 'p,\n```\rcode\n# h'],
    [['```\na\r```', '# h'], '```\na\r```\n\\# h'],
    [['```\na', 'x\r```', '# h'], '```\na\nx\r```\n\\# h'],
    [['a\n```\r', '# h'], 'a\n```\r\n# h'],
  ])('reads a fence next to a carriage return in %j', (values, expected) => {
    expect(joinValues(values)).toBe(expected);
  });

  it('starts a value below a list whose lines end with a carriage return', () => {
    expect(joinValues(['- a\r- b', '# c'])).toBe('- a\r- b\n\n\\# c');
  });

  it('escapes a line which ends with a carriage return', () => {
    expect(joinValues(['- a\n- b', '# x\r'])).toBe('- a\n- b\n\n\\# x');
  });

  it.each([
    [['[a]: /a\n[b]: /b', '[V]: 1.2\nmore'], '[a]: /a\n[b]: /b\n\n\\[V]: 1.2\nmore'],
    [['- a\n- b', '[V]: 1.2\nmore'], '- a\n- b\n\n\\[V]: 1.2\nmore'],
    [['- a\n- b', '[V]: 1.2\rmore'], '- a\n- b\n\n\\[V]: 1.2\rmore'],
    [['- a\n- b', '[V]: 1\n[T]: 2\n[U]: 3'], '- a\n- b\n\n\\[V]: 1\n[T]: 2\n[U]: 3'],
    [['- a\n- b', '[V]: 1.2\nSee [v].'], '- a\n- b\n\n[V]: 1.2\nSee [v].'],
    [['[V]: 1.2', '[a]: /a\nSee [a].'], '\\[V]: 1.2,\n\n[a]: /a\nSee [a].'],
    [['[V]: 1.2', 'a', '- b\n- c'], '[V]: 1.2, a,\n- b\n- c'],
    [['[V]: 1.2', 'a'], '[V]: 1.2, a'],
    [['[a]: /a\n[V]: 1.2', '- b\n- c'], '\\[a]: /a\n[V]: 1.2,\n- b\n- c'],
    [['Text.\n\n[V]: 1.2', '- a'], 'Text.\n\n[V]: 1.2, - a'],
    [['Text.\n\n[a]: /a', 'b'], 'Text.\n\n[a]: /a\n\nb'],
  ])('shows a line in brackets in %j', (values, expected) => {
    expect(joinValues(values)).toBe(expected);
  });

  it('keeps values which start with the same label behind a field label', () => {
    const joined = joinValues(['[Type]: bug\nFix it.', '[Type]: feature\nAdd it.']);

    expect(labelled('Types', joined)).toBe('Types: [Type]: bug\nFix it., [Type]: feature\nAdd it.');
  });

  it('uses its mark only between texts', () => {
    expect(joinValues(['a', 'b\n\n> c', 'd', 'e'], ';')).toBe('a; b\n\n> c\n\nd; e');
  });
});

describe('labelled', () => {
  it.each([
    ['a list', '- a\n- b', 'L:\n- a\n- b'],
    ['a deeper list', '  - a\n  - b\nEnd.', 'L:\n  - a\n  - b\nEnd.'],
    ['a numbered list', '1. a\n2. b', 'L:\n1. a\n2. b'],
    ['a list which starts with another number', '3. a\n4. b', 'L:\n\n3. a\n4. b'],
    ['a list which starts with zero', '0. a\n1. b', 'L:\n\n0. a\n1. b'],
    ['a fence', '```js\na;\n```', 'L:\n```js\na;\n```'],
    ['a deeper fence', '  ~~~\n  a;\n  ~~~\nEnd.', 'L:\n  ~~~\n  a;\n  ~~~\nEnd.'],
    ['indented code', '    a;\n\nEnd.', 'L:\n\n    a;\n\nEnd.'],
  ])('starts %s below the label', (_name, text, expected) => {
    expect(labelled('L', text)).toBe(expected);
  });

  it.each(['Text.', 'Text.\nMore.', 'Text:\n\n- a\n- b', '- a', '2. a', '-5 to 5\ndegrees'])(
    'leaves %j behind the label',
    (text) => {
      expect(labelled('L', text)).toBe(`L: ${text}`);
    }
  );
});

describe('blockText', () => {
  it.each([
    ['keeps the levels of a list', '  - a\n  - b\nEnd.\n', '  - a\n  - b\nEnd.'],
    ['trims prose', '  Text.\nMore.\n', 'Text.\nMore.'],
    ['trims one line', '  - a\n', '- a'],
  ])('%s', (_name, text, expected) => {
    expect(blockText(text)).toBe(expected);
  });
});

describe('listItem', () => {
  it.each([
    ['starts a deeper list below its marker', '  - a\n  - b\nEnd.', '-\n    - a\n    - b\n  End.'],
    ['starts indented code below its marker', '    a;\nEnd.', '-\n      a;\n  End.'],
    ['leaves a list at the margin', '- a\n- b', '- - a\n  - b'],
    ['leaves other text with leading spaces', '  a\nb', '-   a\n  b'],
  ])('%s', (_name, text, expected) => {
    expect(listItem(text)).toBe(expected);
  });
});
