import { FileChangeError, type FileProvider } from '../providers/file-provider';

/** The last work which waits for a path or runs on it, for each connection. */
const queues = new WeakMap<FileProvider, Map<string, Promise<void>>>();

/**
 * Run the work after everything which was asked for the same paths of this connection
 * before, so that no read, write or delete of a file overtakes another one. Work of a
 * connection which has ended is dropped.
 */
export function queued(
  provider: FileProvider,
  paths: string[],
  work: () => Promise<void>
): Promise<void> {
  const queue = queues.get(provider) ?? new Map<string, Promise<void>>();
  queues.set(provider, queue);
  const result = Promise.all(paths.map((path) => queue.get(path))).then(async () => {
    if (!provider.isClosed) await work();
  });
  const done = result.catch(() => {});
  for (const path of paths) queue.set(path, done);
  return result;
}

/** What the disk holds for the file, null when it is not there. */
export async function readDisk(provider: FileProvider, path: string): Promise<string | null> {
  try {
    return await provider.readFile(path);
  } catch (err) {
    if (err instanceof FileChangeError && err.reason === 'missing') return null;
    throw err;
  }
}
