import { describe, expect, it } from 'vitest';
import type { Value } from '../../types/index.js';
import { textField, textList } from '../text-field.js';

describe('textField', () => {
  it.each<[string, Value | undefined]>([
    ['nothing', undefined],
    ['a number', 1],
    ['a list', ['a']],
    ['an object', { name: 'a' }],
    ['a parameter without a name', { type: 'TemplateExpression', name: 1 }],
  ])('has no text for %s', (_, value) => {
    expect(textField(value)).toBeUndefined();
  });
});

describe('textField with text', () => {
  const loc = { file: 'a.prs', line: 1, column: 1, offset: 0 };

  it.each<[string, Value, string]>([
    ['a string as written', ' a ', ' a '],
    ['a text block without the outer white space', { type: 'TextContent', value: ' a ', loc }, 'a'],
    ['a parameter by its name', { type: 'TemplateExpression', name: 'x', loc }, '{{x}}'],
  ])('reads %s', (_, value, text) => {
    expect(textField(value)).toBe(text);
  });
});

describe('textList', () => {
  const loc = { file: 'a.prs', line: 1, column: 1, offset: 0 };

  it('reads the strings and text blocks of a list', () => {
    expect(textList(['a', { type: 'TextContent', value: ' b ', loc }, 1, ''])).toEqual([
      'a',
      'b',
      '',
    ]);
  });

  it('gives an empty list for any other value', () => {
    expect(textList('a')).toEqual([]);
    expect(textList(undefined)).toEqual([]);
  });
});
