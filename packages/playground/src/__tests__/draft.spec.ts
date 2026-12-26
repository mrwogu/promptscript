import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadDraft, saveDraft } from '../utils/draft';

describe('local copy', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('goes on without a copy when the storage refuses it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    expect(() => saveDraft({ url: 'u', state: 's' })).not.toThrow();
    expect(warn).toHaveBeenCalled();
  });

  it.each(['not json', '{"url":1,"state":"s"}', '{"url":"u"}', 'null'])(
    'ignores a stored value like %s',
    (stored) => {
      localStorage.setItem('prs-playground-draft', stored);

      expect(loadDraft()).toBeNull();
    }
  );
});
