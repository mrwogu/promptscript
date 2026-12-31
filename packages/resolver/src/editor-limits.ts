/**
 * Limits for the work of an editor resolver. An editor reads a project without a command of the
 * user, so a project may not keep it busy. `prs` has no such limits.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { ResolveError } from '@promptscript/core';

/** The limits for one call of an editor resolver. */
export const EDITOR_LIMITS = {
  /** How often a file is resolved. A file which is used in two places counts two times. */
  files: 500,
  /** How deep imports go. The history of each value is copied once for each level. */
  depth: 50,
  /** The time of one call. It is looked at between two files, so one file can still take longer. */
  milliseconds: 10_000,
  /** The size of one file, in bytes */
  fileBytes: 1024 * 1024,
  /** The size of all files which are read, in bytes */
  totalBytes: 20 * 1024 * 1024,
} as const;

/** What one call has done so far. */
interface EditorWork {
  readonly end: number;
  files: number;
  bytes: number;
  /** Why the call has to stop. The steps on the way can catch the error, so it is kept */
  stopped?: ResolveError;
}

const currentWork = new AsyncLocalStorage<EditorWork>();

/** Whether this code runs for an editor resolver. */
export function isEditorWork(): boolean {
  return currentWork.getStore() !== undefined;
}

/**
 * Run a call of an editor resolver with the limits.
 *
 * @throws ResolveError when the call reached a limit, also when a step has caught the error
 */
export async function runWithEditorLimits<T>(run: () => Promise<T>): Promise<T> {
  const work: EditorWork = {
    end: performance.now() + EDITOR_LIMITS.milliseconds,
    files: 0,
    bytes: 0,
  };
  return currentWork.run(work, async () => {
    try {
      return await run();
    } finally {
      // The result of a stopped call is not complete
      if (work.stopped) throwError(work.stopped);
    }
  });
}

function throwError(error: Error): never {
  throw error;
}

function stop(work: EditorWork, reason: string): never {
  work.stopped ??= new ResolveError(`Too much work for an editor: ${reason}.`);
  throw work.stopped;
}

/** Stop a call which takes too long. Does nothing for `prs`. */
export function checkEditorTime(): void {
  const work = currentWork.getStore();
  if (!work) return;
  if (work.stopped) throw work.stopped;
  if (performance.now() > work.end) stop(work, `more than ${EDITOR_LIMITS.milliseconds} ms`);
}

/**
 * Count a file which is resolved. Does nothing for `prs`.
 *
 * @param depth - How many files wait for this one
 */
export function countResolvedFile(depth: number): void {
  const work = currentWork.getStore();
  if (!work) return;
  checkEditorTime();
  work.files++;
  if (depth >= EDITOR_LIMITS.depth) {
    stop(work, `imports which are more than ${EDITOR_LIMITS.depth} files deep`);
  }
  if (work.files > EDITOR_LIMITS.files) {
    stop(work, `more than ${EDITOR_LIMITS.files} files to resolve, counted for each use`);
  }
}

/**
 * Read a file of a project or of a registry copy. For an editor it has to be a regular file which
 * is not too large. A link is followed, so check before where it leads.
 */
export async function readSourceBytes(path: string): Promise<Buffer> {
  const work = currentWork.getStore();
  if (!work) return readFile(path);
  if (work.stopped) throw work.stopped;
  // Without O_NONBLOCK a pipe waits for its other end
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new ResolveError(`Not a regular file: ${path}`);
    if (stat.size > EDITOR_LIMITS.fileBytes) {
      throw new ResolveError(
        `File is too large for an editor: ${path} has ${stat.size} bytes, ` +
          `the limit is ${EDITOR_LIMITS.fileBytes}.`
      );
    }
    // Not more than the size above, also when the file grows
    const content = Buffer.alloc(stat.size);
    const { bytesRead } = await handle.read(content, 0, content.length, 0);
    work.bytes += bytesRead;
    if (work.bytes > EDITOR_LIMITS.totalBytes) {
      stop(work, `more than ${EDITOR_LIMITS.totalBytes} bytes to read`);
    }
    return content.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Read the text of a file with `readSourceBytes`. */
export async function readSourceText(path: string): Promise<string> {
  return (await readSourceBytes(path)).toString('utf-8');
}
