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
      '- a: A\n- b: B\n- c: d: D',
    ],
    ['a list', block({ type: 'ArrayContent', elements: ['a', { b: 1 }] }), '- a\n- b: 1'],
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
      '- D\n- I',
    ],
    [
      'lists and maps in each other',
      block({
        type: 'ObjectContent',
        properties: {
          a: ['x', text('y')],
          b: [['x', 'y'], ['z']],
          c: [{ d: 'D', e: ['x', 'y'] }, { d: null }],
          f: { g: { h: true, i: 2 } },
        },
      }),
      '- a: x, y\n- b: x, y, z\n- c: d: D, e: x, y, d: \n- f: g: h: true, i: 2',
    ],
    [
      'maps and lists as entries',
      block({ type: 'ObjectContent', properties: { items: [{ a: 1, b: 'B' }, ['x', 'y']] } }),
      '- a: 1, b: B\n- x, y',
    ],
    [
      'an entry of two lines',
      block({ type: 'ObjectContent', properties: { items: [text('T\nU'), 'V'] } }),
      '- T\n  U\n- V',
    ],
    [
      'an entry with an indented first line',
      block({ type: 'ObjectContent', properties: { items: [text('    T\nU'), '    V\nW'] } }),
      '-     T\n  U\n-     V\n  W',
    ],
    [
      'an indented first line in a list block',
      block({ type: 'ArrayContent', elements: [text('    T\nU'), 'V'] }),
      '-     T\n  U\n- V',
    ],
    [
      'the end of an entry as it is written',
      block({ type: 'ArrayContent', elements: [text('T \n'), 'U \n', 'V'] }),
      '- T \n  \n- U \n  \n- V',
    ],
    [
      'a list with a text of two lines',
      block({ type: 'ObjectContent', properties: { a: ['T\nU', 'V'], b: { c: 'T\nU' } } }),
      '- a: ["T\\nU","V"]\n- b: {"c":"T\\nU"}',
    ],
    [
      'a map with a name of two lines',
      block({ type: 'ObjectContent', properties: { a: { 'x\ny': 'z' }, items: [{ 'x\ry': 1 }] } }),
      '- a: {"x\\ny":"z"}\n- {"x\\ry":1}',
    ],
    [
      'a field with a name of two lines',
      block({ type: 'ObjectContent', properties: { 'x\ny': 'A', 'x\rz': ['B', 'C'] } }),
      '- "x\\ny": A\n- "x\\rz": B, C',
    ],
    [
      'no line for an entry without a text',
      block({
        type: 'ObjectContent',
        properties: { items: [[], {}, 'X', '', ' ', null, text('\n'), [null], 0, false] },
      }),
      '- X\n- 0\n- false',
    ],
    [
      'no line for an empty entry of a list block',
      block({ type: 'ArrayContent', elements: [null, 'X', [], ''] }),
      '- X',
    ],
    [
      'nothing for only empty entries',
      block({ type: 'ArrayContent', elements: [null, [], {}, ''] }),
      undefined,
    ],
    [
      'single values',
      block({
        type: 'ObjectContent',
        properties: { a: true, b: false, c: 1, d: null, items: 'I' },
      }),
      '- a: true\n- b: false\n- c: 1\n- d: null\n- items: I',
    ],
    [
      'no line for an empty list or map',
      block({ type: 'ObjectContent', properties: { items: [], a: [], b: {}, c: 'C' } }),
      '- c: C',
    ],
    ['a text alone', block({ type: 'MixedContent', text: text('T'), properties: {} }), 'T'],
    ['fields without a text', block({ type: 'MixedContent', properties: {} }), undefined],
    ['an empty object', block({ type: 'ObjectContent', properties: {} }), undefined],
    ['an empty list', block({ type: 'ArrayContent', elements: [] }), undefined],
  ])('should print %s', (_name, content, printed) => {
    expect(blockContentText(content)).toBe(printed);
  });
});
