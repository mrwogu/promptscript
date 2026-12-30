import { selectIsUnsaved, usePlaygroundStore } from '../store';
import { FileChangeError, type FileProvider } from '../providers/file-provider';
import { reportFailure } from './save-error';
import { computerOf } from './server-address';
import { discardKept } from './unsaved-copy';

/** A file of the page and where the disk has it. It stays the same file through renames. */
export interface TrackedFile {
  readonly id: number;
  /** The set of files on the page which it belongs to. */
  readonly view: number;
  /** Its name on the disk, null when it is not there. */
  disk: string | null;
  /** The last text of the disk which the user knows. */
  text: string | null;
  /** Every name it had. A change of the file waits for all of them. */
  readonly names: Set<string>;
  /** How many of its renames still wait. */
  renames: number;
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
  /** The user has disconnected, or the server is gone. */
  hasLeft: boolean;
}

const connections = new WeakMap<FileProvider, Connection>();

function connectionOf(provider: FileProvider): Connection {
  let connection = connections.get(provider);
  if (!connection) {
    connection = { waiting: new Map(), files: new Map(), hasLeft: false };
    connections.set(provider, connection);
  }
  return connection;
}

/** Changes of the same server wait for each other, also after it was connected again. */
export function shareQueue(provider: FileProvider, before: FileProvider): void {
  connectionOf(provider).waiting = connectionOf(before).waiting;
}

/** The lost connection is back, and the page still has its files. */
export function resume(provider: FileProvider, before: FileProvider): void {
  const connection = connectionOf(before);
  connection.hasLeft = false;
  connections.set(provider, connection);
}

/** The connection has ended. Its files stay on the page until others are loaded. */
export function leave(provider: FileProvider): void {
  connectionOf(provider).hasLeft = true;
}

/** Whether the page still has the files of this connection, and this one among them. */
export function isShown(provider: FileProvider, file?: TrackedFile): boolean {
  const { server, view } = usePlaygroundStore.getState();
  if (provider.isClosed || (file && file.view !== view)) return false;
  return !connectionOf(provider).hasLeft || server === provider.host;
}

/** Whether the user can choose between a text of the page and the disk. */
export function canAsk(provider: FileProvider, file?: TrackedFile): boolean {
  return usePlaygroundStore.getState().saved !== null && isShown(provider, file);
}

/** The name of the file on the page now. */
export function nameOnPage(file: TrackedFile): string | undefined {
  const { fileIds } = usePlaygroundStore.getState();
  return Object.keys(fileIds).find((path) => fileIds[path] === file.id);
}

/** The file which the disk has under this name. */
function holderOf(provider: FileProvider, path: string): TrackedFile | undefined {
  const { view } = usePlaygroundStore.getState();
  return [...connectionOf(provider).files.values()].find(
    (file) => file.disk === path && file.view === view
  );
}

/** Note that the file is not on the disk, or no longer the one which is there. */
export function release(file: TrackedFile): void {
  file.disk = null;
  file.text = null;
}

/** Note that the file is on the disk with this name and text, so no other one has the name. */
export function setPlace(
  provider: FileProvider,
  file: TrackedFile,
  path: string,
  text: string
): void {
  const holder = holderOf(provider, path);
  if (holder && holder !== file) release(holder);
  file.disk = path;
  file.text = text;
  if (isShown(provider, file)) usePlaygroundStore.getState().markSaved(path, text);
}

/** Note that the disk has no file of this name any more. */
export function markGone(provider: FileProvider, file: TrackedFile, path: string): void {
  if (file.disk === path) release(file);
  if (isShown(provider, file)) usePlaygroundStore.getState().markSaved(path, null);
}

/** The file which has this name on the page now. */
export function track(provider: FileProvider, path: string, isNew = false): TrackedFile {
  const { files } = connectionOf(provider);
  const id = usePlaygroundStore.getState().fileId(path);
  const { saved, view } = usePlaygroundStore.getState();
  let file = files.get(id);
  if (!file) {
    file = { id, view, disk: null, text: null, names: new Set(), renames: 0, isDeleted: false };
    files.set(id, file);
  }
  file.names.add(path);
  if (!saved || isNew) return file;
  // The user may have chosen another version of the disk since the last change
  const place = file.disk ?? path;
  const holder = holderOf(provider, place);
  if (!Object.hasOwn(saved, place)) {
    release(file);
  } else if (!holder || holder === file) {
    file.disk = place;
    file.text = saved[place]!;
  }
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

/** Whether the user knows this disk version, so that replacing it loses nothing unseen. */
export function hasSeen(
  provider: FileProvider,
  file: TrackedFile,
  path: string,
  disk: string | null
): boolean {
  if (file.disk !== path) return disk === null;
  const { saved } = usePlaygroundStore.getState();
  return disk === file.text || (isShown(provider, file) && disk === saved?.[path]);
}

/** The disk has a version which the user has not seen, so a change was not made. */
export class UnseenVersion extends FileChangeError {
  constructor(readonly disk: string | null) {
    const isGone = disk === null;
    super('The disk has another version', isGone ? 'missing' : 'changed', 'File changed');
    this.name = 'UnseenVersion';
  }
}

/** Stop here when a change with this text would replace a version which the user has not seen. */
export function checkSeen(
  provider: FileProvider,
  file: TrackedFile,
  path: string,
  disk: string | null,
  content: string
): void {
  if (disk !== content && !hasSeen(provider, file, path, disk)) throw new UnseenVersion(disk);
}

/** Stop a change of the file and let the user choose what happens to the disk version. */
export function askAbout(
  provider: FileProvider,
  file: TrackedFile,
  path: string,
  disk: string | null,
  action: string
): void {
  const { setConflict, markSaved, setFileError } = usePlaygroundStore.getState();
  if (disk === null || file.disk !== path) {
    // The text on the disk was never the one of this file
    const holder = holderOf(provider, path);
    if (holder) release(holder);
    markSaved(path, null);
  }
  setConflict(path, disk);
  const what = disk === null ? 'is gone from the disk' : 'changed on the disk';
  setFileError(path, `Could not ${action} ${path}. It ${what}.`);
}

/** Whether the server refused a change because the disk has another text by now. */
export function isChanged(error: unknown): boolean {
  return (
    error instanceof FileChangeError && (error.reason === 'changed' || error.reason === 'exists')
  );
}

/** Add a file of the disk. It must not take the editor away from what the user does. */
function addInBackground(path: string, content: string): void {
  const state = usePlaygroundStore.getState();
  const { activeFile, files, addFile, setActiveFile } = state;
  // Keys must not go into another file when the shown one has unsaved text or is gone
  const stay =
    selectIsUnsaved(activeFile)(state) ||
    (files.length > 0 && !files.some((f) => f.path === activeFile));
  addFile(path, content);
  if (stay) setActiveFile(activeFile);
}

/** Show a file which is still on the disk, when its name is free on the page. */
export function showFromDisk(
  server: FileProvider,
  file: TrackedFile,
  path: string,
  content: string
): void {
  if (!isShown(server, file)) return;
  const { files, activeFile, addFile, setActiveFile, markSaved } = usePlaygroundStore.getState();
  if (files.some((f) => f.path === path)) {
    // A new file has the name by now, so a save of it has to ask
    markSaved(path, null);
    return;
  }
  addFile(path, content);
  markSaved(path, content);
  setActiveFile(activeFile);
}

/** Drop a file which is gone from the disk. The editor keeps showing its name. */
function dropFromPage(path: string): void {
  const { activeFile, deleteFile, setActiveFile } = usePlaygroundStore.getState();
  deleteFile(path);
  if (activeFile === path) setActiveFile(path);
}

/** Note the version of the disk which the page has now. */
function takeOver(provider: FileProvider, path: string, disk: string | null): void {
  const { fileIds, markSaved } = usePlaygroundStore.getState();
  const file = connectionOf(provider).files.get(fileIds[path] ?? -1);
  if (file && disk !== null) setPlace(provider, file, path, disk);
  else if (file) release(file);
  markSaved(path, disk);
}

/**
 * Take over what the disk holds for a file now, null when it is gone there.
 * Text which is not on the disk is never replaced, the user has to choose.
 */
function reconcile(provider: FileProvider, path: string, disk: string | null): void {
  const holder = holderOf(provider, path);
  if (holder && (nameOnPage(holder) ?? path) !== path) {
    // A rename has failed, so the page has this file under its new name
    if (disk === holder.text) return;
    release(holder);
  }
  const state = usePlaygroundStore.getState();
  const current = state.files.find((f) => f.path === path)?.content;
  const base = state.saved?.[path];

  if (current === undefined) {
    if (disk !== null) addInBackground(path, disk);
    takeOver(provider, path, disk);
    state.setConflict(path);
    return;
  }
  if (current === disk) {
    takeOver(provider, path, disk);
    state.setConflict(path);
    return;
  }
  // The disk still has, or again has, what the text is based on
  if (disk !== null && disk === base) {
    state.setConflict(path);
    return;
  }
  if (current !== base) {
    state.setConflict(path, disk);
    if (disk === null) takeOver(provider, path, null);
    return;
  }
  if (disk !== null) state.updateFile(path, disk);
  takeOver(provider, path, disk);
  if (disk === null) dropFromPage(path);
  state.setConflict(path);
}

/** Read the file again and take over what is there, in turn with the other work on it. */
export function refresh(provider: FileProvider, path: string): Promise<void> {
  return queued(provider, [path], async () => {
    if (!canAsk(provider)) return;
    try {
      const disk = await readDisk(provider, path);
      if (canAsk(provider)) reconcile(provider, path, disk);
    } catch (err) {
      if (!canAsk(provider)) return;
      reportFailure(path, 'load', err, 'The page may not show what is on the disk.');
    }
  });
}

/** Compare every file with the disk, after events were lost with the connection. */
export async function resync(provider: FileProvider): Promise<void> {
  const entries = await provider.listFiles();
  const listed = entries.map((e) => e.path).filter((path) => path.endsWith('.prs'));
  // A file which the list does not name may be newer than the list, so read it too
  const known = Object.keys(usePlaygroundStore.getState().saved ?? {});
  await Promise.all([...new Set([...listed, ...known])].map((path) => refresh(provider, path)));
}

/** The text is on the disk, so the browser does not have to keep it. */
export function dropKept(provider: FileProvider, paths: string[], content: string): void {
  const { workspace: project, host } = provider;
  const server = host && computerOf(host);
  for (const path of new Set(paths)) discardKept({ path, content, project, server });
}
