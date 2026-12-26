import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { usePlaygroundStore } from '../store';

const compile = vi.fn();
const share = vi.fn();
const save = vi.fn();

vi.mock('../hooks/useServerConnection', () => ({
  useServerConnection: () => ({
    status: 'connected',
    serverHost: '127.0.0.1:3000',
    error: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    onFileEvent: vi.fn(),
  }),
}));
vi.mock('../components/Editor', () => ({ Editor: () => null }));
vi.mock('../hooks/useCompiler', () => ({ useCompiler: () => ({ compile }) }));
vi.mock('../hooks/useUrlState', () => ({
  useUrlState: () => ({ handleShare: share, serverParam: null, clearServerParam: vi.fn() }),
  useShare: () => share,
}));
vi.mock('../hooks/useLocalFiles', () => ({
  useLocalFiles: () => ({ saveFile: save, provider: null }),
}));

describe('keyboard shortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('prs-playground-visited', '1');
  });

  it.each([
    ['plain', 's'],
    ['with Caps Lock', 'S'],
  ])('saves with Ctrl+S, %s', (_, key) => {
    render(<App />);

    const free = fireEvent.keyDown(document, { key, ctrlKey: true });

    expect(free).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    expect(share).not.toHaveBeenCalled();
  });

  it.each([
    ['as the browser sends it', 'S'],
    ['with Caps Lock', 's'],
  ])('copies a link with Cmd+Shift+S, %s', (_, key) => {
    render(<App />);

    const free = fireEvent.keyDown(document, { key, metaKey: true, shiftKey: true });

    expect(free).toBe(false);
    expect(share).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('saves nothing when there is no open file', () => {
    usePlaygroundStore.setState({ activeFile: 'gone.prs' });
    render(<App />);

    fireEvent.keyDown(document, { key: 's', ctrlKey: true });

    expect(compile).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('drops the unsaved marks on disconnect', () => {
    usePlaygroundStore.setState({ saved: {}, fileErrors: { 'a.prs': 'failed' } });
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    expect(usePlaygroundStore.getState().saved).toBeNull();
    expect(usePlaygroundStore.getState().fileErrors).toEqual({});
  });
});
