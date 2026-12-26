import { useRef, useState } from 'react';
import { usePlaygroundStore } from '../store';
import { useFileActions } from '../hooks/useFileActions';
import { UnsavedMark } from './UnsavedMark';
import type { FileProvider } from '../providers/file-provider';
import { focusOnMount } from '../utils/focus-on-mount';

interface FileTreeProps {
  provider?: FileProvider | null;
}

const ROW_ACTION =
  'px-1 text-gray-500 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus:opacity-100';

function rowColors(isActive: boolean, isOpen: boolean): string {
  if (isActive) return 'bg-ps-surface text-white';
  if (isOpen) return 'text-gray-300 hover:bg-ps-surface/50';
  return 'text-gray-500 hover:bg-ps-surface/50 hover:text-gray-300';
}

export function FileTree({ provider }: Readonly<FileTreeProps>) {
  const files = usePlaygroundStore((s) => s.files);
  const activeFile = usePlaygroundStore((s) => s.activeFile);
  const openTabs = usePlaygroundStore((s) => s.openTabs);
  const openFile = usePlaygroundStore((s) => s.openFile);
  const entryFile = usePlaygroundStore((s) => s.entryFile);
  const deleted = usePlaygroundStore((s) => s.deleted);
  const setShowFileTree = usePlaygroundStore((s) => s.setShowFileTree);
  const { renameFile, deleteFile, restoreFile } = useFileActions(provider);

  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  // The row which gets the focus back after its rename input closes
  const focusPath = useRef<string | null>(null);

  // Group files by directory
  const tree = new Map<string, string[]>();
  for (const file of files) {
    const parts = file.path.split('/');
    if (parts.length > 1) {
      const dir = parts.slice(0, -1).join('/');
      const existing = tree.get(dir) ?? [];
      existing.push(file.path);
      tree.set(dir, existing);
    } else {
      const existing = tree.get('') ?? [];
      existing.push(file.path);
      tree.set('', existing);
    }
  }

  const sortedDirs = [...tree.keys()].sort();

  const startRename = (path: string) => {
    setRenaming(path);
    setName(path);
  };

  const finishRename = (path: string, submit: boolean, byKeyboard: boolean) => {
    const renamed = submit ? renameFile(path, name) : null;
    if (renamed) setShowFileTree(true);
    if (byKeyboard) focusPath.current = renamed ?? path;
    setRenaming(null);
  };

  const handleDelete = (path: string) => {
    // The tree holds the Undo button, so it must not close with the second to last file
    setShowFileTree(true);
    deleteFile(path);
  };

  return (
    <div className="w-48 flex-shrink-0 bg-ps-bg border-r border-ps-border overflow-y-auto text-sm">
      <div className="px-3 py-2 text-xs text-gray-500 uppercase tracking-wider">Files</div>
      {sortedDirs.map((dir) => (
        <div key={dir || '__root'}>
          {dir && (
            <div className="px-3 py-1 text-xs text-gray-500 flex items-center gap-1">
              <span>📁</span>
              <span>{dir}</span>
            </div>
          )}
          {(tree.get(dir) ?? []).sort().map((path) => {
            const fileName = path.split('/').pop() ?? path;
            const isActive = activeFile === path;
            const isOpen = openTabs.includes(path);
            if (renaming === path) {
              return (
                <input
                  key={path}
                  ref={focusOnMount}
                  type="text"
                  aria-label={`New name for ${path}`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => finishRename(path, true, false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      e.preventDefault();
                      finishRename(path, e.key === 'Enter', true);
                    }
                  }}
                  className="w-full px-3 py-1 bg-ps-surface text-white border-b border-ps-primary outline-none"
                />
              );
            }
            return (
              <div
                key={path}
                className={`group flex items-center pr-1 ${rowColors(isActive, isOpen)}`}
              >
                <button
                  ref={(button) => {
                    if (button && focusPath.current === path) {
                      focusPath.current = null;
                      button.focus();
                    }
                  }}
                  onClick={() => openFile(path)}
                  onDoubleClick={() => startRename(path)}
                  className={`flex-1 min-w-0 text-left px-3 py-1 truncate cursor-pointer ${
                    dir ? 'pl-6' : ''
                  }`}
                >
                  {fileName}
                  <UnsavedMark path={path} />
                  {entryFile === path && (
                    <span className="ml-1 text-xs text-gray-500">(entry)</span>
                  )}
                </button>
                <button
                  onClick={() => startRename(path)}
                  className={`${ROW_ACTION} hover:text-white`}
                  aria-label={`Rename ${path}`}
                  title="Rename"
                >
                  ✎
                </button>
                {files.length > 1 && (
                  <button
                    onClick={() => handleDelete(path)}
                    className={`${ROW_ACTION} hover:text-red-400`}
                    aria-label={`Delete ${path}`}
                    title="Delete"
                  >
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {/* <output> is a live region. It stays mounted, or screen readers miss the message */}
      <output className="block">
        {deleted && (
          <span className="block px-3 py-2 text-xs text-gray-400 border-t border-ps-border break-all">
            Deleted {deleted.file.path}.{' '}
            <button ref={focusOnMount} onClick={restoreFile} className="text-ps-primary underline">
              Undo
            </button>
          </span>
        )}
      </output>
    </div>
  );
}
