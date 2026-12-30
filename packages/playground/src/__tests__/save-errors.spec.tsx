import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { FileErrorBar } from '../components/FileErrorBar';
import { FileTabs } from '../components/FileTabs';
import { FileTree } from '../components/FileTree';
import { useFileActions } from '../hooks/useFileActions';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { LocalFileProvider } from '../providers/local-file-provider';
import { usePlaygroundStore } from '../store';

const initial = usePlaygroundStore.getState();
let provider: LocalFileProvider;
const onFileEvent = vi.fn();

type Answer = 'ok' | 'down' | 'blocked' | { status: number; error?: string };

/** What the server says to each method. GET /api/config is asked after a blocked request. */
let answers: Partial<Record<string, Answer>>;
let mode: 'readwrite' | 'readonly';
let requests: string[];
let onDisk: Set<string>;

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? 'GET';
  if (url.endsWith('/api/config')) {
    if (answers['config'] === 'down') return Promise.reject(new TypeError('fetch failed'));
    return Promise.resolve(Response.json({ mode, project: null }));
  }
  if (url.endsWith('/api/files')) {
    return Promise.resolve(Response.json({ files: [{ path: 'a.prs' }, { path: 'b.prs' }] }));
  }
  if (method === 'GET') {
    const found = onDisk.has(url.split('/api/files/')[1]!);
    return Promise.resolve(
      found ? Response.json({ content: 'on disk' }) : new Response('{}', { status: 404 })
    );
  }

  requests.push(`${method} ${url.split('/api/files/')[1]}`);
  const answer = answers[method] ?? 'ok';
  if (answer === 'ok') return Promise.resolve(Response.json({}));
  if (answer === 'down' || answer === 'blocked') {
    return Promise.reject(new TypeError('fetch failed'));
  }
  return Promise.resolve(
    new Response(answer.error ? JSON.stringify({ error: answer.error }) : 'no json', {
      status: answer.status,
      statusText: 'Broken',
    })
  );
}

const store = () => usePlaygroundStore.getState();
const paths = () => store().files.map((f) => f.path);
const errors = () => Object.values(store().fileErrors).join(' ');
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));

async function connect() {
  const hook = renderHook(({ host }: { host: string | null }) => useLocalFiles(host, onFileEvent), {
    initialProps: { host: '127.0.0.1:3000' as string | null },
  });
  await settle();
  return hook;
}

async function save(hook: Awaited<ReturnType<typeof connect>>, path: string, content: string) {
  act(() => store().updateFile(path, content));
  await act(() => hook.result.current.saveFile(path, content));
}

describe('failed changes with prs serve', () => {
  beforeEach(() => {
    provider = new LocalFileProvider('127.0.0.1:3000');
    answers = {};
    mode = 'readwrite';
    requests = [];
    onDisk = new Set(['a.prs', 'b.prs']);
    usePlaygroundStore.setState(initial, true);
    vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each<[string, Answer, 'readwrite' | 'readonly', Answer, string]>([
    ['a stopped server', 'down', 'readwrite', 'down', 'The server is not reachable.'],
    ['a blocked read-only save', 'blocked', 'readonly', 'ok', 'runs in read-only mode.'],
    ['a blocked save', 'blocked', 'readwrite', 'ok', 'failed: the browser blocked the request.'],
    ['a read-only answer', { status: 403, error: 'Read-only mode' }, 'readonly', 'ok', 'read-only'],
    ['a refused file', { status: 403, error: 'Forbidden' }, 'readwrite', 'ok', 'file: Forbidden.'],
    ['a write error', { status: 500, error: 'Write failed' }, 'readwrite', 'ok', 'Write failed.'],
    ['an answer without a text', { status: 502 }, 'readwrite', 'ok', 'failed: Broken.'],
  ])('tells %s apart', async (_, put, serverMode, config, text) => {
    const hook = await connect();
    answers = { PUT: put, config };
    mode = serverMode;
    render(<FileErrorBar />);

    await save(hook, 'a.prs', 'typed');

    expect(screen.getByRole('alert').textContent).toContain('Could not save a.prs.');
    expect(screen.getByRole('alert').textContent).toContain(text);
    expect(screen.getByRole('alert').textContent).toContain('only in the browser');
  });

  it('marks the file as unsaved until a save succeeds', async () => {
    const hook = await connect();
    render(
      <>
        <FileTree provider={provider} />
        <FileTabs provider={provider} />
        <FileErrorBar />
      </>
    );
    expect(screen.queryByText('(unsaved)')).toBeNull();
    answers = { PUT: { status: 500, error: 'Write failed' } };

    await save(hook, 'a.prs', 'typed');

    // One mark in the tree and one in the tab
    expect(screen.getAllByText('(unsaved)')).toHaveLength(2);
    answers = {};
    await save(hook, 'a.prs', 'typed');

    expect(screen.queryByText('(unsaved)')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('');
  });

  it('hides a message which is dismissed', async () => {
    const hook = await connect();
    answers = { PUT: 'down' };
    render(<FileErrorBar />);
    await save(hook, 'a.prs', 'typed');

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message about a.prs' }));

    expect(screen.getByRole('alert').textContent).toBe('');
  });

  it('says that a save after a lost connection did not happen', async () => {
    const hook = await connect();
    hook.rerender({ host: null });

    await save(hook, 'a.prs', 'typed');

    expect(errors()).toContain('The server is not reachable.');
  });

  it('keeps a new file and marks it when it could not be created', async () => {
    await connect();
    answers = { POST: { status: 403, error: 'Read-only mode' } };
    render(<FileTabs provider={provider} />);

    fireEvent.click(screen.getByTitle('Add new file'));
    await settle();

    expect(paths()).toContain('new-file.prs');
    expect(errors()).toContain('Could not create new-file.prs.');
    expect(screen.getByText('(unsaved)')).toBeDefined();
  });

  it('gives the old name back when the new file cannot be written', async () => {
    await connect();
    answers = { POST: 'down', config: 'down' };
    const { result } = renderHook(() => useFileActions(provider));

    act(() => void result.current.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(requests).toEqual(['POST c.prs']);
    expect(errors()).toContain('Could not rename a.prs.');
    expect(errors()).toContain('The file keeps its old name.');
  });

  it('keeps both files when the old one cannot be deleted', async () => {
    await connect();
    answers = { DELETE: { status: 500, error: 'Unlink failed' } };
    const { result } = renderHook(() => useFileActions(provider));

    act(() => void result.current.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(paths()).toEqual(['c.prs', 'b.prs', 'a.prs']);
    expect(errors()).toContain('both files are on the disk');
    expect(store().saved).toEqual({ 'a.prs': 'on disk', 'b.prs': 'on disk', 'c.prs': 'on disk' });
  });

  it('sends no delete for a renamed file which was never on the disk', async () => {
    await connect();
    act(() => store().addFile('draft.prs', 'x'));
    const { result } = renderHook(() => useFileActions(provider));

    act(() => void result.current.renameFile('draft.prs', 'c.prs'));
    await settle();

    expect(requests).toEqual(['POST c.prs']);
  });

  it('puts a file back when it cannot be deleted', async () => {
    await connect();
    answers = { DELETE: { status: 403, error: 'Forbidden' } };
    const { result } = renderHook(() => useFileActions(provider));

    act(() => result.current.deleteFile('a.prs'));
    await settle();

    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(store().deleted).toBeNull();
    expect(errors()).toContain('Could not delete a.prs.');
  });

  it('keeps a restored file in the browser when the undo cannot write it', async () => {
    await connect();
    const { result } = renderHook(() => useFileActions(provider));
    act(() => result.current.deleteFile('a.prs'));
    await settle();
    expect(store().saved).not.toHaveProperty(['a.prs']);
    answers = { POST: 'down', config: 'down' };

    act(() => result.current.restoreFile());
    await settle();

    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(errors()).toContain('Could not restore a.prs.');
  });

  it('counts a server with a failing config as not reachable', async () => {
    const hook = await connect();
    answers = { PUT: 'down' };
    vi.mocked(fetch).mockImplementation((input, init) =>
      String(input).endsWith('/api/config')
        ? Promise.resolve(new Response('', { status: 500 }))
        : fakeFetch(input, init)
    );

    await save(hook, 'a.prs', 'typed');

    expect(errors()).toContain('The server is not reachable.');
  });

  it('copes with a server which sends neither an error text nor a mode', async () => {
    const hook = await connect();
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (String(input).endsWith('/api/config')) return Promise.resolve(Response.json({}));
      if (init?.method === 'DELETE') return Promise.reject(new TypeError('fetch failed'));
      return Promise.resolve(Response.json({}, { status: 500, statusText: 'Broken' }));
    });

    await save(hook, 'a.prs', 'typed');
    expect(errors()).toContain('failed: Broken.');

    await expect(provider.deleteFile('a.prs')).rejects.toMatchObject({ reason: 'failed' });
  });

  it('does nothing on save without a server', async () => {
    const hook = renderHook(() => useLocalFiles(null, onFileEvent));

    await act(() => hook.result.current.saveFile('a.prs', 'typed'));

    expect(store().fileErrors).toEqual({});
    expect(requests).toEqual([]);
  });

  it.each(['rename', 'delete'])('does not %s before the project is loaded', async (action) => {
    usePlaygroundStore.getState().setFiles([
      { path: 'a.prs', content: 'text' },
      { path: 'b.prs', content: 'more' },
    ]);
    const { result } = renderHook(() => useFileActions(provider));

    act(() => {
      if (action === 'rename') result.current.renameFile('a.prs', 'c.prs');
      else result.current.deleteFile('a.prs');
    });
    await settle();

    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(errors()).toContain(`Could not ${action} a.prs. The project is not loaded.`);
    expect(requests).toEqual([]);
  });

  it('follows the changes which the server reports', async () => {
    await connect();
    const report = onFileEvent.mock.lastCall![0] as (event: object) => Promise<void>;
    onDisk = new Set(['a.prs', 'c.prs']);

    await act(() => report({ type: 'file:created', path: 'c.prs' }));
    await act(() => report({ type: 'file:changed', path: 'a.prs' }));
    await act(() => report({ type: 'file:deleted', path: 'b.prs' }));

    expect(store().saved).toEqual({ 'a.prs': 'on disk', 'c.prs': 'on disk' });
  });
});
