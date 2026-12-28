/**
 * A project of `prs serve` never goes into the browser copy. Edits which are made after
 * a disconnect are therefore only in the page, and it has to say so before it closes.
 */
import { usePlaygroundStore, type PlaygroundState } from '../store';
import { hasUnstored, useKeptStore } from './unsaved-copy';

let left: Partial<Pick<PlaygroundState, 'files' | 'config'>> = {};

usePlaygroundStore.subscribe((state, previous) => {
  if (previous.saved !== null && state.saved === null) {
    // What the browser refused to keep at the disconnect is only in the page too
    left = hasUnstored(useKeptStore.getState(), previous)
      ? {}
      : { files: state.files, config: state.config };
  }
});

export const UNKEPT_SENTENCE = 'What you typed here is not stored and will be lost.';
export const UNKEPT_QUESTION = `${UNKEPT_SENTENCE} Go on?`;

/** Text which was typed while the address named a server which is not connected. */
let unkept: PlaygroundState['files'] | null = null;

export function markUnkept(files: PlaygroundState['files']): void {
  unkept = files;
}

/** Whether the editor holds typed text which the browser does not store. */
export function editedAfterDisconnect(): boolean {
  const { server, saved, files, config } = usePlaygroundStore.getState();
  if (files === unkept && saved === null) return true;
  return server !== null && saved === null && (files !== left.files || config !== left.config);
}
