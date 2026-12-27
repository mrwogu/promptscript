import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DiskConflictBar } from '../components/DiskConflictBar';
import { Editor } from '../components/Editor';
import { FileErrorBar } from '../components/FileErrorBar';
import { NoticeBar } from '../components/NoticeBar';
import { usePlaygroundStore } from '../store';
import { setFocusTarget } from '../utils/editor-focus';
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

beforeEach(() => {
  resetFakeServer();
});

afterEach(() => {
  setFocusTarget(null);
  vi.restoreAllMocks();
});

describe('saves without a known disk version', () => {
  it('writes nothing while the project is loading', async () => {
    server.disk = { 'project.prs': 'real project' };
    const open = hold('LIST');
    const hook = await connect();
    render(<Editor />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading the project...');
    await save(hook, 'project.prs');
    expect(errors()).toContain('project.prs was not saved. The project is not loaded.');
    await act(async () => open());
    await settle();

    expect(server.writes).toEqual([]);
    expect(text('project.prs')).toBe('real project');
    expect(screen.getByTestId('monaco')).toBeInTheDocument();
  });

  it('loads the other files when one is refused, and says which', async () => {
    server.refused = { 'GET a.prs': 403 };

    await connect();

    expect(paths()).toEqual(['b.prs']);
    expect(errors()).toContain('Could not load a.prs. The server refused the file: Forbidden.');
  });

  it('shows no file when the list is refused', async () => {
    server.refused = { LIST: 403 };
    const hook = await connect();
    render(<Editor />);

    expect(paths()).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('No file to show.');
    expect(errors()).toContain('Could not load the project.');
    await act(() => hook.result.current.saveFile('project.prs', 'example'));
    expect(server.writes).toEqual([]);
  });

  it('keeps the files of the browser when nothing answers', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));

    await connect();

    expect(paths()).toEqual(['project.prs']);
    expect(store().loading).toBe(false);
  });

  it('drops the answer of a server which was left', async () => {
    server.refused = { LIST: 403 };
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
    server.disk['c.prs'] = 'theirs';

    await save(hook, 'c.prs');

    expect(server.disk['c.prs']).toBe('theirs');
    expect(store().conflicts).toEqual({ 'c.prs': 'theirs' });
  });

  it('asks before it brings back a file which is gone', async () => {
    const hook = await connect();
    delete server.disk['a.prs'];
    render(<DiskConflictBar />);

    await save(hook, 'a.prs');

    expect(server.writes).toEqual([]);
    expect(store().conflicts).toEqual({ 'a.prs': null });
    expect(errors()).toContain('Could not save a.prs. It is gone from the disk.');
    fireEvent.click(screen.getByRole('button', { name: 'Keep my text of a.prs' }));
    await save(hook, 'a.prs');
    expect(server.disk['a.prs']).toBe('one');
  });

  it('says that a file is gone when the write itself finds out', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    server.refused = { 'PUT a.prs': 404 };

    await save(hook, 'a.prs');

    expect(errors()).toContain('The file is not on the disk.');
  });

  it('writes nothing when the disk cannot be read first', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    server.refused = { 'GET a.prs': 500 };

    await save(hook, 'a.prs');

    expect(server.writes).toEqual([]);
    expect(errors()).toContain('Could not save a.prs.');
  });
});

describe('rename and delete read the file first', () => {
  it('does not rename a file which has a newer text on the disk', async () => {
    await connect();
    server.disk['a.prs'] = 'newer';
    render(<DiskConflictBar />);

    act(() => void page.actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(server.writes).toEqual([]);
    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(errors()).toContain('Could not rename a.prs. It changed on the disk.');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'a.prs changed on the disk and the text here is older.'
    );
  });

  it('does not rename a file which is gone from the disk', async () => {
    await connect();
    delete server.disk['a.prs'];

    act(() => void page.actions.renameFile('a.prs', 'c.prs'));
    await settle();

    expect(server.writes).toEqual([]);
    expect(store().conflicts).toEqual({ 'a.prs': null });
  });

  it('does not delete a file which has a newer text on the disk', async () => {
    await connect();
    server.disk['a.prs'] = 'newer';

    act(() => page.actions.deleteFile('a.prs'));
    await settle();

    expect(server.disk['a.prs']).toBe('newer');
    expect(paths()).toEqual(['a.prs', 'b.prs']);
    expect(store().conflicts).toEqual({ 'a.prs': 'newer' });
  });

  it('sends no delete for a file which is already gone', async () => {
    await connect();
    delete server.disk['a.prs'];

    act(() => page.actions.deleteFile('a.prs'));
    await settle();

    expect(server.writes).toEqual([]);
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

    expect(server.disk['a.prs']).toBe('AB');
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
    expect(server.disk['a.prs']).toBe('mine');
    expect(store().conflicts).toEqual({});
  });

  it('renames after a save which is on its way, and leaves no old file', async () => {
    const hook = await connect();
    type('a.prs', 'typed');
    const open = hold('PUT a.prs');
    act(() => void hook.result.current.saveFile('a.prs', 'typed'));
    await settle();
    act(() => void page.actions.renameFile('a.prs', 'c.prs'));

    await act(async () => open());
    await settle();

    expect(server.disk).toEqual({ 'b.prs': 'two', 'c.prs': 'typed' });
    expect(server.writes).toEqual(['PUT a.prs', 'POST c.prs', 'DELETE a.prs']);
  });

  it('restores after a delete which is on its way', async () => {
    await connect();
    const open = hold('DELETE a.prs');
    const { deleteFile, restoreFile } = page.actions;
    act(() => deleteFile('a.prs'));
    await settle();
    act(() => restoreFile());

    await act(async () => open());
    await settle();

    expect(server.disk['a.prs']).toBe('one');
    expect(paths()).toContain('a.prs');
  });
});

describe('after the connection comes back', () => {
  it('keeps a file which was created while the list was on its way', async () => {
    await connect();
    const open = hold('LIST');
    const resynced = start(() => report({ type: 'resync' }));
    await settle();
    act(() => page.actions.createFile('new.prs', 'text'));
    await settle();

    await act(async () => {
      open();
      await resynced;
    });

    expect(text('new.prs')).toBe('text');
  });

  it('compares the other files when one cannot be read', async () => {
    await connect();
    server.disk = { 'a.prs': 'A2', 'b.prs': 'B2' };
    server.refused = { 'GET a.prs': 403 };

    await act(() => report({ type: 'resync' }));

    expect(text('b.prs')).toBe('B2');
    expect(errors()).toContain('Could not load a.prs.');
  });

  it('ignores a change which is reported after the first load failed', async () => {
    server.refused = { LIST: 500 };
    await connect();
    server.refused = {};

    await act(() => report({ type: 'file:changed', path: 'a.prs' }));

    expect(paths()).toEqual([]);
  });
});

describe('a file which is deleted while it is open', () => {
  it('says so, and gives the keys to no other file', async () => {
    provideCompletions.mockClear();
    await connect();
    render(<Editor />);
    delete server.disk['a.prs'];

    await act(() => report({ type: 'file:deleted', path: 'a.prs' }));
    server.disk['c.prs'] = 'new';
    await act(() => report({ type: 'file:created', path: 'c.prs' }));

    expect(store().activeFile).toBe('a.prs');
    expect(screen.queryByTestId('monaco')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('a.prs was deleted on the disk.');
    server.disk['a.prs'] = 'again';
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
