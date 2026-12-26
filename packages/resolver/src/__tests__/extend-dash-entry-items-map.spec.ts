import { describe, expect, it } from 'vitest';
import type { ObjectContent, Value } from '@promptscript/core';
import { usePlaces } from './resolved-places.js';

const META = '@meta { id: "t" syntax: "1.6.0" }\n';
const MAP = '{\n    items: {\n      base: "keep"\n    }\n  }';
const resolvePlaces = usePlaces();

const block = (value: string): string => `@standards {\n  a: ${value}\n}\n`;
const extend = (body: string): string => `@extend standards.a {\n  ${body}\n}\n`;

/** The value of `standards.a`, and the file and line of each string of the project. */
async function resolve(
  files: Record<string, string>
): Promise<{ value: Value | undefined; places: Record<string, string> }> {
  const sources = Object.entries(files).map(([name, content]) => [
    name,
    content.startsWith('@meta') ? content : META + content,
  ]);
  const { canonicalAst, places } = await resolvePlaces(Object.fromEntries(sources));
  const standards = canonicalAst.blocks.find(({ name }) => name === 'standards')!;
  return { value: (standards.content as ObjectContent).properties['a'], places };
}

describe('a dash entry of @extend over a field `items`', () => {
  it.each([
    ['a written list next to it replaces the map', MAP, '- "e"\n  items: ["own"]', ['e', 'own']],
    ['a string next to it replaces the map', MAP, '- "e"\n  items: "own"', ['e', 'own']],
    [
      'two equal entries next to a map are one',
      MAP,
      '- "e"\n  - "e"\n  items: { k: 1 }',
      ['e', { base: 'keep', k: 1 }],
    ],
    [
      'also when the target has no such field',
      '{ z: 1 }',
      '- "e"\n  - "e"\n  items: { k: 1 }',
      ['e', { k: 1 }],
    ],
    ['an empty map leaves no entry', '{ items: {} }', '- "e"', ['e']],
  ])('%s', async (_name, base, body, items) => {
    const { value } = await resolve({ 'project.prs': block(base) + extend(body) });

    expect(value).toMatchObject({ items });
  });

  it.each([
    ['a list', '{ items: ["l"] }', { items: ['l', 'e'] }],
    ['a string', '{ items: "s" }', { items: ['e'] }],
    ['a map without the name', '{ k: "v" }', { k: 'v', items: ['e'] }],
  ])('next to a text keeps its order and its line over %s', async (_name, base, properties) => {
    const { value, places } = await resolve({
      'project.prs': block(base) + extend('"""note"""\n  - "e"'),
    });

    expect(value).toMatchObject({ type: 'MixedContent', properties });
    expect(value).not.toHaveProperty('listItems');
    expect(places).toMatchObject({ e: 'project.prs:7' });
  });

  it('keeps the map of a value in a skill, and its own `items` is replaced', async () => {
    const skill =
      '@skills {\n  s: {\n    description: "d"\n    items: { a: "A" }\n    metadata: { items: { b: "B" } }\n  }\n}\n';
    const { canonicalAst } = await resolvePlaces({
      'project.prs': `${META}${skill}@extend skills.s.metadata {\n  - "e"\n}\n@extend skills.s {\n  - "f"\n}\n`,
    });

    const { properties } = canonicalAst.blocks[0]!.content as ObjectContent;
    expect(properties['s']).toMatchObject({
      items: ['f'],
      metadata: { items: ['e', { b: 'B' }] },
    });
  });

  describe('goes in front of the map', () => {
    const first = extend('- "first"');
    const second = extend('- "second"');
    const other = '@extend standards {\n  z: "x"\n}\n';

    it.each<[string, Record<string, string>]>([
      ['with another @extend between', { 'project.prs': block(MAP) + first + other + second }],
      ['over @inherit', { 'project.prs': `@inherit ./b\n${second}`, 'b.prs': block(MAP) + first }],
      ['over @use', { 'project.prs': `@use ./b\n${second}`, 'b.prs': block(MAP) + first }],
      [
        'over two files',
        {
          'project.prs': `@inherit ./b\n${second}`,
          'b.prs': `@inherit ./c\n${first}`,
          'c.prs': block(MAP),
        },
      ],
    ])('%s', async (_name, files) => {
      const { value, places } = await resolve(files);

      expect(value).toEqual({ items: ['first', 'second', { base: 'keep' }] });
      const owner = (text: string): string =>
        Object.keys(files).find((name) => files[name]!.includes(text))!;
      const line = (text: string): number =>
        (META + files[owner(text)]!).split('\n').findIndex((row) => row.includes(text)) + 1;
      expect(places['keep']).toBe(`${owner('"keep"')}:${line('"keep"')}`);
      expect(places['first']).toBe(`${owner('"first"')}:${line('"first"')}`);
      // An entry which joins a list has its own line
      expect(places['second']).toBe(`${owner('"second"')}:${line('"second"')}`);
    });

    it('after an @extend with an entry and a map', async () => {
      const { value } = await resolve({
        'project.prs': block(MAP) + extend('- "first"\n  items: { more: "m" }') + second,
      });

      expect(value).toEqual({ items: ['first', 'second', { base: 'keep', more: 'm' }] });
    });

    it('over @inherit with parameters', async () => {
      const parent = `@meta { id: "b" syntax: "1.6.0" params: { name: string } }\n${block(
        '{ items: { base: "{{name}}" } }'
      )}${first}`;
      const { value } = await resolve({
        'project.prs': `@inherit ./b(name: "keep")\n${second}`,
        'b.prs': parent,
      });

      expect(value).toEqual({ items: ['first', 'second', { base: 'keep' }] });
    });

    it.each([
      ['a list', 'items: ["own"]', ['first', 'own', { base: 'keep' }]],
      ['an entry and a list', '- "e"\n  items: ["own"]', ['first', 'e', 'own', { base: 'keep' }]],
      ['a list with a map', 'items: [{ k: 1 }]', ['first', { base: 'keep' }, { k: 1 }]],
    ])('or not, for %s after an entry', async (_name, body, items) => {
      const { value, places } = await resolve({
        'project.prs': block(MAP) + first + extend(body),
      });

      expect(value).toEqual({ items });
      if (JSON.stringify(items).includes('keep')) expect(places['keep']).toBe('project.prs:5');
      if (items.includes('own'))
        expect(places['own']).toBe(`project.prs:${body.includes('- ') ? 14 : 13}`);
    });

    it.each([
      ['a path to the value', 'standards.a', 'items: ["own"]'],
      ['the block', 'standards', 'a: { items: ["own"] }'],
    ])('for a list, when the @extend names %s', async (_name, path, body) => {
      const { value, places } = await resolve({
        'project.prs': `${block(MAP)}${first}@extend ${path} {\n  ${body}\n}\n${second}`,
      });

      expect(value).toEqual({ items: ['first', 'own', 'second', { base: 'keep' }] });
      expect(places).toMatchObject({ own: 'project.prs:13', keep: 'project.prs:5' });
    });
  });
});

describe('a dash entry of @extend over a text with an `items` map', () => {
  const base = block('"""BASE"""') + extend('items: { q: "Q" }');
  const entry = extend('- "e"');

  it.each<[string, Record<string, string>, string]>([
    ['in one file', { 'project.prs': base + entry }, 'project.prs:9'],
    ['over @inherit', { 'project.prs': `@inherit ./b\n${entry}`, 'b.prs': base }, 'project.prs:4'],
  ])('has the line where it is written %s', async (_name, files, place) => {
    const { places } = await resolve(files);

    expect(places).toMatchObject({ e: place });
  });
});
