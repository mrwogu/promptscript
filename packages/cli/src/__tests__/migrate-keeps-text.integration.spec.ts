import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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

const TARGETS = ['claude', 'codex', 'cursor', 'gemini', 'github', 'windsurf'];

/** Rules in every form which goes to another block, with a line of its own in each place. */
const RULES: Record<string, string> = {
  'a.md':
    'Never deploy on Friday.\n\n# Work rules\n\nAsk before a release.\n\n## Testing\n\nRun the unit specs.\n\n' +
    "## Restrictions\n\n- Do not use any\n- Do not skip hooks\n\n## Don'ts\n\n- No force push\n",
  'b.md':
    'Prefer TypeScript.\n\n## Commands\n\npnpm verify\n\n## Architecture\n\nThree layers only.\n\n' +
    '### Storage\n\nOne schema for each service.\n',
  'c.md':
    '# Role\n\nYou are a careful reviewer.\n\nGreet {{name}} with `<b>`, 100% of the time.\n\n## Tech Stack\n\n- Node and Nx\n',
  'sub/d.md': '## Code Style\n\n1. Read the diff\n2. Write a spec\n\n```sh\nmake all\n```\n',
};

const OLD_LINE = 'Never deploy on Friday.';
const NEW_LINE = 'Never deploy on Monday.';

/** What a project can have before, in every shape of a block which the rules go to. */
const PROJECTS: Record<string, string> = {
  nothing: '',
  'the blocks of prs init':
    '@identity { """You work here.""" }\n@context { project: "Our project" }',
  'texts everywhere':
    '@identity { """Own identity.""" }\n@context { """Own context.""" }\n' +
    '@knowledge { """Own knowledge.""" }\n@restrictions { - "Own restriction" }',
  'fields in @context': '@context { project: "P" languages: [typescript] architecture: "Layers" }',
  'a mixed @context': '@context { project: "P" """Own context.""" }',
  'fields in @context and @knowledge': '@context { a: "b" }\n@knowledge { a: "b" }',
  'fields in @identity': '@identity { role: "Reviewer" }',
  'a text in @restrictions': '@restrictions { """Own restriction.""" }',
  '@standards with all fields':
    '@standards {\n  code: ["Own style"]\n  git: { format: "Own commits" }\n' +
    '  config: { eslint: "Own config" }\n  documentation: ["Own docs"]\n  diagrams: ["Own diagrams"]\n}',
};

const TOOLS: Record<string, { files: Record<string, string>; folder: string }> = {
  Ruler: {
    folder: '.ruler',
    files: { '.ruler/ruler.toml': 'default_agents = ["claude"]\n' },
  },
  rulesync: {
    folder: '.rulesync/rules',
    files: { 'rulesync.jsonc': '{ "targets": ["claudecode"] }' },
  },
};

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

/** Headings which are the name of `@restrictions`, and each target has its own title for it */
const LIST_TITLES = new Set(['Restrictions', "Don'ts"]);

/** A line without the mark of its list or heading, which a compile can write in another way. */
function textOf(line: string): string {
  return line.trim().replace(/^(?:[-*]|\d+\.|#+) +/, '');
}

async function outputText(): Promise<string> {
  const files = await readdir('.', { recursive: true, withFileTypes: true });
  const own = /^(?:\.promptscript|\.ruler|\.rulesync)(?:\/|$)/;
  const paths = files
    .filter((file) => file.isFile())
    .map((file) => join(file.parentPath, file.name).replaceAll('\\', '/'))
    .filter((path) => !own.test(path) && !path.startsWith('promptscript.yaml'));
  return (await Promise.all(paths.map((path) => readFile(path, 'utf-8')))).join('\n');
}

describe('a migration keeps every line of the rules', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let projectDir: string;
  let warnings: string[];

  beforeEach(async () => {
    process.exitCode = undefined;
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-text-'));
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

  async function expectAllLines([from, to] = ['', '']): Promise<void> {
    expect(process.exitCode).toBeUndefined();
    const output = await outputText();
    const lines = Object.values(RULES).flatMap((text) =>
      text.replace(from!, to!).split('\n').map(textOf)
    );
    const lost = lines.filter((line) => !output.includes(line) && !LIST_TITLES.has(line));
    expect(lost).toEqual([]);
    expect(warnings.join('\n')).not.toContain('do not reach the output');
  }

  const cases = Object.entries(TOOLS).flatMap(([tool, source]) =>
    Object.entries(PROJECTS).flatMap(([name, project]) =>
      TARGETS.map((target) => ({ tool, source, name, project, target }))
    )
  );

  it.each(cases)(
    'of $tool for $target, in a project with $name',
    async ({ source, project, target }) => {
      for (const [path, text] of Object.entries(source.files)) await put(path, text);
      for (const [name, text] of Object.entries(RULES)) {
        const folder = source.folder;
        await put(`${folder}/${name}`, text);
      }
      const meta = '@meta {\n  id: "own"\n  syntax: "1.6.0"\n}\n';
      await put('promptscript.yaml', `id: own\nsyntax: "1.6.0"\ntargets:\n  - ${target}\n`);
      await put('.promptscript/project.prs', `${meta}\n${project}\n`);

      await migrateCommand({ static: true });
      await compileCommand({});
      await expectAllLines();

      // A second run replaces the output of the first one
      await put(`${source.folder}/a.md`, RULES['a.md']!.replace(OLD_LINE, NEW_LINE));
      await migrateCommand({ static: true, force: true });
      await compileCommand({});
      await expectAllLines([OLD_LINE, NEW_LINE]);
      expect(await outputText()).not.toContain(OLD_LINE);
    }
  );

  it.each(Object.entries(TOOLS))('of %s in a new project', async (_name, source) => {
    for (const [path, text] of Object.entries(source.files)) await put(path, text);
    for (const [name, text] of Object.entries(RULES)) await put(`${source.folder}/${name}`, text);

    await migrateCommand({ static: true, targets: ['claude'] });
    await compileCommand({});

    await expectAllLines();
  });
});
