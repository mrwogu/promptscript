import { describe, expect, it } from 'vitest';
import { createBlockBody, createValueNode } from '../canonical-ast.js';
import { collectProvenanceEvents } from '../provenance.js';
import type { BlockBody, SourceLocation, Value } from '../types/index.js';

const at = (line: number): SourceLocation => ({ file: 'p.prs', line, column: 1 });

/** The body of a block with the field `list`, written at line 1. */
const blockBody = (list: Value): BlockBody =>
  createBlockBody(
    [{ type: 'FieldEntry', name: 'list', value: createValueNode(list, at(1)), loc: at(1) }],
    at(1)
  );

/** The paths of the steps of an `@extend` which adds the dash entry `b` at the path. */
function paths(targetPath: string, finalBody: BlockBody): string[] {
  const added = createBlockBody(
    [{ type: 'ListEntry', value: createValueNode('b', at(1)), loc: at(1) }],
    at(1)
  );
  return collectProvenanceEvents(added, targetPath, 'extend', at(2), 'merged', 'merge', {
    finalBody,
  }).map((event) => event.path);
}

describe('collectProvenanceEvents for the entries of a path', () => {
  it.each<[string, string, Value, string[]]>([
    ['the place of the entry in the list', 's.list', ['a', 'b'], ['s.list', 's.list[1]']],
    ['a list of an object', 's.list.in', { in: ['a', 'b'] }, ['s.list.in', 's.list.in[1]']],
    [
      'a list below a text',
      's.list.in',
      {
        type: 'MixedContent',
        text: { type: 'TextContent', value: 'T', loc: { ...at(1) } },
        properties: { in: ['a', 'b'] },
        loc: { ...at(1) },
      },
      ['s.list.in', 's.list.in[1]'],
    ],
    [
      'the place of the entry next to the `items` of a text',
      's.list',
      {
        type: 'MixedContent',
        text: { type: 'TextContent', value: 'T', loc: { ...at(1) } },
        properties: { items: ['a'] },
        listItems: ['c', 'b'],
        loc: { ...at(1) },
      },
      ['s.list', 's.list.listItems[1]'],
    ],
    [
      'the place in the `items` of a text without the entry next to it',
      's.list',
      {
        type: 'MixedContent',
        text: { type: 'TextContent', value: 'T', loc: { ...at(1) } },
        properties: { items: ['a', 'b'] },
        listItems: ['c'],
        loc: { ...at(1) },
      },
      ['s.list', 's.list.items[1]'],
    ],
    ['no entry which the list lacks', 's.list', ['a'], ['s.list']],
    ['no entry for a text', 's.list', 'b', ['s.list']],
    ['no entry for a path which is not there', 's.other', ['b'], ['s.other']],
    [
      'the place of the entry in `items`',
      's.list',
      { items: ['b'] },
      ['s.list', 's.list.items[0]'],
    ],
  ])('gives %s', (_name, targetPath, list, expected) => {
    expect(paths(targetPath, blockBody(list))).toEqual(expected);
  });
});
