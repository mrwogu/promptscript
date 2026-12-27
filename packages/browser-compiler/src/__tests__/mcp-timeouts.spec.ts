import { describe, expect, it } from 'vitest';
import { compile } from '../index.js';

describe('a timeout which .mcp.json leaves out', () => {
  it('is reported once when claude and grok write the same file', async () => {
    const source = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@mcpServers { a: { transport: "stdio" command: ["run"] timeoutMs: 500 } }
`;

    const result = await compile(new Map([['project.prs', source]]), 'project.prs', {
      formatters: ['claude', 'grok'],
    });

    expect(result.errors).toEqual([]);
    expect(result.warnings.filter(({ message }) => message.includes('"timeoutMs"'))).toHaveLength(
      1
    );
  });
});
