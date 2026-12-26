import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook, screen, fireEvent } from '@testing-library/react';
import { selectShowFileTree, usePlaygroundStore } from '../../store';
import { FileTree } from '../FileTree';
import { useFileActions } from '../../hooks/useFileActions';
import type { FileProvider } from '../../providers/file-provider';

const FILES = [
  { path: 'project.prs', content: 'one' },
  { path: 'lib/util.prs', content: 'two' },
];

function mockProvider(): FileProvider {
  return {
    listFiles: vi.fn(),
    readFile: vi.fn(),
    writeFile: vi.fn(),
    createFile: vi.fn().mockResolvedValue(undefined),
    deleteFile: vi.fn().mockResolvedValue(undefined),
    isReadOnly: false,
  };
}

function paths(): string[] {
  return usePlaygroundStore.getState().files.map((f) => f.path);
}

function rename(path: string, value: string, key: 'Enter' | 'Escape' = 'Enter'): void {
  fireEvent.click(screen.getByRole('button', { name: `Rename ${path}` }));
  const input = screen.getByRole('textbox', { name: `New name for ${path}` });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key });
}

describe('FileTree', () => {
  const initial = usePlaygroundStore.getState();

  beforeEach(() => {
    usePlaygroundStore.setState(initial, true);
    usePlaygroundStore.getState().setFiles(FILES);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes a file and brings it back with Undo', () => {
    usePlaygroundStore.getState().setEntryFile('lib/util.prs');
    render(<FileTree />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete lib/util.prs' }));

    expect(paths()).toEqual(['project.prs']);
    expect(usePlaygroundStore.getState().entryFile).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Deleted lib/util.prs.');
    // The last file cannot be deleted
    expect(screen.queryByRole('button', { name: 'Delete project.prs' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    const state = usePlaygroundStore.getState();
    expect(state.files).toEqual(FILES);
    expect(state.activeFile).toBe('lib/util.prs');
    expect(state.entryFile).toBe('lib/util.prs');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('focuses the rename field and Undo when they appear, and not again on a render', () => {
    render(<FileTree />);

    fireEvent.click(screen.getByRole('button', { name: 'Rename project.prs' }));
    const input = screen.getByRole('textbox', { name: 'New name for project.prs' });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: 'Delete lib/util.prs' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus();
    const other = screen.getByRole('button', { name: 'Rename project.prs' });
    other.focus();
    act(() => usePlaygroundStore.setState({ openTabs: [] }));

    expect(other).toHaveFocus();
  });

  it('renames a file and keeps the focus on it', () => {
    render(<FileTree />);

    rename('lib/util.prs', 'lib/helpers');

    expect(paths()).toEqual(['project.prs', 'lib/helpers.prs']);
    expect(screen.getByRole('button', { name: 'helpers.prs' })).toHaveFocus();
  });

  it('keeps a known extension and ignores Escape and names in use', () => {
    render(<FileTree />);

    rename('lib/util.prs', 'lib/check.mjs');
    rename('project.prs', 'other.prs', 'Escape');
    rename('project.prs', 'lib/check.mjs');

    expect(paths()).toEqual(['project.prs', 'lib/check.mjs']);
  });

  it('opens a file on click, renames on double click and submits when the input loses focus', () => {
    render(<FileTree />);
    const row = () => screen.getByRole('button', { name: 'util.prs' });

    fireEvent.click(row());
    expect(usePlaygroundStore.getState().activeFile).toBe('lib/util.prs');

    fireEvent.doubleClick(row());
    const input = screen.getByRole('textbox', { name: 'New name for lib/util.prs' });
    fireEvent.change(input, { target: { value: 'lib/helpers.prs' } });
    fireEvent.keyDown(input, { key: 'a' });
    fireEvent.blur(input);

    expect(paths()).toEqual(['project.prs', 'lib/helpers.prs']);
  });

  it('renames nothing for an empty name, an unknown file or without a deleted file', () => {
    const { result } = renderHook(() => useFileActions());

    expect(result.current.renameFile('project.prs', '  ')).toBeNull();
    expect(result.current.renameFile('gone.prs', 'new.prs')).toBeNull();
    result.current.restoreFile();

    expect(usePlaygroundStore.getState().files).toEqual(FILES);
  });

  it('dims the files which have no open tab', () => {
    usePlaygroundStore.getState().closeTab('lib/util.prs');
    render(<FileTree />);

    const row = screen.getByRole('button', { name: 'util.prs' }).parentElement;

    expect(row).toHaveClass('text-gray-500');
  });

  it('keeps the last file and does not restore a path which is in use again', () => {
    const store = () => usePlaygroundStore.getState();

    store().removeFile('gone.prs');
    expect(store().deleted).toBeNull();
    store().removeFile('lib/util.prs');
    store().removeFile('project.prs');
    expect(paths()).toEqual(['project.prs']);

    // The server reported the file again before the user pressed Undo
    store().addFile('lib/util.prs', 'from disk');
    store().restoreFile();

    expect(store().files).toHaveLength(2);
    expect(store().files[1]?.content).toBe('from disk');
    expect(store().deleted).toBeNull();
  });

  it('shows the tree for more than one file until the user chooses', () => {
    expect(selectShowFileTree(usePlaygroundStore.getState())).toBe(true);

    usePlaygroundStore.getState().setShowFileTree(false);

    expect(selectShowFileTree(usePlaygroundStore.getState())).toBe(false);
  });

  it('asks before it deletes a file of a connected server, and restores it there', async () => {
    const provider = mockProvider();
    vi.mocked(provider.readFile).mockResolvedValue('two');
    usePlaygroundStore.setState({ saved: { 'lib/util.prs': 'two' } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    render(<FileTree provider={provider} />);
    const remove = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Delete lib/util.prs' }));

    remove();
    expect(paths()).toHaveLength(2);
    expect(provider.deleteFile).not.toHaveBeenCalled();

    remove();
    expect(confirm).toHaveBeenLastCalledWith('Delete lib/util.prs from disk?');
    await vi.waitFor(() => expect(provider.deleteFile).toHaveBeenCalledWith('lib/util.prs'));

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() => expect(provider.createFile).toHaveBeenCalledWith('lib/util.prs', 'two'));
  });

  it('does not add a file twice when the server reports it as created', () => {
    usePlaygroundStore.getState().addFile('lib/util.prs', 'changed');

    const state = usePlaygroundStore.getState();
    expect(state.files).toHaveLength(2);
    expect(state.files[1]?.content).toBe('changed');
    expect(state.activeFile).toBe('project.prs');
  });
});
