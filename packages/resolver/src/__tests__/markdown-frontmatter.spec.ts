import { describe, expect, it } from 'vitest';
import {
  agentPropsFromFrontmatter,
  commandPropsFromFrontmatter,
  readTargetList,
  readToolsField,
} from '../markdown-frontmatter.js';
import { parseMarkdownFrontmatter } from '../skills.js';

const FILE = 'agents/test.md';

describe('readToolsField', () => {
  it('should skip empty values', () => {
    expect(readToolsField(undefined, 'tools', FILE)).toBeUndefined();
    expect(readToolsField(null, 'tools', FILE)).toBeUndefined();
    expect(readToolsField('  ', 'tools', FILE)).toBeUndefined();
  });

  it('should drop blank list items and trim names', () => {
    expect(readToolsField([' Read ', '', 'Grep'], 'tools', FILE)).toEqual(['Read', 'Grep']);
  });

  it('should drop empty parts of a comma separated string', () => {
    expect(readToolsField('Read, , Grep,', 'tools', FILE)).toEqual(['Read', 'Grep']);
  });

  it('should fail on a value that is not a string or a list', () => {
    expect(() => readToolsField(42, 'tools', FILE)).toThrow(
      /tools must be a list of tool names or a comma separated string, found a number/
    );
  });
});

describe('readTargetList', () => {
  it.each([
    ['no field', {}, undefined],
    ['an empty field', { 'only-for': null }, []],
    ['one name', { 'only-for': ' claude ' }, ['claude']],
    ['names with commas', { 'only-for': 'claude, cursor' }, ['claude', 'cursor']],
    ['a list', { 'only-for': ['claude', ''] }, ['claude']],
  ])('should read %s', (_name, fields, expected) => {
    expect(readTargetList(fields)).toEqual(expected);
  });

  it.each([[5], [['claude', 5]], [{ claude: true }]])(
    'should name no target for %j, which the validator reports',
    (value) => {
      expect(readTargetList({ 'only-for': value })).toEqual([]);
    }
  );

  it('should give the list to agents and commands', () => {
    const fields = { description: 'x', 'only-for': 'claude' };

    expect(agentPropsFromFrontmatter(fields, FILE)).toHaveProperty('onlyFor', ['claude']);
    expect(commandPropsFromFrontmatter(fields, FILE)).toHaveProperty('onlyFor', ['claude']);
  });
});

describe('agentPropsFromFrontmatter', () => {
  it('should copy known string, list and flag fields', () => {
    const props = agentPropsFromFrontmatter(
      {
        description: '  Reviews code  ',
        model: 'sonnet',
        memory: 'project',
        disallowedTools: 'Write',
        skills: ['review', 'lint'],
        mcpServers: 'github, jira',
        maxTurns: 12,
        background: true,
        isolation: 'worktree',
      },
      FILE
    );

    expect(props).toEqual({
      description: 'Reviews code',
      model: 'sonnet',
      memory: 'project',
      isolation: 'worktree',
      disallowedTools: ['Write'],
      skills: ['review', 'lint'],
      mcpServers: ['github', 'jira'],
      maxTurns: 12,
      background: true,
    });
  });

  it('should turn numbers and booleans in string fields into strings', () => {
    const props = agentPropsFromFrontmatter({ description: 'D', model: 4, memory: false }, FILE);
    expect(props['model']).toBe('4');
    expect(props['memory']).toBe('false');
  });

  it('should skip a blank description and ignore a non numeric maxTurns', () => {
    const props = agentPropsFromFrontmatter(
      { description: '  ', maxTurns: 'many', background: 'yes' },
      FILE
    );
    expect(props).toEqual({});
  });

  it('should fail on a string field with a mapping', () => {
    expect(() => agentPropsFromFrontmatter({ description: { text: 'x' } }, FILE)).toThrow(
      /description must be a string/
    );
  });

  it.each([
    [
      { mcpServers: [{ api: { url: 'https://example.com' } }] },
      'Agent field mcpServers must be a list of MCP server names, found a mapping as item 1',
    ],
    [
      { mcpServers: { api: { url: 'https://example.com' } } },
      'Agent field mcpServers must be a list of MCP server names or a comma separated string, found a mapping',
    ],
    [
      { skills: ['review', ['q7w8e9r0']] },
      'Agent field skills must be a list of skill names, found a list as item 2',
    ],
    [{ model: ['q7w8e9r0'] }, 'Agent field model must be a string, found a list'],
    [
      { targets: 'q7w8e9r0' },
      'Agent field targets must be a mapping of target name to overrides, found a text',
    ],
    [
      { targets: { claude: 'q7w8e9r0' } },
      'Agent field targets.claude must be a mapping, found a text',
    ],
    [
      { targets: { claude: { tools: { q7w8e9r0: true } } } },
      'Agent field targets.claude.tools must be a list of tool names or a comma separated string, found a mapping',
    ],
  ])('should name the field and the kind of the value for %j', (fields, message) => {
    expect(() => agentPropsFromFrontmatter(fields, FILE)).toThrow(
      expect.objectContaining({ code: 'PS2000', message: expect.stringMatching(message + '$') })
    );
  });

  it('should fail on targets that are not a mapping', () => {
    expect(() => agentPropsFromFrontmatter({ targets: ['claude'] }, FILE)).toThrow(
      /targets must be a mapping of target name to overrides/
    );
    expect(() => agentPropsFromFrontmatter({ targets: { claude: 'sonnet' } }, FILE)).toThrow(
      /targets.claude must be a mapping/
    );
  });

  it('should keep only known override fields and skip empty ones', () => {
    const props = agentPropsFromFrontmatter(
      {
        targets: {
          factory: { model: 'inherit', reasoningEffort: null, disallowedTools: 'Execute' },
          claude: { color: 'red' },
        },
      },
      FILE
    );
    expect(props['targets']).toEqual({
      factory: { model: 'inherit', disallowedTools: 'Execute' },
      claude: {},
    });
  });
});

describe('commandPropsFromFrontmatter', () => {
  it('should map command fields to shortcut properties', () => {
    expect(
      commandPropsFromFrontmatter(
        {
          description: 'Run tests',
          'argument-hint': '[pattern]',
          'allowed-tools': 'Bash(pnpm test:*)',
          model: 'haiku',
        },
        FILE
      )
    ).toEqual({
      description: 'Run tests',
      argumentHint: '[pattern]',
      allowedTools: ['Bash(pnpm test:*)'],
      model: 'haiku',
    });
  });

  it('should leave out missing fields', () => {
    expect(commandPropsFromFrontmatter({}, FILE)).toEqual({});
  });
});

describe('only-for in frontmatter which is not valid YAML', () => {
  const read = (line: string): unknown =>
    parseMarkdownFrontmatter(
      `---\nname: found\ndescription: Use when: yes\n${line}\n---\nBody.`,
      FILE
    )?.fields['only-for'];

  it.each([
    ['a plain key', 'only-for: [claude]', ['claude']],
    ['a quoted key', '"only-for": [claude]', ['claude']],
    ['a key in single quotes', "'only-for': claude", 'claude'],
    ['a space before the colon', 'only-for : ["claude", cursor]', ['claude', 'cursor']],
    ['a comment', 'only-for: [claude] # why', ['claude']],
    ['no value', 'only-for:', null],
  ])('should be read with %s', (_name, line, expected) => {
    expect(read(line)).toEqual(expected);
  });

  it.each([
    ['a list which does not end', 'only-for: [claude'],
    ['an explicit key', '? only-for\n: claude'],
    ['a flow mapping', '{only-for: claude}'],
    ['a block list', '"only-for":\n- claude'],
  ])('should stop the build for %s', (_name, line) => {
    expect(() => read(line)).toThrow(/YAML parse error/);
  });

  it('should not stop a file which only has the words in a text', () => {
    expect(read('model: only-for: x')).toBeUndefined();
  });
});

describe('parseMarkdownFrontmatter', () => {
  it('should return null without frontmatter', () => {
    expect(parseMarkdownFrontmatter('# Just markdown', FILE)).toBeNull();
  });

  it('should read simple lines when the YAML is invalid', () => {
    const parsed = parseMarkdownFrontmatter(
      [
        '---',
        '# a comment',
        'description: Use when: tests fail',
        '',
        'tools: [\'Read\', "Grep"]',
        "model: 'sonnet'",
        'empty:',
        'stray line',
        '---',
        'Body.',
      ].join('\n'),
      FILE
    );

    expect(parsed).toEqual({
      fields: {
        description: 'Use when: tests fail',
        tools: ['Read', 'Grep'],
        model: 'sonnet',
        empty: null,
      },
      body: 'Body.',
    });
  });

  it('should warn when it falls back to the line reader', () => {
    const warnings: string[] = [];
    const logger = {
      verbose: () => undefined,
      debug: () => undefined,
      warn: (message: string) => warnings.push(message),
    };

    parseMarkdownFrontmatter('---\ndescription: a: b\n---\nBody.', FILE, logger);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(`${FILE}: frontmatter is not valid YAML`);
  });

  it('should fail when invalid YAML has a list item at column 0', () => {
    expect(() =>
      parseMarkdownFrontmatter('---\ndescription: a: b\ntools:\n- Read\n---\nBody.', FILE)
    ).toThrow(/YAML parse error/);
  });
});
