import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFileActions } from '../hooks/useFileActions';
import { useLocalFiles } from '../hooks/useLocalFiles';
import { selectIsUnsaved, usePlaygroundStore } from '../store';
import { mayReplaceFiles, openForeignFiles } from '../utils/foreign-files';
import { keepUnsaved, useKeptStore } from '../utils/unsaved-copy';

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
    /** The server is gone for good. The files stay as they are, unlike after Disconnect. */
    async lose() {
      hook.rerender({ server: null });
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
    localStorage.clear();
    useKeptStore.setState({ kept: [], project: undefined, unstored: false });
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
    ])(
      'keeps the answer to a %s of the one before off the new files (%s, %s)',
      async (action, request, status) => {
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
        if (status) expect(errors()).toMatch(/^Could not \w+ a\.prs on 127\.0\.0\.1:1001\./);
        else expect(errors()).toBe('');
        expect(waiting()).toEqual([]);
      }
    );

    it('still writes what waited for the old one', async () => {
      const page = await connect();
      await page.run((actions) => {
        void actions.saveFile('a.prs', 'first');
        void actions.saveFile('a.prs', 'second');
      });
      await page.switchTo(null);
      await page.switchTo('127.0.0.1:1002');

      await finish('1001 PUT a.prs');
      await finish('1001 PUT a.prs');

      expect(disks['1001']!['a.prs']).toBe('second');
      expect(paths()).toEqual(['b.prs']);
      expect(errors()).toBe('');
    });

    it('waits for the old changes of the same server', async () => {
      const page = await connect();
      await page.run((actions) => actions.saveFile('a.prs', 'first'));
      await page.switchTo(null);
      await page.switchTo('127.0.0.1:1001');
      await page.run((actions) => actions.saveFile('a.prs', 'second'));

      await finish('1001 PUT a.prs');

      // The page was loaded before the first text was on the disk
      expect(waiting()).toEqual([]);
      expect(store().conflicts).toEqual({ 'a.prs': 'first' });
      act(() => store().resolveConflict('a.prs', 'mine'));
      await page.run((actions) => actions.saveFile('a.prs', 'second'));
      await finish('1001 PUT a.prs');
      expect(disks['1001']!['a.prs']).toBe('second');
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

  describe('after Disconnect', () => {
    const keptTexts = () => useKeptStore.getState().kept.map((kept) => kept.content);
    const isUnsaved = (path: string) => selectIsUnsaved(path)(store());

    async function leaveWithSaves() {
      const page = await connect();
      type('a.prs', 'second');
      await page.run((actions) => {
        void actions.saveFile('a.prs', 'first');
        void actions.saveFile('a.prs', 'second');
      });
      await page.switchTo(null);
      return page;
    }

    it('marks a file until its last text is on the disk', async () => {
      await leaveWithSaves();
      expect(isUnsaved('a.prs')).toBe(true);
      expect(isUnsaved('b.prs')).toBe(false);

      await finish('1001 PUT a.prs');
      expect(isUnsaved('a.prs')).toBe(true);
      await finish('1001 PUT a.prs');

      expect(isUnsaved('a.prs')).toBe(false);
      expect(disks['1001']!['a.prs']).toBe('second');
      expect(errors()).toBe('');
    });

    it('keeps the mark and says so when a save fails', async () => {
      await leaveWithSaves();

      await finish('1001 PUT a.prs');
      await finish('1001 PUT a.prs', 500, 'Broken');

      expect(isUnsaved('a.prs')).toBe(true);
      expect(text('a.prs')).toBe('second');
      expect(errors()).toBe(
        'Could not save a.prs. The request failed: Broken. The change is only in the browser.'
      );
    });

    it('keeps such a text in the browser until it is on the disk', async () => {
      await leaveWithSaves();

      expect(mayReplaceFiles()).toBe(true);

      expect(window.confirm).not.toHaveBeenCalled();
      expect(keptTexts()).toEqual(['second']);
      await finish('1001 PUT a.prs');
      await finish('1001 PUT a.prs');
      expect(keptTexts()).toEqual([]);
    });

    it('asks before such a text leaves the page when the browser cannot keep it', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('full');
      });
      await leaveWithSaves();
      vi.mocked(window.confirm).mockReturnValue(false);

      expect(mayReplaceFiles()).toBe(false);

      vi.mocked(window.confirm).mockClear();
      await finish('1001 PUT a.prs');
      await finish('1001 PUT a.prs');
      expect(mayReplaceFiles()).toBe(true);
      expect(window.confirm).not.toHaveBeenCalled();
    });

    it('finishes a rename', async () => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
      await page.switchTo(null);

      await finish('1001 POST c.prs');
      await finish('1001 DELETE a.prs');

      expect(disks['1001']).toEqual({ 'b.prs': 'two', 'c.prs': 'one' });
      expect(paths()).toEqual(['c.prs', 'b.prs']);
      expect(errors()).toBe('');
      expect(keptTexts()).toEqual([]);
    });

    it.each([
      ['the same project', false, ['c.prs', 'b.prs', 'a.prs']],
      ['another project', true, ['b.prs']],
    ])('says which files a rename left, with %s on the page', async (_, isOther, shown) => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
      await page.switchTo(null);
      if (isOther) await page.switchTo('127.0.0.1:1002');

      await finish('1001 POST c.prs');
      await finish('1001 DELETE a.prs', 500, 'Broken');

      expect(paths()).toEqual(shown);
      expect(errors()).toContain(`Could not remove a.prs${isOther ? ' on 127.0.0.1:1001' : ''}.`);
      expect(errors()).toContain('It was copied to c.prs, so both files are on the disk now.');
    });

    it('shows a file again which could not be deleted', async () => {
      const page = await connect();
      await page.run((actions) => actions.deleteFile('a.prs'));
      await page.switchTo(null);

      await finish('1001 DELETE a.prs', 500, 'Broken');

      expect(paths()).toEqual(['a.prs', 'b.prs']);
      expect(errors()).toContain('Could not delete a.prs.');
    });

    it('puts nothing of the old project into an example', async () => {
      const page = await connect();
      await page.run((actions) => actions.deleteFile('a.prs'));
      await page.switchTo(null);
      act(() => store().setFiles([{ path: 'project.prs', content: 'example' }]));

      await finish('1001 DELETE a.prs', 500, 'Broken');

      expect(paths()).toEqual(['project.prs']);
      expect(errors()).toContain('Could not delete a.prs on 127.0.0.1:1001.');
    });
  });

  it('does the waiting changes, or says why not, when the server is lost', async () => {
    const page = await connect();
    await page.run((actions) => {
      actions.deleteFile('a.prs');
      void actions.saveFile('b.prs', 'first');
      void actions.saveFile('b.prs', 'second');
    });
    await page.lose();

    for (const request of held.splice(0)) await request.finish(500, 'Broken');
    await finish('1001 PUT b.prs');

    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(errors()).toContain('Could not delete a.prs.');
    expect(errors()).toContain('Could not save b.prs.');
    expect(disks['1001']).toEqual({ 'a.prs': 'one', 'b.prs': 'second' });
  });

  describe('when the first of some renames fails', () => {
    /** Rename a file, do something else with it, and give its name to a new file. */
    async function reuseName(then: 'rename' | 'delete') {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'x.prs'));
      await page.run((actions) =>
        then === 'rename' ? actions.renameFile('x.prs', 'y.prs') : actions.deleteFile('x.prs')
      );
      await page.run((actions) => actions.createFile('new.prs', 'new'));
      await page.run((actions) => actions.renameFile('new.prs', 'x.prs'));
      const [first, create] = held.splice(0);
      await first!.finish(500, 'Broken');
      return { page, create: create! };
    }

    it('moves the original with the next rename, not the new file', async () => {
      const { page, create } = await reuseName('rename');

      expect(paths()).toEqual(['y.prs', 'b.prs', 'x.prs']);
      await finish('1001 POST y.prs');
      await finish('1001 DELETE a.prs');
      await create.finish();
      await finish('1001 POST x.prs');
      await finish('1001 DELETE new.prs');
      await page.run((actions) => actions.saveFile('x.prs', 'typed'));
      await finish('1001 PUT x.prs');

      expect(disks['1001']).toEqual({ 'b.prs': 'two', 'x.prs': 'typed', 'y.prs': 'one' });
      expect(errors()).toBe('');
    });

    it('shows the original again after a delete, and never writes over it', async () => {
      const { page, create } = await reuseName('delete');
      await create.finish();
      await finish('1001 POST x.prs');
      await finish('1001 DELETE new.prs');

      expect(paths()).toEqual(['b.prs', 'x.prs', 'a.prs']);
      expect(text('a.prs')).toBe('one');
      expect(errors()).toContain('Could not rename a.prs. The request failed: Broken.');
      expect(errors()).toContain('still on the disk');
      await page.run((actions) => actions.saveFile('x.prs', 'typed'));
      await finish('1001 PUT x.prs');
      expect(disks['1001']).toEqual({ 'a.prs': 'one', 'b.prs': 'two', 'x.prs': 'typed' });
    });

    it('does nothing on the disk when the file got its first name back', async () => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'x.prs'));
      await page.run((actions) => actions.renameFile('x.prs', 'a.prs'));

      await finish('1001 POST x.prs', 500, 'Broken');

      expect(waiting()).toEqual([]);
      expect(paths()).toEqual(['a.prs', 'b.prs']);
      expect(errors()).toBe('');
    });

    it('gives the name on the disk back when the next one fails too', async () => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'x.prs'));
      await page.run((actions) => actions.renameFile('x.prs', 'y.prs'));

      await finish('1001 POST x.prs', 500, 'Broken');
      await finish('1001 POST y.prs', 500, 'Broken');

      expect(paths()).toEqual(['a.prs', 'b.prs']);
      expect(errors()).toBe(
        'Could not rename a.prs. The request failed: Broken. The file keeps its old name.'
      );
    });

    it('keeps the file after a delete and an Undo', async () => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'x.prs'));
      await page.run((actions) => actions.deleteFile('x.prs'));
      await page.run((actions) => actions.restoreFile());

      await finish('1001 POST x.prs', 500, 'Broken');

      expect(waiting()).toEqual([]);
      expect(paths()).toEqual(['a.prs', 'b.prs']);
      expect(disks['1001']).toEqual({ 'a.prs': 'one', 'b.prs': 'two' });
    });

    it('saves a text which waited to the file which the disk has', async () => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'x.prs'));
      type('x.prs', 'typed');
      await page.run((actions) => actions.saveFile('x.prs', 'typed'));

      await finish('1001 POST x.prs', 500, 'Broken');
      await finish('1001 PUT a.prs');

      expect(disks['1001']).toEqual({ 'a.prs': 'typed', 'b.prs': 'two' });
      expect(store().saved?.['a.prs']).toBe('typed');
      expect(text('a.prs')).toBe('typed');
    });
  });

  it('does not save a new file over one which kept that name', async () => {
    const page = await connect();
    await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
    await page.run((actions) => actions.createFile('a.prs', 'new'));
    await page.run((actions) => actions.saveFile('a.prs', 'typed'));

    await finish('1001 POST c.prs', 500, 'Broken');
    await finish('1001 POST a.prs');

    expect(waiting()).toEqual([]);
    expect(disks['1001']!['a.prs']).toBe('one');
    expect(errors()).toContain('Could not save a.prs. It changed on the disk.');
    expect(store().conflicts).toEqual({ 'a.prs': 'one' });
    act(() => store().resolveConflict('a.prs', 'mine'));
    await page.run((actions) => actions.saveFile('a.prs', 'typed'));
    await finish('1001 PUT a.prs');
    expect(disks['1001']!['a.prs']).toBe('typed');
    // The renamed file has lost its place, so it becomes a file of its own
    await page.run((actions) => actions.saveFile('c.prs', 'one'));
    await finish('1001 POST c.prs');
    expect(disks['1001']).toEqual({ 'a.prs': 'typed', 'b.prs': 'two', 'c.prs': 'one' });
  });

  describe('with a version of the disk which the user has not seen', () => {
    it.each(['save', 'rename', 'delete'])(
      'does not replace it with a %s which runs after Disconnect',
      async (action) => {
        const page = await connect();
        type('a.prs', 'typed');
        holdReads = true;
        await page.run((actions) => {
          if (action === 'rename') return actions.renameFile('a.prs', 'c.prs');
          if (action === 'delete') return actions.deleteFile('a.prs');
          return actions.saveFile('a.prs', 'typed');
        });
        act(() => keepUnsaved());
        await page.switchTo(null);
        disks['1001']!['a.prs'] = 'theirs';

        await finish('1001 GET a.prs');

        expect(waiting()).toEqual([]);
        expect(disks['1001']).toEqual({ 'a.prs': 'theirs', 'b.prs': 'two' });
        expect(text('a.prs')).toBe('typed');
        expect(store().conflicts).toEqual({});
        expect(errors()).toContain(`Could not ${action} a.prs. The file changed on the disk.`);
      }
    );

    it('loses no text when the old name of a failed rename is free again', async () => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
      await page.run((actions) => actions.createFile('a.prs', 'new'));
      await finish('1001 POST c.prs', 500, 'Broken');
      await finish('1001 POST a.prs');
      await page.run((actions) => actions.deleteFile('a.prs'));
      expect(paths()).toEqual(['c.prs', 'b.prs']);

      // The save goes to the name on the disk, and its event adds no second file
      type('c.prs', 'typed');
      await page.run((actions) => actions.saveFile('c.prs', 'typed'));
      await finish('1001 PUT a.prs');
      await report('changed', 'a.prs');
      expect(paths()).toEqual(['c.prs', 'b.prs']);

      // Another program writes the old name, so these are two files now
      disks['1001']!['a.prs'] = 'theirs';
      type('c.prs', 'more');
      await page.run((actions) => actions.saveFile('c.prs', 'more'));
      await finish('1001 POST c.prs');

      expect(disks['1001']).toEqual({ 'a.prs': 'theirs', 'b.prs': 'two', 'c.prs': 'more' });
      expect(text('a.prs')).toBe('theirs');
      expect(errors()).not.toContain('Could not save');
    });

    it('shows the old name as its own file when the event for it comes first', async () => {
      const page = await connect();
      await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
      await page.run((actions) => actions.createFile('a.prs', 'new'));
      await finish('1001 POST c.prs', 500, 'Broken');
      await finish('1001 POST a.prs');
      await page.run((actions) => actions.deleteFile('a.prs'));

      disks['1001']!['a.prs'] = 'theirs';
      await report('changed', 'a.prs');

      expect(text('a.prs')).toBe('theirs');
      expect(text('c.prs')).toBe('one');
      await page.run((actions) => actions.saveFile('c.prs', 'one'));
      await finish('1001 POST c.prs');
      expect(disks['1001']!['a.prs']).toBe('theirs');
    });

    it('leaves the question to a rename which waits', async () => {
      const page = await connect();
      type('a.prs', 'typed');
      await page.run((actions) => {
        void actions.saveFile('a.prs', 'typed');
        disks['1001']!['a.prs'] = 'theirs';
        actions.renameFile('a.prs', 'c.prs');
      });

      expect(waiting()).toEqual([]);
      expect(paths()).toEqual(['a.prs', 'b.prs']);
      expect(store().conflicts).toEqual({ 'a.prs': 'theirs' });
      expect(disks['1001']).toEqual({ 'a.prs': 'theirs', 'b.prs': 'two' });
    });
  });

  it('finishes a save when an example is opened, and does not count it as seen', async () => {
    const page = await connect();
    await page.run((actions) => {
      void actions.saveFile('a.prs', 'first');
      void actions.saveFile('a.prs', 'second');
    });
    act(() => {
      const example = [{ path: 'a.prs', content: 'example' }];
      openForeignFiles(example, () => store().setFiles(example));
    });

    await finish('1001 PUT a.prs');
    await finish('1001 PUT a.prs');
    expect(disks['1001']!['a.prs']).toBe('second');
    expect(errors()).toBe('');

    await page.run((actions) => actions.saveFile('a.prs', 'example'));
    expect(waiting()).toEqual([]);
    expect(store().conflicts).toEqual({ 'a.prs': 'second' });
  });

  it('goes on with the same files when a lost connection comes back', async () => {
    const page = await connect();
    await page.run((actions) => actions.renameFile('a.prs', 'c.prs'));
    type('c.prs', 'typed');
    await page.lose();
    await page.switchTo('127.0.0.1:1001');
    await page.run((actions) => actions.saveFile('c.prs', 'typed'));

    await finish('1001 POST c.prs');
    await finish('1001 DELETE a.prs');
    await finish('1001 PUT c.prs');

    expect(disks['1001']).toEqual({ 'b.prs': 'two', 'c.prs': 'typed' });
    expect(paths()).toEqual(['c.prs', 'b.prs']);
    expect(store().conflicts).toEqual({});
    expect(errors()).toBe('');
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
    expect(errors()).toContain('A file of this name is on the disk already.');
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
      await page.lose();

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
    await page.lose();

    await page.run((actions) => actions.deleteFile('a.prs'));
    await page.run((actions) => actions.restoreFile());

    expect(errors()).toBe('');
  });
});
