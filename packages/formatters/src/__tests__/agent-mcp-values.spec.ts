import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { GitHubFormatter } from '../formatters/github.js';
import { extractMcpServers, serializeMcpServersToToml } from '../mcp-helpers.js';
import type { FormatOptions, FormatterOutput } from '../types.js';

const LOC = { file: 'project.prs', line: 3, column: 1 };
const URL = 'https://example.com/mcp';

interface Formatter {
  format(ast: Program, options?: FormatOptions): FormatterOutput;
}

function format(
  formatter: Formatter,
  mcpServers: Value,
  defined: Record<string, Value> = {}
): { files: Map<string, string>; agent: string; warnings: string[] } {
  const block = (name: string, properties: Record<string, Value>): Program['blocks'][number] => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  });
  const output = formatter.format(
    {
      type: 'Program',
      uses: [],
      extends: [],
      blocks: [
        block('mcpServers', defined),
        block('agents', { worker: { description: 'Works', content: 'Work.', mcpServers } }),
      ],
      loc: LOC,
    },
    { version: 'full' }
  );
  const files = new Map((output.additionalFiles ?? []).map((f) => [f.path, f.content]));
  const agent = [...files].find(([path]) => /agents\/worker\./.test(path))?.[1] ?? '';
  return { files, agent, warnings: (output.warnings ?? []).map((warning) => warning.message) };
}

describe('env values which are numbers or booleans', () => {
  const env = { PORT: 8080, FLAG: true, LIST: ['a'], NONE: null };
  const server = { command: ['run'], env };

  it('should be text in the files of claude', () => {
    const { agent, files } = format(
      new ClaudeFormatter(),
      { own: server },
      { top: { transport: 'stdio', ...server } }
    );

    expect(agent).toContain('PORT: "8080"');
    expect(agent).toContain('FLAG: "true"');
    expect(agent).not.toContain('LIST');
    expect(JSON.parse(files.get('.mcp.json')!).mcpServers.top.env).toEqual({
      PORT: '8080',
      FLAG: 'true',
    });
  });

  it('should be text in a codex agent file', () => {
    const { agent } = format(new CodexFormatter(), { own: server });

    expect(agent).toContain('PORT = "8080"');
    expect(agent).toContain('FLAG = "true"');
    expect(agent).not.toContain('LIST');
    expect(agent).not.toContain('NONE');
  });
});

describe('variable references in a github agent', () => {
  const warning = (what: string): string =>
    `Agent "worker": MCP server "s" ${what} reads a variable which target "github" does not pass on.`;
  const passed = (warnings: string[]): string[] => warnings.filter((m) => m.includes('pass on'));

  it('should be reported for headers', () => {
    const headers = {
      Authorization: 'Bearer ${TOKEN}',
      'X-Default': '${OTHER:-none}',
      'X-Passed': '${COPILOT_MCP_A}',
      'X-Secrets': '${{ secrets.COPILOT_MCP_A }}',
    };

    const { warnings } = format(new GitHubFormatter(), { s: { url: URL, headers } });

    expect(passed(warnings)).toEqual([
      warning('header "Authorization"'),
      warning('header "X-Default"'),
    ]);
  });

  it('should be reported for fixed env texts, and not for headers which are not written', () => {
    const server = {
      command: ['run'],
      env: { A: '${TOKEN}', B: 'x/${COPILOT_MCP_A}' },
      headers: { H: '${TOKEN}' },
    };

    const { warnings } = format(new GitHubFormatter(), { s: server });

    expect(passed(warnings)).toEqual([warning('env "A"')]);
  });
});

describe('the timeout of an inline server in claude', () => {
  const timeoutWarnings = (warnings: string[]): string[] =>
    warnings.filter((m) => m.includes('timeout'));

  it.each<[string, Record<string, number>, number]>([
    ['timeoutMs', { timeoutMs: 5000 }, 5000],
    ['timeout', { timeout: 1000 }, 1000],
    ['both, where timeoutMs wins', { timeoutMs: 3000, timeout: 9000 }, 3000],
  ])('should be written for %s', (_name, keys, expected) => {
    const { agent } = format(new ClaudeFormatter(), { s: { url: URL, ...keys } });

    expect(agent).toContain(`      timeout: ${expected}\n`);
  });

  it.each<Record<string, number>>([{ timeoutMs: 999 }, { timeout: 5 }])(
    'should be left out below 1000: %o',
    (keys) => {
      const { agent, warnings } = format(new ClaudeFormatter(), { s: { url: URL, ...keys } });

      expect(agent).not.toContain('timeout:');
      expect(timeoutWarnings(warnings)).toEqual([
        'Agent "worker": MCP server "s" field "timeoutMs" is below 1000, the shortest "timeout" of target "claude", and will be omitted.',
      ]);
    }
  );

  it('should still report a timeout which is no number', () => {
    const { warnings } = format(new ClaudeFormatter(), { s: { url: URL, timeout: 'soon' } });

    expect(timeoutWarnings(warnings)).toEqual([
      'Agent "worker": MCP server "s" field "timeout" is not supported by target "claude" and will be omitted.',
    ]);
  });
});

describe('the OpenHands file', () => {
  it('should keep the keys of a server in its own table', () => {
    const servers = extractMcpServers({
      content: {
        type: 'ObjectContent',
        properties: {
          s: { url: URL, headers: { A: '1' }, env: { B: '2' }, disabled: true, timeoutMs: 100 },
        },
      },
    });

    const lines = serializeMcpServersToToml(servers).split('\n');

    expect(lines.indexOf('disabled = true')).toBeLessThan(lines.indexOf('[mcp_servers.s.env]'));
    expect(lines.indexOf('timeout_ms = 100')).toBeLessThan(lines.indexOf('[mcp_servers.s.env]'));
  });
});
