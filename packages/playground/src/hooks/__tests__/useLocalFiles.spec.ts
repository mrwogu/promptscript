import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePlaygroundStore, type PlaygroundConfig } from '../../store';
import { useLocalFiles, applyProjectConfig } from '../useLocalFiles';
import { FileChangeError } from '../../providers/file-provider';

const mockListFiles = vi
  .fn()
  .mockResolvedValue([{ path: 'test.prs', size: 10, modified: '2026-01-01' }]);
const mockReadFile = vi.fn().mockResolvedValue('@identity Test');
const mockWriteFile = vi.fn().mockResolvedValue(undefined);

vi.mock('../../providers/local-file-provider', () => {
  class LocalFileProvider {
    listFiles = mockListFiles;
    readFile = mockReadFile;
    writeFile = mockWriteFile;
    close = vi.fn();
  }
  return { LocalFileProvider };
});

describe('useLocalFiles', () => {
  const mockOnFileEvent = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    usePlaygroundStore.setState({
      files: [],
      activeFile: '',
    });
  });

  it('loads files from server when connected', async () => {
    renderHook(() => useLocalFiles('localhost:3000', mockOnFileEvent));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const state = usePlaygroundStore.getState();
    expect(state.files).toHaveLength(1);
    expect(state.files[0]?.path).toBe('test.prs');
  });

  it('does not overwrite state when provider changes during pending load', async () => {
    // First provider's listFiles returns a deferred promise
    let resolveFirstLoad!: (value: unknown[]) => void;
    const firstLoadPromise = new Promise<unknown[]>((resolve) => {
      resolveFirstLoad = resolve;
    });

    mockListFiles.mockReturnValueOnce(firstLoadPromise);
    mockListFiles.mockResolvedValueOnce([{ path: 'fresh.prs', size: 5, modified: '2026-01-01' }]);
    mockReadFile.mockResolvedValue('fresh content');

    const { rerender } = renderHook(
      ({ host }: { host: string }) => useLocalFiles(host, mockOnFileEvent),
      { initialProps: { host: 'localhost:3000' } }
    );

    // Wait for the first provider's listFiles to be called
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // Change to a different server - creates new provider
    rerender({ host: 'localhost:3001' });

    // Let the second provider load
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // Now resolve the first (stale) provider's listFiles
    await act(async () => {
      resolveFirstLoad([{ path: 'stale.prs', size: 5, modified: '2026-01-01' }]);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    // Store should contain the fresh provider's files, not the stale ones
    const state = usePlaygroundStore.getState();
    expect(state.files.some((f) => f.path === 'stale.prs')).toBe(false);
    expect(state.files.some((f) => f.path === 'fresh.prs')).toBe(true);
  });

  it('does not load files when serverHost is null', () => {
    renderHook(() => useLocalFiles(null, mockOnFileEvent));

    const state = usePlaygroundStore.getState();
    expect(state.files).toHaveLength(0);
  });

  it('provides a saveFile function', async () => {
    const { result } = renderHook(() => useLocalFiles('localhost:3000', mockOnFileEvent));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(result.current.saveFile).toBeInstanceOf(Function);
  });

  it('handles file:changed event by updating store', async () => {
    usePlaygroundStore.setState({
      files: [{ path: 'test.prs', content: 'original' }],
      activeFile: 'test.prs',
    });

    let capturedHandler: ((event: { type: string; path: string }) => void) | null = null;
    const mockOnFileEventCapture = vi.fn((handler) => {
      capturedHandler = handler;
    });

    renderHook(() => useLocalFiles('localhost:3000', mockOnFileEventCapture));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    await act(async () => {
      capturedHandler?.({ type: 'file:changed', path: 'test.prs' });
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const state = usePlaygroundStore.getState();
    expect(state.files.some((f) => f.path === 'test.prs')).toBe(true);
  });

  it('handles file:created event by adding to store', async () => {
    let capturedHandler: ((event: { type: string; path: string }) => void) | null = null;
    const mockOnFileEventCapture = vi.fn((handler) => {
      capturedHandler = handler;
    });

    renderHook(() => useLocalFiles('localhost:3000', mockOnFileEventCapture));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    await act(async () => {
      capturedHandler?.({ type: 'file:created', path: 'new.prs' });
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const state = usePlaygroundStore.getState();
    expect(state.files.some((f) => f.path === 'new.prs')).toBe(true);
  });

  it('handles file:deleted event by removing from store', async () => {
    usePlaygroundStore.setState({
      files: [{ path: 'test.prs', content: 'content' }],
      activeFile: 'test.prs',
      // Nothing is left from an earlier connection
      saved: null,
    });

    let capturedHandler: ((event: { type: string; path: string }) => void) | null = null;
    const mockOnFileEventCapture = vi.fn((handler) => {
      capturedHandler = handler;
    });

    renderHook(() => useLocalFiles('localhost:3000', mockOnFileEventCapture));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    mockReadFile.mockRejectedValueOnce(new FileChangeError('gone', 'missing', 'File not found'));
    await act(async () => {
      capturedHandler?.({ type: 'file:deleted', path: 'test.prs' });
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    const state = usePlaygroundStore.getState();
    expect(state.files.some((f) => f.path === 'test.prs')).toBe(false);
  });

  it.each(['file:changed', 'file:created', 'file:deleted'])(
    'ignores a %s event of the project config',
    async (type) => {
      // Arrange
      const files = [{ path: 'promptscript.yaml', content: 'original' }];
      const onEvent = vi.fn();
      renderHook(() => useLocalFiles('localhost:3000', onEvent));
      await act(async () => {});
      usePlaygroundStore.setState({ files });
      mockReadFile.mockClear();

      // Act
      await act(async () => {
        await onEvent.mock.calls[0]?.[0]({ type, path: 'promptscript.yaml' });
      });

      // Assert
      expect(mockReadFile).not.toHaveBeenCalled();
      expect(usePlaygroundStore.getState().files).toEqual(files);
    }
  );

  it.each(['file:changed', 'file:created'])(
    'logs a file that cannot be read on %s',
    async (type) => {
      // Arrange
      const onEvent = vi.fn();
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      renderHook(() => useLocalFiles('localhost:3000', onEvent));
      await act(async () => {});
      const failure = new Error('Forbidden');
      mockReadFile.mockRejectedValueOnce(failure);

      // Act
      await act(async () => {
        await onEvent.mock.calls[0]?.[0]({ type, path: 'other.prs' });
      });

      // Assert
      expect(log).toHaveBeenCalledWith('Failed to sync load to server:', failure);
      expect(usePlaygroundStore.getState().files.map((f) => f.path)).toEqual(['test.prs']);
      log.mockRestore();
    }
  );

  it('saveFile is a no-op when provider is null', async () => {
    const { result } = renderHook(() => useLocalFiles(null, mockOnFileEvent));

    await act(async () => {
      await result.current.saveFile('test.prs', 'content');
    });

    expect(mockWriteFile).not.toHaveBeenCalled();
  });

  it('saveFile writes to provider', async () => {
    const { result } = renderHook(() => useLocalFiles('localhost:3000', mockOnFileEvent));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    await act(async () => {
      await result.current.saveFile('test.prs', 'updated content');
    });

    expect(mockWriteFile).toHaveBeenCalledWith('test.prs', 'updated content');
  });
});

const DEFAULT_CONFIG: PlaygroundConfig = {
  targets: {
    github: { enabled: true, version: 'full' },
    claude: { enabled: true, version: 'full' },
    cursor: { enabled: true, version: 'standard' },
    antigravity: { enabled: true, version: 'frontmatter' },
    factory: { enabled: false, version: 'simple' },
    opencode: { enabled: false, version: 'full' },
    gemini: { enabled: false, version: 'full' },
    windsurf: { enabled: false },
    cline: { enabled: false },
    roo: { enabled: false },
    codex: { enabled: false },
    continue: { enabled: false },
    augment: { enabled: false },
    goose: { enabled: false },
    kilo: { enabled: false },
    amp: { enabled: false },
    trae: { enabled: false },
    junie: { enabled: false },
    kiro: { enabled: false },
    cortex: { enabled: false },
    crush: { enabled: false },
    'command-code': { enabled: false },
    kode: { enabled: false },
    mcpjam: { enabled: false },
    'mistral-vibe': { enabled: false },
    mux: { enabled: false },
    openhands: { enabled: false },
    pi: { enabled: false },
    qoder: { enabled: false },
    'qwen-code': { enabled: false },
    zencoder: { enabled: false },
    neovate: { enabled: false },
    pochi: { enabled: false },
    adal: { enabled: false },
    iflow: { enabled: false },
    openclaw: { enabled: false },
    codebuddy: { enabled: false },
  },
  formatting: {
    tabWidth: 2,
    proseWrap: 'preserve',
    printWidth: 80,
  },
  envVars: {},
};

describe('applyProjectConfig', () => {
  describe('targets', () => {
    it('enables only the listed string targets and disables all others', () => {
      // Arrange
      const projectConfig = { targets: ['claude', 'github'] };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.targets.claude.enabled).toBe(true);
      expect(result.targets.github.enabled).toBe(true);
      expect(result.targets.cursor.enabled).toBe(false);
      expect(result.targets.antigravity.enabled).toBe(false);
      expect(result.targets.factory.enabled).toBe(false);
    });

    it('applies version and convention from object targets', () => {
      // Arrange
      const projectConfig = {
        targets: [{ claude: { version: 'lite', convention: 'xml' } }],
      };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.targets.claude.enabled).toBe(true);
      expect(result.targets.claude.version).toBe('lite');
      expect(result.targets.claude.convention).toBe('xml');
    });

    it('applies Factory rules mode from project config', () => {
      const projectConfig = {
        targets: [
          {
            factory: {
              version: 'multifile',
              rulesMode: 'split' as const,
            },
          },
        ],
      };

      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      expect(result.targets.factory).toMatchObject({
        enabled: true,
        version: 'multifile',
        rulesMode: 'split',
      });
    });

    it.each([{ targets: ['factory'] }, { targets: [{ factory: { version: 'full' } }] }])(
      'resets omitted Factory rules mode to monolith',
      (projectConfig) => {
        const current: PlaygroundConfig = {
          ...DEFAULT_CONFIG,
          targets: {
            ...DEFAULT_CONFIG.targets,
            factory: {
              ...DEFAULT_CONFIG.targets.factory,
              enabled: true,
              rulesMode: 'split',
            },
          },
        };

        const result = applyProjectConfig(current, projectConfig);

        expect(result.targets.factory.rulesMode).toBe('monolith');
      }
    );

    it('handles mixed string and object targets', () => {
      // Arrange
      const projectConfig = {
        targets: ['cursor', { github: { version: 'multifile' } }],
      };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.targets.cursor.enabled).toBe(true);
      expect(result.targets.cursor.version).toBe('standard'); // preserved from current
      expect(result.targets.github.enabled).toBe(true);
      expect(result.targets.github.version).toBe('multifile');
      expect(result.targets.claude.enabled).toBe(false);
      expect(result.targets.antigravity.enabled).toBe(false);
    });

    it('does not change config when targets array is empty', () => {
      // Arrange
      const projectConfig = { targets: [] };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.targets).toEqual(DEFAULT_CONFIG.targets);
    });

    it('does not change targets when targets property is absent', () => {
      // Arrange
      const projectConfig = {};

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.targets).toEqual(DEFAULT_CONFIG.targets);
    });

    it('ignores object target entries for unknown formatter names', () => {
      // Arrange
      const projectConfig = {
        targets: [{ unknownTool: { version: 'v1' } }],
      };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert — all known targets should be disabled (targets list processed but unknown key skipped)
      expect(result.targets.claude.enabled).toBe(false);
      expect(result.targets.github.enabled).toBe(false);
    });

    it('does not apply version when settings.version is absent', () => {
      // Arrange
      const projectConfig = {
        targets: [{ claude: { convention: 'markdown' } }],
      };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.targets.claude.enabled).toBe(true);
      expect(result.targets.claude.version).toBe('full'); // preserved from current
      expect(result.targets.claude.convention).toBe('markdown');
    });

    it('does not apply convention when settings.convention is absent', () => {
      // Arrange
      const projectConfig = {
        targets: [{ github: { version: 'minimal' } }],
      };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.targets.github.enabled).toBe(true);
      expect(result.targets.github.version).toBe('minimal');
      expect(result.targets.github.convention).toBeUndefined();
    });
  });

  describe('formatting', () => {
    it('overrides all formatting fields when all are provided', () => {
      // Arrange
      const projectConfig = {
        formatting: { tabWidth: 4, proseWrap: 'always', printWidth: 120 },
      };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.formatting.tabWidth).toBe(4);
      expect(result.formatting.proseWrap).toBe('always');
      expect(result.formatting.printWidth).toBe(120);
    });

    it('only overrides tabWidth when only tabWidth is provided', () => {
      // Arrange
      const projectConfig = { formatting: { tabWidth: 4 } };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.formatting.tabWidth).toBe(4);
      expect(result.formatting.proseWrap).toBe('preserve'); // unchanged
      expect(result.formatting.printWidth).toBe(80); // unchanged
    });

    it('only overrides proseWrap when only proseWrap is provided', () => {
      // Arrange
      const projectConfig = { formatting: { proseWrap: 'never' } };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.formatting.tabWidth).toBe(2); // unchanged
      expect(result.formatting.proseWrap).toBe('never');
      expect(result.formatting.printWidth).toBe(80); // unchanged
    });

    it('only overrides printWidth when only printWidth is provided', () => {
      // Arrange
      const projectConfig = { formatting: { printWidth: 100 } };

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.formatting.tabWidth).toBe(2); // unchanged
      expect(result.formatting.proseWrap).toBe('preserve'); // unchanged
      expect(result.formatting.printWidth).toBe(100);
    });

    it('does not change formatting when formatting property is absent', () => {
      // Arrange
      const projectConfig = {};

      // Act
      const result = applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(result.formatting).toEqual(DEFAULT_CONFIG.formatting);
    });
  });

  describe('immutability', () => {
    it('does not mutate the input config', () => {
      // Arrange
      const projectConfig = {
        targets: ['cursor'],
        formatting: { tabWidth: 4 },
      };
      const originalTargets = { ...DEFAULT_CONFIG.targets };
      const originalFormatting = { ...DEFAULT_CONFIG.formatting };

      // Act
      applyProjectConfig(DEFAULT_CONFIG, projectConfig);

      // Assert
      expect(DEFAULT_CONFIG.targets).toEqual(originalTargets);
      expect(DEFAULT_CONFIG.formatting).toEqual(originalFormatting);
    });
  });
});
