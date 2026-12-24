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
  it.each([
    ['  - "ITEM"', 'items: ITEM, base: BASE'],
    [
      '  - "A"\n  items: { own: "OWN" }\n}\n@extend standards {\n  z: "x"\n}\n@extend standards.a {\n  - "B"',
      'items: A, B, base: BASE, own: OWN',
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
    const project =
      '@meta { id: "p" syntax: "1.6.0" }\n@inherit ./base(v: "BASE")\n@extend standards.a {\n  - "ITEM"\n}';
    const base =
      '@meta { id: "b" syntax: "1.6.0" params: { v: string } }\n@standards {\n  a: { items: { base: "{{v}}" } }\n}\n@extend standards.a {\n  - "ENTRY"\n}';
    const result = await compile({ 'project.prs': project, 'base.prs': base }, 'project.prs');
    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('items: ENTRY, ITEM, base: BASE');
  });
});
