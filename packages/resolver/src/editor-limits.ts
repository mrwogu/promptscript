/**
 * Limits for the work of an editor resolver. An editor reads a project without a command of the
 * user, so a project may not keep it busy. `prs` has no such limits.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { ResolveError } from '@promptscript/core';
import { MAX_SMALL_FILE_BYTES, readUpTo } from './regular-file.js';

/** The limits for one call of an editor resolver. */
export const EDITOR_LIMITS = {
  /** How often a file is resolved. A file which is used in two places counts two times. */
  files: 500,
  /** How deep imports go. The history of each value is copied once for each level. */
  depth: 50,
  /** The time of one call. It is looked at between two files, so one file can still take longer. */
  milliseconds: 10_000,
  /** The size of one file, in bytes */
  fileBytes: MAX_SMALL_FILE_BYTES,
  /** The size of all files which are read, in bytes */
  totalBytes: 20 * 1024 * 1024,
} as const;

/** A file which `prs` reads and an editor does not, or a call which had too much to do. */
export class EditorLimitError extends ResolveError {}

/** What one call has done so far. */
interface EditorWork {
  readonly end: number;
  files: number;
  bytes: number;
  /** Why the call has to stop. The steps on the way can catch the error, so it is kept */
  stopped?: ResolveError;
  /** The skills which were found in folders. Each file which is resolved looks for them again */
  readonly skills: Set<string>;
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
    skills: new Set(),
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
  work.stopped ??= new EditorLimitError(`Too much work for an editor: ${reason}.`);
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
  assertFileCount(work);
  if (depth >= EDITOR_LIMITS.depth) {
    stop(work, `imports which are more than ${EDITOR_LIMITS.depth} files deep`);
  }
}

/** Count a skill which was found in a folder, once. Does nothing for `prs`. */
export function countFoundSkill(path: string): void {
  const work = currentWork.getStore();
  if (!work) return;
  checkEditorTime();
  work.skills.add(path);
  assertFileCount(work);
}

function assertFileCount(work: EditorWork): void {
  if (work.files + work.skills.size > EDITOR_LIMITS.files) {
    stop(work, `more than ${EDITOR_LIMITS.files} files to resolve, counted for each use`);
  }
}

function assertFileSize(path: string, size: number): void {
  if (size <= EDITOR_LIMITS.fileBytes) return;
  throw new EditorLimitError(
    `File is too large for an editor: ${path} has ${size} bytes, ` +
      `the limit is ${EDITOR_LIMITS.fileBytes}.`
  );
}

function countBytes(work: EditorWork, size: number): void {
  work.bytes += size;
  if (work.bytes > EDITOR_LIMITS.totalBytes) {
    stop(work, `more than ${EDITOR_LIMITS.totalBytes} bytes to read`);
  }
}

/** Give an unsaved text the same limits as a file on the disk. Does nothing for `prs`. */
export function countUnsavedText(path: string, text: string): void {
  const work = currentWork.getStore();
  if (!work) return;
  const size = Buffer.byteLength(text);
  assertFileSize(path, size);
  countBytes(work, size);
}

/**
 * Read a file of a project or of a registry copy. For an editor it has to be a regular file which
 * is not too large. A link is followed, so check before where it leads.
 */
export async function readSourceBytes(path: string): Promise<Buffer> {
  const work = currentWork.getStore();
  if (!work) return readFile(path);
  checkEditorTime();
  // Without O_NONBLOCK a pipe waits for its other end
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new EditorLimitError(`Not a regular file: ${path}`);
    assertFileSize(path, stat.size);
    // Not more than the size above, also when the file grows
    const content = await readUpTo(handle, stat.size);
    countBytes(work, content.length);
    return content;
  } finally {
    await handle.close();
  }
}

/**
 * Read the text of a file with `readSourceBytes`.
 *
 * @param readWithoutLimits - How `prs` reads it, when it is not a plain read
 */
export async function readSourceText(
  path: string,
  readWithoutLimits?: (path: string) => Promise<string>
): Promise<string> {
  if (readWithoutLimits && !isEditorWork()) return readWithoutLimits(path);
  return (await readSourceBytes(path)).toString('utf-8');
}
