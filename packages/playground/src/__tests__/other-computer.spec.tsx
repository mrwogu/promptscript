import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { usePlaygroundStore } from '../store';
import { saveDraft } from '../utils/draft';
import { computerOf, isLocalServer } from '../utils/server-address';
import { encodeState } from '../utils/share';
import { useKeptStore } from '../utils/unsaved-copy';

vi.mock('../components/Editor', () => ({ Editor: () => null }));
vi.mock('../hooks/useCompiler', () => ({ useCompiler: () => ({ compile: vi.fn() }) }));

const OTHER = '192.168.1.20:3000';
const initial = usePlaygroundStore.getState();
const store = () => usePlaygroundStore.getState();
const text = (path: string) => store().files.find((f) => f.path === path)?.content;
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 10)));
const requests = () => vi.mocked(fetch).mock.calls.map(([url]) => new URL(String(url)).host);

/** Every server has the file a.prs with its own address as the text. */
async function fakeFetch(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input));
  if (url.pathname === '/api/health') return Response.json({});
  if (url.pathname === '/api/config') return Response.json({ mode: 'readwrite', project: null });
  if (url.pathname === '/api/files') return Response.json({ files: [{ path: 'a.prs' }] });
  return Response.json({ content: url.host });
}

async function open(address: string) {
  window.history.replaceState(null, '', address);
  render(<App />);
  await settle();
  await settle();
}

async function connectTo(address: string) {
  fireEvent.click(screen.getByText('Connect to local server'));
  fireEvent.change(screen.getByPlaceholderText('127.0.0.1:3000'), { target: { value: address } });
  fireEvent.click(screen.getByText('Connect'));
  await settle();
  await settle();
}

const disconnect = () => fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
const offer = () => screen.queryByRole('button', { name: 'Open the kept text of a.prs' });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('prs-playground-visited', '1');
  usePlaygroundStore.setState(initial, true);
  useKeptStore.setState({ kept: [], project: undefined, server: undefined, unstored: false });
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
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
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('a link to a server', () => {
  it.each(['127.0.0.1:3000', 'localhost:8080', '[::1]:3000'])(
    'connects to %s without a question',
    async (address) => {
      await open(`/?server=${address}`);

      expect(window.confirm).not.toHaveBeenCalled();
      expect(text('a.prs')).toBe(address);
      expect(screen.getByText('Connected')).toBeInTheDocument();
    }
  );

  it('asks once before it connects to another computer', async () => {
    vi.mocked(window.confirm).mockImplementation(() => {
      expect(fetch).not.toHaveBeenCalled();
      return true;
    });
    await open(`/?server=${OTHER}`);

    expect(window.confirm).toHaveBeenCalledTimes(1);
    const question = vi.mocked(window.confirm).mock.lastCall![0];
    expect(question).toContain(OTHER);
    expect(question).toContain('show the files of this server, and what you save goes there');
    expect(text('a.prs')).toBe(OTHER);
    expect(screen.getByText('Connected to another computer')).toBeInTheDocument();
    expect(screen.getByText(OTHER)).toHaveClass('text-yellow-400');

    // A reload of the connected page
    cleanup();
    await open(`/?server=${OTHER}`);
    expect(window.confirm).toHaveBeenCalledTimes(1);
  });

  it('opens the normal page with the local copy after a no', async () => {
    const files = [{ path: 'mine.prs', content: 'my work' }];
    saveDraft({ url: 'http://localhost/other', state: encodeState(files, 'claude') });
    vi.mocked(window.confirm).mockReturnValue(false);

    await open(`/?server=${OTHER}`);

    expect(fetch).not.toHaveBeenCalled();
    expect(window.location.search).not.toContain('server');
    expect(text('mine.prs')).toBe('my work');
    expect(screen.getByText('Connect to local server')).toBeInTheDocument();
  });

  it('asks nothing about an address which the user types', async () => {
    await open('/');

    await connectTo(OTHER);

    expect(window.confirm).not.toHaveBeenCalled();
    expect(text('a.prs')).toBe(OTHER);
  });

  it('asks nothing about a text which is no address', async () => {
    await open('/?server=a/b');

    expect(window.confirm).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText(/This is not a server address/)).toBeInTheDocument();
  });
});

describe('kept text and another computer', () => {
  it('is offered only for the computer it came from', async () => {
    await open('/?server=127.0.0.1:3000');
    act(() => store().updateFile('a.prs', 'work'));
    disconnect();
    await settle();

    await connectTo(OTHER);
    expect(text('a.prs')).toBe(OTHER);
    expect(offer()).toBeNull();
    disconnect();
    await settle();

    await connectTo('localhost:4000');
    expect(offer()).toBeInTheDocument();
  });

  it.each(['127.0.0.1:3000', OTHER])(
    'offers text of an older version on %s, and says that its server is not known',
    async (address) => {
      // The old format has no server
      const old = [{ path: 'a.prs', content: 'old work' }];
      localStorage.setItem('prs-playground-unsaved', JSON.stringify(old));
      useKeptStore.setState({ kept: old });
      await open('/');

      await connectTo(address);

      expect(offer()).toBeInTheDocument();
      expect(screen.getByText(/The server of this text is not known/)).toBeInTheDocument();
      expect(useKeptStore.getState().kept).toEqual(old);
      expect(localStorage.getItem('prs-playground-unsaved')).toBe(JSON.stringify(old));
    }
  );

  it('takes no unsaved text along after a lost connection', async () => {
    await open('/?server=127.0.0.1:3000');
    const { saved } = store();
    disconnect();
    await settle();
    // The files and what is known of the disk stay when the server is lost
    act(() => {
      store().setSaved(saved);
      store().updateFile('a.prs', 'work');
    });
    vi.mocked(fetch).mockClear();

    await connectTo(OTHER);

    expect(new Set(requests())).toEqual(new Set([OTHER]));
    expect(text('a.prs')).toBe(OTHER);
    expect(store().conflicts).toEqual({});
    expect(useKeptStore.getState().kept).toMatchObject([{ content: 'work', server: 'localhost' }]);
    expect(offer()).toBeNull();
  });

  it.each([
    ['asks before another computer', OTHER, 1],
    ['asks nothing before the same computer', 'localhost:4000', 0],
  ])('%s when the browser cannot keep the text', async (_, address, questions) => {
    await open('/?server=127.0.0.1:3000');
    const { saved } = store();
    disconnect();
    await settle();
    act(() => {
      store().setSaved(saved);
      store().updateFile('a.prs', 'work');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    vi.mocked(window.confirm).mockReturnValue(false);

    await connectTo(address);

    expect(window.confirm).toHaveBeenCalledTimes(questions);
    expect(text('a.prs')).toBe('work');
  });
});

describe('the computer of a server', () => {
  it.each([
    ['localhost', true],
    ['127.0.0.1:3000', true],
    ['[::1]:3000', true],
    ['127.0.0.2:3000', false],
    ['localhost.example.com', false],
    ['[::2]:3000', false],
    [OTHER, false],
  ])('%s is local: %s', (host, isLocal) => {
    expect(isLocalServer(host)).toBe(isLocal);
    expect(computerOf(host)).toBe(isLocal ? 'localhost' : host);
  });
});
