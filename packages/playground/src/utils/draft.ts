/**
 * One local copy of the last edited playground state, so that a reload or a
 * closed tab does not lose work.
 */

const DRAFT_KEY = 'prs-playground-draft';

export interface Draft {
  /** Address of the page when the copy was made */
  url: string;
  /** State as `encodeState` returns it */
  state: string;
}

export function saveDraft(draft: Draft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch (error) {
    // Storage is full or blocked, the address still has the state
    console.warn('Could not save the local copy:', error);
  }
}

export function loadDraft(): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Partial<Draft> | null;
    return typeof draft?.url === 'string' && typeof draft.state === 'string'
      ? { url: draft.url, state: draft.state }
      : null;
  } catch {
    return null;
  }
}
