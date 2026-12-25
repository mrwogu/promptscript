import { describe, expect, it } from 'vitest';
import type { StructuredMergePlan } from '@promptscript/core';
import { mergeMcpSettings } from '../mcp-settings-merge.js';

function plan(servers: Record<string, unknown>): StructuredMergePlan {
  return { format: 'json', owner: 'zed', operations: [{ path: 'mcp', value: servers }] };
}

const merge = (existing: string, servers: Record<string, unknown>): string =>
  mergeMcpSettings('kilo.json', existing, plan(servers));

describe('mergeMcpSettings', () => {
  it('should keep the other keys, servers and comments of the user', () => {
    const existing = `{
  // theme of the team
  "theme": "x",
  "mcp": {
    "mine": { "command": "m" }, /* keep */
  },
}
`;

    const result = merge(existing, { s: { command: 'x' } });

    expect(result).toContain('// theme of the team');
    expect(result).toContain('/* keep */');
    expect(result).toContain('"theme": "x"');
    expect(result).toContain('"mine"');
    expect(result).toContain('"s"');
  });

  it('should replace its own server and remove one which is off', () => {
    const existing = JSON.stringify({ mcp: { a: { command: 'old' }, b: { command: 'b' } } });

    const result = merge(existing, { a: { command: 'new' }, b: null, c: null });

    expect(JSON.parse(result)).toEqual({ mcp: { a: { command: 'new' } } });
  });

  it('should not change a file which holds the servers already', () => {
    const existing = '\uFEFF{"mcp":{"a":{"command":"x"}},"other":1}';

    expect(merge(existing, { a: { command: 'x' }, b: null })).toBe(existing);
  });

  it('should fill an empty file', () => {
    expect(JSON.parse(merge('\n', { a: { command: 'x' } }))).toEqual({
      mcp: { a: { command: 'x' } },
    });
  });

  it.each([
    ['{ "mcp": ', 'not valid JSON'],
    ['[]', 'does not hold a JSON object'],
    ['{ "mcp": [] }', '"mcp" is not an object'],
    ['{ "mcp": { "a": { /* why */ "command": "old" } } }', 'would remove a comment'],
  ])('should refuse %s', (existing, problem) => {
    expect(() => merge(existing, { a: { command: 'new' } })).toThrow(problem);
  });
});
