import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Editor } from '../components/Editor';
import { KeptTextBar } from '../components/KeptTextBar';
import { LocalFileProvider } from '../providers/local-file-provider';
import { setFocusTarget } from '../utils/editor-focus';
import { discardKept, keepUnsaved, useKeptStore, type KeptText } from '../utils/unsaved-copy';
import {
  connect,
  errors,
  hold,
  page,
  paths,
  report,
  resetFakeServer,
  save,
  server,
  settle,
  start,
  store,
  text,
  type,
} from './fake-server';

const focusEditor = vi.fn();

vi.mock('@monaco-editor/react', async () => {
  const { useEffect } = await import('react');
  return {
    default: ({ onMount }: { onMount: (editor: unknown) => void }) => {
      useEffect(() => onMount({ focus: focusEditor }), []);
      return <div data-testid="monaco" />;
    },
  };
});

const KEY = 'prs-playground-unsaved';

beforeEach(() => {
  localStorage.clear();
  useKeptStore.setState({ kept: [], project: undefined, unstored: false });
  resetFakeServer();
});

afterEach(() => {
  setFocusTarget(null);
  cleanup();
  vi.restoreAllMocks();
});

const OTHER = '127.0.0.1:4000';
const kept = () =>
  (JSON.parse(localStorage.getItem(KEY) ?? '[]') as KeptText[]).map(
    ({ server: _, ...text }) => text
  );
const conflicts = () => Object.keys(store().conflicts);
type Hook = Awaited<ReturnType<typeof connect>>;

async function goTo(hook: Hook, host: string | null) {
  hook.rerender({ host });
  await settle();
}

/** What the page does on Disconnect. */
async function disconnect(hook: Hook) {
  act(() => {
    keepUnsaved();
    store().setSaved(null);
  });
  await goTo(hook, null);
}

describe('the end of a connection', () => {
  it('keeps unsaved text in the browser at once when the connection is lost', async () => {
    const hook = await connect();
    type('a.prs', 'work');

    await goTo(hook, null);

    expect(kept()).toEqual([{ path: 'a.prs', content: 'work' }]);
  });

  it('asks before the text of another address replaces unsaved text', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    await goTo(hook, null);

    await goTo(hook, OTHER);

    expect(text('a.prs')).toBe('work');
    expect(store().conflicts).toEqual({});
    server.disk['a.prs'] = 'from the other server';
    await goTo(hook, null);
    await goTo(hook, '127.0.0.1:5000');
    expect(text('a.prs')).toBe('work');
    expect(conflicts()).toEqual(['a.prs']);
  });

  it('loads another project when nothing is unsaved', async () => {
    const hook = await connect();
    await goTo(hook, null);
    server.disk = { 'c.prs': 'three' };

    await goTo(hook, OTHER);

    expect(paths()).toEqual(['c.prs']);
    expect(kept()).toEqual([]);
  });

  it('says when the files of the new address cannot be compared', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    await goTo(hook, null);
    server.refused['LIST'] = 500;

    await goTo(hook, OTHER);

    expect(errors()).toContain('The page may not show what is on the disk.');
    expect(text('a.prs')).toBe('work');
  });

  it('keeps unsaved text when the page is closed', async () => {
    await connect();
    type('a.prs', 'work');

    fireEvent(window, new Event('pagehide'));

    expect(kept()).toHaveLength(1);
  });

  it('does not let a request of the old connection block the new one', async () => {
    const hook = await connect();
    type('a.prs', 'first');
    const answer = hold('PUT a.prs');
    const hung = start(() => hook.result.current.saveFile('a.prs', 'first'));
    const behind = start(() => hook.result.current.saveFile('a.prs', 'first'));
    await settle();

    await disconnect(hook);
    await goTo(hook, OTHER);
    type('a.prs', 'second');
    await save(hook, 'a.prs');
    expect(server.disk['a.prs']).toBe('second');
    expect(server.writes).toEqual(['PUT a.prs']);

    // The text of before goes to its own server, although later
    answer();
    await act(() => Promise.all([hung, behind]));
    expect(server.writes).toHaveLength(3);
    expect(store().saved?.['a.prs']).toBe('second');
    expect(errors()).toBe('');
  });

  it('ignores a late answer of the old connection', async () => {
    const hook = await connect();
    server.ignoreAbort = true;
    server.disk['b.prs'] = 'old project';
    const answer = hold('GET b.prs');
    const late = start(() => report({ type: 'file:changed', path: 'b.prs' }));
    await settle();

    await disconnect(hook);
    server.disk = { 'b.prs': 'new project' };
    await goTo(hook, OTHER);
    answer();
    await act(() => late);

    expect(text('b.prs')).toBe('new project');
    expect(store().saved).toEqual({ 'b.prs': 'new project' });
  });

  it.each([
    ['rename', () => page.actions.renameFile('a.prs', 'n.prs'), 'GET a.prs'],
    ['delete', () => page.actions.deleteFile('a.prs'), 'GET a.prs'],
    ['move', () => page.actions.renameFile('a.prs', 'n.prs'), 'DELETE a.prs'],
    ['create', () => page.actions.createFile('n.prs'), 'POST n.prs'],
  ])('says nothing about a %s of the old connection', async (_, work, request) => {
    const hook = await connect();
    hold(request);
    await act(async () => void work());
    await settle();

    await disconnect(hook);
    await settle();
    expect(errors()).toBe('');
    server.disk = { 'a.prs': 'one', 'b.prs': 'two' };
    await goTo(hook, OTHER);

    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(errors()).toBe('');
  });
});

describe('a save of a name which the page no longer has', () => {
  it('writes nothing', async () => {
    const hook = await connect();

    await act(() => hook.result.current.saveFile('gone.prs', 'text'));
    act(() => store().setSaved(null));
    act(() => store().markSaved('a.prs', 'text'));

    expect(server.writes).toEqual([]);
    expect(store().saved).toBeNull();
  });
});

describe('a server which does not answer', () => {
  /** Give up the requests which were sent from now on, as the time limit does. */
  function timer() {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit.signal);
    return {
      timeout,
      end: () => limit.abort(new DOMException('took too long', 'TimeoutError')),
    };
  }

  it.each([
    ['takes too long', new DOMException('took too long', 'TimeoutError'), 'no answer'],
    ['is not JSON', new SyntaxError('Unexpected token'), 'Unexpected token'],
  ])('fails a read whose body %s', async (_, failure, message) => {
    const provider = new LocalFileProvider('127.0.0.1:3000');
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: () => Promise.reject(failure),
    } as Response);

    await expect(provider.readFile('a.prs')).rejects.toThrow(message);
  });

  it('gives up a save, keeps the text unsaved and goes on with the next one', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    hold('GET a.prs');
    const { timeout, end } = timer();
    const hung = start(() => hook.result.current.saveFile('a.prs', 'work'));
    await settle();

    end();
    await act(() => hung);

    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(errors()).toContain('The server is not reachable.');
    expect(store().saved!['a.prs']).toBe('one');
    await save(hook, 'a.prs');
    expect(server.disk['a.prs']).toBe('work');
  });
});

describe('a rename which is refused', () => {
  it('never gives two files the same path', async () => {
    server.disk['c.prs'] = 'three';
    await connect();
    type('a.prs', 'A typed');
    type('c.prs', 'C typed');
    server.disk['a.prs'] = 'newer';
    const answer = hold('GET a.prs');
    act(() => void page.actions.renameFile('a.prs', 'x.prs'));
    act(() => void page.actions.renameFile('c.prs', 'a.prs'));
    await settle();

    answer();
    await settle();
    await settle();

    expect([...paths()].sort()).toEqual(['a.prs', 'b.prs', 'c.prs']);
    expect(text('a.prs')).toBe('A typed');
    expect(text('c.prs')).toBe('C typed');
  });

  it('keeps the new name while another file has the old one', async () => {
    await connect();
    type('a.prs', 'A typed');
    server.disk['a.prs'] = 'newer';
    const answer = hold('GET a.prs');
    act(() => void page.actions.renameFile('a.prs', 'x.prs'));
    await settle();
    act(() => store().addFile('a.prs', 'made meanwhile'));

    answer();
    await settle();

    expect(paths().filter((path) => path === 'a.prs')).toHaveLength(1);
    expect(text('x.prs')).toBe('A typed');
  });
});

describe('the focus of an editor which comes back', () => {
  it('stays in a field where the user types', () => {
    act(() => store().setFiles([{ path: 'a.prs', content: 'one' }]));
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();

    render(<Editor />);

    expect(focusEditor).not.toHaveBeenCalled();
    field.remove();
  });

  it('goes to the editor when nothing has it', () => {
    act(() => store().setFiles([{ path: 'a.prs', content: 'one' }]));

    render(<Editor />);

    expect(focusEditor).toHaveBeenCalled();
  });
});

describe('text kept beside a connection', () => {
  const offer = () => screen.queryByRole('button', { name: 'Open the kept text of a.prs' });

  async function reconnectAfter(content: string) {
    const hook = await connect();
    type('a.prs', content);
    await disconnect(hook);
    await goTo(hook, '127.0.0.1:3000');
    render(<KeptTextBar />);
    return hook;
  }

  it('is offered, and opening it makes it the unsaved text of the file', async () => {
    await reconnectAfter('work');

    expect(text('a.prs')).toBe('one');
    fireEvent.click(offer()!);

    expect(text('a.prs')).toBe('work');
    expect(store().activeFile).toBe('a.prs');
    expect(kept()).toEqual([]);
  });

  it('keeps the unsaved text which it replaces', async () => {
    await reconnectAfter('work');
    type('a.prs', 'newer work');

    fireEvent.click(offer()!);

    expect(text('a.prs')).toBe('work');
    expect(kept()).toEqual([{ path: 'a.prs', content: 'newer work' }]);
  });

  it('adds the file again when the project does not have it', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    await disconnect(hook);
    server.disk = { 'b.prs': 'two' };
    await goTo(hook, OTHER);
    render(<KeptTextBar />);

    fireEvent.click(offer()!);

    expect(text('a.prs')).toBe('work');
  });

  it('survives edits and a second disconnect', async () => {
    const hook = await reconnectAfter('work');
    type('a.prs', 'other');
    await disconnect(hook);

    expect(kept()).toEqual([
      { path: 'a.prs', content: 'work' },
      { path: 'a.prs', content: 'other' },
    ]);
    expect(offer()).toBeNull();
  });

  it('is gone after Discard', async () => {
    await reconnectAfter('work');

    fireEvent.click(screen.getByRole('button', { name: 'Discard the kept text of a.prs' }));

    expect(offer()).toBeNull();
    expect(kept()).toEqual([]);
  });

  it('is gone once the same text is saved', async () => {
    const hook = await reconnectAfter('work');
    type('a.prs', 'work');

    await save(hook, 'a.prs');

    expect(kept()).toEqual([]);
  });

  it('is not copied twice', async () => {
    await connect();
    type('a.prs', 'work');

    act(() => {
      keepUnsaved();
      keepUnsaved();
    });

    expect(kept()).toHaveLength(1);
  });

  const refuse = (method: 'getItem' | 'setItem') => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new Error('refused');
    });
  };

  it('stays on the page, and says so, when the browser cannot store it', async () => {
    await connect();
    type('a.prs', 'work');
    render(<KeptTextBar />);
    refuse('setItem');

    act(() => keepUnsaved());

    expect(useKeptStore.getState().kept).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('could not store the unsaved text');
  });

  it('adds to what was refused before, and to what another tab has stored', async () => {
    await connect();
    type('a.prs', 'work');
    refuse('setItem');
    act(() => keepUnsaved());
    vi.mocked(Storage.prototype.setItem).mockRestore();
    localStorage.setItem(KEY, '[{"path":"b.prs","content":"other tab"}]');
    type('a.prs', 'more work');

    act(() => keepUnsaved());

    expect(kept()).toEqual([
      { path: 'b.prs', content: 'other tab' },
      { path: 'a.prs', content: 'work' },
      { path: 'a.prs', content: 'more work' },
    ]);
  });

  it('keeps the list of the page when the storage cannot be read', async () => {
    await connect();
    type('a.prs', 'work');
    act(() => keepUnsaved());
    refuse('getItem');
    type('a.prs', 'more work');

    act(() => keepUnsaved());

    expect(useKeptStore.getState().kept).toHaveLength(2);
  });

  it('does not lose the text of another tab when this one keeps or discards', async () => {
    await connect();
    vi.resetModules();
    const tabB = await import('../utils/unsaved-copy');
    const storeB = (await import('../store')).usePlaygroundStore;
    storeB.getState().setFiles([{ path: 'a.prs', content: 'tab B' }]);
    storeB.getState().setSaved({ 'a.prs': 'one' });
    type('a.prs', 'tab A');

    act(() => keepUnsaved());
    act(() => tabB.keepUnsaved());

    expect(kept()).toEqual([
      { path: 'a.prs', content: 'tab A' },
      { path: 'a.prs', content: 'tab B' },
    ]);

    act(() => discardKept({ path: 'a.prs', content: 'tab A', server: 'localhost' }));

    expect(kept()).toEqual([{ path: 'a.prs', content: 'tab B' }]);
  });

  it('names the project of a text which is from another one', async () => {
    server.workspace = '/work/first';
    const hook = await connect();
    type('a.prs', 'work');
    await disconnect(hook);
    server.workspace = '/work/second';
    await goTo(hook, OTHER);

    render(<KeptTextBar />);

    expect(screen.getByRole('status')).toHaveTextContent('from another project, /work/first.');
  });

  it('says when the project of a text is not known', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    await disconnect(hook);
    server.workspace = '/work/second';
    await goTo(hook, OTHER);

    render(<KeptTextBar />);

    expect(screen.getByRole('status')).toHaveTextContent('another project, which is not known.');
  });

  it.each([
    ['not JSON', '{', 0],
    ['not a list', '{}', 0],
    ['partly broken', '[{"path":"a.prs","content":"x"},{"path":1},null]', 1],
  ])('is read back safely when the storage is %s', async (_, stored, count) => {
    localStorage.setItem(KEY, stored);
    vi.resetModules();

    const fresh = await import('../utils/unsaved-copy');

    expect(fresh.useKeptStore.getState().kept).toHaveLength(count);
  });
});
