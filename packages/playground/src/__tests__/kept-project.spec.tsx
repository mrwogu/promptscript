import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { DEFAULT_CONFIG } from '../store';
import { decodeState, encodeState } from '../utils/share';

vi.mock('../components/Editor', () => ({ Editor: () => <div /> }));
// Each tab imports the whole page again, which is slow on a busy machine
vi.setConfig({ testTimeout: 30_000 });

/** A page with modules of its own, as a browser tab has. */
async function tab(address = '/') {
  vi.resetModules();
  const { App } = await import('../App');
  const { usePlaygroundStore: store } = await import('../store');
  window.history.replaceState(null, '', address);
  const view = render(<App />);
  const ui = within(view.container);
  const page = {
    ui,
    store: () => store.getState(),
    text: () => store.getState().files[0]!.content,
    async type(content: string) {
      act(() => store.getState().updateFile(store.getState().files[0]!.path, content));
      await wait();
    },
    async click(name: string) {
      fireEvent.click(ui.getByRole('button', { name }));
      await wait();
    },
    async pick(example: string) {
      // Without storage every visit is a first one, and the gallery is open already
      if (!ui.queryByText(example)) fireEvent.click(ui.getByRole('button', { name: 'Examples' }));
      fireEvent.click(ui.getByText(example));
      await wait();
    },
    async paste(content: string) {
      act(() => {
        window.history.replaceState(null, '', linkTo(content));
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      await wait();
    },
    async reload() {
      const current = window.location.href;
      view.unmount();
      return tab(current);
    },
  };
  await wait();
  return page;
}

const wait = () => act(() => vi.advanceTimersByTimeAsync(1100));
const linkTo = (content: string) => `/#s=${encodeState([{ path: 'project.prs', content }])}`;
const BACK = 'Go back to your project';
const DELETE = 'Delete your project';
const YES = 'Delete';
const NO = 'Keep it';

/** Every text which the browser holds, encoded states opened. */
function stored(): string {
  return Object.values({ ...localStorage })
    .map((value: string) => {
      try {
        const { state } = JSON.parse(value) as { state: string };
        return JSON.stringify(decodeState(state));
      } catch {
        return value;
      }
    })
    .join();
}

/** The kept project as stored, its state opened: a search in the compressed text finds nothing. */
function ownState() {
  const { state } = JSON.parse(localStorage.getItem('prs-playground-own')!) as { state: string };
  return decodeState(state)!;
}

const asksBeforeClose = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

let confirm: ReturnType<typeof vi.spyOn<Window, 'confirm'>>;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('prs-playground-visited', '1');
  confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('the project of the user', () => {
  it('survives examples which are picked in two tabs', async () => {
    const first = await tab();
    await first.type('mine');
    const second = await tab();
    await first.pick('Hello World');
    await first.type('edited example');
    await second.pick('Minimal Setup');
    cleanup();

    // The second tab dropped the example and its local copy, so the project is shown
    const page = await tab();

    expect(page.text()).toBe('mine');
  });

  it('keeps the output tab over a reload after an edit', async () => {
    let page = await tab();
    await page.type('mine');
    act(() => page.store().setActiveFormatter('claude'));
    await wait();

    page = await page.reload();

    expect(page.store().activeFormatter).toBe('claude');
    expect(page.text()).toBe('mine');
  });

  it('is what Go back opens after two edited examples', async () => {
    const page = await tab();
    await page.type('mine');
    await page.pick('Hello World');
    await page.type('first example');
    await page.pick('Minimal Setup');
    await page.type('second example');

    await page.click(BACK);

    expect(page.text()).toBe('mine');
    await page.click('Open it');
    expect(page.text()).toBe('second example');
    await page.click(BACK);
    expect(page.text()).toBe('mine');
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('comes back after a shared link was edited, also after reloads', async () => {
    let page = await tab();
    await page.type('mine');
    cleanup();
    page = await tab(linkTo('theirs'));
    expect(page.ui.getByText('Shared project loaded.')).toBeInTheDocument();
    await page.type('theirs, edited');
    page = await page.reload();
    expect(page.text()).toBe('theirs, edited');

    await page.click(BACK);
    page = await page.reload();

    expect(page.text()).toBe('mine');
    expect(page.ui.getByText('Your edited shared project is kept.')).toBeInTheDocument();
  });

  it('is kept when it was stored before it had a place of its own', async () => {
    localStorage.setItem(
      'prs-playground-draft',
      JSON.stringify({ url: 'x', state: encodeState([{ path: 'a.prs', content: 'old work' }]) })
    );

    const page = await tab(linkTo('theirs'));
    await page.type('theirs, edited');
    await page.click(BACK);

    expect(page.text()).toBe('old work');
  });

  it('is not offered while the editor shows the same', async () => {
    let page = await tab();
    await page.type('mine');
    cleanup();

    page = await tab(`${linkTo('mine')}&x`.replace('&x', ''));

    expect(page.ui.queryByRole('button', { name: BACK })).toBeNull();
  });

  it('keeps its settings when a link has the same files with others', async () => {
    const page = await tab();
    act(() => page.store().setFormatting({ printWidth: 120 }));
    await page.type('mine');
    cleanup();

    const other = await tab(linkTo('mine'));
    expect(other.store().config.formatting.printWidth).toBe(80);
    await other.type('mine, edited in the link');
    await other.click(BACK);

    expect(other.text()).toBe('mine');
    expect(other.store().config.formatting.printWidth).toBe(120);
  });

  it('is offered beside the same files with other settings', async () => {
    const page = await tab();
    act(() => page.store().setFormatting({ printWidth: 120 }));
    await page.type('mine');
    cleanup();

    const other = await tab(linkTo('mine'));

    expect(other.ui.getByRole('button', { name: BACK })).toBeInTheDocument();
  });

  it('says that Env variables are gone also from work stored before it had a place', async () => {
    const config = { ...DEFAULT_CONFIG, envVars: { TOKEN: 'sekret' } };
    const state = encodeState(
      [{ path: 'a.prs', content: 'old work' }],
      undefined,
      undefined,
      config
    );
    localStorage.setItem('prs-playground-draft', JSON.stringify({ url: 'x', state }));

    const page = await tab(linkTo('theirs'));
    await page.click(BACK);

    expect(page.store().notice).toBe('Variables from Env are not kept. Add them again.');
    expect(page.store().config.envVars).toEqual({});
    expect(ownState().config?.envVars).toBeUndefined();
    expect(JSON.stringify(ownState())).not.toContain('sekret');
  });

  it('says that Env variables are gone when your project opens at the bare address', async () => {
    const page = await tab();
    act(() => page.store().setEnvVars({ TOKEN: 'sekret' }));
    await page.type('mine');
    await page.pick('Hello World');
    await page.type('edited example');
    await page.pick('Minimal Setup');
    cleanup();

    const next = await tab();

    expect(next.text()).toBe('mine');
    expect(next.store().notice).toBe('Variables from Env are not kept. Add them again.');
  });

  /** The browser refuses every write of this key until the spy is restored. */
  function refuse(key: string) {
    const { setItem } = Storage.prototype;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      name: string,
      value: string
    ) {
      if (name === key) throw new Error('full');
      setItem.call(this, name, value);
    });
    return { spy, setItem };
  }

  const contentOf = (key: string): string | undefined => {
    const kept = localStorage.getItem(key);
    return kept
      ? decodeState((JSON.parse(kept) as { state: string }).state)?.files[0]?.content
      : undefined;
  };
  const asTabB = (content: string): string =>
    JSON.stringify({ state: encodeState([{ path: 'project.prs', content }]) });

  it.each([
    ['prs-playground-own', 'Delete your project', 'after'],
    ['prs-playground-own', 'Delete your project', 'before'],
    ['prs-playground-other', 'Delete it', 'after'],
    ['prs-playground-other', 'Delete it', 'before'],
    ['prs-playground-own', 'Delete your project', 'shown before'],
    ['prs-playground-other', 'Delete it', 'shown before'],
  ])('keeps of %s what another tab stored (%s) %s the refused write', async (key, button, when) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = await tab();
    await page.type('mine');
    await page.pick('Hello World');
    await page.type('edited example');
    if (key.endsWith('own')) await page.click(BACK);
    // Now the copy of this side exists, and the browser refuses the next one
    if (key.endsWith('own')) await page.pick('Hello World');
    if (key.endsWith('own')) await page.click(BACK);
    const { spy, setItem } = refuse(key);
    const tabB = (): void => setItem.call(localStorage, key, asTabB('typed in tab B'));
    if (when !== 'after') tabB();
    // The bar has seen it, the page has still not stored it
    if (when === 'shown before') act(() => void window.dispatchEvent(new StorageEvent('storage')));
    await page.type('refused here');
    if (when === 'after') tabB();
    if (key.endsWith('own')) await page.pick('Minimal Setup');
    else await page.click(BACK);

    await page.click(button);
    await page.click(YES);
    spy.mockRestore();

    expect(contentOf(key)).toBe('typed in tab B');
  });

  it('removes its own older copy when the browser refused the newer one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = await tab();
    await page.type('mine');
    const { spy } = refuse('prs-playground-own');
    await page.type('mine, refused');
    await page.pick('Hello World');

    await page.click('Delete your project');
    await page.click(YES);
    spy.mockRestore();

    expect(localStorage.getItem('prs-playground-own')).toBeNull();
  });

  it.each([
    ['prs-playground-own', 'Delete your project'],
    ['prs-playground-other', 'Delete it'],
  ])('removes %s from before a reload, when the next write is refused', async (key, button) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let page = await tab();
    await page.type('mine');
    if (key.endsWith('other')) await page.pick('Hello World');
    if (key.endsWith('other')) await page.type('edited example');
    page = await page.reload();
    const { spy } = refuse(key);
    await page.type('refused here');
    if (key.endsWith('own')) await page.pick('Hello World');
    else await page.click(BACK);

    await page.click(button);
    await page.click(YES);
    spy.mockRestore();

    expect(localStorage.getItem(key)).toBeNull();
    expect(page.ui.queryByRole('button', { name: button })).not.toBeInTheDocument();
  });

  it('keeps the example of another tab when this one could not store its own', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = await tab();
    await page.type('mine');
    await page.pick('Hello World');
    const { setItem } = Storage.prototype;
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === 'prs-playground-other') throw new Error('full');
      setItem.call(this, key, value);
    });
    await page.type('edited example');
    // As a second tab writes it, between two writes which this one is refused
    const state = encodeState([{ path: 'project.prs', content: 'typed in tab B' }]);
    setItem.call(localStorage, 'prs-playground-other', JSON.stringify({ state, kind: 'example' }));
    await page.type('edited example, more');
    full.mockRestore();

    await page.pick('Minimal Setup');

    expect(confirm).toHaveBeenCalledTimes(1);
    const kept = localStorage.getItem('prs-playground-other') ?? '{}';
    const { state: left } = JSON.parse(kept) as { state?: string };
    expect(decodeState(left ?? '')?.files[0]?.content).toBe('typed in tab B');
  });

  it('keeps no variables of Env, and says so when it comes back', async () => {
    const page = await tab();
    act(() => page.store().setEnvVars({ TOKEN: 'sekret' }));
    await page.type('mine');
    await page.pick('Minimal Setup');

    expect(localStorage.getItem('prs-playground-own')).toContain('hadEnv');
    await page.click(BACK);

    expect(page.store().config.envVars).toEqual({});
    expect(page.store().notice).toBe('Variables from Env are not kept. Add them again.');
    expect(ownState().config?.envVars).toBeUndefined();
    expect(JSON.stringify(ownState())).not.toContain('sekret');
  });

  it('does not bring a dropped example back at the bare address', async () => {
    const page = await tab();
    await page.type('mine');
    await page.pick('Hello World');
    await page.type('edited example');
    await page.pick('Minimal Setup');
    cleanup();

    const next = await tab();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(next.text()).not.toBe('edited example');
    expect(stored()).not.toContain('edited example');
  });

  it('keeps an example which another tab has typed into during the question', async () => {
    const page = await tab();
    await page.type('mine');
    await page.pick('Hello World');
    await page.type('edited example');
    confirm.mockImplementation(() => {
      // As a second tab writes it
      const state = encodeState([{ path: 'project.prs', content: 'typed in tab B' }]);
      localStorage.setItem('prs-playground-other', JSON.stringify({ state, kind: 'example' }));
      localStorage.setItem(
        'prs-playground-draft',
        JSON.stringify({ url: 'x', state, other: 'example' })
      );
      return true;
    });

    await page.pick('Minimal Setup');

    const { state } = JSON.parse(localStorage.getItem('prs-playground-other')!) as {
      state: string;
    };
    expect(decodeState(state)?.files[0]?.content).toBe('typed in tab B');
  });

  it.each([
    ['refuses to store', () => vi.spyOn(Storage.prototype, 'setItem')],
    ['cannot be reached', () => vi.spyOn(window, 'localStorage', 'get')],
  ])('comes back when the browser %s, and the page asks before it closes', async (_, spy) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = spy().mockImplementation(() => {
      throw new Error('blocked');
    });
    const page = await tab();
    expect(asksBeforeClose()).toBe(false);
    await page.type('mine');
    await page.pick('Minimal Setup');
    expect(asksBeforeClose()).toBe(true);

    await page.click(BACK);

    expect(page.text()).toBe('mine');
    broken.mockRestore();
  });

  it('says so when the kept project cannot be read', async () => {
    const page = await tab();
    await page.type('mine');
    await page.pick('Minimal Setup');
    localStorage.setItem('prs-playground-own', JSON.stringify({ state: 'broken' }));
    await page.type('edited');
    const { useKeptProjects } = await import('../utils/kept-project');
    act(() => useKeptProjects.setState({ own: { state: encodeState([]) } }));

    await page.click(BACK);

    expect(page.store().notice).toBe('The kept project could not be read.');
    expect(page.text()).toBe('edited');
  });
});

describe('an edited example or link', () => {
  async function editedExample() {
    const page = await tab();
    await page.type('mine');
    await page.pick('Hello World');
    await page.type('edited example');
    return page;
  }

  it('is not dropped for another one without a yes', async () => {
    const page = await editedExample();
    confirm.mockReturnValue(false);

    await page.pick('Minimal Setup');

    expect(confirm).toHaveBeenCalledWith(
      'What you typed in an earlier example or shared link will be lost. Go on?'
    );
    expect(page.text()).toBe('edited example');
    expect(stored()).toContain('edited example');
  });

  it('is dropped after a yes', async () => {
    const page = await editedExample();

    await page.pick('Minimal Setup');

    expect(localStorage.getItem('prs-playground-other')).toBeNull();
    expect(page.ui.queryByRole('button', { name: 'Open it' })).toBeNull();
  });

  it.each([
    ['a link', () => linkTo('theirs')],
    ['the address of an example', () => '/?e=minimal'],
  ])('is shown when %s is opened and not wanted', async (_, address) => {
    await editedExample();
    cleanup();
    confirm.mockReturnValue(false);

    const page = await tab(address());

    expect(page.text()).toBe('edited example');
    await page.click(BACK);
    expect(page.text()).toBe('mine');
  });

  it('is not asked about when a link holds the project of the user', async () => {
    const page = await editedExample();

    await page.paste('mine');

    expect(confirm).not.toHaveBeenCalled();
    expect(stored()).toContain('edited example');
  });
});

describe('edits after a disconnect', () => {
  async function disconnected() {
    const page = await tab();
    await page.type('mine');
    act(() => {
      page.store().setFiles([{ path: 'served.prs', content: 'served' }]);
      page.store().setServer('localhost:3000');
      page.store().setSaved({ 'served.prs': 'served' });
    });
    act(() => page.store().setSaved(null));
    await page.type('served, typed after');
    return page;
  }

  it.each([
    ['an example', (page: Awaited<ReturnType<typeof tab>>) => page.pick('Minimal Setup')],
    ['the own project', (page: Awaited<ReturnType<typeof tab>>) => page.click(BACK)],
  ])('are not dropped for %s without a yes, and never stored', async (_, leave) => {
    const page = await disconnected();
    confirm.mockReturnValue(false);

    await leave(page);

    expect(confirm).toHaveBeenCalledWith(
      'What you typed here is not stored and will be lost. Go on?'
    );
    expect(page.text()).toBe('served, typed after');
    expect(stored()).not.toContain('served');
  });

  it('are named in the same question as the edited example which goes with them', async () => {
    const page = await tab();
    await page.type('mine');
    await page.pick('Hello World');
    await page.type('edited example');
    act(() => {
      page.store().setFiles([{ path: 'served.prs', content: 'served' }]);
      page.store().setServer('localhost:3000');
      page.store().setSaved({ 'served.prs': 'served' });
    });
    act(() => page.store().setSaved(null));
    await page.type('served, typed after');
    confirm.mockClear();
    confirm.mockReturnValue(false);

    await page.pick('Minimal Setup');

    expect(confirm.mock.calls).toEqual([
      [
        'What you typed in an earlier example or shared link will be lost. ' +
          'What you typed here is not stored and will be lost. Go on?',
      ],
    ]);
    expect(page.text()).toBe('served, typed after');
    expect(stored()).toContain('edited example');
  });
});

describe('a no, and a link which cannot be read', () => {
  const BROKEN = '/#s=N4IgZg9hIFyi';

  /** Everything which a no and a broken link must leave as it was. */
  const snapshot = (page: Awaited<ReturnType<typeof tab>>) => [
    page.text(),
    window.location.href,
    JSON.stringify({ ...localStorage }),
  ];

  it.each([
    ['with an edited example kept', true],
    ['without one', false],
  ])('leave edits after a disconnect in the editor, %s', async (_, other) => {
    const page = await tab();
    await page.type('mine');
    if (other) {
      await page.pick('Minimal Setup');
      await page.type('edited example');
      await page.click(BACK);
    }
    act(() => {
      page.store().setServer('localhost:3000');
      page.store().setSaved({});
    });
    act(() => page.store().setSaved(null));
    await page.type('typed after');
    const before = snapshot(page);
    confirm.mockReturnValue(false);

    await page.paste('theirs');

    expect(snapshot(page)).toEqual(before);
  });

  it('leave your project and its address when a link is not wanted', async () => {
    const page = await tab();
    await page.type('mine');
    await page.pick('Minimal Setup');
    await page.type('edited example');
    await page.click(BACK);
    const before = snapshot(page);
    confirm.mockReturnValue(false);

    await page.paste('theirs');

    expect(snapshot(page)).toEqual(before);
  });

  it('shows your project for a broken link on a fresh page', async () => {
    await (await tab()).type('mine');
    cleanup();

    const page = await tab(BROKEN);
    await page.type('mine, and more');
    await page.pick('Minimal Setup');
    await page.click(BACK);

    expect(page.text()).toBe('mine, and more');
  });

  it('keeps what is on the screen for a broken link in the same page', async () => {
    const page = await tab();
    await page.type('mine');
    const before = snapshot(page);

    act(() => {
      window.history.replaceState(null, '', BROKEN);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(snapshot(page)).toEqual(before);
    expect(page.store().notice).toBe('The shared link could not be read. It may be cut off.');
  });

  it('shows your project when there is no local copy any more', async () => {
    const first = await tab();
    await first.type('mine');
    localStorage.removeItem('prs-playground-draft');
    cleanup();

    const page = await tab();

    expect(page.text()).toBe('mine');
  });

  it('connects over text which only the page has after a yes only', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('down'));
    const page = await tab('/?server=localhost:3000');
    await page.type('typed on the page of a server which is down');
    confirm.mockReturnValue(false);

    await page.click('Retry');
    await page.click('Connect');

    expect(confirm).toHaveBeenCalledWith(
      'What you typed here is not stored and will be lost. Go on?'
    );
    expect(page.text()).toBe('typed on the page of a server which is down');
    expect(asksBeforeClose()).toBe(true);
  });
});

describe('a broken entry in the browser', () => {
  it.each(['{', '{"state":1}', 'null'])('%s is not offered', async (value) => {
    localStorage.setItem('prs-playground-other', value);

    const page = await tab();

    expect(page.ui.queryByRole('button', { name: 'Open it' })).toBeNull();
  });
});

/** A project of the user which an example has replaced. */
async function replaced() {
  const page = await tab();
  await page.type('mine');
  await page.pick('Hello World');
  return page;
}

describe('another tab', () => {
  /** Another tab, which has its own modules and writes the same storage. */
  async function otherTab() {
    vi.resetModules();
    const { usePlaygroundStore } = await import('../store');
    const kept = await import('../utils/kept-project');
    return {
      typesOwn(content: string) {
        usePlaygroundStore.getState().setFiles([{ path: 'project.prs', content }]);
        kept.setOrigin(null);
        kept.keepWork();
      },
      deletesOwn: () => kept.deleteKept('own'),
    };
  }

  it('is not written over by Go back, or by the output tab afterwards', async () => {
    const page = await replaced();
    (await otherTab()).typesOwn('typed in tab B');

    await page.click(BACK);
    expect(page.text()).toBe('typed in tab B');
    act(() => page.store().setActiveFormatter('claude'));
    await wait();

    expect(stored()).toContain('typed in tab B');
  });

  it('keeps its text when this tab only shows its own copy and switches the output', async () => {
    const page = await tab();
    await page.type('mine');
    (await otherTab()).typesOwn('typed in tab B');

    act(() => page.store().setActiveFormatter('claude'));
    await wait();

    expect(localStorage.getItem('prs-playground-own')).not.toBeNull();
    const { state } = JSON.parse(localStorage.getItem('prs-playground-own')!) as { state: string };
    expect(decodeState(state)?.files[0]?.content).toBe('typed in tab B');
  });

  it('can delete the project for good: Go back does not bring it again', async () => {
    const page = await replaced();
    (await otherTab()).deletesOwn();

    await page.click(BACK);

    expect(localStorage.getItem('prs-playground-own')).toBeNull();
  });

  it('keeps what it writes between a delete and the answer to its question', async () => {
    const page = await replaced();
    const tabB = await otherTab();

    await page.click(DELETE);
    tabB.typesOwn('typed in tab B');
    await page.click(YES);

    expect(stored()).toContain('typed in tab B');
  });

  it('brings its changes into the bar', async () => {
    const page = await replaced();
    (await otherTab()).deletesOwn();

    act(() => void window.dispatchEvent(new StorageEvent('storage')));

    expect(page.ui.queryByRole('button', { name: BACK })).toBeNull();
  });
});

describe('a delete from the bar', () => {
  it('takes the project out of the browser, also after a reload', async () => {
    let page = await replaced();

    await page.click(DELETE);
    expect(
      page.ui.getByText('Delete your project from this browser? You cannot get it back.')
    ).toBeInTheDocument();
    await page.click(YES);
    page = await page.reload();

    expect(page.ui.queryByRole('button', { name: BACK })).toBeNull();
    expect(stored()).not.toContain('mine');
  });

  it('keeps it, and the way back, without a yes', async () => {
    let page = await replaced();

    await page.click(DELETE);
    expect(document.activeElement).toBe(page.ui.getByRole('button', { name: NO }));
    expect(document.activeElement).toHaveAccessibleDescription(
      'Delete your project from this browser? You cannot get it back.'
    );
    await page.click(NO);
    page = await page.reload();
    await page.click(BACK);

    expect(page.text()).toBe('mine');
  });

  it('counts once: the same project and example get the bar again', async () => {
    const first = await replaced();
    await first.click(DELETE);
    await first.click(YES);
    cleanup();
    localStorage.clear();
    localStorage.setItem('prs-playground-visited', '1');

    const page = await replaced();
    await page.type('edited example');
    await page.click(BACK);

    expect(page.text()).toBe('mine');
  });

  it('takes an edited example out of the browser', async () => {
    let page = await replaced();
    await page.type('edited example');
    await page.click(BACK);
    await page.click('Delete it');
    await page.click(YES);
    page = await page.reload();

    expect(page.ui.queryByRole('button', { name: 'Open it' })).toBeNull();
    expect(stored()).not.toContain('edited example');
    expect(page.text()).toBe('mine');
  });

  it('works when the browser refuses to delete', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = await replaced();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    await page.click(DELETE);
    await page.click(YES);

    // The browser keeps the copy, so the bar still offers it
    expect(page.ui.queryByRole('button', { name: BACK })).toBeInTheDocument();
  });
});

describe('connecting while typing', () => {
  function mockSlowServer() {
    let releaseFiles!: () => void;
    const sockets: { onopen: (() => void) | null; onclose: (() => void) | null }[] = [];
    vi.stubGlobal('WebSocket', function FakeSocket() {
      const socket = { onopen: null, onclose: null, onmessage: null, close: () => {} };
      sockets.push(socket);
      return socket;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/health')) return Response.json({});
      if (url.endsWith('/api/config')) return Response.json({ mode: 'readwrite', project: null });
      if (url.endsWith('/api/files')) {
        await new Promise<void>((resolve) => {
          releaseFiles = resolve;
        });
        return Response.json({ files: [{ path: 'served.prs' }] });
      }
      return Response.json({ content: 'served content' });
    });
    return {
      openSocket: async () => {
        act(() => sockets.at(-1)?.onopen?.());
        await wait();
      },
      finishLoad: async () => {
        releaseFiles();
        await wait();
      },
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stores text typed while connecting via the button to a slow server', async () => {
    const server = mockSlowServer();
    const page = await tab();
    await page.type('before connect');

    await page.click('Connect to local server');
    await page.click('Connect');
    await server.openSocket();

    // Address does not carry ?server= yet, so edits while loading still go to own project
    expect(window.location.search).not.toContain('server=');
    await page.type('before connect, typed while loading');

    await server.finishLoad();
    expect(page.text()).toBe('served content');
    expect(window.location.search).toContain('server=');
    expect(confirm).not.toHaveBeenCalled();

    await page.click('Disconnect');
    await page.click(BACK);
    expect(page.text()).toBe('before connect, typed while loading');
  });

  it('asks before replacing text typed on a ?server= page while it loads', async () => {
    const server = mockSlowServer();
    const page = await tab('/?server=127.0.0.1:3000');
    await server.openSocket();

    await page.type('typed while loading');
    confirm.mockReturnValue(false);

    await server.finishLoad();

    expect(confirm).toHaveBeenCalledWith(
      'What you typed here is not stored and will be lost. Go on?'
    );
    expect(page.text()).toBe('typed while loading');
    expect(asksBeforeClose()).toBe(true);
  });

  it('drops ?server= when clicking Go back or Open it on an unconnected ?server= page', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('down'));
    const first = await tab();
    await first.type('mine');
    await first.pick('Hello World');
    await first.type('edited example');
    await first.click(BACK);
    cleanup();

    const page = await tab('/?server=127.0.0.1:3000');
    expect(window.location.search).toBe('?server=127.0.0.1:3000');

    await page.click('Open it');
    expect(window.location.search).not.toContain('server=');
    expect(page.text()).toBe('edited example');

    await page.type('edited example, saved now');
    expect(stored()).toContain('edited example, saved now');
  });

  it('stays disconnected with no socket when /api/config finishes after a no', async () => {
    let releaseConfig!: () => void;
    let releaseFiles!: () => void;
    const sockets: unknown[] = [];
    vi.stubGlobal('WebSocket', function FakeSocket() {
      const socket = { onopen: null, onclose: null, onmessage: null, close: () => {} };
      sockets.push(socket);
      return socket;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/health')) return Response.json({});
      if (url.endsWith('/api/config')) {
        await new Promise<void>((resolve) => {
          releaseConfig = resolve;
        });
        return Response.json({ mode: 'readwrite', workspace: '/tmp/ws' });
      }
      if (url.endsWith('/api/files')) {
        await new Promise<void>((resolve) => {
          releaseFiles = resolve;
        });
        return Response.json({ files: [{ path: 'served.prs' }] });
      }
      return Response.json({ content: 'served content' });
    });

    const page = await tab('/?server=127.0.0.1:3000');
    await page.type('typed while config is pending');
    confirm.mockReturnValue(false);

    releaseFiles();
    await wait();
    releaseConfig();
    await wait();

    expect(sockets).toHaveLength(0);
    expect(page.ui.queryByRole('button', { name: 'Disconnect' })).toBeNull();
    expect(page.text()).toBe('typed while config is pending');
  });

  it('still reports a file list load error after a no', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let releaseFiles!: () => void;
    const sockets: { onopen: (() => void) | null; onclose: (() => void) | null }[] = [];
    vi.stubGlobal('WebSocket', function FakeSocket() {
      const socket = { onopen: null, onclose: null, onmessage: null, close: () => {} };
      sockets.push(socket);
      return socket;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/health')) return Response.json({});
      if (url.endsWith('/api/config')) return Response.json({ mode: 'readwrite', project: null });
      if (url.endsWith('/api/files')) {
        await new Promise<void>((resolve) => {
          releaseFiles = resolve;
        });
        return new Response('boom', { status: 500 });
      }
      return Response.json({});
    });

    const page = await tab('/?server=127.0.0.1:3000');
    act(() => sockets.at(-1)?.onopen?.());
    await wait();

    await page.type('typed before list failure');
    confirm.mockReturnValue(false);

    releaseFiles();
    await wait();

    expect(page.text()).toBe('typed before list failure');
    expect(page.store().fileErrors['the project']).toContain('Nothing is loaded.');
  });
});
