/**
 * Hook for managing URL state synchronization.
 */

import { useEffect, useState, useRef, useCallback } from 'react';
import { isKnownTarget } from '@promptscript/core';
import { usePlaygroundStore } from '../store';
import { EXAMPLES, applyExample } from '../components/ExampleGallery';
import {
  loadStateFromUrl,
  updateUrlState,
  copyShareUrl,
  getExampleIdFromUrl,
  mergeConfigWithDefaults,
  type ShareableState,
} from '../utils/share';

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
  const entryFile = usePlaygroundStore((s) => s.entryFile);

  return useCallback(
    () => copyShareUrl(files, activeFormatter, entryFile ?? undefined, config),
    [files, activeFormatter, entryFile, config]
  );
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
function openEntry({ files, entry, chosen }: ShareableState): void {
  if ((chosen === true || entry !== files[0]?.path) && files.some((f) => f.path === entry)) {
    usePlaygroundStore.getState().setEntryFile(entry!);
  }
}

/** Load the state of `?s=`. Returns what the user should know about it. */
function loadSharedState(): string[] {
  const { setFiles, setActiveFormatter, setConfig } = usePlaygroundStore.getState();
  const state = loadStateFromUrl();
  if (!state || state.files.length === 0) {
    return new URL(window.location.href).searchParams.has('s')
      ? ['The shared link could not be read. It may be cut off.']
      : [];
  }

  setFiles(state.files);
  openEntry(state);
  if (state.formatter) {
    setActiveFormatter(state.formatter);
  }
  if (state.config) {
    setConfig(mergeConfigWithDefaults(state.config));
  }
  return state.ignored.length > 0
    ? [
        `Some settings of the shared link are not supported and were ignored: ${state.ignored.join(', ')}.`,
      ]
    : [];
}

/** Apply `?e=` or `?s=` of the address to the store. */
function loadFromUrl(): void {
  const notes: string[] = [];

  const exampleId = getExampleIdFromUrl();
  if (exampleId !== null) {
    if (loadExample(exampleId)) return;
    notes.push(`There is no example "${exampleId}". Open Examples to choose one.`);
  }
  notes.push(...loadSharedState());

  if (notes.length > 0) usePlaygroundStore.getState().setNotice(notes.join(' '));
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
  const handleShare = useShare();

  // Load state from URL on mount
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;

    if (serverParam) return;
    loadFromUrl();
  }, []);

  // Sync state to URL (debounced)
  useEffect(() => {
    if (!initialLoadRef.current) return;
    if (serverParam) return;

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      updateUrlState(files, activeFormatter, entryFile ?? undefined, config);
    }, 1000);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [files, activeFormatter, entryFile, config]);

  const clearServerParam = useCallback(() => {
    setServerParam(null);
  }, []);

  return { handleShare, serverParam, clearServerParam };
}
