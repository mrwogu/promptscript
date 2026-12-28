import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireProjectLock, ProjectLockBusyError, type ProjectLock } from './project-lock.js';

const RETRY_MS = 20;
/** A run holds the lock for much less, so after this time its holder hangs. */
const MAX_WAIT_MS = 10_000;

/** Outside of the project, where it would show up in Git and wake the watch mode. */
async function lockPathOf(outputRoot: string): Promise<string> {
  const root = await realpath(outputRoot).catch(() => resolve(outputRoot));
  const hash = createHash('sha256').update(root).digest('hex').slice(0, 16);
  return join(tmpdir(), `promptscript-manifest-${hash}.lock`);
}

/**
 * Wait for the lock. Without one after all, for example in a temporary folder which
 * cannot be written, the run goes on, as a compile must not fail because of a lock. The
 * manifest is compared again right before it is replaced. Only a change between these two
 * calls can still be lost. The next compile records its unchanged files again.
 */
async function acquire(path: string, maxWait: number): Promise<ProjectLock | undefined> {
  const end = performance.now() + maxWait;
  while (performance.now() < end) {
    try {
      return await acquireProjectLock(path, 'The manifest is locked.');
    } catch (error) {
      if (!(error instanceof ProjectLockBusyError)) return undefined;
      await delay(RETRY_MS);
    }
  }
  return undefined;
}

/**
 * Change the manifest of an output directory, one run at a time. Several configs or
 * builds can compile into it at once, and each one keeps the entries of the others.
 *
 * @param outputRoot - Output directory which holds the manifest
 * @param change - Must read the manifest again, another run can have changed it
 * @param maxWait - How long to wait for another run, in milliseconds
 */
export async function withManifestLock<T>(
  outputRoot: string,
  change: () => Promise<T>,
  maxWait = MAX_WAIT_MS
): Promise<T> {
  const lock = await acquire(await lockPathOf(outputRoot), maxWait);
  try {
    return await change();
  } finally {
    await lock?.release();
  }
}
