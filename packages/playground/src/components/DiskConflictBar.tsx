import { usePlaygroundStore } from '../store';
import { focusEditor, isInEditor } from '../utils/editor-focus';
import { keepText } from '../utils/unsaved-copy';

const BUTTON = 'px-2 py-0.5 text-xs border border-ps-border rounded text-white hover:bg-ps-surface';

/** Files which changed on the disk of `prs serve` while they had unsaved text. */
export function DiskConflictBar() {
  const conflicts = usePlaygroundStore((s) => s.conflicts);
  const files = usePlaygroundStore((s) => s.files);
  const saved = usePlaygroundStore((s) => s.saved);
  const resolveConflict = usePlaygroundStore((s) => s.resolveConflict);
  const openFile = usePlaygroundStore((s) => s.openFile);
  const removeFile = usePlaygroundStore((s) => s.removeFile);
  const setShowFileTree = usePlaygroundStore((s) => s.setShowFileTree);

  const loadFromDisk = (path: string): void => {
    openFile(path);
    // The editor shows the file first, so that the load can be undone there
    setTimeout(() => {
      const { files: now } = usePlaygroundStore.getState();
      // While the editor loads there is no Undo, so the browser keeps the text
      if (!isInEditor(now.find((f) => f.path === path)?.content)) keepText(path);
      resolveConflict(path, 'disk');
      focusEditor();
    }, 0);
  };

  const keepMine = (path: string): void => {
    resolveConflict(path, 'mine');
    focusEditor();
  };

  const removeHere = (path: string): void => {
    // The tree holds the Undo button
    setShowFileTree(true);
    resolveConflict(path, 'mine');
    removeFile(path);
  };

  // The alert stays mounted, or screen readers miss the first message
  return (
    <div role="alert">
      {files
        .filter(({ path }) => Object.hasOwn(conflicts, path))
        .map(({ path, content }) => {
          const gone = conflicts[path] === null;
          const unsaved = saved?.[path] !== content;
          const changed = unsaved ? 'and you have unsaved text' : 'and the text here is older';
          return (
            <div
              key={path}
              className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm border-b border-ps-border bg-ps-bg text-yellow-400"
            >
              <span className="flex-1 break-words">
                {gone
                  ? `${path} was deleted or renamed on the disk. Your unsaved text is still here.`
                  : `${path} changed on the disk ${changed}.`}
              </span>
              <button
                onClick={() => keepMine(path)}
                className={BUTTON}
                aria-label={`Keep my text of ${path}`}
              >
                Keep mine
              </button>
              {!gone && (
                <button
                  onClick={() => loadFromDisk(path)}
                  className={BUTTON}
                  aria-label={`Load ${path} from disk`}
                >
                  Load from disk
                </button>
              )}
              {gone && files.length > 1 && (
                <button
                  onClick={() => removeHere(path)}
                  className={BUTTON}
                  aria-label={`Remove ${path} here too`}
                >
                  Remove it here
                </button>
              )}
            </div>
          );
        })}
    </div>
  );
}
