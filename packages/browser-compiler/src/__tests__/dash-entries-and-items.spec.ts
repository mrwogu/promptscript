import { describe, expect, it } from 'vitest';
import { compile } from '../index.js';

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

  it('keeps the map of an inherited items field below a dash entry', async () => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@standards {
  a: { items: { base: "BASE" } }
}
@extend standards.a {
  - "ITEM"
}`;

    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });

    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('items: ITEM, base: BASE');
  });
});
