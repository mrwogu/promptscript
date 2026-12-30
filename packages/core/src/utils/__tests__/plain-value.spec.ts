import { describe, expect, it } from 'vitest';
import type { Value } from '../../types/index.js';
import { entriesFirst, plainValue, valueText } from '../plain-value.js';

const loc = { file: '/home/me/project.prs', line: 1, column: 1 };
const node = (fields: Record<string, unknown>): Value => ({ loc, ...fields }) as unknown as Value;
const text = (value: string): Value => node({ type: 'TextContent', value });
const mixed = (value: string, properties: Record<string, Value>): Value =>
  node({ type: 'MixedContent', text: text(value), properties });

const CASES: [string, Value, Value, string][] = [
  ['a string', ' a ', ' a ', ' a '],
  ['a number', 7, 7, '7'],
  ['a boolean', false, false, 'false'],
  ['null', null, null, 'null'],
  ['a text block', text(' go\n'), 'go', 'go'],
  ['a placeholder', node({ type: 'TemplateExpression', name: 'x' }), '{{x}}', '{{x}}'],
  [
    'a type name',
    node({ type: 'TypeExpression', kind: 'range', constraints: { min: 1, max: 5 } }),
    'range(1..5)',
    'range(1..5)',
  ],
  [
    'a type name with options',
    node({ type: 'TypeExpression', kind: 'enum', constraints: { options: ['a', 'b'] } }),
    'enum("a", "b")',
    'enum("a", "b")',
  ],
  [
    'a type name with parameters',
    node({ type: 'TypeExpression', kind: 'list', params: ['string'] }),
    'list(string)',
    'list(string)',
  ],
  ['a plain type name', node({ type: 'TypeExpression', kind: 'enum' }), 'enum', 'enum'],
  ['a list', [text('a'), 1, { b: text('c') }], ['a', 1, { b: 'c' }], '["a",1,{"b":"c"}]'],
  [
    'an object',
    { url: text('U'), env: { TOKEN: text('T') } },
    { url: 'U', env: { TOKEN: 'T' } },
    '{"url":"U","env":{"TOKEN":"T"}}',
  ],
  [
    'a text with fields',
    { a: mixed('T', { b: mixed('U', { c: text('V') }) }) },
    { a: { text: 'T', b: { text: 'U', c: 'V' } } },
    '{"a":{"text":"T","b":{"text":"U","c":"V"}}}',
  ],
  [
    'a text with a field "text" and dash entries next to a field "items"',
    node({
      type: 'MixedContent',
      text: text('T'),
      properties: { text: 'F', items: ['I'] },
      listItems: ['D'],
    }),
    { text: ['T', 'F'], items: ['D', 'I'] },
    '{"text":["T","F"],"items":["D","I"]}',
  ],
  [
    'only dash entries',
    node({ type: 'ObjectContent', properties: {}, listItems: ['D'] }),
    ['D'],
    '["D"]',
  ],
  ['a text without its fields', mixed('T', {}), 'T', 'T'],
  [
    'a map of the author which looks like a node',
    { type: 'TextContent', value: text('V') },
    { type: 'TextContent', value: 'V' },
    '{"type":"TextContent","value":"V"}',
  ],
];

describe('plainValue', () => {
  it.each(CASES)('should hold no node: %s', (_name, value, plain) => {
    expect(plainValue(value)).toEqual(plain);
  });
});

describe('valueText', () => {
  it.each(CASES)('should print the plain value: %s', (_name, value, _plain, printed) => {
    expect(valueText(value)).toBe(printed);
  });
});

describe('entriesFirst', () => {
  it.each<[string, Value | undefined, Value[]]>([
    ['no field', undefined, ['a']],
    ['an empty field', null, ['a']],
    ['a list', ['b', 'c'], ['a', 'b', 'c']],
    ['one value', 'b', ['a', 'b']],
  ])('should put the entries before %s', (_name, field, items) => {
    expect(entriesFirst(['a'], field)).toEqual(items);
  });
});
