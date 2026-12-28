import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DiskConflictBar } from '../components/DiskConflictBar';
import { KeptTextBar } from '../components/KeptTextBar';
import { setFocusTarget } from '../utils/editor-focus';
import { mayReplaceFiles, openForeignFiles } from '../utils/foreign-files';
import {
  canKeepUnsaved,
  discardKept,
  keepUnsaved,
  openKept,
  useKeptStore,
} from '../utils/unsaved-copy';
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

const KEY = 'prs-playground-unsaved';
const OTHER = '127.0.0.1:4000';
const kept = () =>
  (JSON.parse(localStorage.getItem(KEY) ?? '[]') as { path: string; content: string }[]).map(
    ({ path, content }) => `${path}: ${content}`
  );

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

function refuseStorage() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('refused');
  });
}

beforeEach(() => {
  localStorage.clear();
  useKeptStore.setState({ kept: [], project: undefined, server: undefined, unstored: false });
  resetFakeServer();
});

afterEach(() => {
  setFocusTarget(null);
  cleanup();
  vi.restoreAllMocks();
});

describe('text which the browser cannot store', () => {
  it('is not safe while the project is connected', async () => {
    await connect();
    type('a.prs', 'work');
    refuseStorage();

    expect(canKeepUnsaved()).toBe(false);
  });

  it('is stored later, when the browser takes it again', async () => {
    await connect();
    type('a.prs', 'work');
    const storage = refuseStorage();
    act(() => keepUnsaved());
    storage.mockRestore();

    expect(canKeepUnsaved()).toBe(true);
    expect(kept()).toEqual(['a.prs: work']);
  });
});

describe('text which only the page still has', () => {
  /** A save of "work" is on its way, and the user typed the text of the disk back. */
  async function typeBack() {
    const hook = await connect();
    type('a.prs', 'work');
    const answer = hold('PUT a.prs');
    const saving = start(() => save(hook, 'a.prs'));
    await settle();
    type('a.prs', 'one');
    const land = async () => {
      answer();
      await act(() => saving);
    };
    return { hook, land };
  }

  /** The disk has a newer text, and the older one here waits for a choice. */
  async function waitForChoice() {
    await connect();
    server.disk['a.prs'] = 'theirs';
    act(() => void page.actions.renameFile('a.prs', 'c.prs'));
    await settle();
    expect(store().conflicts).toEqual({ 'a.prs': 'theirs' });
    expect(text('a.prs')).toBe(store().saved!['a.prs']);
  }

  it('is not safe before a waiting save has replaced it on the disk', async () => {
    await typeBack();
    refuseStorage();

    expect(canKeepUnsaved()).toBe(false);
  });

  it('is copied when the page closes before the save is done', async () => {
    await typeBack();

    fireEvent(window, new Event('pagehide'));

    expect(kept()).toEqual(['a.prs: one']);
  });

  it('is copied when the page closes before the choice', async () => {
    await waitForChoice();

    fireEvent(window, new Event('pagehide'));

    expect(kept()).toEqual(['a.prs: one']);
  });

  it.each([
    ['a waiting save', typeBack],
    ['a waiting choice', waitForChoice],
  ])('is not replaced by an example without a question, with %s', async (_, prepare) => {
    await prepare();
    vi.mocked(window.confirm).mockClear().mockReturnValue(false);
    const open = vi.fn();

    expect(openForeignFiles(open)).toBe(false);

    expect(window.confirm).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it('is kept when a kept text takes its place', async () => {
    await waitForChoice();

    act(() => openKept({ path: 'a.prs', content: 'work', server: 'localhost' }));

    expect(text('a.prs')).toBe('work');
    expect(kept()).toEqual(['a.prs: one']);
  });

  it('is not safe after Disconnect either, when the browser refused it', async () => {
    const { hook, land } = await typeBack();
    refuseStorage();
    await disconnect(hook);
    await land();
    act(() => store().setFiles([{ path: 'other.prs', content: '' }]));

    expect(canKeepUnsaved()).toBe(false);
    // Another example takes nothing away from the list
    vi.mocked(window.confirm).mockClear();
    expect(mayReplaceFiles()).toBe(true);
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it('is safe when the disk has it after all, and the page says nothing then', async () => {
    const { hook, land } = await typeBack();
    refuseStorage();
    await disconnect(hook);
    server.refused['PUT a.prs'] = 500;
    await land();
    expect(canKeepUnsaved()).toBe(false);

    await goTo(hook, '127.0.0.1:3000');
    render(<KeptTextBar />);

    expect(screen.queryByText(/could not store/)).toBeNull();
    expect(canKeepUnsaved()).toBe(true);
    // Until the disk gets another text
    server.disk['a.prs'] = 'theirs';
    await act(() => report({ type: 'file:changed', path: 'a.prs' }));
    expect(screen.getByText(/could not store/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Discard the kept text/ })).toBeInTheDocument();
  });

  it('is safe again once nothing is left which the browser refused', async () => {
    await connect();
    type('a.prs', 'work');
    refuseStorage();
    act(() => keepUnsaved());
    type('a.prs', 'one');
    act(() => discardKept({ path: 'a.prs', content: 'work', server: 'localhost' }));

    expect(canKeepUnsaved()).toBe(true);
  });
});

describe('Discard of a text which another tab has discarded', () => {
  it('takes it out of this page too, and stores nothing', async () => {
    await connect();
    type('a.prs', 'work');
    act(() => keepUnsaved());
    localStorage.setItem(KEY, '[]');

    act(() => discardKept({ path: 'a.prs', content: 'work', server: 'localhost' }));

    expect(useKeptStore.getState().kept).toEqual([]);
    expect(kept()).toEqual([]);
  });
});

describe('Load from disk', () => {
  async function load(shown: string | undefined) {
    const focus = vi.fn();
    if (shown !== undefined) setFocusTarget({ focus, getModel: () => ({ getValue: () => shown }) });
    await connect();
    type('a.prs', 'work');
    server.disk['a.prs'] = 'newer';
    await act(() => report({ type: 'file:changed', path: 'a.prs' }));
    render(<DiskConflictBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Load a.prs from disk' }));
    await settle();
  }

  it('keeps the text in the browser when no editor can undo it', async () => {
    await load(undefined);

    expect(text('a.prs')).toBe('newer');
    expect(kept()).toEqual(['a.prs: work']);
  });

  it('keeps an older text too, which has no unsaved change', async () => {
    await connect();
    server.disk['a.prs'] = 'theirs';
    act(() => void page.actions.renameFile('a.prs', 'c.prs'));
    await settle();
    render(<DiskConflictBar />);

    fireEvent.click(screen.getByRole('button', { name: 'Load a.prs from disk' }));
    await settle();

    expect(text('a.prs')).toBe('theirs');
    expect(kept()).toEqual(['a.prs: one']);
    render(<KeptTextBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Open the kept text of a.prs' }));
    expect(text('a.prs')).toBe('one');
  });

  it('leaves the text to the undo of the editor which shows it', async () => {
    await load('work');

    expect(text('a.prs')).toBe('newer');
    expect(kept()).toEqual([]);
  });
});

describe('a rename which finds a version of somebody else', () => {
  it('keeps the only copy of the text after Disconnect', async () => {
    const hook = await connect();
    server.disk['a.prs'] = 'theirs';
    const answer = hold('GET a.prs');
    act(() => void page.actions.renameFile('a.prs', 'c.prs'));
    await settle();
    await disconnect(hook);
    expect(kept()).toEqual(['c.prs: one']);

    answer();
    await settle();

    expect(server.disk['a.prs']).toBe('theirs');
    expect(kept()).toEqual(['c.prs: one']);
  });

  it('keeps the copy when the new file cannot be created and the old one changed', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    server.disk['a.prs'] = 'work';
    server.refused['POST c.prs'] = 500;
    const answer = hold('POST c.prs');
    act(() => void page.actions.renameFile('a.prs', 'c.prs'));
    await settle();
    await disconnect(hook);
    server.disk['a.prs'] = 'theirs';
    act(() => store().setFiles([{ path: 'other.prs', content: '' }]));

    answer();
    await settle();

    expect(server.disk).toEqual({ 'a.prs': 'theirs', 'b.prs': 'two' });
    expect(kept()).toEqual(['c.prs: work']);
  });

  it('asks also when the file got its old name back meanwhile', async () => {
    await connect();
    type('a.prs', 'work');
    server.disk['a.prs'] = 'theirs';
    const answer = hold('GET a.prs');
    act(() => void page.actions.renameFile('a.prs', 'x.prs'));
    act(() => void page.actions.renameFile('x.prs', 'a.prs'));
    await settle();

    answer();
    await settle();

    expect(paths()).toContain('a.prs');
    expect(store().conflicts).toEqual({ 'a.prs': 'theirs' });
    expect(errors()).toContain('It changed on the disk.');
    expect(server.writes).toEqual([]);
  });
});

describe('a save which waits while the page goes to another server', () => {
  it('is not stopped by a question about the other server', async () => {
    const hook = await connect();
    type('a.prs', 'first');
    const answer = hold('PUT a.prs');
    const one = start(() => hook.result.current.saveFile('a.prs', 'first'));
    await settle();
    type('a.prs', 'second');
    const two = start(() => hook.result.current.saveFile('a.prs', 'second'));
    await goTo(hook, null);
    const first = server.disk;
    server.disk = { 'a.prs': 'theirs' };
    await goTo(hook, OTHER);
    expect(store().conflicts).toHaveProperty(['a.prs'], 'theirs');

    server.disk = first;
    server.writes = [];
    answer();
    await act(() => Promise.all([one, two]));

    expect(server.writes).toEqual(['PUT a.prs', 'PUT a.prs']);
    expect(server.disk['a.prs']).toBe('second');
    expect(store().conflicts).toHaveProperty(['a.prs'], 'theirs');
  });
});

describe('unsaved text which goes along to another server', () => {
  it('does not take the variables of the first project along', async () => {
    const hook = await connect();
    act(() => store().setEnvVars({ TOKEN: 'first' }));
    type('a.prs', 'work');
    await goTo(hook, null);

    await goTo(hook, '127.0.0.1:3000');
    expect(store().config.envVars).toEqual({ TOKEN: 'first' });
    await goTo(hook, null);
    await goTo(hook, OTHER);

    expect(store().config.envVars).toEqual({});
  });
});

describe('the project of a kept text', () => {
  it('is not the one of the server before', async () => {
    server.workspace = '/work/first';
    const hook = await connect();
    await disconnect(hook);
    server.workspace = '/work/second';
    hold('CONFIG');
    await goTo(hook, OTHER);

    type('a.prs', 'work');
    await disconnect(hook);

    expect(useKeptStore.getState().kept).toEqual([
      { path: 'a.prs', content: 'work', server: 'localhost' },
    ]);
  });

  it('stays the old one while the files of the next server are on their way', async () => {
    server.workspace = '/work/first';
    const hook = await connect();
    type('a.prs', 'work');
    hold('PUT a.prs');
    start(() => hook.result.current.saveFile('a.prs', 'work'));
    await disconnect(hook);
    server.workspace = '/work/second';
    hold('LIST');

    await goTo(hook, OTHER);

    expect(useKeptStore.getState().project).toBe('/work/first');
  });

  it('stays with its own computer while the files of another one are on their way', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    hold('PUT a.prs');
    start(() => hook.result.current.saveFile('a.prs', 'work'));
    await settle();
    act(() => store().setSaved(null));
    await goTo(hook, null);
    localStorage.clear();
    hold('LIST');

    await goTo(hook, '192.168.1.20:3000');
    act(() => keepUnsaved());

    expect(useKeptStore.getState().kept.map((one) => one.server)).toEqual(['localhost']);
  });

  it('is known when the files come after the config', async () => {
    server.workspace = '/work/first';
    const answer = hold('LIST');
    await connect();

    answer();
    await settle();

    expect(useKeptStore.getState().project).toBe('/work/first');
  });
});

describe('a text which was typed back while a save is on its way', () => {
  it('is kept at Disconnect, because the save can still replace it', async () => {
    const hook = await connect();
    type('a.prs', 'work');
    const answer = hold('PUT a.prs');
    const saving = start(() => save(hook, 'a.prs'));
    await settle();
    type('a.prs', 'one');

    await disconnect(hook);
    answer();
    await act(() => saving);

    expect(server.disk['a.prs']).toBe('work');
    expect(kept()).toEqual(['a.prs: one']);
    expect(mayReplaceFiles()).toBe(true);
  });
});

describe('a file which was deleted here and is new on the disk', () => {
  it('has no old question', async () => {
    await connect();
    type('a.prs', 'work');
    delete server.disk['a.prs'];
    await act(() => report({ type: 'file:deleted', path: 'a.prs' }));
    expect(store().conflicts).toEqual({ 'a.prs': null });
    act(() => page.actions.deleteFile('a.prs'));
    await settle();

    server.disk['a.prs'] = 'new';
    await act(() => report({ type: 'file:created', path: 'a.prs' }));

    expect(text('a.prs')).toBe('new');
    expect(store().conflicts).toEqual({});
  });
});
