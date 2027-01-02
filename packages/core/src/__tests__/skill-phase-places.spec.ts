import { describe, expect, it } from 'vitest';
import {
  blockContentText,
  blockTextParts,
  composedLocation,
  skillContentParts,
} from '../skill-phase.js';
import { TEXT_PARTS } from '../types/source.js';
import type { Block, BlockContent, BlockEntry, SourceLocation, TextPart } from '../types/index.js';
import type { Value } from '../types/index.js';
import { textPartSpans } from '../utils/source-location.js';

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

/** A text made of parts, the first one in line 2, the next one in line 12 and so on. */
const joined = (...parts: string[]): Value =>
  ({
    type: 'TextContent',
    value: parts.join(''),
    loc: {
      ...at(2),
      [TEXT_PARTS]: parts.map((part, index) => ({ text: part, loc: at(2 + index * 10) })),
    },
  }) as unknown as Value;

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
    [
      'the entry after empty ones',
      block(
        { type: 'ObjectContent', properties: { items: [[], {}, 'X', null, '', 'Y'] } },
        [3, 4, 5, 6, 7, 8].map(dash)
      ),
      [
        ['-', 5],
        ['X', 5],
        ['-', 8],
        ['Y', 8],
      ],
    ],
    [
      'the entry after empty ones in a list',
      block({ type: 'ArrayContent', elements: [null, [], 'X'] }, [dash(3), dash(4), dash(5)]),
      [
        ['-', 5],
        ['X', 5],
      ],
    ],
    ['a text without fields', block({ type: 'MixedContent', properties: {} }), []],
  ])('should place %s', (_name, source, expected) => {
    expect(places(blockTextParts(source))).toEqual(expected);
  });

  it('should keep the parts of an entry and indent their lines', () => {
    const entry = joined('x\n', 'y\r\nz\n');
    const parts = blockTextParts(block({ type: 'ArrayContent', elements: [entry] }, [dash(1)]));

    expect(places(parts)).toEqual([
      ['-', 1],
      ['x\n  ', 2],
      ['y\r\n  z\n  ', 12],
    ]);
    expect(parts.slice(1).map(({ from }) => from?.part.text)).toEqual(['x\n', 'y\r\nz\n']);
  });

  it.each([
    ['a text block', text('    x\n  y\nz\n', 2)],
    ['a string', '    x\n  y\nz\n'],
    ['a text of two parts', joined('    x\n', '  y\n')],
  ])('should give the white space of an entry as it is printed: %s', (_name, value) => {
    const source = block({ type: 'ArrayContent', elements: [value] }, [dash(1)]);
    const [, ...parts] = blockTextParts(source);

    expect(blockContentText(source.content)).toBe(`- ${parts.map((part) => part.text).join('')}`);
  });

  it('should count no lines in an entry without a place', () => {
    const source = block({ type: 'ArrayContent', elements: ['x\ny', text('x\ny', 7)] });
    const [, unplaced, , placed] = blockTextParts(source);

    expect(unplaced).toMatchObject({ loc: at(1), from: { part: { reshaped: true } } });
    expect(placed?.loc).toEqual(at(7));
    expect(placed?.from?.part.reshaped).toBeUndefined();
  });

  const values: [string, Value][] = [
    ['a text', 'x'],
    ['a text with spaces around it', ' x '],
    ['a text block', text('x\n', 2)],
    ['a text of two lines', 'x\ny'],
    ['a text block of two lines', text('x\n  y\n', 2)],
    ['a text block with an indented first line', text('    x\ny', 2)],
    ['a text with \\r', 'x\ry'],
    ['a text with \\r\\n', 'x\r\ny\r\n\r\nz'],
    ['parts with a line break at the end', joined('x\n', 'y\n\n', 'x\ny\n')],
    ['parts with a line break at the start', joined('x', '\ny', '\n\n  x')],
    ['parts with \\r\\n between them', joined('x\r\n', 'y\r', '\nx')],
    ['an empty text', ''],
    ['null', null],
    ['a number', 0],
    ['a switch', false],
    ['an empty list', []],
    ['an empty map', {}],
    ['null at the start', [null, 'x']],
    ['null in the middle', ['x', null, 'y']],
    ['null at the end', ['x', null]],
    ['only null', [null]],
    ['null in a list in a list', [['x', null], [null, 'y'], [null]]],
    ['null in a map', { a: null, b: 'x' }],
    ['null in a map in a list', [{ a: null }, null, { b: 'x', c: null }]],
    ['empty texts in a list', ['', 'x', '']],
    ['empty values in a list', [[], {}, 'x', { a: [], b: {} }]],
    ['a list with each type', ['x', text('y', 2), 1, true, { a: ['z'] }]],
    ['null next to a text of two lines', [null, 'x\ny', null]],
    ['a map with a name of two lines', { 'x\ny': 'z' }],
    ['a map with a name of two lines in a list', [null, { 'x\ny': 'z', b: null }]],
    ['only empty values', [[], {}, '', null]],
    ['a text of spaces', ' '],
    ['a map with a text of two lines', { a: null, b: 'x\ny' }],
    ['a type name', [{ type: 'TypeExpression', kind: 'number', loc: at(2) } as unknown as Value]],
  ];

  /** What no part of the text covers. */
  function rest(source: Block): string {
    const printed = blockContentText(source.content) ?? '';
    const parts = blockTextParts(source);
    const spans = [...textPartSpans(parts, printed)];
    expect(spans).toHaveLength(parts.filter((part) => part.text.trim() !== '').length);
    const gaps = spans.map(({ from, start }) => printed.slice(from, start));
    return [...gaps, printed.slice(spans.at(-1)?.end ?? 0)].join('');
  }

  it.each(values)('should cover the printed text, also with a later word: %s', (_name, value) => {
    const later = { z: 'never return null, false, 0, x or y' };
    for (const properties of [
      { a: value, ...later },
      { 'x\ny': value, ...later },
      { items: [[], {}, value, '', null, 'x'], ...later },
      { items: [value, 'x', value], ...later },
      { a: [value], b: { c: value }, ...later },
      { a: [[value, 'x'], value], items: [[value], { d: value }], ...later },
    ]) {
      // Only the marks between the items of a list are in no part
      expect(rest(block({ type: 'ObjectContent', properties }))).toMatch(/^[\s,[\]]*$/);
      expect(rest(block({ type: 'MixedContent', text: text('T', 2), properties }))).toMatch(
        /^[\s,[\]]*$/
      );
    }
    expect(rest(block({ type: 'ArrayContent', elements: [value, 'x', value] }))).toMatch(
      /^[\s,[\]]*$/
    );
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
