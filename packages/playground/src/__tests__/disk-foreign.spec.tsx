import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { App } from '../App';
import { ExampleGallery } from '../components/ExampleGallery';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { useUrlState } from '../hooks/useUrlState';
import { encodeState } from '../utils/share';
import { usePlaygroundStore } from '../store';
import { useKeptStore } from '../utils/unsaved-copy';
import { loadDraft } from '../utils/draft';

vi.mock('@monaco-editor/react', () => ({ default: () => <div data-testid="monaco" /> }));

const initial = usePlaygroundStore.getState();
const onFileEvent = vi.fn();

let disk: Record<string, string>;
/** Requests which answer with this status, by "METHOD path". "LIST" is the file list. */
let refused: Record<string, number>;

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? 'GET';
  if (url.endsWith('/api/health')) return Response.json({});
  if (url.endsWith('/api/config')) return Response.json({ mode: 'readwrite', project: null });
  const path = url.split('/api/files/')[1];
  const request = path === undefined ? 'LIST' : `${method} ${path}`;
  const listed = Object.keys(disk).map((p) => ({ path: p }));
  const content = path === undefined ? undefined : disk[path];
  if (refused[request]) {
    return Response.json({ error: 'Forbidden' }, { status: refused[request] });
  }
  if (path === undefined) return Response.json({ files: listed });
  if (method === 'GET') {
    return content === undefined ? new Response('{}', { status: 404 }) : Response.json({ content });
  }
  if (method === 'POST' && path in disk) return new Response('{}', { status: 409 });
  if (method === 'DELETE') delete disk[path];
  else disk[path] = (JSON.parse(String(init?.body)) as { content: string }).content;
  return Response.json({});
}

const store = () => usePlaygroundStore.getState();
const text = (path: string) => store().files.find((f) => f.path === path)?.content;
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
const type = (path: string, content: string) => act(() => store().updateFile(path, content));

async function connect() {
  const hook = renderHook(({ host }: { host: string | null }) => useLocalFiles(host, onFileEvent), {
    initialProps: { host: '127.0.0.1:3000' as string | null },
  });
  await settle();
  return hook;
}

async function save(hook: Awaited<ReturnType<typeof connect>>, path: string) {
  await act(() => hook.result.current.saveFile(path, text(path)!));
}

beforeEach(() => {
  disk = { 'a.prs': 'one', 'b.prs': 'two' };
  refused = {};
  usePlaygroundStore.setState(initial, true);
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderGallery(): void {
  const page = renderHook(() => useUrlState());
  render(<ExampleGallery onPick={page.result.current.openExample} />);
}

describe('files of a link or an example while connected', () => {
  const example = () => screen.getAllByRole('button', { name: /Minimal/ })[0]!;

  it('asks before it replaces unsaved text, and leaves it on a no', async () => {
    await connect();
    type('a.prs', 'unsaved');
    vi.mocked(window.confirm).mockReturnValue(false);
    renderGallery();

    fireEvent.click(example());

    expect(window.confirm).toHaveBeenCalledWith(
      'Replace the files in the editor? Unsaved text will be lost.'
    );
    expect(text('a.prs')).toBe('unsaved');
  });

  it('asks before a save writes over a file of the project', async () => {
    const hook = await connect();
    disk['project.prs'] = 'real project';
    renderGallery();
    fireEvent.click(example());

    await save(hook, 'project.prs');

    expect(window.confirm).not.toHaveBeenCalled();
    expect(disk['project.prs']).toBe('real project');
    expect(store().conflicts).toEqual({ 'project.prs': 'real project' });
  });

  it('applies the same rule to a link which is put into the address', async () => {
    const hook = await connect();
    type('a.prs', 'unsaved');
    renderHook(() => useUrlState());
    const link = `#s=${encodeState([{ path: 'b.prs', content: 'from a link' }])}`;
    const follow = () =>
      act(() => {
        window.history.replaceState(null, '', link);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });

    vi.mocked(window.confirm).mockReturnValueOnce(false);
    follow();
    expect(text('a.prs')).toBe('unsaved');
    follow();
    await save(hook, 'b.prs');

    expect(disk['b.prs']).toBe('two');
    expect(store().conflicts).toEqual({ 'b.prs': 'two' });
  });

  it('forgets nothing when the link cannot be read', async () => {
    await connect();
    renderHook(() => useUrlState());

    act(() => {
      window.history.replaceState(null, '', '#s=broken');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(store().saved).toEqual(disk);
  });
});

describe('disconnect', () => {
  async function start() {
    window.history.replaceState(null, '', '/?server=127.0.0.1:3000');
    vi.stubGlobal(
      'WebSocket',
      class {
        onopen: (() => void) | null = null;
        constructor() {
          setTimeout(() => this.onopen?.(), 0);
        }
        close() {}
      }
    );
    render(<App />);
    await settle();
    await settle();
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps unsaved text in the browser at once', async () => {
    await start();
    type('a.prs', 'unsaved');

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    expect(useKeptStore.getState().kept.map((text) => text.content)).toEqual(['unsaved']);
    // The project of the server does not become the local copy
    expect(loadDraft()).toBeNull();
  });

  it('keeps no copy when everything is on the disk', async () => {
    await start();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    expect(loadDraft()).toBeNull();
  });
});
