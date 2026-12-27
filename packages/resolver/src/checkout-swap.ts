import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const NEW_PREFIX = '.prs-new-';
const OLD_PREFIX = '.prs-old-';
export const LOCK_PREFIX = '.prs-lock-';
/** Only a run which was stopped leaves a folder behind for this long. */
const LEFTOVER_AGE_MS = 24 * 60 * 60 * 1000;
/** On Windows a folder cannot be renamed while a program has a file of it open. */
const SWAP_DELAYS_MS = [50, 100, 200, 300, 400];
const CHECK_ATTEMPTS = 10;
const CHECK_DELAY_MS = 200;
const READ_ATTEMPTS = 3;

/** Another program has files of a folder open, so the folder cannot be replaced. */
export class FolderInUseError extends Error {
  constructor(folder: string, cause: unknown) {
    super(
      `The cached repository cannot be replaced, because another program uses it: ${folder}. ` +
        'The old copy stays. Close that program and try again.',
      { cause }
    );
    this.name = 'FolderInUseError';
  }
}

/** Part of the names of all files next to a folder which belong to it. */
export function folderKey(folder: string): string {
  return createHash('sha256').update(basename(folder)).digest('hex').slice(0, 8);
}

/**
 * Tells the folder from another one with the same path; `undefined` when there is none.
 *
 * @internal
 */
export async function folderIdentity(path: string): Promise<string | undefined> {
  try {
    const { ino, birthtimeNs } = await stat(path, { bigint: true });
    return `${ino}:${birthtimeNs}`;
  } catch {
    return undefined;
  }
}

/** Remove what stopped runs left behind. The caller has the lock of `target`. */
async function removeLeftovers(target: string): Promise<void> {
  const parent = dirname(target);
  // No other run builds a folder for `target` now
  const own = [newPrefix(target)];
  // Without a folder at `target`, the old one is the only copy
  if (await folderIdentity(target)) own.push(oldPrefix(target));
  for (const name of await readdir(parent)) {
    if (![NEW_PREFIX, OLD_PREFIX, LOCK_PREFIX].some((prefix) => name.startsWith(prefix))) continue;
    const path = join(parent, name);
    try {
      if (
        own.some((prefix) => name.startsWith(prefix)) ||
        Date.now() - (await stat(path)).ctimeMs > LEFTOVER_AGE_MS
      ) {
        await rm(path, { recursive: true, force: true });
      }
    } catch {
      // Another run removed it, or it is in use. It does not disturb this run.
    }
  }
}

/** Whether another run put a usable folder at `target`. That run can still add files to it. */
async function isReplacedByOther(
  target: string,
  before: string | undefined,
  isUsable: (folder: string) => Promise<boolean>
): Promise<boolean> {
  for (let check = 1; ; check++) {
    if (await isUsable(target)) return true;
    const current = await folderIdentity(target);
    if (check === CHECK_ATTEMPTS || !current || current === before) return false;
    await delay(CHECK_DELAY_MS);
  }
}

function unsettledError(folder: string, last: PromiseSettledResult<unknown>): Error {
  return new Error(
    `The cached repository is missing, or other commands replace it: ${folder}. Try again.`,
    last.status === 'rejected' ? { cause: last.reason } : undefined
  );
}

/**
 * Read from a folder which another run can replace at any time. During the swap there is no
 * folder, and after it the replaced one is deleted. So an answer, also an error, counts only
 * when the same folder was there before and after the read. Else the folder is located again.
 *
 * @param locate - Makes sure that the folder is there, and returns its path
 * @param read - Reads from the folder
 * @param mustSettle - Fail when the folder is missing or replaced at the last try too, for an
 *   answer or an error which is wrong for another folder. Else the last one counts.
 */
export async function readReplaceable<T>(
  locate: () => Promise<string>,
  read: (folder: string) => Promise<T>,
  mustSettle = false
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const folder = await locate();
    const before = await folderIdentity(folder);
    const [last] = await Promise.allSettled([Promise.resolve(folder).then(read)]);
    const isSettled = before !== undefined && (await folderIdentity(folder)) === before;
    const isLast = attempt === READ_ATTEMPTS;
    if (isSettled || (isLast && !mustSettle)) {
      if (last.status === 'rejected') throw last.reason;
      return last.value;
    }
    if (isLast) throw unsettledError(folder, last);
  }
}

/** Put `source` at `target`. A folder which is there comes back when that fails. */
async function swap(source: string, target: string, old: string): Promise<void> {
  const hasOld = (await folderIdentity(target)) !== undefined;
  if (hasOld) await rename(target, old);
  try {
    await rename(source, target);
  } catch (error) {
    // Fails when another run has filled the place, and its folder stays then
    if (hasOld) await rename(old, target).catch(() => undefined);
    throw error;
  }
}

/** The start of the name of a replaced folder. It tells which folder that was. */
const oldPrefix = (target: string): string => `${OLD_PREFIX}${folderKey(target)}-`;

/** The start of the name of a new folder until it is complete. */
const newPrefix = (target: string): string => `${NEW_PREFIX}${folderKey(target)}-`;

function isInUse(error: unknown): boolean {
  return ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '');
}

/** Run something which Windows refuses while another program has the file or folder open. */
export async function retryInUse<T>(run: () => Promise<T>): Promise<T> {
  for (const pause of SWAP_DELAYS_MS) {
    try {
      return await run();
    } catch (error) {
      if (!isInUse(error)) throw error;
      await delay(pause);
    }
  }
  return run();
}

/**
 * Remove a folder which is not needed any more. On Windows that fails while a program has a file
 * of it open. This changes nothing about the result, and the next change removes the folder.
 */
async function discard(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true }).catch(() => undefined);
}

/** Move a replaced folder back when there is none at `target`. */
async function takeBack(old: string, target: string): Promise<void> {
  if (await folderIdentity(target)) return;
  // Fails when there is no old folder, or when it or `target` is in use
  await rename(old, target).catch(() => undefined);
}

/** The error after the last try to replace a folder. */
function lastSwapError(target: string, error: unknown): unknown {
  return isInUse(error) ? new FolderInUseError(target, error) : error;
}

/**
 * Take back the folder which a stopped {@link replaceFolder} had moved away.
 *
 * @param target - The folder; nothing is done when it is there
 * @param isUsable - Whether a folder can be used at `target`
 * @returns Whether `target` was restored
 */
export async function restoreFolder(
  target: string,
  isUsable: (folder: string) => Promise<boolean>
): Promise<boolean> {
  if (await folderIdentity(target)) return false;
  const parent = dirname(target);
  const names = await readdir(parent).catch(() => []);
  for (const name of names.filter((candidate) => candidate.startsWith(oldPrefix(target)))) {
    const old = join(parent, name);
    if (!(await isUsable(old))) continue;
    try {
      await rename(old, target);
      return true;
    } catch {
      // The run which moved it goes on, or another one took it back
    }
  }
  return false;
}

/**
 * Build a folder next to `target` and put it there when it is complete. Until then, and when
 * `build` fails, the folder at `target` stays. When another run was faster and its folder is
 * usable, that one stays and the own one is dropped. Call it with the lock of `target`, see
 * `withCheckoutLock`; only runs of an older version do not take it.
 *
 * @param target - The folder to create or replace
 * @param build - Fills the folder it gets
 * @param isUsable - Whether a folder can be used at `target` instead of a new one
 */
export async function replaceFolder(
  target: string,
  build: (folder: string) => Promise<void>,
  isUsable: (folder: string) => Promise<boolean>
): Promise<void> {
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  if (await restoreFolder(target, isUsable)) return;
  await removeLeftovers(target);
  const id = randomBytes(4).toString('hex');
  const source = join(parent, `${newPrefix(target)}${id}`);
  const old = join(parent, `${oldPrefix(target)}${id}`);
  const before = await folderIdentity(target);
  let isPublished = false;
  try {
    await build(source);
    for (let attempt = 0; ; attempt++) {
      if (await isReplacedByOther(target, before, isUsable)) return;
      try {
        await swap(source, target, old);
        isPublished = true;
        return;
      } catch (error) {
        const pause = SWAP_DELAYS_MS[attempt];
        if (pause === undefined) throw lastSwapError(target, error);
        if (!(await folderIdentity(source))) throw error;
        await delay(pause);
      } finally {
        // Without a folder at `target`, the old one is the only copy. The next attempt, or
        // the next run, needs it.
        // After the publish, another run can have moved the new one away for its own swap
        if (isPublished || (await folderIdentity(target))) await discard(old);
      }
    }
  } finally {
    if (!isPublished) await takeBack(old, target);
    await discard(source);
  }
}
