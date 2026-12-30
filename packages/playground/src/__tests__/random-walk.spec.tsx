import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { decodeState, encodeState, mergeConfigWithDefaults } from '../utils/share';

vi.mock('../components/Editor', () => ({ Editor: () => <div /> }));
// Each reload imports the whole page again, which is slow on a busy machine. The memory also
// grows with each walk, so run many seeds in parts, with WALK_FIRST
vi.setConfig({ testTimeout: 120_000 });

const SEEDS = Number(process.env['WALK_SEEDS'] ?? 6);
const LIST = process.env['WALK_LIST']?.split(',').map(Number);
const STEPS = Number(process.env['WALK_STEPS'] ?? 60);
const FIRST_SEED = Number(process.env['WALK_FIRST'] ?? 1);

/** The same numbers for the same seed. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let down = false;
/** The list of files takes long enough for a Disconnect before it. */
let slow = false;
/** The server answers, but the list of files gets no answer in time. */
let listless = false;
let sockets: { onopen: (() => void) | null; onclose: (() => void) | null }[] = [];
let disk: Record<string, string> = {};

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (down) throw new TypeError('down');
  if (url.endsWith('/api/health')) return Response.json({});
  if (url.endsWith('/api/config')) return Response.json({ mode: 'readwrite', project: null });
  if (url.endsWith('/api/files') && listless) throw new DOMException('late', 'TimeoutError');
  if (url.endsWith('/api/files') && slow) await new Promise((done) => setTimeout(done, 5000));
  if (url.endsWith('/api/files'))
    return Response.json({ files: Object.keys(disk).map((path) => ({ path })) });
  const path = url.split('/api/files/')[1]!;
  if ((init?.method ?? 'GET') !== 'GET') return Response.json({});
  return path in disk
    ? Response.json({ content: disk[path] })
    : new Response('{}', { status: 404 });
}

const wait = (ms = 1100) => act(() => vi.advanceTimersByTimeAsync(ms));

/** What the editor or a kept copy still has, by the place. */
interface Places {
  editor: string;
  own: string;
  other: string;
  unsaved: string;
}

/** A setting of the user is tracked like a word, by the print width. */
const widthWord = (width = 80): string => `pw${width};`;

function textOf(key: string): string {
  const { state } = JSON.parse(localStorage.getItem(key) ?? '{}') as { state?: string };
  if (!state) return '';
  const { files, config } = decodeState(state)!;
  return JSON.stringify(files) + widthWord(config?.formatting?.printWidth);
}

/** Everything of the browser and the address in which a served file must not show up. */
function leaks(): string {
  const hash = window.location.hash.replace('#s=', '');
  return [
    window.location.href,
    hash && JSON.stringify(decodeState(hash)),
    textOf('prs-playground-draft'),
    textOf('prs-playground-own'),
    textOf('prs-playground-other'),
  ].join();
}

/** The places of which a question says that they will be lost. */
function namedBy(question: string): (keyof Places)[] {
  const places: (keyof Places)[] = [];
  if (question.includes('earlier example')) places.push('other');
  if (/typed here|Unsaved text/.test(question)) places.push('editor');
  return places;
}

/** What has to hold after each step. A word which was given up leaves `typed`. */
function check(
  places: Places,
  typed: Set<string>,
  deleted: Set<string>,
  allowed: (word: string) => boolean,
  trace: () => string
): void {
  const back = [...deleted].filter((word) => places.own.includes(word));
  expect(back.length > 0 ? `brought back ${back}, ${trace()}` : '').toBe('');

  const { editor, ...copies } = places;
  const stored = Object.values(copies).join();
  for (const word of typed) {
    // Given up with a yes, even when Back of the browser shows it again for a while
    if (allowed(word) && !stored.includes(word)) typed.delete(word);
    if (stored.includes(word) || editor.includes(word)) continue;
    expect(allowed(word) ? '' : `lost ${word}, ${trace()}`).toBe('');
    typed.delete(word);
  }
  expect(leaks().includes('SERVED') ? `stored a served file, ${trace()}` : '').toBe('');
}

async function walk(seed: number, start = '/'): Promise<void> {
  const next = random(seed);
  const pickOne = <T,>(list: T[]): T => list[Math.floor(next() * list.length)]!;
  const log: string[] = [];
  /** Typed words which must still be somewhere. */
  const typed = new Set<string>();
  let words = 0;
  const nothing = (word: string): boolean => word === '';
  let allowed = nothing;
  let answer = true;

  let ui!: ReturnType<typeof within>;
  let view!: ReturnType<typeof render>;
  let store!: typeof import('../store').usePlaygroundStore;
  let kept!: typeof import('../utils/kept-project').useKeptProjects;
  /** Words which tab B has deleted: this tab must not bring them back by itself. */
  const deleted = new Set<string>();

  const places = (): Places => ({
    editor:
      JSON.stringify(store.getState().files) +
      widthWord(store.getState().config.formatting.printWidth),
    own: textOf('prs-playground-own'),
    other: textOf('prs-playground-other'),
    unsaved: localStorage.getItem('prs-playground-unsaved') ?? '',
  });

  vi.spyOn(window, 'confirm').mockImplementation((question = '') => {
    answer = next() < 0.6;
    log.push(`  asked "${question}" -> ${answer ? 'yes' : 'no'}`);
    if (answer) {
      // A yes gives up only what the question names
      const before = places();
      const given = namedBy(question);
      const previous = allowed;
      allowed = (word) => previous(word) || given.some((place) => before[place].includes(word));
    }
    return answer;
  });

  /** Tab B: modules of its own on the same storage. */
  async function otherTab() {
    vi.resetModules();
    return {
      store: (await import('../store')).usePlaygroundStore,
      kept: await import('../utils/kept-project'),
      draft: await import('../utils/draft'),
    };
  }

  /** Addresses which the page had, for Back and Forward of the browser. */
  const history: string[] = [];

  async function load(address: string): Promise<void> {
    vi.resetModules();
    const { App } = await import('../App');
    store = (await import('../store')).usePlaygroundStore;
    kept = (await import('../utils/kept-project')).useKeptProjects;
    window.history.replaceState(null, '', address);
    sockets = [];
    view = render(<App />);
    ui = within(view.container);
    await wait();
    act(() => sockets.at(-1)?.onopen?.());
    await wait();
  }

  const button = (name: string) => ui.queryByRole('button', { name });
  const click = async (name: string): Promise<boolean> => {
    const found = button(name);
    if (!found) return false;
    fireEvent.click(found);
    await wait();
    return true;
  };
  const follow = async (hash: string): Promise<void> => {
    act(() => {
      window.history.replaceState(null, '', `${window.location.search}#s=${hash}`);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await wait();
  };

  /** The kept copy which an edit of the page writes, none when nothing is stored. */
  const written = (): 'own' | 'other' | null => {
    const { saved, server, loading } = store.getState();
    const isServed = saved !== null || server !== null || window.location.search.includes('server');
    if (loading || isServed) return null;
    return kept.getState().origin === null ? 'own' : 'other';
  };
  const editsOwn = (): boolean => written() === 'own';
  /** Settings which were replaced on the page. A copy still has them until an edit writes it. */
  const replaced = new Set<string>();
  const releaseReplaced = (): void => {
    const target = written();
    if (!target) return;
    const now = places();
    for (const word of replaced) {
      // A width which the editor holds again is live, not replaced
      if (now[target].includes(word) && !now.editor.includes(word)) typed.delete(word);
    }
  };

  const actions: Record<string, () => Promise<unknown>> = {
    async type() {
      const state = store.getState();
      const file = state.files.find((f) => f.path === state.activeFile) ?? state.files[0];
      if (!file) return;
      const word = `w${seed}x${++words}.`;
      log.push(`  types ${word}`);
      // The files of a server replace what is typed while they load, on main too
      if (!state.loading) typed.add(word);
      if (editsOwn()) {
        // Two tabs which both edit the project: the last one wins. What this tab has in its
        // editor must stay, only words of the other tab may go
        const { own, editor } = places();
        allowed = (other) => own.includes(other) && !editor.includes(other);
        for (const gone of deleted) if (editor.includes(gone)) deleted.delete(gone);
      }
      releaseReplaced();
      act(() => state.updateFile(file.path, `${file.content} ${word}`));
      // Sometimes the next action comes before the address caught up
      await wait(next() < 0.3 ? 0 : 1100);
    },
    async settings() {
      const state = store.getState();
      const width = 100 + ++words;
      const word = widthWord(width);
      log.push(`  sets ${word}`);
      // Settings of the files of a server are not stored
      if (!state.loading && state.saved === null) typed.add(word);
      // The old value goes by choice, and one which only the other tab has
      const old = widthWord(state.config.formatting.printWidth);
      const now = places();
      const { own, editor } = now;
      const isOwn = editsOwn();
      allowed = (other) =>
        other === old || (isOwn && own.includes(other) && !editor.includes(other));
      // An edit of the project stores it again, also after tab B has deleted it
      if (isOwn) {
        for (const gone of deleted) if (editor.includes(gone)) deleted.delete(gone);
      }
      // Replaced by choice, also when it leaves the storage only with a later write
      replaced.add(old);
      releaseReplaced();
      if (!own.includes(old) && !now.other.includes(old)) typed.delete(old);
      act(() => state.setFormatting({ printWidth: width }));
      await wait(next() < 0.3 ? 0 : 1100);
    },
    async example() {
      if (!button('Examples')) return;
      const name = pickOne(['Hello World', 'Minimal Setup']);
      log.push(`  picks ${name}`);
      if (!ui.queryByText(name)) await click('Examples');
      const card = ui.queryByText(name);
      if (card) fireEvent.click(card);
      await wait();
      if (ui.queryByText('Getting Started')) await click('Close');
    },
    goodLink: () =>
      follow(encodeState([{ path: 'project.prs', content: pickOne(['link a', 'link b']) }])),
    brokenLink: () => follow(pickOne(['N4IgZg9hIFyi', 'broken', ''])),
    async connect() {
      if ((await click('Connect to local server')) || (await click('Retry')))
        await click('Connect');
      act(() => sockets.at(-1)?.onopen?.());
      await wait();
    },
    disconnect: () => click('Disconnect').then((done) => done || click('Cancel')),
    async delete() {
      const own = await click('Delete your project');
      if (!own && !(await click('Delete it'))) return;
      const yes = next() < 0.6;
      log.push(`  asked about the delete -> ${yes ? 'yes' : 'no'}`);
      if (yes) {
        const gone = places()[own ? 'own' : 'other'];
        allowed = (word) => gone.includes(word);
      }
      await click(yes ? 'Delete' : 'Keep it');
    },
    back: () => click('Go back to your project').then((done) => done || click('Open it')),
    async loseConnection() {
      down = true;
      for (let i = 0; i < 7; i++) {
        act(() => sockets.at(-1)?.onclose?.());
        await wait(31_000);
      }
    },
    async serverUp() {
      down = false;
    },
    async outputTab() {
      const name = pickOne(['claude', 'github'] as const);
      act(() => store.getState().setActiveFormatter(name));
      await wait();
    },
    async otherTabTypes() {
      const word = `b${seed}x${++words}.`;
      log.push(`  tab B types ${word} into the project`);
      const tab = await otherTab();
      const own = tab.kept.useKeptProjects.getState().own;
      const before = own ? decodeState(own.state)!.files[0]!.content : 'B:';
      tab.store.getState().setFiles([{ path: 'project.prs', content: `${before} ${word}` }]);
      // Tab B has the settings of the project which it types into
      const config = own ? decodeState(own.state)!.config : undefined;
      tab.store.getState().setConfig(mergeConfigWithDefaults(config));
      tab.kept.setOrigin(null);
      tab.kept.keepWork();
      const state = tab.kept.useKeptProjects.getState().own!.state;
      tab.draft.saveDraft({ url: 'http://localhost/#b', state });
      typed.add(word);
    },
    async otherTabDeletes() {
      const tab = await otherTab();
      if (!tab.kept.useKeptProjects.getState().own) return;
      log.push('  tab B deletes the project');
      const gone = places().own;
      allowed = (word) => gone.includes(word);
      tab.kept.deleteKept('own');
      // The copy of the last edit stays when it holds newer work, which may come back
      const left = textOf('prs-playground-draft');
      for (const word of typed) if (gone.includes(word) && !left.includes(word)) deleted.add(word);
    },
    async reload() {
      act(() => void window.dispatchEvent(new Event('pagehide')));
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      if (event.defaultPrevented) {
        answer = next() < 0.5;
        log.push(`  the browser asks before the reload -> ${answer ? 'leave' : 'stay'}`);
        if (!answer) return;
        const before = places();
        allowed = (word) => before.editor.includes(word);
      }
      const choice = next();
      let address = window.location.href;
      if (choice >= 0.6) address = choice < 0.8 ? '/' : pickOne(['/?e=minimal', '/#s=x']);
      log.push(`  loads ${address.slice(0, 40)}`);
      view.unmount();
      await load(address);
    },
    async browserBack() {
      if (history.length === 0) return;
      const url = new URL(pickOne(history));
      // Another query is another page, which the browser loads again
      if (url.search !== window.location.search) return;
      log.push(`  back to ${url.hash.slice(0, 20)}`);
      act(() => {
        window.history.replaceState(null, '', url);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      await wait();
    },
  };
  const names = [
    ...Object.keys(actions),
    'type',
    'type',
    'type',
    'settings',
    'example',
    'back',
    'reload',
  ];

  if (start !== '/') {
    // A project which the link must not write over
    await load('/');
    await click('Close');
    await actions['type']!();
    view.unmount();
  }
  await load(start);
  await click('Close');
  for (let step = 0; step < STEPS; step++) {
    const name = pickOne(names);
    log.push(`${step} ${name}`);
    allowed = nothing;
    await actions[name]!();
    history.push(window.location.href);

    check(places(), typed, deleted, allowed, () => `seed ${seed} ${log.join('\n')}`);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  down = false;
  slow = false;
  listless = false;
  disk = { 'served.prs': 'SERVED one' };
  localStorage.clear();
  localStorage.setItem('prs-playground-visited', '1');
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('WebSocket', function FakeSocket() {
    const socket = { onopen: null, onclose: null, onmessage: null, close: () => {} };
    sockets.push(socket);
    return socket;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('random sequences of actions', () => {
  it.each(LIST ?? Array.from({ length: SEEDS }, (_, i) => FIRST_SEED + i))(
    'seed %i loses no typed text without a yes, and stores no served file',
    (seed) => walk(seed)
  );

  const fromServerLink = (LIST ?? Array.from({ length: SEEDS }, (_, i) => FIRST_SEED + i)).flatMap(
    (seed) => [
      [seed, 'runs'] as const,
      [seed, 'does not run'] as const,
      [seed, 'is slow'] as const,
      [seed, 'gives no file list'] as const,
    ]
  );

  it.each(fromServerLink)(
    'seed %i from a link with ?server= to a server which %s, loses no typed text',
    (seed, server) => {
      down = server === 'does not run';
      slow = server === 'is slow';
      listless = server === 'gives no file list';
      return walk(seed, '/?server=127.0.0.1:3000');
    }
  );

  // The walks only check that nothing is lost, not that nothing is asked without a reason
  it.each(['runs', 'does not run', 'is slow', 'gives no file list'])(
    'asks nothing when nothing was changed and the server %s',
    async (server) => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      const asks = () => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };
      down = server === 'does not run';
      slow = server === 'is slow';
      listless = server === 'gives no file list';
      vi.resetModules();
      const { App } = await import('../App');
      window.history.replaceState(null, '', '/?server=127.0.0.1:3000');
      sockets = [];
      const ui = render(<App />);
      await wait();
      act(() => sockets.at(-1)?.onopen?.());
      await wait();

      const disconnect = ui.queryByRole('button', { name: 'Disconnect' });
      if (disconnect) fireEvent.click(disconnect);
      await wait();

      expect(disconnect === null).toBe(down);
      expect(asks()).toBe(false);
      expect(window.location.search.includes('server')).toBe(down);
      expect(confirm).not.toHaveBeenCalled();
    }
  );
});
