import { FilledText } from '@promptscript/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const TEMPLATE = '@meta { id: "t" syntax: "1.6.0" params: { name: string } }';

describe('the limit for filled text in the browser', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should count parents, imports and inline skills together, and each entry anew', async () => {
    const add = vi.spyOn(FilledText.prototype, 'add');
    const files = {
      'project.prs': `@meta { id: "t" syntax: "1.6.0" }
@inherit ./parent(name: "one")
@use ./part(name: "two")
@skills {
  @use ./phase(name: "three")
  own: { description: "d" content: "c" }
}
`,
      'parent.prs': `${TEMPLATE}\n@context { parent: "{{name}}" }\n`,
      'part.prs': `${TEMPLATE}\n@context { part: "{{name}}" }\n`,
      'phase.prs': `${TEMPLATE}\n@skills { phase: { description: "d" content: "{{name}}" } }\n`,
    };
    const resolver = new BrowserResolver({ fs: new VirtualFileSystem(files), cache: false });

    const { errors } = await resolver.resolve('project.prs');
    const first = new Set(add.mock.contexts);
    await resolver.resolve('project.prs');

    expect(errors).toEqual([]);
    expect(new Set(add.mock.calls.map(([text]) => text))).toEqual(new Set(['one', 'two', 'three']));
    expect(first.size).toBe(1);
    expect(new Set(add.mock.contexts).size).toBe(2);
  });
});
