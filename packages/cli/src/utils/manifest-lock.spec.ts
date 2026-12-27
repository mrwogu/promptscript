import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { withManifestLock } from './manifest-lock.js';

describe('withManifestLock', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'promptscript-manifest-lock-'));
    vi.stubEnv('TMPDIR', root);
    vi.stubEnv('TEMP', root);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  it('runs the changes of one directory one after the other', async () => {
    let running = 0;
    const seen: number[] = [];
    const change = async (): Promise<void> => {
      running++;
      seen.push(running);
      await delay(5);
      running--;
    };

    await Promise.all([1, 2, 3, 4].map(() => withManifestLock(root, change)));

    expect(seen).toEqual([1, 1, 1, 1]);
    expect(await readdir(root)).toEqual([]);
  });

  it('gives the lock back after an error', async () => {
    const failed = withManifestLock(root, () => Promise.reject(new Error('broken')));
    await expect(failed).rejects.toThrow('broken');

    expect(await readdir(root)).toEqual([]);
  });

  it('goes on without the lock when another run keeps it for too long', async () => {
    await withManifestLock(root, async () => {
      expect(await withManifestLock(root, () => Promise.resolve('done'), 30)).toBe('done');
      // It must not remove the lock of the other run
      expect(await readdir(root)).toHaveLength(1);
    });
  });

  it('goes on without the lock when none can be made', async () => {
    vi.stubEnv('TMPDIR', join(root, 'missing'));
    vi.stubEnv('TEMP', join(root, 'missing'));

    expect(await withManifestLock(join(root, 'new'), () => Promise.resolve('done'))).toBe('done');
  });
});
