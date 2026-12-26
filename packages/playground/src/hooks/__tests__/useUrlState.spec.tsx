import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import LZString from 'lz-string';
import { useUrlState } from '../useUrlState';
import { NoticeBar } from '../../components/NoticeBar';
import { EXAMPLES } from '../../components/ExampleGallery';
import { DEFAULT_CONFIG, usePlaygroundStore } from '../../store';

const FILES = [{ path: 'project.prs', content: '@meta { id: "shared" }' }];

function open(query: string): void {
  window.history.replaceState(null, '', `/${query}`);
  renderHook(() => useUrlState());
}

function link(state: object): string {
  return `?s=${LZString.compressToEncodedURIComponent(JSON.stringify(state))}`;
}

describe('useUrlState', () => {
  const initial = usePlaygroundStore.getState();

  beforeEach(() => {
    vi.useFakeTimers();
    usePlaygroundStore.setState(initial, true);
  });

  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState(null, '', '/');
  });

  it('loads the example of ?e=', () => {
    open('?e=support-refund-reply&f=claude');

    const state = usePlaygroundStore.getState();
    const example = EXAMPLES.find((candidate) => candidate.id === 'support-refund-reply');
    expect(state.files).toEqual(example?.files);
    expect(state.config.targets['bundle'].enabled).toBe(true);
    expect(state.activeFormatter).toBe('claude');
    expect(state.notice).toBeNull();
  });

  it('knows every example which the docs link to', () => {
    const docs = join(__dirname, '../../../../../docs');
    const ids = readdirSync(docs, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .flatMap((entry) => [
        ...readFileSync(join(entry.parentPath, entry.name), 'utf8').matchAll(
          /playground\/\?e=([\w-]+)/g
        ),
      ])
      .map((match) => match[1]);

    expect(ids.length).toBeGreaterThan(0);
    expect(EXAMPLES.map((example) => example.id)).toEqual(expect.arrayContaining(ids));
  });

  it('says when the example id is unknown', () => {
    open('?e=no-such-example');

    const state = usePlaygroundStore.getState();
    expect(state.files).toEqual(initial.files);
    expect(state.notice).toContain('There is no example "no-such-example"');
  });

  it('drops unknown targets and wrong values and keeps the address in sync', () => {
    open(
      link({
        files: FILES,
        formatter: 'gone',
        version: '1',
        config: {
          targets: {
            gone: { enabled: true },
            github: { enabled: 'yes', version: 'none' },
            claude: { enabled: false },
          },
          formatting: { tabWidth: 8, printWidth: 100 },
          envVars: { GOOD: 'x', BAD: 1 },
          extra: true,
        },
      })
    );

    const { config, files, notice } = usePlaygroundStore.getState();
    expect(files).toEqual(FILES);
    expect(config.targets).not.toHaveProperty('gone');
    expect(config.targets['github']).toEqual(DEFAULT_CONFIG.targets['github']);
    expect(config.targets['claude'].enabled).toBe(false);
    expect(config.formatting).toEqual({ ...DEFAULT_CONFIG.formatting, printWidth: 100 });
    expect(config.envVars).toEqual({ GOOD: 'x' });
    for (const name of [
      'targets.gone',
      'targets.github.enabled',
      'targets.github.version',
      'formatting.tabWidth',
      'envVars.BAD',
      'extra',
      'formatter',
    ]) {
      expect(notice).toContain(name);
    }
    expect(() => act(() => vi.advanceTimersByTime(1000))).not.toThrow();
  });

  it('opens the entry file of a link which has an unknown target', () => {
    open(
      link({
        files: [...FILES, { path: 'service.prs', content: 'two' }],
        entry: 'service.prs',
        version: '1',
        config: { targets: { gone: { enabled: true } } },
      })
    );
    act(() => vi.advanceTimersByTime(1000));

    const state = usePlaygroundStore.getState();
    expect(state.entryFile).toBe('service.prs');
    expect(state.activeFile).toBe('service.prs');
    expect(state.notice).toContain('targets.gone');
  });

  it('says when a shared link cannot be read', () => {
    open('?s=broken');

    const state = usePlaygroundStore.getState();
    expect(state.files).toEqual(initial.files);
    expect(state.notice).toContain('could not be read');
  });

  it('shows the message until it is dismissed', () => {
    usePlaygroundStore.setState({ notice: 'Something was ignored.' });
    render(<NoticeBar />);
    expect(screen.getByRole('status')).toHaveTextContent('Something was ignored.');

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
