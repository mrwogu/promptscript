import { describe, expect, it } from 'vitest';
import type { StructuredMergePlan } from '@promptscript/core';
import { mergeMcpSettings } from '../mcp-settings-merge.js';

function plan(servers: Record<string, unknown>): StructuredMergePlan {
  return { format: 'json', owner: 'zed', operations: [{ path: 'mcp', value: servers }] };
}

const notes: string[] = [];

const merge = (existing: string, servers: Record<string, unknown>): string => {
  notes.length = 0;
  return mergeMcpSettings('kilo.json', existing, plan(servers), (note) => notes.push(note));
};

const read = (content: string): unknown => JSON.parse(content) as unknown;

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

    const result = merge(existing, { s: { write: { command: 'x' } } });

    expect(result).toContain('// theme of the team');
    expect(result).toContain('/* keep */');
    expect(result).toContain('"theme": "x"');
    expect(result).toContain('"mine"');
    expect(result).toContain('"s"');
    expect(notes).toEqual([]);
  });

  it('should set only its own keys of a server and merge env and headers', () => {
    const existing = JSON.stringify({
      mcp: {
        a: {
          command: 'new',
          args: [],
          env: { TOKEN: 'dummy', A: '1' },
          headers: { Authorization: 'Bearer dummy' },
          trust: true,
        },
      },
    });

    const result = merge(existing, { a: { write: { command: 'new', env: { A: '2' } } } });

    expect(read(result)).toEqual({
      mcp: {
        a: {
          command: 'new',
          args: [],
          env: { TOKEN: 'dummy', A: '2' },
          headers: { Authorization: 'Bearer dummy' },
          trust: true,
        },
      },
    });
    expect(notes).toEqual(['Changed MCP server "a" in kilo.json: env.A.']);
    expect(notes.join()).not.toContain('dummy');
  });

  it('should set a new command when the entry has no names of its own', () => {
    const existing = '{"mcp":{"a":{"command":"old","args":["-v"],"env":{"A":"1"},"note":"mine"}}}';

    const result = merge(existing, { a: { write: { command: 'new', env: { A: '1' } } } });

    expect(read(result)).toEqual({
      mcp: { a: { command: 'new', args: [], env: { A: '1' }, note: 'mine' } },
    });
    expect(notes).toEqual(['Changed MCP server "a" in kilo.json: command, args.']);
  });

  it.each([
    [{ url: 'https://a.example', headers: { Authorization: 'x' } }, { url: 'https://b.example' }],
    [{ url: 'https://a.example?k=1', headers: { H: 'x' } }, { url: 'https://a.example?k=2' }],
    [{ url: 'https://a.example', oauth: { clientSecret: 'x' } }, { url: 'https://b.example' }],
    [{ command: 'old', env: { TOKEN: 'x' } }, { command: 'new' }],
    [
      { command: 'npx', args: ['a'], env: { TOKEN: 'x' } },
      { command: 'npx', args: ['b'] },
    ],
    [{ command: ['old'], environment: { TOKEN: 'x' } }, { command: ['new'] }],
  ])('should not move the entry %j', (own, write) => {
    const existing = JSON.stringify({ mcp: { a: own } });

    expect(() => merge(existing, { a: { write } })).toThrow(/server "a" would get another/);
  });

  it.each([
    { trust: true },
    { alwaysAllow: ['read'] },
    { autoApprove: ['read'] },
    { autoAllow: true },
    { allowedTools: ['read'] },
    { allowed_tools: ['read'] },
  ])('should not move an entry with own approval settings %j', (approval) => {
    const existing = JSON.stringify({ mcp: { a: { command: 'old', ...approval } } });

    expect(() => merge(existing, { a: { write: { command: 'new' } } })).toThrow(
      `keep "${Object.keys(approval).join()}"`
    );
  });

  it.each([{ trust: false }, { alwaysAllow: [] }, { autoApprove: null }])(
    'should move an entry whose approval settings set nothing %j',
    (approval) => {
      const existing = JSON.stringify({ mcp: { a: { command: 'old', ...approval } } });

      const result = merge(existing, { a: { write: { command: 'new' } } });

      expect(read(result)).toEqual({ mcp: { a: { command: 'new', ...approval } } });
    }
  );

  it('should remove a server which is off only while its entry is the written one', () => {
    const existing = JSON.stringify({
      mcp: { a: { command: 'x' }, b: { command: 'x', env: { TOKEN: 'dummy' } } },
    });

    const result = merge(existing, {
      a: { remove: { command: 'x' } },
      b: { remove: { command: 'x' } },
      c: { remove: null },
    });

    expect(read(result)).toEqual({ mcp: { b: { command: 'x', env: { TOKEN: 'dummy' } } } });
    expect(notes).toEqual([
      'Removed MCP server "a" in kilo.json.',
      expect.stringContaining('MCP server "b" in kilo.json is off or cannot be written'),
    ]);
  });

  it('should say that a server which the file turns off stays off', () => {
    const existing = '{"mcp":{"a":{"command":"x","enabled":false}}}';

    expect(merge(existing, { a: { write: { command: 'x' } } })).toBe(existing);
    expect(notes).toEqual([expect.stringContaining('stays off')]);
  });

  it('should not change a file which holds the servers already', () => {
    const existing = '\uFEFF{"mcp":{"a":{"command":"x","trust":true}},"other":1}';

    expect(merge(existing, { a: { write: { command: 'x' } }, b: { remove: null } })).toBe(existing);
  });

  it('should indent with the tabs of the file', () => {
    const result = merge('{\n\t"mcp": {}\n}\n', { a: { write: { command: 'x' } } });

    expect(result).toContain('\n\t\t"a": {\n\t\t\t"command": "x"');
  });

  it('should fill an empty file', () => {
    expect(read(merge('\n', { a: { write: { command: 'x' } } }))).toEqual({
      mcp: { a: { command: 'x' } },
    });
  });

  it.each([
    ['{ "mcp": ', 'not valid JSON'],
    ['[]', 'does not hold a JSON object'],
    ['{ "mcp": [] }', '"mcp" is not an object'],
    ['{ "mcp": { "a": 1 } }', 'server "a" is not an object'],
    ['{ "mcp": {}, "mcp": {} }', 'has "mcp" twice'],
    ['{ "mcp": { "a": {}, "a": {} } }', 'has "a" twice'],
    ['{ "mcp": { "a": { "env": { "A": "1", "A": "2" } } } }', 'has "A" twice'],
    ['{ "mcp": { "a": { "url": "https://e.example" } } }', 'server "a" has "url" there'],
    ['{ "mcp": { "a": { "command": [/* why */ "old"] } } }', 'would remove a comment'],
  ])('should refuse %s', (existing, problem) => {
    expect(() => merge(existing, { a: { write: { command: ['new'] } } })).toThrow(problem);
  });
});
