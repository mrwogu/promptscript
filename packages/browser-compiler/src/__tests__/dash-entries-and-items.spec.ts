import { describe, expect, it } from 'vitest';
import type { ValueNode } from '@promptscript/core';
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

    const places: Record<string, string> = {};
    const collect = (node: ValueNode): void => {
      if (node.type === 'ObjectValueNode') node.fields.forEach((field) => collect(field.value));
      else if (node.type === 'ArrayValueNode') node.elements.forEach((item) => collect(item.value));
      else if (node.type === 'ScalarValueNode') {
        places[String(node.value)] = `${node.loc.file}:${node.loc.line}`;
      }
    };
    const block = canonicalAst!.blocks.find((candidate) => candidate.name === 'skills')!;
    for (const entry of block.body.entries) {
      if (entry.type === 'FieldEntry') collect(entry.value);
    }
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
