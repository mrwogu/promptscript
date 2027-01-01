import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { URI } from 'monaco-editor/base/common/uri.js';
import { modelPath } from '../../utils/model-path';
import { usePlaygroundStore } from '../../store';
import { Editor } from '../Editor';

interface EditorProps {
  path: string;
  language: string;
  onChange: (value: string | undefined) => void;
  beforeMount: (monaco: unknown) => void;
  onMount: (editor: unknown) => void;
  options: { wordBasedSuggestions?: string };
}

const fake = vi.hoisted(() => ({
  props: null as EditorProps | null,
  models: [] as Array<{
    uri: { toString: () => string };
    getValue: () => string;
    dispose: () => void;
  }>,
  shown: undefined as unknown,
  focus: vi.fn(),
  pushUndoStop: vi.fn(),
  ready: true,
  disposeProvider: vi.fn(),
}));

vi.mock('../../utils/prs-language', async (original) => ({
  ...(await original<object>()),
  registerPrsLanguage: vi.fn(),
  createPrsCompletionProvider: vi.fn(),
}));

vi.mock('@monaco-editor/react', () => ({
  default: (props: EditorProps) => {
    fake.props = props;
    useEffect(() => {
      props.beforeMount({
        Uri: URI,
        editor: { getModels: () => fake.models },
        languages: { registerCompletionItemProvider: () => ({ dispose: fake.disposeProvider }) },
      });
      if (fake.ready)
        props.onMount({
          focus: fake.focus,
          getModel: () => fake.shown,
          pushUndoStop: fake.pushUndoStop,
        });
    }, []);
    return null;
  },
}));

function model(path: string, value: string) {
  return { uri: URI.parse(modelPath(path)), getValue: () => value, dispose: vi.fn() };
}

const FILES = [
  { path: 'project.prs', content: 'a' },
  { path: 'scripts/check.mjs', content: 'b' },
  { path: 'promptscript.yaml', content: 'c' },
  { path: 'LICENSE', content: 'd' },
];

describe('Editor', () => {
  beforeEach(() => {
    fake.models = [];
    fake.shown = undefined;
    fake.ready = true;
    fake.pushUndoStop.mockClear();
    fake.disposeProvider.mockClear();
    usePlaygroundStore.getState().setFiles(FILES);
  });

  it('gives each file its own model and the language of its extension', () => {
    render(<Editor />);
    const seen: Record<string, string> = {};

    for (const { path } of FILES) {
      act(() => usePlaygroundStore.getState().setActiveFile(path));
      seen[fake.props!.path] = fake.props!.language;
    }

    expect(fake.focus).toHaveBeenCalled();
    expect(seen).toEqual({
      [modelPath('project.prs')]: 'promptscript',
      [modelPath('scripts/check.mjs')]: 'javascript',
      [modelPath('promptscript.yaml')]: 'yaml',
      [modelPath('LICENSE')]: 'plaintext',
    });
  });

  it('suggests no words of the file in a .prs file', () => {
    render(<Editor />);
    const words = (path: string): string | undefined => {
      act(() => usePlaygroundStore.getState().setActiveFile(path));
      return fake.props!.options.wordBasedSuggestions;
    };

    expect(words('project.prs')).toBe('off');
    expect(words('scripts/check.mjs')).toBe('matchingDocuments');
    expect(words('project.prs')).toBe('off');
  });

  it('gives a file of any name a model path which the URI parser of Monaco takes', () => {
    const names = [
      'my file:notes.prs',
      'a b.prs',
      'a%20b.prs',
      'a#b.prs',
      'a?b.prs',
      '100%.prs',
      'a\\b.prs',
      'a/b.prs',
      '/a/b.prs',
      '//a/b.prs',
      'a:b',
      'lone \uD800.prs',
    ];
    usePlaygroundStore.getState().setFiles(names.map((path) => ({ path, content: path })));
    const kept = names.map((name) => model(name, name));
    fake.models = kept;
    render(<Editor />);
    const uris = new Set<string>();

    for (const name of names) {
      act(() => usePlaygroundStore.getState().setActiveFile(name));
      uris.add(URI.parse(fake.props!.path).toString());
    }
    act(() => usePlaygroundStore.getState().updateFile(names[0]!, names[0]!));

    expect(uris.size).toBe(names.length);
    // The effect finds the model of each file by the same path, so it keeps them all
    for (const { dispose } of kept) expect(dispose).not.toHaveBeenCalled();
  });

  it('takes a change of the files before the editor is ready', () => {
    fake.ready = false;
    const stale = model('LICENSE', 'old text');
    fake.models = [stale];
    render(<Editor />);

    act(() => usePlaygroundStore.getState().updateFile('LICENSE', 'changed'));

    expect(stale.dispose).not.toHaveBeenCalled();
  });

  it('starts an undo step before a text from outside reaches the editor', () => {
    fake.shown = model('project.prs', 'a');
    render(<Editor />);

    act(() => usePlaygroundStore.getState().updateFile('scripts/check.mjs', 'other file'));
    expect(fake.pushUndoStop).not.toHaveBeenCalled();
    act(() => usePlaygroundStore.getState().updateFile('project.prs', 'from disk'));

    expect(fake.pushUndoStop).toHaveBeenCalled();
  });

  it('writes the typed text to the shown file', () => {
    render(<Editor />);

    act(() => fake.props!.onChange('typed'));
    act(() => fake.props!.onChange(undefined));

    expect(usePlaygroundStore.getState().files[0]?.content).toBe('typed');
  });

  it('drops the models of removed files and of hidden files with old text', () => {
    const shown = model('project.prs', 'text which is being typed');
    const current = model('promptscript.yaml', 'c');
    const stale = model('LICENSE', 'old text');
    const removed = model('gone.prs', 'x');
    fake.models = [shown, current, stale, removed];
    fake.shown = shown;
    render(<Editor />);

    act(() => usePlaygroundStore.getState().updateFile('scripts/check.mjs', 'changed'));

    expect(removed.dispose).toHaveBeenCalled();
    expect(stale.dispose).toHaveBeenCalled();
    expect(current.dispose).not.toHaveBeenCalled();
    expect(shown.dispose).not.toHaveBeenCalled();
  });

  it('takes its completion provider away with it', () => {
    const { unmount } = render(<Editor />);
    expect(fake.disposeProvider).not.toHaveBeenCalled();

    unmount();

    expect(fake.disposeProvider).toHaveBeenCalledTimes(1);
  });
});
