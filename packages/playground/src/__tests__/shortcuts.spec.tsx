import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { applyExample, ExampleGallery } from '../components/ExampleGallery';
import { openForeignFiles } from '../utils/foreign-files';
import { discardKept, useKeptStore } from '../utils/unsaved-copy';
import { usePlaygroundStore } from '../store';

const compile = vi.fn();
const share = vi.fn();
const save = vi.fn();
const connect = vi.fn();
const connection = { status: 'connected' };

vi.mock('../hooks/useServerConnection', () => ({
  useServerConnection: () => ({
    status: connection.status,
    serverHost: '127.0.0.1:3000',
    error: null,
    connect,
    disconnect: vi.fn(),
    onFileEvent: vi.fn(),
  }),
}));
vi.mock('../components/Editor', () => ({ Editor: () => null }));
vi.mock('../hooks/useCompiler', () => ({ useCompiler: () => ({ compile }) }));
vi.mock('../hooks/useUrlState', () => ({
  useUrlState: () => ({
    handleShare: share,
    serverParam: null,
    clearServerParam: vi.fn(),
    openWithoutServer: vi.fn(),
    openExample: vi.fn(),
    switchProject: vi.fn(),
  }),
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

  describe('with text which did not reach the disk', () => {
    beforeEach(() => {
      connection.status = 'disconnected';
      localStorage.clear();
      useKeptStore.setState({ kept: [], unstored: false });
      const { setFiles, fileId, markUnsent } = usePlaygroundStore.getState();
      setFiles([{ path: 'a.prs', content: 'typed' }]);
      markUnsent(fileId('a.prs'));
      // The browser keeps the text itself, unless its storage is full
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('full');
      });
    });

    afterEach(() => {
      connection.status = 'connected';
      vi.restoreAllMocks();
    });

    const leave = (): boolean => fireEvent(window, new Event('beforeunload', { cancelable: true }));

    it('asks nothing when the browser keeps it', () => {
      vi.mocked(Storage.prototype.setItem).mockRestore();
      const ask = vi.spyOn(window, 'confirm');
      render(<App />);

      expect(leave()).toBe(true);
      fireEvent.click(screen.getByText('Connect to local server'));
      fireEvent.click(screen.getByText('Connect'));

      expect(ask).not.toHaveBeenCalled();
      expect(useKeptStore.getState().kept[0]).toMatchObject({ path: 'a.prs', content: 'typed' });
    });

    it('asks before the page closes', () => {
      render(<App />);
      expect(leave()).toBe(false);

      // The browser did not store it, so it is still only in this page
      usePlaygroundStore.getState().setFiles([{ path: 'a.prs', content: 'other' }]);
      expect(leave()).toBe(false);

      act(() => discardKept({ path: 'a.prs', content: 'typed' }));
      expect(leave()).toBe(true);
    });

    it.each([
      ['connects', true, 1],
      ['stays', false, 0],
    ])('asks before another server, and %s', (_, answer, calls) => {
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(answer);
      render(<App />);

      fireEvent.click(screen.getByText('Connect to local server'));
      fireEvent.click(screen.getByText('Connect'));

      expect(ask).toHaveBeenCalledTimes(1);
      expect(connect).toHaveBeenCalledTimes(calls);
    });

    it('asks before an example', () => {
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
      render(
        <ExampleGallery
          onPick={(picked) => openForeignFiles(picked.files, () => applyExample(picked))}
        />
      );
      const example = screen.getAllByRole('button').find((b) => b.textContent!.length > 20)!;

      fireEvent.click(example);
      expect(usePlaygroundStore.getState().files[0]!.content).toBe('typed');

      ask.mockReturnValue(true);
      fireEvent.click(example);
      expect(usePlaygroundStore.getState().files[0]!.content).not.toBe('typed');
    });
  });
});
