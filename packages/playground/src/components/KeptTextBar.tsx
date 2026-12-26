import { usePlaygroundStore } from '../store';
import { focusEditor } from '../utils/editor-focus';
import { discardKept, openKept, useKeptStore } from '../utils/unsaved-copy';

const BUTTON = 'px-2 py-0.5 text-xs border border-ps-border rounded text-white hover:bg-ps-surface';

/** Offers text of an earlier connection which never reached the disk. */
export function KeptTextBar() {
  const kept = useKeptStore((s) => s.kept);
  const project = useKeptStore((s) => s.project);
  const unstored = useKeptStore((s) => s.unstored);
  const files = usePlaygroundStore((s) => s.files);
  const saved = usePlaygroundStore((s) => s.saved);

  // Without a project of a server there is nothing beside which to offer it
  const offered = saved
    ? kept.filter(
        ({ path, content }) =>
          saved[path] !== content && !files.some((f) => f.path === path && f.content === content)
      )
    : [];

  return (
    <output className="block">
      {unstored && (
        <span className="block px-4 py-2 text-sm border-b border-ps-border bg-ps-bg text-yellow-400">
          This browser could not store the unsaved text. Copy it before you close or reload the
          page.
        </span>
      )}
      {offered.map((text, index) => (
        <span
          key={`${index}:${text.path}`}
          className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm border-b border-ps-border bg-ps-bg text-yellow-400"
        >
          <span className="flex-1 break-words">
            This browser keeps unsaved text of {text.path} from{' '}
            {text.project === project
              ? 'an earlier connection'
              : `another project, ${text.project ?? 'which is not known'}`}
            .
          </span>
          <button
            onClick={() => {
              openKept(text);
              focusEditor();
            }}
            className={BUTTON}
            aria-label={`Open the kept text of ${text.path}`}
          >
            Open it
          </button>
          <button
            onClick={() => {
              discardKept(text);
              focusEditor();
            }}
            className={BUTTON}
            aria-label={`Discard the kept text of ${text.path}`}
          >
            Discard
          </button>
        </span>
      ))}
    </output>
  );
}
