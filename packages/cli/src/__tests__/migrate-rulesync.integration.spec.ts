import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { compileCommand } from '../commands/compile.js';
import { migrateCommand } from '../commands/migrate.js';
import { validateCommand } from '../commands/validate.js';
import { ConsoleOutput } from '../output/console.js';
import { createDefaultServices } from '../services.js';

vi.mock('ora', () => ({
  default: vi.fn().mockReturnValue({
    start: vi.fn().mockReturnThis(),
    succeed: vi.fn().mockReturnThis(),
    fail: vi.fn().mockReturnThis(),
    warn: vi.fn().mockReturnThis(),
    stop: vi.fn().mockReturnThis(),
  }),
}));

// The real one would replace what the user has copied
vi.mock('../utils/clipboard.js', () => ({ copyToClipboard: vi.fn().mockReturnValue(true) }));

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function read(path: string): Promise<string> {
  return readFile(path, 'utf-8');
}

function config(targets: unknown, more: object = {}): Promise<void> {
  return put('rulesync.jsonc', JSON.stringify({ targets, features: ['*'], ...more }));
}

describe('migrate a rulesync project', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let projectDir: string;
  let warnings: string[];

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-rulesync-'));
    process.chdir(projectDir);
    process.env['HOME'] = projectDir;
    warnings = [];
    vi.spyOn(ConsoleOutput, 'warn').mockImplementation((text) => {
      warnings.push(text);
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

  /** All files of the program, with their paths */
  async function program(): Promise<string> {
    const files = await readdir('.promptscript', { recursive: true });
    const paths = files
      .filter((file) => file.endsWith('.prs'))
      .map((file) => join('.promptscript', file));
    const texts = await Promise.all(paths.map(async (path) => `${path}\n${await read(path)}`));
    return texts.join('\n');
  }

  function expectWarning(...parts: string[]): void {
    const text = warnings.find((warning) => parts.every((part) => warning.includes(part)));
    expect(text, `no warning with ${parts.join(', ')} in:\n${warnings.join('\n')}`).toBeDefined();
  }

  async function targets(): Promise<unknown[]> {
    return (parseYaml(await read('promptscript.yaml')) as { targets: unknown[] }).targets;
  }

  it('takes every part of a project and compiles it', async () => {
    await put(
      'rulesync.jsonc',
      '{\n  // tools\n  "targets": ["claudecode", "opencode", "codexcli", "codexcli"],\n  "features": ["*"],\n}'
    );
    await put('.rulesync/rules/a-details.md', '# Details\n\nDetails for all.\n');
    await put(
      '.rulesync/rules/overview.md',
      '---\nroot: true\ntargets: ["*"]\n---\n\n# Main\n\nMain text.\n'
    );
    await put(
      '.rulesync/rules/ts.md',
      '---\ndescription: TS\nglobs: ["src/**/*.ts"]\n---\n\nUse strict mode.\n'
    );
    await put(
      '.rulesync/rules/mine.md',
      '---\nlocalRoot: true\n---\n\nMy own port is 3001.\n\n- one\n'
    );
    await put(
      '.rulesync/commands/git/commit.md',
      '---\ndescription: Commit\ntargets: ["*"]\nargument-hint: "[text]"\n---\n\nCommit with $ARGUMENTS\n'
    );
    await put(
      '.rulesync/subagents/planner.md',
      '---\nname: planner\ntargets: ["*"]\ndescription: Plans\nclaudecode:\n  model: opus\n  color: red\ncodexcli:\n  model: gpt-5\n---\n\nPlan the work.\n'
    );
    await put(
      '.rulesync/skills/.curated/review/SKILL.md',
      '---\nname: review\ndescription: Review\ntargets: ["*"]\nclaudecode:\n  allowed-tools:\n    - Read\n---\n\nRead the diff.\n'
    );
    await put('.rulesync/skills/.curated/review/notes.md', 'Notes.\n');
    await put(
      '.rulesync/mcp.jsonc',
      JSON.stringify({
        mcpServers: {
          files: {
            type: 'local',
            command: ['npx', '-y'],
            args: ['files'],
            env: { TOKEN: 'abc123' },
          },
          docs: {
            transport: 'streamable-http',
            url: 'https://example.com/mcp',
            enabledTools: ['search'],
            disabledTools: ['delete'],
          },
          events: { type: 'sse', url: 'https://example.com/sse', disabled: true },
        },
      })
    );
    await put(
      '.rulesync/hooks.jsonc',
      JSON.stringify({
        version: 1,
        hooks: {
          preToolUse: [
            { matcher: 'Bash', command: 'echo "$HOME" | cat', timeout: 5 },
            { type: 'command', command: 'true', enabled: false },
          ],
          postToolUse: [{ matcher: 'Bash', command: 'true' }],
        },
      })
    );
    await put(
      '.rulesync/permissions.jsonc',
      JSON.stringify({
        permission: {
          bash: { '*': 'ask', 'git *': 'allow', 'rm *': 'deny' },
          write: { 'src/**': 'allow' },
          mcp__files__read: { '*': 'allow' },
        },
      })
    );

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expect(await targets()).toEqual([
      {
        claude: {
          settings: {
            permissions: {
              ask: ['Bash'],
              allow: ['Bash(git *)', 'Edit(src/**)', 'mcp__files__read'],
              deny: ['Bash(rm *)'],
            },
          },
        },
      },
      'opencode',
      'codex',
    ]);
    expect(await read('.promptscript/scripts/pre-tool-use-1.sh')).toBe('echo "$HOME" | cat\n');
    expect(await program()).not.toContain('abc123');
    expectWarning('opencode, codex', 'permissions only for Claude Code');
    expectWarning('without asking', 'Bash(git *), Edit(src/**), mcp__files__read');

    await validateCommand({ strict: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    const rules = await read('CLAUDE.md');
    expect(rules.indexOf('Main text.')).toBeGreaterThan(-1);
    expect(rules.indexOf('Main text.')).toBeLessThan(rules.indexOf('Details for all.'));
    expect(rules).not.toContain('My own port');
    expect(existsSync('CLAUDE.local.md')).toBe(false);
    expect(await program()).not.toContain('My own port');
    expectWarning('localRoot', '.rulesync/rules/mine.md', 'Git ignores');
    expect(await read('.claude/rules/ts.md')).toContain('src/**/*.ts');
    expect(await read('.claude/commands/git-commit.md')).toContain('Commit with $ARGUMENTS');
    expect(await read('.claude/commands/git-commit.md')).toContain('argument-hint');
    const agent = await read('.claude/agents/planner.md');
    expect(agent).toContain('model: opus');
    expectWarning('subagents/planner.md', 'not taken: claudecode.color.');
    expectWarning('review/SKILL.md', 'does not use these sections', 'claudecode');
    expect(await read('.codex/agents/planner.toml')).toContain('model = "gpt-5"');
    expect(await read('.claude/skills/review/SKILL.md')).toContain('Read the diff.');
    expect(existsSync('.claude/skills/review/notes.md')).toBe(true);
    const settings = JSON.parse(await read('.claude/settings.json')) as {
      permissions: { deny: string[] };
      hooks: { PreToolUse: { matcher: string; hooks: { timeout: number }[] }[] };
    };
    expect(settings.permissions.deny).toEqual(['Bash(rm *)']);
    expect(settings.hooks.PreToolUse).toHaveLength(1);
    expect(settings.hooks.PreToolUse[0]).toMatchObject({
      matcher: 'Bash',
      hooks: [{ timeout: 5 }],
    });
    expect(await read('.opencode/plugins/promptscript.ts')).toContain('^(?:bash)$');
    const servers = JSON.parse(await read('.mcp.json')) as { mcpServers: Record<string, unknown> };
    expect(servers.mcpServers).toMatchObject({
      files: { command: 'npx', args: ['-y', 'files'], env: { TOKEN: '${FILES_TOKEN}' } },
      docs: { type: 'http', url: 'https://example.com/mcp' },
    });
  });

  it('names what it leaves out', async () => {
    await config(
      { claudecode: { '*': true, skills: { x: 1 } }, tabnine: {}, cursor: ['*'], zed: {} },
      {
        features: undefined,
        outputRoots: ['.', 'app'],
        sources: [{ source: 'a/b' }],
        global: false,
      }
    );
    await put('.rulesync/rules/a.md', '---\ntargets: [cursor]\n---\n\nRule of a.\n');
    await put('.rulesync/rules/mine.md', '---\nlocalRoot: true\n---\n\nPersonal text.\n');
    await symlink('a.md', '.rulesync/rules/link.md');
    await put('CLAUDE.md', 'Rule of a.\n\nPersonal text.\n');
    await put('.rulesync/commands/x.md', '---\ndescription: X\ntargets: [cursor]\n---\nRun.\n');
    await put(
      '.rulesync/commands/b.md',
      '---\nroo:\n  mode: code\nclaudecode:\n  other: 1\n---\nRun.\n'
    );
    await put('.rulesync/commands/a/b.md', 'One.\n');
    await put('.rulesync/commands/a-b.md', 'Two.\n');
    await put('.rulesync/commands/a+b.md', 'Three.\n');
    await put('.rulesync/commands/bad.md', '---\nx: [\n---\nFour.\n');
    await put(
      '.rulesync/subagents/one.md',
      '---\nname: one\ntargets: [claudecode]\ntabnine:\n  x: 1\nclaudecode:\n  color: red\n  model: opus\nclaudecode-legacy:\n  model: opus\n---\nText.\n'
    );
    await put('.rulesync/subagents/two.md', '---\nname: a/b\ndescription: d\n---\nText.\n');
    await put('.rulesync/skills/plain/SKILL.md', 'No header.\n');
    await put('.rulesync/checks/security.md', 'Check.\n');
    await put('rulesync.local.jsonc', '{}');
    await put('.gitignore', '# Generated by Rulesync\n**/AGENTS.md\n# End of Rulesync\n');
    const steps: string[] = [];
    vi.spyOn(ConsoleOutput, 'muted').mockImplementation((text) => {
      steps.push(text);
    });
    await put(
      '.rulesync/mcp.json',
      '{"mcpServers":{"w":{"type":"ws","url":"wss://x"},"e":{"command":[]},"k":{"command":"a","envVars":["A"]}},"codexcli":{"mcpServers":{"w":null}}}'
    );
    await put(
      '.rulesync/hooks.json',
      JSON.stringify({
        hooks: {
          sessionEnd: [{ command: 'x' }],
          constructor: [{ command: 'x' }],
          setup: [],
          stop: [
            { type: 'prompt', prompt: 'p' },
            { command: '.rulesync/hooks/y.sh', timeout: 9999, statusMessage: 'x' },
          ],
          notification: 'none',
        },
        cursor: { hooks: { stop: [] } },
      })
    );
    await put(
      '.rulesync/permissions.json',
      '{"permission":{"*":{"*":"deny"},"bash":{"x":"maybe"}},"codexcli":{"approval_policy":"never"}}'
    );

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expect(await targets()).toEqual(['claude', { cursor: { version: 'full' } }]);
    expect(await read('.promptscript/commands/a-b.md')).toBe('Two.\n');
    expect(existsSync('.promptscript/commands/bad.md')).toBe(false);
    expect(await read('.promptscript/skills/plain/SKILL.md')).toBe('No header.\n');
    expect(await program()).toContain('timeoutMs: 600000');
    expectWarning('Symbolic links', '.rulesync/rules/link.md');
    expectWarning('no target', 'tabnine');
    expectWarning('turns nothing on for zed');
    expectWarning('stop-2', '9999 s is not possible', '600 s');
    expectWarning('@guards with onlyFor', 'rules/a.md (cursor)');
    expectWarning('localRoot', 'mine.md');
    expectWarning('Not imported, because rulesync writes it: CLAUDE.md.');
    expectWarning('Only for cursor', 'commands/x.md');
    expectWarning('Only for claude', 'subagents/one.md');
    expectWarning('bad.md was left out', 'frontmatter is not valid');
    expectWarning('b.md', 'roo.mode, claudecode.other');
    expectWarning('.rulesync/commands/a/b.md', 'has the same name');
    expectWarning('.rulesync/commands/a+b.md', 'no valid name');
    expectWarning('one.md has no description');
    expectWarning('one.md', 'tabnine.x, claudecode.color, claudecode-legacy.model');
    expectWarning('two.md', '"a/b" is no valid name');
    expectWarning('not read', '.rulesync/checks/security.md', 'rulesync.local.jsonc');
    expectWarning('The hooks of notification were not taken');
    expect(steps.join('\n')).toContain('each one would run twice');
    expect(steps.join('\n')).toContain('The rulesync block in .gitignore');
    expectWarning('"w" was left out', 'ws');
    expectWarning('"e" was left out');
    expectWarning('"k"', 'envVars');
    expect(warnings.join('\n')).not.toContain('only codexcli has');
    expectWarning('sessionEnd');
    expectWarning('event constructor');
    expectWarning('stop-1', 'only hooks with a command');
    expectWarning('stop-2', 'statusMessage');
    expectWarning('These hooks run a file in .rulesync/: stop-2.', 'with the files it uses');
    expectWarning('Hooks which only some tools have', 'cursor');
    expectWarning('Permissions which only some tools have', 'codexcli');
    expectWarning('permission * "*" was', 'by hand');
    expectWarning('permission bash "x" was', 'by hand');
    expect(warnings.join('\n')).not.toContain('maybe');
    expectWarning('outputRoots, sources, the options of features');
    expect(warnings.join('\n')).not.toContain('event setup');
  });

  it('imports no output of rulesync which can have a personal rule', async () => {
    await config(['codexcli']);
    await put('.rulesync/rules/mine.md', '---\nlocalRoot: true\n---\n\nMy own port is 3001.\n');
    await put('AGENTS.md', 'My own port is 3001.\n');
    await put('.rulesync/commands/c.md', '---\ndescription: C\n---\nText.\n');

    await migrateCommand({ static: true });

    expect(await program()).not.toContain('3001');
    expectWarning('Not imported, because rulesync writes it: AGENTS.md.');
  });

  it('names each output of rulesync and imports none', async () => {
    await config(['claudecode', 'codexcli', 'cursor']);
    await put('.rulesync/rules/a.md', '---\nroot: true\n---\n\n# Main\n\nRule of a.\n');
    await put('.rulesync/rules/b.md', '---\nglobs: ["src/**"]\n---\n\nRule of b.\n');
    await put(
      'AGENTS.md',
      'Please also reference the following rules as needed. The list below is provided in TOON ' +
        'format, and `@` stands for the project root directory.\n\n' +
        'rules[1]:\n  - path: @.codex/memories/b.md\n    applyTo[1]: src/**\n\n# Main\n\nRule of a.\n'
    );
    await put('.cursor/rules/b.mdc', '---\nglobs: src/**\n---\nRule of b.\n');
    await put('CLAUDE.md', '# Main\n\nRule of a.\n\n# Team\n\nAnswer in English.\n');

    await migrateCommand({ static: true });

    const text = await program();
    expect(text.match(/Rule of b\./g)).toHaveLength(1);
    expect(text).not.toMatch(/Please also reference|Answer in English/);
    expectWarning('Not imported', 'AGENTS.md', 'CLAUDE.md', '.cursor/rules/b.mdc');
  });

  it('names permissions which no target of the project takes', async () => {
    await config(['cursor']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/permissions.jsonc', '{"permission":{"bash":{"rm *":"deny"}}}');

    await migrateCommand({ static: true });

    expect(await targets()).toEqual(['cursor']);
    expectWarning('permissions only for Claude Code', 'cursor');
    expectWarning('nothing enforces them', 'Bash(rm *)');
  });

  const PERMISSIONS = JSON.stringify({
    permission: {
      bash: { '*': 'allow', 'rm *': 'deny' },
      read: { '.env': 'deny' },
      webfetch: 'ask',
    },
  });
  const CONFIG = 'id: own\nsyntax: "1.6.0"\ntargets:\n';

  it.each([
    ['with rules', true],
    ['without anything else', false],
  ])('gives the lines with the permissions for an existing config, %s', async (_name, hasRules) => {
    const yaml = `${CONFIG}  - claude\n  - codex\n`;
    await put('promptscript.yaml', yaml);
    await config(['claudecode', 'codexcli']);
    if (hasRules) await put('.rulesync/rules/a.md', '# A\n\nRule of a.\n');
    await put('.rulesync/permissions.json', PERMISSIONS);

    await migrateCommand({ static: true });

    expect(await read('promptscript.yaml')).toBe(yaml);
    expectWarning('permissions only for Claude Code', 'codex');
    const text = warnings.find((warning) => warning.includes('nothing enforces them'))!;
    const lines = text.slice(text.indexOf('\n') + 1);
    expect(parseYaml(lines)).toEqual([
      {
        claude: {
          settings: {
            permissions: {
              allow: ['Bash'],
              ask: ['WebFetch'],
              deny: ['Bash(rm *)', 'Read(.env)'],
            },
          },
        },
      },
    ]);

    // The lines can be used as they are
    await put('promptscript.yaml', `${CONFIG}${lines}\n  - codex\n`);
    warnings = [];
    await migrateCommand({ static: true });
    expect(warnings.join('\n')).not.toContain('nothing enforces them');
  });

  it('names only the permissions which the config does not have', async () => {
    await config(['claudecode']);
    await put(
      'promptscript.yaml',
      `${CONFIG}  - claude:\n      settings:\n        permissions:\n          deny: ["Read(.env)"]\n`
    );
    await put('.rulesync/permissions.json', PERMISSIONS);

    await migrateCommand({ static: true });

    expectWarning('nothing enforces them', 'Bash(rm *)');
    expect(warnings.join('\n')).not.toContain('Read(.env)');
  });

  it('names the permissions when --targets leaves Claude Code out', async () => {
    await config(['claudecode']);
    await put('.rulesync/permissions.json', PERMISSIONS);

    await migrateCommand({ static: true, targets: ['codex'] });

    expect(await targets()).toEqual(['codex']);
    expectWarning('nothing enforces them', 'Bash(rm *)');
  });

  it('asks for targets when the config names none', async () => {
    await config(['*']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/permissions.jsonc', '{"permission":{"bash":{"rm *":"deny"}}}');

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(await targets()).toEqual([
      { claude: { settings: { permissions: { deny: ['Bash(rm *)'] } } } },
    ]);
    expectWarning('names no single tools', '--targets');
  });

  it('reads nothing of rulesync when there is a Ruler project', async () => {
    await put('.ruler/a.md', 'Rule of Ruler.\n');
    await put('.rulesync/rules/a.md', 'Rule of rulesync.\n');
    await put('.rulesync/mcp.json', '{}');
    const services = createDefaultServices();
    const readFile = vi.spyOn(services.fs, 'readFile');
    const readdir = vi.spyOn(services.fs, 'readdir');

    await migrateCommand({ static: true, targets: ['claude'] }, services);

    expect(await program()).toContain('Rule of Ruler.');
    expectWarning('.rulesync folder was not read');
    const paths = [...readFile.mock.calls, ...readdir.mock.calls].map(([path]) => path as string);
    expect(paths.some((path) => path.includes('.ruler'))).toBe(true);
    expect(paths.filter((path) => path.includes('.rulesync'))).toEqual([]);
  });

  const AGENT = '---\nname: x\ndescription: X\n---\nText.\n';
  const SKILL = '---\nname: s\ndescription: S\n---\n\nText.\n';

  async function putEveryPart(): Promise<void> {
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/skills/s/SKILL.md', SKILL);
    await put('.rulesync/commands/c.md', '---\ndescription: C\n---\nText.\n');
    await put('.rulesync/subagents/x.md', AGENT);
    await put('.rulesync/mcp.json', '{"mcpServers":{"m":{"command":"m"}}}');
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
    await put('.rulesync/permissions.json', '{"permission":{"bash":{"rm *":"deny"}}}');
  }

  it.each([
    ['only rules', { targets: ['claudecode'], features: ['rules'] }],
    ['no features, which are only rules', { targets: ['claudecode'] }],
    ['a switch', { targets: { claudecode: { rules: true, hooks: false, skills: 'no' } } }],
  ])('takes no part which is off: %s', async (_name, json) => {
    await putEveryPart();
    await put('rulesync.jsonc', JSON.stringify(json));

    await migrateCommand({ static: true });

    expect(await targets()).toEqual(['claude']);
    const project = await program();
    expect(project).toContain('Rule of a.');
    expect(project).not.toMatch(/@hooks|@mcpServers/);
    for (const folder of ['skills/s', 'commands', 'agents', 'scripts']) {
      expect(existsSync(`.promptscript/${folder}`)).toBe(false);
    }
    expectWarning('not on', 'skills, subagents, commands, mcp, hooks, permissions');
  });

  it('keeps a part off for the tool which does not have it', async () => {
    await putEveryPart();
    await put('rulesync.jsonc', '{"targets":{"claudecode":["*"],"cursor":["skills"]}}');

    await migrateCommand({ static: true });

    expect(await targets()).toEqual([
      { claude: { settings: { permissions: { deny: ['Bash(rm *)'] } } } },
      { cursor: { version: 'full' } },
    ]);
    const project = await program();
    expect(project).toMatch(/"m": \{[^}]*onlyFor: \["claude"\]/);
    expect(project).toContain('syntax: "1.8.0"');
    expect(project).toContain('cursor: { enabled: false }');
    expectWarning('"m" is only for claude');
    expectWarning('@guards with onlyFor', 'a.md (claude)');

    await validateCommand({ strict: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expect(existsSync('.claude/agents/x.md')).toBe(true);
    expect(existsSync('.cursor/agents/x.md')).toBe(false);
    expect(await read('.claude/rules/a.md')).toContain('Rule of a.');
    expect(existsSync('.cursor/rules/a.mdc')).toBe(false);
    expect(await read('.mcp.json')).toContain('"m"');
    expect(existsSync('.claude/commands/c.md')).toBe(true);
    expect(existsSync('.cursor/commands/c.md')).toBe(false);
    const cursorServers = existsSync('.cursor/mcp.json') ? await read('.cursor/mcp.json') : '';
    expect(cursorServers).not.toContain('"m"');
    expect(await read('.claude/settings.json')).toContain('Stop');
    const hooks = existsSync('.cursor/hooks.json') ? await read('.cursor/hooks.json') : '';
    expect(hooks).not.toContain('stop-1');
  });

  it('turns hooks off for a target of the project which rulesync names without a feature', async () => {
    await put('rulesync.jsonc', '{"targets":{"claudecode":{"hooks":false},"codexcli":["hooks"]}}');
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
    await put('promptscript.yaml', 'id: own\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - codex\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    const claude = existsSync('.claude/settings.json') ? await read('.claude/settings.json') : '';
    expect(claude).not.toContain('stop-1');
    expect(await read('.codex/hooks.json')).toContain('stop-1');
  });

  it('gives the skills of a Claude Code agent to no target of an existing config', async () => {
    await config(['claudecode', 'codexcli']);
    await put('promptscript.yaml', 'id: own\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - codex\n');
    await put(
      '.rulesync/subagents/x.md',
      '---\nname: x\ndescription: X\nclaudecode:\n  skills: [review]\n---\nText.\n'
    );

    await migrateCommand({ static: true });

    expect(await read('.promptscript/agents/x.md')).not.toContain('review');
    expectWarning('not taken: claudecode.skills.');
  });

  it('names a target which gets no servers', async () => {
    await config(['opencode']);
    await put('.rulesync/mcp.json', '{"mcpServers":{"local":{"command":"my-server"}}}');

    await migrateCommand({ static: true });

    expectWarning('writes no MCP servers for opencode');
  });

  it('gives no command to a tool with commands has them off', async () => {
    await putEveryPart();
    await put('rulesync.jsonc', '{"targets":{"claudecode":["*"],"opencode":["rules"]}}');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(existsSync('.claude/commands/c.md')).toBe(true);
    expect(existsSync('.opencode/commands/c.md')).toBe(false);
    expectWarning('Only for claude', 'commands/c.md');
  });

  it('takes no permissions which rulesync does not write for Claude Code', async () => {
    await putEveryPart();
    await put('rulesync.jsonc', '{"targets":{"claudecode":["rules"],"codexcli":["*"]}}');

    await migrateCommand({ static: true });

    expect(JSON.stringify(await targets())).not.toContain('permissions');
    expectWarning('permissions.json was not taken', 'claudecode');
  });

  it('gives skills and agents to one tool of an existing config', async () => {
    await putEveryPart();
    await put('rulesync.jsonc', '{"targets":{"claudecode":["*"],"cursor":["rules"]}}');
    const yaml =
      'id: own\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - cursor:\n      version: full\n';
    await put('promptscript.yaml', yaml);
    await put('.promptscript/project.prs', '@meta { id: "own" syntax: "1.6.0" }\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expect(await read('promptscript.yaml')).toBe(yaml);
    expect(await read('.promptscript/project.prs')).toContain('syntax: "1.8.0"');
    expect(await read('.cursor/rules/project.mdc')).toContain('Rule of a.');
    for (const file of ['skills/s/SKILL.md', 'agents/x.md']) {
      expect(existsSync(`.claude/${file}`)).toBe(true);
      expect(existsSync(`.cursor/${file}`)).toBe(false);
    }
    expect(existsSync('.agents/skills/s')).toBe(false);
  });

  it('writes hooks and servers for Cursor also with scoped rules', async () => {
    await config(['cursor']);
    await put('.rulesync/rules/a.md', '---\nglobs: ["src/**"]\n---\n\nRule of a.\n');
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
    await put('.rulesync/mcp.json', '{"mcpServers":{"m":{"command":"m"}}}');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(await targets()).toEqual([{ cursor: { version: 'full' } }]);
    expect(await read('.cursor/hooks.json')).toContain('stop-1.sh');
    expect(await read('.cursor/mcp.json')).toContain('"m"');
    expectWarning('no timeout: stop-1', 'Cursor');
  });

  it('raises the syntax of an entry which gets hooks', async () => {
    await config(['claudecode']);
    await put('promptscript.yaml', 'id: own\nsyntax: "1.3.0"\ntargets:\n  - claude\n');
    await put('.promptscript/project.prs', '@meta {\n  id: "own"\n  syntax: "1.3.0"\n}\n');
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');

    await migrateCommand({ static: true });
    await validateCommand({ strict: true });

    expect(process.exitCode).toBeUndefined();
    expect(await read('.promptscript/project.prs')).toContain('syntax: "1.4.0"');
  });

  it('leaves out a hook and its script when the project has one with the name', async () => {
    await config(['claudecode']);
    const own =
      '@meta {\n  id: "own"\n  syntax: "1.4.0"\n}\n\n' +
      '@hooks {\n  stop-1: {\n    event: "stop"\n    command: ["own"]\n  }\n}\n';
    await put('promptscript.yaml', 'id: own\nsyntax: "1.4.0"\ntargets:\n  - claude\n');
    await put('.promptscript/project.prs', own);
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"},{"command":"date"}]}}');

    await migrateCommand({ static: true });

    expectWarning('already has one with the same name', 'Hook stop-1');
    expect(existsSync('.promptscript/scripts/stop-1.sh')).toBe(false);
    expect(existsSync('.promptscript/scripts/stop-2.sh')).toBe(true);
  });

  it('leaves out a hook of preToolUse for OpenCode, where it cannot block', async () => {
    const name = 'pre-tool-use-1';
    await config(['cursor', 'opencode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put(
      '.rulesync/hooks.json',
      JSON.stringify({ hooks: { preToolUse: [{ command: 'exit 2' }] } })
    );

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expectWarning(`${name} was left out for OpenCode`, 'block');
    expect(await read('.cursor/hooks.json')).toContain(name);
    expect(existsSync('.opencode/plugins/promptscript.ts')).toBe(false);
  });

  it('takes no hook which none of the targets can have', async () => {
    await config(['opencode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/hooks.json', '{"hooks":{"preToolUse":[{"command":"exit 2"}]}}');

    await migrateCommand({ static: true });

    expectWarning('pre-tool-use-1 was not taken', 'none of your targets');
    expect(existsSync('.promptscript/scripts')).toBe(false);
  });

  it.each([
    ['its section', { x: { command: 'x' } }, { x: { command: 'x', enabled: false } }],
    ['null in its section', { x: { command: 'x' } }, { x: null }],
    ['the targets of the server', { x: { command: 'x', targets: ['codexcli'] } }, {}],
  ])('keeps a server off which is off for a target by %s', async (_name, mcpServers, own) => {
    await config(['claudecode', 'codexcli']);
    const only = { command: 'only' };
    await put(
      '.rulesync/mcp.jsonc',
      JSON.stringify({
        mcpServers: { ...mcpServers, y: { command: 'y' } },
        claudecode: { mcpServers: { ...own, only } },
      })
    );

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expectWarning('"x" is only for codex');
    expectWarning('section of claudecode', 'not taken: only.');
    const servers = JSON.parse(await read('.mcp.json')) as { mcpServers: Record<string, unknown> };
    expect(Object.keys(servers.mcpServers)).toEqual(['y']);
  });

  it('takes the own file and not the curated one with the same name', async () => {
    await config(['claudecode']);
    const rule = (text: string): string => `---\nglobs: ["src/**"]\n---\n\n${text}\n`;
    const skill = (text: string): string => `---\nname: s\ndescription: S\n---\n\n${text}\n`;
    await put('.rulesync/rules/.curated/style.md', rule('Use tabs.'));
    await put('.rulesync/rules/.curated/more.md', rule('Use dots.'));
    await put('.rulesync/rules/style.md', rule('Use spaces.'));
    await put('.rulesync/skills/.curated/s/SKILL.md', skill('Curated.'));
    await put('.rulesync/skills/s/SKILL.md', skill('Own.'));
    await put('.rulesync/commands/.curated/c.md', 'Curated.\n');
    await put('.rulesync/commands/.curated/d.md', 'Curated.\n');
    await put('.rulesync/commands/c.md', 'Own.\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    const rules = await readdir('.claude/rules');
    const text = (await Promise.all(rules.map((name) => read(`.claude/rules/${name}`)))).join('\n');
    expect(text).toContain('Use spaces.');
    expect(text).toContain('Use dots.');
    expect(text).not.toContain('Use tabs.');
    expect(await read('.promptscript/skills/s/SKILL.md')).toContain('Own.');
    expect(await read('.promptscript/commands/c.md')).toBe('Own.\n');
    expect(await read('.promptscript/commands/d.md')).toBe('Curated.\n');
    expectWarning('own files replace', '.rulesync/rules/.curated/style.md');
    expectWarning('.rulesync/skills/.curated/s was left out', 'has the same name');
  });

  it.each([
    { title: 'on for all', own: 's', header: '', text: 'Own.' },
    {
      title: 'off for one tool',
      own: 's',
      header: 'claudecode:\n  enabled: false\n',
      text: undefined,
    },
    {
      title: 'off, with another case',
      own: 'S',
      header: 'claudecode:\n  enabled: false\n',
      text: undefined,
    },
    {
      title: 'off, in a group',
      own: 'group/s',
      header: 'claudecode:\n  enabled: false\n',
      text: 'Curated.',
    },
    {
      title: 'off, with another name',
      own: 'other',
      header: 'claudecode:\n  enabled: false\n',
      text: 'Curated.',
    },
  ])('an own skill replaces a curated one: $title', async ({ own, header, text }) => {
    await config(['claudecode']);
    const skill = (body: string, more = ''): string =>
      `---\nname: s\ndescription: S\n${more}---\n\n${body}\n`;
    await put('.rulesync/skills/.curated/s/SKILL.md', skill('Curated.'));
    await put(`.rulesync/skills/${own}/SKILL.md`, skill('Own.', header));

    await migrateCommand({ static: true });
    await compileCommand({});

    const path = '.claude/skills/s/SKILL.md';
    expect(existsSync(path)).toBe(text !== undefined);
    if (text !== undefined) expect(await read(path)).toContain(text);
    else expectWarning('.rulesync/skills/.curated/s was left out', 'has the same name');
  });

  it('gives each tool its own matcher and timeout', async () => {
    await config(['claudecode', 'opencode', 'factorydroid', 'codexcli']);
    const hook = (matcher: string): object => ({ matcher, command: 'true' });
    await put(
      '.rulesync/hooks.json',
      JSON.stringify({
        hooks: {
          preToolUse: [
            hook('Write, Edit'),
            hook('^Bash$|mcp__my_srv__.*'),
            hook('*'),
            { ...hook('MultiEdit'), timeout: 7 },
          ],
          postToolUse: [
            hook('Write, Edit'),
            hook('^Bash$|mcp__my_srv__.*'),
            { ...hook('MultiEdit'), timeout: 7 },
          ],
          beforeSubmitPrompt: [{ command: 'true' }],
        },
      })
    );

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    const claude = JSON.parse(await read('.claude/settings.json')) as {
      hooks: Record<string, { matcher: string; hooks: { timeout: number }[] }[]>;
    };
    const timeouts = claude.hooks['PreToolUse']!.map((entry) => entry.hooks[0]!.timeout);
    expect(timeouts).toEqual([600, 600, 600, 7]);
    expect(claude.hooks['PreToolUse']![0]!.matcher).toBe('Write|Edit');
    expect(claude.hooks['UserPromptSubmit']![0]!.hooks[0]!.timeout).toBe(30);
    const project = await program();
    expect(project).toContain('opencode: { matcher: "^(?:write|edit)$", timeoutMs: 600000 }');
    expect(project).toContain('opencode: { matcher: "^bash$|mcp__my_srv__.*", timeoutMs: 600000 }');
    expect(project).toContain('factory: { matcher: "^Execute$|my_srv___.*" }');
    expect(project).not.toContain('matcher: "*"');
    expect(await read('.opencode/plugins/promptscript.ts')).toContain('^(?:write|edit)$');
    expectWarning('post-tool-use-3', 'OpenCode', 'MultiEdit');
    expect(warnings.join('\n')).not.toContain('These hooks have no timeout');
  });

  it('names an event of one tool, whose hooks get other input', async () => {
    await config(['cursor', 'opencode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/hooks.json', '{"hooks":{"beforeShellExecution":[{"command":"true"}]}}');

    await migrateCommand({ static: true });

    expectWarning('Hooks of the event beforeShellExecution were not taken');
    expect(existsSync('.promptscript/scripts')).toBe(false);
  });

  it('writes no field which a compile refuses', async () => {
    await config(['claudecode']);
    await put(
      '.rulesync/skills/s/SKILL.md',
      '---\nname: s\ndescription: S\ncompatibility:\n  os: linux\nmetadata:\n  version: 1.5\n  on: true\n  deep:\n    a: 1\n---\n\nText.\n'
    );
    await put(
      '.rulesync/skills/t/SKILL.md',
      `${SKILL.replace('name: s', 'name: t\ncompatibility: [linux]\nmetadata: x')}`
    );
    await put(
      '.rulesync/subagents/x.md',
      '---\nname: x\ndescription: X\nclaudecode:\n  maxTurns: 3\n  background: true\ncopilotcli:\n  model: [gpt-5.5, claude-opus-5.5]\n---\nText.\n'
    );
    await put('.rulesync/commands/c.md', '---\ndescription: C\nmodel: [{ a: 1 }]\n---\nText.\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expect(parseYaml((await read('.promptscript/skills/s/SKILL.md')).split('---')[1]!)).toEqual({
      name: 's',
      description: 'S',
      metadata: { version: '1.5', on: 'true' },
    });
    expect(await read('.promptscript/skills/t/SKILL.md')).toContain('compatibility:\n  - linux');
    const agent = await read('.promptscript/agents/x.md');
    expect(agent).toContain('model: gpt-5.5');
    expect(agent).not.toContain('background');
    expectWarning('skills/s/SKILL.md', 'not taken: compatibility.');
    expectWarning('skills/s/SKILL.md: metadata', 'deep');
    expectWarning('skills/t/SKILL.md', 'not taken: metadata');
    expectWarning('subagents/x.md', 'claudecode.maxTurns, claudecode.background');
    expectWarning('copilotcli.model', 'only the first model, gpt-5.5');
    expectWarning('commands/c.md', 'model');
  });

  it('gives an agent to no target which would drop its limits', async () => {
    await config(['claudecode', 'opencode', 'codexcli', 'cursor']);
    const agent = (name: string, section: string): Promise<void> =>
      put(
        `.rulesync/subagents/${name}.md`,
        `---\nname: ${name}\ndescription: X\n${section}\n---\nText.\n`
      );
    await agent('tools', 'opencode:\n  tools:\n    write: false');
    await agent(
      'free',
      'opencode:\n  tools:\n    write: true\ncodexcli:\n  sandbox_mode: danger-full-access'
    );
    await agent('second', 'opencode:\n  model: a/b\nopencodev1:\n  tools:\n    bash: false');
    await agent('sandbox', 'codexcli:\n  sandbox_mode: read-only');
    await agent('readonly', 'cursor:\n  readonly: true');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expect(await targets()).toEqual([
      'claude',
      'opencode',
      'codex',
      { cursor: { version: 'full' } },
    ]);
    expect(existsSync('.opencode/agents/free.md')).toBe(true);
    expect(existsSync('.opencode/agents/tools.md')).toBe(false);
    expect(existsSync('.claude/agents/tools.md')).toBe(true);
    expect(existsSync('.opencode/agents/second.md')).toBe(false);
    expect(existsSync('.codex/agents/sandbox.toml')).toBe(false);
    expect(existsSync('.cursor/agents/readonly.md')).toBe(false);
    expect(existsSync('.cursor/agents/sandbox.md')).toBe(true);
    expectWarning('Only for claude, codex, cursor', 'second.md', 'tools.md');
  });

  it('gives an agent with a limit without a place not to that tool', async () => {
    await config(['claudecode', 'cursor']);
    await put(
      '.rulesync/subagents/x.md',
      '---\nname: x\ndescription: X\nclaudecode:\n  permissionMode: plan\n---\nText.\n'
    );

    await migrateCommand({ static: true });

    expect(await read('.promptscript/agents/x.md')).toMatch(/only-for:\s+- cursor\n/);
    expectWarning('not taken: claudecode.permissionMode.');
  });

  it.each([
    'rulesync.jsonc',
    '.rulesync/mcp.json',
    '.rulesync/hooks.jsonc',
    '.rulesync/permissions.json',
  ])('stops at a broken %s and prints no text of it', async (file) => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await config(['claudecode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put(file, '{"KEY": s3cret}');

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining(`${file} is no valid JSON`));
    expect(error.mock.calls.join() + warnings.join()).not.toContain('s3cret');
    expect(existsSync('.promptscript')).toBe(false);
  });

  it('prints and copies no secret', async () => {
    await config(['claudecode']);
    await put('.rulesync/rules/a.md', '# A\n\nRule of a.\n');
    await put(
      '.rulesync/mcp.json',
      JSON.stringify({
        mcpServers: { x: { command: 'x', args: ['--token', 's3cret2', '--page', '2'] } },
      })
    );
    await put(
      '.rulesync/hooks.json',
      JSON.stringify(
        {
          hooks: {
            stop: [
              { command: 'curl -H "Authorization: Bearer s3cret3" https://example.com' },
              { command: 'curl -H "Authorization: Bearer $TOKEN" https://example.com' },
              { command: 'curl https://hooks.slack.com/services/T0/B0/s3cret5' },
              { command: 'export GITHUB_TOKEN=$(gh auth token); ./guard.sh' },
              { command: 'session_id=$(echo "$INPUT" | jq -r .session_id)' },
              { command: "API_KEY='$!s3cret6' ./run.sh" },
              { command: "API_KEY='$(s3cret7' ./run.sh" },
              { command: 'curl -u 4711:471147 https://example.com' },
              { command: 'docker run --rm --user=1000:1000 tool' },
              { command: 'docker login -u bob -p s3cret8' },
              { command: 'cargo test -p core' },
              { command: 'bash -c "mkdir -p dist"' },
            ],
          },
        },
        null,
        2
      )
    );
    await put('.rulesync/skills/review/SKILL.md', '---\nname: review\n---\n\nReview it.\n');
    await put('.rulesync/skills/review/.env', 'KEY=s3cret4');

    await migrateCommand({ static: true });

    const project = await program();
    expect(project + warnings.join('\n')).not.toMatch(/s3cret|4711/);
    expect(project).not.toContain('@mcpServers');
    expectWarning('"x" was left out', 'its command in .rulesync/mcp.json');
    expectWarning('The hook stop-1 was not taken', '.rulesync/hooks.json', 'literal secret');
    expectWarning('The hook stop-3 was not taken', '.rulesync/hooks.json:11', 'webhook');
    expect(await read('.promptscript/scripts/stop-4.sh')).toContain('$(gh auth token)');
    expect(existsSync('.promptscript/scripts/stop-5.sh')).toBe(true);
    expect(await read('.promptscript/scripts/stop-9.sh')).toContain('--user=1000:1000');
    expect(await read('.promptscript/scripts/stop-11.sh')).toContain('cargo test -p core');
    expect(await read('.promptscript/scripts/stop-12.sh')).toContain('mkdir -p dist');
    for (const name of ['stop-6', 'stop-7', 'stop-8', 'stop-10']) {
      expectWarning(`The hook ${name} was not taken`, 'literal secret');
      expect(existsSync(`.promptscript/scripts/${name}.sh`)).toBe(false);
    }
    expect(existsSync('.promptscript/scripts/stop-1.sh')).toBe(false);
    expect(await read('.promptscript/scripts/stop-2.sh')).toContain('Bearer $TOKEN');
    expect(existsSync('.promptscript/skills/review/.env')).toBe(false);
  });

  it('takes no permission with a secret and prints no part of it', async () => {
    const curl = 'curl -H "Authorization: Bearer s3cret" *';
    const bash = {
      [curl]: 'allow',
      'docker login -p s3cret *': 'allow',
      'gh --token *': 'deny',
      'rm *': 'deny',
    };
    await config(['claudecode']);
    await put('.rulesync/rules/a.md', 'Rule of a.\n');
    await put('.rulesync/permissions.json', JSON.stringify({ permission: { bash } }));

    await migrateCommand({ static: true, targets: ['claude'] });

    const yaml = await read('promptscript.yaml');
    expect(parseYaml(yaml)).toMatchObject({
      targets: [
        { claude: { settings: { permissions: { deny: ['Bash(gh --token *)', 'Bash(rm *)'] } } } },
      ],
    });
    expect(yaml + warnings.join('\n')).not.toContain('s3cret');
    expectWarning('A permission of bash was not taken', 'literal secret');
  });

  it('takes no permission with a variable', async () => {
    await config(['claudecode']);
    await put(
      '.rulesync/permissions.json',
      JSON.stringify({
        permission: {
          bash: {
            'curl ${UNSET_HOST}*': 'allow',
            'git ${X:-Kite9}*': 'allow',
            'git status': 'allow',
          },
          '${TOOL}': { '*': 'allow' },
        },
      })
    );

    await migrateCommand({ static: true });

    expect(await targets()).toEqual([
      { claude: { settings: { permissions: { allow: ['Bash(git status)'] } } } },
    ]);
    expectWarning('permission bash "curl ${UNSET_HOST}*" was not taken');
    expectWarning('permission bash was not taken');
    expectWarning('permission ${TOOL} "*" was not taken');
    expect(warnings.join('\n')).not.toContain('Kite9');
  });

  it('takes no allowed tools, and names them', async () => {
    await config(['claudecode', 'factorydroid']);
    const header = (more: string): string => `---\ndescription: Checks\n${more}---\n\nCheck.\n`;
    await put('.rulesync/skills/top/SKILL.md', header('name: top\nallowed-tools: Bash(*)\n'));
    await put('.rulesync/commands/top.md', header('allowed-tools: Bash(*)\n'));

    await migrateCommand({ static: true });

    for (const file of ['skills/top/SKILL.md', 'commands/top.md']) {
      expect(await read(`.promptscript/${file}`)).not.toContain('allowed-tools');
      expectWarning(`.rulesync/${file}: these fields were not taken: allowed-tools.`);
    }
  });

  it('prints no text of a header with a tag, and names servers with a secret', async () => {
    const emitted = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const tag = '---\nname: x\ndescription: d\nmodel: !secret Kite9\n---\n\nText.\n';
    await config(['claudecode']);
    await put('.rulesync/rules/a.md', tag);
    await put('.rulesync/commands/a.md', tag);
    await put('.rulesync/subagents/x.md', tag);
    await put('.rulesync/skills/x/SKILL.md', tag);

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expect(emitted).not.toHaveBeenCalled();
    expect(warnings.join('\n')).not.toContain('Kite9');
  });

  it('leaves out names which differ from others only in upper and lower case', async () => {
    await config(['claudecode']);
    const skill = '---\nname: x\ndescription: d\n---\n\nText.\n';
    await put('.rulesync/skills/a/Review/SKILL.md', skill);
    await put('.rulesync/skills/b/review/SKILL.md', skill);
    await put('.rulesync/skills/PromptScript/SKILL.md', skill);
    await put('.rulesync/commands/a/Fix.md', 'One.\n');
    await put('.rulesync/commands/a-fix.md', 'Two.\n');

    await migrateCommand({ static: true });

    expectWarning('skills/b/review was left out', 'apart from upper and lower case');
    expectWarning('skills/PromptScript was left out', 'the skill of PromptScript');
    expectWarning('was left out', 'commands/a', 'apart from upper and lower case');
  });

  it.skipIf(process.platform === 'win32')('stops at a config which is no file', async () => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await put('.rulesync/rules/a.md', 'Text.\n');
    execFileSync('/usr/bin/mkfifo', ['rulesync.jsonc']);

    await migrateCommand({ static: true });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('rulesync.jsonc is no regular'));
  });

  it('leaves out a file with a header which holds itself', async () => {
    await config(['claudecode']);
    const text = '---\nname: x\ndescription: d\nhooks: &a [*a]\n---\n\nText.\n';
    await put('.rulesync/skills/x/SKILL.md', text);
    await put('.rulesync/subagents/x.md', text);

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expectWarning('.rulesync/skills/x/SKILL.md was left out', 'frontmatter is not valid');
    expectWarning('.rulesync/subagents/x.md was left out', 'frontmatter is not valid');
  });

  it('keeps a rule off when an old output still has it', async () => {
    await config(['claudecode', 'cursor'], { features: ['mcp'] });
    await put('.rulesync/rules/a.md', 'Use tabs.\n');
    await put('CLAUDE.md', 'Use tabs.\n');
    await put('AGENTS.md', 'Use tabs.\n\nAsk before a release.\n');
    await put('GEMINI.md', 'Text of mine.\n');

    await migrateCommand({ static: true });

    expectWarning('Not imported, because rulesync writes it: CLAUDE.md.');
    const text = await program();
    // For these tools rulesync writes no AGENTS.md and no GEMINI.md
    expect(text).toContain('Text of mine.');
    expect(text.split('Use tabs.')).toHaveLength(2);
  });

  it.each([false, true])(
    'keeps the targets of a named rule, with a config: %s',
    async (hasConfig) => {
      await config({ claudecode: ['rules'], cursor: ['skills'] });
      await put('.rulesync/rules/a.md', 'Use tabs.\n');
      await put('.rulesync/rules/b.md', 'Use strict mode.\n');
      if (hasConfig) {
        await put(
          'promptscript.yaml',
          'id: demo\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - cursor\n'
        );
        await put('.promptscript/project.prs', '@meta {\n  id: "demo"\n  syntax: "1.6.0"\n}\n');
      }

      await migrateCommand({
        static: true,
        files: ['.rulesync/rules/a.md'],
        ...(hasConfig ? {} : { targets: ['claude', 'cursor'] }),
      });
      await validateCommand({ strict: true });

      expect(process.exitCode).toBeUndefined();
      expect(await read('.promptscript/migrated/guards.prs')).toMatch(/onlyFor: \["claude"\]/);
      expect(warnings.join('\n')).not.toContain('rules/b.md');
      await compileCommand({});
      expect(await read('.claude/rules/a.md')).toContain('Use tabs.');
      expect(await read('.cursor/rules/project.mdc')).not.toContain('Use tabs.');
    }
  );

  describe.each([
    ['of a new project', false],
    ['of a project with a config', true],
  ])('after a migration %s', (_name, hasConfig) => {
    const FOLDER = '.promptscript/migrated';
    const SCRIPT = '.promptscript/scripts/stop-1.sh';
    let errors: string[];

    beforeEach(async () => {
      errors = [];
      vi.spyOn(ConsoleOutput, 'error').mockImplementation((text) => {
        errors.push(text);
      });
      await config(['claudecode']);
      if (hasConfig) {
        await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
      }
      await put('.rulesync/rules/a.md', 'Use tabs.\n');
      await put('.rulesync/rules/b.md', '---\nglobs: ["src/**"]\n---\n\nRule of b.\n');
      await put('.rulesync/mcp.json', '{"mcpServers":{"docs":{"command":"npx"}}}');
      await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
      await migrateCommand({ static: true });
      await compileCommand({});
      expect(await read('CLAUDE.md')).toContain('Use tabs.');
      expect(await read('.claude/settings.json')).toContain('stop-1.sh');
      warnings.length = 0;
    });

    it('stops at each file which would change, and replaces it with --force', async () => {
      const files = ['project.prs', 'guards.prs', 'mcp-servers.prs', 'hooks.prs'];
      await put('.rulesync/rules/a.md', '## Restrictions\n\n- Never push to main\n');
      await put('.rulesync/rules/b.md', '---\nglobs: ["src/**"]\n---\n\nNew rule of b.\n');
      await put('.rulesync/mcp.json', '{"mcpServers":{"other":{"command":"npx"}}}');
      await put(
        '.rulesync/hooks.json',
        '{"hooks":{"stop":[{"command":"false"}],"sessionStart":[{"command":"true"}]}}'
      );
      const before = await program();

      await migrateCommand({ static: true });

      expect(process.exitCode).toBe(1);
      for (const file of [...files.map((name) => `${FOLDER}/${name}`), SCRIPT]) {
        expect(errors.join('\n')).toContain(file);
      }
      expect(await program()).toBe(before);

      process.exitCode = undefined;
      await migrateCommand({ static: true, force: true });
      for (let run = 0; run < 2; run++) {
        await migrateCommand({ static: true });
        await compileCommand({});

        expect(process.exitCode).toBeUndefined();
        expect(await program()).not.toMatch(/\bRule of b|"docs"/);
        expect(Object.keys(JSON.parse(await read('.mcp.json')).mcpServers)).toEqual(['other']);
        expect(await read(SCRIPT)).toContain('false');
      }
      expect((await read('.promptscript/project.prs')).match(/@use .*/g)).toEqual([
        '@use ./migrated/project',
        '@use ./migrated/mcp-servers',
        '@use ./migrated/hooks',
      ]);
    });

    it('keeps what has no source any more, and names it', async () => {
      await rm('.rulesync/rules/b.md');
      await rm('.rulesync/hooks.json');

      for (let run = 0; run < 2; run++) {
        warnings.length = 0;
        // The import of the guards moves to the end, so the first run changes a file
        await migrateCommand({ static: true, force: run === 0 });
        await compileCommand({});

        expect(process.exitCode).toBeUndefined();
        expectWarning('did not write', `are: ${FOLDER}/guards.prs, ${FOLDER}/hooks.prs. Delete`);
        expect(await read('.claude/rules/b.md')).toContain('Rule of b.');
        expect(await read('.claude/settings.json')).toContain('stop-1.sh');
      }
    });

    it.each(['no source is left', 'the folder is gone'])(
      'names the files which stay when %s',
      async (name) => {
        if (name === 'the folder is gone') await rename('.rulesync', 'old-rulesync');
        else {
          for (const file of ['rules/a.md', 'rules/b.md', 'mcp.json', 'hooks.json']) {
            await rm(`.rulesync/${file}`);
          }
        }
        const before = await program();
        const info = vi.spyOn(ConsoleOutput, 'info').mockImplementation(() => undefined);

        await migrateCommand({ static: true });

        expect(process.exitCode).toBeUndefined();
        expect(info).toHaveBeenCalledWith(
          expect.stringMatching(/your project uses them: .*\/hooks\.prs, .*\/project\.prs/)
        );
        expect(await program()).toBe(before);
      }
    );

    it('reads no servers and hooks with --files', async () => {
      await put('.rulesync/mcp.json', '{ broken');
      await put('.rulesync/hooks.json', '{ broken');

      await migrateCommand({ static: true, files: ['.rulesync/rules/a.md'], force: true });

      expect(process.exitCode).toBeUndefined();
      expect(warnings.join('\n')).not.toContain('did not write');
    });
  });

  it('refuses a link without a target in the place of a script', async () => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    const script = '.promptscript/scripts/stop-1.sh';
    await config(['claudecode']);
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
    await mkdir(dirname(script), { recursive: true });
    await symlink('nowhere.sh', script);

    await migrateCommand({ static: true, force: true });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining(`symbolic link: ${script}`));
    expect(await readlink(script)).toBe('nowhere.sh');
  });

  it('reads no servers, hooks and permissions with --llm, also without a rule file', async () => {
    await config(['claudecode']);
    for (const name of ['mcp', 'hooks', 'permissions']) {
      await put(`.rulesync/${name}.json`, '{ broken');
    }

    await migrateCommand({ llm: true });

    expect(process.exitCode).toBeUndefined();
    expectWarning('prs migrate --static', 'rulesync');
  });

  it('gives a dropped line by its number', async () => {
    const context = '.promptscript/migrated/context.prs';
    await config(['claudecode']);
    await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
    await put(
      '.promptscript/project.prs',
      '@meta { id: "own" syntax: "1.7.0" }\n@context {\n  """\n  KEY=s3cret local\n  """\n}\n'
    );
    await put('.rulesync/rules/a.md', 'You are a careful reviewer.\n');
    await put('.rulesync/rules/b.md', 'KEY=s3cret\n');

    await migrateCommand({ static: true });

    const lines = (await read(context)).split('\n');
    const place = lines.findIndex((line) => line.trim() === 'KEY=s3cret') + 1;
    expect(place).toBeGreaterThan(0);
    expectWarning(context, 'do not reach', `: ${place}. Look`);
    expect(warnings.join('\n')).not.toContain('s3cret');
  });

  it('names everything with the name __proto__', async () => {
    await config(['claudecode']);
    await put('.rulesync/mcp.json', '{"mcpServers": {"__proto__": {"command": "npx"}}}');
    await put('.rulesync/skills/__proto__/SKILL.md', '---\nname: x\ndescription: X\n---\n\nX.\n');
    for (const dir of ['commands', 'subagents']) {
      await put(`.rulesync/${dir}/__proto__.md`, '---\ndescription: X\n---\n\nX.\n');
    }
    await put('.rulesync/rules/__proto__.md', '---\nglobs: ["src/**"]\n---\n\nMy rule.\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expectWarning('MCP server "__proto__" was left out');
    expectWarning('skills/__proto__ was left out');
    expectWarning('commands/__proto__.md was left out');
    expectWarning('subagents/__proto__.md was left out');
    expect(await read('.claude/rules/proto.md')).toContain('My rule.');
  });

  it('follows no link to the config or to the folder', async () => {
    await put('outside.jsonc', '{"targets": ["cursor"]}');
    await put('.rulesync/rules/a.md', '# A\n\nRule of a.\n');
    await symlink('outside.jsonc', 'rulesync.jsonc');

    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('rulesync.jsonc is a symbolic link')
    );
    expect(existsSync('.promptscript')).toBe(false);

    await rename('.rulesync', 'elsewhere');
    await symlink('elsewhere', '.rulesync');
    warnings = [];
    await migrateCommand({ static: true });
    expectWarning('.rulesync is a symbolic link and was not followed');
  });

  it('ignores a .rulesync which is no folder', async () => {
    await put('.rulesync', 'text');

    await migrateCommand({ static: true });

    expect(existsSync('promptscript.yaml')).toBe(false);
  });

  it.each([
    ['only MCP servers', ['mcp']],
    ['everything', ['*']],
  ])('imports no personal rule from an old output with %s', async (_name, features) => {
    await put('rulesync.jsonc', JSON.stringify({ targets: ['codexcli'], features }));
    await put('.rulesync/rules/mine.md', '---\nlocalRoot: true\n---\n\nMy own port is 3001.\n');
    await put(
      '.rulesync/rules/broken.md',
      '---\nlocalRoot: true\nx: [\n---\n\nMy key is saffron.\n'
    );
    await put('.rulesync/mcp.json', '{"mcpServers":{"x":{"command":"x"}}}');
    await put('AGENTS.md', 'My own port is 3001\n\nMy key is saffron.\n');

    await migrateCommand({ static: true });

    // No short number here, the random name of the folder is in the text too
    expect(await program()).not.toMatch(/port is 3001|saffron/);
    expectWarning('Not imported, because rulesync writes it: AGENTS.md.');
  });

  it('imports no output when a rule behind a link can be personal', async () => {
    await config(['codexcli']);
    await put('mine.md', '---\nlocalRoot: true\n---\n\nMy own port is 3001.\n');
    await mkdir('.rulesync/rules', { recursive: true });
    await symlink('../../mine.md', '.rulesync/rules/mine.md');
    await put('.rulesync/mcp.json', '{"mcpServers":{"x":{"command":"x"}}}');
    await put('AGENTS.md', 'My own port is 3001.\n');

    await migrateCommand({ static: true });

    expect(await program()).not.toContain('3001');
    expectWarning('Not imported, because rulesync writes it: AGENTS.md.');
  });

  async function permissions(json: unknown): Promise<Record<string, string[]>> {
    await config(['claudecode']);
    await put('.rulesync/permissions.json', JSON.stringify(json));
    await migrateCommand({ static: true });
    await compileCommand({});
    const settings = JSON.parse(await read('.claude/settings.json')) as {
      permissions?: Record<string, string[]>;
    };
    return settings.permissions ?? {};
  }

  it('keeps a shared deny for the pattern __proto__', async () => {
    const shared = JSON.parse('{"__proto__": "deny", "x *": "allow"}') as object;

    const result = await permissions({
      permission: { bash: shared },
      claudecode: { permission: { bash: { 'ls *': 'allow' } } },
    });

    expect(result).toEqual({ allow: ['Bash(ls *)'], deny: ['Bash(__proto__)'] });
  });

  it('takes the stricter rule when the shared and the own permissions differ', async () => {
    const result = await permissions({
      permission: {
        bash: { 'git push *': 'allow', 'rm *': 'deny', 'npm *': 'ask', 'make *': 'allow' },
        read: { '*': 'allow' },
      },
      claudecode: {
        permission: { bash: { 'git push *': 'deny', 'rm *': 'allow', 'ls *': 'allow' } },
        permissions: { defaultMode: 'plan' },
      },
      cursor: { permission: { bash: { 'x *': 'deny' } } },
    });

    expect(result).toEqual({
      allow: ['Bash(ls *)', 'Read'],
      ask: ['Bash(npm *)'],
      deny: ['Bash(git push *)', 'Bash(rm *)'],
    });
    expectWarning('claudecode has its own permissions', 'stricter');
    expectWarning('only some tools have', ': cursor.');
    expectWarning('not taken: claudecode.permissions.');
  });

  it.each([
    ['a pattern with a secret', { bash: { '*': 'allow', 'curl --token abc *': 'deny' } }],
    ['an action which nobody knows', { bash: { '*': 'allow', 'rm *': 'never' } }],
    ['a pattern for all tools', { bash: { '*': 'allow' }, '*': { 'rm *': 'deny' } }],
    ['a pattern with a variable', { bash: { '*': 'allow', 'curl ${HOST} *': 'deny' } }],
  ])('allows nothing beside %s which has no place', async (_name, permission) => {
    const result = await permissions({ permission: { ...permission, read: { '.env': 'deny' } } });

    expect(result).toEqual({ deny: ['Read(.env)'] });
    expectWarning('allow rules were not taken', 'Bash', 'more than before');
  });

  it.each([
    ['factorydroid', 'factory', '.factory/hooks.json', 'hooks', { hooksDisabled: true }],
    ['copilotcli', 'github', '.github/hooks', 'hooks', { disableAllHooks: true }],
    ['claudecode', 'claude', '.claude/settings.json', 'permissions', { disableAllHooks: true }],
    ['factorydroid', 'factory', '.factory/hooks.json', 'permissions', { hooksDisabled: true }],
    ['claudecode', 'claude', '.claude/settings.json', 'hooks', { hooks: { stop: [] } }],
  ])('writes no hook for %s when it is off there', async (tool, target, path, file, setting) => {
    await config([tool, 'codexcli']);
    const hooks = { stop: [{ command: 'echo hello' }] };
    const parts: Record<string, unknown> = { hooks: { hooks }, permissions: {} };
    parts[file] = { ...(parts[file] as object), [tool]: setting };
    for (const [name, json] of Object.entries(parts)) {
      await put(`.rulesync/${name}.json`, JSON.stringify(json));
    }

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(await targets()).toContainEqual(target);
    expect(await read('.codex/hooks.json')).toContain('stop-1');
    const names = existsSync(path) && path.endsWith('hooks') ? await readdir(path) : [];
    const texts = path.endsWith('.json') && existsSync(path) ? await read(path) : names.join();
    expect(texts).not.toContain('stop-1');
    expectWarning(tool, 'off there');
  });

  it('does not import the rules which rulesync wrote to .clinerules', async () => {
    await config(['cline']);
    await put('.rulesync/rules/style.md', 'Use tabs.\n');
    await put('.clinerules/style.md', 'Use tabs.\n');
    await put('.clinerules/own.md', 'My text.\n');

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expect((await program()).match(/Use tabs/g)).toHaveLength(1);
    expectWarning('Not imported', '.clinerules/own.md, .clinerules/style.md.');
  });

  it.each([{ command: 'x', enabled: false }, null])(
    'keeps a server off which the section of another tool turns off with %o',
    async (own) => {
      await config(['claudecode']);
      await put(
        '.rulesync/mcp.json',
        JSON.stringify({
          mcpServers: { x: { command: 'x' }, y: { command: 'y' } },
          copilot: { mcpServers: { x: own } },
        })
      );

      await migrateCommand({ static: true });
      await compileCommand({});

      expect(await read('.mcp.json')).not.toContain('"x"');
      expect(await read('.mcp.json')).toContain('"y"');
      expectWarning('"x" is off', 'copilot', 'Remove the switch');
    }
  );

  it('switches nothing on for a target which rulesync.jsonc does not name', async () => {
    await config(['cursor']);
    await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
    await put('.rulesync/mcp.json', '{"mcpServers":{"x":{"command":"x"}}}');
    await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
    await put('.rulesync/subagents/a.md', '---\nname: a\ndescription: A\n---\nText.\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(await read('.promptscript/migrated/mcp-servers.prs')).toContain('enabled: false');
    expect(existsSync('.mcp.json') ? await read('.mcp.json') : '').not.toContain('"x"');
    expect(existsSync('.promptscript/migrated/hooks.prs')).toBe(false);
    expect(existsSync('.promptscript/agents')).toBe(false);
    expectWarning('"x" is off', 'claude', 'Remove the switch');
    expectWarning('not on in rulesync.jsonc for your targets', 'subagents, hooks');
  });

  describe('with something which rulesync keeps off', () => {
    async function outputs(): Promise<string> {
      const entries = await readdir('.', { recursive: true, withFileTypes: true });
      const files = entries
        .filter((entry) => entry.isFile() && !entry.parentPath.startsWith('.rulesync'))
        .map((entry) => join(entry.parentPath, entry.name));
      return (await Promise.all(files.map(read))).join('\n');
    }

    async function migrateAndCompile(names?: string[]): Promise<void> {
      await migrateCommand({ static: true, ...(names ? { targets: names } : {}) });
      expect(process.exitCode).toBeUndefined();
      await compileCommand({});
      expect(process.exitCode).toBeUndefined();
    }

    it.each([
      ['a list', { targets: ['*'], features: ['mcp'] }],
      ['no list for the others', { targets: { '*': ['mcp'] } }],
    ])('takes no rules without the feature, with %s', async (_name, json) => {
      await put('rulesync.jsonc', JSON.stringify(json));
      await put('.rulesync/rules/a.md', '---\nroot: true\n---\n\nUse tabs.\n');

      await migrateCommand({ static: true, targets: ['claude'] });

      expectWarning('not on in rulesync.jsonc for your targets', 'rules');
      expect(await outputs()).not.toContain('Use tabs.');
    });

    it.each([
      ['include', { include: ['style', 'sub/deep.md'] }, ['Use tabs', 'Deep rule']],
      ['an empty include', { include: [] }, []],
      ['every name', { include: ['*'] }, ['Use tabs', 'Deep rule', 'Commit after', 'Main']],
      ['includeRoot', { includeRoot: false }, ['Use tabs', 'Deep rule', 'Commit after']],
    ])('takes only the rules which the options select: %s', async (_name, rules, kept) => {
      await put('rulesync.jsonc', JSON.stringify({ targets: { claudecode: { rules } } }));
      await put('.rulesync/rules/style.md', 'Use tabs.\n');
      await put('.rulesync/rules/sub/deep.md', 'Deep rule.\n');
      await put('.rulesync/rules/.curated/release.md', 'Commit after each task.\n');
      await put('.rulesync/rules/main.md', '---\nroot: true\n---\n\nMain.\n');

      await migrateAndCompile();

      const text = await read('CLAUDE.md');
      for (const rule of ['Use tabs', 'Deep rule', 'Commit after', 'Main']) {
        expect([rule, text.includes(rule)]).toEqual([rule, (kept as string[]).includes(rule)]);
      }
    });

    /** Both strict checks have no word about the lists. */
    async function expectStrict(): Promise<void> {
      await validateCommand({ strict: true });
      await compileCommand({ strict: true, force: true });
      expect(process.exitCode).toBeUndefined();
    }

    it.each([
      ['its targets', 'targets: [claudecode]', 'claude'],
      ['a negative switch', 'cursor:\n  enabled: false', 'claude'],
      ['a switch', 'cursor:\n  disabled: true', 'claude'],
      ['a manual mode', 'cursor:\n  trigger: manual', 'claude'],
      ['a place of its own', 'claudecode:\n  channel: output-style', 'cursor'],
      ['its targets, for some files', 'targets: [cursor]\nglobs: ["src/**"]', 'cursor'],
    ])('gives a rule only to the target which has it by %s', async (_name, header, target) => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', `---\n${header}\n---\n\n# Part\n\nRule of a.\n\n- One\n`);
      await put('.rulesync/rules/b.md', 'Rule of b.\n');

      await migrateAndCompile();

      const files = { claude: '.claude/rules/a.md', cursor: '.cursor/rules/a.mdc' };
      const other = target === 'claude' ? files.cursor : files.claude;
      const text = await read(files[target as keyof typeof files]);
      expect(text).toMatch(/# Part\n\nRule of a\.\n\n- One/);
      expect(text).toContain(header.includes('globs') ? 'src/**' : '**/*');
      expect(existsSync(other)).toBe(false);
      expect(await read('CLAUDE.md')).toContain('Rule of b.');
      expect(await read('CLAUDE.md')).not.toContain('Rule of a.');
      expect(await read('.cursor/rules/project.mdc')).toContain('Rule of b.');
      expectWarning('@guards with onlyFor', `rules/a.md (${target})`);
      expect(warnings.join('\n')).not.toContain('now it is for every target');
      expect(await read('.promptscript/project.prs')).toContain('syntax: "1.8.0"');
      await expectStrict();
    });

    it('keeps text and the syntax when all targets have a rule', async () => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', '---\ntargets: [claudecode, cursor]\n---\n\nRule of a.\n');

      await migrateAndCompile();

      expect(await read('CLAUDE.md')).toContain('Rule of a.');
      expect(await program()).not.toMatch(/onlyFor|1\.8\.0/);
    });

    it.each([
      [['claudecode', 'codexcli'], 'targets: [codexcli]', 'claude'],
      // Grok Build has the folder of Claude Code in PromptScript
      [['claudecode', 'grokbuild'], 'targets: [grokbuild]', 'claude'],
    ])('leaves out a rule which no target can have alone: %j', async (tools, header, name) => {
      await config(tools);
      await put('.rulesync/rules/a.md', `---\n${header}\n---\n\nRule of a.\n`);
      await put('.rulesync/rules/b.md', 'Rule of b.\n');

      await migrateAndCompile();

      expect(await outputs()).not.toContain('Rule of a.');
      expectWarning('These rules were left out', `rules/a.md (not for ${name})`, '@context');
    });

    it.each([true, false])(
      'does not import a changed output with a rule for some targets, config: %s',
      async (hasConfig) => {
        await config(['claudecode', 'cursor']);
        if (hasConfig) {
          await put(
            'promptscript.yaml',
            'id: own\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - cursor\n'
          );
        }
        await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\n---\n\nRule of a.\n');
        await put('.rulesync/rules/b.md', 'Rule of b.\n');
        await put('CLAUDE.md', 'Rule of a.\r\n\r\nMy own text.\n');
        await put('AGENTS.md', 'Rule of b.\r\n\r\nOther text.\r\n');

        await migrateCommand({ static: true });
        await compileCommand({ force: true });

        const cursor = await read('.cursor/rules/project.mdc');
        expect(cursor).toContain('Other text.');
        expect(cursor).not.toMatch(/Rule of a|My own text/);
        expectWarning('Not imported', 'CLAUDE.md', 'prs import CLAUDE.md');
      }
    );

    it('names a target which has a rule but no place for it', async () => {
      await config(['claudecode', 'codexcli', 'cursor']);
      await put(
        '.rulesync/rules/a.md',
        '---\ntargets: [claudecode, codexcli]\n---\n\nRule of a.\n'
      );

      await migrateAndCompile();

      expect(await read('.claude/rules/a.md')).toContain('Rule of a.');
      expectWarning('Configured targets that do not write them: codex.');
    });

    it('does the same in a project with a config, but not for a prompt', async () => {
      await config(['claudecode', 'cursor']);
      await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n  - codex\n');
      await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\n---\n\nRule of a.\n');
      await put('.rulesync/rules/b.md', 'Rule of b.\n');

      await migrateCommand({ llm: true });

      expectWarning('The prompt does not have the rules', 'rules/a.md', '--static');
      const prompt = await read('.promptscript/migration-prompt.md');
      expect(prompt).toContain('rules/b.md');
      expect(prompt).not.toContain('rules/a.md');

      await migrateAndCompile();

      expect(await read('AGENTS.md')).toContain('Rule of b.');
      expect(await read('AGENTS.md')).not.toContain('Rule of a.');
      expect(await read('.claude/rules/a.md')).toContain('Rule of a.');
      expectWarning('rulesync has no rules for codex');
    });

    it('has no rule for some targets in the prompt of a new project', async () => {
      await config(['claudecode', 'cursor']);
      await put('.rulesync/rules/a.md', '---\ntargets: [claudecode]\n---\n\nRule of a.\n');
      await put('.rulesync/rules/b.md', 'Rule of b.\n');

      await migrateCommand({ llm: true, targets: ['claude', 'cursor'] });

      const prompt = await read('.promptscript/migration-prompt.md');
      expect(prompt).toContain('rules/b.md');
      expect(prompt).not.toContain('rules/a.md');
    });

    const skill = (name: string, header: string): Promise<void> =>
      put(
        `.rulesync/skills/${name}/SKILL.md`,
        `---\nname: ${name}\ndescription: D\n${header}\n---\n\nText of ${name}.\n`
      );

    it('gives a skill to no target which must not have it', async () => {
      await config(['claudecode', 'factorydroid', 'codexcli']);
      await skill('free', 'targets: ["*"]');
      await skill('release', 'factorydroid:\n  enabled: false');
      await skill('mine', 'targets: [claudecode]');
      await skill('nobody', 'targets: [tabnine]');
      await put('.rulesync/skills/nobody/notes.md', 'Notes.\n');
      await skill('asked', 'codexcli:\n  policy:\n    allow_implicit_invocation: false');
      await skill('called', 'disable-model-invocation: true');
      await skill(
        'open',
        'disable-model-invocation: true\ncodexcli:\n  policy:\n    allow_implicit_invocation: true'
      );

      await migrateAndCompile();

      const has = (folder: string): string[] =>
        ['asked', 'called', 'free', 'mine', 'nobody', 'open', 'release'].filter((name) =>
          existsSync(`${folder}/skills/${name}/SKILL.md`)
        );
      expect(has('.claude')).toEqual(['asked', 'called', 'free', 'mine', 'open', 'release']);
      expect(has('.factory')).toEqual(['asked', 'called', 'free', 'open']);
      // The switch in the section of Codex is not taken, so the shared one counts
      expect(has('.agents')).toEqual(['free', 'release']);
      expect(existsSync('.promptscript/skills/nobody')).toBe(false);
      const called = await read('.claude/skills/called/SKILL.md');
      expect(called).toContain('disable-model-invocation: true');
      expect(called).not.toContain('only-for');
      expectWarning('Only for claude, factory: ', 'asked/SKILL.md, ', 'called/SKILL.md');
      expectWarning('Only for claude, codex: ', 'release/SKILL.md');
      expectWarning('These files were left out', 'nobody/SKILL.md');
    });

    it('gives a skill to Cursor only when no other tool reads it there', async () => {
      await config(['claudecode', 'cursor', 'codexcli', 'ampcode', 'amp']);
      await skill('cursor', 'targets: [cursor]');
      await skill('codex', 'targets: [cursor, codexcli]');

      await migrateAndCompile();

      expect(existsSync('.promptscript/skills/cursor')).toBe(false);
      expect(existsSync('.agents/skills/codex/SKILL.md')).toBe(true);
      expect(existsSync('.claude/skills/codex')).toBe(false);
      expectWarning('These files were left out', 'cursor/SKILL.md', 'reach a tool which must not');
    });

    it('gives a skill without a header to one target', async () => {
      await put('rulesync.jsonc', '{"targets":{"claudecode":["*"],"factorydroid":["rules"]}}');
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('.rulesync/skills/plain/SKILL.md', 'No header.\n');

      await migrateAndCompile();

      expect(await read('.claude/skills/plain/SKILL.md')).toContain('No header.');
      expect(existsSync('.factory/skills/plain')).toBe(false);
    });

    it('keeps the shared switches of a skill, and those of a section keep the tool out', async () => {
      await config(['claudecode', 'factorydroid']);
      await skill('release', 'factorydroid:\n  disable-model-invocation: true');
      await skill(
        'own',
        'disable-model-invocation: true\nclaudecode:\n  disable-model-invocation: false'
      );
      await skill('hidden', 'user-invocable: false');

      await migrateAndCompile();

      const text = (name: string): Promise<string> => read(`.claude/skills/${name}/SKILL.md`);
      expect(await text('release')).not.toContain('disable-model-invocation');
      expect(existsSync('.factory/skills/release')).toBe(false);
      expect(await text('own')).toContain('disable-model-invocation: true');
      expect(await text('hidden')).toContain('user-invocable: false');
      expectWarning('release/SKILL.md', 'factorydroid.disable-model-invocation');
    });

    it('raises the entry also when there are only files with a list', async () => {
      await config(['claudecode', 'factorydroid']);
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - factory\n'
      );
      await put(
        '.promptscript/project.prs',
        '@meta { id: "own" syntax: "1.6.0" }\n@identity {\n  """\n  I\n  """\n}\n'
      );
      await skill('release', 'factorydroid:\n  enabled: false');

      await migrateAndCompile();

      expect(await read('.promptscript/project.prs')).toContain('syntax: "1.8.0"');
      expect(existsSync('.claude/skills/release/SKILL.md')).toBe(true);
      expect(existsSync('.factory/skills/release')).toBe(false);
    });

    it.each([
      ['an unknown version', '@meta { id: "own" syntax: "newest" }\n', 'unknown syntax "newest"'],
      [
        'text which reads another way in a newer one',
        '@meta { id: "own" syntax: "1.5.0" }\n# """"\n',
        'syntax "1.5.0", which cannot be raised',
      ],
    ])('writes nothing when a list would not count: %s', async (_name, entry, reason) => {
      await config(['claudecode', 'factorydroid']);
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - factory\n'
      );
      await put('.promptscript/project.prs', entry);
      await skill('release', 'factorydroid:\n  enabled: false');
      const errors = vi.spyOn(ConsoleOutput, 'error').mockReturnValue(undefined);

      await migrateCommand({ static: true });

      expect(process.exitCode).toBe(1);
      expect(errors.mock.calls.join('\n')).toContain(reason);
      expect(existsSync('.promptscript/skills')).toBe(false);
    });

    it('gives an agent and a command to no target which must not have them', async () => {
      await config(['claudecode', 'opencode']);
      const agent = (name: string, header: string): Promise<void> =>
        put(
          `.rulesync/subagents/${name}.md`,
          `---\nname: ${name}\ndescription: D\n${header}\n---\nText.\n`
        );
      await agent('mine', 'targets: [claudecode]\nopencode:\n  model: a/b');
      await agent('off', 'opencode:\n  disable: true');
      await agent('nobody', 'targets: [cursor]');
      const command = (name: string, header: string): Promise<void> =>
        put(`.rulesync/commands/${name}.md`, `---\ndescription: D\n${header}\n---\nText.\n`);
      await command('mine', 'targets: [claudecode]');
      await command('asked', 'disable-model-invocation: true');
      await command('free', 'targets: [claudecode, opencode]');

      await migrateAndCompile();

      expect(await readdir('.claude/agents')).toEqual(['mine.md', 'off.md']);
      expect(existsSync('.opencode/agents')).toBe(false);
      expect(await readdir('.promptscript/agents')).toEqual(['mine.md', 'off.md']);
      expect(await readdir('.claude/commands')).toEqual(['free.md', 'mine.md']);
      expect(await readdir('.opencode/commands')).toEqual(['free.md']);
      expectWarning('These files were left out', 'commands/asked.md', 'subagents/nobody.md');
      await expectStrict();
    });

    it.each([false, true])(
      'names a folder in the place of the file for Cline, with a config: %s',
      async (hasConfig) => {
        await config(['cline']);
        await put('.rulesync/rules/style.md', 'Use tabs.\n');
        await put('.clinerules/style.md', 'Use tabs.\n');
        const yaml = 'id: own\nsyntax: "1.7.0"\ntargets:\n  - cline';
        if (hasConfig) await put('promptscript.yaml', `${yaml}\n`);

        await migrateCommand({ static: true });

        expectWarning('.clinerules is a folder', 'output: .clinerules/promptscript.md');
        await put('promptscript.yaml', `${yaml}:\n      output: .clinerules/promptscript.md\n`);
        await compileCommand({});
        expect(process.exitCode).toBeUndefined();
        expect(await read('.clinerules/promptscript.md')).toContain('Use tabs.');
      }
    );

    it('names what a second migration leaves behind', async () => {
      await config(['claudecode']);
      await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('.rulesync/rules/b.md', 'Rule of b.\n');
      await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
      await migrateCommand({ static: true });
      await rm('.rulesync/hooks.json');
      await put('.rulesync/rules/b.md', '---\ntargets: [cursor]\n---\n\nRule of b.\n');

      await migrateCommand({ static: true, force: true });

      expectWarning('These rules were left out', 'rules/b.md (not for claude)');
      expectWarning(
        'did not write these files',
        '/context.prs, .promptscript/migrated/hooks.prs. Delete'
      );
      expect(await read('.promptscript/migrated/project.prs')).not.toContain('Rule of b.');
    });
  });
});
