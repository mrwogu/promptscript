import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { DiskConflictBar } from '../components/DiskConflictBar';
import { useFileActions } from '../hooks/useFileActions';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { useServerConnection } from '../hooks/useServerConnection';
import { LocalFileProvider } from '../providers/local-file-provider';
import { usePlaygroundStore } from '../store';

const initial = usePlaygroundStore.getState();
const onFileEvent = vi.fn();

let disk: Record<string, string>;
let writes: string[];
/** Holds back the answer of the next write, the file is written at once. */
let answerLater: ((answer: () => void) => void) | null;

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? 'GET';
  if (url.endsWith('/api/health')) return Promise.resolve(Response.json({}));
  if (url.endsWith('/api/config')) {
    return Promise.resolve(Response.json({ mode: 'readwrite', project: null }));
  }
  if (url.endsWith('/api/files')) {
    return Promise.resolve(Response.json({ files: Object.keys(disk).map((path) => ({ path })) }));
  }
  const path = url.split('/api/files/')[1]!;
  if (method === 'GET') {
    return Promise.resolve(
      path in disk ? Response.json({ content: disk[path] }) : new Response('{}', { status: 404 })
    );
  }
  writes.push(`${method} ${path}`);
  if (method === 'DELETE') delete disk[path];
  else disk[path] = (JSON.parse(String(init?.body)) as { content: string }).content;
  const later = answerLater;
  answerLater = null;
  return later
    ? new Promise((done) => later(() => done(Response.json({}))))
    : Promise.resolve(Response.json({}));
}

const store = () => usePlaygroundStore.getState();
const text = (path: string) => store().files.find((f) => f.path === path)?.content;
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
const type = (path: string, content: string) => act(() => store().updateFile(path, content));
const bar = () => screen.getByRole('alert').textContent;

async function connect() {
  const hook = renderHook(({ host }: { host: string | null }) => useLocalFiles(host, onFileEvent), {
    initialProps: { host: '127.0.0.1:3000' as string | null },
  });
  await settle();
  return hook;
}

async function report(event: { type: string; path?: string }) {
  const handler = onFileEvent.mock.lastCall![0] as (event: object) => Promise<void>;
  await act(() => handler(event));
}

/** Another program writes the file, or removes it with null. */
async function change(path: string, content: string | null) {
  const existed = path in disk;
  if (content === null) delete disk[path];
  else disk[path] = content;
  let type = existed ? 'changed' : 'created';
  if (content === null) type = 'deleted';
  await report({ type: `file:${type}`, path });
}

describe('changes on the disk with prs serve', () => {
  beforeEach(() => {
    disk = { 'a.prs': 'one', 'b.prs': 'two' };
    writes = [];
    answerLater = null;
    usePlaygroundStore.setState(initial, true);
    vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads a new version of a file without unsaved text', async () => {
    await connect();
    render(<DiskConflictBar />);

    await change('a.prs', 'from disk');

    expect(text('a.prs')).toBe('from disk');
    expect(bar()).toBe('');
  });

  it('keeps unsaved text and does not save over the disk before a choice', async () => {
    const hook = await connect();
    render(<DiskConflictBar />);
    type('a.prs', 'typed');

    await change('a.prs', 'from disk');
    await act(() => hook.result.current.saveFile('a.prs', 'typed'));

    expect(text('a.prs')).toBe('typed');
    expect(bar()).toContain('a.prs changed on the disk and you have unsaved text.');
    expect(disk['a.prs']).toBe('from disk');
    expect(writes).toEqual([]);
    expect(store().fileErrors['a.prs']).toContain('was not saved');
  });

  it('saves my text after "Keep mine"', async () => {
    const hook = await connect();
    render(<DiskConflictBar />);
    type('a.prs', 'typed');
    await change('a.prs', 'from disk');

    fireEvent.click(screen.getByRole('button', { name: 'Keep my text of a.prs' }));
    await act(() => hook.result.current.saveFile('a.prs', 'typed'));

    expect(disk['a.prs']).toBe('typed');
    expect(bar()).toBe('');
    expect(store().fileErrors).toEqual({});
  });

  it('takes the disk version after "Load from disk"', async () => {
    await connect();
    render(<DiskConflictBar />);
    type('a.prs', 'typed');
    await change('a.prs', 'from disk');

    fireEvent.click(screen.getByRole('button', { name: 'Load a.prs from disk' }));
    await settle();

    expect(text('a.prs')).toBe('from disk');
    expect(store().activeFile).toBe('a.prs');
    expect(store().saved?.['a.prs']).toBe('from disk');
    expect(bar()).toBe('');
  });

  it('does not ask about our own save while the user types on', async () => {
    const hook = await connect();
    type('a.prs', 'mine');
    let answer = () => {};
    answerLater = (done) => (answer = done);

    let saving!: Promise<void>;
    act(() => {
      saving = hook.result.current.saveFile('a.prs', 'mine');
    });
    await settle();
    type('a.prs', 'mine and more');
    // The event arrives before the answer of the write, and once more after it
    const handler = onFileEvent.mock.lastCall![0] as (event: object) => Promise<void>;
    const early = handler({ type: 'file:changed', path: 'a.prs' });
    await act(async () => {
      answer();
      await saving;
      await early;
    });
    await report({ type: 'file:changed', path: 'a.prs' });

    expect(text('a.prs')).toBe('mine and more');
    expect(store().conflicts).toEqual({});
    expect(store().saved?.['a.prs']).toBe('mine');
  });

  it('asks before a save when the event for a change did not arrive', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    disk['a.prs'] = 'from disk';

    await act(() => hook.result.current.saveFile('a.prs', 'typed'));

    expect(writes).toEqual([]);
    expect(store().conflicts).toEqual({ 'a.prs': 'from disk' });
  });

  it('ends the question when the disk has the old or the same text again', async () => {
    await connect();
    type('a.prs', 'typed');

    await change('a.prs', 'from disk');
    await change('a.prs', 'one');
    expect(store().conflicts).toEqual({});

    await change('a.prs', 'from disk');
    await change('a.prs', 'typed');
    expect(store().conflicts).toEqual({});
    expect(store().saved?.['a.prs']).toBe('typed');
  });

  it('keeps the unsaved text of a file which is gone on the disk', async () => {
    const hook = await connect();
    render(<DiskConflictBar />);
    type('a.prs', 'typed');

    await change('a.prs', null);
    expect(text('a.prs')).toBe('typed');
    expect(bar()).toContain('deleted or renamed on the disk');
    expect(screen.queryByRole('button', { name: 'Load a.prs from disk' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Keep my text of a.prs' }));
    await act(() => hook.result.current.saveFile('a.prs', 'typed'));
    expect(disk['a.prs']).toBe('typed');
  });

  it('removes such a file on request, with undo', async () => {
    await connect();
    render(<DiskConflictBar />);
    type('a.prs', 'typed');
    await change('a.prs', null);

    fireEvent.click(screen.getByRole('button', { name: 'Remove a.prs here too' }));

    expect(text('a.prs')).toBeUndefined();
    expect(store().deleted?.file.content).toBe('typed');
    expect(store().conflicts).toEqual({});
  });

  it('removes a file without unsaved text which is gone, and adds a new one', async () => {
    await connect();

    await change('a.prs', null);
    await change('c.prs', 'new');
    await change('gone.prs', null);

    expect(store().files.map((f) => f.path)).toEqual(['b.prs', 'c.prs']);
    expect(store().saved).toEqual({ 'b.prs': 'two', 'c.prs': 'new' });
  });

  it('adds a new file of the disk without leaving the unsaved text', async () => {
    await connect();

    await change('c.prs', 'new');
    expect(store().activeFile).toBe('c.prs');

    act(() => store().setActiveFile('a.prs'));
    type('a.prs', 'typed');
    await change('d.prs', 'newer');

    expect(store().activeFile).toBe('a.prs');
    expect(text('d.prs')).toBe('newer');
  });

  it('applies the same rule to all files after the connection comes back', async () => {
    disk['c.prs'] = 'three';
    await connect();
    type('a.prs', 'typed');
    disk = { 'a.prs': 'from disk', 'b.prs': 'changed', 'd.prs': 'new' };

    await report({ type: 'resync' });
    await settle();

    expect(text('a.prs')).toBe('typed');
    expect(text('b.prs')).toBe('changed');
    expect(text('c.prs')).toBeUndefined();
    expect(text('d.prs')).toBe('new');
    expect(store().conflicts).toEqual({ 'a.prs': 'from disk' });
  });

  it('keeps unsaved text when the user connects again to the same server', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    hook.rerender({ host: null });
    disk['b.prs'] = 'changed';

    hook.rerender({ host: '127.0.0.1:3000' });
    await settle();

    expect(text('a.prs')).toBe('typed');
    expect(text('b.prs')).toBe('changed');
  });

  it('loads all files again after a disconnect by the user', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    act(() => store().setSaved(null));
    hook.rerender({ host: null });

    hook.rerender({ host: '127.0.0.1:3000' });
    await settle();

    expect(text('a.prs')).toBe('one');
  });

  it('logs a resync which fails', async () => {
    const hook = await connect();
    hook.rerender({ host: null });
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));

    hook.rerender({ host: '127.0.0.1:3000' });
    await settle();

    expect(console.error).toHaveBeenCalledWith('Failed to sync load to server:', expect.any(Error));
  });

  it('does not rename a file while its disk version waits for a choice', async () => {
    await connect();
    type('a.prs', 'typed');
    await change('a.prs', 'from disk');
    const { result } = renderHook(() => useFileActions(new LocalFileProvider('127.0.0.1:3000')));

    act(() => expect(result.current.renameFile('a.prs', 'c.prs')).toBeNull());

    expect(disk['a.prs']).toBe('from disk');
    expect(store().fileErrors['a.prs']).toContain('Choose what to do with it first');
  });

  it('ignores a choice for a file without a conflict', async () => {
    await connect();
    type('a.prs', 'typed');

    act(() => store().resolveConflict('a.prs', 'disk'));

    expect(text('a.prs')).toBe('typed');
  });

  it('asks for a resync only when the connection comes back', async () => {
    const sockets: Array<{ onopen?: () => void; onclose?: () => void; close: () => void }> = [];
    vi.stubGlobal(
      'WebSocket',
      class {
        close = vi.fn();
        constructor() {
          sockets.push(this);
        }
      }
    );
    const hook = renderHook(() => useServerConnection());
    const handler = vi.fn();
    hook.result.current.onFileEvent(handler);
    await act(() => hook.result.current.connect('127.0.0.1:3000'));

    act(() => sockets[0]!.onopen?.());
    expect(handler).not.toHaveBeenCalled();
    act(() => sockets[0]!.onclose?.());
    await act(() => new Promise<void>((done) => setTimeout(done, 1100)));
    act(() => sockets[1]!.onopen?.());

    expect(handler).toHaveBeenCalledWith({ type: 'resync' });
    vi.unstubAllGlobals();
  });
});
