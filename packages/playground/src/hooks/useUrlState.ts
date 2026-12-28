/**
 * Hook for managing URL state synchronization.
 */

import { useEffect, useState, useRef, useCallback } from 'react';
import { isKnownTarget } from '@promptscript/core';
import { DEFAULT_FORMATTER, usePlaygroundStore, type PlaygroundState } from '../store';
import { EXAMPLES, applyExample } from '../components/ExampleGallery';
import {
  loadStateFromUrl,
  updateUrlState,
  copyShareUrl,
  getExampleIdFromUrl,
  mergeConfigWithDefaults,
  generateShareUrl,
  getShareWarnings,
  getEncodedState,
  encodeState,
  decodeState,
  sanitizeState,
  type LoadedState,
} from '../utils/share';
import { loadDraft, saveDraft } from '../utils/draft';
import { openForeignFiles } from '../utils/foreign-files';

function getServerParam(): string | null {
  const url = new URL(window.location.href);
  return url.searchParams.get('server');
}

/**
 * Hook which gives the Share button its action.
 */
export function useShare() {
  const files = usePlaygroundStore((s) => s.files);
  const activeFormatter = usePlaygroundStore((s) => s.activeFormatter);
  const config = usePlaygroundStore((s) => s.config);
  const setNotice = usePlaygroundStore((s) => s.setNotice);
  const entryFile = usePlaygroundStore((s) => s.entryFile);

  return useCallback(async () => {
    const entry = entryFile ?? undefined;
    const success = await copyShareUrl(files, activeFormatter, entry, config);
    if (success) {
      const url = generateShareUrl(files, activeFormatter, entry, config);
      const warnings = getShareWarnings(url, config);
      if (warnings.length > 0) setNotice(warnings.join(' '));
    }
    return success;
  }, [files, activeFormatter, entryFile, config, setNotice]);
}

/** Load the example of `?e=` with the tab of `?f=`. False when there is no such example. */
function loadExample(id: string): boolean {
  const example = EXAMPLES.find((candidate) => candidate.id === id);
  if (!example) return false;

  applyExample(example);
  const formatter = new URL(window.location.href).searchParams.get('f');
  if (formatter && isKnownTarget(formatter)) {
    usePlaygroundStore.getState().setActiveFormatter(formatter);
  }
  return true;
}

/** Every link names its first file by default, so that one is a choice only when marked. */
function openEntry({ files, entry, chosen }: LoadedState): void {
  if ((chosen === true || entry !== files[0]?.path) && files.some((f) => f.path === entry)) {
    usePlaygroundStore.getState().setEntryFile(entry!);
  }
}

/** Put a decoded state into the editor. Returns a note about dropped settings. */
function applyState(state: LoadedState): string[] {
  const { setFiles, setActiveFormatter, setConfig } = usePlaygroundStore.getState();
  setFiles(state.files);
  openEntry(state);
  // A link leaves out the defaults, so nothing may stay from the project before it
  setActiveFormatter(state.formatter ?? DEFAULT_FORMATTER);
  setConfig(mergeConfigWithDefaults(state.config));
  return state.ignored.length > 0
    ? [
        `Some settings of the shared link are not supported and were ignored: ${state.ignored.join(', ')}.`,
      ]
    : [];
}

const RESTORED_NOTE = 'Restored your last work from this browser.';

interface LocalCopy {
  url: string;
  encoded: string;
  state: LoadedState;
}

/** The local copy, checked as a link: it may be older than this playground. */
function readDraft(): LocalCopy | null {
  const draft = loadDraft();
  const state = draft ? decodeState(draft.state) : null;
  return draft && state && state.files.length > 0
    ? { url: draft.url, encoded: draft.state, state: sanitizeState(state) }
    : null;
}

/**
 * Load the state of `#s=` or `?s=`, or the local copy when the address has none.
 * Returns what the user should know about it.
 */
function loadSharedState(copy: LocalCopy | null): string[] {
  const state = loadStateFromUrl();
  if (state && state.files.length > 0) return applyState(state);
  if (getEncodedState(new URL(window.location.href)) !== null) {
    return ['The shared link could not be read. It may be cut off.'];
  }
  if (!copy) return [];

  applyState(copy.state);
  return [RESTORED_NOTE];
}

/** Whether the address names a link or an example which the copy does not match. */
function differsFromAddress({ encoded }: LocalCopy): boolean {
  const linked = getEncodedState(new URL(window.location.href));
  if (linked === null) return getExampleIdFromUrl() !== null;
  // Reading the address turns each "+" of the encoded state into a space
  return linked.replaceAll(' ', '+') !== encoded;
}

/** Load the address, or the local copy when the address has nothing newer. */
function loadFromUrl(): void {
  const { setNotice } = usePlaygroundStore.getState();
  const copy = readDraft();
  const notes: string[] = [];
  setNotice(null);

  // A reload before the address caught up with the last edit
  if (copy?.url === window.location.href) {
    applyState(copy.state);
    // Say why the page does not show what the link or the example holds
    if (differsFromAddress(copy)) setNotice(RESTORED_NOTE);
    return;
  }

  const exampleId = getExampleIdFromUrl();
  if (exampleId !== null) {
    if (loadExample(exampleId)) return;
    notes.push(`There is no example "${exampleId}". Open Examples to choose one.`);
  }
  notes.push(...loadSharedState(copy));

  if (notes.length > 0) setNotice(notes.join(' '));
}

/** The files and config as loaded. They are replaced, not changed, by each edit. */
function snapshot(): Pick<PlaygroundState, 'files' | 'config'> {
  const { files, config } = usePlaygroundStore.getState();
  return { files, config };
}

/**
 * Hook that loads state from URL on mount and syncs changes back.
 * Mount it once, `useShare` is for components which only share.
 */
export function useUrlState() {
  const files = usePlaygroundStore((s) => s.files);
  const activeFormatter = usePlaygroundStore((s) => s.activeFormatter);
  const config = usePlaygroundStore((s) => s.config);
  const entryFile = usePlaygroundStore((s) => s.entryFile);

  const [serverParam, setServerParam] = useState(getServerParam);
  const initialLoadRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only work of the user goes to the local copy, opening a link must not replace it
  const loadedRef = useRef(snapshot());
  const editedRef = useRef(false);
  const unsavedRef = useRef(false);
  // Address of the project in the editor, the location may name the next one already
  const addressRef = useRef('');
  const handleShare = useShare();

  const keepCopy = useCallback((address = window.location.href) => {
    const state = usePlaygroundStore.getState();
    // Files of a `prs serve` project stay on the disk of the user, also after a disconnect
    if (state.server || getServerParam()) return;
    saveDraft({
      url: address,
      state: encodeState(
        state.files,
        state.activeFormatter,
        state.entryFile ?? undefined,
        state.config
      ),
    });
  }, []);

  // Load state from URL on mount
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;

    if (serverParam) return;
    loadFromUrl();
    loadedRef.current = snapshot();
    addressRef.current = window.location.href;
  }, []);

  useEffect(() => {
    if (serverParam) return;

    // A link pasted into the address bar changes only the fragment, without a reload
    const handleHashChange = () => {
      // The load cancels the pending sync
      if (unsavedRef.current) keepCopy(addressRef.current);
      unsavedRef.current = false;
      if (!openForeignFiles(loadFromUrl)) {
        // A reload must not open the link which the user has just refused
        if (addressRef.current) window.history.replaceState(null, '', addressRef.current);
        return;
      }
      addressRef.current = window.location.href;
      loadedRef.current = snapshot();
      editedRef.current = false;
    };
    // The address may be behind the last edit when the page closes
    const handlePageHide = () => {
      if (unsavedRef.current) keepCopy();
    };
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [serverParam, keepCopy]);

  // Sync state to URL (debounced)
  useEffect(() => {
    if (!initialLoadRef.current) return;
    if (serverParam) return;

    const current = snapshot();
    if (current.files !== loadedRef.current.files || current.config !== loadedRef.current.config) {
      editedRef.current = true;
    }
    unsavedRef.current = editedRef.current;

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      updateUrlState(files, activeFormatter, entryFile ?? undefined, config);
      addressRef.current = window.location.href;
      if (editedRef.current) {
        keepCopy();
        unsavedRef.current = false;
      }
    }, 1000);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [files, activeFormatter, entryFile, config, keepCopy]);

  const clearServerParam = useCallback(() => {
    setServerParam(null);
  }, []);

  /** Open the page as if the link had no server. */
  const openWithoutServer = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('server');
    window.history.replaceState(null, '', url.toString());
    setServerParam(null);
    loadFromUrl();
    loadedRef.current = snapshot();
    addressRef.current = window.location.href;
  }, []);

  return { handleShare, serverParam, clearServerParam, openWithoutServer };
}
