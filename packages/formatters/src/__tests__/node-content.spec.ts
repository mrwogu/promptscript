import { describe, expect, it } from 'vitest';
import type { Value } from '@promptscript/core';
import { joinValues, nodeContent } from '../node-text.js';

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
