import { useCallback } from 'react';
import { usePlaygroundStore, type DeletedFile } from '../store';
import { FileChangeError, type FileProvider } from '../providers/file-provider';
import { withDefaultExtension } from '../utils/file-language';
import {
  diskOf,
  isOnDisk,
  isShown,
  markDisk,
  queued,
  readDisk,
  setPlace,
  track,
  type TrackedFile,
} from '../utils/disk-sync';
import { ONLY_IN_BROWSER, reportFailure } from '../utils/save-error';

/** Forget the message about a file, unless the page has another project now. */
function clearError(server: FileProvider, path: string): void {
  if (isShown(server)) usePlaygroundStore.getState().setFileError(path, null);
}

/** Show a file which is still on the disk, when its name is free on the page. */
function showFromDisk(server: FileProvider, path: string, content: string): void {
  const { files, activeFile, addFile, setActiveFile } = usePlaygroundStore.getState();
  if (!isShown(server) || files.some((f) => f.path === path)) return;
  addFile(path, content);
  setActiveFile(activeFile);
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
  if (action === 'restore' && file.disk !== null && isOnDisk(server, file.disk)) {
    if (diskOf(server)[file.disk] === content) markSent(file.id, send);
    return;
  }
  try {
    await server.createFile(path, content);
    setPlace(server, file, path);
    markDisk(server, path, content);
    markSent(file.id, send);
  } catch (err) {
    reportFailure(path, action, err, ONLY_IN_BROWSER, server);
  }
}

/** Delete a file. One which is gone already is fine. */
async function removeFromDisk(server: FileProvider, path: string): Promise<void> {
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
  markDisk(server, path, null);
}

/** Take a rename back, but only of the file it was made for. Returns whether it worked. */
function undoRename(file: TrackedFile, newPath: string, target: string): boolean {
  const { files, fileIds, renameFile } = usePlaygroundStore.getState();
  if (fileIds[newPath] !== file.id || files.some((f) => f.path === target)) return false;
  renameFile(newPath, target);
  file.undoneTo = target;
  return true;
}

/** The new name could not be created. Give the file its old name back, or say what is left. */
function renameFailed(
  server: FileProvider,
  file: TrackedFile,
  source: string | null,
  target: string,
  newPath: string,
  content: string,
  err: unknown
): void {
  file.renameError = err;
  const { fileIds, markUnsent } = usePlaygroundStore.getState();
  let undone = false;
  if (isShown(server)) {
    // A later rename or delete of the file waits, and does what is right for it
    const isRenamed = fileIds[newPath] !== file.id && Object.values(fileIds).includes(file.id);
    if (file.isDeleted || isRenamed) return;
    if (source !== null && content !== diskOf(server)[source]) markUnsent(file.id);
    undone = undoRename(file, newPath, target);
  }
  const left = source === null ? ONLY_IN_BROWSER : 'On the disk it keeps its old name.';
  const consequence = undone ? 'The file keeps its old name.' : left;
  reportFailure(target, 'rename', err, consequence, server);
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
  const source = file.disk !== null && isOnDisk(server, file.disk) ? file.disk : null;
  const target = source ?? oldPath;
  file.undoneTo = undefined;
  clearError(server, oldPath);
  if (source === newPath) return;
  try {
    await server.createFile(newPath, content);
  } catch (err) {
    renameFailed(server, file, source, target, newPath, content, err);
    return;
  }
  setPlace(server, file, newPath);
  file.renameError = undefined;
  markDisk(server, newPath, content);
  usePlaygroundStore.getState().markSent(file.id, send);
  if (source === null) return;

  const before = diskOf(server)[source] ?? content;
  try {
    await removeFromDisk(server, source);
  } catch (err) {
    showFromDisk(server, source, before);
    const consequence = `It was copied to ${newPath}, so both files are on the disk now.`;
    reportFailure(source, 'remove', err, consequence, server);
  }
}

async function deleteOnServer(
  server: FileProvider,
  file: TrackedFile,
  removed: DeletedFile
): Promise<void> {
  const { path } = removed.file;
  const source = file.disk;
  clearError(server, path);
  if (source === null || !isOnDisk(server, source)) return;
  if (source !== path) {
    if (!file.isDeleted) return;
    // The rename to this name has failed. The user did not agree to lose the original
    showFromDisk(server, source, diskOf(server)[source]!);
    file.disk = null;
    const consequence = 'So it was not deleted and is still on the disk.';
    reportFailure(source, 'rename', file.renameError, consequence, server);
    return;
  }
  try {
    await removeFromDisk(server, path);
    file.disk = null;
  } catch (err) {
    file.isDeleted = false;
    if (isShown(server)) usePlaygroundStore.getState().restoreFile(removed);
    reportFailure(path, 'delete', err, 'The file is still there.', server);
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
      if (provider && isNotLoaded(oldPath, 'rename')) return null;

      const tracked = provider ? track(provider, oldPath) : null;
      rename(oldPath, newPath);
      if (provider && tracked) {
        tracked.names.add(newPath);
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
