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
  off: { transport: 'stdio', command: ['node'], disabled: true, timeoutMs: 100 },
  local: { transport: 'stdio', command: ['node'], headers: { 'X-Key': 'k' } },
  token: {
    transport: 'http',
    url: 'https://example.com/mcp',
    headers: { authorization: 'Bearer ${API_TOKEN}' },
  },
  fixed: { transport: 'http', url: 'https://example.com/mcp', headers: { 'X-Fixed': 'k' } },
  refs: {
    transport: 'http',
    url: 'https://example.com/mcp',
    headers: {
      Authorization: 'Bearer ${API_TOKEN}',
      'X-Key': '${API_KEY}',
      'X-Default': '${API_KEY:-none}',
      'X-Plain': '$API_KEY',
      'X-Fixed': 'cost $5',
    },
    timeoutMs: 1500,
  },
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
  return (
    (output.warnings ?? [])
      .map((warning) => warning.message)
      // What the file of @mcpServers loses is tested in codex-mcp-config.spec.ts
      .filter((message) => message.startsWith('Agent ') && message.includes('MCP server'))
  );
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
        'Agent "worker": MCP server "api" field "timeoutMs" is not supported by target "github" and will be omitted.',
        'Agent "worker": MCP server "api" header "Authorization" reads a variable which target "github" does not pass on.',
        'Agent "worker": MCP server "off" is disabled and will be omitted, because target "github" cannot mark it as disabled. The agent can still get the server from other MCP settings.',
      ]);
    });

    it('should report headers of a stdio server', () => {
      const output = format(['local']);

      expect(mcpWarnings(output)).toEqual([
        'Agent "worker": MCP server "local" field "headers" is not supported by target "github" and will be omitted.',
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

      expect(content).toContain('bearer_token_env_var = "API_TOKEN"');
      expect(content).toContain('http_headers = { X-Key = "$COPILOT_MCP_KEY" }');
      expect(content).toContain('enabled_tools = ["search", "read"]');
      expect(content).toContain('disabled_tools = ["delete"]');
      expect(content).toContain('startup_timeout_sec = 5\ntool_timeout_sec = 5');
      expect(content).toContain('enabled = false\nstartup_timeout_sec = 0.1');
    });

    it('should name the variables of header references and keep other text', () => {
      const content = file(format(['refs']), '.codex/agents/worker.toml');

      expect(content).toContain(
        'http_headers = { X-Default = "${API_KEY:-none}", X-Plain = "$API_KEY", X-Fixed = "cost $5" }'
      );
      expect(content).toContain('env_http_headers = { X-Key = "API_KEY" }');
      expect(content).toContain('bearer_token_env_var = "API_TOKEN"');
      expect(content).toContain('tool_timeout_sec = 1.5');
    });

    it('should report a reference which Codex sends as text', () => {
      const output = format(['refs']);

      expect(mcpWarnings(output)).toEqual([
        'Agent "worker": MCP server "refs" header "X-Default" has a variable reference which target "codex" does not expand. Codex sends it as text.',
        'Agent "worker": MCP server "refs" header "X-Plain" has a variable reference which target "codex" does not expand. Codex sends it as text.',
      ]);
    });

    it('should write no headers for a stdio server and report them', () => {
      const output = format(['local']);

      expect(file(output, '.codex/agents/worker.toml')).not.toContain('headers');
      expect(mcpWarnings(output)).toEqual([
        'Agent "worker": MCP server "local" field "headers" is not supported by target "codex" and will be omitted.',
      ]);
    });

    it('should write only the header keys a server needs', () => {
      const token = file(format(['token']), '.codex/agents/worker.toml');
      const fixed = file(format(['fixed']), '.codex/agents/worker.toml');

      expect(token).toContain('bearer_token_env_var = "API_TOKEN"');
      expect(token).not.toContain('_headers');
      expect(fixed).toContain('http_headers = { X-Fixed = "k" }');
      expect(fixed).not.toContain('env_http_headers');
      expect(fixed).not.toContain('bearer_token_env_var');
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

      expect(mcpWarnings(output)).toEqual([
        'Agent "worker": MCP server "api" has its own config, which target "codex" does not apply from an agent file. The agent gets the MCP servers of the session.',
      ]);
    });
  });
});
