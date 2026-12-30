import { useId, useState } from 'react';
import { usePlaygroundStore } from '../store';
import { focusEditor } from '../utils/editor-focus';
import { focusOnMount } from '../utils/focus-on-mount';
import {
  deleteKept,
  keptKey,
  projectKey,
  readCopy,
  useKeptProjects,
  type Kept,
} from '../utils/kept-project';

const ROW =
  'flex flex-wrap items-center gap-3 px-4 py-2 text-sm border-b border-ps-border bg-ps-bg text-yellow-400';
const BUTTON = 'px-2 py-0.5 text-xs border border-ps-border rounded text-white hover:bg-ps-surface';

/** The copy to delete, as it was when the user asked for it. */
interface Asked {
  side: 'own' | 'other';
  copy: Kept | null;
}

/**
 * The question is in the page, not in `window.confirm`: after that one the browser still
 * shows the storage of before, and misses what another tab has written meanwhile.
 */
function DeleteQuestion({
  what,
  onAnswer,
}: {
  readonly what: string;
  readonly onAnswer: (yes: boolean) => void;
}) {
  // Focus goes to a button, so each button has to say what it answers
  const question = useId();
  return (
    <span className={ROW}>
      <span id={question} className="flex-1">
        Delete {what} from this browser? You cannot get it back.
      </span>
      <button onClick={() => onAnswer(true)} aria-describedby={question} className={BUTTON}>
        Delete
      </button>
      <button
        ref={focusOnMount}
        onClick={() => onAnswer(false)}
        aria-describedby={question}
        className={BUTTON}
      >
        Keep it
      </button>
    </span>
  );
}

/** The way between the project of the user and the example or link which replaced it. */
export function KeptProjectBar({ onSwitch }: { readonly onSwitch: () => void }) {
  const { origin, own, other } = useKeptProjects();
  const files = usePlaygroundStore((s) => s.files);
  const entryFile = usePlaygroundStore((s) => s.entryFile);
  const config = usePlaygroundStore((s) => s.config);
  // The files of a connected project are not replaced by the ones of the browser
  const connected = usePlaygroundStore((s) => s.saved !== null);
  const served = usePlaygroundStore((s) => s.server !== null);

  const away = origin !== null || served;
  const ownKey = keptKey(own);
  // Beside the files of a server nothing is stored, so there is a way back also to equal ones
  const offered = away
    ? ownKey !== null && (served || ownKey !== projectKey(files, entryFile, config))
    : other !== null;
  const loaded = {
    example: 'Example loaded.',
    link: 'Shared project loaded.',
    own: 'Your project is kept.',
  }[origin ?? 'own'];
  const kind = other?.kind === 'link' ? 'shared project' : 'example';

  const what = away ? 'your project' : `the edited ${kind}`;
  const side = away ? 'own' : 'other';
  const [asked, setAsked] = useState<Asked | null>(null);
  const answer = (yes: boolean): void => {
    if (yes) deleteKept(asked!.side, asked!.copy);
    setAsked(null);
    focusEditor();
  };
  const isAsking = asked?.side === side;

  return (
    <output className="block">
      {offered && !connected && isAsking && <DeleteQuestion what={what} onAnswer={answer} />}
      {offered && !connected && !isAsking && (
        <span className={ROW}>
          <span className="flex-1">{away ? loaded : `Your edited ${kind} is kept.`}</span>
          <button
            onClick={() => {
              onSwitch();
              focusEditor();
            }}
            className={BUTTON}
          >
            {away ? 'Go back to your project' : 'Open it'}
          </button>
          <button
            onClick={() => setAsked({ side, copy: readCopy(side) })}
            className="text-xs text-gray-400 hover:text-white"
          >
            {away ? 'Delete your project' : 'Delete it'}
          </button>
        </span>
      )}
    </output>
  );
}
