import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { replaceFolder } from '../checkout-swap.js';

const never = (): Promise<boolean> => Promise.resolve(false);

describe('replaceFolder', () => {
  let parent: string;
  let target: string;

  const fill = async (folder: string, content: string): Promise<void> => {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'file'), content);
  };
  const content = (): Promise<string> => readFile(join(target, 'file'), 'utf-8');

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'prs-swap-'));
    target = join(parent, 'v1');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(parent, { recursive: true, force: true });
  });

  it('creates a missing folder with its parents', async () => {
    target = join(parent, 'a/b/v1');

    await replaceFolder(target, (folder) => fill(folder, 'new'), never);

    expect(await content()).toBe('new');
    expect(await readdir(join(parent, 'a/b'))).toEqual(['v1']);
  });

  it('replaces a folder only after the new one is complete', async () => {
    await fill(target, 'old');
    let duringBuild = '';

    await replaceFolder(
      target,
      async (folder) => {
        await fill(folder, 'new');
        duringBuild = await content();
      },
      never
    );

    expect(duringBuild).toBe('old');
    expect(await content()).toBe('new');
    expect(await readdir(parent)).toEqual(['v1']);
  });

  it('keeps the folder when the build fails', async () => {
    await fill(target, 'old');

    const replaced = replaceFolder(
      target,
      async (folder) => {
        await fill(folder, 'half');
        throw new Error('offline');
      },
      never
    );

    await expect(replaced).rejects.toThrow('offline');
    expect(await content()).toBe('old');
    expect(await readdir(parent)).toEqual(['v1']);
  });

  it('keeps the folder when the new one cannot be put there', async () => {
    await fill(target, 'old');

    await expect(replaceFolder(target, () => Promise.resolve(), never)).rejects.toThrow('ENOENT');

    expect(await content()).toBe('old');
    expect(await readdir(parent)).toEqual(['v1']);
  });

  it.each([false, true])('uses the folder of a faster run (old folder: %s)', async (hasOld) => {
    if (hasOld) await fill(target, 'old');

    await replaceFolder(
      target,
      async (folder) => {
        await fill(folder, 'slower');
        await rm(target, { recursive: true, force: true });
        await fill(target, 'faster');
      },
      async () => (await content()) === 'faster'
    );

    expect(await content()).toBe('faster');
    expect(await readdir(parent)).toEqual(['v1']);
  });

  it('waits for a faster run which still adds files', async () => {
    let checks = 0;

    await replaceFolder(
      target,
      async (folder) => {
        await fill(folder, 'slower');
        await fill(target, 'faster');
      },
      () => Promise.resolve(++checks === 3)
    );

    expect(await content()).toBe('faster');
  });

  it('removes what a stopped run left behind a day ago', async () => {
    await fill(join(parent, '.prs-new-1'), 'left');
    await fill(join(parent, '.prs-old-1'), 'left');
    await fill(join(parent, 'other'), 'stays');

    await replaceFolder(target, (folder) => fill(folder, 'new'), never);
    expect(await readdir(parent)).toHaveLength(4);

    const later = Date.now() + 25 * 60 * 60 * 1000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await replaceFolder(target, (folder) => fill(folder, 'new'), never);

    expect(new Set(await readdir(parent))).toEqual(new Set(['other', 'v1']));
  });
});
