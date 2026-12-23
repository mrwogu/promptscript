import { describe, expect, it } from 'vitest';
import { deepMerge, isResolverSkillKey, normalizePath, uniqueConcat } from '../index.js';

describe('the shared merge rules of a skill', () => {
  it('keeps each value of each type once', () => {
    const base: unknown[] = [1, 'a', null, { k: 1 }];
    const incoming = ['1', 1, 'null', 'a', { k: 1 }, { k: '1' }];
    const merged = [1, 'a', null, { k: 1 }, '1', 'null', { k: '1' }];

    expect(uniqueConcat(base, incoming)).toEqual(merged);
    expect(deepMerge({ list: base }, { list: incoming })).toEqual({ list: merged });
  });

  it('does not share the values of a list with its sources', () => {
    const item = { k: 1 };

    expect(uniqueConcat([item], [])[0]).not.toBe(item);
  });

  it.each([
    ['', ''],
    ['./docs/a.md', 'docs/a.md'],
    ['docs//b/../a.md', 'docs/a.md'],
    ['docs/./a.md', 'docs/a.md'],
  ])('normalizes the path %j', (path, normalized) => {
    expect(normalizePath(path)).toBe(normalized);
  });

  it('knows the keys of the resolver', () => {
    const keys = ['__rawFrontmatter', '__layerTrace', 'composedFrom', 'sealed', 'inputs', '_own'];

    expect(keys.filter(isResolverSkillKey)).toEqual(keys.slice(0, 4));
  });
});
