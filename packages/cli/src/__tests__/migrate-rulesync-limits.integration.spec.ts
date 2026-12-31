import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { compileCommand } from '../commands/compile.js';
import { migrateCommand } from '../commands/migrate.js';
import { ConsoleOutput } from '../output/console.js';

vi.mock('ora', () => ({
  default: vi.fn().mockReturnValue({
    start: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
    warn: vi.fn().mockReturnThis(),
    stop: vi.fn().mockReturnThis(),
  }),
}));

async function put(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function read(path: string): Promise<string> {
  return readFile(path, 'utf-8');
}

function config(targets: unknown, more: object = {}): Promise<void> {
  return put('rulesync.jsonc', JSON.stringify({ targets, features: ['*'], ...more }));
}

const LONG = `# ${'x'.repeat(65_536)}`;

describe('what the import of a rulesync project never makes wider', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let projectDir: string;
  let warnings: string[];
  let errors: string[];

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-rulesync-limits-'));
    process.chdir(projectDir);
    process.env['HOME'] = projectDir;
    warnings = [];
    errors = [];
    vi.spyOn(ConsoleOutput, 'warn').mockImplementation((text) => {
      warnings.push(text);
    });
    vi.spyOn(ConsoleOutput, 'error').mockImplementation((text) => {
      errors.push(text);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    process.chdir(originalCwd);
    if (originalHome === undefined) delete process.env['HOME'];
    else process.env['HOME'] = originalHome;
    await rm(projectDir, { recursive: true, force: true });
  });

  /** Everything which the migration and the compile have written */
  async function outputs(dir = '.'): Promise<string> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => !file.startsWith('.rulesync/'));
    return (await Promise.all(files.map(read))).join('\n');
  }

  function expectWarning(...parts: string[]): void {
    const text = warnings.find((warning) => parts.every((part) => warning.includes(part)));
    expect(text, `no warning with ${parts.join(', ')} in:\n${warnings.join('\n')}`).toBeDefined();
  }

  async function migrate(options: object = {}): Promise<void> {
    await migrateCommand({ static: true, ...options });
    expect(errors).toEqual([]);
    expect(process.exitCode).toBeUndefined();
  }

  async function migrateAndCompile(): Promise<void> {
    await migrate();
    await compileCommand({});
    expect(errors).toEqual([]);
  }

  describe('a header which is not understood', () => {
    it.each([
      ['a broken one', 'targets: [claudecode]\nother: ['],
      ['one over 64 KB', `targets: [claudecode]\n${LONG}`],
      ['one with targets as a text', 'targets: claudecode'],
      ['one with a number in targets', 'targets: [claudecode, 1]'],
      ['one with localRoot as a text', 'localRoot: "true"'],
      ['one with root as a number', 'root: 1'],
      ['one with globs as a table', 'globs: { a: 1 }'],
      ['one with a number in globs', 'globs: ["src/**", 42]'],
      ['one with a switch as a text', 'cursor:\n  enabled: "false"'],
      ['one with a section which is no table', 'cursor: false'],
      ['one with paths as a number', 'claudecode:\n  paths: 1'],
    ])('leaves out a rule with %s', async (_name, header) => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', `---\n${header}\n---\n\nRule of a.\n`);
      await put('.rulesync/rules/b.md', 'Rule of b.\n');

      await migrateAndCompile();

      expect(await outputs()).not.toContain('Rule of a.');
      expect(await read('CLAUDE.md')).toContain('Rule of b.');
      expectWarning('.rulesync/rules/a.md', 'left out', 'header');
    });

    it('leaves out a rule with a header which has no end', async () => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\n\nRule of a.\n');
      await put('.rulesync/rules/b.md', 'Rule of b.\n');

      await migrate();

      expect(await outputs('.promptscript')).not.toContain('Rule of a.');
      expectWarning('.rulesync/rules/a.md', 'left out');
    });

    it.each(['\uFEFF', ''])('finds a personal rule behind the mark %j and CRLF', async (mark) => {
      await config(['claudecode', 'cursor']);
      const lines = ['---', 'localRoot: true', 'x: [', '---', 'Mine.', ''];
      await put('.rulesync/rules/a.md', mark + lines.join('\r\n'));
      await put(
        '.rulesync/rules/b.md',
        `${mark}---\r\ntargets: [claudecode]\r\n---\r\nB rule.\r\n`
      );
      await put('.rulesync/rules/c.md', '---\n---\n\nRule of c.\n');

      await migrateAndCompile();

      expect(await outputs()).not.toContain('Mine.');
      expect(await read('.claude/rules/b.md')).toContain('B rule.');
      expect(await read('.cursor/rules/project.mdc')).not.toContain('B rule.');
      expect(await read('CLAUDE.md')).toContain('Rule of c.');
    });

    it('imports no output which can have the text of such a rule', async () => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\nx: [\n---\n\nRule of a.\n');
      await put('.rulesync/rules/b.md', 'Rule of b.\n');
      await put('CLAUDE.md', 'Rule of a.\n\nRule of b.\n');

      await migrate();

      expect(await outputs('.promptscript')).not.toContain('Rule of a.');
      expectWarning('were not imported', 'CLAUDE.md', 'could not be read');
    });

    it.each([
      ['commands/x.md', 'targets: claudecode'],
      ['commands/x.md', 'cursor:\n  disabled: "yes"'],
      ['subagents/x.md', 'targets: { claudecode: true }'],
      ['skills/x/SKILL.md', 'disable-model-invocation: "true"'],
      ['skills/x/SKILL.md', 'claudecode:\n  user-invocable: "false"'],
      ['skills/x/SKILL.md', 'codexcli:\n  policy:\n    allow_implicit_invocation: "no"'],
    ])('leaves out %s with %s', async (file, header) => {
      await config(['claudecode', 'cursor']);
      await put(`.rulesync/${file}`, `---\nname: x\ndescription: X\n${header}\n---\n\nText.\n`);
      await put('.rulesync/commands/y.md', 'Other.\n');

      await migrate();

      expect(await outputs('.promptscript')).not.toContain('Text.');
      expectWarning(`.rulesync/${file} was left out`, 'header');
    });

    it('takes no rule for a tool with an include which is no list', async () => {
      const rules = { include: 'style' };
      await put(
        'rulesync.jsonc',
        JSON.stringify({ targets: { claudecode: { rules }, cursor: ['*'] } })
      );
      await put('.rulesync/rules/a.md', 'Rule of a.\n');

      await migrateAndCompile();

      expect(existsSync('CLAUDE.md') ? await read('CLAUDE.md') : '').not.toContain('Rule of a.');
      expectWarning('include', 'claudecode');
    });
  });

  describe('permissions', () => {
    async function permissions(permission: unknown): Promise<Record<string, string[]>> {
      await config(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('.rulesync/permissions.json', JSON.stringify({ permission }));
      await migrate();
      const { targets } = parseYaml(await read('promptscript.yaml')) as { targets: unknown[] };
      const [claude] = targets as { claude?: { settings?: { permissions?: object } } }[];
      return (claude?.claude?.settings?.permissions ?? {}) as Record<string, string[]>;
    }

    const LOST = { 'a/${TENANT}/**': 'deny' };

    it.each([
      ['edit', 'write', 'Edit'],
      ['write', 'edit', 'Edit'],
      ['notebookedit', 'write', 'Edit'],
      ['read', 'glob', 'Read'],
      ['read', 'grep', 'Read'],
      ['mcp__docs__search', 'mcp__docs', 'mcp__'],
    ])('without a deny of %s take no allow of %s', async (lost, allowed, group) => {
      const result = await permissions({
        [allowed]: { 'src/**': 'allow', '*': 'allow' },
        [lost]: LOST,
        bash: { 'ls *': 'allow' },
      });

      expect(result).toEqual({ allow: ['Bash(ls *)'] });
      expectWarning('allow rules were not taken', group, lost);
    });

    it('says why the rules of other MCP servers are gone', async () => {
      const result = await permissions({
        mcp__docs__search: LOST,
        mcp__files__read: 'allow',
        bash: { 'ls *': 'allow' },
      });

      expect(result).toEqual({ allow: ['Bash(ls *)'] });
      expectWarning('mcp__files__read', 'mcp__docs__search', 'also removes', 'other MCP servers');
    });

    it('names the group and prints no secret', async () => {
      const result = await permissions({
        write: { 'src/**': 'allow' },
        edit: { 'x --token s3cret': 'ask' },
      });

      expect(result).toEqual({});
      expectWarning('Edit(src/**)', 'edit, write, notebookedit');
      expect(warnings.join('\n')).not.toContain('s3cret');
    });

    it('takes no allow of the own section when the shared rules are no table', async () => {
      await config(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('.rulesync/permissions.json', JSON.stringify({ permission: 'deny' }));

      await migrate();

      expectWarning('permission * "*" was not taken');
    });
  });

  describe('--files', () => {
    it.each([false, true])(
      'finds the text of a rule which was not named, with a config: %s',
      async (hasConfig) => {
        await config(['claudecode', 'cursor']);
        await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\n---\n\nPrivate rule.\n');
        await put('.rulesync/rules/b.md', 'Rule of b.\n');
        await put('CLAUDE.md', 'Private rule.\n\nExtra.\n');
        if (hasConfig) {
          await put('promptscript.yaml', 'id: demo\nsyntax: "1.6.0"\ntargets: [claude, cursor]\n');
          await put(
            '.promptscript/project.prs',
            '@meta {\n  id: "demo"\n  syntax: "1.6.0"\n}\n\n@identity {\n  """\n  Demo.\n  """\n}\n'
          );
        }

        await migrate({
          files: ['CLAUDE.md', '.rulesync/rules/b.md'],
          ...(hasConfig ? {} : { targets: ['claude', 'cursor'] }),
        });

        const text = await outputs('.promptscript');
        expect(text).toContain('Rule of b.');
        expect(text).not.toMatch(/Private rule|Extra/);
        expectWarning('were not imported after all', 'CLAUDE.md');
        expect(warnings.join('\n')).not.toContain('rules/a.md');
      }
    );

    it('takes the targets of rulesync.jsonc when the project shows no tool', async () => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');

      await migrate({ files: ['.rulesync/rules/a.md'] });

      const { targets } = parseYaml(await read('promptscript.yaml')) as { targets: unknown[] };
      expect(targets).toEqual(['claude', 'cursor']);
      expect(await outputs('.promptscript')).toContain('Rule of a.');
    });
  });

  describe('fields', () => {
    async function files(names: string[], header: string): Promise<void> {
      await config(names);
      await put('.rulesync/skills/x/SKILL.md', `---\nname: x\n${header}\n---\n\nText.\n`);
      await put('.rulesync/commands/x.md', `---\n${header}\n---\n\nText.\n`);
      await migrate();
    }

    async function headerOf(path: string): Promise<unknown> {
      return parseYaml((await read(path)).split('---')[1]!);
    }

    const METADATA =
      'description: X\nmetadata: { author: Team, version: 3 }\nclaudecode:\n  description: C\n  metadata: { version: 4 }';

    it('takes a value of Claude Code when nobody else reads the file', async () => {
      await files(['claudecode'], METADATA);

      expect(await headerOf('.promptscript/skills/x/SKILL.md')).toEqual({
        name: 'x',
        description: 'C',
        metadata: { version: '4' },
      });
      expect(await headerOf('.promptscript/commands/x.md')).toEqual({ description: 'C' });
    });

    it('gives a value of Claude Code to no other tool', async () => {
      await files(['claudecode', 'cursor'], METADATA);

      expect(await headerOf('.promptscript/skills/x/SKILL.md')).toEqual({
        name: 'x',
        description: 'X',
        metadata: { author: 'Team', version: '3' },
      });
      expect(await headerOf('.promptscript/commands/x.md')).toEqual({ description: 'X' });
      expectWarning(
        'skills/x/SKILL.md',
        'claudecode.description, claudecode.metadata',
        'one value'
      );
      expectWarning('commands/x.md', 'claudecode.description', 'one value');
    });

    it('names each key in the section of a tool', async () => {
      await files(['claudecode', 'cursor'], 'cursor:\n  color: red\n  enabled: true\nother: 1');

      expectWarning('skills/x/SKILL.md', 'not taken: cursor.color, other.');
      expectWarning('commands/x.md', 'not taken: cursor.color, other.');
    });

    it('gives a skill to no tool which would lose a limit of it', async () => {
      await files(['claudecode', 'cursor'], 'claudecode:\n  disallowed-tools: [Bash]');

      expectWarning('Only for cursor', 'skills/x/SKILL.md', 'commands/x.md');
      expectWarning('skills/x/SKILL.md', 'claudecode.disallowed-tools');
    });

    const PATHS =
      'globs: ["src/**"]\nclaudecode:\n  paths: ["lib/**"]\ncursor:\n  alwaysApply: true';

    it.each([
      ['the only tool', ['claudecode'], PATHS, 'lib/**'],
      [
        'the only one of the rule',
        ['claudecode', 'cursor'],
        `targets: [claudecode]\n${PATHS}`,
        'lib/**',
      ],
      ['one of two', ['claudecode', 'cursor'], PATHS, 'src/**'],
    ])('takes claudecode.paths when Claude Code is %s', async (_name, names, header, glob) => {
      await config(names);
      await put('.rulesync/rules/a.md', `---\n${header}\n---\n\nRule of a.\n`);

      await migrateAndCompile();

      expect(await read('.claude/rules/a.md')).toContain(glob);
      expect((await read('.claude/rules/a.md')).includes('src/**')).toBe(glob === 'src/**');
      expectWarning('rules/a.md', '"cursor.alwaysApply" was not imported');
      const text = '"claudecode.paths" was not imported';
      expect(warnings.some((warning) => warning.includes(text))).toBe(glob === 'src/**');
    });

    it('names a rule with paths of Claude Code which a prompt does not have', async () => {
      await config(['claudecode']);
      await put('.rulesync/rules/a.md', `---\n${PATHS}\n---\n\nRule of a.\n`);
      await put('.rulesync/rules/b.md', 'Rule of b.\n');
      vi.spyOn(console, 'log').mockImplementation(() => undefined);

      await migrateCommand({ llm: true });

      expectWarning('claudecode.paths', '.rulesync/rules/a.md');
    });

    it('leaves out a server with a limit which it cannot read, and names other fields', async () => {
      await config(['claudecode', 'cursor']);
      const url = 'https://example.com/mcp';
      const mcpServers = {
        region: { url, env: { REGION: 'eu' } },
        head: { command: 'x', headers: { A: 'b' }, targets: ['claudecode'] },
        listed: { url, targets: 'claudecode' },
        off: { url, enabled: 'false' },
        off2: { url, disabled: 'true' },
        tools: { url, enabledTools: 'search' },
        tools2: { url, disabledTools: [1] },
      };
      await put('.rulesync/mcp.json', JSON.stringify({ mcpServers }));

      await migrate();

      const text = await outputs('.promptscript');
      expect(text).toContain('"region"');
      expect(text).toContain('"head"');
      expect(text).not.toMatch(/"(?:listed|off2?|tools2?)"/);
      expectWarning('"region"', 'not taken: env.');
      expectWarning('"head"', 'not taken: headers.');
      for (const [name, key] of [
        ['listed', 'targets'],
        ['off', 'enabled'],
        ['off2', 'disabled'],
        ['tools', 'enabledTools'],
        ['tools2', 'disabledTools'],
      ]) {
        expectWarning(`"${name}" was left out`, `"${key}"`);
      }
    });
  });

  describe('hooks', () => {
    async function hooks(...preToolUse: object[]): Promise<string> {
      await config(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('.rulesync/hooks.json', JSON.stringify({ hooks: { preToolUse } }));
      await migrate();
      return outputs('.promptscript');
    }

    it('runs a command with its arguments as they are', async () => {
      const args = ['guard.sh', "it's", 'a  b', '`id`', '*', '"q"', '\\', ''];
      await put('show', '#!/bin/sh\nfor arg in "$@"; do printf "<%s>" "$arg"; done\n');
      await chmod('show', 0o755);

      await hooks({ command: './show', args }, { command: './show', args: [] });

      const run = (name: string): string =>
        execFileSync('/bin/sh', [`.promptscript/scripts/${name}.sh`], { encoding: 'utf-8' });
      expect(run('pre-tool-use-1')).toBe(args.map((arg) => `<${arg}>`).join(''));
      expect(run('pre-tool-use-2')).toBe('');
    });

    it.each([
      ['a variable in args', { command: 'bash', args: ['${CLAUDE_PROJECT_DIR}/guard.sh'] }, 'args'],
      ['a number in args', { command: 'bash', args: [1] }, 'args'],
      ['args as a text', { command: 'bash', args: 'guard.sh' }, 'args'],
      ['args after a shell line', { command: 'a && b', args: ['c'] }, 'args'],
      ['a secret in args', { command: 'x', args: ['--token', 's3cret'] }, 'secret'],
      ['a condition', { command: 'x', if: 'Bash(git *)' }, 'if'],
      ['a filter', { command: 'x', commandRegex: '^git' }, 'commandRegex'],
      ['variables', { command: 'x', env: { A: '1' } }, 'env'],
      ['a shell', { command: 'x', shell: 'bash' }, 'shell'],
      ['a stop at an error', { command: 'x', failClosed: true }, 'failClosed'],
      ['a switch as a text', { command: 'x', enabled: 'false' }, 'enabled'],
      ['a matcher which is no text', { command: 'x', matcher: ['Bash'] }, 'matcher'],
      ['a list with an expression', { command: 'x', matcher: 'Bash, ^mcp__.*$' }, 'matcher'],
      ['a list with a star', { command: 'x', matcher: 'Bash, *' }, 'matcher'],
    ])('leaves out a hook with %s', async (_name, hook, text) => {
      const project = await hooks(hook, { command: 'true' });

      expect(existsSync('.promptscript/scripts/pre-tool-use-1.sh')).toBe(false);
      expect(existsSync('.promptscript/scripts/pre-tool-use-2.sh')).toBe(true);
      expect(project).not.toContain('pre-tool-use-1');
      expectWarning('pre-tool-use-1 was not taken', text);
      expect(warnings.join('\n')).not.toContain('s3cret');
    });

    it('takes a hook with an empty field, and names its other fields', async () => {
      await hooks({ command: 'true', failClosed: false, env: {}, name: 'cleanup', timeout: '5' });

      expect(existsSync('.promptscript/scripts/pre-tool-use-1.sh')).toBe(true);
      expectWarning('pre-tool-use-1', 'not taken', 'name, timeout');
    });

    it.each([
      ['Bash, mcp__docs__.*', '^(?:Bash|mcp__docs__.*)$', ['Bash', 'mcp__docs__search']],
      ['Bash | mcp__docs__.*', '^(?:Bash|mcp__docs__.*)$', ['Bash', 'mcp__docs__search']],
      ['mcp__a{1,2}__.*', 'mcp__a{1,2}__.*', ['mcp__aa__x']],
      ['mcp__[a,b]__.*', 'mcp__[a,b]__.*', ['mcp__a__x']],
    ])('writes the matcher %s so that it can match', async (matcher, expected, names) => {
      const project = await hooks({ command: 'true', matcher });

      expect(project).toContain(`matcher: "${expected}"`);
      for (const name of names) expect(name).toMatch(new RegExp(expected));
    });

    it('keeps all hooks off for a switch which it cannot read', async () => {
      await config(['claudecode', 'codexcli']);
      const stop = [{ command: 'true' }];
      const json = { hooks: { stop }, claudecode: { disableAllHooks: 'true' } };
      await put('.rulesync/hooks.json', JSON.stringify(json));

      await migrate();

      expect(await outputs('.promptscript')).toContain('claude: { enabled: false }');
    });
  });

  it('gives a name only to an entry which is imported', async () => {
    await config(['claudecode']);
    await put('.rulesync/commands/a-b.md', '---\ntargets: [cursor]\n---\n\nFor Cursor.\n');
    await put('.rulesync/commands/a/b.md', '---\ntargets: [claudecode]\n---\n\nFor Claude.\n');
    await put(
      '.rulesync/skills/one/s/SKILL.md',
      '---\nname: s\ntargets: [cursor]\n---\n\nFor Cursor.\n'
    );
    await put('.rulesync/skills/two/s/SKILL.md', '---\nname: s\n---\n\nFor Claude.\n');

    await migrate();

    expect(await read('.promptscript/commands/a-b.md')).toContain('For Claude.');
    expect(await read('.promptscript/skills/s/SKILL.md')).toContain('For Claude.');
    expect(warnings.join('\n')).not.toContain('has the same name');
  });

  describe('files which rulesync can have written', () => {
    beforeEach(async () => {
      await config(['copilot', 'claudecode']);
      await put(
        '.rulesync/rules/a.md',
        '---\nglobs: ["src/**", "lib/**"]\n---\n\nUse strict mode.\n'
      );
      await put('.rulesync/rules/b.md', 'Rule of b.\n');
    });

    it.each([
      ['applyTo: "test/**"', true],
      ['applyTo: "src/**"', true],
      ['applyTo: "**"', true],
      ['applyTo: "lib/**,src/**"', false],
      ['applyTo: "src/**, lib/**"', false],
    ])('compares also the files which a rule is for: %s', async (header, isOwn) => {
      const file = '.github/instructions/strict.instructions.md';
      await put(file, `---\n${header}\n---\n\nUse strict mode.\n`);

      await migrate();

      const text = await outputs('.promptscript');
      expect(text.split('Use strict mode.')).toHaveLength(isOwn ? 3 : 2);
      expect(warnings.some((it) => it.includes('were imported') && it.includes(file))).toBe(isOwn);
    });

    it('keeps an indented line after the list of the rules', async () => {
      await put(
        'AGENTS.md',
        'Please also reference the following rules as needed.\n\nrules[1]:\n' +
          '  - path: @.codex/memories/a.md\n    applyTo[1]: src/**\n\n' +
          '    Run pnpm test before merging.\n\nRule of b.\n'
      );

      await migrate();

      expect(await outputs('.promptscript')).toContain('Run pnpm test before merging.');
      expectWarning('were imported', 'AGENTS.md');
    });
  });

  it('migrates a project which has commands and no rules', async () => {
    await config(['*'], { features: ['commands'] });
    await put('.claude/settings.json', '{}');
    await put('.rulesync/commands/fmt.md', 'Format it.\n');

    await migrate();

    expect(await read('.promptscript/commands/fmt.md')).toBe('Format it.\n');
    expect(warnings.join('\n')).not.toContain('not on in rulesync.jsonc');
  });

  it('takes a copy with other line ends for the same, but no binary file', async () => {
    await config(['claudecode']);
    await put('.rulesync/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nText.\n');
    await put('.rulesync/skills/s/readme.md', 'Hi\n');
    await put('.promptscript/skills/s/readme.md', 'Hi\r\n');

    await migrate();

    expect(await read('.promptscript/skills/s/readme.md')).toBe('Hi\r\n');

    await put('.rulesync/skills/s/data.bin', Buffer.from([0xff, 0x0a, 0x00]));
    await put('.promptscript/skills/s/data.bin', Buffer.from([0xff, 0x0d, 0x0a, 0x00]));
    await migrateCommand({ static: true });

    expect(errors.join('\n')).toContain('data.bin');
    expect(errors.join('\n')).not.toContain('readme.md');
  });
});
