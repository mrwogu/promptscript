import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { compileCommand } from '../commands/compile.js';
import { importCommand } from '../commands/import.js';
import { migrateCommand } from '../commands/migrate.js';
import * as userConfig from '../config/user-config.js';
import { ConsoleOutput } from '../output/console.js';

vi.mock('../config/user-config.js', { spy: true });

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
      .map((entry) => join(entry.parentPath, entry.name).replaceAll('\\', '/'))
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

    it('imports no output also when a rule was left out', async () => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\nx: [\n---\n\nRule of a.\n');
      await put('.rulesync/rules/b.md', 'Rule of b.\n');
      await put('CLAUDE.md', 'Rule of a.\n\nRule of b.\n');

      await migrate();

      expect(await outputs('.promptscript')).not.toContain('Rule of a.');
      expectWarning('Not imported, because rulesync writes it: CLAUDE.md.');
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
      'takes a named output as it is, with a config: %s',
      async (hasConfig) => {
        await config(['claudecode', 'cursor']);
        await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\n---\n\nPrivate rule.\n');
        await put('.rulesync/rules/b.md', 'Rule of b.\n');
        await put('CLAUDE.md', 'Extra.\n');
        if (hasConfig) {
          await put('promptscript.yaml', 'id: demo\nsyntax: "1.6.0"\ntargets: [claude, cursor]\n');
          await put('.promptscript/project.prs', '@meta {\n  id: "demo"\n  syntax: "1.6.0"\n}\n');
        }

        await migrate({
          files: ['CLAUDE.md', '.rulesync/rules/b.md'],
          ...(hasConfig ? {} : { targets: ['claude', 'cursor'] }),
        });

        const text = await outputs('.promptscript');
        expect(text).toContain('Rule of b.');
        expect(text).toContain('Extra.');
        expect(text).not.toContain('Private rule');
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

    it('takes only the shared fields and names those of a section', async () => {
      const header =
        'description: X\nmetadata: { author: Team, version: 3 }\nother: 1\ncursor:\n  enabled: true\n' +
        'claudecode:\n  description: C\n  model: opus\n  metadata: { version: 4 }';
      await files(['claudecode'], header);

      expect(await headerOf('.promptscript/skills/x/SKILL.md')).toEqual({
        name: 'x',
        description: 'X',
        metadata: { author: 'Team', version: '3' },
      });
      expect(await headerOf('.promptscript/commands/x.md')).toEqual({ description: 'X' });
      const lost = 'other, claudecode.description, claudecode.model, claudecode.metadata.';
      expectWarning('skills/x/SKILL.md', `not taken: ${lost}`);
      expectWarning('commands/x.md', lost);
    });

    it.each(['globs: ["lib/**"]', 'alwaysApply: false', 'channel: loop', 'trigger: manual'])(
      'gives a rule not to the tool with its own %s',
      async (field) => {
        await config(['cursor']);
        await put('.rulesync/rules/a.md', `---\ncursor:\n  ${field}\n---\n\nRule of a.\n`);
        await put('.rulesync/rules/b.md', 'Rule of b.\n');

        await migrate();

        expect(await outputs('.promptscript')).not.toContain('Rule of a.');
        expectWarning('These rules were left out', 'rules/a.md (not for cursor)');
      }
    );

    it('uses no section of a file which rulesync has fetched, and names it', async () => {
      await config(['claudecode']);
      const header = 'claudecode:\n  allowed-tools: [Bash]\n  enabled: false';
      await put('.rulesync/commands/.curated/c.md', `---\n${header}\n---\n\nCommand.\n`);
      await put(
        '.rulesync/skills/.curated/s/SKILL.md',
        `---\nname: s\ndescription: S\n${header}\n---\n\nSkill.\n`
      );

      await migrate();

      expect(await read('.promptscript/commands/c.md')).toContain('Command.');
      expect(await outputs('.promptscript/skills/s')).toContain('Skill.');
      expect(await read('.promptscript/commands/c.md')).not.toContain('Bash');
      expect(await outputs('.promptscript/skills/s')).not.toContain('Bash');
      expectWarning('commands/.curated/c.md: rulesync does not use these sections', 'claudecode.');
      expectWarning('skills/.curated/s/SKILL.md: rulesync does not use', 'claudecode.');
    });

    it('gives a skill to no tool which would lose a limit of it', async () => {
      await files(['claudecode', 'cursor'], 'claudecode:\n  disallowed-tools: [Bash]');

      expectWarning('Only for cursor', 'skills/x/SKILL.md', 'commands/x.md');
      expectWarning('skills/x/SKILL.md', 'claudecode.disallowed-tools');
    });

    it.each([
      ['lib/**', false],
      ['src/**', true],
      ['**', true],
      ['*', false],
    ])('gives a rule to Claude Code with its own paths %s: %s', async (glob, isKept) => {
      await config(['claudecode', 'cursor']);
      const header = `globs: ["src/**"]\nclaudecode:\n  paths: ["${glob}"]`;
      await put('.rulesync/rules/a.md', `---\n${header}\n---\n\nRule of a.\n`);

      await migrateAndCompile();

      expect(existsSync('.claude/rules/a.md')).toBe(isKept);
      expect(await read('.cursor/rules/a.mdc')).toContain('src/**');
      expectWarning('rules/a.md', '"claudecode.paths" was not imported');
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

    // Windows has no /bin/sh
    it.skipIf(process.platform === 'win32')('runs a command with its arguments', async () => {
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

  describe('files which rulesync writes', () => {
    it.each([
      ['also with the root rule and own paths', 'claudecode:\n  paths: ["src/**"]', ['*']],
      ['also of a rule for a folder', 'agentsmd:\n  subprojectPath: app', ['*']],
      ['also when only another feature is on', 'targets: [claudecode]', ['skills']],
    ])('are not imported, %s', async (_name, header, features) => {
      await config(['claudecode', 'codexcli'], { features });
      await put('.rulesync/rules/a.md', `---\n${header}\n---\n\nRule of a.\n`);
      await put('.rulesync/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nSkill.\n');
      await put('AGENTS.md', 'Rule of a.\n');
      await put('CLAUDE.md', 'Rule of a.\n');

      await migrate();

      expectWarning('Not imported, because rulesync writes them: ', 'AGENTS.md', 'CLAUDE.md');
      const text = await outputs('.promptscript');
      expect(text.split('Rule of a.').length).toBeLessThan(3);
      if (features[0] === 'skills') expect(text).not.toContain('Rule of a.');
    });

    it('are all left out when rulesync.jsonc names no tools', async () => {
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      for (const file of [
        'CLAUDE.md',
        'GEMINI.md',
        '.goosehints',
        '.github/copilot-instructions.md',
      ]) {
        await put(file, 'Old.\n');
      }

      await migrate({ targets: ['claude'] });

      expect(await outputs('.promptscript')).not.toContain('Old.');
      expectWarning(
        'writes them',
        'CLAUDE.md',
        'GEMINI.md',
        '.goosehints',
        '.github/copilot-instructions.md'
      );
    });

    it('stay the text of the user in a project without rules of rulesync', async () => {
      await config(['claudecode']);
      await put('.rulesync/commands/c.md', 'Run.\n');
      await put('CLAUDE.md', 'My text.\n');

      await migrate();

      expect(await outputs('.promptscript')).toContain('My text.');
    });

    it('come in with the command of the message, and no migrated file changes', async () => {
      await config(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('CLAUDE.md', 'Rule of a.\n\nMy text.\n');
      await migrate();
      const before = await outputs('.promptscript/migrated');
      const text = warnings.join('\n').replaceAll('<name>', 'own');
      const output = /run: prs import <file> --output (\S+)\. /.exec(text)![1]!;
      const use = /line "(@use [^"]+)"/.exec(text)![1]!;
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

      await importCommand('CLAUDE.md', { output });
      log.mockRestore();
      const entry = '.promptscript/project.prs';
      await put(entry, `${await read(entry)}\n${use}\n`);
      await compileCommand({ force: true });

      expect(errors).toEqual([]);
      expect(process.exitCode).toBeUndefined();
      expect(await outputs('.promptscript/migrated')).toBe(before);
      expect(await read('CLAUDE.md')).toContain('My text.');
    });
  });

  it('names each file of rulesync which it does not read', async () => {
    await config(['claudecode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    const others = [
      // The name is the start of one which is in another message
      '.rulesync/commands/bad',
      '.rulesync/commands/format.txt',
      '.rulesync/mcp.json',
      '.rulesync/rules/x.mdx',
      '.rulesync/subagents/a.MD',
    ];
    for (const file of others) await put(file, '{}');
    await put('.rulesync/mcp.jsonc', '{"mcpServers":{}}');
    await put('.rulesync/commands/bad.md', '---\nx: [\n---\n\nText.\n');
    await put('.rulesync/hooks.json', '{"hooks":{"stop":{"command":"true"}}}');

    await migrate();

    for (const file of others) expectWarning('not read', file);
    expectWarning('The hooks of stop were not taken', 'no list');
    const unread = warnings.find((text) => text.startsWith('These files were not read'));
    expect(unread).not.toMatch(/rules\/a\.md|bad\.md|mcp\.jsonc|hooks\.json/);
  });

  describe('shared limits', () => {
    it.each(['globs: ["src/**"]', 'disallowed-tools: [Bash]', 'permission: { bash: deny }'])(
      'leaves out a file with %s',
      async (limit) => {
        await config(['claudecode', 'cursor']);
        const text = `---\nname: x\ndescription: X\n${limit}\n---\n\nText.\n`;
        const files = ['skills/x/SKILL.md', 'commands/x.md', 'subagents/x.md'];
        for (const file of files) await put(`.rulesync/${file}`, text);
        await put('.rulesync/rules/a.md', 'Rule of a.\n');

        await migrate();

        for (const kind of ['skills/x', 'commands', 'agents']) {
          expect(existsSync(`.promptscript/${kind}`)).toBe(false);
        }
        for (const file of files) {
          expectWarning(
            `${file} was left out: PromptScript has no place for`,
            limit.split(':')[0]!
          );
        }
      }
    );

    it('keeps the paths of a skill, and leaves out a command with them', async () => {
      await config(['claudecode', 'cursor']);
      const text = '---\nname: x\ndescription: X\npaths: ["src/**"]\n---\n\nText.\n';
      await put('.rulesync/skills/x/SKILL.md', text);
      await put('.rulesync/commands/x.md', text);
      await put(
        '.rulesync/skills/own/SKILL.md',
        text.replace('name: x', 'name: own\nclaudecode:\n  paths: ["src/a/**"]')
      );

      await migrateAndCompile();

      expect(await read('.claude/skills/x/SKILL.md')).toMatch(/paths:\s+- src\/\*\*/);
      expect(await read('.agents/skills/x/SKILL.md')).toContain('src/**');
      expect(existsSync('.claude/skills/own')).toBe(false);
      expect(existsSync('.promptscript/commands/x.md')).toBe(false);
      expectWarning('commands/x.md was left out', 'paths');
    });
  });

  it.each([
    ['geminicli', 'gemini'],
    ['windsurf', 'windsurf'],
    ['antigravity', 'antigravity'],
    ['zoocode', 'roo'],
    ['qodercn', 'qoder'],
    ['traecn', 'trae'],
  ])('knows the tool %s', async (tool, target) => {
    await config([tool]);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');

    await migrate();

    const { targets } = parseYaml(await read('promptscript.yaml')) as { targets: unknown[] };
    expect(JSON.stringify(targets)).toContain(`"${target}"`);
    expect(warnings.join('\n')).not.toContain('has no target');
  });

  it.each([false, true])('prints what a prompt does not have, with a config: %s', async (isOwn) => {
    await config(['claudecode']);
    if (isOwn) await put('promptscript.yaml', 'id: own\nsyntax: "1.6.0"\ntargets: [claude]\n');
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/rules/bad.md', '---\nx: [\n---\n\nText.\n');
    await put('.rulesync/rules/mine.md', '---\nlocalRoot: true\n---\n\nMine.\n');
    await put('CLAUDE.md', 'Old.\n');

    await migrate({ static: false, llm: true });

    expectWarning('rules/bad.md was left out');
    expectWarning('Personal rules', 'rules/mine.md');
    expectWarning('Not imported', 'CLAUDE.md');
  });

  it('gives a server not to the tool which has other settings for it', async () => {
    await config(['claudecode', 'cursor']);
    const db = { command: 'db' };
    const own = { db: { ...db, disabledTools: ['drop_table'] }, same: { command: 'same' } };
    await put(
      '.rulesync/mcp.json',
      JSON.stringify({
        mcpServers: { db, same: { command: 'same' } },
        claudecode: { mcpServers: own },
        zed: { mcpServers: { db: { command: 'other' } } },
      })
    );

    await migrateAndCompile();

    expect(await read('.mcp.json')).not.toContain('"db"');
    expect(await read('.mcp.json')).toContain('"same"');
    expect(await read('.cursor/mcp.json')).toContain('"db"');
    expectWarning('MCP server "db" is only for cursor');
    expectWarning('section of claudecode', 'not taken: db');
  });

  it.each([
    'rulesync.jsonc',
    '.rulesync/mcp.json',
    '.rulesync/hooks.json',
    '.rulesync/permissions.json',
  ])('stops when %s is a link, also to nowhere', async (file) => {
    if (file !== 'rulesync.jsonc') await config(['claudecode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await symlink('nowhere.json', file);

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBe(1);
    expect(errors.join('\n')).toContain(`${file} is a symbolic link`);
    expect(existsSync('.promptscript')).toBe(false);
  });

  it('names a part of a settings file which it does not know', async () => {
    await config(['claudecode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/mcp.json', '{"$schema":"x","servers":{"x":{"command":"x"}}}');
    await put('.rulesync/hooks.json', '{"version":1,"hooks":[],"zed":{},"event":{}}');
    await put('.rulesync/permissions.json', '{"permission":{},"permissions":"allow"}');

    await migrate();

    expectWarning('.rulesync/mcp.json are not known', ': servers.');
    expectWarning('.rulesync/hooks.json are not known', ': hooks, event.');
    expectWarning('of the permissions are not known', ': permissions.');
  });

  it('names an old migrated file in a folder', async () => {
    await config(['claudecode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.promptscript/migrated/old/a.prs', '# Old\n');

    await migrate();

    expectWarning('did not write', '.promptscript/migrated/old/a.prs');
  });

  it('leaves out a skill and an agent whose header a compile refuses', async () => {
    await config(['claudecode']);
    const entries = Array.from({ length: 2001 }, (_item, index) => `  k${index}: v`).join('\n');
    await put(
      '.rulesync/skills/big/SKILL.md',
      `---\nname: big\ndescription: B\nmetadata:\n${entries}\n---\n\nText.\n`
    );
    const tools = Array.from({ length: 2001 }, (_item, index) => `t${index}`).join(', ');
    await put(
      '.rulesync/subagents/big.md',
      `---\nname: big\ndescription: B\nclaudecode:\n  tools: [${tools}]\n---\n\nText.\n`
    );
    await put('.rulesync/rules/a.md', 'Rule of a.\n');

    await migrateAndCompile();

    expect(existsSync('.promptscript/skills/big')).toBe(false);
    expect(existsSync('.promptscript/agents/big.md')).toBe(false);
    expectWarning('.rulesync/subagents/big.md was left out', 'cannot read its header');
    expectWarning('.rulesync/skills/big was left out', 'cannot read its header');
  });

  it('uses the targets of the user config when the project shows no tool', async () => {
    vi.mocked(userConfig.loadUserAndSystemConfig).mockResolvedValue({
      version: '1',
      defaults: { targets: ['claude'] },
    });
    await put('rulesync.jsonc', '{"features":["*"]}');
    await put('.rulesync/commands/c.md', 'Run.\n');

    await migrate();

    const { targets } = parseYaml(await read('promptscript.yaml')) as { targets: unknown[] };
    expect(targets).toEqual(['claude']);
  });

  it('does not ask for --force when only the x bit of a hook script is missing', async () => {
    await config(['claudecode']);
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
    await migrate();
    await chmod('.promptscript/scripts/stop-1.sh', 0o644);

    await migrate();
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
