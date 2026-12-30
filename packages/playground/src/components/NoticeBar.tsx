import { usePlaygroundStore } from '../store';
import { focusEditor } from '../utils/editor-focus';

export function NoticeBar() {
  const notice = usePlaygroundStore((s) => s.notice);
  const setNotice = usePlaygroundStore((s) => s.setNotice);

  // <output> is a live region. It stays mounted, or screen readers miss the first message
  return (
    <output className="block">
      {notice && (
        <span className="flex items-start gap-3 px-4 py-2 text-sm border-b border-ps-border bg-ps-bg text-yellow-400">
          <span className="flex-1">{notice}</span>
          <button
            onClick={() => {
              setNotice(null);
              focusEditor();
            }}
            className="text-gray-400 hover:text-white"
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </span>
      )}
    </output>
  );
}
