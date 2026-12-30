import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileNotFoundError, ResolveError } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileLoader } from '../loader.js';
import { createFileSystemRegistry } from '../registry.js';
import { LinkRefusedError } from '../repository-files.js';

describe.skipIf(process.platform === 'win32')('paths of a registry folder', () => {
  let folder: string;
  let root: string;
  let project: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'prs-missing-paths-'));
    root = join(folder, 'registry');
    project = join(folder, 'project');
    for (const path of [join(root, '.git'), project]) await mkdir(path, { recursive: true });
    await writeFile(join(folder, 'outside.prs'), 'secret');
    await writeFile(join(root, '.git', 'config'), 'secret');
    await writeFile(join(root, 'a.prs'), 'text');
    await writeFile(join(project, 'a.prs'), 'text');
    await symlink('../outside.prs', join(root, 'outside.prs'));
    await symlink('gone.prs', join(root, 'no-target.prs'));
    await symlink('a.prs/c.prs', join(root, 'below-a-file.prs'));
    await symlink('loop.prs', join(root, 'loop.prs'));
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  const loader = (): FileLoader =>
    new FileLoader({ registryPath: root, localPath: project, projectRoot: project });

  it.each(['outside.prs', 'no-target.prs', 'below-a-file.prs', '.git/config'])(
    'refuses %s',
    async (path) => {
      const registry = createFileSystemRegistry(root, project);

      await expect(registry.fetch(path)).rejects.toThrow(LinkRefusedError);
      await expect(registry.list(path)).resolves.toEqual([]);
      await expect(loader().load(join(root, path))).rejects.toThrow('Path traversal detected');
    }
  );

  it('reports a path below a file as missing', async () => {
    await expect(loader().load(join(root, 'a.prs/c.prs'))).rejects.toThrow(FileNotFoundError);
    await expect(loader().load(join(project, 'a.prs/c.prs'))).rejects.toThrow(FileNotFoundError);
  });

  // The root user may open every folder
  it.skipIf(process.getuid?.() === 0)('keeps the reason for a folder without access', async () => {
    const closed = join(root, 'closed');
    await mkdir(closed);
    await writeFile(join(closed, 'a.prs'), 'text');
    await chmod(closed, 0o000);

    await expect(loader().load(join(closed, 'a.prs'))).rejects.toThrow('EACCES');

    await chmod(closed, 0o700);
  });

  it.each(['loop.prs', 'loop.prs/c.prs'])('does not load %s, a loop of links', async (path) => {
    expect(loader().mayRead(join(root, path))).toBe(false);
    await expect(loader().load(join(root, path))).rejects.toThrow(ResolveError);
  });
});
