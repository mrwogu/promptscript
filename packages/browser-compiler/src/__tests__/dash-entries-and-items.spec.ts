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
    ['  - "ITEM"', 'items: ITEM, base: BASE'],
    [
      '  - "A"\n  - "A"\n  items: { own: "OWN" }\n}\n@extend standards {\n  a: { items: ["x"] }\n}\n@extend standards.a {\n  - "B"\n  items: { base: "NEW" }',
      'items: A, x, B, base: NEW, own: OWN',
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
