import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LATEST_SYNTAX_VERSION } from '@promptscript/core';
import { usePlaygroundStore } from '../../store';
import { FileTabs } from '../FileTabs';
import type { FileProvider } from '../../providers/file-provider';

describe('FileTabs', () => {
  beforeEach(() => {
    usePlaygroundStore.setState({
      files: [{ path: 'test.prs', content: '@identity Test' }],
      openTabs: ['test.prs'],
      activeFile: 'test.prs',
      showFileTree: false,
      saved: { 'test.prs': '@identity Test' },
    });
  });

  it('syncs rename to server via provider createFile and deleteFile', async () => {
    const mockCreateFile = vi.fn().mockResolvedValue(undefined);
    const mockDeleteFile = vi.fn().mockResolvedValue(undefined);
    const mockProvider: FileProvider = {
      listFiles: vi.fn(),
      readFile: vi.fn().mockResolvedValue('@identity Test'),
      writeFile: vi.fn(),
      createFile: mockCreateFile,
      deleteFile: mockDeleteFile,
      isReadOnly: false,
    };

    render(<FileTabs provider={mockProvider} />);

    // Double-click on the file tab to enter rename mode
    const fileTab = screen.getByText('test.prs');
    fireEvent.doubleClick(fileTab);

    // Find the input and change the name
    const input = screen.getByDisplayValue('test.prs');
    fireEvent.change(input, { target: { value: 'renamed.prs' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    // Wait for async provider calls to complete
    await vi.waitFor(() => {
      expect(mockDeleteFile).toHaveBeenCalledWith('test.prs');
    });

    expect(mockCreateFile).toHaveBeenCalledWith('renamed.prs', '@identity Test');

    // Verify store was also updated
    const state = usePlaygroundStore.getState();
    expect(state.files.some((f) => f.path === 'renamed.prs')).toBe(true);
    expect(state.files.some((f) => f.path === 'test.prs')).toBe(false);
  });

  it('only renames in store when no provider is connected', () => {
    render(<FileTabs />);

    const fileTab = screen.getByText('test.prs');
    fireEvent.doubleClick(fileTab);

    const input = screen.getByDisplayValue('test.prs');
    fireEvent.change(input, { target: { value: 'renamed.prs' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const state = usePlaygroundStore.getState();
    expect(state.files.some((f) => f.path === 'renamed.prs')).toBe(true);
    expect(state.files.some((f) => f.path === 'test.prs')).toBe(false);
  });

  it('logs error when provider sync fails during rename', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockProvider: FileProvider = {
      listFiles: vi.fn(),
      readFile: vi.fn().mockResolvedValue('@identity Test'),
      writeFile: vi.fn(),
      createFile: vi.fn().mockRejectedValue(new Error('Network error')),
      deleteFile: vi.fn(),
      isReadOnly: false,
    };

    render(<FileTabs provider={mockProvider} />);

    const fileTab = screen.getByText('test.prs');
    fireEvent.doubleClick(fileTab);

    const input = screen.getByDisplayValue('test.prs');
    fireEvent.change(input, { target: { value: 'renamed.prs' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await vi.waitFor(() => {
      expect(consoleSpy).toHaveBeenCalledWith(
        'Failed to sync rename to server:',
        expect.any(Error)
      );
    });

    consoleSpy.mockRestore();
  });

  it('leaves a further new file empty', () => {
    render(<FileTabs />);

    fireEvent.click(screen.getByTitle('Add new file'));

    expect(usePlaygroundStore.getState().files[1]).toEqual({ path: 'new-file.prs', content: '' });
  });

  it('declares the latest syntax in the first new file', () => {
    usePlaygroundStore.setState({ files: [], openTabs: [] });
    render(<FileTabs />);

    fireEvent.click(screen.getByTitle('Add new file'));

    expect(usePlaygroundStore.getState().files[0]?.content).toContain(
      `syntax: "${LATEST_SYNTAX_VERSION}"`
    );
  });
});
