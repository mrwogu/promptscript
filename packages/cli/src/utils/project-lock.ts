import { randomUUID } from 'node:crypto';
import { open, readFile, rm, stat, type FileHandle } from 'node:fs/promises';

/** A lock older than this is stale even when its process id still looks alive. */
const PROJECT_LOCK_STALE_MS = 30 * 60 * 1000;

/** Thrown when another process holds the lock and it is not stale. */
export class ProjectLockBusyError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause instanceof Error ? { cause } : undefined);
    this.name = 'ProjectLockBusyError';
  }
}

/** A held project lock. Call `release()` in a `finally` block. */
export interface ProjectLock {
  readonly path: string;
  release(): Promise<void>;
}

interface LockMetadata {
  acquiredAt: number;
  pid: number;
  token: string;
}

function getErrorCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return getErrorCode(error) === 'EPERM';
  }
}

function isLockMetadata(value: unknown): value is LockMetadata {
  return (
    typeof value === 'object' &&
    value !== null &&
    'acquiredAt' in value &&
    typeof value.acquiredAt === 'number' &&
    'pid' in value &&
    typeof value.pid === 'number' &&
    'token' in value &&
    typeof value.token === 'string'
  );
}

function parseLockMetadata(text: string): LockMetadata | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    return isLockMetadata(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

async function readLockMetadata(lockPath: string): Promise<LockMetadata | undefined> {
  try {
    return parseLockMetadata(await readFile(lockPath, 'utf-8'));
  } catch {
    return undefined;
  }
}

/** The lock vanished between the failed open and the stale check: just try again. */
const LOCK_GONE = Symbol('lock-gone');

function isExpired(acquiredAt: number): boolean {
  const age = Date.now() - acquiredAt;
  // A clock can step back a little (NTP, wake, VM resume) under a live lock; only a time
  // far in the future is a broken or hand-made lock.
  return age < -PROJECT_LOCK_STALE_MS || age > PROJECT_LOCK_STALE_MS;
}

/**
 * The token of a stale lock, `''` for a stale lock without metadata, or undefined when
 * the lock is live.
 */
async function staleLockToken(lockPath: string): Promise<string | typeof LOCK_GONE | undefined> {
  let metadata: LockMetadata | undefined;
  try {
    metadata = parseLockMetadata(await readFile(lockPath, 'utf-8'));
  } catch (error) {
    // Released between the failed open and this read, or taken again: treat it as held.
    if (getErrorCode(error) === 'ENOENT') return undefined;
  }
  if (metadata && Number.isInteger(metadata.pid) && metadata.pid > 0) {
    // A recycled PID can look alive forever, so age still expires the lock.
    const stale =
      !isProcessAlive(metadata.pid) ||
      (Number.isFinite(metadata.acquiredAt) && isExpired(metadata.acquiredAt));
    return stale ? metadata.token : undefined;
  }
  try {
    return isExpired((await stat(lockPath)).mtimeMs) ? '' : undefined;
  } catch (error) {
    return getErrorCode(error) === 'ENOENT' ? LOCK_GONE : undefined;
  }
}

/**
 * Whether the lock file is still the stale lock. A fresh lock taken in between has
 * another token, or no metadata yet if its holder has not written it; both are not ours.
 */
async function isStaleLock(path: string, staleToken: string): Promise<boolean> {
  const metadata = await readLockMetadata(path);
  if (metadata !== undefined) return metadata.token === staleToken;
  if (staleToken !== '') return false;
  try {
    return isExpired((await stat(path)).mtimeMs);
  } catch {
    return false;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    return getErrorCode(error) !== 'ENOENT';
  }
}

/** Remove a lock file only while it still holds `token`. Errors leave it to expire as stale. */
async function removeIfOwned(path: string, token: string): Promise<void> {
  const current = await readLockMetadata(path);
  if (current?.token !== token) return;
  await rm(path, { force: true }).catch(() => {
    // Best-effort cleanup allows stale-lock recovery on the next invocation.
  });
}

/** The right to remove a stale lock. */
interface BreakGuard {
  /** False once another process has replaced the break file. */
  isHeld(): Promise<boolean>;
  release(): Promise<void>;
}

/** Create a break file and return its token, or undefined when one exists already. */
async function createBreakGuard(guardPath: string): Promise<string | undefined> {
  let file: FileHandle;
  try {
    file = await open(guardPath, 'wx', 0o600);
  } catch (error) {
    if (getErrorCode(error) === 'EEXIST') return undefined;
    throw error;
  }
  const { token } = await writeLockMetadata(file, guardPath);
  // An open handle would block the later delete on Windows.
  await file.close().catch(() => {
    // Best-effort close must not keep the break file from being removed.
  });
  return token;
}

/**
 * Take the right to remove a stale lock. A break file that is itself stale is removed and
 * taken once more.
 */
async function openBreakGuard(guardPath: string): Promise<BreakGuard> {
  let token = await createBreakGuard(guardPath);
  if (token === undefined) {
    const staleToken = await staleLockToken(guardPath);
    if (staleToken === undefined) throw new ProjectLockBusyError('lock-taken');
    if (staleToken !== LOCK_GONE && (await isStaleLock(guardPath, staleToken))) {
      await rm(guardPath, { force: true });
    }
    token = await createBreakGuard(guardPath);
    if (token === undefined) throw new ProjectLockBusyError('lock-taken');
  }
  const owned = token;
  return {
    isHeld: async () => (await readLockMetadata(guardPath))?.token === owned,
    release: () => removeIfOwned(guardPath, owned),
  };
}

/**
 * Delete a stale lock. Only the holder of `<lock>.break` looks at the old lock and removes
 * it, and only while it is still the stale one, so a fresh lock is never moved or replaced.
 *
 * Two processes that recover the break file of a crashed breaker can both get past it, so
 * the break file is read again right before the delete. Plain files cannot close two cases:
 * a break file replaced between that read and the delete, and an owner older than 30
 * minutes that is still alive and releases exactly during the break.
 */
async function breakStaleLock(lockPath: string, staleToken: string): Promise<void> {
  const guard = await openBreakGuard(`${lockPath}.break`);
  try {
    // Released meanwhile: the caller just tries again.
    if (!(await exists(lockPath))) return;
    if (!(await isStaleLock(lockPath, staleToken)) || !(await guard.isHeld())) {
      throw new ProjectLockBusyError('lock-taken');
    }
    await rm(lockPath, { force: true });
  } finally {
    await guard.release();
  }
}

/**
 * Create the lock file. Returns undefined after breaking a stale lock, so the caller
 * tries once more.
 */
async function openLock(lockPath: string, busyMessage: string): Promise<FileHandle | undefined> {
  try {
    return await open(lockPath, 'wx', 0o600);
  } catch (error) {
    if (getErrorCode(error) !== 'EEXIST') {
      throw error;
    }
    const staleToken = await staleLockToken(lockPath);
    if (staleToken === undefined) {
      throw new ProjectLockBusyError(busyMessage, error);
    }
    if (staleToken === LOCK_GONE) return undefined;
    try {
      await breakStaleLock(lockPath, staleToken);
    } catch (breakError) {
      throw breakError instanceof ProjectLockBusyError
        ? new ProjectLockBusyError(busyMessage, error)
        : breakError;
    }
    return undefined;
  }
}

/** Write the metadata into a fresh lock file; on failure the file is removed again. */
async function writeLockMetadata(file: FileHandle, lockPath: string): Promise<LockMetadata> {
  const metadata: LockMetadata = { acquiredAt: Date.now(), pid: process.pid, token: randomUUID() };
  try {
    await file.writeFile(JSON.stringify(metadata), 'utf-8');
  } catch (error) {
    await file.close().catch(() => {
      // Best-effort close must not hide the write error.
    });
    await rm(lockPath, { force: true }).catch(() => {
      // Best-effort cleanup must not hide the write error.
    });
    throw error;
  }
  return metadata;
}

/**
 * Take an exclusive lock file for a project-wide transaction.
 *
 * The file is created with `wx`, so two processes never both own it. A lock left by a
 * process that is gone, or older than 30 minutes, is broken. When the lock is held,
 * a {@link ProjectLockBusyError} with `busyMessage` is thrown.
 */
export async function acquireProjectLock(
  lockPath: string,
  busyMessage: string
): Promise<ProjectLock> {
  const file = (await openLock(lockPath, busyMessage)) ?? (await openLock(lockPath, busyMessage));
  if (file === undefined) {
    // Both attempts found a lock again right after breaking a stale one.
    throw new ProjectLockBusyError(busyMessage);
  }
  const { token } = await writeLockMetadata(file, lockPath);
  return {
    path: lockPath,
    async release(): Promise<void> {
      await file.close().catch(() => {
        // Best-effort close must not leave the project lock behind.
      });
      await removeIfOwned(lockPath, token);
    },
  };
}
