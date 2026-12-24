import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { CodexFormatter } from '../formatters/codex.js';
import { GitHubFormatter } from '../formatters/github.js';
import type { FormatterOutput } from '../types.js';

const LOC = { file: 'project.prs', line: 3, column: 1 };

const SERVERS: Record<string, Value> = {
  api: {
    transport: 'http',
    url: 'https://example.com/mcp',
    headers: { Authorization: 'Bearer ${API_TOKEN}', 'X-Key': '$COPILOT_MCP_KEY' },
    enabledTools: ['search', 'read'],
    disabledTools: ['delete'],
    timeoutMs: 5000,
  },
  off: { transport: 'stdio', command: ['node'], disabled: true },
};

function program(mcpServers: Value): Program {
  const block = (name: string, properties: Record<string, Value>): Program['blocks'][number] => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  });
  return {
    type: 'Program',
    uses: [],
    extends: [],
    blocks: [
      block('mcpServers', SERVERS),
      block('agents', { worker: { description: 'Works', content: 'Work.', mcpServers } }),
    ],
    loc: LOC,
  };
}

function file(output: FormatterOutput, path: string): string {
  return output.additionalFiles?.find((f) => f.path === path)?.content ?? '';
}

function mcpWarnings(output: FormatterOutput): string[] {
  return (output.warnings ?? [])
    .map((warning) => warning.message)
    .filter((message) => message.includes('MCP server'));
}

describe('MCP servers of an agent', () => {
  describe('github', () => {
    const format = (names: Value): FormatterOutput =>
      new GitHubFormatter().format(program(names), { version: 'full' });

    it('should write headers and tools and leave a disabled server out', () => {
      const content = file(format(['api', 'off']), '.github/agents/worker.md');

      expect(content).toContain(
        [
          'mcp-servers:',
          '  api:',
          '    type: http',
          '    url: "https://example.com/mcp"',
          '    headers:',
          '      Authorization: "Bearer ${API_TOKEN}"',
          '      X-Key: "$COPILOT_MCP_KEY"',
          '    tools: [search, read]',
          '---',
        ].join('\n')
      );
    });

    it('should report the fields it drops', () => {
      const output = format(['api', 'off']);

      expect(mcpWarnings(output)).toEqual([
        'Agent "worker": MCP server "api" field "disabledTools" is not supported by target "github" and will be omitted.',
        'Agent "worker": MCP server "api" field "timeoutMs" is not supported by target "github" and will be omitted.',
        'Agent "worker": MCP server "off" is disabled and will be omitted, because target "github" cannot mark it as disabled.',
      ]);
    });

    it('should write no mcp-servers key when every server is disabled', () => {
      const content = file(format(['off']), '.github/agents/worker.md');

      expect(content).not.toContain('mcp-servers');
    });
  });

  describe('codex', () => {
    const format = (names: Value): FormatterOutput =>
      new CodexFormatter().format(program(names), { version: 'full' });

    it('should write the server fields under the Codex key names', () => {
      const content = file(format(['api', 'off']), '.codex/agents/worker.toml');

      expect(content).toContain(
        'http_headers = { Authorization = "Bearer ${API_TOKEN}", X-Key = "$COPILOT_MCP_KEY" }'
      );
      expect(content).toContain('enabled_tools = ["search", "read"]');
      expect(content).toContain('disabled_tools = ["delete"]');
      expect(content).toContain('enabled = false');
    });

    it('should report the timeout it drops', () => {
      const output = format(['api', 'off']);

      expect(mcpWarnings(output)).toEqual([
        'Agent "worker": MCP server "api" field "timeoutMs" is not supported by target "codex" and will be omitted.',
      ]);
    });

    it('should keep a hook warning when it writes no file of its own', () => {
      const hooks = { alert: { event: 'notification', command: ['notify'] } };
      const input = program([]);
      input.blocks = [
        {
          type: 'Block',
          name: 'hooks',
          content: { type: 'ObjectContent', properties: hooks, loc: LOC },
          loc: LOC,
        },
      ];

      const output = new CodexFormatter().format(input, { version: 'full' });

      expect(output.warnings?.map((warning) => warning.code)).toContain('PS4002');
    });

    it('should not report a top-level server for an inline config of the same name', () => {
      const output = format({ api: { url: 'https://other.example.com' } });

      expect(mcpWarnings(output)).toEqual([]);
    });
  });
});
