import { describe, expect, it } from 'vitest';
import type { Value } from '../../types/index.js';
import { plainValue, valueText } from '../plain-value.js';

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
