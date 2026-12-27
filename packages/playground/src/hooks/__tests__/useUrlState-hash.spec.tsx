import { StrictMode } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import LZString from 'lz-string';
import { useShare, useUrlState } from '../useUrlState';
import { usePlaygroundStore } from '../../store';
import { decodeState, encodeState, getEncodedState } from '../../utils/share';
import { loadDraft, saveDraft } from '../../utils/draft';

const SHARED = [{ path: 'project.prs', content: 'shared' }];

/** Open the page on an address, as a fresh load does. */
function open(address: string) {
  window.history.replaceState(null, '', address);
  usePlaygroundStore.setState(initial, true);
  return renderHook(() => useUrlState());
}

function edit(content: string): void {
  act(() => usePlaygroundStore.getState().updateFile('project.prs', content));
}

function wait(): void {
  act(() => vi.advanceTimersByTime(1000));
}

const content = () => usePlaygroundStore.getState().files[0]?.content;
const addressState = () => decodeState(getEncodedState(new URL(window.location.href)) ?? '');
const initial = usePlaygroundStore.getState();

describe('useUrlState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['the fragment', '/#s='],
    ['the query of an older link', '/?s='],
  ])('loads a link with the state in %s and writes it to the fragment', (_, prefix) => {
    const page = open(prefix + encodeState(SHARED));
    wait();

    expect(content()).toBe('shared');
    const url = new URL(window.location.href);
    expect(url.searchParams.has('s')).toBe(false);
    expect(url.hash).toContain('#s=');
    expect(addressState()?.files).toEqual(SHARED);
    page.unmount();
  });

  it('keeps a copy of edits and restores it on the bare address', () => {
    const first = open('/');
    edit('my work');
    wait();
    first.unmount();

    const second = open('/');

    expect(content()).toBe('my work');
    expect(usePlaygroundStore.getState().notice).toBe('Restored your last work from this browser.');
    second.unmount();
  });

  it('keeps an edit which a reload was faster than', () => {
    const address = `/#s=${encodeState(SHARED)}`;
    const first = open(address);
    wait();
    edit('not in the address yet');
    const before = window.location.href;
    act(() => void window.dispatchEvent(new Event('pagehide')));
    first.unmount();

    const second = open(before);

    expect(content()).toBe('not in the address yet');
    second.unmount();
  });

  it.each([
    ['a link', `/#s=${encodeState(SHARED)}`],
    ['an example', '/?e=hello-world'],
  ])('says that the copy was restored over %s', (_, address) => {
    const first = open(address);
    edit('typed and closed at once');
    const before = window.location.href;
    act(() => void window.dispatchEvent(new Event('pagehide')));
    first.unmount();

    const second = open(before);

    expect(usePlaygroundStore.getState().notice).toBe('Restored your last work from this browser.');
    second.unmount();
  });

  it('says nothing on a reload when the address holds the same state', () => {
    const first = open('/');
    edit('my work');
    wait();
    const after = window.location.href;
    first.unmount();

    const second = open(after);

    expect(content()).toBe('my work');
    expect(usePlaygroundStore.getState().notice).toBeNull();
    second.unmount();
  });

  it('does not replace the copy when a link is only opened', () => {
    const first = open('/');
    edit('my work');
    wait();
    first.unmount();

    const second = open(`/#s=${encodeState(SHARED)}`);
    wait();
    act(() => void window.dispatchEvent(new Event('pagehide')));

    expect(content()).toBe('shared');
    expect(decodeState(loadDraft()!.state)?.files[0]?.content).toBe('my work');
    second.unmount();
  });

  it('keeps no copy of a connected project', () => {
    const page = open('/');
    window.history.replaceState(null, '', '/?server=localhost:3000');

    edit('from disk');
    wait();

    expect(loadDraft()).toBeNull();
    page.unmount();
  });

  it('loads the address once when React runs the effects twice', () => {
    window.history.replaceState(null, '', '/#s=broken');
    const setNotice = vi.fn();
    usePlaygroundStore.setState({ ...initial, setNotice }, true);

    const page = renderHook(() => useUrlState(), { wrapper: StrictMode });

    expect(setNotice.mock.calls.filter(([text]) => text !== null)).toHaveLength(1);
    page.unmount();
  });

  it('loads a link which is pasted into the address bar', () => {
    const page = open('/');

    window.history.replaceState(null, '', `/#s=${encodeState(SHARED)}`);
    act(() => void window.dispatchEvent(new HashChangeEvent('hashchange')));

    expect(content()).toBe('shared');
    page.unmount();
  });

  it('asks before a pasted link replaces text which a server did not save', () => {
    const page = open('/');
    const { fileId, markUnsent } = usePlaygroundStore.getState();
    edit('typed');
    markUnsent(fileId('project.prs'));
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const before = window.location.href;

    window.history.replaceState(null, '', `/#s=${encodeState(SHARED)}`);
    act(() => void window.dispatchEvent(new HashChangeEvent('hashchange')));

    expect(ask).toHaveBeenCalledTimes(1);
    expect(content()).toBe('typed');
    // A reload keeps the project and does not open the link
    expect(window.location.href).toBe(before);
    ask.mockRestore();
    storage.mockRestore();
    page.unmount();
  });

  it('restores the entry file and drops settings which the copy no longer may hold', () => {
    const files = [...SHARED, { path: 'service.prs', content: 'two' }];
    const config = { targets: { gone: { enabled: true } } };
    const state = LZString.compressToEncodedURIComponent(
      JSON.stringify({ files, entry: 'service.prs', config, version: '1' })
    );
    saveDraft({ url: 'http://localhost/#s=old', state });

    const page = open('/');
    wait();

    expect(usePlaygroundStore.getState().entryFile).toBe('service.prs');
    expect(usePlaygroundStore.getState().config.targets).not.toHaveProperty('gone');
    expect(addressState()?.entry).toBe('service.prs');
    page.unmount();
  });

  it('keeps the default file when the address is broken', () => {
    const first = open('/');
    edit('my work');
    wait();
    first.unmount();

    const second = open('/#s=broken');

    expect(content()).toBe(initial.files[0]?.content);
    second.unmount();
  });
});

describe('useShare', () => {
  beforeEach(() => {
    usePlaygroundStore.setState(initial, true);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });

  async function share(): Promise<string | null> {
    const { result, unmount } = renderHook(() => useShare());
    await act(async () => {
      await result.current();
    });
    unmount();
    return usePlaygroundStore.getState().notice;
  }

  it('says nothing about a short link without variables', async () => {
    expect(await share()).toBeNull();
  });

  it('says nothing about the link when it could not be copied', async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error('denied'));
    usePlaygroundStore.getState().setEnvVar('TOKEN', 'x');

    expect(await share()).toBeNull();
  });

  it('warns that the link holds the variables', async () => {
    usePlaygroundStore.getState().setEnvVar('TOKEN', 'x');

    expect(await share()).toContain('values of your environment variables');
  });

  it('warns about a very long link', async () => {
    const noise = Array.from({ length: 3000 }, (_, i) => Math.sin(i).toString(36)).join(' ');
    usePlaygroundStore.getState().updateFile('project.prs', noise);

    expect(await share()).toMatch(/The link is \d+ characters long/);
  });
});
