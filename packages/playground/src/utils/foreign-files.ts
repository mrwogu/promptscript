import { selectIsOnlyHere, usePlaygroundStore, type FileState } from '../store';
import { askToDrop } from './kept-project';
import { computerOf } from './server-address';
import { canKeepUnsaved, skipUntouched } from './unsaved-copy';

/** Ends the connection which is lost for good. Set while there is one to end. */
let leaveLost: (() => void) | null = null;

export function setLeaveLost(leave: (() => void) | null): void {
  leaveLost = leave;
}

/** Whether the connection is gone, also one which never came. */
export function isDisconnected(): boolean {
  return leaveLost !== null;
}

/** Whether the files of the editor still belong to a server which is gone. */
export function isLeftBehind(): boolean {
  return leaveLost !== null && usePlaygroundStore.getState().saved !== null;
}

const askToReplace = (): boolean =>
  window.confirm('Replace the files in the editor? Unsaved text will be lost.');

const hasOnlyHere = (): boolean => {
  const state = usePlaygroundStore.getState();
  return state.files.some(({ path }) => selectIsOnlyHere(path)(state));
};

/** Ask before the files of a server replace text which would be lost. */
export function mayConnect(host: string): boolean {
  const { saved, server } = usePlaygroundStore.getState();
  // After a lost connection the text here is compared with the disk, not replaced
  if (saved && server && computerOf(server) === computerOf(host)) return true;
  return !hasOnlyHere() || canKeepUnsaved() || askToReplace();
}

/** Ask before other files replace text which would be lost. */
export function mayReplaceFiles(): boolean {
  const { saved } = usePlaygroundStore.getState();
  // After Disconnect the browser keeps what did not reach the disk
  const isLost = hasOnlyHere() && (saved !== null || !canKeepUnsaved());
  return !isLost || askToReplace();
}

/**
 * Put files which are not the project of the server into the editor, for example of a
 * shared link or an example. Every question comes before the first change, so a "no"
 * leaves everything as it is.
 */
export function openForeignFiles(
  files: FileState[],
  open: () => void,
  /** The project which these files make, when it has other settings than the defaults */
  key?: string
): boolean {
  const lost = isLeftBehind();
  if (lost) {
    // The browser keeps the unsaved text, so there is only a question when it cannot
    if (!canKeepUnsaved() && !askToReplace()) return false;
  } else if (!mayReplaceFiles()) {
    return false;
  }
  const replaced = askToDrop(files, key);
  if (!replaced) return false;
  // Other files are not the ones of the server which the address names
  if (lost || new URL(window.location.href).searchParams.has('server')) leaveLost?.();

  const before = usePlaygroundStore.getState();
  open();
  replaced();
  if (before.saved === null || usePlaygroundStore.getState().files === before.files) return true;
  // None of the new files is based on the disk, so a save has to ask
  before.setSaved(null);
  before.setSaved({});
  skipUntouched(usePlaygroundStore.getState().files);
  return true;
}
