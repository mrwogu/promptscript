import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

describe('messages of a migration from another tool', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let projectDir: string;
  let warnings: string[];
  let infos: string[];

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-messages-'));
    process.chdir(projectDir);
    process.env['HOME'] = projectDir;
    warnings = [];
    infos = [];
    vi.spyOn(ConsoleOutput, 'warn').mockImplementation((text) => {
      warnings.push(text);
    });
    vi.spyOn(ConsoleOutput, 'info').mockImplementation((text) => {
      infos.push(text);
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

  async function migrate(): Promise<void> {
    await migrateCommand({ static: true });
    expect(process.exitCode).toBeUndefined();
  }

  function rulesync(targets: unknown, more: object = {}): Promise<void> {
    return put('rulesync.jsonc', JSON.stringify({ targets, features: ['*'], ...more }));
  }

  function ruler(...lines: string[]): Promise<void> {
    return put('.ruler/ruler.toml', lines.join('\n'));
  }

  function ownProject(...targets: string[]): Promise<void> {
    const list = targets.map((name) => `  - ${name}\n`).join('');
    return put('promptscript.yaml', `id: own\nsyntax: "1.6.0"\ntargets:\n${list}`);
  }

  const mentions = (): string[] => warnings.filter((text) => text.includes('points into'));
  const oldFiles = (): string[] => infos.filter((text) => text.includes('stay next to'));
  const shared = (): string[] => warnings.filter((text) => text.includes('None of your targets'));
  const settings = (): string[] => warnings.filter((text) => text.startsWith('These settings of'));

  describe('texts which point into the old folder', () => {
    it.each([false, true])('are named in one line for rulesync, own config: %j', async (isOwn) => {
      await rulesync(['claudecode']);
      if (isOwn) await ownProject('claude');
      await put('.rulesync/rules/a.md', 'Change only `.rulesync/rules/a.md` Kite9.\n');
      await put(
        '.rulesync/subagents/one.md',
        '---\nname: one\ndescription: One\n---\n\nRead `.rulesync/skills/s/more.md`.\n'
      );
      await put('.rulesync/subagents/two.md', '---\nname: two\ndescription: T\n---\n\nRun.\n');
      await put('.rulesync/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nText.\n');
      await put('.rulesync/skills/s/more.md', 'See .rulesync/rules/.\n');
      await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"sh .rulesync/x.sh"}]}}');

      await migrate();

      expect(mentions()).toHaveLength(1);
      const [text] = mentions();
      expect(text).toContain('.promptscript/agents/one.md');
      expect(text).toContain('.promptscript/skills/s/more.md');
      expect(text).toContain('.promptscript/migrated/');
      expect(text).not.toMatch(/two\.md|SKILL\.md|stop-1|Kite9/);
    });

    it('are named for Ruler', async () => {
      await ruler('default_agents = ["claude"]');
      await put('.ruler/AGENTS.md', 'Rules are in `.ruler/`.\n');

      await migrate();

      expect(mentions()).toEqual([expect.stringContaining('points into .ruler/, so look at them')]);
    });

    it('give no message when there are none', async () => {
      await rulesync(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');

      await migrate();

      expect(mentions()).toEqual([]);
    });
  });

  describe('old files', () => {
    it.each([false, true])('of rulesync are named once, own config: %j', async (isOwn) => {
      await rulesync(['claudecode', 'opencode']);
      if (isOwn) await ownProject('claude', 'opencode');
      await put('.rulesync/rules/main.md', '---\nroot: true\n---\n\nMain.\n');
      await put('.rulesync/rules/git.md', 'Rule for Git.\n');
      await put('.rulesync/rules/ts.md', '---\nglobs: ["**/*.ts"]\n---\n\nRule for TS.\n');
      for (const name of ['git', 'ts', 'mine']) await put(`.claude/rules/${name}.md`, 'Old.\n');
      await put('.opencode/memories/git.md', 'Rule for Git.\n');
      await put('.windsurf/rules/git.md', 'Of a tool which is no target.\n');

      await migrate();

      expect(oldFiles()).toEqual([
        'These files of rulesync stay next to the new ones: .claude/rules/git.md, ' +
          '.opencode/memories/git.md. Their text is there twice until you delete them.',
      ]);
      await compileCommand({ force: true });
      expect(existsSync('.claude/rules/git.md')).toBe(true);
    });

    it('are not named when a compile replaces them', async () => {
      await rulesync(['cursor']);
      await put('.rulesync/rules/project.md', 'Rule.\n');
      await put('.cursor/rules/project.mdc', 'Rule.\n');

      await migrate();

      expect(oldFiles()).toEqual([]);
    });

    it('of Ruler are known by their first line', async () => {
      await ruler('default_agents = ["cursor", "windsurf", "trae"]');
      await put('.ruler/AGENTS.md', 'Use tabs.\n');
      const old = '<!-- Source: .ruler/AGENTS.md -->\n\nUse tabs.\n';
      await put(
        '.cursor/rules/ruler_cursor_instructions.mdc',
        `---\nalwaysApply: true\n---\n${old}`
      );
      await put('.cursor/rules/mine.mdc', '---\nalwaysApply: true\n---\nMine.\n');
      await put('.kiro/steering/ruler.md', old);
      await put('elsewhere/a.md', old);
      await symlink(resolve('elsewhere'), '.windsurf', 'junction');
      await put('elsewhere/rules/b.md', old);
      await put('.trae/rules/large.md', `${old}${'x'.repeat(1024 * 1024)}`);

      await migrate();

      expect(oldFiles()).toEqual([
        expect.stringContaining(
          'These files of Ruler stay next to the new ones: .cursor/rules/ruler_cursor_instructions.mdc. '
        ),
      ]);
    });

    it('of rulesync are not looked for below a link', async () => {
      await rulesync(['claudecode']);
      await put('.rulesync/rules/git.md', 'Rule for Git.\n');
      await put('elsewhere/rules/git.md', 'Rule for Git.\n');
      await symlink(resolve('elsewhere'), '.claude', 'junction');

      await migrate();

      expect(oldFiles()).toEqual([]);
    });

    it('are not named when a config writes the output in another way', async () => {
      await rulesync(['cursor']);
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\ntargets:\n  - cursor: { output: ./.cursor/rules/git.mdc }\n'
      );
      await put('.rulesync/rules/git.md', 'Rule for Git.\n');
      await put('.cursor/rules/git.mdc', 'Rule for Git.\n');

      await migrate();

      expect(oldFiles()).toEqual([]);
    });

    it
      .skipIf(process.platform === 'win32' || process.getuid?.() === 0)
      .each(['.windsurf/rules/closed', '.qwen', '.agents/skills/s'])(
      'do not stop the command when nobody can read %s',
      async (closed) => {
        await ruler('default_agents = ["cursor", "windsurf", "codex"]');
        await put('.ruler/AGENTS.md', 'Use tabs.\n');
        await put('.ruler/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nText.\n');
        const old = '<!-- Source: .ruler/AGENTS.md -->\n\nUse tabs.\n';
        await put('.cursor/rules/old.mdc', old);
        await put(`${closed}/rules/old.md`, old);
        await chmod(closed, 0o000);
        try {
          await migrate();
        } finally {
          await chmod(closed, 0o755);
        }

        expect(oldFiles()).toEqual([
          expect.stringContaining('the new ones: .cursor/rules/old.mdc. '),
        ]);
        expect(existsSync('.promptscript/project.prs')).toBe(true);
      }
    );

    it('are not named when no rule was taken', async () => {
      await ruler('default_agents = ["cursor"]', '[mcp_servers.a]', 'command = "a"');
      await put('.cursor/rules/old.mdc', '<!-- Source: .ruler/AGENTS.md -->\n\nUse tabs.\n');

      await migrate();

      expect(oldFiles()).toEqual([]);
    });
  });

  // Windows has no such names
  describe.skipIf(process.platform === 'win32')('file names with control characters', () => {
    const NAME = 'a\u001B[2J\u202E\nb';

    it.each([false, true])('are printed without them, own config: %j', async (isOwn) => {
      const lines: string[] = [];
      for (const method of ['success', 'muted'] as const) {
        vi.spyOn(ConsoleOutput, method).mockImplementation((text) => {
          lines.push(text);
        });
      }
      await ruler('default_agents = ["cursor"]');
      if (isOwn) await ownProject('cursor');
      await put(`.ruler/${NAME}.md`, 'Rules are in `.ruler/`.\n');
      await put(`.ruler/${NAME}.txt`, 'Text.\n');
      await put('.ruler/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nText.\n');
      await put(`.ruler/skills/s/${NAME}.md`, 'See .ruler/.\n');
      await put(`.cursor/rules/${NAME}.mdc`, '<!-- Source: .ruler/a.md -->\n\nUse tabs.\n');

      await migrate();

      expect(oldFiles()).toEqual([expect.stringContaining('.cursor/rules/a[2Jb.mdc')]);
      expect(mentions()).toEqual([expect.stringContaining('skills/s/a[2Jb.md')]);
      expect(lines.join()).toContain('skills/s/a[2Jb.md');
      // eslint-disable-next-line no-control-regex
      expect([...warnings, ...infos, ...lines].join()).not.toMatch(/[\u0000-\u001F\u202E]/);
    });
  });

  it('keeps the lines of the permissions to copy', async () => {
    await rulesync(['claudecode']);
    await ownProject('claude');
    await put('.rulesync/permissions.json', '{"permission":{"bash":{"rm *":"deny"}}}');

    await migrate();

    const texts = warnings.filter((text) => text.includes('nothing enforces them'));
    expect(texts).toEqual([expect.stringMatching(/to its target:\n[^]*\n[^]*rm \*/)]);
  });

  describe('installed skills with the name of a migrated one', () => {
    const skill = (name: string, text = 'Old.', more = ''): string =>
      `---\nname: ${name}\ndescription: About ${name}\n${more}---\n\n${text}\n`;
    const installed = (): string[] => warnings.filter((text) => text.includes('already has these'));
    const MESSAGE =
      '.agents/skills already has these skills with another text: one, two. prs compile --force ' +
      'would replace the SKILL.md there. Rename one of them when you need both.';

    async function skills(folder: string): Promise<void> {
      const names = ['one', 'two', 'same', 'ours', 'new', 'linked', 'broken'];
      for (const name of names) await put(`${folder}/${name}/SKILL.md`, skill(name));
      await put(`${folder}/one/more.md`, 'More.\n');
      for (const name of ['one', 'two', 'other']) {
        await put(`.agents/skills/${name}/SKILL.md`, skill(name, 'Installed Kite9.'));
      }
      await put('.agents/skills/same/SKILL.md', skill('same', 'Old.', 'license: MIT\n'));
      const marker = '# promptscript-generated: static | source: a.prs | target: codex\n';
      const generated = skill('ours', 'Generated.').replace('---\n', `---\n${marker}`);
      await put('.agents/skills/ours/SKILL.md', generated);
      await put('elsewhere/SKILL.md', skill('linked', 'Installed.'));
      await symlink(resolve('elsewhere'), '.agents/skills/linked', 'junction');
      await put('.agents/skills/broken/SKILL.md', '---\nname: [\n---\n\nText.\n');
    }

    it.each([false, true])('are named in one line, own config: %j', async (isOwn) => {
      await rulesync(['codexcli', 'claudecode']);
      if (isOwn) await ownProject('codex', 'claude');
      await skills('.rulesync/skills');

      await migrate();

      expect(installed()).toEqual([MESSAGE]);
    });

    it('are named for Ruler, in the version which it gives to the target', async () => {
      await ruler('default_agents = ["cursor"]');
      await skills('.ruler/skills');

      await migrate();

      expect(installed()).toEqual([MESSAGE]);
    });

    it('are not named when no target writes them there', async () => {
      await rulesync(['codexcli', 'claudecode']);
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\ntargets:\n  - claude\n  - codex: { includeSkills: [same] }\n'
      );
      await skills('.rulesync/skills');

      await migrate();

      expect(installed()).toEqual([]);
    });
  });

  it('names all hooks with a file in the old folder in one line', async () => {
    await rulesync(['claudecode']);
    await put(
      '.rulesync/hooks.json',
      '{"hooks":{"stop":[{"command":"sh .rulesync/a.sh"},{"command":"true"},{"command":"sh .rulesync/b.sh"}]}}'
    );

    await migrate();

    const texts = warnings.filter((text) => text.includes('run a file in .rulesync/'));
    expect(texts).toEqual([expect.stringContaining('.rulesync/: stop-1, stop-3. ')]);
    expect(texts[0]).toContain('with the files it uses');
  });

  describe('agentsmd and agentsskills', () => {
    beforeEach(async () => {
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('.rulesync/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nText.\n');
    });

    it.each([
      ['codexcli', undefined],
      ['claudecode', 'None of your targets writes AGENTS.md or .agents/skills. '],
      ['opencode', 'None of your targets writes .agents/skills. '],
      ['amp', undefined],
      ['pi', 'None of your targets writes .agents/skills. '],
    ])('say something only when no target writes the same: %s', async (tool, expected) => {
      await rulesync(['agentsmd', 'agentsskills', tool]);

      await migrate();

      expect(warnings.join('\n')).not.toContain('has no target');
      const texts = expected === undefined ? [] : [expect.stringContaining(expected)];
      expect(shared()).toEqual(texts);
    });

    it('know the settings of an existing project', async () => {
      await rulesync(['agentsmd', 'agentsskills', 'claudecode']);
      const settings = '{ output: docs/A.md, skillBaseDir: ./.agents/skills/ }';
      await put(
        'promptscript.yaml',
        `id: own\nsyntax: "1.6.0"\ntargets:\n  - claude: { includeSkills: false }\n  - codex: ${settings}\n`
      );

      await migrate();

      expect(shared()).toEqual([expect.stringContaining('writes AGENTS.md. rulesync does')]);
    });

    it('know an output which is written in another way', async () => {
      await rulesync(['agentsmd', 'claudecode']);
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\ntargets:\n  - codex: { output: ./AGENTS.md }\n'
      );

      await migrate();

      expect(shared()).toEqual([]);
    });

    it('are enough to take the rules, and only these', async () => {
      await rulesync(['agentsmd']);
      await put('.rulesync/mcp.json', '{"mcpServers":{"m":{"command":"m"}}}');

      await migrateCommand({ static: true, targets: ['claude'] });
      await compileCommand({});

      expect(process.exitCode).toBeUndefined();
      expect(await readFile('CLAUDE.md', 'utf-8')).toContain('Rule of a.');
      expect(existsSync('.mcp.json')).toBe(false);
      expect(shared()).toEqual([expect.stringContaining('writes AGENTS.md. rulesync does')]);
      expect(warnings.join('\n')).toContain('rulesync has no rules for claude');
      expect(warnings.join('\n')).toContain('so they were not taken: skills, mcp.');
    });

    it('say nothing about a feature which is off or has no files', async () => {
      await rulesync({ agentsmd: ['skills'], agentsskills: ['rules'], claudecode: ['*'] });

      await migrate();

      expect(shared()).toEqual([]);
    });

    it('is the same for agentsmd of Ruler', async () => {
      await rm('.rulesync', { recursive: true });
      await ruler('default_agents = ["agentsmd", "claude", "firebase"]');
      await put('.ruler/AGENTS.md', 'Use tabs.\n');

      await migrate();

      expect(shared()).toEqual([expect.stringContaining('writes AGENTS.md. Ruler does')]);
      expect(warnings.filter((text) => text.includes('has no target'))).toEqual([
        'PromptScript has no target for these Ruler agents: firebase.',
      ]);
    });
  });

  describe('settings', () => {
    it.each([
      [{ inputRoot: '.', outputRoots: ['./'], sources: [] }, []],
      [{ inputRoots: ['./.rulesync'], flattenedCommandNaming: 'basename' }, []],
      [{ inputRoot: './', gitignoreDestination: 'gitignore', dryRun: false }, []],
      [{ inputRoot: '..', outputRoots: ['.', 'app'] }, ['inputRoot, outputRoots.']],
    ])('of rulesync are named only when they change something: %j', async (more, names) => {
      await rulesync(['claudecode'], more);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');

      await migrate();

      expect(settings()).toEqual(names.map((text) => expect.stringContaining(text)));
    });

    it.each([
      [['[gitignore]', 'enabled = true', 'local = false', '[backup]', 'enabled = true'], []],
      [['[mcp]', 'enabled = true', 'merge_strategy = "merge"'], []],
      [['[agents]', 'cleanup_orphaned = false'], []],
      [['[agents.claude.mcp]', 'enabled = true', 'merge_strategy = "merge"'], []],
      [
        ['[gitignore]', 'enabled = false', '[mcp]', 'merge_strategy = "overwrite"'],
        ['gitignore, mcp.'],
      ],
      [['gitignore = true'], ['gitignore.']],
      [['[agents]', 'cleanup_orphaned = true'], ['agents.cleanup_orphaned.']],
      [['[agents.claude.mcp]', 'merge_strategy = "overwrite"'], ['agents.claude.mcp.']],
    ])('of Ruler are named only when they change something: %j', async (lines, names) => {
      await ruler('default_agents = ["claude"]', ...lines);
      await put('.ruler/AGENTS.md', 'Use tabs.\n');

      await migrate();

      expect(settings()).toEqual(names.map((text) => expect.stringContaining(text)));
    });
  });
});
