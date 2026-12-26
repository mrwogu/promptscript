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

/** Apply `?e=` or `?s=` of the address to the store. */
function loadFromUrl(): void {
  const { setFiles, setActiveFormatter, setConfig, setNotice } = usePlaygroundStore.getState();
  const url = new URL(window.location.href);
  const notes: string[] = [];

  const exampleId = getExampleIdFromUrl();
  if (exampleId !== null) {
    const example = EXAMPLES.find((candidate) => candidate.id === exampleId);
    if (example) {
      applyExample(example);
      const formatter = url.searchParams.get('f');
      if (formatter && isKnownTarget(formatter)) setActiveFormatter(formatter);
      return;
    }
    notes.push(`There is no example "${exampleId}". Open Examples to choose one.`);
  }

  const state = loadStateFromUrl();
  if (state && state.files.length > 0) {
    setFiles(state.files);
    // Every link names its first file by default, so only another one is a choice
    const { entry } = state;
    if (entry !== state.files[0]?.path && state.files.some((f) => f.path === entry)) {
      usePlaygroundStore.getState().setEntryFile(entry!);
    }
    if (state.formatter) {
      setActiveFormatter(state.formatter);
    }
    if (state.config) {
      setConfig(mergeConfigWithDefaults(state.config));
    }
    if (state.ignored.length > 0) {
      notes.push(
        `Some settings of the shared link are not supported and were ignored: ${state.ignored.join(', ')}.`
      );
    }
  } else if (url.searchParams.has('s')) {
    notes.push('The shared link could not be read. It may be cut off.');
  }

  if (notes.length > 0) setNotice(notes.join(' '));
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
