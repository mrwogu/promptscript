import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { usePlaygroundStore } from '../../store';
import { Editor } from '../Editor';

const props = vi.fn();
vi.mock('@monaco-editor/react', () => ({
  default: (received: { path: string; language: string }) => {
    props(received);
    return null;
  },
}));

describe('Editor', () => {
  beforeEach(() => {
    usePlaygroundStore.getState().setFiles([
      { path: 'project.prs', content: 'a' },
      { path: 'scripts/check.mjs', content: 'b' },
      { path: 'promptscript.yaml', content: 'c' },
      { path: 'LICENSE', content: 'd' },
    ]);
  });

  it('gives each file its own model and the language of its extension', () => {
    render(<Editor />);
    const seen: Record<string, string> = {};

    for (const { path } of usePlaygroundStore.getState().files) {
      act(() => usePlaygroundStore.getState().setActiveFile(path));
      const last = props.mock.lastCall![0] as { path: string; language: string };
      seen[last.path] = last.language;
    }

    expect(seen).toEqual({
      'project.prs': 'promptscript',
      'scripts/check.mjs': 'javascript',
      'promptscript.yaml': 'yaml',
      LICENSE: 'plaintext',
    });
  });
});
