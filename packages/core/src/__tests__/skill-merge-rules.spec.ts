import { describe, expect, it, vi } from 'vitest';
import {
  appendSkillList,
  deepMerge,
  isResolverSkillKey,
  mergeSkillField,
  mergeWithEntries,
  mergeIntoList,
  asJoinedPart,
  joinedPartFor,
  joinedPartIndex,
  deepClone,
  plainFields,
  mergeSkillFields,
  normalizePath,
  skillListItems,
  uniqueConcat,
  warnAboutLostExamples,
  warnAboutLostExamplesAtPath,
  withoutResolverKeys,
  type BlockContent,
  type ObjectContent,
  type Value,
} from '../index.js';

const loc = { file: 'x.prs', line: 3, column: 1 };

describe('the shared merge rules of a skill', () => {
  it('keeps each value of each type once', () => {
    const base: unknown[] = [1, 'a', null, { k: 1 }];
    const incoming = ['1', 1, 'null', 'a', { k: 1 }, { k: '1' }];
    const merged = [1, 'a', null, { k: 1 }, '1', 'null', { k: '1' }];

    expect(uniqueConcat(base, incoming)).toEqual(merged);
    expect(deepMerge({ list: base }, { list: incoming })).toEqual({ list: merged });
  });

  it('does not share the values of a list with its sources', () => {
    const item = { k: 1 };

    expect(uniqueConcat([item], [])[0]).not.toBe(item);
  });

  it.each([
    ['', ''],
    ['./docs/a.md', 'docs/a.md'],
    ['docs//b/../a.md', 'docs/a.md'],
    ['docs/./a.md', 'docs/a.md'],
    ['../a.md', '../a.md'],
    ['./../../docs/../a.md', '../../a.md'],
    ['docs/../../a.md', '../a.md'],
    ['/../a.md', '/a.md'],
  ])('normalizes the path %j', (path, normalized) => {
    expect(normalizePath(path)).toBe(normalized);
  });

  it('knows the keys of the resolver', () => {
    const keys = ['__rawFrontmatter', '__layerTrace', 'composedFrom', 'sealed', 'inputs', '_own'];

    expect(keys.filter(isResolverSkillKey)).toEqual(keys.slice(0, 4));
  });
});

describe('the lists of a skill', () => {
  it('reads the texts of a list and of a list node', () => {
    const elements = ['a', 1, 'b'];

    expect(skillListItems(elements)).toEqual(['a', 'b']);
    expect(skillListItems({ type: 'ArrayContent', elements, loc })).toEqual(['a', 'b']);
    expect(skillListItems({ a: '1' })).toBeUndefined();
    expect(skillListItems({ type: 'ArrayContent', elements })).toBeUndefined();
  });

  it('appends, removes and warns', () => {
    const warn = vi.fn();
    const ext = ['!./a.md', '!../b.md', 'c.md', 'c.md'];

    expect(appendSkillList(['a.md', 'b.md'], ext, { warn })).toEqual(['b.md', 'c.md']);
    expect(warn.mock.calls).toEqual([[expect.stringContaining('Negation "!../b.md" did not')]]);
    expect(appendSkillList('no list', ['!a.md', 'c.md'])).toEqual(['c.md']);
    expect(appendSkillList(['a.md'], { a: '1' })).toBeUndefined();
  });

  const text: Value = { type: 'TextContent', value: 'x', loc };
  const node = { type: 'ObjectContent', properties: { a: '1' }, loc } as unknown as Value;
  it.each<[Value | undefined, Value, number]>([
    [['a'], { b: '1' }, 1],
    [{ type: 'a' }, ['b'], 1],
    [node, ['b'], 1],
    [[], { b: '1' }, 0],
    [{}, ['b'], 0],
    [undefined, ['b'], 0],
    [['a'], text, 0],
    [text, ['b'], 0],
  ])('warns about lost examples: %j and %j', (base, ext, warnings) => {
    const warn = vi.fn();

    warnAboutLostExamples(base, ext, loc, { warn });

    expect(warn).toHaveBeenCalledTimes(warnings);
  });

  it('warns by path only for the examples of a skill', () => {
    const warn = vi.fn();
    const object = (properties: Record<string, Value>): BlockContent => ({
      type: 'ObjectContent',
      properties,
      loc,
    });
    const skills = object({ s: { examples: ['a'], other: ['a'] }, broken: 'x' });
    const ext = object({ b: '1' });

    warnAboutLostExamplesAtPath(skills, ['s', 'other'], ext, { warn });
    warnAboutLostExamplesAtPath(skills, ['broken', 'examples'], ext, { warn });
    warnAboutLostExamplesAtPath(text as unknown as BlockContent, ['s', 'examples'], ext, { warn });
    expect(warn).not.toHaveBeenCalled();

    warnAboutLostExamplesAtPath(skills, ['s', 'examples'], ext, { warn });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('merges an object into the fields of a value, and replaces a text', () => {
    const mixed = { type: 'MixedContent', text, properties: { a: '1' }, loc } as unknown as Value;
    const ext = { b: '2' };

    expect(mergeSkillField({ type: 'a', a: '1' }, ext, loc)).toEqual({ type: 'a', a: '1', b: '2' });
    expect(mergeSkillField(mixed, ext, loc)).toMatchObject({
      text,
      properties: { a: '1', b: '2' },
    });
    for (const base of [text, 'a', ['a'], undefined]) {
      expect(mergeSkillField(base, ext, loc)).toBeUndefined();
    }
    expect(mergeSkillField({ a: '1' }, text, loc)).toBeUndefined();
    expect(mergeSkillFields({ x: text, y: mixed, z: text }, { x: ext, y: ext }, loc)).toEqual({
      x: ext,
      y: mergeSkillField(mixed, ext, loc),
      z: text,
    });
  });

  it('removes only the keys of the resolver from an extension', () => {
    const kept = { composedFrom: 'x', sealed: ['a'], a: { __b: '1' } };
    const properties = { __a: '1', ...kept };

    expect(withoutResolverKeys({ type: 'ObjectContent', properties, loc }).properties).toEqual(
      kept
    );
    expect(withoutResolverKeys(text as unknown as BlockContent)).toBe(text);
  });
});

const content = (properties: Record<string, Value>, listItems?: Value[]): ObjectContent => ({
  type: 'ObjectContent',
  properties,
  listItems,
  loc,
});

describe('the dash entries of an @extend in a plain value', () => {
  const merge =
    (target: Value) =>
    (fields: Record<string, Value>): Value => {
      const base = (Array.isArray(target) ? {} : target) as Record<string, Value>;
      const items = fields['items'];
      const isMap = (value: Value | undefined): boolean =>
        typeof value === 'object' && value !== null && !Array.isArray(value);
      return {
        ...base,
        ...fields,
        ...(isMap(items) && isMap(base['items'])
          ? { items: { ...(base['items'] as object), ...(items as object) } }
          : {}),
      };
    };

  it.each([
    ['without entries', content({ a: '1' }), { a: '1' }],
    ['before a field', content({ items: 'f' }, ['e']), { items: ['e', 'f'] }],
    ['before a list', content({ items: ['f'] }, ['e']), { items: ['e', 'f'] }],
    ['alone', content({}, ['e']), { items: ['e'] }],
  ])('are part of the fields %s', (_name, ext, expected) => {
    expect(plainFields(ext)).toEqual(expected);
  });

  it.each([
    ['two maps', { items: { a: '1' } }, { items: ['e', { a: '1', b: '2' }] }],
    ['a list in the base', { items: ['x'] }, { items: ['e', { b: '2' }] }],
    ['no items in the base', {}, { items: ['e', { b: '2' }] }],
    ['a list as the target', ['x'], { items: ['e', { b: '2' }] }],
  ])('go in front of the items for %s', (_name, target: Value, expected) => {
    const ext = content({ items: { b: '2' } }, ['e']);

    expect(mergeWithEntries(target, ext, merge(target))).toEqual(expected);
  });
});

describe('a joined `items` list', () => {
  const text = (value: string): Value => ({ type: 'TextContent', value, loc });
  it('marks its part without a key which outputs print', () => {
    const list = ['e', asJoinedPart({ q: 'Q' })];

    expect(joinedPartIndex(deepClone(list))).toBe(1);
    expect(list).toEqual(['e', { q: 'Q' }]);
    expect(joinedPartIndex([{ q: 'Q' }])).toBe(-1);
    expect(joinedPartIndex('e')).toBe(-1);
    expect(asJoinedPart('e')).toBe('e');
  });

  it('takes the map as its part before a text', () => {
    const list = [asJoinedPart(text('T')), asJoinedPart({ q: 'Q' })];

    expect(joinedPartIndex(list)).toBe(1);
    expect(joinedPartFor(list, { j: 'J' })).toBe(1);
    expect(joinedPartFor(list, text('N'))).toBe(-1);
    expect(joinedPartFor([asJoinedPart(text('T'))], text('N'))).toBe(0);
    expect(joinedPartFor(list, ['y'])).toBe(-1);
  });

  it('merges a later map into its part', () => {
    const items = ['e', asJoinedPart({ q: 'Q' })];

    const merged = deepMerge({ items }, { items: { j: 'J' } as unknown as string[] });

    expect(merged.items).toEqual(['e', { q: 'Q', j: 'J' }]);
    expect(joinedPartIndex(merged.items)).toBe(1);
  });

  it('takes a list or an object written by path', () => {
    const items: Value = ['e', asJoinedPart({ q: 'Q' })];
    const list: BlockContent = { type: 'ArrayContent', elements: ['f'], loc };

    expect(mergeIntoList(items, list)).toEqual(['e', { q: 'Q' }, 'f']);
    expect(mergeIntoList(items, content({ j: 'J' }))).toEqual(['e', { q: 'Q', j: 'J' }]);
    expect(mergeIntoList(['a'], content({ j: 'J' }))).toBeUndefined();
  });

  it('keeps the new entries in front of its part', () => {
    const items: Value = ['e', asJoinedPart({ q: 'Q' })];
    const ext = content({ items: { j: 'J' } }, ['f']);

    const merged = mergeWithEntries({ items }, ext, (fields) => deepMerge({ items }, fields));

    expect(merged).toEqual({ items: ['e', 'f', { q: 'Q', j: 'J' }] });
  });

  it('merges into its part as a field of a skill', () => {
    const items: Value = ['e', asJoinedPart({ q: 'Q' })];

    expect(mergeSkillField(items, { j: 'J' }, loc)).toEqual(['e', { q: 'Q', j: 'J' }]);
  });
});
