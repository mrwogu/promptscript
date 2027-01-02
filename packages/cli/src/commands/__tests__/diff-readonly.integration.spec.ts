import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diffCommand } from '../diff.js';

const temporaryDirectories: string[] = [];

async function snapshotFiles(root: string): Promise<string> {
  const entries: string[] = [];

  async function visit(directory: string): Promise<void> {
    const children = (await readdir(directory, { withFileTypes: true })).sort((left, right) =>
      left.name.localeCompare(right.name)
    );
    for (const child of children) {
      const path = join(directory, child.name);
      const stat = await lstat(path);
      entries.push(
        [
          relative(root, path),
          String(stat.dev),
          String(stat.ino),
          String(stat.mode),
          String(stat.size),
          String(stat.mtimeMs),
          stat.isFile() ? (await readFile(path)).toString('base64') : '',
        ].join('\0')
      );
      if (child.isDirectory()) {
        await visit(path);
        continue;
      }
    }
  }

  await visit(root);
  return entries.join('\n');
}

afterEach(async () => {
  process.exitCode = undefined;
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

async function createProject(): Promise<string> {
  const projectRoot = await mkdtemp(join(tmpdir(), 'promptscript-diff-readonly-command-'));
  temporaryDirectories.push(projectRoot);
  await mkdir(join(projectRoot, '.promptscript'), { recursive: true });
  await writeFile(
    join(projectRoot, 'promptscript.yaml'),
    [
      'id: readonly-diff',
      "syntax: '1.0.0'",
      'includePromptScriptSkill: false',
      'targets:',
      '  - github',
      '',
    ].join('\n')
  );
  await writeFile(
    join(projectRoot, '.promptscript/project.prs'),
    [
      '@meta {',
      '  id: "readonly-diff"',
      '  syntax: "1.0.0"',
      '}',
      '',
      '@identity {',
      '  """',
      '  Read-only diff fixture.',
      '  """',
      '}',
      '',
    ].join('\n')
  );
  return projectRoot;
}

describe('diffCommand read-only integration', () => {
  it('does not mutate a project while emitting a JSON report', async () => {
    const projectRoot = await createProject();

    const before = await snapshotFiles(projectRoot);
    const originalCwd = process.cwd();
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      process.chdir(projectRoot);
      await diffCommand({ format: 'json' });
      const reportOutput = consoleLog.mock.calls[0]?.[0];
      expect(typeof reportOutput).toBe('string');
      expect(JSON.parse(reportOutput as string)).toMatchObject({
        success: true,
        hasChanges: true,
      });
    } finally {
      process.chdir(originalCwd);
      consoleLog.mockRestore();
    }

    await expect(snapshotFiles(projectRoot)).resolves.toBe(before);
    await expect(
      readFile(join(projectRoot, '.promptscript/project.prs'), 'utf8')
    ).resolves.toContain('Read-only diff fixture.');
  });

  it('exits 1 with --check on a project that was never compiled and writes nothing', async () => {
    const projectRoot = await createProject();
    const before = await snapshotFiles(projectRoot);
    const originalCwd = process.cwd();
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      process.chdir(projectRoot);
      await diffCommand({ format: 'json', check: true });
      expect(process.exitCode).toBe(1);
    } finally {
      process.chdir(originalCwd);
      consoleLog.mockRestore();
    }

    await expect(snapshotFiles(projectRoot)).resolves.toBe(before);
  });

  it('drops an obsolete unscoped Factory hook for a lone named build', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'promptscript-diff-factory-legacy-'));
    temporaryDirectories.push(projectRoot);
    await mkdir(join(projectRoot, '.promptscript'), { recursive: true });
    await mkdir(join(projectRoot, '.factory'), { recursive: true });
    await writeFile(
      join(projectRoot, 'promptscript.yaml'),
      JSON.stringify({
        id: 'factory-legacy',
        syntax: '1.6.0',
        includePromptScriptSkill: false,
        builds: { a: { entry: '.promptscript/a.prs', targets: ['factory'] } },
      })
    );
    await writeFile(
      join(projectRoot, '.promptscript/a.prs'),
      '@meta { id: "factory-legacy" syntax: "1.6.0" }\n@identity { """\n  Helper.\n""" }\n' +
        '@hooks {\n  keep: { event: "post-tool-use" command: ["echo", "keep"] }\n}\n'
    );
    await writeFile(
      join(projectRoot, '.factory/settings.json'),
      JSON.stringify({
        hooks: {
          PostToolUse: ['keep', 'gone'].map((name) => ({
            matcher: 'Edit',
            hooks: [{ type: 'command', command: `echo ${name} # promptscript-generated:${name}` }],
          })),
        },
      })
    );

    const originalCwd = process.cwd();
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      process.chdir(projectRoot);
      await diffCommand({ build: 'a', format: 'json', includeContent: true, pager: false });
      const report = JSON.parse(String(consoleLog.mock.calls[0]?.[0])) as {
        changes: Array<{ path?: string; content?: string }>;
      };
      const planned = report.changes.find((change) => change.path?.endsWith('.factory/hooks.json'));
      expect(planned?.content).toContain('echo keep');
      expect(planned?.content).not.toContain('echo gone');
    } finally {
      process.chdir(originalCwd);
      consoleLog.mockRestore();
    }
  });
});
