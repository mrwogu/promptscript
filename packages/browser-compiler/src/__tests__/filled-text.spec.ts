import { FilledText } from '@promptscript/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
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
    const second = await resolver.resolve('project.prs');

    expect(errors).toEqual([]);
    expect(second.errors).toEqual([]);
    expect(new Set(add.mock.calls.map(([text]) => text))).toEqual(new Set(['one', 'two', 'three']));
    expect(first.size).toBe(1);
    expect(new Set(add.mock.contexts).size).toBe(2);
  });

  /** Let the counter reach its limit when it sees `last` after `first`. */
  function limitAfter(first: string, last: string): void {
    const add = FilledText.prototype.add;
    const seen = new Set<FilledText>();
    vi.spyOn(FilledText.prototype, 'add').mockImplementation(function (
      this: FilledText,
      value,
      ...rest
    ) {
      if (value === first) seen.add(this);
      if (value === last && seen.has(this)) Reflect.set(this, 'size', Infinity);
      add.call(this, value, ...rest);
    });
  }

  const FILES = {
    'both.prs': `${META}\n@use ./a\n@use ./b\n@use ./b as again\n`,
    'a.prs': `${META}\n@use ./part(name: "one")\n`,
    'b.prs': `${META}\n@use ./part(name: "two")\n`,
    'part.prs': `${TEMPLATE}\n@context { part: "{{name}}" }\n`,
  };

  it('should have a count for each of two calls at the same time', async () => {
    const add = vi.spyOn(FilledText.prototype, 'add');
    const resolver = new BrowserResolver({
      fs: new VirtualFileSystem({
        ...FILES,
        'b.prs': `${META}\n@use ./own(name: "two")\n`,
        'own.prs': FILES['part.prs'],
      }),
    });

    const results = await Promise.all([resolver.resolve('a.prs'), resolver.resolve('b.prs')]);

    expect(results.map(({ errors }) => errors)).toEqual([[], []]);
    const counters = new Map(add.mock.calls.map(([text], at) => [text, add.mock.contexts[at]]));
    expect(counters.get('one')).not.toBe(counters.get('two'));
    expect(new Set(add.mock.contexts).size).toBe(2);
  });

  it('should not keep an error of the limit for another entry', async () => {
    limitAfter('one', 'two');
    const resolver = new BrowserResolver({ fs: new VirtualFileSystem(FILES) });

    const both = await resolver.resolve('both.prs');
    const only = await resolver.resolve('b.prs');

    expect(both.errors.map((error) => error.message).join()).toContain('fills too much text');
    expect(only.errors).toEqual([]);
  });
});
