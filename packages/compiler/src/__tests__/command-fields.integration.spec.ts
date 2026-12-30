import { join } from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const TEXTS = [
  'It\'s "x"',
  String.raw`Match \d in C:\new`,
  String.raw`ends with \ `,
  'say """x""" and """"',
  "say '''y'''",
  'one\ntwo',
  'one\\\ntwo',
  'one\rtwo',
  'a\tb',
  'a\u0007b\u007fc',
  'ends with "',
];

afterEach(removeTempProjects);

/** A quoted PromptScript string, which knows the escapes of JSON but not `\u`. */
function quoted(value: string): string {
  return JSON.stringify(value).replaceAll(/\\u([0-9a-f]{4})|\x7f/g, (match, code?: string) =>
    code ? String.fromCodePoint(Number.parseInt(code, 16)) : match
  );
}

async function compile(name: string, source: string): Promise<(path: string) => string> {
  const root = createTempProject({
    'project.prs': `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n${source}\n`,
  });
  const compiler = createProjectCompiler(root, [{ name, config: { version: 'full' } }]);
  const { outputs, errors } = await compiler.compile(join(root, 'project.prs'));
  expect(errors).toEqual([]);
  return (path) => outputs.get(path)?.content ?? '';
}

function frontmatter(content: string): unknown {
  return parseYaml(/^---\n([\s\S]*?)\n---\n/.exec(content)?.[1] ?? '');
}

describe('text in TOML files', () => {
  it.each(TEXTS)('keeps %j in a gemini command', async (text) => {
    const value = quoted(text);

    const read = await compile(
      'gemini',
      `@shortcuts { "/ask": { prompt: true description: ${value} content: ${value} } }`
    );

    expect(parseToml(read('.gemini/commands/ask.toml'))).toEqual({
      description: text.trim(),
      prompt: `${text.trimEnd()}\n`,
    });
  });

  it.each(TEXTS)('keeps %j in a codex agent', async (text) => {
    const value = quoted(text);

    const read = await compile(
      'codex',
      `@agents { a: { description: ${value} content: ${value} } }`
    );

    expect(parseToml(read('.codex/agents/a.toml'))).toMatchObject({
      description: text,
    });
  });

  it.each(TEXTS)('keeps %j in the MCP servers of openhands', async (text) => {
    const value = quoted(text);

    const read = await compile(
      'openhands',
      `@mcpServers { s: { transport: "stdio" command: ["run", ${value}] env: { KEY: ${value} } } }`
    );

    expect(parseToml(read('.openhands/mcp_config.toml'))).toMatchObject({
      mcp_servers: { s: { command: 'run', args: [text], env: { KEY: text } } },
    });
  });
});

describe('command fields in frontmatter', () => {
  const HINTS = ["<file's name>", 'It\'s "x"', String.raw`It's C:\new`, 'one\ntwo', 'a\n---\nb'];

  it.each(HINTS)('keeps the argument hint %j', async (hint) => {
    const source = `@skills { s: { description: "Review" argumentHint: ${quoted(hint)} content: "Body." } }`;

    const claude = await compile('claude', source);
    const github = await compile('github', source);

    expect(frontmatter(claude('.claude/skills/s/SKILL.md'))).toMatchObject({
      'argument-hint': hint,
    });
    expect(frontmatter(github('.github/skills/s/SKILL.md'))).toMatchObject({
      'argument-hint': hint,
    });
  });

  it('keeps the name of a claude skill with an apostrophe', async () => {
    const read = await compile(
      'claude',
      `@skills { "it's": { description: "Review" content: "Body." } }`
    );

    expect(frontmatter(read(".claude/skills/it's/SKILL.md"))).toMatchObject({ name: "it's" });
  });

  it.each([
    ['claude', '.claude/skills/s/SKILL.md', '<path>', "'<path>'"],
    ['github', '.github/skills/s/SKILL.md', '<path>', "'<path>'"],
    ['github', '.github/skills/s/SKILL.md', "<file's name>", `"<file's name>"`],
  ])('writes the %s hint %s %j as before', async (name, path, hint, written) => {
    const source = `@skills { s: { description: "Review" argumentHint: ${quoted(hint)} content: "Body." } }`;

    const read = await compile(name, source);

    expect(read(path)).toContain(`\nargument-hint: ${written}\n`);
  });
});

describe('descriptions of commands and agents', () => {
  it.each(['a\u007fb', 'a\u0085b', 'a\u0007"b"'])(
    'escapes %j in a claude command',
    async (text) => {
      const read = await compile(
        'claude',
        `@shortcuts { "/ask": { prompt: true description: ${quoted(text)} content: "Ask." } }`
      );
      const content = read('.claude/commands/ask.md');

      expect(content).not.toMatch(/(?![\t\n])\p{Cc}/u);
      expect(frontmatter(content)).toMatchObject({ description: text });
    }
  );

  it.each([
    'yes',
    'off',
    '1:20',
    '1_000',
    '0b10',
    '2024-01-01',
    '=',
    '<<',
    'a\tb',
    'Use yes or no',
    'Version 1:20',
  ])('keeps the github agent description %j a string', async (text) => {
    const read = await compile(
      'github',
      `@agents { a: { description: ${quoted(text)} content: "Body." } }`
    );
    const line = /^description: (.*)$/m.exec(read('.github/agents/a.md'))?.[1];

    const plain = text === 'Use yes or no' || text === 'Version 1:20';
    expect(line === text).toBe(plain);
    expect(parseYaml(`key: ${line}`, { version: '1.1' })).toEqual({ key: text });
  });
});

describe('keys in TOML files', () => {
  const SERVERS = `@mcpServers {
  "team.fs": { transport: "stdio" command: ["run"] env: { "MY KEY": "1" "a.b": "2" PLAIN_KEY: "3" } }
  web: { transport: "http" url: "https://example.com" headers: { "X.Y": "4" } }
}`;
  const EXPECTED = {
    'team.fs': { env: { 'MY KEY': '1', 'a.b': '2', PLAIN_KEY: '3' } },
    web: { headers: { 'X.Y': '4' } },
  };

  it('keeps the names of MCP servers and their keys for openhands', async () => {
    const read = await compile('openhands', SERVERS);
    const content = read('.openhands/mcp_config.toml');

    expect(parseToml(content)).toMatchObject({ mcp_servers: EXPECTED });
    expect(content).toContain('[mcp_servers.web]');
    expect(content).toContain('PLAIN_KEY = "3"');
  });

  it('keeps them in the tables of a codex agent', async () => {
    const read = await compile(
      'codex',
      `${SERVERS}\n@agents { a: { description: "A" mcpServers: ["team.fs", "web"] content: "B." } }`
    );

    expect(parseToml(read('.codex/agents/a.toml'))).toMatchObject({
      mcp_servers: { ...EXPECTED, web: { http_headers: { 'X.Y': '4' } } },
    });
  });

  it('keeps the keys of an inline server of a codex agent', async () => {
    const read = await compile(
      'codex',
      `@agents { a: { description: "A" content: "B."
  mcpServers: { "my server": { command: "run" env: { "MY KEY": "1" "a.b": "2" } } } } }`
    );

    expect(parseToml(read('.codex/agents/a.toml'))).toMatchObject({
      mcp_servers: { 'my server': { env: { 'MY KEY': '1', 'a.b': '2' } } },
    });
  });
});

/** The frontmatter as a YAML 1.1 reader and a YAML 1.2 reader take it. */
function expectFrontmatter(content: string, expected: Record<string, unknown>): void {
  const text = /^---\n([\s\S]*?)\n---\n/.exec(content)?.[1] ?? '';
  for (const version of ['1.1', '1.2'] as const) {
    expect(parseYaml(text, { version })).toMatchObject(expected);
  }
}

describe('unquoted fields in frontmatter', () => {
  const TOOLS = ['*', '&a', 'a #b', 'Bash(echo: x)', '[x]', 'yes', '=', 'Bash(git:*)', 'Read'];

  it('keeps the allowed tools of a claude skill', async () => {
    const list = TOOLS.map((tool) => quoted(tool)).join(', ');

    const read = await compile(
      'claude',
      `@skills { s: { description: "D" allowedTools: [${list}] content: "B." } }`
    );
    const content = read('.claude/skills/s/SKILL.md');

    expectFrontmatter(content, { 'allowed-tools': TOOLS });
    expect(content).toContain('\n  - Bash(git:*)\n  - Read\n');
  });

  const NAMES = ['yes', '2024-01-01', '[x]', 'a #b', 'plain-name'];

  it.each(NAMES)('keeps the name %j', async (name) => {
    const key = quoted(name);
    const source = `@skills { ${key}: { description: "D" content: "B." } }
@agents { ${key}: { description: "D" content: "B." } }`;

    const claude = await compile('claude', source);
    const github = await compile('github', source);
    const factory = await compile('factory', source);
    const cursor = await compile('cursor', source);

    const files = [
      claude(`.claude/agents/${name}.md`),
      github(`.github/skills/${name}/SKILL.md`),
      github(`.github/agents/${name}.md`),
      factory(`.factory/droids/${name}.md`),
      cursor(`.cursor/agents/${name}.md`),
    ];
    for (const content of files) {
      expectFrontmatter(content, { name });
      if (name === 'plain-name') expect(content).toContain('\nname: plain-name\n');
    }
  });

  it.each(['yes', 'a #b', '[x]', 'plain-name'])('keeps the agent %j', async (agent) => {
    const value = quoted(agent);

    const claude = await compile(
      'claude',
      `@skills { s: { description: "D" agent: ${value} content: "B." } }`
    );
    const factory = await compile(
      'factory',
      `@shortcuts { "/ask": { prompt: true description: "D" agent: ${value} content: "Ask."
  handoffs: [{ label: "Go" agent: ${value} }] } }`
    );
    const github = await compile(
      'github',
      `@shortcuts { "/ask": { prompt: true description: "D" content: "Ask."
  handoffs: [{ label: "Go" agent: ${value} }] } }`
    );

    expectFrontmatter(claude('.claude/skills/s/SKILL.md'), { agent });
    expectFrontmatter(factory('.factory/commands/ask.md'), { agent, handoffs: [{ agent }] });
    expectFrontmatter(github('.github/prompts/ask.prompt.md'), { handoffs: [{ agent }] });
  });

  it.each(['=', '<<'])('quotes %j for PyYAML where quotes are optional', async (text) => {
    const value = quoted(text);

    const claude = await compile(
      'claude',
      `@agents { a: { description: ${value} content: "B." } }`
    );
    const factory = await compile(
      'factory',
      `@agents { a: { description: "D" tools: ${value} content: "B." } }
@shortcuts { "/ask": { prompt: true description: "D" argumentHint: ${value} content: "Ask." } }`
    );

    expect(claude('.claude/agents/a.md')).toContain(`\ndescription: '${text}'\n`);
    expect(factory('.factory/droids/a.md')).toContain(`\ntools: '${text}'\n`);
    expect(factory('.factory/commands/ask.md')).toContain(`\nargument-hint: '${text}'\n`);
  });
});

describe('fields of github files', () => {
  it.each(["it's", 'it\'s "x"', 'one\ntwo'])('keeps the tool %j of a prompt file', async (tool) => {
    const read = await compile(
      'github',
      `@shortcuts { "/ask": { prompt: true description: "D" tools: ["Read", ${quoted(tool)}] content: "Ask." } }`
    );

    expectFrontmatter(read('.github/prompts/ask.prompt.md'), { tools: ['read', tool] });
  });

  it('keeps the values of the servers strings', async () => {
    const read = await compile(
      'github',
      `@agents { a: { description: "A" mcpServers: ["docs"] content: "B." } }
@mcpServers { docs: { transport: "stdio" command: ["true", "8080", "-y", "a\\nb"]
  env: { "1": "1" "MY KEY": "yes" DAY: "2024-01-01" NAME: "plain" } } }`
    );
    const content = read('.github/agents/a.md');

    expectFrontmatter(content, {
      'mcp-servers': {
        docs: {
          command: 'true',
          args: ['8080', '-y', 'a\nb'],
          env: { '1': '1', 'MY KEY': 'yes', DAY: '2024-01-01', NAME: 'plain' },
        },
      },
    });
    expect(content).toContain('\n      NAME: plain\n');
    expect(content).toContain('\n      - -y\n');
  });

  it.each(['It\'s "x"', String.raw`It's C:\new`, 'one\ntwo', 'a\n---\nb', 'Go', "it's"])(
    'keeps the handoff text %j',
    async (text) => {
      const value = quoted(text);

      const read = await compile(
        'github',
        `@shortcuts { "/ask": { prompt: true description: "D" content: "Ask."
  handoffs: [{ label: ${value} agent: "helper" prompt: ${value} }] } }`
      );

      expectFrontmatter(read('.github/prompts/ask.prompt.md'), {
        handoffs: [{ label: text, prompt: text }],
      });
    }
  );
});
