import { parse as parseToml } from 'smol-toml';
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

  it.each(['$TOK', 'Bearer $TOK', '--token=$TOK', '${TOK}'])(
    'should be reported for %s in an argument and the url',
    (text) => {
      const { warnings } = format(new GitHubFormatter(), {
        s: { command: ['run', text, text] },
        u: { url: text },
      });

      expect(passed(warnings)).toEqual([
        warning('an argument'),
        warning('the url').replace('"s"', '"u"'),
      ]);
    }
  );

  it('should not be reported for a "$" in a normal text or a passed name', () => {
    const env = {
      A: 'costs $5',
      B: 'pa$word',
      C: 'use $HOME here',
      D: '$COPILOT_MCP_A',
      E: '${{ secrets.COPILOT_MCP_A }}',
    };

    const { warnings } = format(new GitHubFormatter(), { s: { command: ['run'], env } });

    expect(passed(warnings)).toEqual([]);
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
        'Agent "worker": MCP server "s" field "timeoutMs" is below 1000, the shortest "timeout" of ".claude/agents", and will be omitted.',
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

    expect(lines).toContain('disabled = true');
    expect(lines).toContain('timeout_ms = 100');
    expect(lines.indexOf('disabled = true')).toBeLessThan(lines.indexOf('[mcp_servers.s.env]'));
    expect(lines.indexOf('timeout_ms = 100')).toBeLessThan(lines.indexOf('[mcp_servers.s.env]'));
  });
});

describe('null tool lists of a codex agent', () => {
  it('should be left out, while an empty list stays', () => {
    const { agent } = format(new CodexFormatter(), {
      s: { command: ['run'], enabledTools: null, tools: null, disabledTools: [] },
    });

    expect(agent).not.toContain('""');
    expect(agent).not.toContain('enabled_tools');
    expect(agent).toContain('disabled_tools = []');
  });
});

describe('a codex entry which changes a named server', () => {
  const defined = { s: { transport: 'http', url: URL } };
  const prefix = 'Agent "worker": MCP server "s"';

  it('should report an env which a url server cannot take', () => {
    const { agent, warnings } = format(
      new CodexFormatter(),
      { s: { env: { MODE: 'test' } } },
      defined
    );

    expect(agent).not.toContain('MODE');
    expect(warnings.filter((m) => m.startsWith(prefix))).toEqual([
      `${prefix} changes "env", which target "codex" does not apply from an agent file. The agent gets the MCP servers of the session.`,
      `${prefix} field "env" is not supported by target "codex" and will be omitted.`,
    ]);
  });

  it('should report headers which a command server cannot take', () => {
    const { warnings } = format(
      new CodexFormatter(),
      { s: { headers: { A: '1' }, env: { B: { fromEnv: 'B' } } } },
      { s: { transport: 'stdio', command: ['run'] } }
    );

    expect(warnings.join('\n')).toContain('field "headers" is not supported');
  });

  it('should say nothing for a plain name', () => {
    const { warnings } = format(new CodexFormatter(), ['s'], defined);

    expect(warnings).toEqual([]);
  });
});

describe('an allow list with numbers in a named entry', () => {
  it('should not stop the formatter, and allow no tool', () => {
    const { agent } = format(
      new ClaudeFormatter(),
      { s: { enabledTools: [1] } },
      { s: { transport: 'http', url: URL } }
    );

    expect(agent).toContain("disallowedTools: ['mcp__s']");
  });
});

describe('a denied claude server whose name starts another name', () => {
  const shared = (warnings: string[]): string[] =>
    warnings.filter((m) => m.includes('also denies'));

  it('should report the longer name', () => {
    const { warnings } = format(new ClaudeFormatter(), { reports: false, reports__v2: true });

    expect(shared(warnings)).toEqual([
      'Agent "worker": denying MCP server "reports" also denies "reports__v2", because the tool names of "reports__v2" start like those of "reports".',
    ]);
  });

  it('should say nothing for a single denied tool or the longer server', () => {
    const tool = format(new ClaudeFormatter(), {
      reports: { disabledTools: ['run'] },
      reports__v2: true,
    });
    const longer = format(new ClaudeFormatter(), { reports: true, reports__v2: false });

    expect(shared([...tool.warnings, ...longer.warnings])).toEqual([]);
  });
});

describe('a codex entry which adds to the headers and env of a named server', () => {
  it('should keep the other headers, and let the entry win', () => {
    const { agent } = format(
      new CodexFormatter(),
      { web: { headers: { 'X-K': '${X_K}', 'x-same': 'new' } } },
      {
        web: { transport: 'http', url: URL, headers: { Authorization: '${A}', 'X-Same': 'old' } },
      }
    );

    expect(agent).toContain('env_http_headers = { Authorization = "A", X-K = "X_K" }');
    expect(agent).toContain('http_headers = { x-same = "new" }');
    expect(agent).not.toContain('old');
  });

  it('should keep the other env values and variables', () => {
    const { agent } = format(
      new CodexFormatter(),
      { s: { env: { B: 'new', C: 'fixed' } } },
      {
        s: {
          transport: 'stdio',
          command: ['run'],
          env: { A: 'kept', B: 'old', C: { fromEnv: 'C' }, D: { fromEnv: 'D' } },
        },
      }
    );

    expect(agent).toContain('env = { A = "kept", B = "new", C = "fixed" }');
    expect(agent).toContain('env_vars = ["D"]');
  });

  it('should forward a variable which replaces a fixed value', () => {
    const { agent } = format(
      new CodexFormatter(),
      { s: { env: { B: '${B}' } } },
      { s: { transport: 'stdio', command: ['run'], env: { A: 'kept', B: 'old' } } }
    );

    expect(agent).toContain('env = { A = "kept" }');
    expect(agent).toContain('env_vars = ["B"]');
  });

  it('should still leave out an sse server', () => {
    const { agent } = format(
      new CodexFormatter(),
      { s: { headers: { 'X-K': 'v' } } },
      { s: { transport: 'sse', url: URL } }
    );

    expect(agent).not.toContain('mcp_servers');
  });
});

describe('references which a target does not expand', () => {
  it('should be reported for env of a codex agent', () => {
    // Codex gets A through env_vars, because the variable has the name of the key
    const env = { A: '${A}', B: '$B', C: 'pa$word', D: '${{ secrets.D }}' };

    const { agent, warnings } = format(new CodexFormatter(), { s: { command: ['run'], env } });

    expect(agent).toContain('env_vars = ["A"]');
    expect(warnings.filter((m) => m.includes('does not expand'))).toEqual(
      ['B', 'D'].map(
        (key) =>
          `Agent "worker": MCP server "s" env "${key}" has a variable reference which target "codex" does not expand. Codex sends it as text.`
      )
    );
  });

  it('should be reported for a secrets reference without the prefix on github', () => {
    const env = { A: '${{ secrets.TOKEN }}', B: '${{ vars.COPILOT_MCP_B }}' };

    const { warnings } = format(new GitHubFormatter(), { s: { command: ['run'], env } });

    expect(warnings.filter((m) => m.includes('pass on'))).toEqual([
      'Agent "worker": MCP server "s" env "A" reads a variable which target "github" does not pass on.',
    ]);
  });
});

describe('own timeouts of a codex agent', () => {
  const server = { command: ['run'], timeoutMs: 30_000 };

  it.each([
    [{ tool_timeout_sec: 5 }, { startup_timeout_sec: 30, tool_timeout_sec: 5 }],
    [{ startup_timeout_sec: 7 }, { startup_timeout_sec: 7, tool_timeout_sec: 30 }],
    [
      { startup_timeout_sec: 7, tool_timeout_sec: 5 },
      { startup_timeout_sec: 7, tool_timeout_sec: 5 },
    ],
  ])('should win over timeoutMs of the server for %j', (own, expected) => {
    const { agent, files } = format(new CodexFormatter(), { s: own }, { s: server });

    expect(parseToml(agent)).toMatchObject({ mcp_servers: { s: expected } });
    expect(parseToml(files.get('.codex/config.toml') ?? '')).toMatchObject({
      mcp_servers: { s: { startup_timeout_sec: 30, tool_timeout_sec: 30 } },
    });
  });
});
