import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { loadDraft, saveDraft } from '../utils/draft';

vi.mock('@monaco-editor/react', () => ({ default: () => null }));

const BROKEN = {
  'has no methods': () => ({}),
  'throws on each call': () => {
    const fail = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    return { getItem: fail, setItem: fail };
  },
  'cannot be reached': () => {
    throw new DOMException('blocked', 'SecurityError');
  },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(Object.entries(BROKEN))('a storage which %s', (_, storage) => {
  it('does not stop the page', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(storage as () => Storage);
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(storage as () => Storage);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(400);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue Anyway' }));
    saveDraft({ url: 'u', state: 's' });

    expect(loadDraft()).toBeNull();
  });
});
