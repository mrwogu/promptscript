import { usePlaygroundStore } from '../store';

export function NoticeBar() {
  const notice = usePlaygroundStore((s) => s.notice);
  const setNotice = usePlaygroundStore((s) => s.setNotice);

  // The live region stays mounted, or screen readers miss the first message
  return (
    <div role="status">
      {notice && (
        <div className="flex items-start gap-3 px-4 py-2 text-sm border-b border-ps-border bg-ps-bg text-yellow-400">
          <span className="flex-1">{notice}</span>
          <button
            onClick={() => setNotice(null)}
            className="text-gray-400 hover:text-white"
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
