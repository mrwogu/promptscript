import { usePlaygroundStore } from '../store';
import { focusEditor } from '../utils/editor-focus';

/** What could not be read from or written to the disk of `prs serve`. */
export function FileErrorBar() {
  const fileErrors = usePlaygroundStore((s) => s.fileErrors);
  const setFileError = usePlaygroundStore((s) => s.setFileError);

  // The alert stays mounted, or screen readers miss the first message
  return (
    <div role="alert">
      {Object.entries(fileErrors).map(([path, message]) => (
        <div
          key={path}
          className="flex items-start gap-3 px-4 py-2 text-sm border-b border-ps-border bg-ps-bg text-red-400"
        >
          <span className="flex-1 break-words">{message}</span>
          <button
            onClick={() => {
              setFileError(path, null);
              focusEditor();
            }}
            className="text-gray-400 hover:text-white"
            aria-label={`Dismiss message about ${path}`}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
