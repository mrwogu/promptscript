import { describe, expect, it } from 'vitest';
import { compileGlob } from '../glob-match.js';

describe('compileGlob', () => {
  it.each<[string, string[], string[]]>([
    ['*.log', ['a.log', '.log'], ['a.logs', 'a/b.log']],
    ['draft-*.md', ['draft-.md', 'draft-a.md'], ['draft.md']],
    ['a?.txt', ['ab.txt'], ['a.txt', 'a/.txt', 'abc.txt']],
    ['tmp/', ['tmp', 'tmp/a', 'tmp/a/b'], ['tmpa', 'a/tmp']],
    ['docs/*.md', ['docs/a.md'], ['docs/a/b.md', 'a/docs/a.md']],
    ['docs/**', ['docs/a', 'docs/a/b'], ['docs']],
    ['**/a.ts', ['a.ts', 'x/a.ts', 'x/y/a.ts'], ['xa.ts', '/a.ts']],
    ['a/**/b', ['a/b', 'a/x/b', 'a/x/y/b'], ['ab', 'a/xb']],
    ['a**b', ['ab', 'a/x/b'], ['a/x/bc']],
    ['***', ['', 'a', 'a/b'], []],
    ['[ab].md', ['a.md', 'b.md'], ['c.md', 'ab.md']],
    ['[^a-c]', ['d', '/'], ['b']],
    ['[\\]x]', [']', 'x'], ['\\']],
    ['[].md', [], ['.md', 'a.md']],
    ['[a', ['[a'], ['a']],
    ['a+(b).{c}|$', ['a+(b).{c}|$'], ['aab.c']],
    ['', [''], ['a']],
  ])('matches %j', (pattern, matching, others) => {
    const matches = compileGlob(pattern);

    expect(matching.filter((name) => !matches(name))).toEqual([]);
    expect(others.filter(matches)).toEqual([]);
  });

  it('refuses a class with a range in the wrong order', () => {
    expect(() => compileGlob('[z-a]')).toThrow(SyntaxError);
  });

  it('matches a pattern with many stars fast', () => {
    const name = 'a'.repeat(200);
    const started = performance.now();

    expect(compileGlob(`${'*a'.repeat(20)}b`)(name)).toBe(false);
    expect(compileGlob(`${'**a'.repeat(20)}b`)(name)).toBe(false);
    expect(compileGlob(`${'**/*'.repeat(20)}b`)(`${'a/'.repeat(100)}a`)).toBe(false);
    expect(compileGlob('*a'.repeat(20))(name)).toBe(true);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
