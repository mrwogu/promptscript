import { useCallback } from 'react';
import { usePlaygroundStore, type DeletedFile } from '../store';
import { FileChangeError, type FileProvider } from '../providers/file-provider';
import { withDefaultExtension } from '../utils/file-language';
import {
  askAbout,
  canAsk,
  checkSeen,
  dropKept,
  isChanged,
  isShown,
  markGone,
  queued,
  readDisk,
  release,
  setPlace,
  showFromDisk,
  track,
  UnseenVersion,
  type TrackedFile,
} from '../utils/disk-sync';
import { ONLY_IN_BROWSER, reportFailure } from '../utils/save-error';

/** Forget the message about a file, unless the page has another project now. */
function clearError(server: FileProvider, path: string): void {
  if (isShown(server)) usePlaygroundStore.getState().setFileError(path, null);
}

async function createOnServer(
  server: FileProvider,
  file: TrackedFile,
  path: string,
  content: string,
  action: 'create' | 'restore',
  send: number
): Promise<void> {
  const { markSent } = usePlaygroundStore.getState();
  clearError(server, path);
  // The delete before this Undo did not happen, so there is nothing to restore
  if (action === 'restore' && file.disk !== null) {
    if (file.text === content) markSent(file.id, send);
    return;
  }
  try {
    await server.createFile(path, content);
    setPlace(server, file, path, content);
    markSent(file.id, send);
    dropKept(server, [path], content);
  } catch (err) {
    // An Undo after a delete which failed finds the file still there, as wanted
    if (action === 'restore' && isChanged(err)) {
      const disk = await readDisk(server, path).catch(() => null);
      if (disk === content) {
        setPlace(server, file, path, content);
        markSent(file.id, send);
        dropKept(server, [path], content);
        return;
      }
    }
    reportFailure(path, action, err, ONLY_IN_BROWSER, server);
  }
}

/** Delete a file. One which is gone already is fine. */
async function removeFromDisk(
  server: FileProvider,
  file: TrackedFile,
  path: string
): Promise<void> {
  try {
    await server.deleteFile(path);
  } catch (err) {
    const isMissing = err instanceof FileChangeError && err.reason === 'missing';
    if (!isMissing) throw err;
    // The server also says "not found" when it may not remove the file
    if ((await readDisk(server, path)) !== null) {
      throw new FileChangeError(err.message, 'failed', 'the server could not remove the file');
    }
  }
  markGone(server, file, path);
}

/** Take a rename back, but only of the file it was made for. Returns whether it worked. */
function undoRename(file: TrackedFile, newPath: string, target: string): boolean {
  const { files, fileIds, renameFile } = usePlaygroundStore.getState();
  if (fileIds[newPath] !== file.id || files.some((f) => f.path === target)) return false;
  renameFile(newPath, target);
  file.undoneTo = target;
  return true;
}

interface Rename {
  /** The name on the disk before it, null when the file was not there. */
  readonly source: string | null;
  readonly newPath: string;
  readonly content: string;
  /** The name which the file gets back when the rename fails. */
  readonly target: string;
}

/** Give a file its old name back, and say why. Returns whether it worked. */
function takeBack(
  server: FileProvider,
  file: TrackedFile,
  { newPath, target }: Rename,
  err: unknown
): boolean {
  if (!isShown(server, file) || !undoRename(file, newPath, target)) return false;
  if (err instanceof UnseenVersion && canAsk(server, file)) {
    askAbout(server, file, target, err.disk, 'rename');
  } else {
    reportFailure(target, 'rename', err, 'The file keeps its old name.', server);
  }
  return true;
}

/** The new name could not be created. Take the rename back, or say what is left. */
function renameFailed(server: FileProvider, file: TrackedFile, rename: Rename, err: unknown): void {
  const { source, content, target } = rename;
  file.renameError = err;
  if (isShown(server, file)) {
    // A later rename or delete of the file waits, and does what is right for it
    if (file.isDeleted || file.renames > 0) return;
    if (source !== null && content !== file.text) {
      usePlaygroundStore.getState().markUnsent(file.id);
    }
  }
  if (takeBack(server, file, rename, err)) return;
  const left = source === null ? ONLY_IN_BROWSER : 'On the disk it keeps its old name.';
  reportFailure(target, 'rename', err, left, server);
  // Another rename may have taken the old name. It was asked before, so wait for it
  void queued(server, [target], async () => {
    const isSame = file.disk === source && !file.isDeleted && file.renames === 0;
    if (isSame) takeBack(server, file, rename, err);
  });
}

/** A later rename gave the file the name which it has on the disk, so nothing is to be done. */
function renamedBack(server: FileProvider, file: TrackedFile, path: string): void {
  const err = file.renameError;
  // The rename before it left this question to the last one
  if (file.isDeleted || file.renames > 0 || !(err instanceof UnseenVersion)) return;
  file.renameError = undefined;
  if (canAsk(server, file)) askAbout(server, file, path, err.disk, 'rename');
}

/** The second half of a rename, after the new file is on the disk. */
async function removeOriginal(
  server: FileProvider,
  file: TrackedFile,
  source: string,
  before: string,
  newPath: string
): Promise<void> {
  try {
    await removeFromDisk(server, file, source);
  } catch (err) {
    // A refused delete means that the old file has another text by now
    const left = isChanged(err) ? await readDisk(server, source).catch(() => undefined) : before;
    // The text from before is not the one of the disk any more, so it is not shown as that
    if (left === undefined) {
      // A new file of this name must not count as saved with the text from before
      if (isShown(server, file)) usePlaygroundStore.getState().markSaved(source, null);
      const consequence = `It could not be read again. The text from before is at ${newPath}.`;
      reportFailure(source, 'remove', err, consequence, server);
      return;
    }
    if (left === null) {
      markGone(server, file, source);
      return;
    }
    showFromDisk(server, file, source, left);
    const consequence = `It was copied to ${newPath}, so both files are on the disk now.`;
    reportFailure(source, 'remove', err, consequence, server);
  }
}

/** A rename is a create and a delete. No file may be lost when only one works. */
async function renameOnServer(
  server: FileProvider,
  file: TrackedFile,
  oldPath: string,
  newPath: string,
  content: string,
  send: number
): Promise<void> {
  // An earlier rename may have failed, then the disk has the file under an older name
  const source = file.disk;
  file.renames--;
  file.undoneTo = undefined;
  clearError(server, oldPath);
  if (source === newPath) {
    renamedBack(server, file, newPath);
    return;
  }
  let before: string | null = null;
  try {
    if (source !== null) {
      before = await readDisk(server, source);
      checkSeen(server, file, source, before, content);
    }
    await server.createFile(newPath, content);
  } catch (err) {
    renameFailed(server, file, { source, newPath, content, target: source ?? oldPath }, err);
    return;
  }
  setPlace(server, file, newPath, content);
  file.renameError = undefined;
  usePlaygroundStore.getState().markSent(file.id, send);
  dropKept(server, [newPath], content);
  if (source === null || before === null) return;
  await removeOriginal(server, file, source, before, newPath);
}

/** Show the original of a renamed file. The user did not agree to lose it with the copy. */
async function keepOriginal(
  server: FileProvider,
  file: TrackedFile,
  source: string
): Promise<void> {
  const known = file.text!;
  const disk = await readDisk(server, source).catch(() => undefined);
  release(file);
  if (disk === null) return;
  // The text which was seen last may be the only copy, so the file comes back with it
  showFromDisk(server, file, source, disk ?? known);
  let consequence = 'So it was not deleted and is still on the disk.';
  if (disk === undefined) {
    // Nothing is known of the disk, so it is not marked as saved and the next save looks
    if (isShown(server, file)) usePlaygroundStore.getState().markSaved(source, null);
    consequence = 'So it was not deleted. It could not be read again.';
  }
  reportFailure(source, 'rename', file.renameError, consequence, server);
}

/** Put the file back on the page, and say why it is still on the disk. */
function deleteFailed(
  server: FileProvider,
  file: TrackedFile,
  removed: DeletedFile,
  err: unknown,
  left = 'The file is still there.'
): void {
  const { path } = removed.file;
  file.isDeleted = false;
  if (isShown(server, file)) usePlaygroundStore.getState().restoreFile(removed);
  if (err instanceof UnseenVersion && canAsk(server, file)) {
    askAbout(server, file, path, err.disk, 'delete');
  } else {
    reportFailure(path, 'delete', err, left, server);
  }
}

async function deleteOnServer(
  server: FileProvider,
  file: TrackedFile,
  removed: DeletedFile
): Promise<void> {
  const { path, content } = removed.file;
  const source = file.disk;
  clearError(server, path);
  if (source === null) return;
  if (source !== path) {
    if (file.isDeleted) await keepOriginal(server, file, source);
    return;
  }
  try {
    const disk = await readDisk(server, path);
    if (disk === null) {
      // One which is gone already is fine
      markGone(server, file, path);
      return;
    }
    checkSeen(server, file, path, disk, content);
    await removeFromDisk(server, file, path);
  } catch (err) {
    if (!isChanged(err) || err instanceof UnseenVersion) {
      deleteFailed(server, file, removed, err);
      return;
    }
    // Changed between the read and the delete. Gone meanwhile is what the delete wanted
    const disk = await readDisk(server, path).catch(() => undefined);
    // Without a read the disk text is not known, so the one which was saved last stays
    if (disk === undefined) {
      const left = 'It could not be read again. It may still be on the disk.';
      deleteFailed(server, file, removed, err, left);
    } else if (disk === null) markGone(server, file, path);
    else deleteFailed(server, file, removed, new UnseenVersion(disk));
  }
}

type Action = 'create' | 'rename' | 'delete' | 'restore';

/** Before the files are here, the page still shows another project. */
function isNotLoaded(path: string, action: Action): boolean {
  const { saved, setFileError } = usePlaygroundStore.getState();
  if (saved) return false;
  setFileError(path, `Could not ${action} ${path}. The project is not loaded.`);
  return true;
}

/** Whether the server which was lost has the file. */
function isInSaved(path: string): boolean {
  return Object.hasOwn(usePlaygroundStore.getState().saved ?? {}, path);
}

/** Say that a change stays in the browser when the connection was lost for good. */
function reportNoServer(path: string, action: Action): void {
  if (!usePlaygroundStore.getState().saved) return;
  const noServer = new FileChangeError('No server', 'unreachable', 'no answer');
  reportFailure(path, action, noServer, ONLY_IN_BROWSER);
}

export interface FileActions {
  createFile: (path: string, content: string) => void;
  /** Returns the new path, or null when nothing was renamed. */
  renameFile: (oldPath: string, input: string) => string | null;
  deleteFile: (path: string) => void;
  restoreFile: () => void;
}

export function useFileActions(provider?: FileProvider | null): FileActions {
  const createFile = useCallback(
    (path: string, content: string): void => {
      if (provider && isNotLoaded(path, 'create')) return;
      const { addFile, markUnsent } = usePlaygroundStore.getState();
      addFile(path, content);
      if (provider) {
        const file = track(provider, path, true);
        const send = markUnsent(file.id);
        void queued(provider, file.names, () =>
          createOnServer(provider, file, path, content, 'create', send)
        );
      } else {
        reportNoServer(path, 'create');
      }
    },
    [provider]
  );

  const renameFile = useCallback(
    (oldPath: string, input: string): string | null => {
      const { files, unsent, renameFile: rename } = usePlaygroundStore.getState();
      const file = files.find((f) => f.path === oldPath);
      const name = input.trim();
      // The input can submit twice (Enter, then blur), the old path is gone then
      if (!file || !name || name === oldPath) return null;
      const newPath = withDefaultExtension(name);
      if (files.some((f) => f.path === newPath)) return null;
      // A rename removes the old file, with a disk version which the user has not seen
      const { conflicts, setFileError } = usePlaygroundStore.getState();
      if (provider && Object.hasOwn(conflicts, oldPath)) {
        setFileError(oldPath, `Could not rename ${oldPath}. Choose what to do with it first.`);
        return null;
      }
      if (provider && isNotLoaded(oldPath, 'rename')) return null;

      const tracked = provider ? track(provider, oldPath) : null;
      rename(oldPath, newPath);
      if (provider && tracked) {
        tracked.names.add(newPath);
        tracked.renames++;
        // The new file also gets text which an earlier save could not write
        const send = unsent[tracked.id] ?? 0;
        void queued(provider, tracked.names, () =>
          renameOnServer(provider, tracked, oldPath, newPath, file.content, send)
        );
      } else {
        reportNoServer(oldPath, 'rename');
      }
      return newPath;
    },
    [provider]
  );

  const deleteFile = useCallback(
    (path: string): void => {
      if (provider && isNotLoaded(path, 'delete')) return;
      // Undo is gone after a reload, so ask before a file leaves the disk
      if (provider && !window.confirm(`Delete ${path} from disk?`)) return;
      const file = provider ? track(provider, path) : null;
      usePlaygroundStore.getState().removeFile(path);
      const { deleted } = usePlaygroundStore.getState();
      if (deleted?.file.path !== path) return;
      if (provider && file) {
        file.isDeleted = true;
        void queued(provider, file.names, () => deleteOnServer(provider, file, deleted));
      } else if (isInSaved(path)) {
        reportNoServer(path, 'delete');
      }
    },
    [provider]
  );

  const restoreFile = useCallback((): void => {
    const { deleted, restoreFile: restore, markUnsent } = usePlaygroundStore.getState();
    if (!deleted) return;
    const { path, content } = deleted.file;
    if (provider && isNotLoaded(path, 'restore')) return;
    restore();
    if (provider) {
      const file = track(provider, path);
      file.isDeleted = false;
      const send = markUnsent(file.id);
      void queued(provider, file.names, () =>
        createOnServer(provider, file, path, content, 'restore', send)
      );
    } else if (!isInSaved(path)) {
      reportNoServer(path, 'restore');
    } else {
      // The disk never lost it
      usePlaygroundStore.getState().setFileError(path, null);
    }
  }, [provider]);

  return { createFile, renameFile, deleteFile, restoreFile };
}
