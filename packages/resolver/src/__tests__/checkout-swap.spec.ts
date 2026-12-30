import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderKey, replaceFolder, restoreFolder } from '../checkout-swap.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return { ...original, rename: vi.fn(original.rename), rm: vi.fn(original.rm) };
});

const never = (): Promise<boolean> => Promise.resolve(false);

describe('replaceFolder', () => {
  let parent: string;
  let target: string;

  const fill = async (folder: string, content: string): Promise<void> => {
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'file'), content);
  };
  const content = (): Promise<string> => readFile(join(target, 'file'), 'utf-8');

  /** Let the renames with these numbers fail, as for a folder which is in use. */
  const failRenames = async (...numbers: number[]): Promise<void> => {
    const { rename: original } =
      await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let count = 0;
    vi.mocked(rename).mockImplementation(async (from, to) => {
      if (numbers.includes(++count)) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      await original(from, to);
    });
  };

  beforeEach(async () => {
    await failRenames();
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

  it.each([
    ['the old folder', [1, 2]],
    ['the new folder', [2, 5]],
    ['the way back too', [2, 3, 4]],
  ])('tries again when a folder is in use for a moment: %s', async (_name, failing) => {
    await fill(target, 'old');
    await failRenames(...failing);

    await replaceFolder(target, (folder) => fill(folder, 'new'), never);

    expect(await content()).toBe('new');
    expect(await readdir(parent)).toEqual(['v1']);
  });

  it('keeps a folder which stays in use', async () => {
    await fill(target, 'old');
    await failRenames(1, 2, 3, 4, 5, 6);

    const startedAt = Date.now();
    await expect(replaceFolder(target, (folder) => fill(folder, 'new'), never)).rejects.toThrow(
      `because another program uses it: ${target}`
    );

    expect(Date.now() - startedAt).toBeGreaterThan(900);
    expect(await content()).toBe('old');
    expect(await readdir(parent)).toEqual(['v1']);
  });

  it('is done when the replaced folder cannot be removed', async () => {
    await fill(target, 'old');
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error('EBUSY'), { code: 'EBUSY' }));

    await replaceFolder(target, (folder) => fill(folder, 'new'), never);

    expect(await content()).toBe('new');
    expect(await readdir(parent)).toEqual([expect.stringMatching(/^\.prs-old-/), 'v1']);

    await replaceFolder(target, (folder) => fill(folder, 'newer'), never);
    expect(await readdir(parent)).toEqual(['v1']);
  });

  it('gives the error of the build when the new folder cannot be removed', async () => {
    vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error('EBUSY'), { code: 'EBUSY' }));

    await expect(
      replaceFolder(target, () => Promise.reject(new Error('timed out')), never)
    ).rejects.toThrow('timed out');
  });

  it('does not put the old folder back over a run which moved the new one away', async () => {
    await fill(target, 'old');
    const { rename: original } =
      await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(rename).mockImplementation(async (from, to) => {
      await original(from, to);
      // Another run starts its swap right after this one published
      if (to === target) await original(target, join(parent, 'theirs'));
    });

    await replaceFolder(target, (folder) => fill(folder, 'new'), never);

    expect(await readdir(parent)).toEqual(['theirs']);
  });

  describe('after a run which was stopped between the renames', () => {
    const usable = (): Promise<boolean> => Promise.resolve(true);

    beforeEach(async () => {
      await fill(target, 'old');
      // From the second rename on, nothing works
      await failRenames(...Array.from({ length: 20 }, (_, index) => index + 2));
      await expect(replaceFolder(target, (folder) => fill(folder, 'new'), never)).rejects.toThrow();
      await failRenames();
      expect(await readdir(parent)).toEqual([expect.stringMatching(/^\.prs-old-/)]);
    });

    it('takes the old folder back when it is usable', async () => {
      const build = vi.fn();

      await replaceFolder(target, build, usable);

      expect(build).not.toHaveBeenCalled();
      expect(await content()).toBe('old');
      expect(await readdir(parent)).toEqual(['v1']);
    });

    it('builds a new one when it is not', async () => {
      await replaceFolder(target, (folder) => fill(folder, 'newer'), never);

      expect(await content()).toBe('newer');
    });

    it('does not take it for another folder', async () => {
      expect(await restoreFolder(join(parent, 'v2'), usable)).toBe(false);
      expect(await restoreFolder(target, usable)).toBe(true);
      expect(await readdir(parent)).toEqual(['v1']);
    });
  });

  it('removes at once what a stopped run left behind for the same folder', async () => {
    const key = folderKey(target);
    const old = `.prs-old-${key}-1`;
    await fill(join(parent, `.prs-new-${key}-1`), 'left');
    await fill(join(parent, old), 'left');

    await expect(
      replaceFolder(target, () => Promise.reject(new Error('no build')), never)
    ).rejects.toThrow('no build');
    // The only copy
    expect(await readdir(parent)).toEqual([old]);

    await replaceFolder(target, (folder) => fill(folder, 'new'), never);
    await replaceFolder(target, (folder) => fill(folder, 'newer'), never);
    expect(await readdir(parent)).toEqual(['v1']);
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
