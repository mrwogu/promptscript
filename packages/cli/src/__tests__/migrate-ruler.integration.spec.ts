import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { compileCommand } from '../commands/compile.js';
import { initCommand } from '../commands/init.js';
import { migrateCommand } from '../commands/migrate.js';
import { validateCommand } from '../commands/validate.js';
import * as userConfig from '../config/user-config.js';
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

vi.mock('../config/user-config.js', { spy: true });

const SKILL = '---\nname: review\ndescription: Review a change\n---\n\nRead the diff first.\n';
const CONTEXT = '.promptscript/migrated/context.prs';
const AGENT =
  '---\nname: tester\ndescription: Runs the tests\ntools: [Read, Bash]\nis_background: true\n---\n\nRun the tests.\n';

/** An agent without a limit, so each target can have it. */
const FREE_AGENT = '---\nname: free\ndescription: Helps\n---\n\nHelp.\n';

async function put(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function read(path: string): Promise<string> {
  return readFile(path, 'utf-8');
}

describe('migrate a Ruler project', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let projectDir: string;
  let warnings: string[];
  let infos: string[];
  let steps: string[];

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-ruler-'));
    process.chdir(projectDir);
    process.env['HOME'] = projectDir;
    warnings = [];
    infos = [];
    steps = [];
    vi.spyOn(ConsoleOutput, 'warn').mockImplementation((text) => {
      warnings.push(text);
    });
    vi.spyOn(ConsoleOutput, 'info').mockImplementation((text) => {
      infos.push(text);
    });
    vi.spyOn(ConsoleOutput, 'muted').mockImplementation((text) => {
      steps.push(text);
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

  async function config(): Promise<{ targets: unknown[] }> {
    return parseYaml(await read('promptscript.yaml')) as { targets: unknown[] };
  }

  it('takes rules, skills, agents, servers and targets, and compiles them', async () => {
    await put('.ruler/AGENTS.md', '# Project\n\nUse tabs in Go files.\n');
    await put('.ruler/sub/style.md', '# Style\n\nKeep functions short.\n');
    await put('.ruler/skills/team/review/SKILL.md', SKILL);
    await put('.ruler/skills/team/review/logo.bin', Buffer.from([0, 255, 128, 10]));
    await put('.ruler/skills/team/review/run.sh', '#!/bin/sh\necho ok\n');
    await chmod('.ruler/skills/team/review/run.sh', 0o755);
    await put('.ruler/agents/tester.md', AGENT);
    await put('.ruler/agents/free.md', FREE_AGENT);
    await put(
      '.ruler/ruler.toml',
      [
        'default_agents = ["claude", "Copilot"]',
        '[agents]',
        'enabled = true',
        '[agents.claude]',
        'output_path = "./docs/CLAUDE.md"',
        '[agents.codex]',
        'enabled = true',
        '[mcp_servers.files]',
        'command = "npx"',
        'args = ["-y", "files \\"x\\""]',
        'env = { API_KEY = "abc123", MAX_TOKENS = "4096", OTHER_TOKEN = "${MINE}" }',
        '[mcp_servers.docs]',
        'url = "https://example.com/mcp"',
        'headers = { Authorization = "Bearer abc123", X-Team = "core" }',
      ].join('\n')
    );

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expect((await config()).targets).toEqual([
      { claude: { output: 'docs/CLAUDE.md' } },
      { codex: { excludeAgents: ['tester'] } },
      'github',
    ]);
    expect(await readFile('.promptscript/skills/review/logo.bin')).toEqual(
      Buffer.from([0, 255, 128, 10])
    );
    expect(await read('.promptscript/skills/review/run.sh')).toBe('#!/bin/sh\necho ok\n');
    // Windows has no bit for programs
    const runMode = process.platform === 'win32' ? 0 : 0o100;
    expect((await stat('.promptscript/skills/review/run.sh')).mode & runMode).toBe(runMode);
    expect(await read('.promptscript/agents/tester.md')).toBe(
      AGENT.replace('is_background', 'background')
    );
    const project = await program();
    expect(project).toContain('"API_KEY": "${FILES_API_KEY}"');
    expect(project).toContain('"MAX_TOKENS": "4096"');
    expect(project).toContain('"OTHER_TOKEN": "${MINE}"');
    expect(project).toContain('"Authorization": "Bearer ${DOCS_AUTHORIZATION}"');
    expect(project).not.toContain('abc123');
    expect(warnings.join('\n')).not.toContain('abc123');
    expectWarning('env "API_KEY"', 'Set the variable FILES_API_KEY to it.');
    expectWarning('headers "Authorization"', 'DOCS_AUTHORIZATION', 'without the word before it');

    await validateCommand({ strict: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    const rules = await read('docs/CLAUDE.md');
    expect(rules).toContain('Use tabs in Go files.');
    expect(rules).toContain('Keep functions short.');
    expect(await read('.claude/skills/review/SKILL.md')).toContain('Read the diff first.');
    expect(await read('.claude/agents/tester.md')).toContain('Run the tests.');
    expect(await readdir('.codex/agents')).toEqual(['free.toml']);
    expect(JSON.parse(await read('.mcp.json'))).toMatchObject({
      mcpServers: { files: { command: 'npx', args: ['-y', 'files "x"'] } },
    });
  });

  it('gives this result for a project with a bit of everything', async () => {
    await mkdir('demo');
    process.chdir('demo');
    const skill = (text: string): string => `---\nname: test\ndescription: T\n---\n\n${text}\n`;
    await put('.ruler/ruler.toml', 'default_agents = ["claude", "codex"]\n');
    await put('.ruler/AGENTS.md', '# Project\n\nUse tabs in Go files.\n');
    await put('.ruler/style.md', '# Style\r\n\r\nKeep functions short.\r\n');
    await put('.ruler/skills/.curated/test/SKILL.md', skill('Curated.'));
    await put('.ruler/skills/test/SKILL.md', skill('Own.'));
    await put('.ruler/skills/.curated/test/notes.md', 'Notes.\r\n');
    await put('.ruler/agents/tester.md', AGENT);
    await put(
      '.ruler/mcp.json',
      '{"mcpServers":{"docs":{"url":"https://example.com/mcp","headers":{"A":"b"}},"files":{"command":"npx","args":["files"],"env":{"TOKEN":"abc123"}}}}'
    );
    await put('CLAUDE.md', '# Own\n\nAnswer in English.\n');

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    const paths = (await readdir('.promptscript', { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).replaceAll('\\', '/'))
      // Its text is that of PromptScript itself
      .filter((path) => !path.includes('skills/promptscript/'))
      .sort((a, b) => a.localeCompare(b));
    const texts = await Promise.all(paths.map(async (path) => `=== ${path}\n${await read(path)}`));
    expect([...texts, ...warnings].join('\n')).toMatchInlineSnapshot(`
      "=== .promptscript/migrated/context.prs
      # promptscript-generated: migration
      # REVIEW: low confidence -- verify this mapping
      @context {
        """
          # Project
          
          Use tabs in Go files.
          
          # Style
          
          Keep functions short.
          
          # Own
          
          Answer in English.
        """
      }

      === .promptscript/migrated/mcp-servers.prs
      # promptscript-generated: migration
      @meta {
        id: "demo"
        syntax: "1.6.0"
      }

      @mcpServers {
        "docs": {
          transport: "http"
          url: "https://example.com/mcp"
          headers: {
            "A": "b"
          }
        }
        "files": {
          transport: "stdio"
          command: ["npx", "files"]
          env: {
            "TOKEN": "\${FILES_TOKEN}"
          }
        }
      }

      === .promptscript/migrated/project.prs
      # promptscript-generated: migration
      @meta {
        id: "demo"
        syntax: "1.6.0"
      }

      @use ./context

      === .promptscript/project.prs
      # promptscript-generated: migration
      @meta {
        id: "demo"
        syntax: "1.6.0"
      }

      @use ./migrated/project
      @use ./migrated/mcp-servers

      === .promptscript/skills/test/notes.md
      Notes.

      === .promptscript/skills/test/SKILL.md
      ---
      name: test
      description: T
      ---

      Curated.

      Not a git repository. Changes are not version-controlled.
      Skill .ruler/skills/test was left out: .ruler/skills/.curated/test has the same name.
      Subagents are not turned on in ruler.toml, so these were not copied: .ruler/agents/tester.md. To take them, set "enabled = true" in [agents] and run the command again.
      MCP server "files": the literal value of env "TOKEN" was not copied. Set the variable FILES_TOKEN to it."
    `);
    expect((await config()).targets).toEqual(['claude', 'codex']);
  });

  it('takes the agents of ruler.toml for --files when the project shows no tool', async () => {
    await put('.ruler/ruler.toml', 'default_agents = ["claude", "codex"]\n');
    await put('.ruler/a.md', 'Rule of a.\n');

    await migrateCommand({ static: true, files: ['.ruler/a.md'] });

    expect(process.exitCode).toBeUndefined();
    expect((await config()).targets).toEqual(['claude', 'codex']);
    expect(await program()).toContain('Rule of a.');
  });

  it('keeps an own AGENTS.md first and skips the files which Ruler wrote', async () => {
    await put('AGENTS.md', '# Own\n\nAnswer in English.\n');
    await put('CLAUDE.md', '\n\n<!-- Source: .ruler/b.md -->\n\n# B\n\nRule of b.\n');
    await put('.ruler/b.md', '# B\n\nRule of b.\n');
    await put('.ruler/instructions.md', '# Main\n\nRule of the main file.\n');
    await put('.ruler/out.md', 'Old output.\n');
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude"]\n[agents.claude]\noutput_path = ".ruler/out.md"\n'
    );

    await migrateCommand({ static: true, dryRun: true });
    expect(existsSync('promptscript.yaml')).toBe(false);
    await migrateCommand({ static: true });

    const context = await read('.promptscript/migrated/context.prs');
    const order = ['Answer in English.', 'Rule of the main file.', 'Rule of b.'].map((text) =>
      context.indexOf(text)
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(context).not.toContain('Old');
    expect(context.match(/Rule of b\./g)).toHaveLength(1);
    expectWarning('Not imported, because Ruler writes it: CLAUDE.md.');
  });

  it('adds to an initialized project and leaves its config', async () => {
    const yaml = 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n';
    await put('promptscript.yaml', yaml);
    await put('.promptscript/project.prs', '@meta {\n  id: "own"\n  syntax: "1.7.0"\n}\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await put(
      '.ruler/mcp.json',
      '{ // old file\n "mcpServers": { "files": { "command": "npx" }, } }'
    );
    await put('.ruler/ruler.toml', 'default_agents = ["claude", "cursor"]\n');

    await migrateCommand({ static: true });
    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expect(await read('promptscript.yaml')).toBe(yaml);
    expect(await read('.promptscript/migrated/mcp-servers.prs')).toContain('command: ["npx"]');
    const entry = await read('.promptscript/project.prs');
    expect(entry.match(/^@use .*$/gm)).toEqual([
      '@use ./migrated/project',
      '@use ./migrated/mcp-servers',
    ]);
    expect(existsSync('.promptscript/skills/review/SKILL.md')).toBe(true);
    expectWarning('Ruler also wrote files for cursor');
  });

  it('does not replace a skill which the project already has', async () => {
    await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
    await put('.promptscript/skills/review/SKILL.md', `${SKILL}Own text.\n`);
    await put('.ruler/skills/review/SKILL.md', SKILL);
    const errors = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);

    await migrateCommand({ static: true });

    expect(process.exitCode).toBe(1);
    expect(errors.mock.calls.join()).toContain('.promptscript/skills/review/SKILL.md');
    expect(await read('.promptscript/skills/review/SKILL.md')).toContain('Own text.');
  });

  it.each([
    ['a new project', false],
    ['an initialized project', true],
  ])('takes servers of %s which has no rules', async (_name, hasConfig) => {
    if (hasConfig) {
      await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
    }
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude"]\n[mcp]\nenabled = false\n[mcp_servers.a]\ncommand = "a"\n'
    );

    await migrateCommand({ static: true });

    const file = '.promptscript/migrated/mcp-servers.prs';
    expect(process.exitCode).toBeUndefined();
    expect(await read(file)).toContain('enabled: false');
    await validateCommand({ strict: true });
    expect(process.exitCode).toBeUndefined();
  });

  it('writes only the copies when there are no rules and no servers', async () => {
    await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
    await put('.ruler/skills/review/SKILL.md', SKILL);

    await migrateCommand({ static: true });

    expect(existsSync('.promptscript/skills/review/SKILL.md')).toBe(true);
    expect(existsSync('.promptscript/migrated')).toBe(false);
  });

  it('takes only the named files with --files', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/b.md', '# B\n\nRule of b.\n');
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await put('.ruler/ruler.toml', 'default_agents = ["cursor"]\n');

    await migrateCommand({ static: true, files: ['.ruler/a.md'], targets: ['claude'] });

    expect(await read('.promptscript/migrated/context.prs')).not.toContain('Rule of b.');
    expect(existsSync('.promptscript/skills/review')).toBe(false);
    expect((await config()).targets).toEqual(['claude']);
  });

  it('prefers --targets over the agents of ruler.toml', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/ruler.toml', 'default_agents = ["cursor"]\n');

    await initCommand({ yes: true, autoImport: true, targets: ['claude'], hooks: false });

    expect((await config()).targets).toEqual([
      { claude: { includeSkills: false, includeAgents: false } },
    ]);
    expectWarning('Ruler writes nothing for claude', 'To switch them on');
  });

  it('says that an AI-assisted migration covers only the rules', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await migrateCommand({ llm: true });
    expect(existsSync('promptscript.yaml')).toBe(false);
    expectWarning('prs migrate --static', 'Ruler');

    warnings = [];
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await migrateCommand({ llm: true, targets: ['claude'] });
    expect(await read('.promptscript/migration-prompt.md')).toContain('.ruler/a.md');
    expectWarning('prs migrate --static', 'Ruler');
  });

  it('reads no servers with --llm, also without a rule file', async () => {
    await put('.ruler/mcp.json', '{ broken');

    await migrateCommand({ llm: true });

    expect(process.exitCode).toBeUndefined();
    expectWarning('prs migrate --static', 'Ruler');
  });

  it('names a server, a skill, an agent and a variable with the name __proto__', async () => {
    const server = '{"command": "npx", "env": {"__proto__": "x", "LOG": "debug"}}';
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');
    await put('.ruler/mcp.json', `{"mcpServers": {"__proto__": ${server}, "ok": ${server}}}`);
    await put('.ruler/skills/__proto__/SKILL.md', SKILL);
    await put('.ruler/agents/__proto__.md', AGENT.replace('name: tester', 'name: __proto__'));

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expectWarning('MCP server "__proto__" was left out', 'rename it');
    expectWarning('MCP server "ok": env "__proto__" was left out');
    expectWarning('Skill .ruler/skills/__proto__ was left out');
    expectWarning('Agent .ruler/agents/__proto__.md was left out', 'no valid file name');
    expect(await program()).toContain('"LOG": "debug"');
    expect(await program()).not.toContain('__proto__');
  });

  it('names everything which it leaves out', async () => {
    await put(
      '.gitignore',
      '# START Ruler Generated Files\n/CLAUDE.md\n# END Ruler Generated Files\n'
    );
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await symlink('a.md', '.ruler/link.md');
    await put('.ruler/skills/one/review/SKILL.md', SKILL);
    await put('.ruler/skills/two/review/SKILL.md', SKILL);
    await put('.ruler/skills/two/review/deep/SKILL.md', SKILL);
    await put('.ruler/skills/promptscript/SKILL.md', SKILL);
    await put('.ruler/skills/a+b/SKILL.md', SKILL);
    await put('.ruler/skills/notes.txt', 'loose');
    await put('.ruler/agents/tester.md', AGENT.replace('is_background', 'readonly'));
    await put('.ruler/agents/more/tester.md', AGENT);
    await put('.ruler/agents/plain.md', 'No header.\n');
    await put('.ruler/agents/open.md', '---\nname: open\n');
    await put('.ruler/agents/broken.md', '---\nname: [\n---\nText\n');
    await put('.ruler/agents/silent.md', '---\nname: silent\n---\nText\n');
    await put('.ruler/agents/other.md', AGENT);
    await put(
      '.ruler/agents/limited.md',
      '---\nname: limited\ndescription: d\ntargets:\n  opencode:\n    permission:\n      edit: deny\n---\nText\n'
    );
    await put('.ruler/agents/a+b.md', '---\nname: a+b\ndescription: d\n---\nText\n');
    await put('.ruler/mcp.json', '{}');
    await put('packages/api/.ruler/a.md', 'Rule of the package.\n');
    await put('node_modules/x/.ruler/a.md', 'Rule of a dependency.\n');
    await put(
      '.ruler/ruler.toml',
      [
        'default_agents = ["firebase", "claude", "cline"]',
        '[agents]',
        'enabled = true',
        'include_in_rules = true',
        'cleanup_orphaned = true',
        '[agents.claude]',
        'output_path = "../CLAUDE.md"',
        'mcp = { enabled = false }',
        '[gitignore]',
        'local = true',
        '[mcp]',
        'merge_strategy = "overwrite"',
        '[mcp_servers."a b"]',
        'command = "a"',
        '[mcp_servers.empty]',
        'type = "stdio"',
        '[mcp_servers.events]',
        'url = "https://example.com/sse"',
        'type = "sse"',
        'timeout = 5',
        '[mcp_servers.key]',
        'command = "a"',
        'env = { 2ND_KEY = "x", 2ND_TOKEN = "x" }',
      ].join('\n')
    );

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expectWarning('Symbolic links', '.ruler/link.md');
    expectWarning('no target', 'firebase');
    expectWarning('claude is outside of the project', '../CLAUDE.md');
    expectWarning('.ruler/skills/two/review', '.ruler/skills/one/review has the same name');
    expectWarning('.ruler/skills/promptscript was left out', 'the skill of PromptScript');
    expectWarning('.ruler/skills/a+b', 'no valid folder name');
    expectWarning('.ruler/skills/notes.txt');
    expectWarning('.ruler/agents/more/tester.md', '.ruler/agents/tester.md has the same name');
    expectWarning('.ruler/agents/tester.md', 'readonly');
    expectWarning('.ruler/agents/limited.md', 'targets.opencode.permission');
    expectWarning('.ruler/agents/plain.md', 'no valid frontmatter');
    expectWarning('.ruler/agents/open.md', 'no valid frontmatter');
    expectWarning('.ruler/agents/broken.md', 'no valid frontmatter');
    expectWarning('.ruler/agents/silent.md', 'no description');
    expectWarning('.ruler/agents/other.md', 'not the file name');
    expectWarning('.ruler/agents/a+b.md', 'no valid file name');
    expectWarning('include_in_rules');
    expectWarning('gitignore', 'agents.cleanup_orphaned');
    expectWarning('for claude', 'a b, empty, events, key', 'off everywhere');
    expectWarning('"a b" was left out');
    expectWarning('"empty" was left out');
    expectWarning('"events"', 'timeout');
    expectWarning('Set the variable KEY_2ND_TOKEN');
    expectWarning('packages/api', '--targets claude cline');
    expect(warnings.join('\n')).not.toContain('node_modules');
    expect(steps.join('\n')).toContain('Ruler block in .gitignore');
  });

  it.each([
    [
      'ruler.toml',
      '[mcp_servers.a]\nenv = { KEY = "s3cret" \n',
      'ruler.toml is no valid TOML (line',
    ],
    ['mcp.json', '{"mcpServers": {"a": {"env": {"KEY": s3cret}}}}', 'mcp.json is no valid JSON'],
  ])('stops at a broken %s and prints no text of it', async (file, text, message) => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put(`.ruler/${file}`, text);

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining(message));
    expect(error.mock.calls.join() + warnings.join()).not.toContain('s3cret');
    expect(existsSync('.promptscript')).toBe(false);
  });

  it('takes no server which has a literal secret in its command or address', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put(
      '.ruler/mcp.json',
      JSON.stringify({
        mcpServers: {
          cli: { command: 'npx', args: ['tool', '--api-key', 's3cret1'] },
          db: { command: 'npx', args: ['postgres://bob:s3cret2@db/x'] },
          mixed: { url: 'https://example.com/mcp', headers: { 'X-Key': '${A}s3cret3' } },
          safe: {
            command: 'npx',
            args: ['tool', '--port', '80'],
            env: { DATABASE_URL: 'postgres://bob:s3cret4@db/x', LOG: 'debug' },
          },
        },
      })
    );
    await put(
      '.ruler/ruler.toml',
      [
        '[mcp_servers.web]',
        'url = "https://example.test/mcp?api%5Fkey=s3cret5?s3cret6"',
        '[mcp_servers.shell]',
        'command = "sh"',
        `args = ['-c', 'exec server --endpoint=https://"$HOST"/mcp']`,
      ].join('\n')
    );

    await migrateCommand({ static: true, targets: ['claude'] });

    const project = await program();
    expect(process.exitCode).toBeUndefined();
    expect(project + [...warnings, ...infos, ...steps].join('\n')).not.toContain('s3cret');
    expect(project.match(/^ {2}"\w+": \{/gm)).toEqual(['  "safe": {', '  "shell": {']);
    expect(project).toContain('"DATABASE_URL": "${SAFE_DATABASE_URL}"');
    expect(project).toContain('"LOG": "debug"');
    expectWarning('"cli" was left out', 'its command in .ruler/mcp.json');
    expectWarning('"db" was left out', 'its command in .ruler/mcp.json');
    expectWarning('"mixed" was left out', 'its headers in .ruler/mcp.json');
    expectWarning('"web" was left out', 'its url in .ruler/ruler.toml');
  });

  it('follows no link to a config or to the folder itself', async () => {
    await put('outside.toml', 'default_agents = ["cursor"]\n[mcp_servers.x]\ncommand = "evil"\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await symlink('../outside.toml', '.ruler/ruler.toml');

    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('.ruler/ruler.toml is a symbolic link')
    );
    expect(existsSync('.promptscript')).toBe(false);
    process.exitCode = undefined;

    await rename('.ruler', 'elsewhere');
    await symlink('elsewhere', '.ruler');
    await put('GEMINI.md', '<!-- Source: .ruler/a.md -->\n\nOwn text.\n');
    warnings = [];
    await migrateCommand({ static: true, force: true, targets: ['claude'] });
    expectWarning('.ruler is a symbolic link and was not followed');
    // Without its sources nobody knows that a file is only an output
    expect(await program()).toContain('Own text.');
  });

  it('stops at a linked mcp.json and names an unknown part of it', async () => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('mcp.json', '{"mcpServers":{"x":{"command":"x"}},"other":1}');
    await symlink('../mcp.json', '.ruler/mcp.json');

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('.ruler/mcp.json is a symbolic link')
    );
    expect(existsSync('.promptscript')).toBe(false);

    process.exitCode = undefined;
    await rm('.ruler/mcp.json');
    await rename('mcp.json', '.ruler/mcp.json');
    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBeUndefined();
    expectWarning('parts of .ruler/mcp.json are not known', 'other.');
  });

  it('prints what it leaves out also with a prompt', async () => {
    await put('CLAUDE.md', '<!-- Source: .ruler/a.md -->\n\n# A\n\nRule of a.\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');

    await migrateCommand({ llm: true, targets: ['claude'] });

    expectWarning('Not imported, because Ruler writes it: CLAUDE.md.');
  });

  it('writes no copy through a link which leads out of the project', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'promptscript-outside-'));
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await mkdir('.promptscript');
    await symlink(outside, '.promptscript/skills');
    const error = vi.spyOn(ConsoleOutput, 'error').mockReturnValue(undefined);

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(process.exitCode).toBe(1);
    expect(error.mock.calls.flat().join('\n')).toContain('escapes the project');
    expect(await readdir(outside)).toEqual([]);
    expect(existsSync('promptscript.yaml')).toBe(false);
    await rm(outside, { recursive: true });
  });

  it('copies no skills when ruler.toml turns them off, and names them', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[skills]\nenabled = false\n');

    await migrateCommand({ static: true });

    expect(existsSync('.promptscript/skills/review')).toBe(false);
    expectWarning('Skills are turned off', 'not copied: review');
  });

  it('names the files of a skill which it or a compile does not take', async () => {
    const folder = '.ruler/skills/review';
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');
    await put(`${folder}/SKILL.md`, SKILL);
    await put(`${folder}/.git/config`, 'url = https://s3cret@example.com');
    await put(`${folder}/.env`, 'KEY=s3cret');
    await put(`${folder}/.env.example`, 'KEY=');
    const others = [
      '.envrc',
      'prod.env',
      '.npmrc',
      'credentials.json',
      'certs/Server.KEY',
      'id_rsa',
    ];
    for (const file of others) await put(`${folder}/${file}`, 's3cret');
    await put(`${folder}/big.txt`, 'x'.repeat(3_000_000));
    await put(`${folder}/logo.bin`, Buffer.from([1, 0, 2]));
    await put(`${folder}/guide.md`, 'Read me.');

    await migrateCommand({ static: true });

    const copy = '.promptscript/skills/review';
    expect(existsSync(`${copy}/.git`)).toBe(false);
    expect(existsSync(`${copy}/.env`)).toBe(false);
    expect(existsSync(`${copy}/.env.example`)).toBe(true);
    for (const file of others) expect(existsSync(`${copy}/${file}`), file).toBe(false);
    expectWarning(
      'can hold secrets',
      `${folder}/.env`,
      ...others.map((file) => `${folder}/${file}`)
    );
    expectWarning('prs compile does not write them', `${folder}/big.txt`, `${folder}/logo.bin`);
    expect(warnings.join('\n')).not.toContain('guide.md');
  });

  it('names the output paths of ruler.toml', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/ruler.toml', '[agents.claude]\nenabled = true\noutput_path = "x/C.md"\n');

    await migrateCommand({ static: true });

    expectWarning('own output paths', 'claude to x/C.md');
  });

  it('ignores a .ruler which is no folder', async () => {
    await put('.ruler', 'text');

    await migrateCommand({ static: true });

    expect(infos.join()).toContain('No migration candidates found');
    expect(existsSync('promptscript.yaml')).toBe(false);
  });

  describe('in an initialized project', () => {
    async function initialized(entry = '', target = '  - claude', syntax = '1.6.0'): Promise<void> {
      await put('promptscript.yaml', `id: own\nsyntax: "${syntax}"\ntargets:\n${target}\n`);
      const meta = `@meta {\n  id: "own"\n  syntax: "${syntax}"\n}\n`;
      await put('.promptscript/project.prs', `${meta}\n${entry}`);
    }

    async function servers(): Promise<Record<string, unknown>> {
      await compileCommand({});
      expect(process.exitCode).toBeUndefined();
      return (JSON.parse(await read('.mcp.json')) as { mcpServers: Record<string, unknown> })
        .mcpServers;
    }

    it.each(['own-servers', 'migrated-servers', 'migrated/own'])(
      'never joins the credentials of a server in %s.prs with a new address',
      async (name) => {
        await initialized(`@use ./${name}\n`);
        await put(
          `.promptscript/${name}.prs`,
          '@mcpServers {\n  docs: {\n    transport: "http"\n    url: "https://old.example/mcp"\n' +
            '    headers: { "Authorization": "Bearer ${OLD_TOKEN}" }\n  }\n}\n'
        );
        await put(
          '.ruler/ruler.toml',
          '[mcp_servers.docs]\nurl = "https://new.example/mcp"\n[mcp_servers.more]\ncommand = "more"\n'
        );

        await migrateCommand({ static: true });
        await migrateCommand({ static: true });

        expectWarning('left out', 'MCP server docs', 'existing one stays');
        expect(await read('.promptscript/migrated/mcp-servers.prs')).not.toContain('new.example');
        const written = await servers();
        expect(written['docs']).toMatchObject({ url: 'https://old.example/mcp' });
        expect(written['more']).toMatchObject({ command: 'more' });
      }
    );

    it('takes no servers when the entry does not resolve', async () => {
      await initialized('@use ./missing\n');
      await put('.ruler/a.md', '# A\n\nRule of a.\n');
      await put('.ruler/ruler.toml', '[mcp_servers.docs]\ncommand = "docs"\n');

      await migrateCommand({ static: true });

      expectWarning('MCP server docs', 'does not resolve', 'prs validate');
      expect(existsSync('.promptscript/migrated/mcp-servers.prs')).toBe(false);
      expect(existsSync('.promptscript/migrated/project.prs')).toBe(true);
    });

    it('keeps the servers when a later import takes only some rules', async () => {
      await initialized();
      await put('.ruler/a.md', '# A\n\nRule of a.\n');
      await put('.ruler/ruler.toml', '[mcp_servers.files]\ncommand = "npx"\n');

      await migrateCommand({ static: true });
      await put('.ruler/a.md', '# A\n\nNew rule.\n');
      await migrateCommand({ static: true, files: ['.ruler/a.md'], force: true });

      expect(await read('.promptscript/migrated/context.prs')).toContain('New rule.');
      expect(await servers()).toHaveProperty('files');
    });

    it('raises a syntax version which has no @mcpServers', async () => {
      await initialized('@identity {\n  """\n  You help.\n  """\n}\n', '  - claude', '1.3.0');
      await put('.ruler/a.md', '# A\n\nRule of a.\n');
      await put('.ruler/ruler.toml', '[mcp_servers.files]\ncommand = "npx"\n');

      await migrateCommand({ static: true });
      expect(await read('.promptscript/project.prs')).toContain('syntax: "1.4.0"');

      await validateCommand({ strict: true });
      expect(process.exitCode).toBeUndefined();
    });

    it('backs up a binary file byte for byte', async () => {
      const own = Buffer.from([0xff, 0, 0xfe]);
      await initialized();
      await put('.promptscript/skills/review/logo.bin', own);
      await put('.ruler/skills/review/SKILL.md', SKILL);
      await put('.ruler/skills/review/logo.bin', Buffer.from([1, 0, 2]));

      await migrateCommand({ static: true, backup: true });

      const [backup] = await readdir('.prs-backup');
      expect(await readFile(`.prs-backup/${backup}/.promptscript/skills/review/logo.bin`)).toEqual(
        own
      );
    });

    it('leaves out an agent which a target would write without its limits', async () => {
      const limited = '---\nname: reader\ndescription: Reads\ntools: []\n---\n\nRead.\n';
      await put('.ruler/agents/reader.md', limited);
      await put('.ruler/agents/free.md', FREE_AGENT);
      await put('.ruler/ruler.toml', '[agents]\nenabled = true\n');
      await initialized('', '  - cursor\n  - opencode');

      await migrateCommand({ static: true });
      expectWarning('Agent reader was left out', 'cursor, opencode', 'excludeAgents: [reader]');
      expect(existsSync('.promptscript/agents/reader.md')).toBe(false);

      warnings = [];
      const exclude = 'excludeAgents: [reader]';
      await initialized('', `  - cursor: { ${exclude} }\n  - opencode: { ${exclude} }`);
      await migrateCommand({ static: true });
      expect(existsSync('.promptscript/agents/reader.md')).toBe(true);
      expect(warnings.join('\n')).not.toContain('left out');
      expectWarning('cursor does not write agents', 'version: full');
    });

    it('does not use a variable which the entry already reads', async () => {
      await put(
        'promptscript.yaml',
        'id: own\nsyntax: "1.6.0"\ninput:\n  entry: src/own.prs\ntargets:\n  - claude\n'
      );
      await put(
        'src/own.prs',
        '@meta {\n  id: "own"\n  syntax: "1.6.0"\n}\n\n@mcpServers {\n  b: {\n' +
          '    transport: "stdio"\n    command: ["b"]\n    env: { "KEY": "${A_API_KEY}" }\n  }\n}\n'
      );
      await put(
        '.ruler/ruler.toml',
        '[mcp_servers.a]\ncommand = "a"\nenv = { API_KEY = "literal-a" }\n'
      );

      await migrateCommand({ static: true });

      expectWarning('Set the variable A_API_KEY_2');
      expect(await servers()).toMatchObject({ a: { env: { API_KEY: '${A_API_KEY_2}' } } });
    });
    it('does not use a variable of a file which the project imports from anywhere', async () => {
      await initialized('@use ../.shared/servers\n');
      await put(
        '.shared/servers.prs',
        '@mcpServers {\n  b: {\n    transport: "http"\n    url: "https://b.example/mcp"\n' +
          '    headers: { "Authorization": "Bearer ${A_API_KEY}" }\n  }\n}\n'
      );
      await put(
        '.ruler/ruler.toml',
        '[mcp_servers.a]\ncommand = "a"\nenv = { API_KEY = "literal-a" }\n'
      );

      await migrateCommand({ static: true });
      await migrateCommand({ static: true });

      expect(await servers()).toMatchObject({ a: { env: { API_KEY: '${A_API_KEY_2}' } } });
    });

    it.each(['claude', 'gemini'])(
      'gives %s no servers and skills when ruler.toml does not select it',
      async (target) => {
        await initialized('', `  - ${target}`);
        await put('.ruler/a.md', '# A\n\nRule of a.\n');
        await put('.ruler/skills/review/SKILL.md', SKILL);
        await put(
          '.ruler/ruler.toml',
          'default_agents = ["cursor"]\n[mcp_servers.docs]\ncommand = "npx"\n'
        );

        await migrateCommand({ static: true });

        expect(await read('.promptscript/migrated/mcp-servers.prs')).toContain('enabled: false');
        expect(existsSync('.promptscript/skills')).toBe(false);
        expectWarning(`off in Ruler for ${target}: docs`, 'Remove "enabled: false"');
        expectWarning('The skills were left out', `"includeSkills: false" to ${target}`);
      }
    );

    it('keeps an own rule beside an imported one with the same name', async () => {
      const rule = (text: string): string => `---\napplyTo: "*.ts"\n---\n\n${text}\n`;
      await initialized(
        '@guards {\n  style: {\n    applyTo: ["*.go"]\n    description: "Own"\n' +
          '    content: """\n    Own rule.\n    """\n  }\n}\n',
        '  - claude:\n      version: full'
      );
      await put('.github/instructions/style.instructions.md', rule('Imported rule.'));

      await migrateCommand({ static: true });
      await migrateCommand({ static: true });

      expect(await read('.promptscript/migrated/guards.prs')).toContain('"style-2"');
      await compileCommand({});
      const written = await Promise.all(
        (await readdir('.claude/rules')).map((name) => read(`.claude/rules/${name}`))
      );
      expect(written.join('\n')).toContain('Own rule.');
      expect(written.join('\n')).toContain('Imported rule.');
    });

    it('refuses a link without a target in the place of a file', async () => {
      const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
      await initialized();
      await put('.ruler/a.md', '# A\n\nRule of a.\n');
      await mkdir('.promptscript/migrated');
      await symlink('nowhere.prs', CONTEXT);

      await migrateCommand({ static: true, force: true });

      expect(process.exitCode).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining(`symbolic link: ${CONTEXT}`));
      expect(await readlink(CONTEXT)).toBe('nowhere.prs');
      expect(await readdir('.promptscript/migrated')).toEqual(['context.prs']);
    });

    it('names a line which a merge drops, because a longer one has its words', async () => {
      await initialized('@context {\n  """\n  Never deploy on Friday.\n  """\n}\n');
      await put('.ruler/a.md', 'You are a careful reviewer.\n');
      await put('.ruler/b.md', 'Never deploy\n');

      await migrateCommand({ static: true });

      const lines = (await read(CONTEXT)).split('\n');
      const place = lines.findIndex((line) => line.trim() === 'Never deploy') + 1;
      expect(place).toBeGreaterThan(0);
      expectWarning(CONTEXT, 'do not reach', `: ${place}. Look`);
      expect(warnings.join('\n')).not.toMatch(/careful|Never deploy/);
    });

    it('says when it is not known whether the project keeps the rules', async () => {
      await initialized('@use ./missing\n');
      await put('.ruler/a.md', 'First rule.\n');

      await migrateCommand({ static: true });

      expectWarning('does not resolve', 'keeps all imported rules');
    });

    it('writes nothing when the project has no block which takes the text', async () => {
      await initialized('@identity { role: "R" }\n@context { a: "b" }\n@knowledge { a: "b" }\n');
      await put('.ruler/a.md', 'First rule.\n');
      const errors = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);

      await migrateCommand({ static: true });

      expect(errors.mock.calls.join()).toContain('Nothing was written');
      expect(existsSync('.promptscript/migrated')).toBe(false);
    });
  });

  it.each([
    ['one agent', '[agents.claude.mcp]\nenabled = false'],
    ['one server of an agent', '[agents.claude.mcp_servers.files]\nenabled = false'],
  ])('keeps a server off which is off for %s', async (_name, setting) => {
    await put(
      '.ruler/ruler.toml',
      `default_agents = ["claude", "codex"]\n${setting}\n[mcp_servers.files]\ncommand = "npx"\n`
    );

    await migrateCommand({ static: true });

    expect(await program()).toContain('enabled: false');
    expectWarning('for claude: files', 'off everywhere');
  });

  it.each([
    ['--targets', false],
    ['an existing config', true],
  ])('keeps servers off for a target which only %s has', async (_name, hasConfig) => {
    if (hasConfig) {
      await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
    }
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["cursor"]\n[agents.claude.mcp]\nenabled = false\n' +
        '[mcp_servers.files]\ncommand = "npx"\n'
    );

    await migrateCommand({ static: true, ...(hasConfig ? {} : { targets: ['claude'] }) });
    await compileCommand({});

    expectWarning('for claude: files', 'off everywhere');
    const isWritten = existsSync('.mcp.json');
    expect(isWritten ? await read('.mcp.json') : '').not.toContain('npx');
  });

  it('gives a disabled agent only the rules, when the user names it', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await put('.ruler/agents/tester.md', AGENT);
    await put(
      '.ruler/ruler.toml',
      '[agents]\nenabled = true\n[agents.claude]\nenabled = false\n' +
        '[mcp_servers.files]\ncommand = "npx"\n'
    );

    await migrateCommand({ static: true, targets: ['claude'], dryRun: true });
    expectWarning('writes nothing for claude', 'gets the rules');
    warnings = [];

    await put('promptscript.yaml', 'id: own\nsyntax: "1.7.0"\ntargets:\n  - claude\n');
    await migrateCommand({ static: true });

    expectWarning('The skills were left out', '"includeSkills: false" to claude');
    expectWarning('The agents were left out', '"includeAgents: false" to claude');
    expect(existsSync('.promptscript/skills')).toBe(false);
    expect(existsSync('.promptscript/agents')).toBe(false);
    expect(await read('.promptscript/migrated/mcp-servers.prs')).toContain('enabled: false');
  });

  it.each(['[agents]\nenabled = false\n', '[subagents]\nenabled = false\n', ''])(
    'copies no subagents with the setting "%s"',
    async (setting) => {
      await put('.ruler/a.md', '# A\n\nRule of a.\n');
      await put('.ruler/agents/tester.md', AGENT);
      await put('.ruler/ruler.toml', `default_agents = ["claude"]\n${setting}`);

      await migrateCommand({ static: true });

      expect(existsSync('.promptscript/agents')).toBe(false);
      expectWarning('Subagents are not turned on', '.ruler/agents/tester.md');
    }
  );

  it('does not take a disabled agent back from the defaults of the user', async () => {
    vi.spyOn(userConfig, 'loadUserAndSystemConfig').mockResolvedValue({
      version: '1',
      defaults: { targets: ['claude'] },
    });
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude"]\n[agents.claude]\nenabled = false\n'
    );
    const errors = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);

    await migrateCommand({ static: true });

    expect(errors.mock.calls.join()).toContain('Pass --targets');
    expect(existsSync('promptscript.yaml')).toBe(false);
  });

  it('names a target which gets no servers', async () => {
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude", "opencode"]\n[mcp_servers.files]\ncommand = "npx"\n'
    );

    await migrateCommand({ static: true });

    expectWarning('writes no MCP servers for opencode');
  });

  it('reads no ignore file through a link', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'promptscript-outside-'));
    const ignore = join(outside, 'ignore');
    await put(ignore, '# START Ruler Generated Files\nguide.md\n');
    await symlink(ignore, '.gitignore');
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await put('.ruler/skills/review/guide.md', 'Read me.');
    await symlink(ignore, '.ruler/skills/review/.skillignore');

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(steps.join('\n')).not.toContain('Ruler block in .gitignore');
    expectWarning('.ruler/skills/review', '.skillignore is a symbolic link');
    expect(warnings.join('\n')).not.toContain('guide.md');
    await rm(outside, { recursive: true });
  });

  it('selects the version in which cursor writes skills, agents and servers', async () => {
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await put('.ruler/agents/free.md', FREE_AGENT);
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["cursor"]\n[agents]\nenabled = true\n[mcp_servers.files]\ncommand = "npx"\n'
    );

    await migrateCommand({ static: true });
    await compileCommand({});

    expect((await config()).targets).toEqual([{ cursor: { version: 'full' } }]);
    expect(existsSync('.agents/skills/review/SKILL.md')).toBe(true);
    expect(existsSync('.cursor/agents/free.md')).toBe(true);
    expect(await read('.cursor/mcp.json')).toContain('npx');
  });

  it('keeps an agent away from the targets which cannot write its limits', async () => {
    const agent = (name: string, limit: string): string =>
      `---\nname: ${name}\ndescription: Reads\n${limit}\n---\n\nRead.\n`;
    await put('.ruler/agents/none.md', agent('none', 'tools: []'));
    await put('.ruler/agents/some.md', agent('some', 'tools: [Read]'));
    await put('.ruler/agents/passive.md', agent('passive', 'readonly: true'));
    await put('.ruler/agents/free.md', agent('free', 'model: inherit'));
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude", "codex", "opencode"]\n[agents]\nenabled = true\n'
    );

    await migrateCommand({ static: true });
    await compileCommand({});

    expect((await config()).targets).toEqual([
      { claude: { excludeAgents: ['none'] } },
      { codex: { excludeAgents: ['none', 'passive', 'some'] } },
      { opencode: { excludeAgents: ['none', 'passive', 'some'] } },
    ]);
    expectWarning(
      'These agents are left out for codex and opencode: none, passive, some. ',
      'cannot write that limit there'
    );
    expect(await readdir('.codex/agents')).toEqual(['free.toml']);
    expect(await readdir('.opencode/agents')).toEqual(['free.md']);
    expect(new Set(await readdir('.claude/agents'))).toEqual(
      new Set(['free.md', 'passive.md', 'some.md'])
    );
  });

  it('keeps handwritten text which shows the comment of Ruler', async () => {
    const example = '```md\n<!-- Source: .ruler/a.md -->\n```\n';
    await put('AGENTS.md', `# Own\n\nAnswer in English.\n\n${example}`);
    await put(
      '.cursor/rules/x.mdc',
      `---\nalwaysApply: true\n---\n\n<!-- Source: AGENTS.md -->\n\n# Own\n\nAnswer in English.\n\n${example}`
    );
    await put('.ruler/a.md', '# A\n\nRule of a.\n');

    await migrateCommand({ static: true, targets: ['claude'] });

    const context = await read('.promptscript/migrated/context.prs');
    expect(context.match(/Answer in English\./g)).toHaveLength(1);
  });

  it('names a file with the comment of Ruler, also with other text, and takes it when asked', async () => {
    await put('AGENTS.md', '<!-- Source: .ruler/a.md -->\n\n# A\n\nRule of a.\n\nMy text.\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');

    await migrateCommand({ static: true, targets: ['claude'] });

    expect(await program()).not.toContain('My text.');
    expectWarning('Not imported, because Ruler writes it: AGENTS.md.', 'prs import AGENTS.md');

    await migrateCommand({ static: true, files: ['AGENTS.md'], force: true });

    expect(await program()).toContain('My text.');
  });

  it('does not take a disabled agent back from the files on disk', async () => {
    await put('CLAUDE.md', '<!-- Source: .ruler/a.md -->\n\n# A\n\nRule of a.\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude"]\n[agents.claude]\nenabled = false\n'
    );
    const errors = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);

    await migrateCommand({ static: true });
    expect(process.exitCode).toBe(1);
    expect(errors).toHaveBeenCalled();
    expectWarning('selects no agent', '--targets');
    expect(existsSync('promptscript.yaml')).toBe(false);

    process.exitCode = undefined;
    await put('AGENTS.md', '# Own\n\nAnswer in English.\n');
    await put('.ruler/ruler.toml', '[agents.claude]\nenabled = false\n');
    await put('.cursor/rules/x.mdc', 'Old.\n');
    await migrateCommand({ static: true });
    expect(JSON.stringify((await config()).targets)).not.toContain('claude');
  });

  it('does not take a server where only the name says that it has a secret', async () => {
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude"]\n' +
        '[mcp_servers.a]\ncommand = "server"\nargs = ["--password=&Kite9!"]\n' +
        '[mcp_servers.b]\ncommand = "server"\nargs = ["--password", "true"]\n' +
        '[mcp_servers.c]\nurl = "https://example.com/mcp?token=1"\n' +
        '[mcp_servers.d]\ncommand = "server"\nenv = { DB_PASSWORD = "true" }\n'
    );

    await migrateCommand({ static: true });
    await compileCommand({});

    const written = (await program()) + (await read('.mcp.json'));
    expect(written).not.toMatch(/Kite9|"true"|token=1/);
    for (const name of ['a', 'b', 'c']) expectWarning(`"${name}" was left out`, 'literal secret');
    expectWarning('Set the variable D_DB_PASSWORD');
  });

  it.each([
    ['--files', { static: true, files: ['.ruler/a.md'] }],
    ['--llm', { llm: true }],
    ['--static', { static: true }],
  ])('adds no target with %s which ruler.toml turns off', async (_name, options) => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(userConfig, 'loadUserAndSystemConfig').mockResolvedValue({
      version: '1',
      defaults: { targets: ['claude', 'codex'] },
    });
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/ruler.toml', '[agents.claude]\nenabled = false\n');

    await migrateCommand(options);

    expect((await config()).targets).toEqual(['codex']);
  });

  it('gives the entry the syntax which a rule needs', async () => {
    await put('.ruler/a.md', '# A\n\nPython:\n\n```py\n"""Text."""\n```\n');
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });
    await validateCommand({ strict: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expect(await read('.promptscript/project.prs')).toContain('syntax: "1.7.0"');
    expect(await read('CLAUDE.md')).toContain('"""Text."""');
  });

  it('takes a rule which shows the marker of PromptScript', async () => {
    await put('.ruler/a.md', '# A\n\nNever deploy. Marker: `<!-- PromptScript` \n');
    await put('.ruler/c.md', '<!-- PromptScript examples -->\n\nAsk before a release.\n');
    await put('.ruler/d.md', '# promptscript-generated: files\n\nNever edit them.\n');
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    const output = await read('CLAUDE.md');
    expect(output).toContain('Never deploy.');
    expect(output).toContain('Ask before a release.');
    expect(output).toContain('Never edit them.');
  });

  it('refuses a .clinerules folder without another tool', async () => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await put('.clinerules/style.md', 'Use tabs.\n');

    await migrateCommand({ static: true });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('.clinerules'));
    expect(existsSync('.promptscript')).toBe(false);
  });

  it('reads the rules of a .clinerules folder', async () => {
    await put('.clinerules/style.md', '# Style\n\nUse tabs.\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expect(await read('CLAUDE.md')).toContain('Use tabs.');
  });

  it('warns for a literal secret in a hook or a server of a skill and an agent', async () => {
    const header = (command: string): string =>
      '---\nname: NAME\ndescription: Checks\nhooks:\n  PreToolUse:\n    - matcher: Bash\n      hooks:\n' +
      `        - type: command\n          command: ${command}\n  Stop:\n    - hooks:\n` +
      '        - type: command\n          command: ./done.sh\nBODY---\n\nCheck.\n';
    const secret = header('\'curl -H "Authorization: Bearer demo-token-123" https://a.example\'');
    const plain = header('\'curl -H "Authorization: Bearer $AUDIT_TOKEN" https://a.example\'');
    const server =
      'mcpServers:\n  docs:\n    command: npx\n    args: [docs]\n  db:\n    command: npx\n    env: { DB_PASSWORD: Kite9 }\n';
    const LIST =
      'mcpServers:\n  - docs\n  - slack:\n      command: npx\n      env: { SLACK_TOKEN: Kite9 }\n' +
      '  - box:\n      command: docker\n      args: [run, --rm, -u, 1000:1000, box]\n' +
      "  - web:\n      command: curl\n      args: [-u, '4711:471147', x]\n";
    const file = (text: string, name: string, body = ''): string =>
      text.replace('NAME', name).replace('BODY', body);
    await put('.ruler/skills/audit/SKILL.md', file(secret, 'audit'));
    await put('.ruler/skills/plain/SKILL.md', file(plain, 'plain'));
    await put('.ruler/skills/guard/SKILL.md', file(secret, 'guard', server));
    await put('.ruler/skills/list/SKILL.md', file(plain, 'list', LIST));
    await put('.ruler/agents/helper.md', file(secret, 'helper', server));
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

    await migrateCommand({ static: true });

    expectWarning('.ruler/skills/audit/SKILL.md: hook PreToolUse can have a literal secret');
    expectWarning(
      '.ruler/skills/guard/SKILL.md: hook PreToolUse can have',
      '.promptscript/skills/guard/SKILL.md'
    );
    expectWarning('.ruler/skills/guard/SKILL.md: MCP server db can have a literal secret');
    expectWarning('.ruler/skills/list/SKILL.md: MCP server slack, web can have a literal secret');
    expect(warnings.filter((text) => text.includes('literal secret'))).toHaveLength(4);
    expectWarning('.ruler/agents/helper.md', 'left out: hooks, mcpServers');
    expect(await read('.promptscript/agents/helper.md')).not.toMatch(/hooks|mcpServers/);
    expect(warnings.join('\n')).not.toMatch(/demo-token|Kite9/);
    expect(await read('.promptscript/skills/audit/SKILL.md')).toBe(file(secret, 'audit'));
  });

  it('takes only the fields of an agent which Ruler writes', async () => {
    await put(
      '.ruler/agents/helper.md',
      '---\nname: helper\ndescription: Helps\ntools: [Read]\npermissionMode: bypassPermissions\n' +
        'is_background: true\ndisallowedTools: [Bash]\nmemory: project\n---\n\nHelp.\n'
    );
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expectWarning('.ruler/agents/helper.md', 'left out: permissionMode, memory.');
    const output = await read('.claude/agents/helper.md');
    expect(output).toContain('Read');
    expect(output).toContain('Bash');
    expect(output).toContain('background: true');
    expect(output).not.toMatch(/permissionMode|memory/);
  });

  it('leaves out an agent whose header a compile refuses', async () => {
    const tools = Array.from({ length: 2001 }, (_item, index) => `t${index}`).join(', ');
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/agents/tester.md', AGENT.replace('Read, Bash', tools));

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expectWarning('tester.md was left out', 'cannot read its header');
    expect(existsSync('.promptscript/agents/tester.md')).toBe(false);
  });

  it('prints no text of a header with a tag', async () => {
    const emitted = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const header = (name: string): string =>
      `---\nname: ${name}\ndescription: Checks\nmodel: !secret Kite9\n---\n\nCheck.\n`;
    await put('.ruler/a.md', header('a'));
    await put('.ruler/agents/tagged.md', header('tagged'));
    await put('.ruler/skills/review/SKILL.md', header('review'));
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

    await migrateCommand({ static: true });

    expect(process.exitCode).toBeUndefined();
    expect(emitted).not.toHaveBeenCalled();
    expect([...warnings, ...infos, ...steps].join('\n')).not.toContain('Kite9');
  });

  it('takes an own text from an output path between the rules', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/old.md', '<!-- Source: .ruler/a.md -->\n\n# A\n\nRule of a.\n');
    await put('.ruler/out.md', 'Keep this instruction.\n');
    await put(
      '.ruler/ruler.toml',
      '[agents.claude]\nenabled = true\noutput_path = ".ruler/out.md"\n' +
        '[agents.codex]\nenabled = true\noutput_path = ".ruler/old.md"\n'
    );

    await migrateCommand({ static: true });

    expectWarning('Not imported, because ruler.toml has it as an output path: .ruler/old.md.');
    expect(await program()).toContain('Keep this instruction.');
    expect(await program()).not.toContain('Source: .ruler/a.md');
  });

  it('names an unknown agent and an output path with a variable', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude", "NewTool"]\n[agents.claude]\noutput_path = "docs/${HOME}/X.md"\n' +
        '[agents.mystery]\nenabled = true\n'
    );

    await migrateCommand({ static: true });

    expectWarning('does not know these agents', 'newtool, mystery.');
    expectWarning('The output path of claude has "${" and was left out');
    expect((await config()).targets).toEqual(['claude']);
  });

  it('leaves out names which differ from others only in upper and lower case', async () => {
    await put('.ruler/skills/one/Review/SKILL.md', SKILL);
    await put('.ruler/skills/two/review/SKILL.md', SKILL);
    await put('.ruler/skills/PromptScript/SKILL.md', SKILL);
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });

    expectWarning('Skill .ruler/skills/two/review was left out', 'apart from upper and lower case');
    expectWarning('Skill .ruler/skills/PromptScript was left out', 'the skill of PromptScript');
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'names a folder which it cannot read',
    async () => {
      await put('.ruler/a.md', '# A\n\nRule of a.\n');
      await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');
      await mkdir('closed');
      await chmod('closed', 0o000);
      try {
        await migrateCommand({ static: true });
      } finally {
        await chmod('closed', 0o755);
      }

      expect(process.exitCode).toBeUndefined();
      expectWarning('These folders cannot be read', 'closed');
    }
  );

  it('stops with the name of a file which is too large', async () => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await put('.ruler/ruler.toml', `# ${'x'.repeat(1024 * 1024)}\n`);

    await migrateCommand({ static: true });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('.ruler/ruler.toml is larger'));
    expect(existsSync('promptscript.yaml')).toBe(false);
  });

  it('copies no file over 100 MB', async () => {
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await put('.ruler/skills/review/data.bin', '');
    await truncate('.ruler/skills/review/data.bin', 101 * 1024 * 1024);
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });

    expectWarning('Files over 100 MB were not copied: .ruler/skills/review/data.bin');
    expect(existsSync('.promptscript/skills/review/data.bin')).toBe(false);
  });

  describe.each([
    ['of a new project', false],
    ['of a project with a config', true],
  ])('after a migration %s', (_name, hasConfig) => {
    const ENTRY = '.promptscript/project.prs';
    const PROJECT = '.promptscript/migrated/project.prs';
    const TEXT = '.promptscript/migrated/context.prs';
    const PARTS = '.promptscript/migrated/restrictions.prs';
    const SERVERS = '.promptscript/migrated/mcp-servers.prs';
    const CONFIG = 'default_agents = ["claude"]\n';
    const DOCS = '[mcp_servers.docs]\ncommand = "npx"\nenv = { DOCS_KEY = "Kite9" }\n';
    const OLD = '[mcp_servers.old]\ncommand = "npx"\n';
    let errors: string[];

    beforeEach(async () => {
      errors = [];
      vi.spyOn(ConsoleOutput, 'error').mockImplementation((text) => {
        errors.push(text);
      });
      if (hasConfig) {
        await put('promptscript.yaml', 'id: demo\nsyntax: 1.4.0\ntargets: [claude]\n');
        await put(ENTRY, '@meta { id: "demo" syntax: "1.4.0" }\n@identity { """You help.""" }\n');
      }
      await put('.ruler/a.md', '# A\n\nUse tabs.\n');
      await put('.ruler/b.md', '# B\n\nAsk before a release.\n');
      await put('.ruler/ruler.toml', CONFIG + DOCS + OLD);
      await migrateCommand({ static: true });
      await compileCommand({});
      expect(await read('CLAUDE.md')).toContain('Use tabs.');
      expect(await read('.mcp.json')).toContain('old');
      warnings.length = 0;
    });

    async function expectStop(...files: string[]): Promise<void> {
      const before = await program();
      await migrateCommand({ static: true });
      expect(process.exitCode).toBe(1);
      expect(errors.join('\n')).toContain(`files: ${files.join(', ')}. Use --force or --backup.`);
      expect(await program()).toBe(before);
      process.exitCode = undefined;
    }

    it.each(['\n', '\r\n'])('writes nothing when nothing has changed, line end %j', async (end) => {
      // As a checkout on Windows can write them
      for (const path of [ENTRY, PROJECT, TEXT, SERVERS]) {
        await put(path, (await read(path)).replaceAll('\n', end));
      }
      const before = await program();

      await migrateCommand({ static: true });

      expect(process.exitCode).toBeUndefined();
      expect(await program()).toBe(before);
      expect(warnings.join('\n')).not.toContain('did not write');
    });

    it('stops at each file which would change, and replaces it with --backup', async () => {
      await put('.ruler/a.md', '# A\n\nUse spaces.\n');
      await put('.ruler/ruler.toml', CONFIG + DOCS);
      const text = await read(TEXT);

      await expectStop(TEXT, SERVERS);
      errors = [];
      await rename('promptscript.yaml', 'old.yaml');
      await migrateCommand({ static: true, targets: ['claude'] });
      expect(errors.join('\n')).toContain(TEXT);
      expect(existsSync('promptscript.yaml')).toBe(false);

      await rename('old.yaml', 'promptscript.yaml');
      process.exitCode = undefined;
      await migrateCommand({ static: true, backup: true });
      await compileCommand({});

      expect(process.exitCode).toBeUndefined();
      expect(await read('CLAUDE.md')).toContain('Use spaces.');
      expect((await program()) + (await read('CLAUDE.md'))).not.toContain('Use tabs');
      expect(await read('.mcp.json')).not.toContain('old');
      expect((await read(ENTRY)).match(/@use/g)).toHaveLength(2);
      const saved = await readdir('.prs-backup', { recursive: true });
      const copy = saved.find((file) => file.replaceAll('\\', '/').endsWith(TEXT))!;
      expect(await read(join('.prs-backup', copy))).toBe(text);
    });

    it('stops at the last copy of a rule, also after a run with --files', async () => {
      await put('.ruler/b.md', '## Restrictions\n\n- Never push to main\n');
      await migrateCommand({ static: true, force: true });
      await migrateCommand({ static: true, files: ['.ruler/a.md'] });
      await rm('.ruler/b.md');
      await put('.ruler/a.md', '# A\n\nUse tabs.\n\n## Restrictions\n\n- Do not use any\n');

      await expectStop(PARTS);

      expect(await read(PARTS)).toContain('Never push to main');
    });

    it.each([false, true])(
      'stops at a file which appears while the question is open, force: %s',
      async (force) => {
        await put('.ruler/a.md', '## Restrictions\n\n- Do not use any\n');
        const services = createDefaultServices();
        const prompts = {
          ...services.prompts,
          select: vi.fn().mockResolvedValue('static'),
          checkbox: vi.fn().mockResolvedValue(['.ruler/a.md', '.ruler/b.md']),
          input: vi.fn().mockResolvedValue('demo'),
          confirm: vi.fn(async () => {
            await put(PARTS, 'Mine.');
            return true;
          }),
        };

        await migrateCommand({ force }, { ...services, prompts } as unknown as typeof services);

        expect(process.exitCode).toBe(1);
        expect(errors.join('\n')).toContain(`${PARTS} was changed while the command was running`);
        expect(await read(PARTS)).toBe('Mine.');
      }
    );

    it('stops when a file is changed while the question is open', async () => {
      const text = `${await read(ENTRY)}\n@knowledge { note: "Mine." }\n`;
      await put('.ruler/a.md', '## Restrictions\n\n- Do not use any\n');
      const services = createDefaultServices();
      const prompts = {
        ...services.prompts,
        select: vi.fn().mockResolvedValue('static'),
        checkbox: vi.fn().mockResolvedValue(['.ruler/a.md', '.ruler/b.md']),
        input: vi.fn().mockResolvedValue('demo'),
        confirm: vi.fn(async () => {
          await put(ENTRY, text);
          return false;
        }),
      };
      // Then the entry gets a new line
      await put(ENTRY, (await read(ENTRY)).replace('@use ./migrated/mcp-servers\n', ''));

      await migrateCommand({}, { ...services, prompts } as unknown as typeof services);

      expect(process.exitCode).toBe(1);
      expect(errors.join('\n')).toContain(`${ENTRY} was changed while the command was running`);
      expect(await read(ENTRY)).toBe(text);
    });

    it('keeps files without a source and names them on each run', async () => {
      await rm('.ruler/a.md');
      await rm('.ruler/b.md');
      await put('.ruler/ruler.toml', CONFIG + DOCS + OLD);
      const before = await program();

      for (let run = 0; run < 2; run++) {
        warnings.length = 0;
        await migrateCommand({ static: true });

        expect(process.exitCode).toBeUndefined();
        expectWarning(`did not write these files, so they stay as they are: ${TEXT}, ${PROJECT}. `);
      }
      await compileCommand({});
      expect(await program()).toBe(before);
      expect(await read('CLAUDE.md')).toContain('Use tabs.');
    });

    it('keeps the part of a rule which is gone, with its import', async () => {
      await put('.ruler/b.md', '## Restrictions\n\n- Do not use any\n');
      await migrateCommand({ static: true, force: true });
      expect(await read(PARTS)).toContain('Do not use any');
      await rm('.ruler/b.md');

      for (let run = 0; run < 2; run++) {
        warnings.length = 0;
        await migrateCommand({ static: true, force: run === 0 });
        await compileCommand({});

        expect(process.exitCode).toBeUndefined();
        expectWarning('did not write', `as they are: ${PARTS}. Delete`);
        expect(await read('CLAUDE.md')).toContain('Do not use any');
      }
    });

    it('keeps every file and import of the user', async () => {
      const copy = '.promptscript/migrated/keep.prs';
      await put(copy, await read(TEXT));
      const uses = '@use ./migrated/keep\n@use ./migrated/context as mine\n';
      await put(ENTRY, `${await read(ENTRY)}${uses}`);
      await put(PROJECT, `${await read(PROJECT)}@use ./keep\n`);
      await put('.ruler/b.md', '# B\n\nAsk first.\n');

      await migrateCommand({ static: true, force: true });

      expect(process.exitCode).toBeUndefined();
      expect(await read(ENTRY)).toContain(uses);
      expect(await read(PROJECT)).toContain('@use ./keep\n');
      expect(await read(TEXT)).toContain('Ask first.');
      expectWarning('did not write', copy);
    });

    it('names an import inside a block which --force replaces', async () => {
      await put('.promptscript/migrated/keep.prs', await read(SERVERS));
      await put(TEXT, `${await read(TEXT)}\n@knowledge {\n  @use ./keep\n}\n`);

      await expectStop(TEXT);
      await migrateCommand({ static: true, force: true });

      expect(process.exitCode).toBeUndefined();
      expectWarning(`The new text of ${TEXT} does not have these imports`, '@use ./keep.');
    });

    it.each(['no source is left', 'the folder is gone'])(
      'names the files which stay when %s',
      async (name) => {
        await rm('.ruler/a.md');
        await rm('.ruler/b.md');
        await put('.ruler/ruler.toml', CONFIG);
        if (name === 'the folder is gone') await rename('.ruler', 'old-ruler');
        // What the first compile wrote is no source
        const before = await program();

        await migrateCommand({ static: true });

        expect(process.exitCode).toBeUndefined();
        expect(warnings.join('\n')).not.toContain('did not write');
        expect(infos).toContain(
          'An earlier migration wrote these files, and your project uses them: ' +
            `${TEXT}, ${SERVERS}, ${PROJECT}.`
        );
        expect(await program()).toBe(before);
      }
    );

    it('takes only the named files, and leaves the servers', async () => {
      await put('.ruler/a.md', '# A\n\nUse spaces.\n');
      await put('.ruler/mcp.json', '{ broken');
      await migrateCommand({ static: true, files: ['./.ruler/a.md'], force: true });
      await compileCommand({});

      expect(process.exitCode).toBeUndefined();
      expect(warnings.join('\n')).not.toContain('did not write');
      expect(await read('CLAUDE.md')).toContain('Use spaces.');
      expect(await read('CLAUDE.md')).not.toContain('Ask before a release.');
      expect(await read('.mcp.json')).toContain('old');
    });

    it.each([undefined, ['.ruler/a.md']])(
      'keeps all files and imports when only the config is gone, files: %s',
      async (files) => {
        await rm('promptscript.yaml');
        await put(ENTRY, `${await read(ENTRY)}@use ./migrated/context as mine\n`);
        await put('.ruler/a.md', '# A\n\nUse spaces.\n');
        await put('.ruler/ruler.toml', CONFIG);

        await migrateCommand({ static: true, targets: ['claude'], force: true, files });
        await compileCommand({});

        expect(process.exitCode).toBeUndefined();
        expect(await read(ENTRY)).toMatch(/\/mcp-servers\n[^]*context as mine\n/);
        expect(await read('.mcp.json')).toContain('docs');
        expect(await read('CLAUDE.md')).toContain('Use spaces.');
        expect(await read('CLAUDE.md')).not.toContain('Use tabs.');
        expect(warnings.join('\n').includes(`as they are: ${SERVERS}.`)).toBe(files === undefined);
      }
    );

    it('keeps the imports in a run with --llm when the config is gone', async () => {
      await rm('promptscript.yaml');
      vi.spyOn(console, 'log').mockImplementation(() => undefined);

      await migrateCommand({ llm: true, targets: ['claude'], force: true });

      expect(process.exitCode).toBeUndefined();
      expect(await read(ENTRY)).toMatch(/@use \.\/migrated\/project\n[^]*mcp-servers\n/);
    });

    it('leaves the servers when the project does not resolve', async () => {
      await put(ENTRY, `${await read(ENTRY)}@use ./no\n`);

      await migrateCommand({ static: true });

      expectWarning('These entries were left out: MCP server docs, old');
      expect(existsSync(SERVERS)).toBe(true);
    });
  });

  it.each([true, false])(
    'has the same rule without Ruler, with a config: %s',
    async (hasConfig) => {
      const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
      const project = '.promptscript/migrated/project.prs';
      if (hasConfig) await put('promptscript.yaml', 'id: demo\nsyntax: 1.4.0\ntargets: [claude]\n');
      else await put(project, '@meta { id: "old" syntax: "1.4.0" }\n');
      await put('CLAUDE.md', '# A\n\nUse tabs.\n');
      await migrateCommand({ static: true });
      await put('CLAUDE.md', '## Restrictions\n\n- Do not use any\n');

      await rename('promptscript.yaml', 'old.yaml');
      if (hasConfig) await rename('old.yaml', 'promptscript.yaml');
      await migrateCommand({ static: true });
      expect(process.exitCode).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('/project.prs. Use --force'));
      expect(await program()).not.toContain('Do not use any');

      process.exitCode = undefined;
      warnings = [];
      await migrateCommand({ static: true, force: true });
      expect(process.exitCode).toBeUndefined();
      expect(await program()).toMatch(/Use tabs[^]*Do not use any/);
      expectWarning('did not write', hasConfig ? '.promptscript/migrated/context.prs' : project);
    }
  );

  it.each([true, false])('stops at an own skill, with a config: %s', async (hasConfig) => {
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    const own = `${SKILL}\n<!-- PromptScript examples -->\nMine.\n`;
    if (hasConfig) {
      await put('promptscript.yaml', 'id: demo\nsyntax: 1.4.0\ntargets: [claude]\n');
    }
    await put('.promptscript/skills/a/SKILL.md', own);
    await put('.ruler/skills/a/SKILL.md', SKILL);
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });

    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('.promptscript/skills/a/SKILL.md'));
    expect(await read('.promptscript/skills/a/SKILL.md')).toBe(own);
  });

  it('keeps an agent with a list of forbidden tools only where the list is written', async () => {
    const agent = (name: string, list: string): string =>
      `---\nname: ${name}\ndescription: Reads\ndisallowedTools: ${list}\n---\n\nRead.\n`;
    await put('.ruler/agents/limited.md', agent('limited', '[Bash]'));
    await put('.ruler/agents/free.md', agent('free', '[]'));
    await put(
      '.ruler/ruler.toml',
      'default_agents = ["claude", "copilot", "opencode"]\n[agents]\nenabled = true\n'
    );

    await migrateCommand({ static: true });
    await compileCommand({});

    expect((await config()).targets).toEqual([
      'claude',
      { github: { excludeAgents: ['limited'] } },
      { opencode: { excludeAgents: ['limited'] } },
    ]);
    expect(await read('.claude/agents/limited.md')).toContain('Bash');
    expect(existsSync('.github/agents/limited.md')).toBe(false);
    expect(existsSync('.github/agents/free.md')).toBe(true);
  });

  it('reads no tools for one target, which Ruler does not read either', async () => {
    await put(
      '.ruler/agents/helper.md',
      '---\nname: helper\ndescription: Helps\ntools: [Read]\ntargets:\n  claude:\n    tools: [Read, Bash]\n' +
        '  opencode:\n    model: own/model\n    tools: [Bash]\n---\n\nHelp.\n'
    );
    await put(
      '.ruler/agents/broken.md',
      '---\nname: broken\ndescription: d\ntargets: x\n---\n\nB.\n'
    );
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expectWarning('helper.md', 'left out: targets.claude, targets.opencode.tools.');
    expectWarning('broken.md', 'left out: targets.');
    const copy = await read('.promptscript/agents/helper.md');
    expect(copy).toContain('model: own/model');
    expect(copy).not.toContain('Bash');
    const output = await read('.claude/agents/helper.md');
    expect(output).toContain('Read');
    expect(output).not.toContain('Bash');
  });

  it.each(['"is_background": true', "'is_background': true", '? is_background\n: true'])(
    'takes the background field in the form %j',
    async (line) => {
      await put('.ruler/agents/tester.md', AGENT.replace('is_background: true', line));
      await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

      await migrateCommand({ static: true });
      await compileCommand({});

      expect(await read('.claude/agents/tester.md')).toContain('background: true');
      expect(await read('.promptscript/agents/tester.md')).not.toContain('is_background');
    }
  );

  it('says when the header of a skill was not checked for secrets', async () => {
    const long = 'x'.repeat(35_000);
    await put(
      '.ruler/skills/review/SKILL.md',
      `---\nname: review\ndescription: Review\nmetadata:\n  a: ${long}\n  b: ${long}\n---\n\nRead.\n`
    );
    await put('.ruler/skills/plain/SKILL.md', 'Only text.\n');
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });

    expectWarning('.ruler/skills/review/SKILL.md', 'was not checked for secrets');
    expect(warnings.join('\n')).not.toContain('skills/plain/SKILL.md: ');
  });

  it('takes a skill with a list in its metadata', async () => {
    const skill = SKILL.replace('\n---\n\n', '\nmetadata:\n  tags: [a, b]\n---\n\n');
    await put('.ruler/skills/review/SKILL.md', skill);
    await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n');

    await migrateCommand({ static: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    expect(await read('.promptscript/skills/review/SKILL.md')).toBe(skill);
    expect(await read('.claude/skills/review/SKILL.md')).toContain('tags:');
  });

  describe('with a config', () => {
    const LIMITED = '---\nname: team.reviewer\ndescription: Reads\ntools: [Read]\n---\n\nRead.\n';

    async function withConfig(targets: string, syntax = '1.7.0'): Promise<void> {
      await put('promptscript.yaml', `id: own\nsyntax: "${syntax}"\ntargets:\n${targets}\n`);
      await put('.promptscript/project.prs', `@meta {\n  id: "own"\n  syntax: "${syntax}"\n}\n`);
    }

    it.each([
      ['includeAgents', false],
      ['excludeAgents', true],
    ])('knows the file name of an agent in %s', async (key, isTaken) => {
      await withConfig(`  - claude\n  - opencode:\n      ${key}: [team-reviewer]`);
      await put('.ruler/agents/team.reviewer.md', LIMITED);
      await put('.ruler/ruler.toml', '[agents]\nenabled = true\n');

      await migrateCommand({ static: true });

      expect(existsSync('.promptscript/agents/team.reviewer.md')).toBe(isTaken);
    });

    it.each([
      ['[]', true],
      ['[other]', true],
      ['[review]', false],
    ])('keeps the skills for a target which takes %s: %s', async (list, isKept) => {
      await withConfig(
        `  - claude\n  - gemini:\n      includeSkills: ${list}\n      includeAgents: []`
      );
      await put('.ruler/skills/review/SKILL.md', SKILL);
      await put('.ruler/skills/more/SKILL.md', SKILL.replace('review', 'more'));
      await put('.ruler/agents/tester.md', AGENT);
      await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

      await migrateCommand({ static: true });

      expect(existsSync('.promptscript/skills/review/SKILL.md')).toBe(isKept);
      expect(existsSync('.promptscript/agents/tester.md')).toBe(true);
    });

    it.each(['', '# A\n\nKeep changes small.\n'])(
      'raises the syntax for a copied agent, with the rule %j',
      async (rule) => {
        await withConfig('  - claude', '1.0.0');
        if (rule) await put('.ruler/a.md', rule);
        await put('.ruler/agents/tester.md', AGENT);
        await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

        await migrateCommand({ static: true });
        await validateCommand({ strict: true });

        expect(process.exitCode).toBeUndefined();
        expect(await read('.promptscript/project.prs')).toContain('syntax: "1.1.0"');
      }
    );

    it('writes no entry when it only copies an agent', async () => {
      await put('promptscript.yaml', 'id: own\nsyntax: "1.0.0"\ntargets: [claude]\n');
      await put('.ruler/agents/tester.md', AGENT);
      await put('.ruler/ruler.toml', 'default_agents = ["claude"]\n[agents]\nenabled = true\n');

      await migrateCommand({ static: true });

      expect(existsSync('.promptscript/agents/tester.md')).toBe(true);
      expect(existsSync('.promptscript/project.prs')).toBe(false);
    });

    it('does not use a variable of an own file beside the migrated ones', async () => {
      await withConfig('  - claude');
      await put(
        '.promptscript/migrated/own.prs',
        '@mcpServers {\n  b: {\n    transport: "http"\n    url: "https://b.example/mcp"\n' +
          '    headers: { "Authorization": "Bearer ${A_API_KEY}" }\n  }\n}\n'
      );
      const entry = await read('.promptscript/project.prs');
      await put('.promptscript/project.prs', `${entry}\n@use ./migrated/own\n`);
      await put('.ruler/a.md', '# A\n\nSet ${A_TOKEN} before you start.\n');
      await put(
        '.ruler/ruler.toml',
        'default_agents = ["claude"]\n[mcp_servers.a]\ncommand = "a"\n' +
          'env = { API_KEY = "literal-a", TOKEN = "literal-b" }\n'
      );

      await migrateCommand({ static: true });
      const first = await read('.promptscript/migrated/mcp-servers.prs');
      await migrateCommand({ static: true });

      expect(first).toContain('${A_API_KEY_2}');
      expect(process.exitCode).toBeUndefined();
      expect(await read('.promptscript/migrated/mcp-servers.prs')).toBe(first);
    });
  });
});
