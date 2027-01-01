import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { appendAgentCapabilityWarnings } from '../agent-capability-warnings.js';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { CursorFormatter } from '../formatters/cursor.js';
import { FactoryFormatter } from '../formatters/factory.js';
import { GitHubFormatter } from '../formatters/github.js';
import { WindsurfFormatter } from '../formatters/windsurf.js';
import {
  definedMcpServers,
  extractMcpServers,
  narrowServer,
  parseAgentMcpEntries,
  serializeMcpServersToToml,
} from '../mcp-helpers.js';
import { appendResourceCapabilityWarnings } from '../resource-capability-warnings.js';
import type { FormatOptions, FormatterOutput } from '../types.js';

const LOC = { file: 'project.prs', line: 3, column: 1 };
const URL = 'https://example.com/mcp';

const SERVERS: Record<string, Value> = {
  api: { transport: 'http', url: URL, enabledTools: ['read', 'write'] },
  open: { transport: 'http', url: URL },
  env: {
    transport: 'stdio',
    command: ['node', 's.js'],
    env: { TOKEN: { fromEnv: 'TOKEN' }, OTHER: { fromEnv: 'COPILOT_MCP_X' }, LEVEL: 'info' },
    timeoutMs: -1,
  },
};

interface Formatter {
  readonly name: string;
  format(ast: Program, options?: FormatOptions): FormatterOutput;
}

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

function format(formatter: Formatter, mcpServers: Value): { agent: string; warnings: string[] } {
  const ast = program(mcpServers);
  const output = formatter.format(ast, { version: 'full' });
  const agent = output.additionalFiles?.find((f) => /(?:agents|droids)\/worker\./.test(f.path));
  const warnings = (output.warnings ?? [])
    .map((warning) => warning.message)
    // What the file of @mcpServers loses is tested in codex-mcp-config.spec.ts
    .filter((message) => message.startsWith('Agent ') && message.includes('MCP server "'));
  return { agent: agent?.content ?? '', warnings };
}

describe('an agent entry which limits a top-level server', () => {
  const limits = { api: { tools: ['read', 'delete'] }, open: { disabled: true } };

  it('should narrow the tools and leave the disabled server out of github', () => {
    const { agent } = format(new GitHubFormatter(), limits);

    expect(agent).toContain('    tools: [read]\n');
    expect(agent).not.toContain('open:');
  });

  it('should write the limits for codex', () => {
    const { agent } = format(new CodexFormatter(), limits);

    expect(agent).toContain('enabled_tools = ["read"]');
    expect(agent).toContain('enabled = false');
  });

  it('should deny them in claude, which only adds servers to the inherited ones', () => {
    const { agent, warnings } = format(new ClaudeFormatter(), { ...limits, env: true });

    expect(agent).toContain("disallowedTools: ['mcp__api', 'mcp__open']\n");
    expect(agent).toContain("mcpServers: ['env']\n");
    expect(warnings).toEqual([
      'Agent "worker": MCP server "api" is limited with "enabledTools", which target "claude" can keep only with a "tools" list without patterns which match the server. The agent gets no tool of this server.',
    ]);
  });

  it('should say that cursor keeps every tool and still list the names', () => {
    const { agent, warnings } = format(new CursorFormatter(), limits);

    expect(agent).toContain('mcpServers: ["api", "open"]');
    expect(warnings).toEqual([
      'Agent "worker": MCP server "api" is limited with "enabledTools" in the entry and in @mcpServers, but target "cursor" cannot limit MCP tools per subagent. The agent gets every MCP tool of the session.',
      'Agent "worker": MCP server "open" is limited with "disabled", but target "cursor" cannot limit MCP tools per subagent. The agent gets every MCP tool of the session.',
    ]);
  });

  it('should exclude every server of a factory droid rather than list none', () => {
    const { agent } = format(new FactoryFormatter(), limits);

    expect(agent).toContain('mcpServers: []');
  });

  it('should treat false as a disabled server', () => {
    const { agent, warnings } = format(new GitHubFormatter(), { open: false });

    expect(agent).not.toContain('mcp-servers');
    expect(warnings).toHaveLength(1);
  });

  it('should take disabled tools from the allowlist of github', () => {
    const { agent } = format(new GitHubFormatter(), { api: { disabledTools: ['write'] } });

    expect(agent).toContain('    tools: [read]\n');
  });

  it('should leave out a github server whose disabled tools have no allowlist', () => {
    const { agent, warnings } = format(new GitHubFormatter(), {
      open: { disabledTools: ['write'] },
    });

    expect(agent).not.toContain('mcp-servers');
    expect(warnings).toEqual([
      'Agent "worker": MCP server "open" is left out, because target "github" cannot limit it with "disabledTools". The agent can still get the server from other MCP settings.',
    ]);
  });
});

describe('an inline server of an agent', () => {
  const unknownResult: Record<string, string> = {
    claude: 'will be omitted. The agent gets no tool of a server with this name.',
    cursor: 'its config is ignored. The agent gets every MCP tool.',
    codex: 'will be omitted. The agent gets the MCP servers of the session.',
  };

  it.each([
    new GitHubFormatter(),
    new ClaudeFormatter(),
    new CodexFormatter(),
    new CursorFormatter(),
    new FactoryFormatter(),
  ])('should be left out of $name with an unknown transport', (formatter) => {
    const { agent, warnings } = format(formatter, {
      bad: { type: 'ws\n    x: 1', url: URL },
    });

    // Claude denies the name, and Cursor lists it as before
    if (formatter.name === 'claude') expect(agent).toContain("disallowedTools: ['mcp__bad']");
    else if (formatter.name !== 'cursor') expect(agent).not.toContain('bad');
    expect(warnings).toEqual([
      `Agent "worker": MCP server "bad" has an unknown transport and ${unknownResult[formatter.name] ?? 'will be omitted.'}`,
    ]);
  });

  it('should take the transport names of other tools', () => {
    const { agent } = format(new GitHubFormatter(), {
      a: { type: 'streamable-http', url: URL },
      b: { type: 'local', command: 'run', args: ['-v'] },
    });

    expect(agent).toContain('type: http');
    expect(agent).toContain('type: local\n    command: run\n    args:\n      - -v\n');
    expect(agent).toContain('tools: ["*"]');
  });

  it('should be written for claude', () => {
    const { agent } = format(new ClaudeFormatter(), {
      a: { command: ['run'], env: { TOKEN: { fromEnv: 'T' } }, tools: ['*'] },
      open: true,
    });

    expect(agent).toContain(
      'mcpServers:\n  - a:\n      type: stdio\n      command: run\n      env:\n        TOKEN: "${T}"\n  - \'open\'\n'
    );
  });

  it('should keep one authorization header for codex and report the other', () => {
    const headers = { Authorization: 'Bearer ${A}', authorization: 'Bearer ${B}' };

    const { agent, warnings } = format(new CodexFormatter(), { a: { url: URL, headers } });

    expect(agent).toContain('bearer_token_env_var = "A"');
    expect(agent).not.toContain('"B"');
    expect(warnings).toEqual([
      'Agent "worker": MCP server "a" has its own config, which target "codex" does not apply from an agent file. The agent gets the MCP servers of the session.',
      'Agent "worker": MCP server "a" header "authorization" repeats "Authorization" in another case and will be omitted.',
    ]);
  });

  it('should write no env, args or timeout which codex refuses', () => {
    const { agent, warnings } = format(new CodexFormatter(), {
      a: { url: URL, args: ['x'], env: { K: 'v' }, timeoutMs: 0 },
    });

    expect(agent).not.toMatch(/env|args|timeout_sec/);
    expect(warnings).toEqual([
      'Agent "worker": MCP server "a" has its own config, which target "codex" does not apply from an agent file. The agent gets the MCP servers of the session.',
      'Agent "worker": MCP server "a" field "env" is not supported by target "codex" and will be omitted.',
    ]);
  });
});

describe('keys which an entry has besides a server', () => {
  const entries = { api: { scope: 'project' }, missing: {} };

  it.each([
    [new GitHubFormatter(), 2],
    [new ClaudeFormatter(), 2],
  ])('should be reported by $name', (formatter, count) => {
    const { warnings } = format(formatter, entries);

    expect(warnings).toContain(
      `Agent "worker": MCP server "api" field "scope" is not supported by target "${formatter.name}" and will be omitted.`
    );
    expect(warnings).toHaveLength(count);
  });

  it('should be added to the server of a codex agent', () => {
    const { agent } = format(new CodexFormatter(), {
      api: { scope: 'project' },
      missing: { disabled: true },
      off: false,
      native: { bearer_token_env_var: 'X' },
    });

    expect(agent).toContain('[mcp_servers.api]\nurl = "https://example.com/mcp"');
    expect(agent).toContain('scope = "project"');
    expect(agent).not.toContain('mcp_servers.missing');
    expect(agent).toContain('[mcp_servers.native]\nbearer_token_env_var = "X"');
  });
});

describe('the command and tools of an inline codex server', () => {
  it('should be written under the codex names', () => {
    const { agent } = format(new CodexFormatter(), {
      a: { command: 'run', args: ['-v'], tools: ['read'] },
      b: { command: [], env: { TOKEN: { fromEnv: 'TOKEN' } }, tools: ['*'] },
      c: { command: ['run'], enabledTools: ['*'], tools: { x: { approval_mode: 'auto' } } },
    });

    expect(agent).toContain('command = "run"\nargs = ["-v"]\nenabled_tools = ["read"]');
    expect(agent).toContain('[mcp_servers.b]\nenv_vars = ["TOKEN"]\n');
    expect(agent).not.toContain('enabled_tools = ["*"]');
    expect(agent).toContain('tools = {');
  });
});

describe('limits of an entry and of its server', () => {
  it('should add up', () => {
    const narrowed = narrowServer(
      { name: 'a', transport: 'http', enabledTools: ['*'], disabledTools: ['x'] },
      { enabledTools: ['read'], disabledTools: ['x', 'y'] }
    );

    expect(narrowed.enabledTools).toEqual(['read']);
    expect(narrowed.disabledTools).toEqual(['x', 'y']);
  });

  it('should write a TOML server without a command or arguments', () => {
    const toml = serializeMcpServersToToml([
      { name: 'a', transport: 'stdio' },
      { name: 'b', transport: 'stdio', command: ['run'] },
    ]);

    expect(toml).toBe('[mcp_servers.a]\n\n[mcp_servers.b]\ncommand = "run"\n');
  });

  it('should leave a server with disabled tools out of a droid', () => {
    const { warnings } = format(new FactoryFormatter(), { api: { disabledTools: ['read'] } });

    expect(warnings).toEqual([
      'Agent "worker": MCP server "api" is left out, because target "factory" cannot limit it with "disabledTools".',
    ]);
  });
});

describe('the MCP limits of a claude agent', () => {
  const claude = (
    fields: Record<string, Value>,
    target = false
  ): { agent: string; warnings: string[] } => {
    const worker = { description: 'Works', content: 'Work.', ...fields };
    const ast = program([]);
    const agents = ast.blocks[1]!.content as { properties: Record<string, Value> };
    agents.properties['worker'] = target ? { ...worker, targets: { claude: fields } } : worker;
    const output = new ClaudeFormatter().format(ast, { version: 'full' });
    const agent = output.additionalFiles?.find((f) => f.path.endsWith('worker.md'));
    return {
      agent: agent?.content ?? '',
      warnings: (output.warnings ?? []).map((warning) => warning.message),
    };
  };

  it('should narrow the allowlist of the agent to the enabled tools', () => {
    const { agent, warnings } = claude({
      tools: ['Read', 'mcp__my_server', 'mcp__my_server__*'],
      mcpServers: { 'my.server': { enabledTools: ['get', 'put'], disabledTools: ['put'] } },
    });

    expect(agent).toContain(
      "tools: ['Read', 'mcp__my_server__get', 'mcp__my_server__put']\n" +
        "disallowedTools: ['mcp__my_server__put']\n"
    );
    expect(agent).toContain("mcpServers: ['my.server']\n");
    expect(warnings).toEqual([]);
  });

  it('should keep the disallowed tools of the author without repeating them', () => {
    const { agent } = claude(
      {
        disallowedTools: ['Bash', 'mcp__api'],
        mcpServers: { api: false, open: { disabledTools: ['write'] }, b__2: false },
      },
      true
    );

    expect(agent).toContain(
      "disallowedTools: ['Bash', 'mcp__api', 'mcp__open__write', 'mcp__b__2__*']\n"
    );
    expect(agent).toContain("mcpServers: ['open']\n");
  });

  it('should deny the whole server when the allowlist has every MCP tool', () => {
    const { agent } = claude({ tools: ['mcp__*'], mcpServers: { api: { tools: ['read'] } } });

    expect(agent).toContain("tools: ['mcp__*']\ndisallowedTools: ['mcp__api']\n");
  });

  it('should deny a server without any enabled tool and not report it', () => {
    const { agent, warnings } = claude({ tools: ['Read'], mcpServers: { api: { tools: [] } } });

    expect(agent).toContain("disallowedTools: ['mcp__api']\n");
    expect(warnings).toEqual([]);
  });

  it('should deny the tools of an inline server too', () => {
    const { agent } = claude({
      tools: ['Read', 'mcp__mine'],
      mcpServers: { mine: { command: ['run'], enabledTools: ['get'] } },
    });

    expect(agent).toContain("tools: ['Read', 'mcp__mine__get']\n");
    expect(agent).toContain('  - mine:\n      type: stdio\n      command: run\n');
    expect(agent).not.toContain('      tools:');
  });
});

describe('entries which a names file cannot hold', () => {
  it.each([new CursorFormatter(), new FactoryFormatter()])(
    'should be reported by $name',
    (formatter) => {
      const { warnings } = format(formatter, { api: { env: { A: 'b' }, timeoutMs: 5 }, s: 'x' });

      expect(warnings).toEqual([
        'Agent "worker": MCP server "s" has a value which is not true, false or a config. The value is ignored.',
        ...(formatter.name === 'factory'
          ? []
          : [
              `Agent "worker": MCP server "api" is limited with "enabledTools" in @mcpServers, which the agent file of target "${formatter.name}" does not apply.`,
            ]),
        `Agent "worker": MCP server "api" field "env" is not supported by target "${formatter.name}" and will be omitted.`,
        `Agent "worker": MCP server "api" field "timeoutMs" is not supported by target "${formatter.name}" and will be omitted.`,
      ]);
    }
  );

  it('should report both the limit and the config of an inline cursor server', () => {
    const { warnings } = format(new CursorFormatter(), {
      a: { command: ['run'], disabled: true },
    });

    expect(warnings).toHaveLength(2);
  });
});

describe('a top-level server with an args list', () => {
  it('should have them behind the command', () => {
    const servers = extractMcpServers({
      content: {
        type: 'ObjectContent',
        properties: { a: { command: ['npx'], args: ['-y', 'pkg'] } },
      },
    });

    expect(servers[0]?.command).toEqual(['npx', '-y', 'pkg']);
  });
});

describe('a fromEnv value', () => {
  it('should be forwarded by codex under its own name', () => {
    const { agent, warnings } = format(new CodexFormatter(), ['env']);

    expect(agent).toContain('env = { LEVEL = "info" }\nenv_vars = ["TOKEN"]');
    expect(agent).not.toContain('timeout_sec');
    expect(warnings).toEqual([
      'Agent "worker": MCP server "env" env "OTHER" reads another variable, which target "codex" cannot express. It will be omitted.',
    ]);
  });

  it('should be a reference in a github agent and report a name it cannot pass', () => {
    const { agent, warnings } = format(new GitHubFormatter(), ['env']);

    expect(agent).toContain('      OTHER: "${COPILOT_MCP_X}"\n');
    expect(warnings).toEqual([
      'Agent "worker": MCP server "env" env "TOKEN" reads a variable which target "github" does not pass on.',
    ]);
  });

  it.each([
    ['.mcp.json', new ClaudeFormatter(), '${TOKEN}'],
    ['.cursor/mcp.json', new CursorFormatter(), '${env:TOKEN}'],
    ['.factory/mcp.json', new FactoryFormatter(), '${TOKEN}'],
    ['.vscode/mcp.json', new GitHubFormatter(), '${env:TOKEN}'],
  ])('should be a reference in %s', (path, formatter, reference) => {
    const output = formatter.format(program(['env']), { version: 'full' });

    const content = output.additionalFiles?.find((f) => f.path === path)?.content;
    expect(content).toContain(`"TOKEN": "${reference}"`);
  });

  it('should be reported for a file without a reference form', () => {
    const output = appendResourceCapabilityWarnings(
      { path: '', content: '' },
      program(['env']),
      new WindsurfFormatter().name,
      'full'
    );

    expect(output.warnings?.map((warning) => warning.message)).toContain(
      'MCP server "env": env "TOKEN" uses "fromEnv", which the MCP file of target "windsurf" cannot express. It will be omitted.'
    );
  });

  it('should not report anything of agents for a target without their MCP servers', () => {
    const output = appendAgentCapabilityWarnings(
      { path: '', content: '' },
      program({ a: { type: 'ws', url: URL } }),
      'windsurf',
      'full'
    );

    expect((output.warnings ?? []).map((warning) => warning.message).join()).not.toContain('"a"');
  });
});

const claudeAgent = (fields: Record<string, Value>): { agent: string; warnings: string[] } => {
  const ast = program([]);
  const agents = ast.blocks[1]!.content as { properties: Record<string, Value> };
  agents.properties['worker'] = { description: 'Works', content: 'Work.', ...fields };
  const output = new ClaudeFormatter().format(ast, { version: 'full' });
  const agent = output.additionalFiles?.find((f) => f.path.endsWith('worker.md'));
  return {
    agent: agent?.content ?? '',
    warnings: (output.warnings ?? []).map((warning) => warning.message),
  };
};

describe('patterns in the MCP limits of an agent', () => {
  it('should deny the whole server for "*" without a warning', () => {
    const { agent, warnings } = claudeAgent({ mcpServers: { api: { disabledTools: ['*'] } } });

    expect(agent).toContain("disallowedTools: ['mcp__api']\n");
    expect(agent).not.toContain('mcpServers');
    expect(warnings).toEqual([]);
  });

  it.each(['disabledTools', 'enabledTools'])(
    'should deny the whole server for a partial pattern in %s',
    (field) => {
      const { agent, warnings } = claudeAgent({
        tools: ['Read'],
        mcpServers: { api: { [field]: ['delete_*'] } },
      });

      expect(agent).toContain("disallowedTools: ['mcp__api']\n");
      expect(warnings).toEqual([
        `Agent "worker": MCP server "api" has a pattern in "${field}", which target "claude" is not known to support. The agent gets no tool of this server.`,
      ]);
    }
  );

  it.each(['*', 'mcp__*', 'mcp__a*', 'mcp__api*', 'mcp__*__read'])(
    'should deny the server when "%s" in tools also grants other names',
    (pattern) => {
      const { agent, warnings } = claudeAgent({
        tools: [pattern],
        mcpServers: { api: { tools: ['read'] } },
      });

      expect(agent).toContain("disallowedTools: ['mcp__api']\n");
      expect(warnings).toHaveLength(1);
    }
  );

  it('should replace the patterns of the server in tools and keep those of others', () => {
    const { agent } = claudeAgent({
      tools: ['mcp__api__*', 'mcp__api__get_*', 'mcp__api', 'mcp__apix*', 'mcp__other__*'],
      mcpServers: { api: { tools: ['read'] } },
    });

    expect(agent).toContain("tools: ['mcp__apix*', 'mcp__other__*', 'mcp__api__read']\n");
  });

  it('should deny a server whose entry has an unknown transport', () => {
    const { agent } = claudeAgent({ mcpServers: { api: { type: 'ws', url: URL } } });

    expect(agent).toContain("disallowedTools: ['mcp__api']\n");
  });

  it('should leave the github server out when a pattern cannot be taken from its list', () => {
    const { agent, warnings } = format(new GitHubFormatter(), {
      api: { disabledTools: ['*'] },
    });

    expect(agent).not.toContain('mcp-servers');
    expect(warnings).toHaveLength(1);
  });

  it.each([
    ['*', 1],
    ['delete_*', 2],
  ])('should disable the codex server for "%s"', (tool, count) => {
    const { agent, warnings } = format(new CodexFormatter(), {
      api: { disabledTools: [tool] },
    });

    expect(agent).toContain('enabled = false');
    expect(warnings).toHaveLength(count);
    expect(warnings.some((message) => message.includes('The server is written as disabled'))).toBe(
      count === 2
    );
  });
});

describe('the unknown transport of an entry', () => {
  it.each([
    ['a plain word', 'websocket', 'websocket'],
    ['another text', 'q7w8e9r0t1y2', ''],
    ['an empty text', '', ''],
    ['an object', { kind: 'pipe' }, ''],
  ])('is kept for messages when it is a word: %s', (_, transport, shown) => {
    const block = { s: { command: 'x', transport } } as unknown as Record<string, Value>;

    expect(parseAgentMcpEntries(block)[0]?.unknownTransport).toBe(shown);
  });

  it('is in the warning when it is a plain word', () => {
    const { warnings } = format(new GitHubFormatter(), { api: { type: 'websocket', url: URL } });

    expect(warnings).toEqual([
      'Agent "worker": MCP server "api" has the unknown transport "websocket" and will be omitted.',
    ]);
  });

  it('leaves the server out of github when it is empty', () => {
    const { agent, warnings } = format(new GitHubFormatter(), { api: { type: '', url: URL } });

    expect(agent).not.toContain('api');
    expect(warnings).toHaveLength(1);
  });
});

describe('what a claude agent gets of its tools list', () => {
  it('should not get a tool which the list does not grant', () => {
    const { agent } = claudeAgent({ tools: ['Read'], mcpServers: { open: { tools: ['write'] } } });

    expect(agent).toContain("tools: ['Read']\n");
  });

  it('should not get a tool which the top-level server does not allow', () => {
    const { agent } = claudeAgent({
      tools: ['Read', 'mcp__api'],
      mcpServers: { api: { tools: ['read', 'delete'] } },
    });

    expect(agent).toContain("tools: ['Read', 'mcp__api__read']\n");
  });

  it('should deny a server rather than leave the tools list empty', () => {
    const { agent, warnings } = claudeAgent({
      tools: ['mcp__open__read'],
      mcpServers: { open: { tools: ['write'] } },
    });

    expect(agent).toContain("tools: ['mcp__open__read']\ndisallowedTools: ['mcp__open']\n");
    expect(warnings).toEqual([
      'Agent "worker": MCP server "open" does not get "read", because of "enabledTools" of the entry.',
      'Agent "worker": MCP server "open" is limited with "enabledTools", which leaves nothing in the "tools" list of the agent. An agent without tools may not start. The agent gets no tool of this server.',
    ]);
  });

  it('should report a rule which also denies another server', () => {
    const { warnings } = claudeAgent({ mcpServers: { 'a.b': false, a_b: true } });

    expect(warnings).toEqual([
      'Agent "worker": denying MCP server "a.b" also denies "a_b", because target "claude" writes both names alike in tool names.',
    ]);
  });
});

describe('a tool which the deny rule of another server takes', () => {
  it.each([
    ['reports', 'reports__v2', 'mcp__reports__v2__read'],
    ['a.b', 'a_b', 'mcp__a_b__read'],
  ])('should be reported once, for the names of %s and %s', (off, other, tool) => {
    const ast = program([off, other]);
    const [mcp, agents] = ast.blocks.map((b) => b.content as { properties: Record<string, Value> });
    mcp!.properties = { [off]: { url: URL, disabled: true }, [other]: { url: URL } };
    (agents!.properties['worker'] as Record<string, Value>)['tools'] = ['Read', tool];

    const output = new ClaudeFormatter().format(ast, { version: 'full' });

    const about = (output.warnings ?? []).filter((w) => w.message.includes(`"${other}"`));
    expect(about).toHaveLength(1);
    expect(about[0]!.message).toContain(`denying MCP server "${off}" also denies "${other}"`);
  });
});

describe('MCP limits which a target does not apply', () => {
  const limits = { api: { tools: ['read'] }, open: false, env: true };

  it('should be reported for grok', () => {
    const output = appendAgentCapabilityWarnings(
      { path: '', content: '' },
      program({ ...limits, own: { command: ['run'] } }),
      'grok',
      'full'
    );

    const messages = (output.warnings ?? []).map((warning) => warning.message);
    expect(messages.filter((message) => message.includes('MCP server'))).toEqual([
      'Agent "worker": MCP server "api" is limited with "enabledTools" in the entry and in @mcpServers, but target "grok" cannot limit MCP tools per subagent. The agent gets every MCP tool of the session.',
      'Agent "worker": MCP server "open" is limited with "disabled", but target "grok" cannot limit MCP tools per subagent. The agent gets every MCP tool of the session.',
    ]);
  });

  it('should be reported for codex, which still writes the tables', () => {
    const { agent, warnings } = format(new CodexFormatter(), limits);

    expect(agent).toContain('enabled_tools = ["read"]');
    expect(warnings).toContain(
      'Agent "worker": MCP server "api" is limited with "enabledTools", which target "codex" does not apply from an agent file. The agent gets the MCP servers of the session.'
    );
    expect(warnings.filter((message) => message.includes('does not apply'))).toHaveLength(2);
  });
});

describe('what an agent file cannot say of an MCP entry', () => {
  const notListed = 'the "tools" list of the agent does not allow it';
  it.each([
    ['a tools list without it', ['Read'], {}, notListed],
    [
      'a top-level server which does not allow it',
      ['Read', 'mcp__s'],
      { enabledTools: ['read'] },
      'of "enabledTools" in @mcpServers',
    ],
  ])('should report an enabled tool which claude drops for %s', (_, tools, server, cause) => {
    const ast = program({ s: { enabledTools: ['write'] } });
    const [mcp, agents] = ast.blocks.map((b) => b.content as { properties: Record<string, Value> });
    mcp!.properties = { s: { transport: 'http', url: URL, ...server } };
    agents!.properties['worker'] = {
      description: 'Works',
      content: 'Work.',
      tools,
      mcpServers: { s: { enabledTools: ['write'] } },
    };

    const output = new ClaudeFormatter().format(ast, { version: 'full' });

    expect((output.warnings ?? []).map((w) => w.message)).toEqual([
      `Agent "worker": MCP server "s" does not get "write", because ${cause}.`,
    ]);
  });

  it.each([[{ api: { enabled: false } }], [{ own: { command: ['run'], enabled: false } }]])(
    'should report "enabled: false" for grok and codex in %j',
    (mcpServers) => {
      for (const target of ['grok', 'codex']) {
        const output = appendAgentCapabilityWarnings(
          { path: '', content: '' },
          program(mcpServers),
          target,
          'full'
        );

        expect(
          (output.warnings ?? []).filter((w) => w.message.includes('MCP server'))
        ).toHaveLength(1);
      }
    }
  );
});

describe('limits of a top-level server which an agent names', () => {
  const named = (limits: Record<string, Value>, tools?: string[]): Program => {
    const ast = program(['s']);
    const [mcp, agents] = ast.blocks.map((b) => b.content as { properties: Record<string, Value> });
    mcp!.properties = { s: { transport: 'http', url: URL, ...limits } };
    agents!.properties['worker'] = {
      description: 'Works',
      content: 'Work.',
      mcpServers: ['s'],
      ...(tools ? { tools } : {}),
    };
    return ast;
  };
  const claude = (ast: Program): string => {
    const output = new ClaudeFormatter().format(ast, { version: 'full' });
    return output.additionalFiles?.find((f) => f.path.endsWith('worker.md'))?.content ?? '';
  };

  it.each<[Record<string, Value>, string]>([
    [{ disabledTools: ['delete'] }, "disallowedTools: ['mcp__s__delete']"],
    [{ disabled: true }, "disallowedTools: ['mcp__s']"],
    [{ enabledTools: ['read'] }, "disallowedTools: ['mcp__s']"],
  ])('should be kept by a claude agent for %j', (limits, line) => {
    expect(claude(named(limits))).toContain(line);
  });

  it('should narrow the tools list of a claude agent', () => {
    const limits = { enabledTools: ['read', 'write'], disabledTools: ['write'] };

    const agent = claude(named(limits, ['Read', 'mcp__s']));

    expect(agent).toContain("tools: ['Read', 'mcp__s__read']");
  });

  it('should keep a tool of a claude agent whose name only starts like a disabled one', () => {
    const limits = { enabledTools: ['get_user'], disabledTools: ['get'] };

    const agent = claude(named(limits, ['Read', 'mcp__s']));

    expect(agent).toContain("tools: ['Read', 'mcp__s__get_user']");
    expect(agent).toContain("disallowedTools: ['mcp__s__get']");
  });

  it.each(['cursor', 'grok'])('should be reported for %s', (target) => {
    const output = appendAgentCapabilityWarnings(
      { path: '', content: '' },
      named({ disabledTools: ['delete'] }),
      target,
      'full'
    );

    const messages = (output.warnings ?? []).filter((w) => w.message.includes('MCP server'));
    expect(messages).toHaveLength(1);
    expect(messages[0]!.message).toContain('is limited with "disabledTools" in @mcpServers');
  });
});

describe('the tools of an agent and the limits of a top-level server', () => {
  const claude = (
    limits: Record<string, Value>,
    tools: string[]
  ): { agent: string; warnings: string[] } => {
    const ast = program(['s']);
    const [mcp, agents] = ast.blocks.map((b) => b.content as { properties: Record<string, Value> });
    mcp!.properties = { s: { transport: 'http', url: URL, ...limits } };
    agents!.properties['worker'] = {
      description: 'Works',
      content: 'Work.',
      mcpServers: ['s'],
      tools,
    };
    const formatter = new ClaudeFormatter();
    const output = formatter.format(ast, { version: 'full' });
    const all = appendAgentCapabilityWarnings(output, ast, 'claude', 'full').warnings ?? [];
    return {
      agent: output.additionalFiles?.find((f) => f.path.endsWith('worker.md'))?.content ?? '',
      warnings: [...new Set(all.map((w) => w.message))].filter((m) => m.includes('MCP server')),
    };
  };
  const lost = (tool: string, cause = 'the "tools" list of the agent does not allow it'): string =>
    `Agent "worker": MCP server "s" does not get "${tool}", because ${cause}.`;

  it('should report a tool of the agent which the server does not enable', () => {
    const { agent, warnings } = claude({ enabledTools: ['read'] }, [
      'mcp__s__read',
      'mcp__s__delete',
    ]);

    expect(agent).toContain("tools: ['mcp__s__read']");
    expect(warnings).toEqual([lost('delete', 'of "enabledTools" in @mcpServers')]);
  });

  it('should not report a tool which the agent does not name', () => {
    const { warnings } = claude({ enabledTools: ['read', 'write'] }, ['mcp__s__read']);

    expect(warnings).toEqual([]);
  });

  it('should report an agent which names the server and gets no tool of it', () => {
    const { warnings } = claude({ enabledTools: ['read'] }, ['Read']);

    expect(warnings).toEqual([lost('read')]);
  });

  it.each<[Record<string, Value>, string[], string]>([
    [{ disabledTools: ['delete'] }, ['mcp__s__delete'], '"disabledTools"'],
    [{ disabledTools: ['delete'] }, ['Read', 'mcp__s__delete'], '"disabledTools"'],
    [{ enabled: false }, ['Read', 'mcp__s__delete'], '"enabled: false"'],
    [{ disabled: true }, ['Read', 'mcp__s__delete'], '"disabled"'],
    [{ disabledTools: ['*'] }, ['Read', 'mcp__s__delete'], '"disabledTools"'],
    [{ enabledTools: [] }, ['Read', 'mcp__s__delete'], '"enabledTools"'],
  ])('should report a named tool which %j takes with %j', (limits, tools, field) => {
    const { warnings } = claude(limits, tools);

    expect(warnings).toContain(lost('delete', `of ${field} in @mcpServers`));
  });

  it('should report a pattern which the enabled tools drop', () => {
    const { warnings } = claude({ enabledTools: ['read'] }, ['mcp__s__read', 'mcp__s__wr*']);

    expect(warnings).toEqual([lost('wr*', 'of "enabledTools" in @mcpServers')]);
  });

  it('should name the field which empties the list of the agent', () => {
    const { warnings } = claude({ disabledTools: ['*'] }, ['mcp__s']);

    expect(warnings).toEqual([expect.stringContaining('limited with "disabledTools", which')]);
  });

  it('should report an agent left without tools by two lists', () => {
    const ast = program({ s: { disabledTools: ['read'] } });
    const [mcp, agents] = ast.blocks.map((b) => b.content as { properties: Record<string, Value> });
    mcp!.properties = { s: { transport: 'http', url: URL, enabledTools: ['read'] } };
    agents!.properties['worker'] = {
      description: 'Works',
      content: 'Work.',
      mcpServers: { s: { disabledTools: ['read'] } },
      tools: ['mcp__s'],
    };

    const output = new ClaudeFormatter().format(ast, { version: 'full' });

    expect((output.warnings ?? []).map((w) => w.message)).toEqual([
      expect.stringContaining('limited with "disabledTools", which leaves nothing'),
    ]);
  });

  it.each<Record<string, Value>>([
    { enabled: false },
    { disabledTools: ['*'] },
    { enabledTools: [] },
  ])('should report an agent which may not start because of %j', (limits) => {
    const { warnings } = claude(limits, ['mcp__s']);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('An agent without tools may not start.');
  });

  it('should not report an agent which has another tool left', () => {
    const { warnings } = claude({ enabled: false }, ['Read', 'mcp__s']);

    expect(warnings).toEqual([]);
  });
});

describe('the limits of a top-level server which the MCP file of the target has', () => {
  it.each(['codex', 'factory'])('should not be reported for an agent of %s', (target) => {
    const ast = program(['s']);
    (ast.blocks[0]!.content as { properties: Record<string, Value> }).properties = {
      s: { transport: 'http', url: URL, enabled: false },
    };

    const output = appendAgentCapabilityWarnings({ path: '', content: '' }, ast, target, 'full');

    expect((output.warnings ?? []).filter((w) => w.message.includes('MCP server'))).toEqual([]);
  });
});

it.each(['cursor', 'grok'])(
  'should name the limit of the entry and of the top-level server for %s',
  (target) => {
    const ast = program({ s: { disabledTools: ['a'] } });
    (ast.blocks[0]!.content as { properties: Record<string, Value> }).properties = {
      s: { transport: 'http', url: URL, enabled: false },
    };

    const output = appendAgentCapabilityWarnings({ path: '', content: '' }, ast, target, 'full');

    const messages = (output.warnings ?? []).map((w) => w.message).join('\n');
    expect(messages).toContain('"disabledTools"');
    expect(messages).toContain('and "enabled: false" in @mcpServers');
  }
);

it('should deny a top-level server with an unreadable list to an agent which names it', () => {
  const ast = program(['s']);
  (ast.blocks[0]!.content as { properties: Record<string, Value> }).properties = {
    s: { transport: 'http', url: URL, tools: 'read' },
  };

  const output = new ClaudeFormatter().format(ast, { version: 'full' });
  const agent = output.additionalFiles?.find((f) => f.path.endsWith('worker.md'));

  expect(agent?.content).toContain("disallowedTools: ['mcp__s']");
});

describe('a disabled top-level server which an agent names', () => {
  const off = [{ disabled: true }, { enabled: false }] as Record<string, Value>[];
  const named = (limits: Record<string, Value>): Program => {
    const ast = program(['s']);
    (ast.blocks[0]!.content as { properties: Record<string, Value> }).properties = {
      s: { transport: 'http', url: URL, ...limits },
    };
    return ast;
  };

  it.each(off)('should be denied to a claude agent for %j', (limits) => {
    const output = new ClaudeFormatter().format(named(limits), { version: 'full' });
    const agent = output.additionalFiles?.find((f) => f.path.endsWith('worker.md'));

    expect(agent?.content).toContain("disallowedTools: ['mcp__s']");
    expect(agent?.content).not.toContain('mcpServers:');
  });

  it.each(['cursor', 'grok'])('should be reported for %s', (target) => {
    for (const limits of off) {
      const output = appendAgentCapabilityWarnings(
        { path: '', content: '' },
        named(limits),
        target,
        'full'
      );

      expect((output.warnings ?? []).map((w) => w.message).join('\n')).toContain(
        `MCP server "s" is limited with "${'enabled' in limits ? 'enabled: false' : 'disabled'}" in @mcpServers`
      );
    }
  });
});

it('should find no top-level server in a block without properties', () => {
  expect(definedMcpServers({ content: { type: 'TextContent' } })).toEqual([]);
});
