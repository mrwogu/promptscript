import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFileActions, type FileActions } from '../hooks/useFileActions';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { LocalFileProvider } from '../providers/local-file-provider';
import { usePlaygroundStore } from '../store';

const initial = usePlaygroundStore.getState();
const onFileEvent = vi.fn();
const realTimeout = AbortSignal.timeout.bind(AbortSignal);

let disk: Record<string, string>;
/** "METHOD path" of each write, with the If-Match header when it had one. */
let writes: string[];
/** Whether the server knows ETags, an old one does not. */
let tagging: boolean;
/** What another program does right before the next request of this "METHOD path". */
let before: Record<string, (() => void) | undefined>;
/** Requests which get no answer, by "METHOD path". "BODY path" stops after the headers. */
let silent: string[];
/** Requests which answer 500, by "METHOD path". The file is there, but cannot be used. */
let broken: string[];

const tag = (content: string): string => `"${content}"`;

function never(signal: AbortSignal): Promise<never> {
  return new Promise((_, fail) =>
    signal.addEventListener('abort', () => fail(signal.reason as Error))
  );
}

function answerRead(path: string, signal: AbortSignal): Response {
  const content = disk[path];
  if (content === undefined) return new Response('{}', { status: 404 });
  const headers: Record<string, string> = tagging ? { ETag: tag(content) } : {};
  const answer = Response.json({ content }, { headers });
  if (silent.includes(`BODY ${path}`)) answer.json = () => never(signal);
  return answer;
}

function answerWrite(path: string, init: RequestInit): Response {
  const content = disk[path];
  const match = new Headers(init.headers).get('If-Match');
  const request = `${init.method} ${path}`;
  writes.push(match ? `${request} ${match}` : request);
  if (init.method === 'POST' && content !== undefined) {
    return Response.json({ error: 'File already exists' }, { status: 409 });
  }
  if (match && (content === undefined || tag(content) !== match)) {
    return Response.json({ error: 'File changed on the disk' }, { status: 412 });
  }
  if (init.method === 'DELETE') delete disk[path];
  else disk[path] = (JSON.parse(String(init.body)) as { content: string }).content;
  return Response.json({});
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = init?.method ?? 'GET';
  const signal = init!.signal!;
  if (url.endsWith('/api/config')) return Response.json({ mode: 'readwrite', project: null });
  const path = url.split('/api/files/')[1];
  const request = path === undefined ? 'LIST' : `${method} ${path}`;
  before[request]?.();
  delete before[request];
  if (silent.includes(request)) return never(signal);
  if (broken.includes(request)) return Response.json({ error: 'Failed' }, { status: 500 });
  if (path === undefined) {
    return Response.json({ files: Object.keys(disk).map((p) => ({ path: p })) });
  }
  return method === 'GET' ? answerRead(path, signal) : answerWrite(path, init!);
}

const store = () => usePlaygroundStore.getState();
const text = (path: string) => store().files.find((f) => f.path === path)?.content;
const paths = () => store().files.map((f) => f.path);
const errors = () => Object.values(store().fileErrors).join(' ');
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 30)));
const type = (path: string, content: string) => act(() => store().updateFile(path, content));

let actions: FileActions;

async function connect() {
  const hook = renderHook(({ host }: { host: string | null }) => useLocalFiles(host, onFileEvent), {
    initialProps: { host: '127.0.0.1:3000' as string | null },
  });
  await settle();
  // The actions share the provider of the page, which knows the tags
  const provider = hook.result.current.provider ?? new LocalFileProvider('127.0.0.1:3000');
  actions = renderHook(() => useFileActions(provider)).result.current;
  return hook;
}

async function save(hook: Awaited<ReturnType<typeof connect>>, path: string) {
  await act(() => hook.result.current.saveFile(path, text(path)!));
}

beforeEach(() => {
  disk = { 'a.prs': 'one', 'b.prs': 'two' };
  writes = [];
  tagging = true;
  before = {};
  silent = [];
  broken = [];
  usePlaygroundStore.setState(initial, true);
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('If-Match with prs serve', () => {
  it('sends the tag of the text which was read right before', async () => {
    const hook = await connect();
    type('a.prs', 'typed');

    await save(hook, 'a.prs');

    expect(writes).toEqual(['PUT a.prs "one"']);
    expect(disk['a.prs']).toBe('typed');
  });

  it('works with a server which has no ETags', async () => {
    tagging = false;
    const hook = await connect();
    type('a.prs', 'typed');

    await save(hook, 'a.prs');

    expect(writes).toEqual(['PUT a.prs']);
    expect(disk['a.prs']).toBe('typed');
  });

  it.each([
    ['changed', () => (disk['a.prs'] = 'theirs'), 'theirs'],
    ['removed', () => delete disk['a.prs'], null],
  ])('asks when the file is %s between the read and the write', async (_, happen, left) => {
    const hook = await connect();
    type('a.prs', 'typed');
    before['PUT a.prs'] = happen;

    await save(hook, 'a.prs');

    expect(disk['a.prs'] ?? null).toBe(left);
    expect(store().conflicts).toEqual({ 'a.prs': left });
    expect(text('a.prs')).toBe('typed');
    expect(errors()).toContain('Could not save a.prs.');
  });

  it('does not replace a new file which appeared after the read', async () => {
    const hook = await connect();
    act(() => store().addFile('c.prs', 'mine'));
    before['POST c.prs'] = () => (disk['c.prs'] = 'theirs');

    await save(hook, 'c.prs');

    expect(disk['c.prs']).toBe('theirs');
    expect(store().conflicts).toEqual({ 'c.prs': 'theirs' });
  });

  it('keeps a file which changed between the read and the delete', async () => {
    await connect();
    before['DELETE a.prs'] = () => (disk['a.prs'] = 'theirs');

    act(() => actions.deleteFile('a.prs'));
    await settle();

    expect(disk['a.prs']).toBe('theirs');
    expect(paths()).toContain('a.prs');
    expect(errors()).toContain('Could not delete a.prs. It changed on the disk.');
  });

  it('is content when the file went away between the read and the delete', async () => {
    await connect();
    before['DELETE a.prs'] = () => delete disk['a.prs'];

    act(() => actions.deleteFile('a.prs'));
    await settle();

    expect(paths()).toEqual(['b.prs']);
    expect(errors()).toBe('');
  });

  it('says that a new name is taken on the disk', async () => {
    await connect();
    before['POST c.prs'] = () => (disk['c.prs'] = 'theirs');

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(errors()).toContain('A file of this name is on the disk already.');
    expect(disk).toEqual({ 'a.prs': 'one', 'b.prs': 'two', 'c.prs': 'theirs' });
  });

  it('keeps both files when the old one changed during a rename', async () => {
    await connect();
    before['DELETE a.prs'] = () => (disk['a.prs'] = 'theirs');

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(disk).toEqual({ 'a.prs': 'theirs', 'b.prs': 'two', 'c.prs': 'one' });
    expect(text('a.prs')).toBe('theirs');
    expect(errors()).toContain('The file changed on the disk.');
    expect(errors()).toContain('both files are on the disk');
  });

  it('asks before a new file with the old name replaces a changed old file', async () => {
    const hook = await connect();
    before['DELETE a.prs'] = () => (disk['a.prs'] = 'theirs');
    act(() => {
      actions.renameFile('a.prs', 'c.prs');
      actions.createFile('a.prs', 'mine');
    });
    await settle();
    expect(text('a.prs')).toBe('mine');

    await save(hook, 'a.prs');

    expect(disk['a.prs']).toBe('theirs');
    expect(store().conflicts).toEqual({ 'a.prs': 'theirs' });
  });

  it('keeps only the new file when the old one went away during a rename', async () => {
    await connect();
    before['DELETE a.prs'] = () => delete disk['a.prs'];

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(paths()).toEqual(['c.prs', 'b.prs']);
    expect(errors()).toBe('');
  });

  it('does not take the text of the page for the disk when it cannot read it again', async () => {
    await connect();
    type('a.prs', 'typed');
    before['DELETE a.prs'] = () => {
      disk['a.prs'] = 'theirs';
      before['GET a.prs'] = () => {
        throw new TypeError('fetch failed');
      };
    };

    act(() => actions.deleteFile('a.prs'));
    await settle();

    expect(text('a.prs')).toBe('typed');
    expect(store().saved).toHaveProperty(['a.prs'], 'one');
    expect(store().conflicts).toEqual({});
    expect(errors()).toContain('It could not be read again. It may still be on the disk.');
  });

  it('keeps the file when the delete cannot read it again', async () => {
    await connect();
    before['DELETE a.prs'] = () => {
      disk['a.prs'] = 'theirs';
      vi.mocked(fetch).mockImplementation((input, init) =>
        init?.method === 'DELETE'
          ? fakeFetch(input, init)
          : Promise.reject(new TypeError('fetch failed'))
      );
    };

    act(() => actions.deleteFile('a.prs'));
    await settle();

    expect(disk['a.prs']).toBe('theirs');
    expect(paths()).toContain('a.prs');
  });

  it('does not show the old text as the one of the disk after such a rename', async () => {
    await connect();
    before['DELETE a.prs'] = () => {
      disk['a.prs'] = 'theirs';
      before['GET a.prs'] = () => {
        throw new TypeError('fetch failed');
      };
    };

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(disk).toEqual({ 'a.prs': 'theirs', 'b.prs': 'two', 'c.prs': 'one' });
    expect(paths()).toEqual(['c.prs', 'b.prs']);
    expect(errors()).toContain(
      'Could not remove a.prs. The file changed on the disk. It could not be read again. The text from before is at c.prs.'
    );
    expect(store().saved).not.toHaveProperty(['a.prs']);
  });
});

describe('a file which is there but cannot be read or deleted', () => {
  it.each(['GET a.prs', 'DELETE a.prs'])(
    'stays on the page after a delete, with %s',
    async (one) => {
      await connect();
      broken = [one];

      act(() => actions.deleteFile('a.prs'));
      await settle();

      expect(disk).toHaveProperty(['a.prs'], 'one');
      expect(paths()).toContain('a.prs');
      expect(errors()).toContain('Could not delete a.prs. The request failed: Failed.');
    }
  );

  it('stays beside the new one after a rename', async () => {
    await connect();
    broken = ['DELETE a.prs'];

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(text('a.prs')).toBe('one');
    expect(text('c.prs')).toBe('one');
    expect(errors()).toContain('both files are on the disk');
  });

  it('comes back as not saved when a rename failed and it cannot be read', async () => {
    const hook = await connect();
    before['POST c.prs'] = () => {
      disk['c.prs'] = 'theirs';
      before['GET a.prs'] = () => {
        throw new TypeError('fetch failed');
      };
    };

    act(() => {
      actions.renameFile('a.prs', 'c.prs');
      actions.deleteFile('c.prs');
    });
    await settle();

    expect(text('a.prs')).toBe('one');
    expect(store().saved).not.toHaveProperty(['a.prs']);
    expect(errors()).toContain('So it was not deleted. It could not be read again.');
    disk['a.prs'] = 'other';
    // A hook which throws stays, and the file can be read again now
    delete before['GET a.prs'];
    await save(hook, 'a.prs');
    expect(disk['a.prs']).toBe('other');
    expect(store().conflicts).toEqual({ 'a.prs': 'other' });
  });

  it('leaves the page as it is when the connection ends during that read', async () => {
    const hook = await connect();
    before['POST c.prs'] = () => {
      disk['c.prs'] = 'theirs';
      before['GET a.prs'] = () => {
        hook.result.current.provider!.close();
        throw new TypeError('fetch failed');
      };
    };

    act(() => {
      actions.renameFile('a.prs', 'c.prs');
      actions.deleteFile('c.prs');
    });
    await settle();

    expect(paths()).toEqual(['b.prs']);
    expect(errors()).toContain('Could not rename a.prs on 127.0.0.1:3000.');
  });

  it('says where the text is when the connection ends during the read of a rename', async () => {
    const hook = await connect();
    before['DELETE a.prs'] = () => {
      disk['a.prs'] = 'theirs';
      before['GET a.prs'] = () => {
        hook.result.current.provider!.close();
        throw new TypeError('fetch failed');
      };
    };

    act(() => void actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(errors()).toContain('Could not remove a.prs on 127.0.0.1:3000.');
    expect(errors()).toContain('The text from before is at c.prs.');
  });

  it.each(['file:changed', 'file:deleted', 'resync'])('stays after the event %s', async (type) => {
    await connect();
    broken = ['GET a.prs'];
    const report = onFileEvent.mock.lastCall![0] as (event: object) => Promise<void>;

    await act(() => report({ type, path: 'a.prs' }));

    expect(text('a.prs')).toBe('one');
    expect(store().saved).toHaveProperty(['a.prs'], 'one');
    expect(errors()).toContain('Could not load a.prs. The request failed: Failed.');
  });
});

describe('a connection which ends while a refused change is looked at', () => {
  it.each([
    ['delete', 'Could not delete a.prs on 127.0.0.1:3000. The file changed on the disk.'],
    ['rename', 'Could not remove a.prs on 127.0.0.1:3000. The file changed on the disk.'],
  ])('leaves the page as it is after a %s, and says so', async (action, message) => {
    const hook = await connect();
    before['DELETE a.prs'] = () => {
      disk['a.prs'] = 'changed';
      before['GET a.prs'] = () => hook.result.current.provider!.close();
    };

    act(() => {
      if (action === 'rename') actions.renameFile('a.prs', 'x.prs');
      else actions.deleteFile('a.prs');
    });
    await settle();

    expect(paths()).not.toContain('a.prs');
    expect(errors()).toContain(message);
  });

  it('does not write over a file which changes during a save after Disconnect', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    before['GET a.prs'] = () => {
      hook.rerender({ host: null });
      store().setSaved(null);
    };
    const left = hook.result.current.provider;
    before['PUT a.prs'] = () => (disk['a.prs'] = 'theirs');

    await save(hook, 'a.prs');

    expect(left).not.toBeNull();
    expect(hook.result.current.provider).toBeNull();
    expect(disk['a.prs']).toBe('theirs');
    expect(text('a.prs')).toBe('typed');
    expect(store().conflicts).toEqual({});
    expect(errors()).toContain('Could not save a.prs. The file changed on the disk.');
  });
});

describe('an Undo of a delete which did not happen', () => {
  it.each([
    ['the same text', 'one', ''],
    ['another text', 'other', 'Could not restore a.prs.'],
  ])('takes a file on the disk with %s for what it is', async (_, onDisk, message) => {
    await connect();
    act(() => actions.deleteFile('a.prs'));
    await settle();
    disk['a.prs'] = onDisk;

    act(() => actions.restoreFile());
    await settle();

    expect(disk['a.prs']).toBe(onDisk);
    expect(text('a.prs')).toBe('one');
    if (message) expect(errors()).toContain(message);
    else expect(errors()).toBe('');
  });

  it('leaves the page alone when the connection ends while it looks', async () => {
    const hook = await connect();
    act(() => actions.deleteFile('a.prs'));
    await settle();
    disk['a.prs'] = 'other';
    before['GET a.prs'] = () => hook.result.current.provider!.close();

    act(() => actions.restoreFile());
    await settle();

    expect(errors()).toContain('Could not restore a.prs on 127.0.0.1:3000.');
  });

  it('says why when the disk cannot be looked at', async () => {
    await connect();
    act(() => actions.deleteFile('a.prs'));
    await settle();
    disk['a.prs'] = 'other';
    before['GET a.prs'] = () => {
      throw new TypeError('Failed to fetch');
    };

    act(() => actions.restoreFile());
    await settle();

    expect(errors()).toContain('Could not restore a.prs.');
  });
});

describe('a save which was given up', () => {
  it('cannot undo a newer one when it reaches the server late', async () => {
    const hook = await connect();
    const limit = new AbortController();
    type('a.prs', 'first');
    silent = ['PUT a.prs'];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(realTimeout);
    timeout.mockImplementationOnce(realTimeout).mockReturnValueOnce(limit.signal);
    act(() => void hook.result.current.saveFile('a.prs', 'first'));
    await settle();
    act(() => limit.abort(new DOMException('took too long', 'TimeoutError')));
    await settle();
    const late = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT')!;

    silent = [];
    type('a.prs', 'second');
    await save(hook, 'a.prs');
    const answer = answerWrite('a.prs', late[1]!);

    expect(answer.status).toBe(412);
    expect(disk['a.prs']).toBe('second');
  });
});

describe('a request without an answer', () => {
  beforeEach(() => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(5));
  });

  it('has a limit of 15 seconds', async () => {
    await connect();

    expect(AbortSignal.timeout).toHaveBeenCalledWith(15_000);
  });

  it.each(['GET a.prs', 'BODY a.prs', 'PUT a.prs'])(
    'is given up at "%s", and the next save works',
    async (request) => {
      const hook = await connect();
      type('a.prs', 'typed');
      silent = [request];

      await save(hook, 'a.prs');

      expect(errors()).toContain('Could not save a.prs. The server is not reachable.');
      expect(store().saved?.['a.prs']).toBe('one');
      silent = [];
      await save(hook, 'a.prs');
      expect(disk['a.prs']).toBe('typed');
    }
  );

  it('says that the project is not loaded when the list does not come', async () => {
    silent = ['LIST'];

    await connect();

    expect(errors()).toContain(
      'Could not load the project. The server is not reachable. Nothing is loaded.'
    );
    expect(paths()).toEqual(['project.prs']);
    expect(store().loading).toBe(false);
  });

  it('passes a broken body on as it is', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('not json'));

    await expect(new LocalFileProvider('127.0.0.1:3000').listFiles()).rejects.toThrow(SyntaxError);
  });
});
