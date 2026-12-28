import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, parse, relative } from 'node:path';
import { Compiler } from '../compiler.js';
import type { CompilerOptions, CompileResult } from '../types.js';

const directories: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function createEntry(path: string): { root: string; entry: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-secret-')));
  directories.push(root);
  const entry = join(root, path);
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(
    entry,
    '@meta { id: "label" syntax: "1.2.0" }\n@identity { """You are a tester.""" }\n'
  );
  return { root, entry };
}

// Own search, so that an error in the compiler does not skip the test
function isTempInProject(): boolean {
  let folder = realpathSync(tmpdir());
  while (
    !['.promptscript', '.git', 'package.json'].some((name) => existsSync(join(folder, name)))
  ) {
    if (folder === dirname(folder)) return false;
    folder = dirname(folder);
  }
  return true;
}

async function compile(
  entry: string,
  resolver: Partial<CompilerOptions['resolver']> = {}
): Promise<CompileResult> {
  const result = await new Compiler({
    resolver: { registryPath: join(tmpdir(), 'no-registry'), ...resolver },
    formatters: ['claude', 'cursor'],
  }).compile(entry);
  expect(result.errors).toEqual([]);
  return result;
}

function expectLabel(result: CompileResult, label: string, root: string): void {
  for (const path of ['CLAUDE.md', '.cursor/rules/project.mdc']) {
    const output = result.outputs.get(path);
    expect(output?.content).toContain(`source: ${label} |`);
    expect(output?.content).not.toContain('../');
    expect(output?.content).not.toContain(root.split(/[/\\]/).pop());
    expect(output?.source).toBe(label);
  }
}

describe('entry source label in generated headers', () => {
  it('names an entry of a marked project outside cwd from the project root', async () => {
    const { root, entry } = createEntry('.promptscript/project.prs');

    const result = await compile(entry);

    expectLabel(result, '.promptscript/project.prs', root);
  });

  // Below a project the directory is not unmarked
  it.skipIf(isTempInProject())(
    'names an entry of an unmarked directory outside cwd by its file name',
    async () => {
      const { root, entry } = createEntry('project.prs');

      const result = await compile(entry);

      expectLabel(result, 'project.prs', root);
    }
  );

  it('names an entry from the configured project root', async () => {
    const { root, entry } = createEntry('prompts/project.prs');

    const result = await compile(entry, { projectRoot: root });

    expectLabel(result, 'prompts/project.prs', root);
  });

  it('does not keep a relative path that leaves cwd', async () => {
    const { root, entry } = createEntry('.promptscript/project.prs');

    const result = await compile(relative(process.cwd(), entry));

    expectLabel(result, '.promptscript/project.prs', root);
  });

  it('names an entry reached through a symlinked project root', async () => {
    const { root } = createEntry('prompts/project.prs');
    const holder = createEntry('other.prs').root;
    const link = join(holder, 'link');
    symlinkSync(root, link, 'junction');

    const result = await compile(join(link, 'prompts/project.prs'), { projectRoot: link });

    expectLabel(result, 'prompts/project.prs', root);
  });

  it('names an entry by its file name when the project root is the filesystem root', async () => {
    const { root, entry } = createEntry('prompts/project.prs');

    const result = await compile(entry, { projectRoot: parse(root).root });

    expectLabel(result, 'project.prs', root);
  });

  it('names an entry by its file name when the project root does not exist', async () => {
    const { root, entry } = createEntry('prompts/project.prs');

    const result = await compile(entry, { projectRoot: join(root, 'missing') });

    expectLabel(result, 'project.prs', root);
  });

  it('keeps the path from cwd for an entry under cwd', async () => {
    const { root, entry } = createEntry('app/.promptscript/project.prs');
    vi.spyOn(process, 'cwd').mockReturnValue(root);

    const result = await compile(entry);

    expectLabel(result, 'app/.promptscript/project.prs', root);
  });

  it('names an entry from the configured project root when cwd is above it', async () => {
    const { root, entry } = createEntry('app/.promptscript/project.prs');
    vi.spyOn(process, 'cwd').mockReturnValue(root);

    const result = await compile(entry, { projectRoot: join(root, 'app') });

    expectLabel(result, '.promptscript/project.prs', root);
  });

  it('writes a label under cwd with / only', async () => {
    // One file name on POSIX and a directory and a file on Windows.
    const { root, entry } = createEntry(String.raw`prompts\project.prs`);
    vi.spyOn(process, 'cwd').mockReturnValue(root);

    const result = await compile(entry);

    expectLabel(result, 'prompts/project.prs', root);
  });
  it('reads a relative entry from the base the loader uses', async () => {
    const { root } = createEntry('project.prs');
    mkdirSync(join(root, 'tools'));
    vi.spyOn(process, 'cwd').mockReturnValue(join(root, 'tools'));

    const result = await compile('project.prs', { projectRoot: root, localPath: root });

    expectLabel(result, 'project.prs', root);
  });

  it('names an entry by its file name when the project root links to the filesystem root', async () => {
    const { root, entry } = createEntry('prompts/project.prs');
    const link = join(createEntry('other.prs').root, 'link');
    symlinkSync(parse(root).root, link, 'junction');

    const result = await compile(join(link, relative(parse(entry).root, entry)), {
      projectRoot: link,
    });

    expectLabel(result, 'project.prs', root);
  });
});
