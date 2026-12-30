import { describe, expect, it, vi } from 'vitest';
import {
  SKILL_REPLACE_PROPERTY_NAMES,
  appendSkillList,
  deepMerge,
  isResolverSkillKey,
  mergeSkillField,
  mergeWithEntries,
  mergeIntoItems,
  stepIntoItems,
  itemsPartFor,
  itemsPartIndex,
  plainFields,
  sealedNames,
  sealedProperties,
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

  it('compares two texts of a list without the place where they are written', () => {
    const other = { file: 'y.prs', line: 9, column: 5 };
    const text = (value: string, place = loc) => ({ type: 'TextContent', value, loc: place });
    const variable = (name: string, place = loc) => ({
      type: 'TemplateExpression',
      name,
      loc: place,
    });
    const base: unknown[] = [text('Grep'), { k: text('v') }, variable('tool')];
    const incoming = [
      text('Grep', other),
      { k: text('v', other) },
      variable('tool', other),
      text('Glob', other),
      // A text in quotes and a map of an author stay values of their own.
      'Grep',
      { type: 'TextContent', value: 'Grep' },
      { type: 'TextContent', value: 'Grep', loc: null },
      { type: 'TextContent', value: 'Grep', loc: {} },
      { value: 'Grep', loc },
      { value: 'Grep', loc: other },
    ];
    const merged = [...base, ...incoming.slice(3)];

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

  it('reads a text block as its text', () => {
    const block = (value: string): Value => ({ type: 'TextContent', value: ` ${value}\n`, loc });

    expect(appendSkillList([block('a.md'), 'b.md'], [block('!b.md'), block('c.md')])).toEqual([
      'a.md',
      'c.md',
    ]);
  });

  it.each<[Value | undefined, string[], string[]]>([
    [['content', 'references'], ['content', 'references'], ['content']],
    [[{ type: 'TextContent', value: ' content\n', loc }], ['content'], ['content']],
    ['content', ['content'], ['content']],
    [{ type: 'TextContent', value: 'content', loc }, ['content'], ['content']],
    [false, [], []],
    [undefined, [], []],
  ])('reads the names of a seal: %j', (value, names, properties) => {
    expect(sealedNames(value)).toEqual(names);
    expect([...sealedProperties(value)]).toEqual(properties);
  });

  it('seals each property with a replace strategy', () => {
    expect(sealedNames(true)).toEqual([]);
    expect([...sealedProperties(true)]).toEqual([...SKILL_REPLACE_PROPERTY_NAMES]);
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

describe('the dash entries of an @extend in a plain value', () => {
  const content = (properties: Record<string, Value>, listItems?: Value[]): ObjectContent => ({
    type: 'ObjectContent',
    properties,
    listItems,
    loc,
  });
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

  it.each([
    ['a map which is there', { items: { a: '1' } }, { items: ['e', { a: '1' }], k: 'K' }],
    ['no empty map', { items: {} }, { items: ['e'], k: 'K' }],
  ])('go alone in front of %s', (_name, target: Value, expected) => {
    const ext = content({ k: 'K' }, ['e']);

    expect(mergeWithEntries(target, ext, merge(target))).toEqual(expected);
  });
});

describe('the element of a list `items` which takes the next write', () => {
  const text = (value: string): Value => ({ type: 'TextContent', value, loc });
  const map = { q: 'Q' };

  it.each([
    ['the only map at the end', ['e', map], 1],
    ['a map which is not at the end', [map, 'e'], -1],
    ['one of two maps', [{ a: 'a' }, map], -1],
    ['an empty map', ['e', {}], -1],
    ['a text at the end of a list without a map', ['e', text('T')], 1],
    ['a string', [text('T'), 'e'], -1],
    ['a list which is a value', 'e', -1],
  ])('is %s', (_name, list: unknown, expected) => {
    expect(itemsPartIndex(list)).toBe(expected);
  });

  it.each([
    ['a map into a map', ['e', map], { j: 'J' }, 1],
    ['a map into a text', ['e', text('T')], { j: 'J' }, 1],
    ['a text into a text', ['e', text('T')], text('N'), 1],
    ['a text over a map', ['e', map], text('N'), -1],
    ['a list', ['e', map], ['f'], -1],
    ['a string', ['e', map], 'f', -1],
  ])('takes %s', (_name, list: unknown, written: unknown, expected) => {
    expect(itemsPartFor(list, written)).toBe(expected);
  });

  const write = (before: unknown[], written: unknown): unknown =>
    deepMerge<Record<string, unknown>>({ items: before }, { items: written }, { childLoc: loc })[
      'items'
    ];

  it.each([
    ['a map into the map', ['e', map], { j: 'J' }, ['e', { q: 'Q', j: 'J' }]],
    ['a list in front of the map', ['e', map], ['f'], ['e', 'f', map]],
    ['a list in front of the text', ['e', text('T')], ['f'], ['e', 'f', text('T')]],
    ['a list with a map after the map', ['e', map], [{ j: 'J' }], ['e', map, { j: 'J' }]],
    ['a map over another list', ['e'], { j: 'J' }, { j: 'J' }],
  ])('gives %s', (_name, before: unknown[], written: unknown, expected) => {
    expect(write(before, written)).toEqual(expected);
  });

  it('is not used outside an @extend', () => {
    const merged = deepMerge<Record<string, unknown>>({ items: ['e', map] }, { items: { j: 'J' } });

    expect(merged['items']).toEqual({ j: 'J' });
  });

  it('takes a list or a map written by the path of `items`', () => {
    const list: Value = ['e', { q: 'Q' }];
    const ext: BlockContent = { type: 'ArrayContent', elements: ['f'], loc };
    const object: ObjectContent = { type: 'ObjectContent', properties: { j: 'J' }, loc };
    const mark = (): Value => 'written';

    expect(mergeIntoItems('items', list, ext, mark)).toEqual(['e', 'f', { q: 'Q' }]);
    expect(mergeIntoItems('items', list, object, mark)).toEqual(['e', 'written']);
    expect(mergeIntoItems('items', ['a'], object, mark)).toBeUndefined();
    expect(mergeIntoItems('items', 'a', ext, mark)).toBeUndefined();
    expect(mergeIntoItems('other', list, ext, mark)).toBeUndefined();
    expect(mergeIntoItems('items', list, text('N') as BlockContent, mark)).toBeUndefined();
  });

  it('puts the dash entries of a statement in front of the element it writes into', () => {
    const list: Value = ['e', { q: 'Q' }];
    const ext: ObjectContent = {
      type: 'ObjectContent',
      properties: { j: 'J' },
      listItems: ['e', 'f'],
      loc,
    };
    const contents: BlockContent[] = [];

    const result = mergeIntoItems('items', list, ext, (_, content) => {
      contents.push(content);
      return 'written';
    });

    expect(result).toEqual(['e', 'f', 'written']);
    expect(contents).toEqual([{ type: 'ObjectContent', properties: { j: 'J' }, loc }]);
  });

  it('takes a path below the list into its map', () => {
    const list: Value = ['e', { q: 'Q' }];
    const mark = (): Value => 'written';

    expect(stepIntoItems('items', list, mark)).toEqual(['e', 'written']);
    expect(stepIntoItems('items', ['a'], mark)).toBeUndefined();
    expect(stepIntoItems('other', list, mark)).toBeUndefined();
  });

  it('keeps the new entries in front of it', () => {
    const items: Value = ['e', { q: 'Q' }];
    const ext: ObjectContent = {
      type: 'ObjectContent',
      properties: { items: { j: 'J' } },
      listItems: ['f'],
      loc,
    };

    const merged = mergeWithEntries({ items }, ext, (fields) =>
      deepMerge<Record<string, Value>>({ items }, fields, { childLoc: loc })
    );

    expect(merged).toEqual({ items: ['e', 'f', { q: 'Q', j: 'J' }] });
  });
});
