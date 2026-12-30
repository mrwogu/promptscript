import { describe, expect, it } from 'vitest';
import type { BlockBody, ValueNode } from '@promptscript/core';
import { compile } from '../index.js';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const CASES: [string, string, string, string, string][] = [
  ['adds to a nested value', '{ b: "1" }', 'a', '["OWNI"]', 'items: ITEM, OWNI'],
  ['creates a value', '{ b: "1" }', 'z', '"OWNI"', 'items: ITEM, OWNI'],
  ['creates a nested value', '{ b: "1" }', 'a.q', '"OWNI"', 'items: ITEM, OWNI'],
  [
    'adds to a map',
    '{ items: { base: "BASE" } }',
    'a',
    '{ added: "ADDED" }',
    'items: ITEM, base: BASE, added: ADDED',
  ],
];

/** The file and line of each string in the fields of a block, by its value. */
function placesOf(body: BlockBody): Record<string, string> {
  const places: Record<string, string> = {};
  const collect = (node: ValueNode): void => {
    if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
    else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
    else if (node.type === 'ScalarValueNode') {
      places[String(node.value)] = `${node.loc.file}:${node.loc.line}`;
    }
  };
  for (const entry of body.entries) {
    if (entry.type === 'FieldEntry') collect(entry.value);
  }
  return places;
}

describe('dash entries next to a field called items', () => {
  it.each(CASES)('stay when @extend %s', async (_name, base, path, items, expected) => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@standards {
  a: ${base}
}
@extend standards.${path} {
  - "ITEM"
  items: ${items}
}`;

    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });

    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain(expected);
  });

  it.each([
    [
      '  - "A"\n  - "A"\n  items: { own: "OWN" }\n}\n@extend standards {\n  a: { items: ["x"] }\n}\n@extend standards.a {\n  - "B"',
      'items: A, x, B, base: BASE, own: OWN',
    ],
  ])('merges %j with an inherited items field', async (extension, expected) => {
    const source = `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n@standards {\n  a: { items: { base: "BASE" } }\n}\n@extend standards.a {\n${extension}\n}`;
    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });
    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain(expected);
  });

  it('keeps the inherited map last through an @inherit with params', async () => {
    const project = `@meta { id: "p" syntax: "1.6.0" }\n@inherit ./base(v: "BASE")\n@extend standards.a {\n  - "ITEM"\n}`;
    const base = `@meta { id: "b" syntax: "1.6.0" params: { v: string } }\n@standards {\n  a: { items: { base: "{{v}}" } }\n}\n@extend standards.a {\n  - "ENTRY"\n}`;
    const result = await compile({ 'project.prs': project, 'base.prs': base }, 'project.prs');
    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('items: ENTRY, ITEM, base: BASE');
  });
});

describe('a dash entry of @extend over a field `items`', () => {
  const FIRST = '@extend standards.a {\n  - "first"\n}\n';
  const SECOND = '@extend standards.a {\n  - "second"\n}\n';
  const OTHER = '@extend standards {\n  z: "x"\n}\n';
  const BASE = '@standards {\n  a: {\n    items: {\n      base: "keep"\n    }\n  }\n}\n';

  async function resolve(
    files: Record<string, string>
  ): Promise<{ value: unknown; places: Record<string, string> }> {
    const sources = Object.entries(files).map(([name, content]) => [
      name,
      `@meta { id: "p" syntax: "1.6.0" }\n${content}`,
    ]);
    const fs = new VirtualFileSystem(Object.fromEntries(sources));
    const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
    expect(errors).toEqual([]);

    const block = canonicalAst!.blocks.find((candidate) => candidate.name === 'standards')!;
    const properties = 'properties' in block.content ? block.content.properties : {};
    return { value: properties['a'], places: placesOf(block.body) };
  }

  it.each([
    ['a written list replaces the map', '{ base: "b" }', '- "e"\n  items: ["own"]', ['e', 'own']],
    ['a string replaces the map', '{ base: "b" }', '- "e"\n  items: "own"', ['e', 'own']],
    ['an empty map leaves no entry', '{}', '- "e"', ['e']],
  ])('%s', async (_name, base, body, items) => {
    const { value } = await resolve({
      'project.prs': `@standards {\n  a: { items: ${base} }\n}\n@extend standards.a {\n  ${body}\n}\n`,
    });

    expect(value).toEqual({ items });
  });

  it.each([
    ['a list', '{ items: ["l"] }', { items: ['l', 'e'] }],
    ['a string', '{ items: "s" }', { items: ['e'] }],
    ['a map without the name', '{ k: "v" }', { k: 'v', items: ['e'] }],
  ])('next to a text keeps its order and its line over %s', async (_name, base, properties) => {
    const { value, places } = await resolve({
      'project.prs': `@standards {\n  a: ${base}\n}\n@extend standards.a {\n  """note"""\n  - "e"\n}\n`,
    });

    expect(value).toMatchObject({ type: 'MixedContent', properties });
    expect(value).not.toHaveProperty('listItems');
    expect(places).toMatchObject({ e: 'project.prs:7' });
  });

  it.each<[string, Record<string, string>, string]>([
    [
      'with another @extend between',
      { 'project.prs': BASE + FIRST + OTHER + SECOND },
      'project.prs',
    ],
    ['over @inherit', { 'project.prs': `@inherit ./b\n${SECOND}`, 'b.prs': BASE + FIRST }, 'b.prs'],
    ['over @use', { 'project.prs': `@use ./b\n${SECOND}`, 'b.prs': BASE + FIRST }, 'b.prs'],
  ])('goes in front of the map %s', async (_name, files, file) => {
    const { value, places } = await resolve(files);

    expect(value).toEqual({ items: ['first', 'second', { base: 'keep' }] });
    expect(places).toMatchObject({ keep: `${file}:5`, first: `${file}:10` });
  });
});

describe('a dash entry of @extend over a text with an `items` map', () => {
  const meta = '@meta { id: "p" syntax: "1.6.0" }\n';
  const base = '@standards {\n  a: """BASE"""\n}\n@extend standards.a {\n  items: { q: "Q" }\n}\n';
  const entry = '@extend standards.a {\n  - "e"\n}\n';

  it.each<[string, Record<string, string>, string]>([
    ['in one file', { 'project.prs': meta + base + entry }, 'project.prs:9'],
    [
      'over @inherit',
      { 'project.prs': `${meta}@inherit ./b\n${entry}`, 'b.prs': meta + base },
      'project.prs:4',
    ],
  ])('has the line where it is written %s', async (_name, files, place) => {
    const fs = new VirtualFileSystem(files);
    const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
    expect(errors).toEqual([]);

    const places = placesOf(canonicalAst!.blocks[0]!.body);

    expect(places).toMatchObject({ e: place });
  });
});

describe('dash entries next to `items` in a skill value', () => {
  const skill = (metadata: string): string => `@meta { id: "p" syntax: "1.6.0" }
@skills {
  y: { description: "Y" content: "c" metadata: { n: ${metadata} } }
}
`;
  const statement = `@extend skills.y.metadata.n {
  - "entry"
  items: {
    k: "value"
  }
}
`;

  async function resolve(
    metadata: string
  ): Promise<{ items: unknown; places: Record<string, string> }> {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "p" syntax: "1.6.0" }\n@inherit ./b\n${statement}`,
      'b.prs': skill(metadata),
    });
    const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
    expect(errors).toEqual([]);

    const block = canonicalAst!.blocks.find((candidate) => candidate.name === 'skills')!;
    const places = placesOf(block.body);
    const properties = 'properties' in block.content ? block.content.properties : {};
    const y = properties['y'] as { metadata: { n: { items: unknown } } };
    return { items: y.metadata.n.items, places };
  }

  it.each([
    ['a map', '{ z: "0" }', ['entry', { k: 'value' }]],
    ['an `items` map', '{ items: { m: "0" } }', ['entry', { m: '0', k: 'value' }]],
  ])('are kept with the line of their statement on %s', async (_name, base, expected) => {
    const { items, places } = await resolve(base);

    expect(items).toEqual(expected);
    expect(places).toMatchObject({ entry: 'project.prs:4', value: 'project.prs:6' });
  });
});

describe('list entries next to fields of a text have the line of their statement', () => {
  const meta = '@meta { id: "p" syntax: "1.6.0" }\n';
  const statement = `@extend standards.c.n {
  - "entry"
  items: { k: "value" }
}
`;

  it.each([
    ['an `items` map', 'items: { q: "1" }', './b', {}],
    ['a field', 'z: "1"', './b', {}],
    ['a middle file', 'z: "1"', './mid', { 'mid.prs': `${meta}@inherit ./b\n` }],
  ])('over %s', async (_name, fields, parent, middle) => {
    const fs = new VirtualFileSystem({
      'project.prs': `${meta}@inherit ${parent}\n${statement}`,
      'b.prs': `${meta}@standards { c: { n: """T""" } }\n@extend standards.c.n { ${fields} }\n`,
      ...middle,
    });
    const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
    expect(errors).toEqual([]);

    const places = placesOf(canonicalAst!.blocks[0]!.body);

    expect(places).toMatchObject({ entry: 'project.prs:4', value: 'project.prs:5' });
  });
});

describe('an empty list or map written over an `items` map', () => {
  it.each([
    ['items: []', []],
    ['items: {}', { base: 'B' }],
    ['- "entry"\n  items: []', ['entry']],
    ['- "entry"\n  items: {}', ['entry', { base: 'B' }]],
  ])('resolves %j', async (body, expected) => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@standards {
  a: { items: { base: "B" } }
}
@extend standards.a {
  ${body}
}
`;
    const fs = new VirtualFileSystem({ 'project.prs': source });

    const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors).toEqual([]);
    const content = canonicalAst!.blocks[0]!.content;
    expect('properties' in content && content.properties['a']).toEqual({ items: expected });
  });
});
