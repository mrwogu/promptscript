import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileNotFoundError } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileSystemRegistry } from '../registry.js';
import { createVendorRegistry } from '../vendor-registry.js';

describe.each([
  ['FileSystemRegistry', createFileSystemRegistry],
  ['VendorRegistry', createVendorRegistry],
])('a path of %s', (_name, create) => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-registry-exists-'));
    await writeFile(join(root, 'a.prs'), 'text');
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it.each(['b.prs', 'b/c.prs', 'a.prs/c.prs'])('is missing: %s', async (path) => {
    const registry = create(root);

    expect(await registry.exists(path)).toBe(false);
    expect(await registry.list(path)).toEqual([]);
    await expect(registry.fetch(path)).rejects.toThrow(FileNotFoundError);
  });

  // A loop of links fails for every user, unlike a missing permission
  it.skipIf(process.platform === 'win32')('is not missing when it cannot be read', async () => {
    await symlink('loop.prs', join(root, 'loop.prs'));
    const registry = create(root);

    await expect(registry.exists('loop.prs')).rejects.toThrow('ELOOP');
    await expect(registry.list('loop.prs')).rejects.toThrow('ELOOP');
    await expect(registry.fetch('loop.prs')).rejects.toThrow('ELOOP');
  });
});
