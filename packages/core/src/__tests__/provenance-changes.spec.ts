import { describe, expect, it } from 'vitest';
import {
  blockContentToBody,
  createBlockBody,
  createValueNode,
  reconcileValueNode,
  valueNodeToValue,
} from '../canonical-ast.js';
import {
  changingStatement,
  collectRemovedEvents,
  compareProvenance,
  followImport,
  followStatement,
} from '../provenance-changes.js';
import { collectProvenance, collectProvenanceEvents } from '../provenance.js';
import { normalizeProvenanceFiles } from '../provenance-files.js';
import type {
  Block,
  BlockContent,
  BlockEntry,
  ProgramOperation,
  ProvenanceEntry,
  ProvenanceEvent,
  SourceLocation,
  Value,
} from '../types/index.js';

const at = (line: number, file = 'p.prs'): SourceLocation => ({ file, line, column: 1 });

/** A list item with the line at which it is written. */
type Item = [value: Value, line: number];

const listOf = (items: Item[]): BlockEntry[] =>
  items.map(([value, line]) => ({
    type: 'ListEntry',
    value: createValueNode(value, at(line)),
    loc: at(line),
  }));

const fieldOf = (name: string, value: Value, line: number): BlockEntry => ({
  type: 'FieldEntry',
  name,
  value: createValueNode(value, at(line)),
  loc: at(line),
});

const textOf = (text: string, line: number): BlockEntry => ({
  type: 'TextEntry',
  text,
  loc: at(line),
});

function block(entries: BlockEntry[], name = 's'): Block {
  const content: BlockContent = { type: 'ObjectContent', properties: {}, loc: at(1) };
  return {
    type: 'Block',
    name,
    content,
    canonicalBody: createBlockBody(entries, at(1)),
    loc: at(1),
  };
}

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
});

const entry = (path: string, file = 'p.prs'): ProvenanceEntry => ({
  path,
  kind: 'list',
  source: at(1, file),
  history: [],
});

const event = (path: string, line: number): ProvenanceEvent => ({
  path,
  operation: 'extend',
  action: 'replaced',
  strategy: 'replace',
  target: 's',
  source: at(line),
});

describe('followStatement', () => {
  it('moves what is recorded and adds the removed steps after those of the statement', () => {
    const inherited = [entry('s.f[1].k'), entry('s.f[0]'), entry('s')];
    const events = [event('s.f[1]', 3), event('s', 5), event('s.f', 6)];

    followStatement(
      { inherited, events },
      1,
      {
        before: [block([fieldOf('f', ['a', 'b'], 2)])],
        after: [block([fieldOf('f', ['b'], 6)])],
      },
      { operation: 'extend', source: at(5) }
    );

    expect(inherited.map(({ path }) => path)).toEqual(['s.f[0].k', 's']);
    expect(events.map(({ path, action }) => `${path} ${action}`)).toEqual([
      's.f[0] replaced',
      's replaced',
      's.f replaced',
      's.f removed',
    ]);
    expect(events.at(-1)).toEqual({
      ...event('s.f', 6),
      action: 'removed',
      removed: { path: 's.f[0]', source: at(2) },
    });
  });

  it('leaves the entries to followImport after an import', () => {
    const inherited = [entry('s[0]'), entry('s[0]', 'imported.prs')];
    const [before, imported] = [[block(listOf([['a', 2]]))], [block(listOf([['b', 3]]))]];
    const after = [
      block(
        listOf([
          ['b', 3],
          ['a', 2],
        ])
      ),
    ];

    followImport(inherited, 1, { imported, before, after });
    followStatement(
      { inherited, events: [] },
      0,
      { before, after },
      { operation: 'use', source: at(4) }
    );

    expect(inherited.map(({ path, source }) => `${path} ${source.file}`)).toEqual([
      's[1] p.prs',
      's[0] imported.prs',
    ]);
  });
});

describe('collectRemovedEvents', () => {
  const changes = compareProvenance(
    [block([fieldOf('f', ['a'], 2)])],
    [block([fieldOf('f', 'x', 7)])]
  );

  it('takes the place of the statement, else of the new value', () => {
    const place = (statement: Parameters<typeof collectRemovedEvents>[1]): unknown =>
      collectRemovedEvents(changes, statement).map(({ source }) => source.line);

    expect(place({ operation: 'use', source: at(9) })).toEqual([9]);
    expect(place({ operation: 'declaration' })).toEqual([7]);
  });

  it('leaves out a value of which no place is known', () => {
    const noPlaces = { ...changes, places: new Map<string, SourceLocation>() };

    expect(collectRemovedEvents(noPlaces, { operation: 'declaration' })).toEqual([]);
  });

  it('has steps whose files are made safe like the others', () => {
    const [{ path, ...step }] = collectRemovedEvents(changes, { operation: 'declaration' }) as [
      ProvenanceEvent,
    ];
    const history = [
      { ...step, chain: [], removed: { path, source: at(2, '/work/app/base.prs') } },
    ];

    const safe = normalizeProvenanceFiles(
      { version: 1, entry: '/work/app/p.prs', entries: [{ ...entry('s'), history }] },
      '/work/app'
    );

    expect(safe.entries[0]!.history[0]!.removed).toEqual({ path, source: at(2, 'base.prs') });
  });
});

describe('collectProvenance with the statements of a file', () => {
  const file = 'p.prs';
  const field = (value: Value, line: number): BlockEntry[] => [fieldOf('f', value, line)];

  /** The steps of `s.f` after an import, a block at line 3 and an `@extend` with `f!` at line 5. */
  function lines(orderedFile?: string): string[] {
    const imported = [block(field(['old'], 9))];
    const own = [block(field(['own'], 3))];
    const extended = [block(field(['new'], 5))];
    const link = { operation: 'use' as const, source: at(4) };
    const inherited: ProvenanceEntry[] = [
      {
        ...entry('s.f', 'imported.prs'),
        history: [
          { operation: 'use', action: 'selected', source: at(4), chain: [link] },
          {
            operation: 'declaration',
            action: 'selected',
            source: at(9, 'imported.prs'),
            chain: [link],
          },
        ],
      },
    ];
    const events: ProvenanceEvent[] = [];
    const record = { inherited, events };
    const written = { type: 'BlockOperation', block: { name: 's', body: own[0]!.canonicalBody } };
    followStatement(
      record,
      0,
      { before: imported, after: own },
      changingStatement(written as unknown as ProgramOperation)
    );
    const first = events.length;
    events.push(
      ...collectProvenanceEvents(
        createBlockBody(field(['new'], 5), at(5)),
        's',
        'extend',
        at(5),
        'merged',
        'merge',
        { replacedFields: ['f'] }
      )
    );
    followStatement(
      record,
      first,
      { before: own, after: extended },
      { operation: 'extend', source: at(5) }
    );
    const program = {
      type: 'Program' as const,
      blocks: extended,
      uses: [],
      extends: [],
      loc: at(1),
    };
    const trace = collectProvenance(program, { entry: file, inherited, events, orderedFile });
    return trace.entries
      .find(({ path }) => path === 's.f')!
      .history.map(
        ({ operation, action, source, removed }) =>
          `${operation} ${action} ${source.line}${removed ? ` ${removed.path}` : ''}`
      );
  }

  it('has the steps in the order of the statements, with the place of the block', () => {
    // The item has the place of its field here, so its own step follows
    expect(lines(file).slice(0, 6)).toEqual([
      'declaration selected 3',
      'declaration removed 3 s.f[0]',
      'use selected 4',
      'declaration selected 9',
      'extend replaced 5',
      'extend removed 5 s.f[0]',
    ]);
  });

  it('has them in the order of the phases without the file', () => {
    expect(lines().slice(0, 3)).toEqual([
      'use selected 4',
      'declaration selected 9',
      'declaration selected 3',
    ]);
  });
});

describe('reconcileValueNode', () => {
  it('leaves the place of an item to it when one before it is gone', () => {
    const list = createValueNode(['a', 'b', 'c'], at(1));
    const placed = {
      ...list,
      type: 'ArrayValueNode' as const,
      elements: ['a', 'b', 'c'].map((value, index) => ({
        type: 'ArrayElementNode' as const,
        value: createValueNode(value, at(index + 2)),
        loc: at(index + 2),
      })),
    };

    const node = reconcileValueNode(placed, ['b', 'new']);

    expect(valueNodeToValue(node)).toEqual(['b', 'new']);
    expect(node.type === 'ArrayValueNode' && node.elements.map(({ loc }) => loc.line)).toEqual([
      3, 3,
    ]);
  });
});

describe('changingStatement', () => {
  it('has the place of each statement but a block', () => {
    const statement = (type: ProgramOperation['type']): unknown =>
      changingStatement({ type, loc: at(4) } as ProgramOperation);

    expect(statement('OverrideOperation')).toEqual({ operation: 'override', source: at(4) });
    expect(statement('BlockOperation')).toEqual({ operation: 'declaration', block: undefined });
  });
});
