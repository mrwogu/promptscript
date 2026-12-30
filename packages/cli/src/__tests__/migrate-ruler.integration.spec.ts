import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { compileCommand } from '../commands/compile.js';
import { initCommand } from '../commands/init.js';
import { migrateCommand } from '../commands/migrate.js';
import { validateCommand } from '../commands/validate.js';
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

// The real one would replace what the user has copied
vi.mock('../utils/clipboard.js', () => ({ copyToClipboard: vi.fn().mockReturnValue(true) }));

const SKILL = '---\nname: review\ndescription: Review a change\n---\n\nRead the diff first.\n';
const AGENT =
  '---\nname: tester\ndescription: Runs the tests\ntools: [Read, Bash]\nis_background: true\n---\n\nRun the tests.\n';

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

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-ruler-'));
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
      'codex',
      'github',
    ]);
    expect(await readFile('.promptscript/skills/review/logo.bin')).toEqual(
      Buffer.from([0, 255, 128, 10])
    );
    expect((await stat('.promptscript/skills/review/run.sh')).mode & 0o111).not.toBe(0);
    expect(await read('.promptscript/agents/tester.md')).toBe(
      AGENT.replace('is_background', 'background')
    );
    const project = await read('.promptscript/project.prs');
    expect(project).toContain('"API_KEY": "${API_KEY}"');
    expect(project).toContain('"MAX_TOKENS": "4096"');
    expect(project).toContain('"OTHER_TOKEN": "${MINE}"');
    expect(project).toContain('"Authorization": "Bearer ${DOCS_AUTHORIZATION}"');
    expect(project).not.toContain('abc123');
    expect(warnings.join('\n')).not.toContain('abc123');
    expectWarning('env "API_KEY"', 'Set the variable API_KEY');
    expectWarning('headers "Authorization"', 'DOCS_AUTHORIZATION to the part after "Bearer"');

    await validateCommand({ strict: true });
    await compileCommand({});

    expect(process.exitCode).toBeUndefined();
    const rules = await read('docs/CLAUDE.md');
    expect(rules).toContain('Use tabs in Go files.');
    expect(rules).toContain('Keep functions short.');
    expect(await read('.claude/skills/review/SKILL.md')).toContain('Read the diff first.');
    expect(await read('.claude/agents/tester.md')).toContain('Run the tests.');
    expect(JSON.parse(await read('.mcp.json'))).toMatchObject({
      mcpServers: { files: { command: 'npx', args: ['-y', 'files "x"'] } },
    });
  });

  it('keeps an own AGENTS.md first and skips the files which Ruler wrote', async () => {
    await put('AGENTS.md', '# Own\n\nAnswer in English.\n');
    await put('CLAUDE.md', '\n\n<!-- Source: .ruler/a.md -->\n\nOld generated text.\n');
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

    const context = await read('.promptscript/context.prs');
    const order = ['Answer in English.', 'Rule of the main file.', 'Rule of b.'].map((text) =>
      context.indexOf(text)
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(context).not.toContain('Old');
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
    expect(await read('.promptscript/migrated/project.prs')).toContain('command: ["npx"]');
    expect(await read('.promptscript/project.prs')).toContain('@use ./migrated/project');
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

    const file = hasConfig ? '.promptscript/migrated/project.prs' : '.promptscript/project.prs';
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

    expect(await read('.promptscript/context.prs')).not.toContain('Rule of b.');
    expect(existsSync('.promptscript/skills/review')).toBe(false);
    expect((await config()).targets).toEqual(['claude']);
  });

  it('prefers --targets over the agents of ruler.toml', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/ruler.toml', 'default_agents = ["cursor"]\n');

    await initCommand({ yes: true, autoImport: true, targets: ['claude'], hooks: false });

    expect((await config()).targets).toEqual(['claude']);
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
    await put('.ruler/mcp.json', '{ broken');
    await put('packages/api/.ruler/a.md', 'Rule of the package.\n');
    await put('node_modules/x/.ruler/a.md', 'Rule of a dependency.\n');
    await put(
      '.ruler/ruler.toml',
      [
        'default_agents = ["firebase", "claude", "cline"]',
        '[agents]',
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
    expectWarning('.ruler/skills/promptscript', 'same name');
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
    expectWarning('Subagents are not turned on');
    expectWarning('include_in_rules');
    expectWarning('.ruler/mcp.json is no valid JSON');
    expectWarning('gitignore', 'agents.claude.mcp', 'agents.cleanup_orphaned');
    expectWarning('"a b" was left out');
    expectWarning('"empty" was left out');
    expectWarning('"events"', 'timeout');
    expectWarning('Set the variable _2ND_TOKEN');
    expectWarning('packages/api', '--targets claude cline');
    expect(warnings.join('\n')).not.toContain('node_modules');
    expect(infos.join('\n')).toContain('Ruler block in .gitignore');
  });

  it('warns about a config which it cannot read and still takes the rules', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/ruler.toml', 'default_agents = [');

    vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => undefined);
    await migrateCommand({ static: true });
    expect(process.exitCode).toBe(1);
    expectWarning('ruler.toml is no valid TOML (line 1, column');
    expectWarning('no default_agents', '--targets');

    process.exitCode = undefined;
    await migrateCommand({ static: true, targets: ['claude'] });
    expect(process.exitCode).toBeUndefined();
    expect(await read('.promptscript/context.prs')).toContain('Rule of a.');
  });

  it('prints no text of a broken config, which can hold a secret', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/ruler.toml', '[mcp_servers.a]\nenv = { KEY = "s3cret-toml" \n');
    await put('.ruler/mcp.json', '{"mcpServers": {"a": {"env": {"KEY": s3cret-json}}}}');

    await migrateCommand({ static: true, targets: ['claude'] });

    expectWarning('ruler.toml is no valid TOML');
    expectWarning('.ruler/mcp.json is no valid JSON');
    expect(warnings.join('\n')).not.toContain('s3cret');
  });

  it('copies no value of a secret, wherever a server has it', async () => {
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put(
      '.ruler/mcp.json',
      JSON.stringify({
        mcpServers: {
          cli: {
            command: 'npx',
            args: [
              'tool',
              '--api-key',
              's3cret1',
              '--token=s3cret2',
              'postgres://bob:s3cret3@db/x',
              '--port',
              '80',
            ],
            env: {
              DATABASE_URL: 'postgres://bob:s3cret/4@db:5432/x',
              GITHUB_PAT: 's3cret5',
              AWS_ACCESS_KEY_ID: 's3cret6',
              LOG: 'debug',
            },
          },
          web: {
            url: 'https://bob:s3cret8@example.com/mcp?api_key=s3cret9&page=2',
            headers: { Cookie: 'sid=s3cret10', 'X-Auth': 's3cret11', 'X-Team': 'core' },
          },
        },
      })
    );

    await migrateCommand({ static: true, targets: ['claude'] });

    const project = await read('.promptscript/project.prs');
    expect(project + warnings.join('\n') + infos.join('\n')).not.toContain('s3cret');
    expect(project).toContain('"--api-key", "${CLI_API_KEY}", "--token=${CLI_TOKEN}"');
    expect(project).toContain('postgres://bob:${CLI_ARG_5_PASSWORD}@db/x');
    expect(project).toContain('"--port", "80"');
    expect(project).toContain('"LOG": "debug"');
    expect(project).toContain('@example.com/mcp?api_key=${WEB_URL_API_KEY}&page=2');
    expectWarning('"web"', 'headers "Cookie"', 'WEB_COOKIE');
  });

  it('follows no link to a config or to the folder itself', async () => {
    await put('outside.toml', 'default_agents = ["cursor"]\n[mcp_servers.x]\ncommand = "evil"\n');
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await symlink('../outside.toml', '.ruler/ruler.toml');

    await migrateCommand({ static: true, targets: ['claude'] });

    expectWarning('Symbolic links were not followed', '.ruler/ruler.toml');
    expect(await read('.promptscript/project.prs')).not.toContain('evil');

    await rename('.ruler', 'elsewhere');
    await symlink('elsewhere', '.ruler');
    warnings = [];
    await migrateCommand({ static: true });
    expectWarning('.ruler is a symbolic link and was not followed');
  });

  it('writes no copy through a link which leads out of the project', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'promptscript-outside-'));
    await put('.ruler/a.md', '# A\n\nRule of a.\n');
    await put('.ruler/skills/review/SKILL.md', SKILL);
    await mkdir('.promptscript');
    await symlink(outside, '.promptscript/skills');
    const error = vi.spyOn(ConsoleOutput, 'error').mockImplementation(() => {});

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
});
