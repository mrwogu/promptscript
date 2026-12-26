import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { compile } from '@promptscript/browser-compiler';
import { useUrlState } from '../useUrlState';
import { useCompiler } from '../useCompiler';
import { usePlaygroundStore } from '../../store';
import { decodeState, encodeState, getEncodedState } from '../../utils/share';

vi.mock('@promptscript/browser-compiler', () => ({
  compile: vi.fn().mockResolvedValue({
    success: true,
    outputs: new Map(),
    errors: [],
    warnings: [],
    stats: { resolveTime: 0, validateTime: 0, formatTime: 0, totalTime: 0 },
  }),
}));

const FILES = [
  { path: 'project.prs', content: 'one' },
  { path: 'service.prs', content: 'two' },
];

describe('useUrlState entry file', () => {
  const initial = usePlaygroundStore.getState();

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    usePlaygroundStore.setState(initial, true);
  });

  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  it('opens and compiles the entry file of a shared link and keeps it in the link', async () => {
    window.history.replaceState(null, '', `/?s=${encodeState(FILES, undefined, 'service.prs')}`);

    renderHook(() => {
      useUrlState();
      useCompiler();
    });
    await act(() => vi.advanceTimersByTimeAsync(1000));

    expect(usePlaygroundStore.getState().activeFile).toBe('service.prs');
    expect(vi.mocked(compile).mock.lastCall?.[1]).toBe('service.prs');
    const saved = getEncodedState(new URL(window.location.href));
    expect(decodeState(saved!)?.entry).toBe('service.prs');
  });

  it('leaves the choice to the compiler when the link names its first file', async () => {
    window.history.replaceState(null, '', `/?s=${encodeState(FILES)}`);

    renderHook(() => useUrlState());

    expect(usePlaygroundStore.getState().entryFile).toBeNull();
    expect(usePlaygroundStore.getState().activeFile).toBe('project.prs');
  });

  it('keeps a chosen entry which a deleted file left first', () => {
    const { setFiles, setEntryFile, deleteFile } = usePlaygroundStore.getState();
    setFiles(FILES);
    setEntryFile('service.prs');
    deleteFile('project.prs');
    const { files, entryFile } = usePlaygroundStore.getState();
    window.history.replaceState(null, '', `/?s=${encodeState(files, undefined, entryFile!)}`);
    usePlaygroundStore.setState(initial, true);

    renderHook(() => useUrlState());

    expect(usePlaygroundStore.getState().entryFile).toBe('service.prs');
  });
});
