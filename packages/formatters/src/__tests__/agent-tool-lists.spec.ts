import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { parse as parseYaml } from 'yaml';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { CursorFormatter } from '../formatters/cursor.js';
import { FactoryFormatter } from '../formatters/factory.js';
import { GitHubFormatter } from '../formatters/github.js';
import { GrokFormatter } from '../formatters/grok.js';
import type { Formatter, FormatterOutput } from '../types.js';
import { createAstBuilders } from './ast-builders.js';

const { createBlock, createLoc, createProgram } = createAstBuilders('tools.prs');
const loc = createLoc(1);
const block = (value: string): Value => ({ type: 'TextContent', value, loc });

function agent(fields: Record<string, Value>): Program {
  const content = {
    type: 'ObjectContent' as const,
    properties: { helper: { description: 'd', content: 'c', ...fields } },
    loc,
  };
  return createProgram([createBlock('agents', content, 1)]);
}

function agentFile(formatter: Formatter, ast: Program): string {
  const files = (file: FormatterOutput): FormatterOutput[] => [
    file,
    ...(file.additionalFiles ?? []).flatMap(files),
  ];
  return files(formatter.format(ast, { version: 'full' })).find((file) =>
    /agents\/helper(\.agent)?\.\w+$|droids\/helper\.md$/.test(file.path)
  )!.content;
}

function frontmatter(formatter: Formatter, fields: Record<string, Value>): unknown {
  return parseYaml(agentFile(formatter, agent(fields)).split('---\n')[1]!);
}

const claude: Array<[string, () => Formatter]> = [
  ['claude', () => new ClaudeFormatter()],
  ['grok', () => new GrokFormatter()],
];

describe.each(claude)('%s tool lists', (_, formatter) => {
  it.each<[string, Value]>([
    ['a text block with one tool per line', block('Bash\nWrite')],
    ['a text block with list markers', block('- Bash\n- Write')],
    ['a string with line breaks', 'Bash\n- Write\r\n'],
    ['lines that also use commas', block('Bash,\nWrite,')],
  ])('reads %s', (_name, value) => {
    for (const field of ['tools', 'disallowedTools', 'skills', 'mcpServers']) {
      expect(frontmatter(formatter(), { [field]: value })).toMatchObject({
        [field]: ['Bash', 'Write'],
      });
    }
  });

  it('keeps plain names as they were written before', () => {
    const output = agentFile(formatter(), agent({ tools: ['Read', 'Bash(git:*, ls "a")'] }));

    expect(output).toContain(`tools: ['Read', 'Bash(git:*, ls "a")']\n`);
  });

  it('quotes an item that holds a quote, a line break or a control character', () => {
    const items = ["Bash(echo 'a')", 'a\nhooks: x', 'b\u007f'];

    for (const field of ['tools', 'disallowedTools', 'skills', 'mcpServers']) {
      const read = frontmatter(formatter(), { [field]: items }) as Record<string, unknown>;

      expect(read[field]).toEqual(items);
      expect(read).not.toHaveProperty('hooks');
      expect(agentFile(formatter(), agent({ [field]: items }))).not.toContain('\u007f');
    }
  });

  it('renames the tools of a comma separated deny list', () => {
    expect(frontmatter(formatter(), { disallowedTools: 'Execute, Write' })).toMatchObject({
      disallowedTools: ['Bash', 'Write'],
    });
  });

  it('warns about a spawn tool named in a string', () => {
    const output = formatter().format(agent({ tools: 'Read, Task' }), { version: 'full' });

    expect(output.warnings?.map(({ message }) => message).join()).toContain('tool "Task"');
  });
});

describe('a description with a delete character', () => {
  it.each([...claude, ['cursor', () => new CursorFormatter()] as const])(
    'stays valid YAML for %s',
    (_, formatter) => {
      const output = agentFile(formatter(), agent({ description: 'a\u007fb' }));

      expect(output).not.toContain('\u007f');
      expect(parseYaml(output.split('---\n')[1]!)).toMatchObject({ description: 'a\u007fb' });
    }
  );
});

describe('mcpServers written as a text block', () => {
  const servers = block('- issues\nsearch');

  it.each([
    ['claude', () => new ClaudeFormatter()],
    ['cursor', () => new CursorFormatter()],
    ['factory', () => new FactoryFormatter()],
  ] as const)('gives %s the server names', (_, formatter) => {
    expect(frontmatter(formatter(), { mcpServers: servers })).toMatchObject({
      mcpServers: ['issues', 'search'],
    });
  });

  it.each([
    ['codex', () => new CodexFormatter()],
    ['github', () => new GitHubFormatter()],
  ] as const)('writes no parser data for %s', (_, formatter) => {
    expect(agentFile(formatter(), agent({ mcpServers: servers }))).not.toMatch(/loc|TextContent/);
  });
});

describe('factory tools written on several lines', () => {
  it('writes them as a list', () => {
    expect(frontmatter(new FactoryFormatter(), { tools: block('Read\nEdit') })).toMatchObject({
      tools: ['Read', 'Edit'],
    });
  });
});

describe('a model that is not text', () => {
  it('is left out', () => {
    const output = agentFile(new CodexFormatter(), agent({ model: { name: 'gpt' } }));

    expect(output).not.toContain('model =');
  });
});

describe('codex fields that are not text', () => {
  it.each<[string, Record<string, Value>]>([
    ['no description', { description: 1 }],
    ['a content block without text', { content: { type: 'TextContent' } }],
    ['content of another kind', { content: 5 }],
    ['a tool list that is a number', { tools: 5 }],
  ])('writes the agent with %s', (_, fields) => {
    expect(agentFile(new CodexFormatter(), agent(fields))).toContain('name = "helper"');
  });

  it.each(claude)('leaves out a tool list that is a number for %s', (_, formatter) => {
    expect(frontmatter(formatter(), { tools: 5 })).not.toHaveProperty('tools');
  });

  it.each(claude)('keeps the names of a list that holds a number for %s', (_, formatter) => {
    expect(frontmatter(formatter(), { tools: ['Read', 5] })).toMatchObject({
      tools: ['Read', '5'],
    });
  });
});

describe('a tool list that mixes strings and text blocks', () => {
  const tools = ['Execute', block('Write'), block('Create')];

  it.each(claude)('renames every name for %s', (_, formatter) => {
    expect(frontmatter(formatter(), { tools, disallowedTools: tools })).toMatchObject({
      tools: ['Bash', 'Write'],
      disallowedTools: ['Bash', 'Write'],
    });
  });
});

describe('an empty github tool list', () => {
  it('is written, so that the agent gets no tool', () => {
    expect(frontmatter(new GitHubFormatter(), { tools: [] })).toMatchObject({ tools: [] });
  });
});

describe.each(claude)('a pattern over two lines for %s', (_, formatter) => {
  it('stays one tool', () => {
    const value = block('Bash(git add:*,\n git commit:*)');
    const read = frontmatter(formatter(), { tools: value, disallowedTools: value });

    expect(read).toMatchObject({
      tools: ['Bash(git add:*, git commit:*)'],
      disallowedTools: ['Bash(git add:*, git commit:*)'],
    });
  });

  it('does not swallow the next line when it is never closed', () => {
    const value = 'Bash(git\nWrite';

    expect(frontmatter(formatter(), { tools: value, disallowedTools: value })).toMatchObject({
      tools: ['Bash(git', 'Write'],
      disallowedTools: ['Bash(git', 'Write'],
    });
  });
});

describe('text block items in a list', () => {
  it.each(claude)('are renamed for %s', (_, formatter) => {
    expect(frontmatter(formatter(), { tools: [block('Execute')] })).toMatchObject({
      tools: ['Bash'],
    });
  });

  it('are renamed for factory', () => {
    const tools = ['Bash', block('Write')];

    expect(frontmatter(new FactoryFormatter(), { tools })).toMatchObject({
      tools: ['Execute', 'Create'],
    });
  });
});

describe('github tool names', () => {
  it.each<[string, Value, string[]]>([
    ['a quote', "Bash('x'), Write", ["bash('x')", 'edit']],
    ['a line break', ['a\nhooks: x'], ['a\nhooks: x']],
  ])('are quoted when they hold %s', (_, tools, expected) => {
    const read = frontmatter(new GitHubFormatter(), { tools });

    expect(read).toMatchObject({ tools: expected });
    expect(read).not.toHaveProperty('hooks');
  });
});

describe('an empty tool list that a target can not express', () => {
  const warningsOf = (formatter: Formatter, fields: Record<string, Value>): string[] =>
    (formatter.format(agent(fields), { version: 'full' }).warnings ?? [])
      .map(({ message }) => message)
      .filter((message) => message.includes('every tool'));

  it.each([...claude, ['factory', () => new FactoryFormatter()] as const])(
    'is reported for %s',
    (name, formatter) => {
      const written: Array<Record<string, Value>> = [
        { tools: [] },
        { targets: { [name]: { tools: [] } } },
      ];
      for (const fields of written) {
        expect(warningsOf(formatter(), fields)).toEqual([
          `Agent "helper": ${name} has no way to write an empty tools list, so the agent gets every tool.`,
        ]);
      }
    }
  );

  it.each([...claude, ['factory', () => new FactoryFormatter()] as const])(
    'is not reported for a list of %s with a name, or an empty deny list',
    (_, formatter) => {
      expect(warningsOf(formatter(), { tools: ['Read'], disallowedTools: [] })).toEqual([]);
    }
  );

  it('skips an agent that is not an object', () => {
    const ast = createProgram([
      createBlock(
        'agents',
        { type: 'ObjectContent' as const, properties: { note: 'text' }, loc },
        1
      ),
    ]);

    expect(new ClaudeFormatter().format(ast, { version: 'full' }).warnings ?? []).toEqual([]);
  });

  it('is not reported for github, which writes it', () => {
    expect(warningsOf(new GitHubFormatter(), { tools: [] })).toEqual([]);
  });
});

describe('codex skills that name nothing', () => {
  it.each<[Value]>([[''], [5]])('writes no skills table for %j', (skills) => {
    expect(agentFile(new CodexFormatter(), agent({ skills }))).not.toContain('[skills]');
  });

  it('writes the names of a text block', () => {
    expect(agentFile(new CodexFormatter(), agent({ skills: block('a\nb') }))).toContain(
      'config = ["a", "b"]'
    );
  });
});

describe('factory tools written as one line', () => {
  it.each(['*', 'Read: x', '"Read", Grep', '@x', 'Read # note, Grep'])(
    'keeps %j as one value',
    (tools) => {
      expect(frontmatter(new FactoryFormatter(), { tools })).toMatchObject({ tools });
    }
  );

  it('writes a plain line as before', () => {
    expect(agentFile(new FactoryFormatter(), agent({ tools: 'read-only' }))).toContain(
      'tools: read-only\n'
    );
  });
});

describe('a list item over two lines inside parentheses', () => {
  const pattern = 'Bash(a:*,\n b:*)';

  it.each([...claude, ['factory', () => new FactoryFormatter()] as const])(
    'is one line for %s',
    (_, formatter) => {
      for (const item of [pattern, block(pattern)]) {
        const read = frontmatter(formatter(), { tools: [item] }) as { tools: string[] };

        expect(read.tools).toEqual(['Bash(a:*, b:*)']);
      }
    }
  );

  it.each(claude)('is one line in the deny list of %s', (_, formatter) => {
    expect(frontmatter(formatter(), { disallowedTools: [block(pattern)] })).toMatchObject({
      disallowedTools: ['Bash(a:*, b:*)'],
    });
  });

  it('is one line for github', () => {
    expect(frontmatter(new GitHubFormatter(), { tools: [pattern] })).toMatchObject({
      tools: ['bash(a:*, b:*)'],
    });
  });
});

describe('tool names that an object has', () => {
  const names = ['constructor', 'toString', '__proto__'];

  it.each([...claude, ['factory', () => new FactoryFormatter()] as const])(
    'are kept for %s',
    (_, formatter) => {
      for (const name of names) {
        expect(frontmatter(formatter(), { tools: [name] })).toMatchObject({ tools: [name] });
        expect(agentFile(formatter(), agent({ tools: name }))).toContain(name);
      }
    }
  );

  it('are kept for github', () => {
    expect(frontmatter(new GitHubFormatter(), { tools: names })).toMatchObject({
      tools: ['constructor', 'tostring', '__proto__'],
    });
  });
});
