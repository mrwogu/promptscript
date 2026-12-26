import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { compile, type CompileResult } from '@promptscript/browser-compiler';
import { useCompiler } from '../useCompiler';
import { usePlaygroundStore } from '../../store';

vi.mock('@promptscript/browser-compiler', () => ({ compile: vi.fn() }));

const result = (totalTime: number): CompileResult => ({
  success: true,
  outputs: new Map(),
  errors: [],
  warnings: [],
  stats: { resolveTime: 0, validateTime: 0, formatTime: 0, totalTime },
});

describe('useCompiler order', () => {
  it('keeps the result of the newest compile when an older one ends later', async () => {
    const finish: Array<(value: CompileResult) => void> = [];
    vi.mocked(compile).mockImplementation(
      () => new Promise<CompileResult>((resolve) => finish.push(resolve))
    );
    renderHook(() => useCompiler());

    // As a shared link with a setting does right after the first compile started
    act(() => usePlaygroundStore.getState().setFormatting({ printWidth: 100 }));
    expect(finish).toHaveLength(2);

    await act(async () => finish[1]!(result(2)));
    await act(async () => finish[0]!(result(1)));

    const state = usePlaygroundStore.getState();
    expect(state.compileResult?.stats.totalTime).toBe(2);
    expect(state.isCompiling).toBe(false);
  });

  it('stops the spinner when all targets are turned off during a compile', () => {
    vi.mocked(compile).mockImplementation(() => new Promise<CompileResult>(() => {}));
    renderHook(() => useCompiler());
    expect(usePlaygroundStore.getState().isCompiling).toBe(true);

    act(() => {
      const { config, setConfig } = usePlaygroundStore.getState();
      const targets = Object.fromEntries(
        Object.entries(config.targets).map(([name, settings]) => [
          name,
          { ...settings, enabled: false },
        ])
      );
      setConfig({ ...config, targets: targets as typeof config.targets });
    });

    expect(usePlaygroundStore.getState().isCompiling).toBe(false);
  });
});
