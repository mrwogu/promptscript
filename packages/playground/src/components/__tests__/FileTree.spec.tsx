import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { usePlaygroundStore } from '../../store';
import { FileTree } from '../FileTree';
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

  it('asks before it deletes a file of a connected server, and restores it there', () => {
    const provider = mockProvider();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    render(<FileTree provider={provider} />);
    const remove = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Delete lib/util.prs' }));

    remove();
    expect(paths()).toHaveLength(2);
    expect(provider.deleteFile).not.toHaveBeenCalled();

    remove();
    expect(confirm).toHaveBeenLastCalledWith('Delete lib/util.prs from disk?');
    expect(provider.deleteFile).toHaveBeenCalledWith('lib/util.prs');

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(provider.createFile).toHaveBeenCalledWith('lib/util.prs', 'two');
  });

  it('does not add a file twice when the server reports it as created', () => {
    usePlaygroundStore.getState().addFile('lib/util.prs', 'changed');

    const state = usePlaygroundStore.getState();
    expect(state.files).toHaveLength(2);
    expect(state.files[1]?.content).toBe('changed');
    expect(state.activeFile).toBe('project.prs');
  });
});
