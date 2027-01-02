import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import {
  appendFile,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { importCommand } from '../commands/import.js';
import { initCommand } from '../commands/init.js';
import { migrateCommand } from '../commands/migrate.js';
import { validateCommand } from '../commands/validate.js';
import { copyOf } from '../migrate-sources/foreign-project.js';
import { ConsoleOutput, LogLevel, setContext } from '../output/console.js';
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

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

const OWN_TEXT = (tool: string): string =>
  `If you added your own text to a file that ${tool} generated, save it now. For each such file ` +
  'run: prs import <file> --output .promptscript/<name>. Use a different <name> for each file, ' +
  'for example claude-md. Then add one line "@use ./<name>/imported" for each <name> to ' +
  `.promptscript/project.prs. Open each imported.prs and delete the rules of ${tool}, so that ` +
  `only your own text stays. The next steps can replace or delete the files of ${tool}.`;
const WARNINGS = (folder: string): string =>
  `Read the warnings above, if there are any. Move what you still need out of ${folder}/, for ` +
  'example a secret or an MCP server which was left out.';

describe('messages of a migration from another tool', () => {
  const originalCwd = process.cwd();
  let warnings: string[];
  let infos: string[];
  let steps: string[];

  /** The texts which the command prints with a method */
  function printed(method: 'warn' | 'info' | 'muted' | 'success'): string[] {
    const texts: string[] = [];
    vi.spyOn(ConsoleOutput, method).mockImplementation((text) => {
      texts.push(text);
    });
    return texts;
  }

  beforeEach(async () => {
    process.chdir(await mkdtemp(join(tmpdir(), 'promptscript-messages-')));
    vi.stubEnv('HOME', process.cwd());
    warnings = printed('warn');
    infos = printed('info');
    steps = printed('muted');
  });

  afterEach(async () => {
    const projectDir = process.cwd();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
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
  /** The steps with a text, without their numbers */
  const stepsWith = (text: string): string[] =>
    steps.filter((step) => step.includes(text)).map((step) => step.replace(/^\d+\. /, ''));
  const oldFiles = (): string[] => stepsWith('Delete these old files');
  const otherFiles = (): string[] => stepsWith('have another text');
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
      await put('.claude/rules/git.md', '---\npaths: **\n---\n\nRule for Git.  \r\n\r\n');
      await put('.claude/rules/ts.md', 'Rule for TS.\n');
      await put('.claude/rules/mine.md', 'Rule for Git.\n');
      await put('.opencode/memories/git.md', 'Rule for Git.\n');
      await put('.windsurf/rules/git.md', 'Of a tool which is no target.\n');

      await migrate();

      expect(oldFiles()).toEqual([
        'Delete these old files of rulesync: .claude/rules/git.md, .opencode/memories/git.md. ' +
          'Their rules are now in the new files too.',
      ]);
      await compileCommand({ force: true });
      expect(existsSync('.claude/rules/git.md')).toBe(true);
    });

    it('of rulesync are not named when they have another text', async () => {
      await rulesync(['claudecode', 'cursor', 'opencode']);
      await put('.rulesync/rules/git.md', 'Rule for Git.\n');
      await put('.claude/rules/git.md', 'Own text Kite9.\n');
      await put('.cursor/rules/git.mdc', 'Rule for Git. Own text Kite9.\n');
      await mkdir('.opencode/memories/git.md', { recursive: true });

      await migrate();

      expect([...oldFiles(), ...otherFiles()]).toEqual([]);
    });

    describe('with a header', () => {
      const RULE = '---\ndescription: About  Git\n---\n\n```py\nif a:\n    b()\nc()\n```\n';
      const BODY = '```py\nif a:\n    b()\nc()\n```\n';

      it.each([
        ['the fields of the tool', 'alwaysApply: true\nglobs: **/*,src/**, a/*', BODY],
        ['a list', 'paths:\n  - "**/*"\n- a', BODY],
        [
          'the description of the rule',
          'description: >-\n  About\n  Git\ntrigger: always_on',
          BODY,
        ],
      ])('of rulesync are copies with %s', async (_name, header, body) => {
        await rulesync(['claudecode']);
        await put('.rulesync/rules/git.md', RULE);
        await put('.claude/rules/git.md', `---\n${header}\n---\n${body}`);

        await migrate();

        expect(oldFiles()).toHaveLength(1);
      });

      it.each([
        ['another description', 'description: Never delete tags', BODY],
        ['a description which is no YAML', 'description: [a', BODY],
        ['a comment', '# Keep the branches\nalwaysApply: true', BODY],
        ['a comment after a value', 'alwaysApply: true # Keep the branches', BODY],
        ['another field', 'alwaysApply: true\nowner: me', BODY],
        ['a sentence', 'My own note about releases.', BODY],
        ['a sentence in a field', 'paths:\n  - Never delete tags', BODY],
        ['other spaces in the code', 'alwaysApply: true', BODY.replace('c()', '    c()')],
      ])('of rulesync are no copies with %s', async (_name, header, body) => {
        await rulesync(['claudecode']);
        await put('.rulesync/rules/git.md', RULE);
        await put('.claude/rules/git.md', `---\n${header}\n---\n${body}`);

        await migrate();

        expect(oldFiles()).toEqual([]);
      });
    });

    it('are named when only the config of Ruler has them as an output', async () => {
      await ruler(
        'default_agents = ["cursor"]',
        '[agents.cursor]',
        'output_path = ".cursor/rules/old.mdc"'
      );
      await ownProject('cursor');
      await put('.ruler/a.md', 'Rule of a.\n');
      await put('.cursor/rules/old.mdc', '<!-- Source: .ruler/a.md -->\n\nRule of a.\n');

      await migrate();

      expect(oldFiles()).toEqual([expect.stringContaining('of Ruler: .cursor/rules/old.mdc. ')]);
    });

    it('are not named when a new config takes the output of Ruler', async () => {
      await ruler(
        'default_agents = ["cursor"]',
        '[agents.cursor]',
        'output_path = ".cursor/rules/old.mdc"'
      );
      await put('.ruler/a.md', 'Rule of a.\n');
      await put('.cursor/rules/old.mdc', '<!-- Source: .ruler/a.md -->\n\nRule of a.\n');

      await migrate();

      expect(oldFiles()).toEqual([]);
    });

    it.each([
      ['a list', 'description:\n  - Never delete tags', 0],
      ['a number', 'description: 1', 0],
      ['a switch', 'description: false', 0],
      ['nothing', 'description:', 1],
      ['an empty text', "description: ''", 1],
    ])('without a description are compared with %s there', async (_name, header, count) => {
      await rulesync(['claudecode']);
      await put('.rulesync/rules/git.md', 'Rule for Git.\n');
      await put('.claude/rules/git.md', `---\n${header}\n---\nRule for Git.\n`);

      await migrate();

      expect(oldFiles()).toHaveLength(count);
    });

    it('of Ruler are compared with each of their rules', async () => {
      await ruler('default_agents = ["cursor"]');
      await put('AGENTS.md', 'Root.\n');
      await put('.ruler/a.md', '---\ntitle: A\n---\nRule of a.\n');
      await put('.ruler/b.md', 'Rule of b.\n');
      const part = (path: string, text: string): string =>
        `<!-- Source: ${path} -->\n\n${text}\n\n`;
      const root = part('AGENTS.md', 'Root.');
      const first = part('.ruler/a.md', 'Rule of a.');
      const files = {
        same: `${root}${first}${part('.ruler\\b.md', 'Rule of b.')}`,
        whole: part('.ruler/a.md', '---\ntitle: A\n---\nRule of a.'),
        marked: `<!-- Generated by Ruler -->\n${first}`,
        changed: `${first}${part('.ruler/b.md', 'Rule of b. Own Kite9.')}`,
        header: `---\ndescription: Own Kite9\n---\n${first}`,
        gone: `${first}${part('.ruler/c.md', 'Rule of c.')}`,
        before: `<!-- Generated by Ruler -->\nOwn Kite9.\n${first}`,
        handbook: part('internal handbook', 'Own Kite9.'),
        folder: part('docs/a.md', 'Own Kite9.'),
      };
      for (const [name, text] of Object.entries(files))
        await put(`.cursor/rules/${name}.mdc`, text);

      await migrate();

      const paths = (...names: string[]): string =>
        names.map((name) => `.cursor/rules/${name}.mdc`).join(', ');
      expect(oldFiles()).toEqual([
        expect.stringContaining(`of Ruler: ${paths('marked', 'same', 'whole')}. Their`),
      ]);
      expect(otherFiles()).toEqual([
        `These files of Ruler have another text than your rules: ${paths('before', 'changed', 'gone', 'header')}. ` +
          'Look at them, and import your own text before you delete them.',
      ]);
    });

    it('are not named for a rule which was not selected', async () => {
      await rulesync(['claudecode']);
      for (const name of ['git', 'ts']) {
        await put(`.rulesync/rules/${name}.md`, `Rule for ${name}.\n`);
        await put(`.claude/rules/${name}.md`, `Rule for ${name}.\n`);
      }
      const services = createDefaultServices();
      const prompts = {
        input: async ({ default: value = 'own' }: { default?: string }) => value,
        confirm: async ({ default: value = false }: { default?: boolean }) => value,
        select: async ({ choices }: { choices: { value: string }[] }) =>
          ['migrate', 'static', 'skip'].find((name) => choices.some(({ value }) => value === name)),
        checkbox: async ({ choices }: { choices: { value: string; checked?: boolean }[] }) =>
          choices
            .filter(({ value, checked }) => checked && !value.endsWith('git.md'))
            .map(({ value }) => value),
      };

      await initCommand({}, { ...services, prompts } as unknown as typeof services);

      expect(process.exitCode).toBeUndefined();
      expect(oldFiles()).toEqual([expect.stringContaining('of rulesync: .claude/rules/ts.md. ')]);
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
          'Delete these old files of Ruler: .cursor/rules/ruler_cursor_instructions.mdc. '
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

        expect(oldFiles()).toEqual([expect.stringContaining('of Ruler: .cursor/rules/old.mdc. ')]);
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
          steps.push(text);
        });
      }
      await ruler('default_agents = ["cursor"]');
      if (isOwn) await ownProject('cursor');
      await put(`.ruler/${NAME}.md`, 'Rules are in `.ruler/`.\n');
      await put(`.ruler/${NAME}.txt`, 'Text.\n');
      await put('.ruler/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nText.\n');
      await put(`.ruler/skills/s/${NAME}.md`, 'See .ruler/.\n');
      await put('.ruler/b.md', 'Use tabs.\n');
      await put(`.cursor/rules/${NAME}.mdc`, '<!-- Source: .ruler/b.md -->\n\nUse tabs.\n');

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
    expect(texts).toHaveLength(1);
    const [, rest = ''] = texts[0]!.split('to its target:\n');
    expect(rest.split('\n').length).toBeGreaterThan(1);
    expect(rest).toContain('rm *');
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

    it.each([
      [{ include: ['a', 'root'] }, ['Rule of a.', 'Root.'], ['Secret rule.']],
      [{ includeRoot: false }, ['Rule of a.', 'Secret rule.'], ['Root.']],
    ])('give only the rules which the config selects: %j', async (rules, taken, left) => {
      await rulesync({ agentsmd: { rules } });
      await put('.rulesync/rules/root.md', '---\nroot: true\n---\n\nRoot.\n');
      await put('.rulesync/rules/private.md', 'Secret rule.\n');

      await migrateCommand({ static: true, targets: ['codex'] });
      await compileCommand({});

      expect(process.exitCode).toBeUndefined();
      const text = await readFile('AGENTS.md', 'utf-8');
      for (const part of taken) expect(text).toContain(part);
      for (const part of left) expect(text).not.toContain(part);
    });

    it('are enough to take the skills', async () => {
      await rulesync({ agentsskills: ['skills'] });

      await migrateCommand({ static: true, targets: ['codex'] });
      await compileCommand({});

      expect(process.exitCode).toBeUndefined();
      expect(await readFile('.agents/skills/s/SKILL.md', 'utf-8')).toContain('Text.');
      expect(shared()).toEqual([]);
    });

    it('are read from the header of a rule and of a skill', async () => {
      await rulesync({ agentsmd: ['rules'], agentsskills: ['skills'], claudecode: ['*'] });
      await put('.rulesync/rules/a.md', '---\ntargets: [agentsmd]\n---\n\nRule of a.\n');
      await put('.rulesync/rules/b.md', '---\ntargets: [agentsskills]\n---\n\nRule of b.\n');
      const skill = (name: string, target: string): string =>
        `---\nname: ${name}\ndescription: S\ntargets: [${target}]\n---\n\nText.\n`;
      await put('.rulesync/skills/s/SKILL.md', skill('s', 'agentsskills'));
      await put('.rulesync/skills/t/SKILL.md', skill('t', 'agentsmd'));

      await migrateCommand({ static: true, targets: ['codex'] });
      await compileCommand({});

      expect(process.exitCode).toBeUndefined();
      const text = await readFile('AGENTS.md', 'utf-8');
      expect(text).toContain('Rule of a.');
      expect(text).not.toContain('Rule of b.');
      expect(existsSync('.agents/skills/s/SKILL.md')).toBe(true);
      expect(existsSync('.agents/skills/t')).toBe(false);
    });

    it.each([
      [{}, 'writes AGENTS.md. '],
      [{ targets: ['*'], features: ['*'] }, 'writes AGENTS.md or .agents/skills. '],
      [{ targets: { '*': ['rules', 'skills'], agentsmd: [] } }, 'writes .agents/skills. '],
    ])('are written without a name too: %j', async (config, expected) => {
      await put('rulesync.jsonc', JSON.stringify(config));

      await migrateCommand({ static: true, targets: ['claude'] });

      expect(shared()).toEqual([expect.stringContaining(expected)]);
    });

    it.each([
      ['', 1],
      ['[agents.agentsmd]\nenabled = false', 0],
    ])('know that Ruler without agents writes for all, with %j', async (config, count) => {
      await rm('.rulesync', { recursive: true });
      await ruler(config);
      await put('.ruler/a.md', 'Use tabs.\n');

      await migrateCommand({ static: true, targets: ['claude'] });

      expect(shared()).toHaveLength(count);
    });

    it('name .agents/skills also when no tool of the config gets a skill', async () => {
      await rulesync({ agentsskills: ['skills'], claudecode: ['rules'] });

      await migrate();

      expect(existsSync('.promptscript/skills/s')).toBe(false);
      expect(shared()).toEqual([expect.stringContaining('writes .agents/skills. rulesync does')]);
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

  describe('the next steps', () => {
    const lines: string[] = [];

    beforeEach(async () => {
      lines.length = 0;
      for (const method of ['muted', 'info'] as const) {
        vi.spyOn(ConsoleOutput, method).mockImplementation((text) => {
          lines.push(text);
        });
      }
      await rulesync(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');
      await put('CLAUDE.md', 'Rule of a.\n');
    });

    it('fit a config which has only builds', async () => {
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\nbuilds:\n  web: { entry: src/web.prs, targets: [claude] }\n'
      );
      await put('src/web.prs', '@meta { id: "own" syntax: "1.6.0" }\n');

      await migrate();

      expect(lines).toEqual(
        expect.arrayContaining([
          expect.stringContaining('1. If you added your own text'),
          '3. Run: prs validate src/web.prs --strict',
          '4. Run: prs compile --all-builds --dry-run',
          '5. Run: prs compile --all-builds --force',
        ])
      );
      const place = '"@use ../.promptscript/<name>/imported" for each <name> to src/web.prs.';
      expect(lines[lines.findIndex((line) => line.startsWith('1. '))]).toContain(place);
      expect(warnings).toContainEqual(expect.stringContaining(place));
      await compileCommand({ allBuilds: true, dryRun: true, force: true });
      expect(process.exitCode).toBeUndefined();
    });

    it('name each entry file which can import the own text', async () => {
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\nbuilds:\n  a: { entry: a.prs, targets: [claude] }\n' +
          '  b: { entry: src/b.prs, targets: [claude] }\n'
      );
      for (const entry of ['a.prs', 'src/b.prs']) {
        await put(entry, '@meta { id: "own" syntax: "1.6.0" }\n');
      }

      await migrate();

      const places =
        'for each <name> to each entry file which needs the text: ' +
        '"@use ./.promptscript/<name>/imported" to a.prs, and ' +
        '"@use ../.promptscript/<name>/imported" to src/b.prs.';
      expect(lines.find((line) => line.startsWith('1. '))).toContain(places);
      expect(warnings).toContainEqual(expect.stringContaining(places));
    });

    it('have quotes around a file name with a space', async () => {
      await put(
        'promptscript.yaml',
        "id: own\nsyntax: '1.6.0'\nbuilds:\n  web: { entry: \"src/it's web.prs\", targets: [claude] }\n"
      );
      await put("src/it's web.prs", '@meta { id: "own" syntax: "1.6.0" }\n');

      await migrate();

      expect(lines).toContain(String.raw`3. Run: prs validate 'src/it'\''s web.prs' --strict`);
    });

    it.each([false, true])('have the own text before a compile, own config: %j', async (isOwn) => {
      if (isOwn) await ownProject('claude');

      await migrate();

      expect(lines).toEqual(
        expect.arrayContaining([
          `${isOwn ? 1 : 2}. ${OWN_TEXT('rulesync')}`,
          '5. Run: prs compile --force',
          '6. Check the compiled files. Then delete .rulesync/ and rulesync.jsonc.',
        ])
      );
      expect(warnings).toContainEqual(
        expect.stringContaining(
          '"@use ./<name>/imported" for each <name> to .promptscript/project.prs.'
        )
      );
    });
  });

  describe('the steps', () => {
    const numbered = (): string[] => steps.filter((step) => /^\d+\. /.test(step));

    it('are only those which apply, with numbers in a row', async () => {
      await rulesync(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of a.\n');

      await migrate();

      expect(numbered()).toEqual([
        '1. Review imported .promptscript/ files',
        `2. ${OWN_TEXT('rulesync')}`,
        `3. ${WARNINGS('.rulesync')}`,
        '4. Run: prs validate --strict',
        '5. Run: prs compile',
        '6. Check the compiled files. Then delete .rulesync/ and rulesync.jsonc.',
      ]);
    });

    it('have the own text first and the delete last', async () => {
      await rulesync(['claudecode', 'cursor']);
      await put('.rulesync/rules/git.md', 'Rule for Git.\n');
      await put('.rulesync/hooks.json', '{"hooks":{"stop":[{"command":"true"}]}}');
      await put('.claude/rules/git.md', 'Rule for Git.\n');
      await put('.gitignore', '# Generated by Rulesync\n**/CLAUDE.md\n');

      await migrate();

      expect(numbered()).toEqual([
        '1. Review imported .promptscript/ files',
        expect.stringContaining('2. If you added your own text'),
        expect.stringContaining('3. Read the warnings above'),
        '4. Run: prs validate --strict',
        expect.stringContaining('5. Remove the hooks which rulesync wrote'),
        expect.stringContaining('6. The rulesync block in .gitignore'),
        '7. Run: prs compile --force',
        expect.stringContaining('8. Delete these old files of rulesync'),
        expect.stringContaining('9. Check the compiled files. Then delete .rulesync/'),
      ]);
    });

    it('are those of Ruler in a project with both tools', async () => {
      await rulesync(['claudecode']);
      await put('.rulesync/rules/a.md', 'Rule of rulesync.\n');
      await ruler('default_agents = ["cursor"]');
      await put('.ruler/a.md', 'Rule of a.\n');
      await put('.cursor/rules/a.mdc', '<!-- Source: .ruler/a.md -->\n\nOwn text.\n');

      await migrate();

      expect(numbered().slice(1)).toEqual([
        `2. ${OWN_TEXT('Ruler')}`,
        expect.stringContaining('3. These files of Ruler have another text than your rules'),
        `4. ${WARNINGS('.ruler')}`,
        '5. Run: prs validate --strict',
        '6. Run: ruler revert',
        '7. Run: prs compile',
        '8. Check the compiled files. Then delete .ruler/.',
      ]);
      expect(warnings.join()).toContain('The .rulesync folder was not read');
    });

    it('ask for own text also when no file of the tool is known', async () => {
      await ruler('default_agents = ["junie"]');
      await put('.ruler/a.md', 'Rule of a.\n');
      await put('.junie/guidelines.md', 'Rule of a. Own text.\n');

      await migrate();

      expect(numbered()).toContain(`2. ${OWN_TEXT('Ruler')}`);
    });

    it('name no value of a server which was left out', async () => {
      await ruler(
        'default_agents = ["claude"]',
        '[mcp_servers.files]',
        'command = "files"',
        '[mcp_servers.files.env]',
        'TOKEN = "Kite9-Kite9-Kite9"'
      );
      await put('.ruler/a.md', 'Rule of a.\n');

      await migrate();

      expect(warnings.join()).toContain('TOKEN');
      expect([...warnings, ...infos, ...steps].join()).not.toContain('Kite9');
    });

    it('have nothing of a tool whose folder is a link', async () => {
      await put('elsewhere/a.md', 'Rule of a.\n');
      await symlink(resolve('elsewhere'), '.ruler', 'junction');
      await put('CLAUDE.md', 'Use tabs.\n');

      await migrate();

      expect(numbered().slice(2)).toEqual(['3. Run: prs compile']);
    });

    it.each([
      [['claude'], '"prs hooks install claude"'],
      [['github', 'codex', 'cursor'], '"prs hooks install copilot" and "prs hooks install cursor"'],
      [['codex'], undefined],
      [['cline'], undefined],
    ])('name the hooks only for a target which has them: %j', async (targets, commands) => {
      await put('CLAUDE.md', 'Use tabs.\n');

      await migrateCommand({ static: true, targets });

      expect(steps.join()).not.toContain('--no-hooks');
      expect(steps.filter((step) => step.includes('prs hooks install'))).toEqual(
        commands === undefined ? [] : [expect.stringContaining(`run ${commands} once.`)]
      );
    });
  });

  describe('a person who follows all steps', () => {
    const FILES = ['CLAUDE.md', 'AGENTS.md'];
    const numbered = (): string[] =>
      steps.filter((step) => /^\d+\. /.test(step)).map((step) => step.replace(/^\d+\. /, ''));

    /** Does what a step says, with a name for each file. Fails for a step which nobody knows. */
    async function follow(step: string, tool: string): Promise<void> {
      const command =
        /^If you .* run: prs import <file> --output (\S+)<name>\. .* line "(.*)" for each <name> to (\S+)\. Open/;
      const own = command.exec(step);
      if (own) {
        const [, folder, use, entry] = own;
        for (const file of FILES) {
          const name = file.toLowerCase().replace('.', '-');
          await importCommand(file, { output: `${folder}${name}` });
          await appendFile(entry!, `\n${use!.replace('<name>', name)}\n`);
        }
      } else if (step.endsWith('prs validate --strict')) {
        await validateCommand({ strict: true });
      } else if (step === 'Run: ruler revert') {
        for (const file of FILES) await rm(file);
      } else if (/^Run: prs compile/.test(step)) {
        await compileCommand({
          dryRun: step.includes('--dry-run'),
          force: step.includes('--force'),
        });
      } else if (step.startsWith('Check the compiled files. Then delete')) {
        await rm(tool === 'Ruler' ? '.ruler' : '.rulesync', { recursive: true });
      } else {
        expect(step).toMatch(/^(?:Review imported|Read the warnings above)/);
      }
      expect(process.exitCode).toBeUndefined();
    }

    it.each([
      ['Ruler', false],
      ['Ruler', true],
      ['rulesync', false],
      ['rulesync', true],
    ])('of %s keeps the own text of two files, own config: %j', async (tool, isOwn) => {
      if (tool === 'Ruler') {
        await ruler('default_agents = ["claude", "codex"]');
        await put('.ruler/a.md', 'Rule of a.\n');
      } else {
        await rulesync(['claudecode', 'codexcli']);
        await put('.rulesync/rules/a.md', 'Rule of a.\n');
      }
      if (isOwn) await ownProject('claude', 'codex');
      const start = tool === 'Ruler' ? '<!-- Source: .ruler/a.md -->\n\n' : '';
      for (const file of FILES) {
        await put(file, `${start}Rule of a.\n\n## Mine\n\nOwn text of ${file}.\n`);
      }

      await migrate();
      const list = numbered();
      for (const step of list) await follow(step, tool);

      expect(list.at(-1)).toContain('Then delete');
      for (const output of FILES) {
        const text = await readFile(output, 'utf-8');
        for (const own of ['Rule of a.', ...FILES.map((file) => `Own text of ${file}.`)]) {
          expect(text).toContain(own);
        }
      }
    });
  });

  describe('sections with an unknown heading', () => {
    const SECTIONS =
      '# App\n\nYou are a developer.\n\n## Style\n\nUse tabs.\n\n## Git\n\nSmall commits.\n';
    const kept = (): string[] => infos.filter((text) => text.includes('a block of PromptScript'));

    afterEach(() => setContext({ logLevel: LogLevel.Normal }));

    it.each([
      ['a new project', false, '.promptscript/context.prs'],
      ['a project with a config', true, '.promptscript/migrated/context.prs'],
    ])('give one line for %s', async (_name, isOwn, path) => {
      await put('CLAUDE.md', SECTIONS);
      if (isOwn) await ownProject('claude');

      await migrate();

      expect(kept()).toEqual([
        'CLAUDE.md: 2 of 3 sections do not fit a block of PromptScript. ' +
          `Their text is kept in the @context block of ${path}.`,
      ]);
      expect(existsSync(path)).toBe(true);
      expect([...warnings, ...steps].join()).not.toMatch(/confidence|%/);
    });

    it('name the folder of the migration for another tool', async () => {
      await ruler('default_agents = ["claude"]');
      await put('.ruler/a.md', '# Style\n\nUse tabs.\n');

      await migrate();

      expect(kept()).toEqual([
        expect.stringMatching(
          /^a\.md: 1 of 1 section does .* Its text .* of \.promptscript\/migrated\/context/
        ),
      ]);
    });

    it('name the block which takes the text instead', async () => {
      await put('CLAUDE.md', SECTIONS);
      await ownProject('claude');
      await put(
        '.promptscript/project.prs',
        '@meta { id: "own" syntax: "1.6.0" }\n@context { a: "b" }\n'
      );

      await migrate();

      expect(kept()).toEqual([
        expect.stringContaining('in the @knowledge block of .promptscript/migrated/commands.prs.'),
      ]);
      const text = await readFile('.promptscript/migrated/commands.prs', 'utf-8');
      expect(text).toMatch(/@knowledge \{[^]*Small commits/);
    });

    it.each([false, true])('name no file with --dry-run, own config: %j', async (isOwn) => {
      await put('CLAUDE.md', SECTIONS);
      if (isOwn) await ownProject('claude');

      await migrateCommand({ static: true, dryRun: true });

      expect(kept()).toEqual([
        expect.stringMatching(/Their text is kept in the @context block\.$/),
      ]);
    });

    it('are counted without one which has only a reference', async () => {
      await put('AGENTS.md', 'You are a developer.\n');
      await put('CLAUDE.md', '# Claude notes\n\n@AGENTS.md\n\n## Style\n\nUse tabs.\n');

      await migrate();

      expect(kept()).toEqual([expect.stringContaining('CLAUDE.md: 1 of 1 section does not fit')]);
      expect(warnings.join()).not.toContain('confidence');
    });

    it('have their headings and the percentages only with --verbose', async () => {
      await put('CLAUDE.md', SECTIONS);
      setContext({ logLevel: LogLevel.Verbose });

      await migrate();

      const summary = steps.map((text) => text.trim());
      expect(summary).toEqual(
        expect.arrayContaining(['CLAUDE.md -> 3 sections (50%)', 'Overall confidence: 50%'])
      );
      expect(summary).toEqual(expect.arrayContaining(['Style', 'Git']));
    });

    it('give no line when there are none', async () => {
      await put('CLAUDE.md', 'You are a developer.\n');

      await migrate();

      expect(kept()).toEqual([]);
      expect(steps.map((text) => text.trim())).toContain('CLAUDE.md -> 1 section');
    });
  });

  it('says which files of an earlier migration are still in use', async () => {
    await ruler('default_agents = ["claude"]');
    await put('.ruler/a.md', '# Style\n\nUse tabs.\n');
    await migrate();
    await rm('.ruler', { recursive: true });
    await put('.promptscript/migrated/old.prs', '@meta { id: "old" syntax: "1.6.0" }\n');
    infos.length = 0;
    warnings.length = 0;

    await migrate();

    expect(warnings).toEqual([]);
    expect(infos).toEqual([
      'Nothing new to migrate. No files changed.',
      'An earlier migration wrote these files, and your project uses them: ' +
        '.promptscript/migrated/context.prs, .promptscript/migrated/project.prs.',
      'An earlier migration wrote these files, and no entry file uses them: ' +
        '.promptscript/migrated/old.prs. Delete them when you do not need them.',
    ]);
  });

  describe('files of an earlier migration', () => {
    const META = '@meta { id: "own" syntax: "1.6.0" }\n';
    const OLD = '.promptscript/migrated/old.prs';

    beforeEach(async () => {
      await ownProject('claude');
      await put(OLD, META);
    });

    it.each(['@use ./team', '@inherit ./team', '@use @company/base\n@use ./team'])(
      'are in use through another file: %j',
      async (line) => {
        await put('.promptscript/project.prs', `${META}${line}\n`);
        await put('.promptscript/team.prs', `${META}@inherit ./migrated/old\n`);

        await migrate();

        expect(infos.slice(1)).toEqual([
          expect.stringContaining(`your project uses them: ${OLD}.`),
        ]);
      }
    );

    it.each([
      ['a registry', `${META}@use @company/base\n`],
      ['a file which is not there', `${META}@use ./gone\n`],
      ['a place outside of the project', `${META}@use ../../team\n`],
      ['a file which cannot be read', `${META}@context {\n`],
    ])('are not to delete when the entry imports %s', async (_name, entry) => {
      await put('.promptscript/project.prs', entry);

      await migrate();

      expect(infos[1]).toContain(`no import that could be followed uses them: ${OLD}. Some`);
      expect(infos[1]).toContain('Search your .prs files');
      expect(infos[1]).not.toContain('Delete them');
    });

    it.each(['team.prs', 'shared'])('are not to delete when %s is a link', async (link) => {
      const use = link === 'shared' ? './shared/team' : './team';
      await put('.promptscript/project.prs', `${META}@use ${use}\n`);
      await put('elsewhere/team.prs', META);
      const target = link === 'shared' ? 'elsewhere' : 'elsewhere/team.prs';
      await symlink(resolve(target), `.promptscript/${link}`);

      await migrate();

      expect(infos[1]).toContain('no import that could be followed');
    });

    it('are not to delete without an entry file', async () => {
      await migrate();

      expect(infos[1]).toContain('no import that could be followed');
    });
  });

  it.skipIf(process.platform === 'win32')(
    'gives a copy the rights of its source, and the user can edit it',
    async () => {
      await rulesync(['claudecode']);
      await put('.rulesync/skills/s/SKILL.md', '---\nname: s\ndescription: S\n---\n\nText.\n');
      for (const [name, mode] of [
        ['run.sh', 0o700],
        ['more.md', 0o400],
      ] as const) {
        await put(`.rulesync/skills/s/${name}`, 'true\n');
        await chmod(`.rulesync/skills/s/${name}`, mode);
      }

      await migrate();

      const modeOf = async (name: string): Promise<number> =>
        (await stat(`.promptscript/skills/s/${name}`)).mode & 0o777;
      expect(await modeOf('run.sh')).toBe(0o700);
      expect(await modeOf('more.md')).toBe(0o600);
    }
  );

  it('lets the user read a copy which only the group of the source can read', async () => {
    const services = createDefaultServices();
    const fs = {
      ...services.fs,
      readFile: vi.fn().mockResolvedValue('true\n'),
      lstat: vi.fn().mockResolvedValue({ mode: 0o040 }),
    };

    const copy = await copyOf('from.sh', 'to.sh', { ...services, fs });

    expect(copy).toEqual({ path: 'to.sh', content: 'true\n', mode: 0o640 });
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
