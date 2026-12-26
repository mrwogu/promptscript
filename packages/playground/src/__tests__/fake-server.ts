import { act, renderHook, type RenderHookResult } from '@testing-library/react';
import { vi } from 'vitest';
import { useFileActions, type FileActions } from '../hooks/useFileActions';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { usePlaygroundStore } from '../store';

interface FakeServer {
  disk: Record<string, string>;
  /** "METHOD path" of each write. */
  writes: string[];
  /** Requests which answer with this status, by "METHOD path". "LIST" is the file list. */
  refused: Record<string, number>;
  /** Requests which wait, by "METHOD path", "LIST" or "CONFIG". */
  gates: Record<string, Promise<void> | undefined>;
  /** An answer which was already on its way arrives although the request is given up. */
  ignoreAbort: boolean;
  /** The folder which the server says it serves. */
  workspace: string | undefined;
}

type Connection = RenderHookResult<ReturnType<typeof useLocalFiles>, { host: string | null }>;

const freshServer = (): FakeServer => ({
  disk: { 'a.prs': 'one', 'b.prs': 'two' },
  writes: [],
  refused: {},
  gates: {},
  ignoreAbort: false,
  workspace: undefined,
});

/** The server of the test which runs. */
export const server = freshServer();
/** The actions of the connected page. */
export const page = {} as { actions: FileActions };

const initial = usePlaygroundStore.getState();
const onFileEvent = vi.fn();

/** Start a test with a fresh server and a fresh page. */
export function resetFakeServer(): void {
  Object.assign(server, freshServer());
  usePlaygroundStore.setState(initial, true);
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
}

/** Hold the next request until the returned function is called. */
export function hold(request: string): () => void {
  let open = () => {};
  server.gates[request] = new Promise<void>((done) => (open = done));
  return () => open();
}

/** As the browser does, a request which is given up rejects. */
function abortable(work: Promise<void>, signal?: AbortSignal | null): Promise<void> {
  return new Promise((done, fail) => {
    if (!server.ignoreAbort) signal?.addEventListener('abort', () => fail(signal.reason as Error));
    void work.then(done);
  });
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? 'GET';
  if (url.endsWith('/api/health')) return Response.json({});
  if (url.endsWith('/api/config')) {
    await server.gates['CONFIG'];
    return Response.json({ mode: 'readwrite', workspace: server.workspace, project: null });
  }
  const path = url.split('/api/files/')[1];
  const request = path === undefined ? 'LIST' : `${method} ${path}`;
  const gate = server.gates[request];
  delete server.gates[request];
  // A read takes its answer first, so a held one is old when it arrives
  const listed = Object.keys(server.disk).map((p) => ({ path: p }));
  const content = path === undefined ? undefined : server.disk[path];
  if (gate) await abortable(gate, init?.signal);
  if (server.refused[request]) {
    return Response.json({ error: 'Forbidden' }, { status: server.refused[request] });
  }
  if (path === undefined) return Response.json({ files: listed });
  if (method === 'GET') {
    return content === undefined ? new Response('{}', { status: 404 }) : Response.json({ content });
  }
  server.writes.push(request);
  if (method === 'POST' && path in server.disk) return new Response('{}', { status: 409 });
  if (method === 'DELETE') delete server.disk[path];
  else server.disk[path] = (JSON.parse(String(init?.body)) as { content: string }).content;
  return Response.json({});
}

export const store = () => usePlaygroundStore.getState();
export const text = (path: string) => store().files.find((f) => f.path === path)?.content;
export const paths = () => store().files.map((f) => f.path);
export const errors = () => Object.values(store().fileErrors).join(' ');
export const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
export const type = (path: string, content: string) => act(() => store().updateFile(path, content));

export async function connect(): Promise<Connection> {
  const hook = renderHook(({ host }: { host: string | null }) => useLocalFiles(host, onFileEvent), {
    initialProps: { host: '127.0.0.1:3000' as string | null },
  });
  await settle();
  // The actions of the page share the connection, and so its queues
  const { provider } = hook.result.current;
  page.actions = renderHook(() => useFileActions(provider)).result.current;
  return hook;
}

export function report(event: { type: string; path?: string }): Promise<void> {
  const handler = onFileEvent.mock.lastCall![0] as (event: object) => Promise<void>;
  return handler(event);
}

/** Start work which waits for a held request. */
export function start(work: () => Promise<void>): Promise<void> {
  let running!: Promise<void>;
  act(() => {
    running = work();
  });
  return running;
}

export async function save(hook: Connection, path: string): Promise<void> {
  await act(() => hook.result.current.saveFile(path, text(path)!));
}
