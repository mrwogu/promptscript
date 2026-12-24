import { describe, expect, it } from 'vitest';
import { compile } from '../index.js';

describe('dash entries of an @extend whose path names a list', () => {
  it('are added to the list in the output', async () => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@standards { testing: ["Use Vitest"] }
@guards { ts: { applyTo: ["**/*.ts"] description: "TS" content: "Strict." } }
@extend standards.testing { - "Cover edge cases" }
@extend guards.ts.applyTo { - "**/*.tsx" }
`;

    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });

    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('- Use Vitest\n- Cover edge cases');
    expect(output).toContain('  - "**/*.ts"\n  - "**/*.tsx"');
  });

  it('are an object next to a field, which replaces the list', async () => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@standards { testing: ["Use Vitest"] }
@extend standards.testing {
  - "Cover edge cases"
  tool: "Vitest"
}
`;

    const result = await compile({ 'project.prs': source }, 'project.prs', {
      formatters: [{ name: 'claude', config: { version: 'full' } }],
    });

    expect(result.errors).toEqual([]);
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');
    expect(output).toContain('Cover edge cases');
    expect(output).not.toContain('Use Vitest');
  });
});
