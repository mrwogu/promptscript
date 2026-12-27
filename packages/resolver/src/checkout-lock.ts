import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { type FileHandle, mkdir, open, readFile, rm, stat, utimes } from 'node:fs/promises';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { folderKey, LOCK_PREFIX } from './checkout-swap.js';

const RETRY_MS = 100;
/** How often a run shows that it still holds its lock. */
const BEAT_MS = 1000;
/** A process id says nothing about a process in another container, so its beat counts too. */
const MISSED_BEATS_MS = 3 * BEAT_MS;
/** How many timeouts one run can hold a lock. Its Git commands end long before, so it hangs. */
const MAX_TIMEOUTS = 10;
/** Windows refuses a file for a moment while another run deletes it, or a program reads it. */
const MAX_REFUSALS = 10;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

interface LockOwner {
  id: string;
  pid: number;
  host: string;
}

/** Another run holds the lock of a cached repository, and does not come to an end. */
export class CheckoutLockedError extends Error {
  constructor(file: string, owner: LockOwner | undefined) {
    const process = owner ? ` (process ${owner.pid} on ${owner.host})` : '';
    super(
      `Another command${process} has kept the cached repository locked for too long: ${file}. ` +
        'Stop that command, or delete the file when it does not run any more.'
    );
    this.name = 'CheckoutLockedError';
  }
}

/**
 * Another run has taken over a cached repository which this one had locked.
 *
 * @internal
 */
export class CheckoutTakenOverError extends Error {
  constructor(checkout: string, options?: ErrorOptions) {
    super(
      'Another command has taken over the cached repository, because this one was stopped for too ' +
        `long: ${checkout}. Try again.`,
      options
    );
    this.name = 'CheckoutTakenOverError';
  }
}

/** The lock is next to the checkout, because the checkout itself can be replaced. */
function lockFileOf(checkout: string): string {
  return join(dirname(checkout), `${LOCK_PREFIX}${folderKey(checkout)}`);
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

function parseOwner(text: string): LockOwner | undefined {
  try {
    const { id, pid, host } = JSON.parse(text) as Partial<LockOwner>;
    return typeof id === 'string' && typeof pid === 'number' && typeof host === 'string'
      ? { id, pid, host }
      : undefined;
  } catch {
    // The other run has made the file, but not written it yet, or was killed before it could
    return undefined;
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errorCode(error) !== 'ESRCH';
  }
}

type LockState = { kind: 'free' | 'held' } | { kind: 'dead'; state: string };

async function retryRefused<T>(run: () => Promise<T>): Promise<T> {
  for (let refusals = 0; ; refusals++) {
    try {
      return await run();
    } catch (error) {
      const isRefused = ['EPERM', 'EBUSY'].includes(errorCode(error) ?? '');
      if (!isRefused || refusals === MAX_REFUSALS) throw error;
      await delay(RETRY_MS);
    }
  }
}

interface LockContent {
  readonly text: string;
  /** The text with the time of the last beat. */
  readonly state: string;
}

async function readLockOnce(file: string): Promise<LockContent> {
  const text = await readFile(file, 'utf-8');
  const { mtimeNs } = await stat(file, { bigint: true });
  return { text, state: `${mtimeNs} ${text}` };
}

/** The content of a lock file, `undefined` when there is none. */
async function readLock(file: string): Promise<LockContent | undefined> {
  try {
    return await retryRefused(() => readLockOnce(file));
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
}

/** The dead locks which this process has seen, by file, so that it waits for each only once. */
const knownDead = new Map<string, string>();
/** The locks which were held for too long, by file. Another wait needs only one more beat. */
const knownHanging = new Map<string, string>();

/**
 * Watch the lock of another run. A lock counts as dead when it gets no beat, and its process is
 * gone or it stays silent for `timeout`. The second one is for another computer or container,
 * and for a process id which the system has used again.
 */
function watchLock(file: string, timeout: number): () => Promise<LockState> {
  let seen = '';
  let holder = '';
  let heldFor = 0;
  let silence = 0;
  let lastLook = performance.now();
  return async () => {
    const lock = await readLock(file);
    if (!lock) return { kind: 'free' };
    const { text, state: current } = lock;
    const now = performance.now();
    // One look counts for one beat at most, for a computer which was asleep between two looks
    const elapsed = Math.min(now - lastLook, BEAT_MS);
    lastLook = now;
    const hasBeat = seen !== '' && current !== seen;
    silence = current === seen ? silence + elapsed : 0;
    seen = current;
    heldFor = text === holder ? heldFor + elapsed : 0;
    holder = text;

    const owner = parseOwner(text);
    const isGone = owner?.host === hostname() && !isRunning(owner.pid);
    const patience = isGone ? MISSED_BEATS_MS : Math.max(timeout, MISSED_BEATS_MS);
    if (silence < patience && knownDead.get(file) !== current) {
      // Not before a dead lock would be seen
      const isTooLong = heldFor > MAX_TIMEOUTS * timeout + MISSED_BEATS_MS;
      if (isTooLong || (hasBeat && knownHanging.get(file) === text)) {
        knownHanging.set(file, text);
        throw new CheckoutLockedError(file, owner);
      }
      return { kind: 'held' };
    }
    knownDead.set(file, current);
    return { kind: 'dead', state: current };
  };
}

async function createExclusive(file: string, text: string): Promise<boolean> {
  let handle: FileHandle;
  try {
    handle = await retryRefused(() => open(file, 'wx'));
  } catch (error) {
    if (errorCode(error) === 'EEXIST') return false;
    throw error;
  }
  try {
    await handle.writeFile(text);
  } catch (error) {
    await handle.close();
    await rm(file, { force: true });
    throw error;
  }
  await handle.close();
  return true;
}

/**
 * Remove a dead lock. Runs which see it at the same time claim it with a file which is named
 * after its state, and only one can create that. So nobody removes the lock which comes next,
 * also when both are empty.
 */
async function removeDeadLock(file: string, state: string): Promise<void> {
  const claim = `${file}-${createHash('sha256').update(state).digest('hex').slice(0, 8)}`;
  if (await createExclusive(claim, randomUUID())) {
    try {
      // One round of tries for both steps, `readLock` would start its own in each of them
      await retryRefused(async () => {
        if ((await readLockOnce(file)).state === state) await rm(file);
      });
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error;
    } finally {
      await retryRefused(() => rm(claim, { force: true }));
    }
    return;
  }
  // A claim takes a moment only. When it stays, its run was killed, and it is a dead lock too.
  const before = await readLock(claim);
  if (!before) return;
  for (let waited = 0; waited < MISSED_BEATS_MS; waited += RETRY_MS) {
    await delay(RETRY_MS);
    if ((await readLock(claim))?.state !== before.state) return;
  }
  await removeDeadLock(claim, before.state);
}

/** The locks of this process, by file. */
const held = new Map<string, string>();

/** Whether another run has removed or replaced a lock of this process. */
function isLost(file: string): boolean {
  try {
    return readFileSync(file, 'utf-8') !== held.get(file);
  } catch (error) {
    return errorCode(error) === 'ENOENT';
  }
}

/**
 * Whether another run has taken over a checkout which this process has locked. It does when this
 * process was stopped for longer than the timeout.
 */
export function hasLostCheckout(checkout: string): boolean {
  return isLost(lockFileOf(checkout));
}

/** Call it before a new copy takes the place of the checkout. */
export function assertCheckoutLock(checkout: string): void {
  if (hasLostCheckout(checkout)) throw new CheckoutTakenOverError(checkout);
}

/** Remove the lock file, but not one which cannot be read or is of a run which took it over. */
function release(file: string): void {
  const text = held.get(file);
  held.delete(file);
  if (held.size === 0) stopListening();
  try {
    if (readFileSync(file, 'utf-8') === text) rmSync(file);
  } catch {
    // Someone deleted it, or it cannot be read
  }
}

function releaseAll(): void {
  for (const file of held.keys()) release(file);
}

/** Without another handler the signal ends the process, as it does without this one. */
function onSignal(signal: NodeJS.Signals): void {
  releaseAll();
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
}

function startListening(): void {
  for (const signal of SIGNALS) process.on(signal, onSignal);
  process.on('exit', releaseAll);
}

function stopListening(): void {
  for (const signal of SIGNALS) process.removeListener(signal, onSignal);
  process.removeListener('exit', releaseAll);
}

/**
 * Wait while another run changes a checkout, whose files can be half written until then. A dead
 * lock stays, the next change removes it.
 *
 * @param checkout - Folder of the checkout
 * @param timeout - How long another run can be silent, in milliseconds
 * @throws CheckoutLockedError when another run holds the lock for more than ten timeouts
 * @internal
 */
export async function waitForCheckout(checkout: string, timeout: number): Promise<void> {
  const look = watchLock(lockFileOf(checkout), timeout);
  while ((await look()).kind === 'held') await delay(RETRY_MS);
}

/**
 * Change a checkout which other runs use too, one run at a time.
 *
 * @param checkout - Folder of the checkout, which does not have to exist
 * @param timeout - How long another run can be silent, in milliseconds
 * @param change - Must not lock the same checkout again
 * @throws CheckoutLockedError when another run holds the lock for more than ten timeouts
 * @throws CheckoutTakenOverError when the change fails after another run has taken over the lock
 */
export async function withCheckoutLock<T>(
  checkout: string,
  timeout: number,
  change: () => Promise<T>
): Promise<T> {
  const file = lockFileOf(checkout);
  const owner: LockOwner = { id: randomUUID(), pid: process.pid, host: hostname() };
  const text = JSON.stringify(owner);
  await mkdir(dirname(file), { recursive: true });
  const look = watchLock(file, timeout);
  while (!(await createExclusive(file, text))) {
    const state = await look();
    if (state.kind === 'dead') await removeDeadLock(file, state.state);
    if (state.kind !== 'free') await delay(RETRY_MS);
  }

  if (held.size === 0) startListening();
  held.set(file, text);
  const beat = setInterval(() => {
    const now = new Date();
    utimes(file, now, now).catch(() => undefined);
  }, BEAT_MS);
  // It must not keep the process alive
  beat.unref();
  try {
    return await change();
  } catch (error) {
    if (error instanceof CheckoutTakenOverError) throw error;
    // The other run removes files which this change uses, so its error can be any. After a signal
    // this run has removed the lock itself.
    if (held.has(file) && isLost(file))
      throw new CheckoutTakenOverError(checkout, { cause: error });
    throw error;
  } finally {
    clearInterval(beat);
    release(file);
  }
}
