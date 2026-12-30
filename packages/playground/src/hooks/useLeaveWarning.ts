import { useEffect } from 'react';
import { editedAfterDisconnect } from '../utils/after-disconnect';
import { hasUnstored } from '../utils/kept-project';

/** Ask before the page closes on work which only the page has. */
export function useLeaveWarning(): void {
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent): void => {
      if (editedAfterDisconnect() || hasUnstored()) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
}
