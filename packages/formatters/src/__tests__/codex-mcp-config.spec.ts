import { describe, it, expect } from 'vitest';
import { isReferenceValue, type Program, type Value } from '@promptscript/core';
import { CodexFormatter } from '../formatters/codex.js';
import type { FormatOptions, FormatterOutput } from '../types.js';

const loc = { file: 'test.prs', line: 1, column: 1 };

function program(servers: Record<string, unknown>): Program {
  return {
    type: 'Program',
    blocks: [
      {
        type: 'Block',
        name: 'mcpServers',
        content: { type: 'ObjectContent', properties: servers as Record<string, Value>, loc },
        loc,
      },
    ],
    uses: [],
    extends: [],
    loc,
  };
}

function format(servers: Record<string, unknown>, options?: FormatOptions): FormatterOutput {
  return new CodexFormatter().format(program(servers), options);
}

function file(output: FormatterOutput, path: string): string | undefined {
  return output.additionalFiles?.find((f) => f.path === path)?.content;
}

const STDIO = { transport: 'stdio', command: ['npx', '-y', 'my-server'] };

describe('Codex MCP servers in .codex/config.toml', () => {
  it('should write a table for each server instead of .codex/mcp.json', () => {
    const output = format({ s: STDIO });

    expect(file(output, '.codex/mcp.json')).toBeUndefined();
    expect(file(output, '.codex/config.toml')).toBe(
      '[mcp_servers.s]\ncommand = "npx"\nargs = ["-y", "my-server"]\n'
    );
    expect(output.managedOutputDirectories).toContain('.codex');
  });

  it('should put the agent settings before the tables', () => {
    const output = format(
      { s: STDIO, 'my docs': { url: 'https://example.com/mcp' } },
      { targetConfig: { maxThreads: 4, agentsFile: 'AGENTS.md' } }
    );

    expect(file(output, '.codex/config.toml')).toBe(
      'max_threads = 4\nagents_file = "AGENTS.md"\n\n' +
        '[mcp_servers.s]\ncommand = "npx"\nargs = ["-y", "my-server"]\n\n' +
        '[mcp_servers."my docs"]\nurl = "https://example.com/mcp"\n'
    );
  });

  it('should spell the keys as Codex reads them', () => {
    const output = format({
      local: {
        ...STDIO,
        env: { LEVEL: 'debug', TOKEN: { fromEnv: 'TOKEN' } },
        enabledTools: ['a'],
        disabledTools: ['b'],
        disabled: true,
        timeoutMs: 1500,
      },
      remote: {
        url: 'https://example.com/mcp',
        headers: { Authorization: 'Bearer ${KEY}', 'X-Team': '${TEAM}', 'X-A': 'a' },
      },
    });

    const config = file(output, '.codex/config.toml');
    expect(config).toContain(
      'env = { LEVEL = "debug" }\nenv_vars = ["TOKEN"]\n' +
        'enabled_tools = ["a"]\ndisabled_tools = ["b"]\nenabled = false\n' +
        'startup_timeout_sec = 1.5\ntool_timeout_sec = 1.5\n'
    );
    expect(config).toContain(
      'url = "https://example.com/mcp"\nhttp_headers = { X-A = "a" }\n' +
        'env_http_headers = { X-Team = "TEAM" }\nbearer_token_env_var = "KEY"\n'
    );
    expect(output.warnings).toBeUndefined();
  });

  it('should write the cwd of a stdio server, also for an agent which names it', () => {
    const ast = program({ s: { ...STDIO, cwd: 'tools' } });
    ast.blocks.push({
      type: 'Block',
      name: 'agents',
      content: {
        type: 'ObjectContent',
        properties: { a: { description: 'd', content: 'c', mcpServers: ['s'] } },
        loc,
      },
      loc,
    });

    const output = new CodexFormatter().format(ast, { version: 'full' });

    const table = '[mcp_servers.s]\ncommand = "npx"\nargs = ["-y", "my-server"]\ncwd = "tools"\n';
    expect(file(output, '.codex/config.toml')).toBe(table);
    expect(file(output, '.codex/agents/a.toml')).toContain(table.trimEnd());
  });

  it('should leave cwd out of a remote server, which has no process', () => {
    const output = format({ r: { url: 'https://example.com/mcp', cwd: 'tools' } });

    expect(file(output, '.codex/config.toml')).toBe(
      '[mcp_servers.r]\nurl = "https://example.com/mcp"\n'
    );
  });

  it('should warn about the values which Codex cannot hold', () => {
    const output = format({
      local: { ...STDIO, headers: { A: 'b' }, env: { TOKEN: { fromEnv: 'OTHER' } } },
      remote: { url: 'https://example.com/mcp', env: { A: 'b' }, headers: { 'X-K': 'k-${K}' } },
    });

    expect(output.warnings?.map((w) => `${w.code} ${w.message}`)).toEqual([
      'PS4002 MCP server "local" field "headers" is not supported by target "codex" and will be omitted.',
      'PS4002 MCP server "local" env "TOKEN" reads another variable, which target "codex" cannot express. It will be omitted.',
      'PS4002 MCP server "remote" field "env" is not supported by target "codex" and will be omitted.',
      'PS4002 MCP server "remote" header "X-K" has a variable reference which target "codex" does not expand. Codex sends it as text.',
    ]);
  });

  it.each([
    { disabled: true },
    { enabledTools: [] },
    { disabledTools: ['*'] },
    { enabledTools: ['a', 'b'], disabledTools: ['b', 'a'] },
  ])('should disable a server without a tool left by %j', (limits) => {
    const output = format({ s: { ...STDIO, ...limits } });

    expect(file(output, '.codex/config.toml')).toContain('\nenabled = false\n');
    expect(output.warnings).toBeUndefined();
  });

  it('should disable a server with a pattern in disabledTools and say so', () => {
    const output = format({ s: { ...STDIO, disabledTools: ['get_*'] } });

    expect(file(output, '.codex/config.toml')).toContain('enabled = false');
    expect(output.warnings?.map((w) => w.message)).toEqual([
      'MCP server "s" has a pattern in "disabledTools", which target "codex" is not known to support. The server is disabled.',
    ]);
  });

  it('should forward a variable which env names by its own key', () => {
    const output = format({ s: { ...STDIO, env: { TOKEN: '${TOKEN}' } } });

    expect(file(output, '.codex/config.toml')).toContain('env_vars = ["TOKEN"]\n');
    expect(output.warnings).toBeUndefined();
  });

  it('should warn about a variable reference which Codex sends as text', () => {
    const output = format({
      s: {
        transport: 'stdio',
        command: ['run', '--key=${KEY}', 'echo $HOME'],
        env: { A: 'x-${A}' },
      },
    });

    expect(output.warnings?.map((w) => `${w.code} ${w.message} ${w.suggestion}`)).toEqual([
      'PS4002 MCP server "s" env "A" has a variable reference which target "codex" does not expand. Codex sends it as text. Use { fromEnv: "NAME" } with the name of the env key.',
      'PS4002 MCP server "s" command has a variable reference which target "codex" does not expand. Codex sends it as text. Pass the variable with { fromEnv: "NAME" } in env and let the server read it.',
    ]);
  });

  it('should warn about a variable reference in a url', () => {
    const output = format({ s: { url: 'https://example.com/${KEY}/mcp' } });

    expect(output.warnings?.[0]?.suggestion).toContain('"${NAME}" as the whole value');
    expect(output.warnings?.map((w) => `${w.code} ${w.message}`)).toEqual([
      'PS4002 MCP server "s" url has a variable reference which target "codex" does not expand. Codex sends it as text.',
    ]);
  });

  it.each(['${{ secrets.KEY }}', '${{vars.KEY}}'])('should warn about %s as text', (reference) => {
    const output = format({
      local: { transport: 'stdio', command: ['run', reference] },
      remote: { url: `https://example.com/${reference}/mcp` },
      plain: { transport: 'stdio', command: ['run', 'a {{ KEY }}', '$', '${}', 'a{b}'] },
    });

    expect(output.warnings?.map((w) => w.message)).toEqual([
      'MCP server "local" command has a variable reference which target "codex" does not expand. Codex sends it as text.',
      'MCP server "remote" url has a variable reference which target "codex" does not expand. Codex sends it as text.',
    ]);
  });

  it.each([
    '${OTHER}',
    '${env:OTHER}',
    '$OTHER',
    'Bearer $OTHER',
    'Bearer ${OTHER}',
    '{{ other }}',
    'Token {{ other }}',
    '${{ secrets.OTHER }}',
  ])('should warn about %s, which the validator takes for a reference', (value) => {
    const output = format({
      s: { ...STDIO, env: { KEY: value, SAME: '${SAME}', TEXT: 'costs $5' } },
      args: { transport: 'stdio', command: ['run', value] },
    });

    expect(isReferenceValue(value)).toBe(true);
    expect(output.warnings?.map((w) => `${w.code} ${w.message}`)).toEqual([
      'PS4002 MCP server "s" env "KEY" has a variable reference which target "codex" does not expand. Codex sends it as text.',
      'PS4002 MCP server "args" command has a variable reference which target "codex" does not expand. Codex sends it as text.',
    ]);
  });

  it('should warn about a {{ name }} reference in a header', () => {
    const output = format({
      s: { url: 'https://example.com/mcp', headers: { 'X-Key': '{{ key }}', 'X-B': 'text' } },
    });

    expect(output.warnings?.map((w) => w.message)).toEqual([
      'MCP server "s" header "X-Key" has a variable reference which target "codex" does not expand. Codex sends it as text.',
    ]);
  });

  describe('a server with a url and a command', () => {
    const URL = 'https://example.com/mcp';
    const BOTH = { url: URL, command: ['node', 'fallback.js'], headers: { A: 'b' } };

    function agentFile(entry: Record<string, unknown>): string {
      const ast = program({});
      ast.blocks = [
        {
          type: 'Block',
          name: 'agents',
          content: {
            type: 'ObjectContent',
            properties: {
              a: { description: 'd', content: 'c', mcpServers: { s: entry } } as unknown as Value,
            },
            loc,
          },
          loc,
        },
      ];
      const output = new CodexFormatter().format(ast, { version: 'full' });
      return file(output, '.codex/agents/a.toml') ?? '';
    }

    const REMOTE = `[mcp_servers.s]\nurl = "${URL}"\nhttp_headers = { A = "b" }`;
    const LOCAL = '[mcp_servers.s]\ncommand = "node"\nargs = ["fallback.js"]';

    it('should be written as the http server which it declares', () => {
      const output = format({ s: { ...BOTH, transport: 'http' } });

      expect(file(output, '.codex/config.toml')).toBe(`${REMOTE}\n`);
      expect(output.warnings).toBeUndefined();
    });

    it.each([{ transport: 'http' }, { type: 'http' }, { type: 'streamable-http' }])(
      'should be written as http into an agent file for %j',
      (declared) => {
        const content = agentFile({ ...BOTH, ...declared, cwd: 'tools' });

        expect(content.trimEnd().endsWith(REMOTE)).toBe(true);
      }
    );

    it.each([{}, { transport: 'stdio' }])('should stay a command server for %j', (declared) => {
      const output = format({ s: { ...BOTH, ...declared } });

      expect(file(output, '.codex/config.toml')).toBe(`${LOCAL}\n`);
      expect(agentFile({ ...BOTH, ...declared })).toContain(LOCAL);
    });
  });

  it('should leave sse servers out of agent files too', () => {
    const ast = program({ q: { transport: 'sse', url: 'https://example.com/sse' }, s: STDIO });
    const agent = (mcpServers: unknown): Value =>
      ({ description: 'd', content: 'c', mcpServers }) as Value;
    ast.blocks.push({
      type: 'Block',
      name: 'agents',
      content: {
        type: 'ObjectContent',
        properties: {
          named: agent(['q', 's']),
          inline: agent({ own: { type: 'sse', url: 'https://example.com/own' } }),
        },
        loc,
      },
      loc,
    });

    const output = new CodexFormatter().format(ast);

    expect(file(output, '.codex/agents/named.toml')).toContain('[mcp_servers.s]');
    expect(file(output, '.codex/agents/named.toml')).not.toContain('[mcp_servers.q]');
    expect(file(output, '.codex/agents/inline.toml')).not.toContain('mcp_servers');
    const sse = output.warnings?.filter((w) => w.message.includes('"sse"')).map((w) => w.message);
    expect(sse).toEqual([
      'MCP server "q" uses transport "sse", which target "codex" does not support, and will be omitted.',
      'Agent "named": MCP server "q" uses transport "sse", which target "codex" does not support, and will be omitted.',
      'Agent "inline": MCP server "own" uses transport "sse", which target "codex" does not support, and will be omitted.',
    ]);
  });

  it.each([
    ['sse', { type: 'http', url: 'https://example.com/own' }, true],
    ['sse', true, false],
    ['http', { type: 'sse', url: 'https://example.com/own' }, false],
    ['http', true, true],
  ])(
    'should judge an agent entry of a %s server by its own transport: %j',
    (defined, own, written) => {
      const ast = program({ q: { transport: defined, url: 'https://example.com/q' } });
      ast.blocks.push({
        type: 'Block',
        name: 'agents',
        content: {
          type: 'ObjectContent',
          properties: { a: { description: 'd', content: 'c', mcpServers: { q: own } } as Value },
          loc,
        },
        loc,
      });

      const output = new CodexFormatter().format(ast);

      expect(file(output, '.codex/agents/a.toml')?.includes('[mcp_servers.q]')).toBe(written);
      const warned = output.warnings?.some(
        (w) => w.message.startsWith('Agent "a"') && w.message.includes('transport "sse"')
      );
      expect(warned ?? false).toBe(!written);
    }
  );

  it('should leave out an sse server, which Codex cannot connect to', () => {
    const output = format({
      old: { transport: 'sse', url: 'https://example.com/sse', headers: { A: '$B' } },
      s: STDIO,
    });

    expect(file(output, '.codex/config.toml')).not.toContain('old');
    expect(output.warnings?.map((w) => w.message)).toEqual([
      'MCP server "old" uses transport "sse", which target "codex" does not support, and will be omitted.',
    ]);
  });

  it('should leave out a server without a command or url', () => {
    const output = format({ broken: { transport: 'stdio' } });

    expect(file(output, '.codex/config.toml')).toBeUndefined();
    expect(output.warnings?.map((w) => w.message)).toEqual([
      'MCP server "broken" has no command or url and will be omitted.',
    ]);
  });

  it('should retire the .codex/mcp.json of an earlier release', () => {
    const output = format({ s: STDIO });

    expect(output.retiredOutputFiles).toEqual([
      {
        path: '.codex/mcp.json',
        content:
          JSON.stringify(
            {
              mcpServers: { s: { type: 'stdio', command: 'npx', args: ['-y', 'my-server'] } },
            },
            null,
            2
          ) + '\n',
      },
    ]);
    expect(format({}).retiredOutputFiles).toBeUndefined();
  });
});
