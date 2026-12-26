import { usePlaygroundStore } from '../store';
import { FileChangeError, type FileProvider } from '../providers/file-provider';

/** A file of the page and where the disk has it. It stays the same file through renames. */
export interface TrackedFile {
  readonly id: number;
  /** Its name on the disk, null when it is not there. */
  disk: string | null;
  /** Every name it had. A change of the file waits for all of them. */
  readonly names: Set<string>;
  isDeleted: boolean;
  /** Why the last rename did not work. */
  renameError?: unknown;
  /** The name which it got back after that. */
  undoneTo?: string;
}

interface Connection {
  /** The last work which waits for a path or runs on it. */
  waiting: Map<string, Promise<void>>;
  readonly files: Map<number, TrackedFile>;
  /** What the disk holds, also when the page has forgotten it. */
  disk: Record<string, string>;
  /** The user has disconnected, or the server is gone. */
  hasLeft: boolean;
}

const connections = new WeakMap<FileProvider, Connection>();

function connectionOf(provider: FileProvider): Connection {
  let connection = connections.get(provider);
  if (!connection) {
    connection = { waiting: new Map(), files: new Map(), disk: {}, hasLeft: false };
    connections.set(provider, connection);
  }
  return connection;
}

/** Changes of the same server wait for each other, also after it was connected again. */
export function shareQueue(provider: FileProvider, before: FileProvider): void {
  connectionOf(provider).waiting = connectionOf(before).waiting;
}

/** The connection has ended. Its files stay on the page until others are loaded. */
export function leave(provider: FileProvider): void {
  connectionOf(provider).hasLeft = true;
}

/** Whether the page still has the files of this connection. */
export function isShown(provider: FileProvider): boolean {
  if (provider.isClosed) return false;
  return !connectionOf(provider).hasLeft || usePlaygroundStore.getState().server === provider.host;
}

/** What the disk of the connection holds, by path. */
export function diskOf(provider: FileProvider): Record<string, string> {
  const connection = connectionOf(provider);
  const { saved } = usePlaygroundStore.getState();
  // After Disconnect the page has no versions of the disk any more
  if (saved && isShown(provider)) connection.disk = saved;
  return connection.disk;
}

export function isOnDisk(provider: FileProvider, path: string): boolean {
  return Object.hasOwn(diskOf(provider), path);
}

/** Note what the disk holds now. Null content means that the file is not there. */
export function markDisk(provider: FileProvider, path: string, content: string | null): void {
  const { [path]: _before, ...rest } = diskOf(provider);
  void _before;
  connectionOf(provider).disk = content === null ? rest : { ...rest, [path]: content };
  if (isShown(provider)) usePlaygroundStore.getState().markSaved(path, content);
}

/** Note that a file has this name on the disk, so no other one has it. */
export function setPlace(provider: FileProvider, file: TrackedFile, path: string): void {
  for (const other of connectionOf(provider).files.values()) {
    if (other.disk === path) other.disk = null;
  }
  file.disk = path;
}

/** The file which has this name on the page now. */
export function track(provider: FileProvider, path: string, isNew = false): TrackedFile {
  const { files } = connectionOf(provider);
  const id = usePlaygroundStore.getState().fileId(path);
  let file = files.get(id);
  if (!file) {
    const disk = !isNew && isOnDisk(provider, path) ? path : null;
    file = { id, disk, names: new Set(), isDeleted: false };
    files.set(id, file);
  }
  file.names.add(path);
  return file;
}

/**
 * Run the work after everything which was asked for the same paths of this server before, so
 * that no read, write or delete of a file overtakes another one. It also runs when the
 * connection has ended: the user asked for it, and a rename must not stop half way.
 */
export function queued(
  provider: FileProvider,
  paths: Iterable<string>,
  work: () => Promise<void>
): Promise<void> {
  // Keep the versions of the disk, a Disconnect before the work starts forgets them
  diskOf(provider);
  const { waiting } = connectionOf(provider);
  const names = [...paths];
  const before = names.map((path) => waiting.get(path)).filter((last) => last !== undefined);
  const result = Promise.all(before).then(work);
  const done = result.catch(() => {});
  for (const path of names) waiting.set(path, done);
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
