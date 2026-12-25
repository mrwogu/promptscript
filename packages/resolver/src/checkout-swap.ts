import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const NEW_PREFIX = '.prs-new-';
const OLD_PREFIX = '.prs-old-';
/** Only a run which was stopped leaves a folder behind for this long. */
const LEFTOVER_AGE_MS = 24 * 60 * 60 * 1000;
const SWAP_ATTEMPTS = 3;
const CHECK_ATTEMPTS = 10;
const CHECK_DELAY_MS = 200;

/** Tells the folder from another one with the same path; `undefined` when there is none. */
async function folderIdentity(path: string): Promise<string | undefined> {
  try {
    const { ino, birthtimeNs } = await stat(path, { bigint: true });
    return `${ino}:${birthtimeNs}`;
  } catch {
    return undefined;
  }
}

async function removeLeftovers(parent: string): Promise<void> {
  for (const name of await readdir(parent)) {
    if (!name.startsWith(NEW_PREFIX) && !name.startsWith(OLD_PREFIX)) continue;
    const path = join(parent, name);
    try {
      if (Date.now() - (await stat(path)).ctimeMs > LEFTOVER_AGE_MS) {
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
  isUsable: () => Promise<boolean>
): Promise<boolean> {
  for (let check = 1; ; check++) {
    if (await isUsable()) return true;
    if (check === CHECK_ATTEMPTS || (await folderIdentity(target)) === before) return false;
    await delay(CHECK_DELAY_MS);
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

/**
 * Build a folder next to `target` and put it there when it is complete. Until then, and when
 * `build` fails, the folder at `target` stays. When another run was faster and its folder is
 * usable, that one stays and the own one is dropped.
 *
 * @param target - The folder to create or replace
 * @param build - Fills the folder it gets
 * @param isUsable - Whether the folder which is at `target` now can be used
 */
export async function replaceFolder(
  target: string,
  build: (folder: string) => Promise<void>,
  isUsable: () => Promise<boolean>
): Promise<void> {
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  await removeLeftovers(parent);
  const id = randomBytes(4).toString('hex');
  const source = join(parent, `${NEW_PREFIX}${id}`);
  const old = join(parent, `${OLD_PREFIX}${id}`);
  const before = await folderIdentity(target);
  try {
    await build(source);
    for (let attempt = 1; ; attempt++) {
      if (await isReplacedByOther(target, before, isUsable)) return;
      try {
        await swap(source, target, old);
        return;
      } catch (error) {
        if (attempt === SWAP_ATTEMPTS) throw error;
      } finally {
        // Without a folder at `target`, the old one is the only copy
        if (await folderIdentity(target)) await rm(old, { recursive: true, force: true });
      }
    }
  } finally {
    await rm(source, { recursive: true, force: true });
  }
}
