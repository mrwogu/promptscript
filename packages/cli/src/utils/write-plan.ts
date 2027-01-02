import { isUtf8 } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { CliServices } from '../services.js';
import { hasPromptScriptMarker } from './output-ownership.js';

export interface PlannedWrite {
  path: string;
  content: string;
  /** The text which the plan was made from, null when there was no file */
  before?: string | null;
}

/** A write which can also be a copy with its bytes and its file mode. */
export interface PlannedFile {
  path: string;
  content: string | Buffer;
  mode?: number;
  before?: string | Buffer | null;
}

export interface WritePlanOptions {
  dryRun?: boolean;
  force?: boolean;
  canOverwrite?: (path: string, content: string) => boolean;
  /** Whether a file with our marker is replaced without a question. Default: each one. */
  trustsMarker?: (path: string) => boolean;
}

export interface WritePlanResult {
  created: string[];
  updated: string[];
  unchanged: string[];
}

function validateWrites(writes: PlannedFile[]): void {
  const seen = new Set<string>();
  for (const write of writes) {
    const normalized = write.path.replace(/\\/g, '/');
    const segments = normalized.split('/');
    if (
      !normalized ||
      isAbsolute(write.path) ||
      /^[A-Za-z]:/.test(normalized) ||
      normalized.startsWith('//') ||
      segments.includes('..') ||
      segments.includes('.')
    ) {
      throw new Error(`Write path must stay inside the project: ${write.path}`);
    }
    if (seen.has(normalized)) {
      throw new Error(`Write plan contains duplicate path: ${write.path}`);
    }
    seen.add(normalized);
  }
}

function isOutsideProject(projectRoot: string, candidatePath: string): boolean {
  const relativePath = relative(projectRoot, candidatePath);
  return (
    relativePath === '..' || relativePath.split(/[\\/]/)[0] === '..' || isAbsolute(relativePath)
  );
}

/** Also true for a link without its target, which `existsSync` does not see. */
async function isLink(path: string, services: CliServices): Promise<boolean> {
  try {
    return (await services.fs.lstat?.(path))?.isSymbolicLink() === true;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw error;
  }
}

export async function assertSafeWritePath(path: string, services: CliServices): Promise<void> {
  if (!services.fs.realpath) return;

  const cwd = services.cwd || process.cwd();
  const projectRoot = await services.fs.realpath(cwd);
  const absolutePath = resolve(cwd, path);

  if (await isLink(absolutePath, services)) {
    throw new Error(`Refusing to replace symbolic link: ${path}`);
  }

  let existingParent = dirname(absolutePath);
  while (!services.fs.existsSync(existingParent)) {
    const parent = dirname(existingParent);
    if (parent === existingParent) break;
    existingParent = parent;
  }
  const realParent = await services.fs.realpath(existingParent);
  if (isOutsideProject(projectRoot, realParent)) {
    throw new Error(`Write path escapes the project through a symbolic link: ${path}`);
  }
}

/** A string is written as UTF-8, a copy as it is. */
function writeOptions(write: PlannedFile): { encoding?: 'utf-8'; mode?: number } {
  return {
    ...(typeof write.content === 'string' ? { encoding: 'utf-8' as const } : {}),
    ...(write.mode === undefined ? {} : { mode: write.mode }),
  };
}

async function writeInPlace(
  write: PlannedFile,
  oldMode: number | undefined,
  services: CliServices
): Promise<void> {
  const { path, content } = write;
  const isText = typeof content === 'string' && write.mode === undefined;
  await services.fs.writeFile(path, content, isText ? 'utf-8' : writeOptions(write));
  // The mode of a write counts only for a new file
  const mode = nextMode(write, oldMode);
  if (oldMode !== undefined && mode !== oldMode) await services.fs.chmod?.(path, mode!);
}

type FileContent = string | Buffer | undefined;

function isSameContent(current: FileContent, next: FileContent): boolean {
  if (current === undefined || next === undefined) return current === next;
  if (typeof current === 'string' || typeof next === 'string') return current === next;
  return current.equals(next);
}

/** The text of a file, or undefined for bytes which are no text. */
function textOf(content: string | Buffer): string | undefined {
  if (typeof content === 'string') return content;
  return isUtf8(content) && !content.includes(0) ? content.toString('utf-8') : undefined;
}

/** Like above, but a checkout on Windows can have other line ends in a text. */
function isSameText(current: string | Buffer, next: string | Buffer): boolean {
  if (isSameContent(current, next)) return true;
  const [first, second] = [current, next].map((it) => textOf(it)?.replaceAll('\r\n', '\n'));
  return first !== undefined && first === second;
}

/** What is at the path now, in the form of the planned content. */
export async function readCurrent(
  { path, content }: PlannedFile,
  services: CliServices
): Promise<FileContent> {
  if (!services.fs.existsSync(path)) return undefined;
  return typeof content === 'string'
    ? await services.fs.readFile(path, 'utf-8')
    : await services.fs.readFile(path);
}

/** The rights of a file, or undefined when nobody can say. */
async function modeOf(path: string, services: CliServices): Promise<number | undefined> {
  const stats = await services.fs.lstat?.(path);
  return stats?.mode === undefined ? undefined : Number(stats.mode) & 0o777;
}

const CAN_RUN = 0o100;

/** Whether a file has to be a program and is none. Windows does not know the difference. */
function lacksRunMode(write: PlannedFile, current: number | undefined): boolean {
  if (process.platform === 'win32' || current === undefined) return false;
  return ((write.mode ?? 0) & CAN_RUN) !== 0 && (current & CAN_RUN) === 0;
}

/** A file which is replaced keeps its rights. Who can read a program can also run it. */
function nextMode({ mode }: PlannedFile, oldMode: number | undefined): number | undefined {
  if (oldMode === undefined) return mode;
  const readers = (oldMode >> 2) & 0o111;
  return oldMode | ((mode ?? 0) & (readers | CAN_RUN));
}

/** A file as it was. The bytes, because a text in another encoding would come back broken. */
interface SavedFile {
  bytes: string | Buffer;
  mode: number | undefined;
}

const CAN_WRITE = 0o200;

/**
 * Put a file back as it was. The new one can have come with other rights, so these go back too.
 * When somebody else has changed them since then, only what both had stays.
 */
async function restore(
  path: string,
  { bytes, mode }: SavedFile,
  writtenMode: number | undefined,
  services: CliServices
): Promise<void> {
  // Somebody can have removed it, and then it is written again
  const current = await modeOf(path, services).catch(() => undefined);
  if (mode === undefined) {
    await services.fs.writeFile(path, bytes, 'utf-8');
    return;
  }
  if (current === undefined) {
    await services.fs.writeFile(path, bytes, { mode });
    // The umask of the user can have taken rights away
    await services.fs.chmod?.(path, mode);
    return;
  }
  const shared = current & mode;
  const last = current === writtenMode ? mode : shared;
  // Nobody new can read the old text while it is written, and we can write also a read-only file
  const during = shared | CAN_WRITE;
  if (during !== current) await services.fs.chmod?.(path, during);
  try {
    await services.fs.writeFile(path, bytes, 'utf-8');
  } finally {
    if (last !== during) await services.fs.chmod?.(path, last);
  }
}

/** Write the new file beside the old one. */
async function writeTemp(
  tempPath: string,
  write: PlannedFile,
  oldMode: number | undefined,
  services: CliServices
): Promise<void> {
  const mode = nextMode(write, oldMode);
  await services.fs.writeFile(tempPath, write.content, {
    ...writeOptions({ ...write, ...(mode === undefined ? {} : { mode }) }),
    flag: 'wx',
  });
  if (oldMode === undefined) return;
  // The umask of the user can have taken rights away
  if ((await modeOf(tempPath, services)) !== mode) await services.fs.chmod?.(tempPath, mode!);
}

/** Stops when somebody else has written to the file, so that this text is not lost. */
function assertUnchanged(path: string, current: FileContent, expected: FileContent): void {
  if (isSameContent(current, expected)) return;
  throw new Error(`${path} was changed while the command was running. Run the command again`);
}

export async function executeWritePlan(
  writes: PlannedFile[],
  services: CliServices,
  options: WritePlanOptions = {}
): Promise<WritePlanResult> {
  validateWrites(writes);
  for (const write of writes) {
    await assertSafeWritePath(write.path, services);
  }

  const originals = new Map<string, string | Buffer>();
  const saved = new Map<string, SavedFile>();
  const created: string[] = [];
  const updated: string[] = [];
  const unchanged: string[] = [];
  const conflicts: string[] = [];
  const pendingWrites: PlannedFile[] = [];

  for (const write of writes) {
    const content = await readCurrent(write, services);
    if (write.before !== undefined) assertUnchanged(write.path, content, write.before ?? undefined);
    if (content === undefined) {
      created.push(write.path);
      pendingWrites.push(write);
      continue;
    }
    originals.set(write.path, content);
    const mode = await modeOf(write.path, services);
    if (isSameText(content, write.content) && !lacksRunMode(write, mode)) {
      unchanged.push(write.path);
      continue;
    }
    updated.push(write.path);
    saved.set(write.path, { bytes: await services.fs.readFile(write.path), mode });
    pendingWrites.push(write);

    const text = content.toString();
    const canOverwrite =
      options.force === true ||
      (hasPromptScriptMarker(text) && options.trustsMarker?.(write.path) !== false) ||
      options.canOverwrite?.(write.path, text) === true;
    if (!canOverwrite) {
      conflicts.push(write.path);
    }
  }

  if (conflicts.length > 0) {
    throw new Error(
      `Refusing to overwrite existing files: ${conflicts.join(', ')}. Use --force or --backup.`
    );
  }

  if (options.dryRun) {
    return { created, updated, unchanged };
  }

  const tempPaths: string[] = [];
  const committed: PlannedFile[] = [];
  const writtenModes = new Map<string, number | undefined>();

  try {
    for (const [index, write] of pendingWrites.entries()) {
      await services.fs.mkdir(dirname(write.path), { recursive: true });
      await assertSafeWritePath(write.path, services);

      if (services.fs.rename) {
        const tempPath = `${write.path}.tmp-${process.pid}-${index}-${randomUUID()}`;
        tempPaths.push(tempPath);
        await writeTemp(tempPath, write, saved.get(write.path)?.mode, services);
      } else {
        committed.push(write);
        await writeInPlace(write, saved.get(write.path)?.mode, services);
        writtenModes.set(write.path, await modeOf(write.path, services));
      }
    }

    if (services.fs.rename) {
      for (const [index, write] of pendingWrites.entries()) {
        const tempPath = tempPaths[index];
        if (!tempPath) {
          throw new Error(`Missing temporary file for ${write.path}`);
        }
        const current = await readCurrent(write, services);
        assertUnchanged(write.path, current, originals.get(write.path));
        writtenModes.set(write.path, await modeOf(tempPath, services));
        await services.fs.rename(tempPath, write.path);
        committed.push(write);
      }
    }
  } catch (error) {
    const rollbackErrors: Error[] = [];
    for (const tempPath of tempPaths) {
      if (services.fs.rm) {
        try {
          await services.fs.rm(tempPath, { force: true });
        } catch (rollbackError) {
          rollbackErrors.push(
            new Error(
              `Could not remove temporary file ${tempPath}: ${
                rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
              }`
            )
          );
        }
      }
    }

    for (const write of committed.reverse()) {
      const { path } = write;
      try {
        // A rename writes a file as a whole, so another text is from somebody else
        if (services.fs.rename) {
          assertUnchanged(path, await readCurrent(write, services), write.content);
        }
      } catch (rollbackError) {
        rollbackErrors.push(
          rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError))
        );
        continue;
      }
      const original = saved.get(path);
      if (original !== undefined) {
        try {
          await restore(path, original, writtenModes.get(path), services);
        } catch (rollbackError) {
          rollbackErrors.push(
            new Error(
              `Could not restore ${path}: ${
                rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
              }`
            )
          );
        }
      } else if (services.fs.rm) {
        try {
          await services.fs.rm(path, { force: true });
        } catch (rollbackError) {
          rollbackErrors.push(
            new Error(
              `Could not remove ${path}: ${
                rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
              }`
            )
          );
        }
      } else {
        rollbackErrors.push(new Error(`Could not remove ${path}: remove operation unavailable`));
      }
    }

    if (rollbackErrors.length > 0) {
      const originalError = error instanceof Error ? error : new Error(String(error));
      throw new AggregateError(
        [originalError, ...rollbackErrors],
        `${originalError.message}. Rollback failed for ${rollbackErrors.length} operation(s).`,
        { cause: error }
      );
    }
    throw error;
  }

  return { created, updated, unchanged };
}
