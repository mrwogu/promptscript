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
      mcp_servers: { s: { command: ['run', text], env: { KEY: text } } },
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
