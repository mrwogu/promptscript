import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { usePlaygroundStore } from '../store';
import { loadDraft } from '../utils/draft';
import { decodeState, encodeState } from '../utils/share';

vi.mock('../components/Editor', () => ({ Editor: () => <div /> }));

const initial = usePlaygroundStore.getState();
const store = () => usePlaygroundStore.getState();
const wait = () => act(() => vi.advanceTimersByTimeAsync(1100));
const type = async (content: string) => {
  act(() => store().updateFile('served.prs', content));
  await wait();
};

let socket: {
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: unknown;
  close: () => void;
};
let down: boolean;
/** The list of files does not come. */
let slow: boolean;
/** The request for the list of files is given up. */
let timedOut: boolean;

async function fakeFetch(input: RequestInfo | URL): Promise<Response> {
  const url = String(input);
  if (down) throw new TypeError('down');
  if (url.endsWith('/api/health')) return Response.json({});
  if (url.endsWith('/api/config')) return Response.json({ mode: 'readwrite', project: null });
  if (url.endsWith('/api/files') && timedOut) throw new DOMException('late', 'TimeoutError');
  if (url.endsWith('/api/files') && slow) return new Promise<Response>(() => {});
  if (url.endsWith('/api/files')) return Response.json({ files: [{ path: 'served.prs' }] });
  return Response.json({ content: 'served secret' });
}

async function open(address = '/') {
  window.history.replaceState(null, '', address);
  usePlaygroundStore.setState(initial, true);
  const page = render(<App />);
  await wait();
  return page;
}

async function connectWithButton() {
  fireEvent.click(screen.getByRole('button', { name: 'Connect to local server' }));
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await wait();
  act(() => socket.onopen?.());
  await wait();
}

async function disconnect() {
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  await wait();
}

async function loseConnection() {
  down = true;
  for (let i = 0; i < 6; i++) {
    act(() => socket.onclose?.());
    await act(() => vi.advanceTimersByTimeAsync(31000));
  }
}

async function paste(content: string) {
  const link = encodeState([{ path: 'served.prs', content }]);
  act(() => {
    window.history.replaceState(null, '', `${window.location.search}#s=${link}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await wait();
}

/** Everything which a reload or another visit can read. */
function kept(): string {
  const draft = loadDraft();
  const address = new URL(window.location.href).hash.slice('#s='.length);
  return JSON.stringify([
    window.location.href,
    address && decodeState(address),
    draft && decodeState(draft.state),
  ]);
}

const asksBeforeClose = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(() => {
  vi.useFakeTimers();
  down = false;
  slow = false;
  timedOut = false;
  localStorage.clear();
  localStorage.setItem('prs-playground-visited', '1');
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('WebSocket', function FakeSocket() {
    socket = { onopen: null, onclose: null, onmessage: null, close: () => {} } as typeof socket;
    return socket;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('files of prs serve', () => {
  it('stay out of the address and the local copy after a connect with the button', async () => {
    await open();
    await connectWithButton();
    act(() => store().setEnvVars({ TOKEN: 'secret value' }));
    await type('served secret, edited');

    expect(window.location.hash).toBe('');
    await disconnect();
    await type('served secret, after');

    expect(window.location.hash).toBe('');
    expect(kept()).not.toContain('secret');
  });

  it('do not come back after a disconnect, a reload and an edit', async () => {
    const page = await open();
    await connectWithButton();
    await disconnect();
    page.unmount();
    await open(window.location.href);
    const file = store().files[0]!;
    act(() => store().updateFile(file.path, `${file.content} typed later`));
    await wait();

    expect(kept()).not.toContain('served secret');
  });

  it('make the page ask before it closes on edits after a disconnect', async () => {
    await open();
    await connectWithButton();
    expect(asksBeforeClose()).toBe(false);
    await disconnect();
    expect(asksBeforeClose()).toBe(false);

    await type('typed after');

    expect(asksBeforeClose()).toBe(true);
  });

  it('make the page ask before it closes when the browser could not keep the text', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await open();
    await connectWithButton();
    await type('typed, not saved');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });

    await disconnect();

    expect(asksBeforeClose()).toBe(true);
  });

  it('stop asking before a close when the browser takes the text later', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await open();
    await connectWithButton();
    await type('typed, not saved');
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    await disconnect();
    full.mockRestore();

    // The first try to close stores the text
    asksBeforeClose();

    expect(asksBeforeClose()).toBe(false);
    expect(localStorage.getItem('prs-playground-unsaved')).toContain('typed, not saved');
  });

  it('offer your project beside equal files after a disconnect', async () => {
    const mine = encodeState([{ path: 'served.prs', content: 'served secret' }]);
    localStorage.setItem('prs-playground-own', JSON.stringify({ state: mine }));
    // As another tab would tell it
    act(() => void window.dispatchEvent(new Event('storage')));
    await open();
    await connectWithButton();

    await disconnect();

    expect(screen.getByRole('button', { name: 'Go back to your project' })).toBeInTheDocument();
  });

  it.each(['/', '/?server=127.0.0.1:3000'])(
    'give way to a link after a lost connection, opened at %s',
    async (address) => {
      await open(address);
      if (address === '/') await connectWithButton();
      else act(() => socket.onopen?.());
      await wait();
      await loseConnection();

      await paste('from a link');
      await type('typed into the link');

      expect(window.location.search).not.toContain('server');
      expect(store().saved).toBeNull();
      expect(kept()).toContain('typed into the link');
    }
  );

  it('stay on the page after a no when the browser cannot keep the text of a lost server', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await open();
    await connectWithButton();
    await type('typed, not saved');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    await loseConnection();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    await paste('from a link');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(store().files[0]?.content).toBe('typed, not saved');
    expect(store().saved).not.toBeNull();
  });

  it('keep the link out while the connection through `?server` is alive', async () => {
    await open('/?server=127.0.0.1:3000');
    act(() => socket.onopen?.());
    await wait();

    await paste('from a link');

    expect(store().files[0]?.content).toBe('served secret');
  });

  it('stay out after a link while connected and a disconnect', async () => {
    await open();
    await connectWithButton();
    await paste('from a link');
    await disconnect();
    await type('typed after');

    expect(window.location.hash).toBe('');
    expect(loadDraft()).toBeNull();
  });

  it('keeps of a link only what the user has typed', async () => {
    await open();
    await connectWithButton();
    await paste('from a link');
    await disconnect();

    expect(localStorage.getItem('prs-playground-unsaved') ?? '').not.toContain('from a link');
  });

  it('keeps text which the user typed into a link', async () => {
    await open();
    await connectWithButton();
    await paste('from a link');
    await type('typed into it');
    await disconnect();

    expect(localStorage.getItem('prs-playground-unsaved')).toContain('typed into it');
  });
});

const SERVER = '/?server=127.0.0.1:3000';
const starter = () => store().files[0]!;
const typeHere = async (word: string) => {
  act(() => store().updateFile(starter().path, `${starter().content} ${word}`));
  await wait();
};
const ownCopy = () => {
  const stored = JSON.parse(localStorage.getItem('prs-playground-own')!) as { state: string };
  return JSON.stringify(decodeState(stored.state)!.files);
};

describe('a link with ?server= and no files of the server', () => {
  it('opens when the server never answered', async () => {
    down = true;
    const confirm = vi.spyOn(window, 'confirm');
    await open(SERVER);

    await paste('LINKED');

    expect(starter().content).toBe('LINKED');
    expect(window.location.search).not.toContain('server');
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each([true, false])('asks before it replaces typed text, answer %s', async (yes) => {
    down = true;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(yes);
    await open(SERVER);
    await typeHere('typed');

    await paste('LINKED');

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(starter().content === 'LINKED').toBe(yes);
    expect(window.location.search.includes('server')).toBe(!yes);
    expect(window.location.hash === '').toBe(!yes);
    expect(asksBeforeClose()).toBe(!yes);
  });

  it('says why it is not opened while the page connects', async () => {
    slow = true;
    await open(SERVER);

    await paste('LINKED');

    expect(starter().content).not.toBe('LINKED');
    expect(window.location.hash).toBe('');
    expect(screen.getByText(/The link was not opened/)).toBeInTheDocument();
  });
});

describe('Disconnect before the files of the server are shown', () => {
  async function leaveEarly(typed?: string) {
    const page = await open();
    await typeHere('MY WORK');
    page.unmount();
    slow = true;
    await open(SERVER);
    act(() => socket.onopen?.());
    await wait();
    if (typed) await typeHere(typed);
    await disconnect();
  }

  it('shows your project again when the list of files got no answer', async () => {
    const page = await open();
    await typeHere('MY WORK');
    page.unmount();
    timedOut = true;
    await open(SERVER);
    act(() => socket.onopen?.());
    await wait();

    await disconnect();

    expect(starter().content).toContain('MY WORK');
    expect(window.location.search).not.toContain('server');
    expect(asksBeforeClose()).toBe(false);
  });

  it('shows your project again, which the next letter does not replace', async () => {
    await leaveEarly();
    expect(starter().content).toContain('MY WORK');
    expect(window.location.search).not.toContain('server');

    await typeHere('more');

    expect(ownCopy()).toContain('MY WORK more');
  });

  it('keeps your project when something was typed meanwhile', async () => {
    const confirm = vi.spyOn(window, 'confirm');

    await leaveEarly('meanwhile');
    await typeHere('more');

    expect(starter().content).toContain('meanwhile more');
    expect(ownCopy()).toContain('MY WORK');
    expect(ownCopy()).not.toContain('meanwhile');
    expect(loadDraft() && decodeState(loadDraft()!.state)!.files[0]!.content).toContain('MY WORK');
    expect(asksBeforeClose()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('settings which were changed before the files of the server came', () => {
  it.each([
    ['a setting', () => store().setFormatting({ printWidth: 120 })],
    ['the entry', () => store().setEntryFile(starter().path)],
  ])('stay after a Disconnect, with %s', async (_, change) => {
    const page = await open();
    await typeHere('MY WORK');
    page.unmount();
    slow = true;
    await open(SERVER);
    act(() => socket.onopen?.());
    await wait();
    act(change);
    await wait();
    const { config, entryFile } = store();

    await disconnect();

    expect(store().config).toBe(config);
    expect(store().entryFile).toBe(entryFile);
    expect(asksBeforeClose()).toBe(true);
    expect(ownCopy()).toContain('MY WORK');
  });
});
