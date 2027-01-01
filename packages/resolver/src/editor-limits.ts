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
  /** How many files are resolved */
  files: 500,
  /**
   * How often the result of a file is used again, with all files below it. It costs much less than
   * to resolve the file, but each use makes the result larger.
   */
  uses: 5000,
  /** How deep imports go. The history of each value is copied once for each level. */
  depth: 50,
  /** The time of one call. It is looked at between two files, so one file can still take longer. */
  milliseconds: 10_000,
  /** The size of one file, in bytes */
  fileBytes: MAX_SMALL_FILE_BYTES,
  /** The size of all files which are read, in bytes */
  totalBytes: 20 * 1024 * 1024,
  /** The size of all files of vendored copies, in bytes. They are read only for the hash */
  hashedBytes: 100 * 1024 * 1024,
} as const;

/** A file which `prs` reads and an editor does not, or a call which had too much to do. */
export class EditorLimitError extends ResolveError {}

/** What the resolution of one file took, to count it again when its result is used again. */
export interface ResolvedCost {
  /** The file and all files below it, counted for each use */
  readonly files: number;
  /** How many imports are below the file, one in the other */
  readonly levels: number;
}

/** What one call has done so far. */
interface EditorWork {
  readonly end: number;
  files: number;
  /** The files whose result was used again */
  uses: number;
  /** The deepest file below the one which is resolved at each depth */
  readonly deepest: number[];
  bytes: number;
  /** Why the call has to stop. The steps on the way can catch the error, so it is kept */
  stopped?: ResolveError;
  /** The skills which were found in folders. Each file which is resolved looks for them again */
  readonly skills: Set<string>;
  /** The files which were read, in this order */
  readonly read: string[];
  /** The bytes of vendored copies */
  hashedBytes: number;
  /** What is made only once, such as the hash of a vendored copy. Many imports can use the same */
  readonly made: Map<string, Promise<unknown>>;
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
export function runWithEditorLimits<T>(run: () => Promise<T>): Promise<T> {
  const work: EditorWork = {
    end: performance.now() + EDITOR_LIMITS.milliseconds,
    files: 0,
    uses: 0,
    deepest: [],
    bytes: 0,
    skills: new Set(),
    read: [],
    hashedBytes: 0,
    made: new Map(),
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
 * @returns Tells what the file took, when it is resolved
 */
export function countResolvedFile(depth: number): () => ResolvedCost {
  const work = currentWork.getStore();
  if (!work) return () => ({ files: 0, levels: 0 });
  const before = work.files + work.uses;
  work.deepest[depth] = depth;
  checkEditorTime();
  work.files++;
  assertFileCount(work);
  noteDepth(work, depth, depth);
  return () => ({
    files: work.files + work.uses - before,
    levels: work.deepest[depth]! - depth,
  });
}

/**
 * Count a file whose stored result is used again, with all files below it. Else a few files which
 * import each other many times could make a very large result. Does nothing for `prs`.
 */
export function countReusedFile(depth: number, { files, levels }: ResolvedCost): void {
  const work = currentWork.getStore();
  if (!work) return;
  checkEditorTime();
  work.uses += files;
  if (work.uses > EDITOR_LIMITS.uses) {
    stop(work, `files which are used again more than ${EDITOR_LIMITS.uses} times`);
  }
  noteDepth(work, depth, depth + levels);
}

/** Keep how deep the files below each waiting file go. */
function noteDepth(work: EditorWork, depth: number, deepest: number): void {
  if (deepest >= EDITOR_LIMITS.depth) {
    stop(work, `imports which are more than ${EDITOR_LIMITS.depth} files deep`);
  }
  for (let level = 0; level <= depth; level++) {
    work.deepest[level] = Math.max(work.deepest[level] ?? level, deepest);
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
    stop(work, `more than ${EDITOR_LIMITS.files} files to resolve`);
  }
}

function assertFileSize(path: string, size: number): void {
  const limit = EDITOR_LIMITS.fileBytes;
  if (size <= limit) return;
  throw new EditorLimitError(
    `File is too large for an editor: ${path} has ${size} bytes, the limit is ${limit}.`
  );
}

function countBytes(work: EditorWork, size: number): void {
  work.bytes += size;
  if (work.bytes > EDITOR_LIMITS.totalBytes) {
    stop(work, `more than ${EDITOR_LIMITS.totalBytes} bytes to read`);
  }
}

/**
 * Give a text which was not read here the same limits as a file, for example an unsaved one. Does
 * nothing for `prs`.
 */
export function countText(path: string, text: string): void {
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
  return readRegularFile(path, (size) => {
    assertFileSize(path, size);
    countBytes(work, size);
    work.read.push(path);
  });
}

/**
 * Read a file of a vendored copy for its hash. For an editor the file has to be a regular one, and
 * all such files have a limit of their own.
 */
export async function readBytesToHash(path: string): Promise<Buffer> {
  const work = currentWork.getStore();
  if (!work) return readFile(path);
  return readRegularFile(path, (size) => {
    work.hashedBytes += size;
    if (work.hashedBytes > EDITOR_LIMITS.hashedBytes) {
      stop(work, `more than ${EDITOR_LIMITS.hashedBytes} bytes in vendored copies`);
    }
  });
}

/**
 * What one call of an editor makes only once, such as the hash of a vendored copy. A file which
 * changes after it is seen only in the next call after `invalidate`.
 *
 * @param key - Names the thing and its path. The same key has to give the same type
 */
export function makeOnce<T>(key: string, make: () => Promise<T>): Promise<T> {
  const all = currentWork.getStore()?.made;
  const known = all?.get(key) as Promise<T> | undefined;
  if (known) return known;
  const made = make();
  all?.set(key, made);
  return made;
}

/** Count the bytes of a file which is read with a limit of its own. Does nothing for `prs`. */
export function countBoundedBytes(size: number): void {
  const work = currentWork.getStore();
  if (work) countBytes(work, size);
}

/** The files which this call has read so far. Empty for `prs`. */
export function editorReads(): readonly string[] {
  return currentWork.getStore()?.read ?? [];
}

/**
 * Read a file for an editor.
 *
 * @param count - Gets the size before the read, since other files can be read at the same time
 */
async function readRegularFile(path: string, count: (size: number) => void): Promise<Buffer> {
  checkEditorTime();
  // Without O_NONBLOCK a pipe waits for its other end
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new EditorLimitError(`Not a regular file: ${path}`);
    count(stat.size);
    // Not more than the size above, also when the file grows
    return await readUpTo(handle, stat.size);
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
