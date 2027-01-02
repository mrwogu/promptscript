import { describe, expect, it } from 'vitest';
import { blockTextParts, composedLocation, skillContentParts } from '../skill-phase.js';
import { TEXT_PARTS } from '../types/source.js';
import type { Block, BlockContent, BlockEntry, SourceLocation, TextPart } from '../types/index.js';
import type { Value } from '../types/index.js';

const at = (line: number): SourceLocation => ({ file: 'ph.prs', line, column: 1 });
const text = (value: string, line: number): Value =>
  ({ type: 'TextContent', value, loc: at(line) }) as unknown as Value;
const scalar = (line: number): object => ({ type: 'ScalarValueNode', value: 'x', loc: at(line) });
const list = (line: number, ...items: number[]): object => ({
  type: 'ArrayValueNode',
  elements: items.map((item) => ({ value: scalar(item), loc: at(item) })),
  loc: at(line),
});
const field = (name: string, value: object): object => ({ type: 'FieldEntry', name, value });
const dash = (line: number): object => ({ type: 'ListEntry', value: scalar(line) });

function block(content: object, entries?: object[]): Block {
  return {
    type: 'Block',
    name: 'standards',
    loc: at(1),
    content: { loc: at(1), ...content } as BlockContent,
    ...(entries && {
      canonicalBody: {
        type: 'BlockBody',
        shape: 'object',
        entries: entries as BlockEntry[],
        loc: at(1),
      },
    }),
  };
}

/** Each part as its text and the line it names. */
const places = (parts: readonly TextPart[]): [string, number][] =>
  parts.map((part) => [part.text, part.loc.line]);

describe('blockTextParts', () => {
  it.each<[string, Block, [string, number][]]>([
    ['a text', block({ type: 'TextContent', value: 'T', loc: at(2) }), [['T', 2]]],
    [
      'fields next to a text',
      block({ type: 'MixedContent', text: text('T', 2), properties: { a: 'A', b: text('B', 5) } }, [
        field('a', scalar(3)),
        field('b', scalar(4)),
      ]),
      [
        ['T', 2],
        ['- a:', 3],
        ['A', 3],
        ['- b:', 4],
        ['B', 5],
      ],
    ],
    [
      'a name which is written twice',
      block({ type: 'ObjectContent', properties: { a: { b: 1 } } }, [
        field('a', scalar(3)),
        field('a', scalar(4)),
      ]),
      [
        ['- a:', 4],
        ['b: 1', 4],
      ],
    ],
    [
      'the items of lists',
      block({ type: 'ObjectContent', properties: { a: ['x', 'y'], b: [] } }, [
        field('a', list(2, 3, 4)),
        field('b', list(5)),
      ]),
      [
        ['- a:', 2],
        ['x', 3],
        ['y', 4],
      ],
    ],
    [
      'dash entries next to a field "items"',
      block({ type: 'ObjectContent', properties: { items: 'I' }, listItems: ['D'] }, [
        dash(3),
        field('items', scalar(2)),
      ]),
      [
        ['-', 3],
        ['D', 3],
        ['-', 2],
        ['I', 2],
      ],
    ],
    [
      'only dash entries',
      block({ type: 'ObjectContent', properties: { items: ['D', 'E'] } }, [dash(3), dash(4)]),
      [
        ['-', 3],
        ['D', 3],
        ['-', 4],
        ['E', 4],
      ],
    ],
    [
      'an entry of two lines and a list with one',
      block({ type: 'ObjectContent', properties: { a: ['x\ny', 'z'], items: ['D\nE'] } }, [
        field('a', list(2, 3, 4)),
        dash(5),
      ]),
      [
        ['- a:', 2],
        [String.raw`"x\ny"`, 3],
        ['"z"', 4],
        ['-', 5],
        ['D\n  E', 5],
      ],
    ],
    [
      'a list',
      block({ type: 'ArrayContent', elements: ['D', 'E'] }, [dash(3)]),
      [
        ['-', 3],
        ['D', 3],
        ['-', 1],
        ['E', 1],
      ],
    ],
    [
      'a block without written entries',
      block({ type: 'ObjectContent', properties: { a: ['x', 'y'] } }),
      [
        ['- a:', 1],
        ['x', 1],
        ['y', 1],
      ],
    ],
    ['a text without fields', block({ type: 'MixedContent', properties: {} }), []],
  ])('should place %s', (_name, source, expected) => {
    expect(places(blockTextParts(source))).toEqual(expected);
  });
});

describe('skillContentParts', () => {
  const skills = block({ type: 'ObjectContent', properties: {} }, [
    field('demo', { type: 'ObjectValueNode', fields: [{ name: 'content', value: scalar(4) }] }),
    field('other', scalar(5)),
  ]);

  it('should place a string at its field', () => {
    expect(places(skillContentParts({ content: 'C' }, 'demo', skills))).toEqual([['C', 4]]);
  });

  it('should keep the parts of a string', () => {
    const parts = [{ text: 'C', loc: at(7), reshaped: true }];
    const value = { ...scalar(4), loc: { ...at(4), [TEXT_PARTS]: parts } };
    const written = field('demo', {
      type: 'ObjectValueNode',
      fields: [{ name: 'content', value }],
    });
    const source = block({ type: 'ObjectContent', properties: {} }, [written]);

    expect(skillContentParts({ content: 'C' }, 'demo', source)).toEqual(parts);
  });

  it('should use the block for a string without a written field', () => {
    expect(places(skillContentParts({ content: 'C' }, 'other', skills))).toEqual([['C', 1]]);
  });

  it('should have no part without a text', () => {
    expect(skillContentParts({}, 'demo', skills)).toEqual([]);
    expect(skillContentParts({ content: 1 }, 'demo', skills)).toEqual([]);
  });
});

describe('composedLocation', () => {
  const part = (value: string, line: number): TextPart => ({ text: value, loc: at(line) });
  const phase = { phaseNumber: 1, name: 'ph', loc: at(9), contextBlocks: [], skillParts: [] };

  it('should place the headings at the @use and keep the own position', () => {
    const contextBlocks = [{ blockType: 'knowledge', text: 'K', parts: [part('K', 3)] }];
    const loc = composedLocation(
      at(1),
      [part('C', 2)],
      [{ ...phase, contextBlocks, skillParts: [part('S', 4)] }]
    );

    expect(loc).toMatchObject(at(1));
    expect(places(loc[TEXT_PARTS] ?? [])).toEqual([
      ['C', 2],
      ['## Phase 1: ph', 9],
      ['### Knowledge', 9],
      ['K', 3],
      ['### Instructions', 9],
      ['S', 4],
    ]);
  });

  it('should leave out the instructions of a phase without content', () => {
    expect(places(composedLocation(at(1), [], [phase])[TEXT_PARTS] ?? [])).toEqual([
      ['## Phase 1: ph', 9],
    ]);
  });
});
