import { describe, expect, it } from 'vitest';
import type { BlockContent, Value } from '../types/index.js';
import { blockContentText, phaseContract, skillPhaseFields } from '../skill-phase.js';

const loc = { file: '/home/me/project.prs', line: 1, column: 1 };
const node = (fields: Record<string, unknown>): Value => ({ loc, ...fields }) as unknown as Value;
const block = (fields: Record<string, unknown>): BlockContent =>
  ({ loc, ...fields }) as BlockContent;
const text = (value: string): Value => node({ type: 'TextContent', value });

describe('skillPhaseFields', () => {
  it('should read text blocks and strings', () => {
    const skill = {
      description: text(' D '),
      content: text(' C '),
      allowedTools: ['Read', text('Edit '), 1],
      references: 'no list',
      inputs: { file: { type: 'string' } },
    };

    expect(skillPhaseFields(skill)).toEqual({
      description: 'D',
      content: ' C ',
      allowedTools: ['Read', 'Edit'],
      references: [],
      requires: [],
      inputs: { file: { type: 'string' } },
      outputs: undefined,
    });
  });

  it('should keep a string and leave out a value without a text', () => {
    expect(skillPhaseFields({ content: 'C ' }).content).toBe('C ');
    expect(skillPhaseFields({ content: 1 }).content).toBeUndefined();
  });
});

describe('phaseContract', () => {
  it('should read text blocks, use the defaults and leave out a value without fields', () => {
    const fields = { a: { description: text('A'), type: text('number') }, b: {}, c: 'C' };

    expect(phaseContract(fields)).toEqual({
      a: { description: 'A', type: 'number' },
      b: { description: '', type: 'string' },
    });
  });
});

describe('blockContentText', () => {
  it.each<[string, BlockContent, string | undefined]>([
    ['a text', block({ type: 'TextContent', value: ' T ' }), ' T '],
    [
      'fields',
      block({ type: 'ObjectContent', properties: { a: 'A', b: text('B'), c: { d: text('D') } } }),
      '- a: A\n- b: B\n- c: {"d":"D"}',
    ],
    ['a list', block({ type: 'ArrayContent', elements: ['a', { b: 1 }] }), '- a\n- {"b":1}'],
    [
      'a text with fields',
      block({ type: 'MixedContent', text: text('T\n'), properties: { a: 'A' } }),
      'T\n\n- a: A',
    ],
    [
      'an empty text with fields',
      block({ type: 'MixedContent', text: text(' '), properties: { a: 'A' } }),
      '- a: A',
    ],
    [
      'dash entries next to a field "items"',
      block({ type: 'ObjectContent', properties: { items: ['I'] }, listItems: [text('D')] }),
      '- items: ["D","I"]',
    ],
    ['a text alone', block({ type: 'MixedContent', text: text('T'), properties: {} }), 'T'],
    ['fields without a text', block({ type: 'MixedContent', properties: {} }), undefined],
    ['an empty object', block({ type: 'ObjectContent', properties: {} }), undefined],
    ['an empty list', block({ type: 'ArrayContent', elements: [] }), undefined],
  ])('should print %s', (_name, content, printed) => {
    expect(blockContentText(content)).toBe(printed);
  });
});
