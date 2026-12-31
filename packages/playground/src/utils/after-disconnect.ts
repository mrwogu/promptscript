/**
 * A project of `prs serve` never goes into the browser copy. Edits which are made after
 * a disconnect are therefore only in the page, and it has to say so before it closes.
 */
import { usePlaygroundStore, type PlaygroundState } from '../store';
import { hasUnstored, useKeptStore } from './unsaved-copy';

type Work = Pick<PlaygroundState, 'files' | 'config' | 'entryFile'>;

/** The work as it was at the disconnect. */
let left: Partial<Work> = {};
/** What the browser refused to keep at the disconnect is only in the page too. */
let wasUnstored = false;

usePlaygroundStore.subscribe((state, previous) => {
  if (previous.saved !== null && state.saved === null) {
    const { files, config, entryFile } = state;
    left = { files, config, entryFile };
    wasUnstored = hasUnstored(useKeptStore.getState(), previous);
  }
});

export const UNKEPT_SENTENCE = 'What you typed here is not stored and will be lost.';
export const UNKEPT_QUESTION = `${UNKEPT_SENTENCE} Go on?`;

/** Work which was done while the address named a server which is not connected. */
let unkept: Work | null = null;

export function markUnkept(work: Work): void {
  unkept = work;
}

/** Work the user already agreed to replace when starting a connection. */
let approved: Work | null = null;

export function approveUnkept(): void {
  const { files, config, entryFile } = usePlaygroundStore.getState();
  approved = { files, config, entryFile };
}

export function clearApprovedUnkept(): void {
  approved = null;
}

const isSame = (a: Partial<Work>, b: Work): boolean =>
  a.files === b.files && a.config === b.config && a.entryFile === b.entryFile;

export function isApprovedUnkept(): boolean {
  return approved !== null && isSame(approved, usePlaygroundStore.getState());
}

/** Whether the editor holds work which the browser does not store. */
export function editedAfterDisconnect(): boolean {
  const state = usePlaygroundStore.getState();
  if (state.saved !== null) return false;
  if (unkept && isSame(unkept, state)) return true;
  if (state.server === null) return false;
  // The browser may have taken the text meanwhile
  return (wasUnstored && useKeptStore.getState().unstored) || !isSame(left, state);
}
