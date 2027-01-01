import { describe, it, expect } from 'vitest';
import { validMcpServers } from '../../rules/valid-mcp-servers.js';
import type { RuleContext, ValidationMessage } from '../../types.js';
import type { Program, SourceLocation, Block, ObjectContent, Value } from '@promptscript/core';

const loc: SourceLocation = { file: 'test.prs', line: 1, column: 1, offset: 0 };

function makeMcpBlock(servers: Record<string, Record<string, Value>>): Block {
  return {
    type: 'Block',
    name: 'mcpServers',
    content: {
      type: 'ObjectContent',
      properties: servers,
      loc,
    } as ObjectContent,
    loc,
  };
}

function makeAst(servers: Record<string, Record<string, Value>>): Program {
  return {
    type: 'Program',
    blocks: [makeMcpBlock(servers)],
    uses: [],
    extends: [],
    loc,
  };
}

function validate(servers: Record<string, Record<string, Value>>): ValidationMessage[] {
  const ast = makeAst(servers);
  const messages: ValidationMessage[] = [];
  const ctx: RuleContext = {
    ast,
    config: { strict: false } as unknown as RuleContext['config'],
    report: (msg) => {
      messages.push({
        ...msg,
        ruleId: 'PS035',
        ruleName: 'valid-mcp-servers',
        severity: msg.severity ?? 'warning',
        location: msg.location ?? loc,
      } as ValidationMessage);
    },
  };
  validMcpServers.validate(ctx);
  return messages;
}

describe('PS035: valid-mcp-servers', () => {
  it('should accept a valid stdio server', () => {
    const messages = validate({
      'security-scanner': {
        transport: 'stdio',
        command: ['node', './tools/scanner.mjs'],
        env: {
          API_TOKEN: { fromEnv: 'SCANNER_TOKEN' },
        },
      },
    });
    expect(messages).toHaveLength(0);
  });

  const text: Value = { type: 'TextContent', value: 'v', loc };
  const mixed = { ...text, type: 'MixedContent', properties: {} } as unknown as Value;
  const notMaps: Value[] = [text, 'a', ['A'], mixed];
  const placeholder: Value = { type: 'TemplateExpression', name: 'p', loc };
  const headersMessage = 'headers must be an object with string values';
  it.each<[Record<string, Value>, string[]]>([
    [{ headers: { A: 'v' }, enabledTools: ['t'], disabledTools: [] }, []],
    [{ headers: null, enabledTools: null }, []],
    [{ headers: { A: placeholder }, enabledTools: ['a', placeholder] }, []],
    [{ disabledTools: [placeholder] }, []],
    [{ headers: { A: text, B: 'v' } }, ['header "A" must be a string']],
    ...notMaps.map((headers): [Record<string, Value>, string[]] => [{ headers }, [headersMessage]]),
    ...['enabledTools', 'disabledTools'].flatMap((name): [Record<string, Value>, string[]][] => [
      [{ [name]: ['t', text] }, [`the names in ${name} must be strings`]],
      ...[text, 'a', true, { a: true }].map((value): [Record<string, Value>, string[]] => [
        { [name]: value },
        [`${name} must be a list of strings`],
      ]),
    ]),
  ])('should report the headers and the tools which no output can have: %j', (fields, expected) => {
    const messages = validate({ s: { transport: 'http', url: 'https://a.example', ...fields } });

    expect(messages.map(({ message, severity }) => `${severity} ${message}`)).toEqual(
      expected.map((message) => `error MCP server "s": ${message}`)
    );
  });

  it('should accept a valid http server', () => {
    const messages = validate({
      'remote-api': {
        transport: 'http',
        url: 'https://api.example.com/mcp',
      },
    });
    expect(messages).toHaveLength(0);
  });

  it('should accept a valid sse server', () => {
    const messages = validate({
      events: {
        transport: 'sse',
        url: 'https://events.example.com/sse',
      },
    });
    expect(messages).toHaveLength(0);
  });

  it('should reject invalid server name', () => {
    const messages = validate({
      'bad name!': { transport: 'stdio', command: ['node'] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('must be alphanumeric');
  });

  it('should reject non-object server value', () => {
    const messages = validate({
      bad: 'not-object' as unknown as Record<string, Value>,
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('must be an object');
  });

  it('should reject missing transport', () => {
    const messages = validate({
      bad: { command: ['node'] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('missing required field "transport"');
  });

  it('should reject invalid transport', () => {
    const messages = validate({
      bad: { transport: 'websocket', command: ['node'] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('invalid transport "websocket"');
  });

  it('should name only the field for a transport which is no plain word', () => {
    const [message] = validate({ bad: { transport: 'q7w8e9r0t1y2', command: ['node'] } });

    expect(message!.message).toMatch(/invalid transport$/);
    expect(message!.suggestion).toBe('Valid transports: stdio, http, sse');
  });

  it('should reject stdio without command', () => {
    const messages = validate({
      bad: { transport: 'stdio' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('requires "command"');
  });

  it('should reject stdio with string command (shell string)', () => {
    const messages = validate({
      bad: { transport: 'stdio', command: 'node scanner.mjs' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('command must be an array');
  });

  it('should reject stdio with empty command array', () => {
    const messages = validate({
      bad: { transport: 'stdio', command: [] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('non-empty array');
  });

  it('should reject stdio with non-string command args', () => {
    const messages = validate({
      bad: { transport: 'stdio', command: ['node', 123] },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('must be strings');
  });

  it('should reject http without url', () => {
    const messages = validate({
      bad: { transport: 'http' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('requires "url"');
  });

  it('should reject http with non-http url', () => {
    const messages = validate({
      bad: { transport: 'http', url: 'ftp://example.com' },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('http(s) scheme');
  });

  it('should reject plaintext secret in env', () => {
    const messages = validate({
      bad: {
        transport: 'stdio',
        command: ['node'],
        env: {
          API_KEY: 'super-secret-value',
        },
      },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('appears to be a secret');
  });

  it('should reject plaintext token in env', () => {
    const messages = validate({
      bad: {
        transport: 'stdio',
        command: ['node'],
        env: {
          authToken: 'abc123',
        },
      },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('appears to be a secret');
  });

  it('should accept non-secret env as plaintext', () => {
    const messages = validate({
      good: {
        transport: 'stdio',
        command: ['node'],
        env: {
          NODE_ENV: 'production',
        },
      },
    });
    expect(messages).toHaveLength(0);
  });

  it('should reject env object without fromEnv', () => {
    const messages = validate({
      bad: {
        transport: 'stdio',
        command: ['node'],
        env: {
          TOKEN: { notFromEnv: 'value' },
        },
      },
    });
    expect(messages.length).toBeGreaterThan(0);
    expect(messages[0]!.message).toContain('must have "fromEnv"');
  });

  it('should return empty for non-ObjectContent block', () => {
    const ast: Program = {
      type: 'Program',
      blocks: [
        {
          type: 'Block',
          name: 'mcpServers',
          content: { type: 'TextContent', value: 'text', loc },
          loc,
        },
      ],
      uses: [],
      extends: [],
      loc,
    };
    const messages: ValidationMessage[] = [];
    const ctx: RuleContext = {
      ast,
      config: { strict: false } as unknown as RuleContext['config'],
      report: (msg) =>
        messages.push({
          ...msg,
          ruleId: 'PS035',
          ruleName: 'valid-mcp-servers',
          severity: msg.severity ?? 'warning',
          location: msg.location ?? loc,
        } as ValidationMessage),
    };
    validMcpServers.validate(ctx);
    expect(messages).toHaveLength(0);
  });

  it('should return empty when no mcpServers block', () => {
    const ast: Program = {
      type: 'Program',
      blocks: [],
      uses: [],
      extends: [],
      loc,
    };
    const messages: ValidationMessage[] = [];
    const ctx: RuleContext = {
      ast,
      config: { strict: false } as unknown as RuleContext['config'],
      report: (msg) =>
        messages.push({
          ...msg,
          ruleId: 'PS035',
          ruleName: 'valid-mcp-servers',
          severity: msg.severity ?? 'warning',
          location: msg.location ?? loc,
        } as ValidationMessage),
    };
    validMcpServers.validate(ctx);
    expect(messages).toHaveLength(0);
  });

  it('should reject non-string transport', () => {
    const messages = validate({
      'bad-transport': {
        transport: 123 as unknown as string,
        command: ['node', 'server.mjs'],
      },
    });
    expect(messages.some((m) => m.message.includes('transport must be a string'))).toBe(true);
  });

  it('should reject non-string url', () => {
    const messages = validate({
      'bad-url': {
        transport: 'http',
        url: 456 as unknown as string,
      },
    });
    expect(messages.some((m) => m.message.includes('url must be a string'))).toBe(true);
  });
});

describe('PS035: MCP servers of an agent', () => {
  function agentMessages(mcpServers: Value, targets?: Value): string[] {
    const properties: Record<string, Value> = { description: 'd', mcpServers };
    if (targets !== undefined) properties['targets'] = targets;
    const messages: string[] = [];
    validMcpServers.validate({
      ast: {
        type: 'Program',
        uses: [],
        extends: [],
        loc,
        blocks: [
          {
            type: 'Block',
            name: 'agents',
            loc,
            content: { type: 'ObjectContent', properties: { a: properties }, loc },
          },
        ],
      },
      config: {},
      report: ({ message }) => messages.push(message),
    });
    return messages;
  }

  it('should accept names, limits and configs under native names', () => {
    const messages = agentMessages({
      one: true,
      two: { tools: ['read'], disabled: true },
      three: { type: 'local', command: 'run', args: ['-v'] },
      four: { url: 'https://example.com' },
    });

    expect(messages).toEqual([]);
  });

  it.each([
    [{ type: 'ws', url: 'https://a.example' }, 'invalid transport "ws"'],
    [{ url: 'ftp://a.example' }, 'url must be http(s) scheme'],
    [
      { command: ['run'], env: { API_TOKEN: 'x' } },
      'env "API_TOKEN" appears to be a secret - use { fromEnv: "VAR_NAME" } instead',
    ],
    [{ command: ['run'], timeoutMs: -1 }, 'timeoutMs must be a number above 0'],
    [{ tools: 'read' }, 'tools must be a list of strings'],
    [{ disabled_tools: 'x' }, 'disabled_tools must be a list of strings'],
    [{ disabled: 'yes' }, 'disabled must be true or false'],
    [{ command: ['run'], args: 'x' }, 'args must be a list of strings'],
    [
      { command: ['run'], env: { ACCESS_TOKENS: 'ghp_abc' } },
      'env "ACCESS_TOKENS" appears to be a secret - use { fromEnv: "VAR_NAME" } instead',
    ],
    [
      { command: ['run'], env: { TOKEN: '1234' } },
      'env "TOKEN" appears to be a secret - use { fromEnv: "VAR_NAME" } instead',
    ],
  ])('should check %j', (server, problem) => {
    const messages = agentMessages({ s: server });

    expect(messages).toEqual([`Agent "a": MCP server "s": ${problem}`]);
  });

  it('should check the servers of an agent for one target', () => {
    const messages = agentMessages(['x'], { codex: { mcpServers: { s: { timeoutMs: 0 } } } });

    expect(messages).toHaveLength(1);
  });

  it('should ignore a list of names and a server which is a text', () => {
    expect(agentMessages(['x'])).toEqual([]);
    expect(agentMessages({ s: 'x' })).toEqual([]);
  });
});

describe('PS035: a count of tokens and top-level args', () => {
  it('should not take a count of tokens for a secret', () => {
    const messages = validate({
      s: { transport: 'stdio', command: ['run'], env: { MAX_TOKENS: '4096' } },
    });

    expect(messages).toEqual([]);
  });

  it('should report args which are no list', () => {
    const messages = validate({ s: { transport: 'stdio', command: ['run'], args: 'x' } });

    expect(messages.map(({ message }) => message)).toEqual([
      'MCP server "s": args must be a list of strings',
    ]);
  });
});

describe('PS035: the exemption of token counts', () => {
  const messages = (env: Record<string, Value>): number =>
    validate({ s: { transport: 'stdio', command: ['run'], env } }).length;

  it.each(['MAX_TOKENS', 'maxTokens', 'TOKENS_LIMIT', 'THINKING_BUDGET_TOKENS'])(
    'should accept a number in %s',
    (key) => {
      expect(messages({ [key]: '4096' })).toBe(0);
    }
  );

  it.each(['ACCESS_TOKENS', 'TOKENS', 'MAX_API_TOKENS', 'ADMIN_TOKENS', 'MAX_AUTH_TOKENS'])(
    'should report a number in %s',
    (key) => {
      expect(messages({ [key]: '123456789' })).toBe(1);
    }
  );
});

describe('PS035: allow lists with no tool in common', () => {
  const server = { transport: 'stdio', command: ['run'] };

  it('should warn once for a server', () => {
    const messages = validate({ s: { ...server, enabledTools: ['a'], tools: ['b'] } });

    expect(messages.map((m) => m.severity)).toEqual(['warning']);
    expect(messages[0]!.message).toBe(
      'MCP server "s": "enabledTools" and "tools" have no tool in common, so no tool is allowed'
    );
  });

  it.each([
    [{ enabledTools: [] }],
    [{ enabledTools: [], tools: ['b'] }],
    [{ enabledTools: ['a', 'b'], tools: ['b'] }],
    [{ enabledTools: ['*'], tools: ['b'] }],
  ])('should accept %j', (lists) => {
    expect(validate({ s: { ...server, ...lists } })).toEqual([]);
  });
});

describe('PS035: a list of tools which is no list of strings', () => {
  const names = ['enabledTools', 'enabled_tools', 'tools', 'disabledTools', 'disabled_tools'];
  const forms: Value[] = [
    'read',
    1,
    [1],
    { read: true },
    {},
    { type: 'TextContent', value: 'read', loc: { file: 'a.prs', line: 1, column: 1 } },
  ];
  const cases = names.flatMap((name) => forms.map((value) => ({ name, value })));
  const server = { transport: 'stdio', command: ['run'] };

  it.each(cases)('should report $value in $name', ({ name, value }) => {
    const messages = validate({ s: { ...server, [name]: value } });

    expect(messages.map((m) => m.severity)).toEqual(['error']);
    expect(messages[0]!.message).toContain(name);
  });

  it.each(cases)('should report $value in $name of an agent entry', ({ name, value }) => {
    for (const entry of [{ [name]: value }, { ...server, [name]: value }]) {
      const messages: string[] = [];
      const severities: (string | undefined)[] = [];
      validMcpServers.validate({
        ast: {
          type: 'Program',
          uses: [],
          extends: [],
          loc,
          blocks: [
            {
              type: 'Block',
              name: 'agents',
              loc,
              content: {
                type: 'ObjectContent',
                properties: { a: { description: 'd', mcpServers: { s: entry } } },
                loc,
              },
            },
          ],
        },
        config: {},
        report: ({ message, severity }) => {
          messages.push(message);
          severities.push(severity);
        },
      });

      expect(severities).toEqual(['error']);
      expect(messages[0]).toContain(name);
    }
  });

  it('should accept the per-tool table of codex', () => {
    const tools = { read: { approval_mode: 'approve' } };

    expect(validate({ s: { ...server, tools } })).toEqual([]);
  });
});

describe('PS035: a switch of a server', () => {
  const server = { transport: 'stdio', command: ['run'] };

  it('should report "enabled" which is no boolean', () => {
    const messages = validate({ s: { ...server, enabled: 'false' } });

    expect(messages.map((m) => m.message)).toEqual([
      'MCP server "s": enabled must be true or false',
    ]);
  });

  it('should report a per-tool setting which codex does not have', () => {
    const messages = validate({ s: { ...server, tools: { read: { enabled: false } } } });

    expect(messages.map((m) => m.message)).toEqual([
      'MCP server "s": tools must be a list of strings',
    ]);
  });
});

describe('PS035: env values which are not strings', () => {
  const server = { transport: 'stdio', command: ['run'] };

  it('should accept numbers and booleans', () => {
    const env = { PORT: 8080, USE_TOKEN: true, MAX_TOKENS: 4096 };

    expect(validate({ s: { ...server, env } })).toEqual([]);
  });

  it('should report lists, null and a numeric value of a key-like name', () => {
    const env = { LIST: ['a'], NONE: null, API_TOKEN: 12345 };

    const messages = validate({ s: { ...server, env } });

    expect(messages.map((m) => [m.message, m.severity])).toEqual([
      ['MCP server "s": env "LIST" must be a string', 'error'],
      ['MCP server "s": env "NONE" must be a string', 'error'],
      [
        'MCP server "s": env "API_TOKEN" appears to be a secret - use { fromEnv: "VAR_NAME" } instead',
        'error',
      ],
    ]);
  });
});

describe('PS035: literal values in headers and arguments', () => {
  const remote = { transport: 'http', url: 'https://example.com/mcp' };
  const literal = (what: string): string =>
    `MCP server "s": ${what} is a literal value, which is written into the output files`;

  it('should warn for an Authorization or key-like header', () => {
    const headers = { Authorization: 'Bearer abc', 'X-Api-Key': 'abc', Accept: 'text/plain' };

    const messages = validate({ s: { ...remote, headers } });

    expect(messages.map((m) => [m.message, m.severity])).toEqual([
      [literal('header "Authorization"'), 'warning'],
      [literal('header "X-Api-Key"'), 'warning'],
    ]);
  });

  it.each(['Bearer ${TOKEN}', '${TOKEN}', 'Bearer $TOKEN', '{{token}}', ''])(
    'should accept the reference %j',
    (value) => {
      expect(validate({ s: { ...remote, headers: { Authorization: value } } })).toEqual([]);
    }
  );

  it('should warn for the value after a flag of a secret', () => {
    const messages = validate({
      s: {
        transport: 'stdio',
        command: ['run', '--token', 'abc'],
        args: ['--api-key=a=b'],
      },
    });

    expect(messages.map((m) => m.message)).toEqual([
      literal('the value of argument "--token"'),
      literal('the value of argument "--api-key"'),
    ]);
  });

  it('should not guess about other arguments', () => {
    const args = [
      '--token-file',
      'token.txt',
      '--token',
      '${TOKEN}',
      '--secret',
      '/run/secrets/a',
      '--password',
      '--verbose',
      '--max-tokens',
      '4096',
      '--private-key=./key.pem',
      'token',
      'abc',
      '--api-key',
    ];

    expect(validate({ s: { transport: 'stdio', command: ['run'], args } })).toEqual([]);
  });
});

describe('PS035: references in env', () => {
  const server = { transport: 'stdio', command: ['run'] };
  const check = (value: Value): ValidationMessage[] =>
    validate({ s: { ...server, env: { API_TOKEN: value } } });

  it.each([
    '${API_TOKEN}',
    '${env:API_TOKEN}',
    '${API_TOKEN:-}',
    '$API_TOKEN',
    'Bearer ${T}',
    'Basic $T',
    'token {{ token }}',
    '${{ secrets.COPILOT_MCP_T }}',
    '${{ vars.COPILOT_MCP_T }}',
  ])('should accept %j for a key-like name', (value) => {
    expect(check(value)).toEqual([]);
  });

  it.each([
    'sk-live-abc123${X}',
    'sk-live-abc123${',
    'sk-live-abc123{{',
    'pa${ss',
    'pa$word',
    'sk $live',
    'sk ${X}',
    '$ecretPass123',
    '${TOKEN:-sk-live-abc123}',
    '${X}sk-live-abc123',
    '${{ secrets.X }}abc',
  ])('should refuse %j as a literal', (value) => {
    expect(check(value).map((m) => m.severity)).toEqual(['error']);
  });

  it.each([123, true, null, '', 'sk-live-abc123', '1A', 'A B'])(
    'should reject %j as the name in "fromEnv", without printing it',
    (fromEnv) => {
      const messages = validate({ s: { ...server, env: { TOKEN: { fromEnv } } } });

      expect(messages.map((m) => m.message)).toEqual([
        'MCP server "s": env "TOKEN": "fromEnv" must be the name of a variable',
      ]);
    }
  );
});
