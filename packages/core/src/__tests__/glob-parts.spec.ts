import { describe, expect, it } from 'vitest';
import { literalPart, reachedPositions, wildcardParts } from '../utils/glob-parts.js';

/** The same pattern as a regular expression. */
function expressionOf(pattern: string, hasFolders: boolean): RegExp {
  const source = pattern.replace(/\*\*\/|\*\*|[\s\S]/g, (text) => {
    if (text === '**/') return hasFolders ? '(?:.*/)?' : '.*/';
    if (text === '**') return '.*';
    if (text === '*') return '[^/]*';
    return text === '?' ? '[^/]' : text.replaceAll(/[.+^${}()|[\]\\]/g, String.raw`\$&`);
  });
  return new RegExp(`^${source}$`);
}

/** All texts of up to `length` of these characters. */
function textsOf(characters: string, length: number): string[] {
  let last = [''];
  const all = [''];
  for (let size = 0; size < length; size++) {
    last = last.flatMap((text) => [...characters].map((character) => text + character));
    all.push(...last);
  }
  return all;
}

describe('glob parts', () => {
  it.each([true, false])('match like a regular expression, with folders: %s', (hasFolders) => {
    // The line break stands for each other character too, so these are few enough to be fast
    const names = textsOf('a/\n', 4);
    const different = textsOf('a*?/', 5).filter((pattern) => {
      const expression = expressionOf(pattern, hasFolders);
      const parts = wildcardParts(pattern, hasFolders);
      return names.some((name) => reachedPositions(parts, name).at(-1) !== expression.test(name));
    });

    expect(different).toEqual([]);
  });

  it('match folders with a name in front of the slash, or none', () => {
    const parts = [{ kind: 'folders', min: 1 } as const, literalPart('b')];
    const names = textsOf('ab/\n', 4);

    expect(names.filter((name) => reachedPositions(parts, name).at(-1))).toEqual(
      names.filter((name) => /^(?:.+\/)?b$/.test(name))
    );
  });

  it('take all characters but the wildcards as they are', () => {
    const matches = (pattern: string, name: string): boolean | undefined =>
      reachedPositions(wildcardParts(pattern), name).at(-1);

    expect(matches('a.[b]+(c)$', 'a.[b]+(c)$')).toBe(true);
    expect(matches('a.b', 'axb')).toBe(false);
  });

  it('take time in line with the length of the name', () => {
    const time = (length: number): number => {
      const parts = wildcardParts(`${'**a'.repeat(8)}b`);
      const name = 'a'.repeat(length);
      // The fastest of a few runs, a busy computer makes single ones slow
      const runs = Array.from({ length: 5 }, () => {
        const start = performance.now();
        reachedPositions(parts, name);
        return performance.now() - start;
      });
      return Math.min(...runs);
    };
    time(1000);

    // Four times the name. A quadratic check takes sixteen times as long
    expect(time(80_000)).toBeLessThan(Math.max(time(20_000), 5) * 10);
  });
});
