/**
 * Triple quotes make an import declare a newer syntax version. The compiled
 * output must stay the same as for the same files without them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compileCommand } from '../commands/compile.js';
import { importCommand } from '../commands/import.js';
import { initCommand } from '../commands/init.js';
import { migrateCommand } from '../commands/migrate.js';

const MARKER = 'QUOTES';
const TARGETS = ['claude', 'github', 'cursor', 'factory', 'gemini', 'opencode'];

const SOURCES: [string, string][] = [
  [
    'context sections',
    `You are a dev.\n\n## Notes\n\nUse ${MARKER} docstrings.\n\n## Other\n\nText.\n\n## Architecture\n\nLayers.\n`,
  ],
  [
    'an identity with a heading',
    `## About\n\nYou are a dev who writes ${MARKER} docstrings.\n\n## Notes\n\nUse ${MARKER}.\n`,
  ],
  [
    'knowledge sections',
    `You are a dev.\n\n## Testing\n\nRun ${MARKER} tests.\n\n## Release\n\nTag it.\n`,
  ],
];

const FLOWS: [string, () => Promise<void>][] = [
  ['init', () => initCommand({ yes: true, autoImport: true, targets: TARGETS, hooks: false })],
  [
    'prs import',
    async () => {
      await importCommand('CLAUDE.md', {});
      await writeConfig();
      await writeFile(
        '.promptscript/project.prs',
        await readFile('.promptscript/imported.prs', 'utf-8')
      );
    },
  ],
  [
    'migrate',
    async () => {
      await mkdir('.promptscript', { recursive: true });
      await writeConfig();
      await migrateCommand({ static: true });
    },
  ],
];

async function writeConfig(): Promise<void> {
  const targets = TARGETS.map((target) => `  - ${target}`).join('\n');
  await writeFile('promptscript.yaml', `id: t\nsyntax: "1.4.0"\ntargets:\n${targets}\n`);
}

/** Every compiled Markdown file, by path. */
async function compiled(dir: string, under = ''): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(join(dir, under), { withFileTypes: true })) {
    const path = join(under, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '.promptscript' && entry.name !== 'skills') {
        Object.assign(files, await compiled(dir, path));
      }
    } else if (/\.mdc?$/.test(entry.name)) {
      // Without the header comment, which holds the time
      files[path] = (await readFile(join(dir, path), 'utf-8')).replaceAll(
        /^.*(?:promptscript-generated|<!-- PromptScript ).*$/gm,
        ''
      );
    }
  }
  return files;
}

describe('import of text with triple quotes', () => {
  const originalCwd = process.cwd();
  const dirs: string[] = [];

  beforeEach(() => {
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  async function build(source: string, run: () => Promise<void>): Promise<Record<string, string>> {
    const dir = await mkdtemp(join(tmpdir(), 'promptscript-long-fence-'));
    dirs.push(dir);
    process.chdir(dir);
    await writeFile('CLAUDE.md', source);
    await run();
    await compileCommand({ force: true });
    expect(process.exitCode ?? 0).toBe(0);
    return compiled(dir);
  }

  describe.each(FLOWS)('%s', (_flow, run) => {
    it.each(SOURCES)('compiles %s as without the quotes', async (_name, source) => {
      const plain = await build(source.replaceAll(MARKER, 'quoted'), run);
      const quoted = await build(source.replaceAll(MARKER, '"""'), run);

      const same = Object.fromEntries(
        Object.entries(quoted).map(([path, text]) => [path, text.replaceAll('"""', 'quoted')])
      );
      expect(same).toEqual(plain);
    });
  });
});
