import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { FormatterRegistry } from '../index.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const URL = 'https://example.com/mcp';
const OFF: Record<string, Value> = { enabled: false };

function program(top: Record<string, Value>, mcpServers: Value, tools?: string[]): Program {
  const block = (name: string, properties: Record<string, Value>): Program['blocks'][number] => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  });
  const worker = { description: 'Works', content: 'Work.', mcpServers };
  return {
    type: 'Program',
    uses: [],
    blocks: [
      block('mcpServers', { s: { url: URL, ...top }, s__t: { url: URL } }),
      block('agents', { worker: tools ? { ...worker, tools } : worker }),
    ],
    extends: [],
    loc: LOC,
  };
}

const codexAgent = (ast: Program): string => {
  const output = new CodexFormatter().format(ast, { version: 'full' });
  const file = output.additionalFiles?.find((f) => f.path === '.codex/agents/worker.toml');
  const content = file?.content ?? '';
  return content.slice(content.indexOf('[mcp_servers]'));
};

describe('a server which "enabled: false" turns off', () => {
  const table = `[mcp_servers]
[mcp_servers.s]
url = "${URL}"
enabled = false
`;

  it.each<[string, Program]>([
    ['at the top level', program(OFF, ['s'])],
    ['in the entry', program({}, { s: OFF })],
  ])('should have only Codex keys in the table when written %s', (_, ast) => {
    expect(codexAgent(ast).trimEnd()).toBe(table.trimEnd());
  });
});

describe('the files of every target', () => {
  it('should cover the registered targets', () => {
    expect(FormatterRegistry.list()).toContain('codex');
  });

  const programs = [
    program(OFF, ['s'], ['mcp__s__read']),
    program({ disabled: true }, { s: OFF, own: { url: URL, enabled: false } }),
  ];

  it.each(FormatterRegistry.list())('should have no internal key of ours for %s', (name) => {
    for (const ast of programs) {
      const output = FormatterRegistry.get(name)!.format(ast, { version: 'full' });
      const files = [output, ...(output.additionalFiles ?? [])];

      for (const { content } of files) {
        expect(content).not.toMatch(/disabledAs|envFrom|otherKeys|unknownTransport/);
      }
    }
  });
});

describe('the reason for a tool which an agent loses', () => {
  const warnings = (ast: Program): string[] =>
    (new ClaudeFormatter().format(ast, { version: 'full' }).warnings ?? []).map((w) => w.message);

  it('should name the pattern of the tools list which cannot be kept', () => {
    const ast = program({}, { s: { enabledTools: ['read', 'write'] } }, [
      'mcp__s__read',
      'mcp__s__wr*',
    ]);

    expect(warnings(ast)).toContain(
      'Agent "worker": MCP server "s" does not get "write", because the "tools" list of the agent has it only in the pattern "mcp__s__wr*", which cannot be kept.'
    );
  });

  it('should name only tools which read like a name', () => {
    const ast = program({}, { s: { enabledTools: ['q7w8e9r0t1y2', 'write', 'a1b2c3d4e5'] } }, [
      'Read',
    ]);

    expect(warnings(ast)).toContain(
      'Agent "worker": MCP server "s" does not get "write", 2 entries which are not shown, because the "tools" list of the agent does not allow it.'
    );
  });

  it('should not repeat a pattern which does not read like a name', () => {
    const ast = program({}, { s: { enabledTools: ['read', 'q7w8e9r0t1y2'] } }, [
      'mcp__s__read',
      'mcp__s__q7w8e9r0*',
    ]);

    expect(warnings(ast)).toContain(
      'Agent "worker": MCP server "s" does not get an entry which is not shown, because the "tools" list of the agent has it only in a pattern, which cannot be kept.'
    );
  });

  it('should not count a tool of a server with a longer name', () => {
    const ast = program(
      { enabledTools: ['read'] },
      ['s', 's__t'],
      ['mcp__s__read', 'mcp__s__t__x']
    );

    expect(warnings(ast).filter((message) => message.includes('server "s" does not'))).toEqual([]);
  });
});
