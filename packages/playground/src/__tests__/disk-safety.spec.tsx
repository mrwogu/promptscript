import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { DiskConflictBar } from '../components/DiskConflictBar';
import { Editor } from '../components/Editor';
import { FileErrorBar } from '../components/FileErrorBar';
import { NoticeBar } from '../components/NoticeBar';
import { useFileActions, type FileActions } from '../hooks/useFileActions';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { usePlaygroundStore } from '../store';
import { setFocusTarget } from '../utils/editor-focus';

const provideCompletions = vi.fn();

vi.mock('@monaco-editor/react', async () => {
  const { useEffect } = await import('react');
  const monaco = {
    languages: { registerCompletionItemProvider: () => provideCompletions() },
    editor: { onDidCreateModel: () => {} },
  };
  return {
    default: ({ beforeMount }: { beforeMount: (api: unknown) => void }) => {
      useEffect(() => beforeMount(monaco), []);
      return <div data-testid="monaco" />;
    },
  };
});

vi.mock('../utils/prs-language', () => ({
  PRS_LANGUAGE_ID: 'promptscript',
  registerPrsLanguage: () => {},
  createPrsCompletionProvider: () => ({}),
}));

const initial = usePlaygroundStore.getState();
const onFileEvent = vi.fn();

let disk: Record<string, string>;
let writes: string[];
/** Requests which answer with this status, by "METHOD path". "LIST" is the file list. */
let refused: Record<string, number>;
/** Requests which wait, by "METHOD path". */
let gates: Record<string, Promise<void> | undefined>;

/** Hold the next request until the returned function is called. */
function hold(request: string): () => void {
  let open = () => {};
  gates[request] = new Promise<void>((done) => (open = done));
  return () => open();
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? 'GET';
  if (url.endsWith('/api/health')) return Response.json({});
  if (url.endsWith('/api/config')) return Response.json({ mode: 'readwrite', project: null });
  const path = url.split('/api/files/')[1];
  const request = path === undefined ? 'LIST' : `${method} ${path}`;
  const gate = gates[request];
  delete gates[request];
  // A read takes its answer first, so a held one is old when it arrives
  const listed = Object.keys(disk).map((p) => ({ path: p }));
  const content = path === undefined ? undefined : disk[path];
  if (gate) await gate;
  if (refused[request]) {
    return Response.json({ error: 'Forbidden' }, { status: refused[request] });
  }
  if (path === undefined) return Response.json({ files: listed });
  if (method === 'GET') {
    return content === undefined ? new Response('{}', { status: 404 }) : Response.json({ content });
  }
  writes.push(request);
  if (method === 'POST' && path in disk) return new Response('{}', { status: 409 });
  if (method === 'DELETE') delete disk[path];
  else disk[path] = (JSON.parse(String(init?.body)) as { content: string }).content;
  return Response.json({});
}

const store = () => usePlaygroundStore.getState();
const text = (path: string) => store().files.find((f) => f.path === path)?.content;
const paths = () => store().files.map((f) => f.path);
const errors = () => Object.values(store().fileErrors).join(' ');
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
const type = (path: string, content: string) => act(() => store().updateFile(path, content));

async function connect() {
  const hook = renderHook(({ host }: { host: string | null }) => useLocalFiles(host, onFileEvent), {
    initialProps: { host: '127.0.0.1:3000' as string | null },
  });
  await settle();
  // The actions of the page share the connection, and so its queues
  const { provider } = hook.result.current;
  actions = renderHook(() => useFileActions(provider)).result.current;
  return hook;
}

let actions: FileActions;

function report(event: { type: string; path?: string }): Promise<void> {
  const handler = onFileEvent.mock.lastCall![0] as (event: object) => Promise<void>;
  return handler(event);
}

/** Start work which waits for a held request. */
function start(work: () => Promise<void>): Promise<void> {
  let running!: Promise<void>;
  act(() => {
    running = work();
  });
  return running;
}

async function save(hook: Awaited<ReturnType<typeof connect>>, path: string) {
  await act(() => hook.result.current.saveFile(path, text(path)!));
}

beforeEach(() => {
  disk = { 'a.prs': 'one', 'b.prs': 'two' };
  writes = [];
  refused = {};
  gates = {};
  usePlaygroundStore.setState(initial, true);
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  setFocusTarget(null);
  vi.restoreAllMocks();
});

describe('saves without a known disk version', () => {
  it('writes nothing while the project is loading', async () => {
    disk = { 'project.prs': 'real project' };
    const open = hold('LIST');
    const hook = await connect();
    render(<Editor />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading the project...');
    await save(hook, 'project.prs');
    expect(errors()).toContain('project.prs was not saved. The project is not loaded.');
    await act(async () => open());
    await settle();

    expect(writes).toEqual([]);
    expect(text('project.prs')).toBe('real project');
    expect(screen.getByTestId('monaco')).toBeInTheDocument();
  });

  it('loads the other files when one is refused, and says which', async () => {
    refused = { 'GET a.prs': 403 };

    await connect();

    expect(paths()).toEqual(['b.prs']);
    expect(errors()).toContain('Could not load a.prs. The server refused the file: Forbidden.');
  });

  it('shows no file when the list is refused', async () => {
    refused = { LIST: 403 };
    const hook = await connect();
    render(<Editor />);

    expect(paths()).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('No file to show.');
    expect(errors()).toContain('Could not load the project.');
    await act(() => hook.result.current.saveFile('project.prs', 'example'));
    expect(writes).toEqual([]);
  });

  it('keeps the files of the browser when nothing answers', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));

    await connect();

    expect(paths()).toEqual(['project.prs']);
    expect(store().loading).toBe(false);
  });

  it('drops the answer of a server which was left', async () => {
    refused = { LIST: 403 };
    const open = hold('LIST');
    const hook = await connect();

    hook.rerender({ host: null });
    await act(async () => open());
    await settle();

    expect(paths()).toEqual(['project.prs']);
    expect(errors()).toBe('');
    expect(store().loading).toBe(false);
  });

  it('asks before it writes over a file which was created meanwhile', async () => {
    const hook = await connect();
    act(() => store().addFile('c.prs', 'mine'));
    disk['c.prs'] = 'theirs';

    await save(hook, 'c.prs');

    expect(disk['c.prs']).toBe('theirs');
    expect(store().conflicts).toEqual({ 'c.prs': 'theirs' });
  });

  it('asks before it brings back a file which is gone', async () => {
    const hook = await connect();
    delete disk['a.prs'];
    render(<DiskConflictBar />);

    await save(hook, 'a.prs');

    expect(writes).toEqual([]);
    expect(store().conflicts).toEqual({ 'a.prs': null });
    expect(errors()).toContain('Could not save a.prs. It is gone from the disk.');
    fireEvent.click(screen.getByRole('button', { name: 'Keep my text of a.prs' }));
    await save(hook, 'a.prs');
    expect(disk['a.prs']).toBe('one');
  });

  it('says that a file is gone when the write itself finds out', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    refused = { 'PUT a.prs': 404 };

    await save(hook, 'a.prs');

    expect(errors()).toContain('The file is not on the disk.');
  });

  it('writes nothing when the disk cannot be read first', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    refused = { 'GET a.prs': 500 };

    await save(hook, 'a.prs');

    expect(writes).toEqual([]);
    expect(errors()).toContain('Could not save a.prs.');
  });
});

describe('rename and delete read the file first', () => {
  it('does not rename a file which has a newer text on the disk', async () => {
    await connect();
    disk['a.prs'] = 'newer';
    render(<DiskConflictBar />);

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(writes).toEqual([]);
    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(errors()).toContain('Could not rename a.prs. It changed on the disk.');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'a.prs changed on the disk and the text here is older.'
    );
  });

  it('does not rename a file which is gone from the disk', async () => {
    await connect();
    delete disk['a.prs'];

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(writes).toEqual([]);
    expect(store().conflicts).toEqual({ 'a.prs': null });
  });

  it('does not delete a file which has a newer text on the disk', async () => {
    await connect();
    disk['a.prs'] = 'newer';

    act(() => actions.deleteFile('a.prs'));
    await settle();

    expect(disk['a.prs']).toBe('newer');
    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(store().conflicts).toEqual({ 'a.prs': 'newer' });
  });

  it('sends no delete for a file which is already gone', async () => {
    await connect();
    delete disk['a.prs'];

    act(() => actions.deleteFile('a.prs'));
    await settle();

    expect(writes).toEqual([]);
    expect(paths()).toEqual(['b.prs']);
    expect(errors()).toBe('');
  });
});

describe('one queue for each file', () => {
  it('keeps the order of two saves when the first is slow', async () => {
    const hook = await connect();
    type('a.prs', 'A');
    const open = hold('PUT a.prs');
    const first = start(() => hook.result.current.saveFile('a.prs', 'A'));
    await settle();
    type('a.prs', 'AB');
    const second = start(() => hook.result.current.saveFile('a.prs', 'AB'));

    await act(async () => {
      open();
      await first;
      await second;
      await report({ type: 'file:changed', path: 'a.prs' });
    });

    expect(disk['a.prs']).toBe('AB');
    expect(text('a.prs')).toBe('AB');
    expect(store().saved?.['a.prs']).toBe('AB');
  });

  it('does not let an old read of an event roll the editor back', async () => {
    const hook = await connect();
    type('a.prs', 'mine');
    const open = hold('GET a.prs');
    const reported = start(() => report({ type: 'file:changed', path: 'a.prs' }));
    await settle();
    const saving = start(() => hook.result.current.saveFile('a.prs', 'mine'));

    await act(async () => {
      open();
      await reported;
      await saving;
    });

    expect(text('a.prs')).toBe('mine');
    expect(disk['a.prs']).toBe('mine');
    expect(store().conflicts).toEqual({});
  });

  it('renames after a save which is on its way, and leaves no old file', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    const open = hold('PUT a.prs');
    act(() => void hook.result.current.saveFile('a.prs', 'typed'));
    await settle();
    act(() => void actions.renameFile('a.prs', 'c.prs'));

    await act(async () => open());
    await settle();

    expect(disk).toEqual({ 'b.prs': 'two', 'c.prs': 'typed' });
    expect(writes).toEqual(['PUT a.prs', 'POST c.prs', 'DELETE a.prs']);
  });

  it('restores after a delete which is on its way', async () => {
    await connect();
    const open = hold('DELETE a.prs');
    const { deleteFile, restoreFile } = actions;
    act(() => deleteFile('a.prs'));
    await settle();
    act(() => restoreFile());

    await act(async () => open());
    await settle();

    expect(disk['a.prs']).toBe('one');
    expect(paths()).toContain('a.prs');
  });
});

describe('after the connection comes back', () => {
  it('keeps a file which was created while the list was on its way', async () => {
    await connect();
    const open = hold('LIST');
    const resynced = start(() => report({ type: 'resync' }));
    await settle();
    act(() => actions.createFile('new.prs', 'text'));
    await settle();

    await act(async () => {
      open();
      await resynced;
    });

    expect(text('new.prs')).toBe('text');
  });

  it('compares the other files when one cannot be read', async () => {
    await connect();
    disk = { 'a.prs': 'A2', 'b.prs': 'B2' };
    refused = { 'GET a.prs': 403 };

    await act(() => report({ type: 'resync' }));

    expect(text('b.prs')).toBe('B2');
    expect(errors()).toContain('Could not load a.prs.');
  });

  it('ignores a change which is reported after the first load failed', async () => {
    refused = { LIST: 500 };
    await connect();
    refused = {};

    await act(() => report({ type: 'file:changed', path: 'a.prs' }));

    expect(paths()).toEqual([]);
  });
});

describe('a file which is deleted while it is open', () => {
  it('says so, and gives the keys to no other file', async () => {
    provideCompletions.mockClear();
    await connect();
    render(<Editor />);
    delete disk['a.prs'];

    await act(() => report({ type: 'file:deleted', path: 'a.prs' }));
    disk['c.prs'] = 'new';
    await act(() => report({ type: 'file:created', path: 'c.prs' }));

    expect(store().activeFile).toBe('a.prs');
    expect(screen.queryByTestId('monaco')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('a.prs was deleted on the disk.');
    disk['a.prs'] = 'again';
    await act(() => report({ type: 'file:created', path: 'a.prs' }));
    expect(screen.getByTestId('monaco')).toBeInTheDocument();
    // The second editor must not offer every completion twice
    expect(provideCompletions).toHaveBeenCalledTimes(1);
  });
});

describe('the focus after a button of a message', () => {
  it.each([
    ['Keep my text of a.prs', <DiskConflictBar key="bar" />],
    ['Load a.prs from disk', <DiskConflictBar key="bar" />],
    ['Dismiss message about a.prs', <FileErrorBar key="bar" />],
    ['Dismiss message', <NoticeBar key="bar" />],
  ])('goes back to the editor after "%s"', async (name, bar) => {
    const focus = vi.fn();
    setFocusTarget({ focus });
    usePlaygroundStore.setState({
      files: [{ path: 'a.prs', content: 'mine' }],
      saved: { 'a.prs': 'one' },
      conflicts: { 'a.prs': 'two' },
      fileErrors: { 'a.prs': 'Could not save a.prs.' },
      notice: 'A note',
    });
    render(bar);

    fireEvent.click(screen.getByRole('button', { name }));
    await settle();

    expect(focus).toHaveBeenCalledOnce();
  });
});
