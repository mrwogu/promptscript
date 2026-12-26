import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFileActions } from '../hooks/useFileActions';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { usePlaygroundStore } from '../store';

const initial = usePlaygroundStore.getState();
const onFileEvent = vi.fn();

interface Held {
  name: string;
  /** Do what the server does, and answer. A status is an answer of a server which did nothing. */
  finish: (status?: number, error?: string) => Promise<void>;
}

/** The files on the disk of each server, by host. */
let disks: Record<string, Record<string, string>>;
/** The changes which wait for the test, and the reads when `holdReads` is set. */
let held: Held[];
let holdReads: boolean;

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  const disk = disks[url.port]!;
  const method = init?.method ?? 'GET';
  if (url.pathname === '/api/config') return Promise.resolve(Response.json({ project: null }));

  const path = url.pathname.replace('/api/files', '').slice(1);
  const serve = (): Response => {
    if (!path) return Response.json({ files: Object.keys(disk).map((name) => ({ path: name })) });
    const exists = path in disk;
    if (method === 'POST' && exists) {
      return Response.json({ error: 'File already exists' }, { status: 409 });
    }
    if ((method === 'GET' || method === 'DELETE') && !exists) {
      return Response.json({ error: 'File not found' }, { status: 404 });
    }
    if (method === 'GET') return Response.json({ content: disk[path] });
    if (method === 'DELETE') delete disk[path];
    else disk[path] = (JSON.parse(String(init?.body)) as { content: string }).content;
    return Response.json({});
  };
  if (method === 'GET' && !holdReads) return Promise.resolve(serve());

  return new Promise((answer) => {
    held.push({
      name: `${url.port} ${method} ${path}`.trim(),
      finish: async (status, error) => {
        answer(status ? Response.json({ error }, { status }) : serve());
        await settle();
      },
    });
  });
}

const store = () => usePlaygroundStore.getState();
const paths = () => store().files.map((f) => f.path);
const text = (path: string) => store().files.find((f) => f.path === path)?.content;
const errors = () => Object.values(store().fileErrors).join(' ');
const type = (path: string, content: string) => act(() => store().updateFile(path, content));
/** Let everything run which does not wait for a held request. */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));
const waiting = () => held.map((request) => request.name);

/** Finish the only request which waits. */
async function finish(name: string, status?: number, error?: string) {
  expect(waiting()).toEqual([name]);
  await held.shift()!.finish(status, error);
}

async function connect(host = '127.0.0.1:1001') {
  const hook = renderHook(
    ({ server }: { server: string | null }) => {
      const { saveFile, provider } = useLocalFiles(server, onFileEvent);
      return { saveFile, ...useFileActions(provider) };
    },
    { initialProps: { server: host as string | null } }
  );
  await settle();
  return {
    actions: () => hook.result.current,
    /** Change the connection, as Disconnect and Connect do. */
    async switchTo(server: string | null) {
      act(() => {
        if (!server) store().setSaved(null);
        hook.rerender({ server });
      });
      await settle();
    },
    async run(action: (actions: typeof hook.result.current) => unknown) {
      act(() => void action(hook.result.current));
      await settle();
    },
  };
}

async function report(event: 'created' | 'changed' | 'deleted', path: string) {
  const handler = onFileEvent.mock.lastCall![0] as (event: object) => Promise<void>;
  act(() => void handler({ type: `file:${event}`, path }));
  await settle();
}

describe('file changes which overlap', () => {
  beforeEach(() => {
    disks = { '1001': { 'a.prs': 'one', 'b.prs': 'two' }, '1002': { 'b.prs': 'other' } };
    held = [];
    holdReads = false;
    usePlaygroundStore.setState(initial, true);
    vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('while a project loads', () => {
    it.each(['save', 'create', 'rename', 'delete', 'restore'])(
      'does not %s a file of the project before it',
      async (action) => {
        const page = await connect();
        if (action === 'restore') {
          await page.run((actions) => actions.deleteFile('b.prs'));
          await finish('1001 DELETE b.prs');
        }
        await page.switchTo(null);
        holdReads = true;
        await page.switchTo('127.0.0.1:1002');
        const before = store().files;

        await page.run((actions) => {
          if (action === 'save') return actions.saveFile('b.prs', 'two');
          if (action === 'create') return actions.createFile('c.prs', 'new');
          if (action === 'rename') return actions.renameFile('b.prs', 'c.prs');
          if (action === 'delete') return actions.deleteFile('b.prs');
          return actions.restoreFile();
        });

        expect(errors()).toContain('The project is not loaded.');
        expect(store().files).toBe(before);
        await finish('1002 GET');
        await finish('1002 GET b.prs');
        expect(disks['1002']).toEqual({ 'b.prs': 'other' });
        expect(text('b.prs')).toBe('other');
      }
    );

    it('takes over a change which is reported meanwhile after the files are here', async () => {
      holdReads = true;
      await connect();
      await finish('1001 GET');
      const reads = held.splice(0);
      for (const read of reads) if (read.name.endsWith('a.prs')) await read.finish();
      await report('changed', 'a.prs');
      disks['1001']!['a.prs'] = 'newer';
      for (const read of reads) if (read.name.endsWith('b.prs')) await read.finish();

      await finish('1001 GET a.prs');

      expect(text('a.prs')).toBe('newer');
    });
  });

  describe('after another connection', () => {
    it.each<[string, string, number]>([
      ['rename', 'POST c.prs', 500],
      ['delete', 'DELETE a.prs', 500],
      ['save', 'PUT a.prs', 500],
      ['save', 'PUT a.prs', 0],
      ['create', 'POST c.prs', 0],
    ])('ignores the answer to a %s of the one before (%s, %s)', async (action, request, status) => {
      disks['1002'] = { 'c.prs': 'other' };
      const page = await connect();
      await page.run((actions) => {
        if (action === 'rename') return actions.renameFile('a.prs', 'c.prs');
        if (action === 'delete') return actions.deleteFile('a.prs');
        if (action === 'create') return actions.createFile('c.prs', 'new');
        return actions.saveFile('a.prs', 'typed');
      });
      await page.switchTo(null);
      await page.switchTo('127.0.0.1:1002');

      await finish(`1001 ${request}`, status || undefined, 'Broken');

      expect(store().files).toEqual([{ path: 'c.prs', content: 'other' }]);
      expect(store().saved).toEqual({ 'c.prs': 'other' });
      expect(errors()).toBe('');
      expect(waiting()).toEqual([]);
    });

    it('drops what still waited for the old one', async () => {
      const page = await connect();
      await page.run((actions) => {
        void actions.saveFile('a.prs', 'first');
        void actions.saveFile('a.prs', 'second');
      });
      await page.switchTo(null);

      await finish('1001 PUT a.prs');

      expect(waiting()).toEqual([]);
      expect(disks['1001']!['a.prs']).toBe('first');
    });

    it('ignores a file which was read for an event of the one before', async () => {
      const page = await connect();
      holdReads = true;
      disks['1001']!['new.prs'] = 'new';
      await report('created', 'new.prs');
      holdReads = false;
      await page.switchTo(null);
      await page.switchTo('127.0.0.1:1002');

      await finish('1001 GET new.prs');

      expect(paths()).toEqual(['b.prs']);
    });
  });

  it('saves one after another, so the last text is the saved one', async () => {
    const page = await connect();
    type('a.prs', 'second');
    await page.run((actions) => {
      void actions.saveFile('a.prs', 'first');
      void actions.saveFile('a.prs', 'second');
    });

    await finish('1001 PUT a.prs');
    await finish('1001 PUT a.prs');

    expect(disks['1001']!['a.prs']).toBe('second');
    expect(store().saved?.['a.prs']).toBe('second');
  });

  it('keeps text which was typed before a new file is reported', async () => {
    const page = await connect();
    await page.run((actions) => actions.createFile('c.prs', 'start'));
    type('c.prs', 'typed');

    await report('created', 'c.prs');
    await finish('1001 POST c.prs');

    expect(text('c.prs')).toBe('typed');
    expect(store().saved?.['c.prs']).toBe('start');
  });

  it.each(['delete', 'rename'])('waits for a create before a %s', async (action) => {
    const page = await connect();
    await page.run((actions) => actions.createFile('c.prs', 'new'));
    await page.run((actions) =>
      action === 'delete' ? actions.deleteFile('c.prs') : actions.renameFile('c.prs', 'd.prs')
    );

    await finish('1001 POST c.prs');
    if (action === 'rename') await finish('1001 POST d.prs');
    await finish('1001 DELETE c.prs');

    expect(disks['1001']).not.toHaveProperty(['c.prs']);
    expect(Object.keys(store().saved!)).toEqual(Object.keys(disks['1001']!));
  });

  it('sends no delete when the create before it has failed', async () => {
    const page = await connect();
    await page.run((actions) => {
      actions.createFile('c.prs', 'new');
      actions.deleteFile('c.prs');
    });

    await finish('1001 POST c.prs', 500, 'Broken');

    expect(waiting()).toEqual([]);
    expect(paths()).toEqual(['a.prs', 'b.prs']);
  });

  it('renames a file twice before the first rename is done', async () => {
    const page = await connect();
    await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
    await page.run((actions) => actions.renameFile('c.prs', 'd.prs'));

    await finish('1001 POST c.prs');
    await finish('1001 DELETE a.prs');
    await finish('1001 POST d.prs');
    await finish('1001 DELETE c.prs');

    expect(disks['1001']).toEqual({ 'b.prs': 'two', 'd.prs': 'one' });
  });

  it('does not take a rename back onto a new file with the old name', async () => {
    const page = await connect();
    await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
    await page.run((actions) => actions.createFile('a.prs', 'new'));

    await finish('1001 POST c.prs', 500, 'Broken');

    expect(paths()).toEqual(['c.prs', 'b.prs', 'a.prs']);
    expect(text('c.prs')).toBe('one');
    expect(errors()).toBe('');
    await finish('1001 POST a.prs');
    expect(errors()).toContain('File already exists');
    expect(disks['1001']!['a.prs']).toBe('one');
  });

  it('keeps a new file with the old name when the old one cannot be deleted', async () => {
    const page = await connect();
    await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
    await page.run((actions) => actions.createFile('a.prs', 'new'));

    await finish('1001 POST c.prs');
    await finish('1001 DELETE a.prs', 500, 'Broken');

    expect(text('a.prs')).toBe('new');
  });

  it.each(['rename', 'delete'])(
    'counts a file as gone when it is missing on %s',
    async (action) => {
      const page = await connect();
      await page.run((actions) =>
        action === 'rename' ? actions.renameFile('a.prs', 'c.prs') : actions.deleteFile('a.prs')
      );
      if (action === 'rename') await finish('1001 POST c.prs');
      delete disks['1001']!['a.prs'];

      await finish('1001 DELETE a.prs');

      expect(paths()).toEqual(action === 'rename' ? ['c.prs', 'b.prs'] : ['b.prs']);
      expect(store().saved).not.toHaveProperty(['a.prs']);
      expect(errors()).toBe('');
    }
  );

  it('shows a file again which the server cannot delete and calls missing', async () => {
    const page = await connect();
    await page.run((actions) => actions.deleteFile('a.prs'));

    await finish('1001 DELETE a.prs', 404, 'File not found');

    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(errors()).toContain('the server could not remove the file');
  });

  describe('undo of a delete', () => {
    it('waits for the delete', async () => {
      const page = await connect();
      await page.run((actions) => actions.deleteFile('a.prs'));
      await page.run((actions) => actions.restoreFile());

      await finish('1001 DELETE a.prs');
      await finish('1001 POST a.prs');
      await report('deleted', 'a.prs');

      expect(disks['1001']!['a.prs']).toBe('one');
      expect(text('a.prs')).toBe('one');
      expect(store().saved?.['a.prs']).toBe('one');
      expect(errors()).toBe('');
    });

    it('creates nothing when the delete has failed', async () => {
      const page = await connect();
      await page.run((actions) => actions.deleteFile('a.prs'));
      await page.run((actions) => actions.restoreFile());

      await finish('1001 DELETE a.prs', 500, 'Broken');

      expect(waiting()).toEqual([]);
      expect(paths()).toEqual(['a.prs', 'b.prs']);
      expect(errors()).toBe('');
    });

    it('stays for the newer one when an older delete fails', async () => {
      disks['1001']!['c.prs'] = 'three';
      const page = await connect();
      await page.run((actions) => actions.deleteFile('a.prs'));
      await page.run((actions) => actions.deleteFile('b.prs'));

      const [first] = held.splice(0, 1);
      await first!.finish(500, 'Broken');

      expect(paths()).toEqual(['a.prs', 'c.prs']);
      expect(store().deleted?.file.path).toBe('b.prs');
    });
  });

  it.each(['create', 'rename', 'delete', 'restore'])(
    'says that a %s after a lost connection is only in the browser',
    async (action) => {
      const page = await connect();
      if (action === 'restore') {
        await page.run((actions) => actions.deleteFile('a.prs'));
        await finish('1001 DELETE a.prs');
      }
      // The files stay as they are, unlike after Disconnect
      const { saved } = store();
      await page.switchTo(null);
      act(() => store().setSaved(saved));

      await page.run((actions) => {
        if (action === 'create') return actions.createFile('a2.prs', 'new');
        if (action === 'rename') return actions.renameFile('a.prs', 'c.prs');
        if (action === 'delete') return actions.deleteFile('a.prs');
        return actions.restoreFile();
      });

      expect(errors()).toContain(`Could not ${action} a`);
      expect(errors()).toContain('The change is only in the browser.');
      expect(waiting()).toEqual([]);
    }
  );

  it('says nothing about a file of the browser without a server', async () => {
    const page = await connect();
    await page.switchTo(null);

    await page.run((actions) => {
      actions.createFile('c.prs', 'new');
      actions.renameFile('c.prs', 'd.prs');
      actions.deleteFile('d.prs');
      actions.restoreFile();
    });

    expect(paths()).toContain('d.prs');
    expect(errors()).toBe('');
  });

  it('takes a delete back without a message after a lost connection', async () => {
    const page = await connect();
    const { saved } = store();
    await page.switchTo(null);
    act(() => store().setSaved(saved));

    await page.run((actions) => actions.deleteFile('a.prs'));
    await page.run((actions) => actions.restoreFile());

    expect(errors()).toBe('');
  });
});
