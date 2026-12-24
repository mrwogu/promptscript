import { describe, expect, it } from 'vitest';
import { compile } from '../index.js';

describe('dash entries next to a field called items', () => {
  it('stay in front of a map which @extend adds to', async () => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@standards {
  a: { items: { base: "BASE" } }
}
@extend standards.a {
  - "ITEM"
  items: { added: "ADDED" }
}`;

    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });

    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('items: ITEM, base: BASE, added: ADDED');
  });

  it('stay in a nested value which @extend adds to', async () => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@standards {
  a: { b: "1" }
}
@extend standards.a {
  - "ITEM"
  items: ["OWNI"]
}`;

    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });

    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('items: ITEM, OWNI');
  });

  it.each(['standards.z', 'standards.a.q'])('stay when @extend creates %s', async (path) => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@standards {
  a: { b: "1" }
}
@extend ${path} {
  - "ITEM"
  items: "OWNI"
}`;

    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });

    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('items: ITEM, OWNI');
  });
});
