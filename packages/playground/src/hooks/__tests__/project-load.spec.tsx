import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useUrlState } from '../useUrlState';
import { useLocalFiles } from '../useLocalFiles';
import { usePlaygroundStore } from '../../store';
import { EXAMPLES, applyExample } from '../../components/ExampleGallery';
import { decodeState, encodeState } from '../../utils/share';
import { loadDraft } from '../../utils/draft';

const fetchConfig = vi.hoisted(() => vi.fn().mockResolvedValue(null));

vi.mock('../../providers/local-file-provider', () => {
  class LocalFileProvider {
    listFiles = vi.fn().mockResolvedValue([{ path: 'served.prs' }]);
    readFile = vi.fn().mockResolvedValue('from disk');
    fetchConfig = fetchConfig;
    close = vi.fn();
    isClosed = false;
  }
  return { LocalFileProvider };
});

const initial = usePlaygroundStore.getState();
const store = () => usePlaygroundStore.getState();
const PLAIN = `/#s=${encodeState([{ path: 'project.prs', content: 'plain' }])}`;
const draftFiles = () => decodeState(loadDraft()?.state ?? '')?.files;

/** Open the page on an address, as a fresh load does. */
function open(address: string) {
  window.history.replaceState(null, '', address);
  usePlaygroundStore.setState(initial, true);
  return renderHook(() => useUrlState());
}

/** A link which is opened in the same tab changes only the fragment. */
function follow(address: string): void {
  window.history.replaceState(null, '', address);
  act(() => void window.dispatchEvent(new HashChangeEvent('hashchange')));
}

/** Change the project the way a user does, with a variable and other settings. */
function customize(): void {
  act(() => {
    store().setEnvVar('TOKEN', 'secret');
    store().setTargetEnabled('claude', false);
    store().setFormatting({ tabWidth: 4 });
    store().setActiveFormatter('cursor');
  });
}

const settings = () => {
  const { config, activeFormatter } = store();
  return { config, activeFormatter };
};

/** Connect by hand and disconnect again, as the address shows it. */
async function visitServer(host: string): Promise<void> {
  const server = renderHook(() => useLocalFiles(host, vi.fn()));
  window.history.replaceState(null, '', `/?server=${host}`);
  await act(() => vi.advanceTimersByTimeAsync(10));
  server.unmount();
  window.history.replaceState(null, '', '/');
}

describe('loading a project', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    usePlaygroundStore.setState(initial, true);
  });

  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['the timer', () => act(() => vi.advanceTimersByTime(1000))],
    ['the closing page', () => act(() => void window.dispatchEvent(new Event('pagehide')))],
  ])('keeps no served file after a quick disconnect, by %s', async (_, save) => {
    const page = open('/');

    await visitServer('localhost:3000');
    expect(store().files[0]?.content).toBe('from disk');
    save();

    expect(loadDraft()).toBeNull();
    page.unmount();
  });

  it('keeps the last edits of a project which a link replaces', () => {
    const page = open('/');
    act(() => store().updateFile('project.prs', 'typed just now'));
    const address = window.location.href;

    follow(PLAIN);

    expect(draftFiles()?.[0]?.content).toBe('typed just now');
    expect(loadDraft()?.url).toBe(address);
    expect(store().files[0]?.content).toBe('plain');
    page.unmount();
  });

  it('keeps them under the address which the last load or sync left', () => {
    const page = open(PLAIN);
    act(() => vi.advanceTimersByTime(1000));
    const address = window.location.href;
    act(() => store().updateFile('project.prs', 'typed just now'));

    follow(`/#s=${encodeState([{ path: 'project.prs', content: 'other' }])}`);

    expect(loadDraft()?.url).toBe(address);
    page.unmount();
  });

  it('gives a link without settings the same ones as a fresh load', () => {
    const fresh = open(PLAIN);
    const expected = settings();
    fresh.unmount();

    const page = open('/');
    customize();
    follow(PLAIN);

    expect(settings()).toEqual(expected);
    page.unmount();
  });

  it('gives an example no settings of the project before it', () => {
    const example = EXAMPLES.find((e) => e.id === 'hello-world')!;
    applyExample(example);
    const expected = settings();

    customize();
    applyExample(example);

    expect(settings()).toEqual(expected);
  });

  it('gives a served project no variables of the project before it', async () => {
    const page = open('/');
    customize();

    await visitServer('localhost:3000');

    expect(store().config.envVars).toEqual({});
    expect(store().config.targets.claude.enabled).toBe(true);
    page.unmount();
  });

  it('keeps the settings of the same server when its config comes again', async () => {
    const page = open('/');
    await visitServer('localhost:3000');
    act(() => store().setFormatting({ tabWidth: 4 }));
    fetchConfig.mockResolvedValueOnce({ targets: ['claude'] });

    await visitServer('localhost:3000');

    expect(store().config.formatting.tabWidth).toBe(4);
    expect(store().activeFormatter).toBe('claude');
    page.unmount();
  });

  it('keeps the variables which were set for the same server', async () => {
    const page = open('/');
    await visitServer('localhost:3000');
    act(() => store().setEnvVar('NAME', 'mine'));

    await visitServer('localhost:3000');

    expect(store().config.envVars).toEqual({ NAME: 'mine' });
    page.unmount();
  });
});
