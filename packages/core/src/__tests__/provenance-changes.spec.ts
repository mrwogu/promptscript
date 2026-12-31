import { describe, expect, it } from 'vitest';
import { blockContentToBody, createValueNode } from '../canonical-ast.js';
import { compareProvenance } from '../provenance-changes.js';
import type { Block, BlockEntry, Value } from '../types/index.js';
import { at, block, fieldOf, listOf, textOf } from './provenance-blocks.js';

/** The new path of each moved value, and the paths which are gone for good. */
function compare(before: BlockEntry[], after: BlockEntry[]): [Record<string, unknown>, string[]] {
  const { moved, removed } = compareProvenance([block(before)], [block(after)]);
  return [Object.fromEntries(moved), removed.map(({ path }) => path)];
}

const mixed = (properties: Record<string, Value>): Value => ({
  type: 'MixedContent',
  text: { type: 'TextContent', value: 'T', loc: { ...at(90) } },
  properties,
  loc: { ...at(90) },
});

describe('compareProvenance', () => {
  it('finds two equal texts by their places', () => {
    const [moved, removed] = compare(
      listOf([
        ['a', 2],
        ['a', 3],
      ]),
      listOf([
        ['a', 3],
        ['x', 9],
        ['a', 2],
      ])
    );

    expect(moved).toEqual({ 's[0]': 's[2]', 's[1]': 's[0]' });
    expect(removed).toEqual([]);
  });

  it('keeps an equal text which the list has only once now', () => {
    const [moved, removed] = compare(
      listOf([
        ['a', 2],
        ['a', 3],
      ]),
      listOf([['a', 8]])
    );

    expect(moved).toEqual({ 's[0]': 's[0]', 's[1]': 's[0]' });
    expect(removed).toEqual([]);
  });

  it('takes a changed text for another item', () => {
    const [moved, removed] = compare(listOf([['old', 2]]), listOf([['new', 8]]));

    expect(moved).toEqual({ 's[0]': undefined });
    expect(removed).toEqual(['s[0]']);
  });

  it('finds a changed map by a field which stayed, then by its index', () => {
    const map = (...entries: [string, Value, number][]): BlockEntry => ({
      type: 'ListEntry',
      value: {
        type: 'ObjectValueNode',
        fields: entries.map(([name, value, line]) => ({
          type: 'ObjectFieldNode',
          name,
          value: createValueNode(value, at(line)),
          loc: at(line),
        })),
        loc: at(entries[0]![2]),
      },
      loc: at(entries[0]![2]),
    });

    const [moved, removed] = compare(
      [map(['a', '1', 2], ['b', ['x'], 3]), map(['c', '1', 4]), map(['d', '1', 5])],
      [map(['e', '1', 9]), map(['c', '2', 8]), map(['a', '2', 7], ['b', ['x'], 3])]
    );

    expect(moved).toMatchObject({ 's[0]': 's[2]', 's[0].b[0]': 's[2].b[0]', 's[1]': 's[1]' });
    expect(removed).toEqual(['s[2]']);
  });

  it('follows the values of a map which a merge put next to a text, and back', () => {
    const map = [fieldOf('f', { list: ['a'] }, 2)];
    const text = [fieldOf('f', mixed({ list: ['a'] }), 2)];

    expect(compare(map, text)).toEqual([{ 's.f.list[0]': 's.f.properties.list[0]' }, []]);
    expect(compare(text, map)[0]).toMatchObject({ 's.f.properties.list[0]': 's.f.list[0]' });
  });

  it('follows dash entries which a merge put into a field', () => {
    const [moved, removed] = compare(listOf([['a', 2]]), [
      { ...fieldOf('items', ['a'], 7), loc: at(7) } as BlockEntry,
    ]);
    // The item is written at another place, so nothing tells that it is the same one
    expect([moved, removed]).toEqual([{ 's[0]': undefined }, ['s[0]']]);

    const list = createValueNode([], at(7));
    const kept = compare(listOf([['a', 2]]), [
      {
        type: 'FieldEntry',
        name: 'items',
        value: {
          ...list,
          type: 'ArrayValueNode',
          elements: [{ type: 'ArrayElementNode', value: createValueNode('a', at(2)), loc: at(2) }],
        },
        loc: at(7),
      },
    ]);
    expect(kept).toEqual([{ 's[0]': 's.items[0]' }, []]);
  });

  it('follows a text to its place, or to the text which holds it now', () => {
    const [moved, removed] = compare(
      [textOf('one', 2), textOf('two', 3), textOf('three', 4)],
      [textOf('zero', 1), textOf('one', 2), textOf('x two', 9)]
    );

    expect(moved).toEqual({
      's.text[0]': 's.text[1]',
      's.text[1]': 's.text[2]',
      's.text[2]': 's.text[2]',
    });
    expect(removed).toEqual([]);
  });

  it('loses a field which is not written again', () => {
    expect(
      compare([fieldOf('f', 'x', 2), fieldOf('g', 'y', 3)], [fieldOf('g', 'y', 3)])[1]
    ).toEqual(['s.f']);
  });

  it('loses a text when the block has none any more', () => {
    expect(compare([textOf('one', 2)], [fieldOf('f', 'x', 5)])[1]).toEqual(['s.text[0]']);
  });

  it('does not name data of the resolver or a block which is not there any more', () => {
    expect(compare([fieldOf('__data', ['a'], 2)], [])).toEqual([{}, []]);
    expect(compareProvenance([block(listOf([['a', 2]]))], []).removed).toEqual([]);
  });

  it('names the new paths of the texts which are other ones', () => {
    const { changed } = compareProvenance(
      [block([fieldOf('same', 'a', 2), fieldOf('text', 'b', 3), fieldOf('list', ['x'], 4)])],
      [block([fieldOf('same', 'a', 9), fieldOf('text', 'c', 3), fieldOf('list', ['y'], 4)])]
    );

    expect([...changed]).toEqual(['s.text']);
  });

  it('names an item which has the place of another one', () => {
    const { misplaced } = compareProvenance(
      [
        block(
          listOf([
            ['a', 2],
            ['b', 3],
          ])
        ),
      ],
      [
        block(
          listOf([
            ['new', 2],
            ['b', 3],
            ['a', 2],
          ])
        ),
      ]
    );

    expect(misplaced).toEqual([{ path: 's[0]', text: '"new"' }]);
  });

  it('does not name a changed map which is at its old place', () => {
    const { misplaced } = compareProvenance(
      [block(listOf([[{ q: 'a', k: 1 }, 2]]))],
      [block(listOf([[{ q: 'a', k: 2 }, 2]]))]
    );

    expect(misplaced).toEqual([]);
  });

  it('reads a block without a canonical body', () => {
    const plain = (elements: Value[]): Block => ({
      type: 'Block',
      name: 's',
      content: { type: 'ArrayContent', elements, loc: at(1) },
      loc: at(1),
    });

    const { moved } = compareProvenance([plain(['a', 'b'])], [plain(['c', 'b'])]);

    expect(moved.get('s[1]')).toBe('s[1]');
    expect(blockContentToBody(plain(['a']).content).entries).toHaveLength(1);
  });

  it('compares only the first one of two blocks with the same name', () => {
    const [first, second] = [block(listOf([['a', 2]])), block(listOf([['b', 5]]))];

    const { moved, removed } = compareProvenance([first, second], [first, second]);

    expect([moved.size, removed]).toEqual([0, []]);
  });
});
