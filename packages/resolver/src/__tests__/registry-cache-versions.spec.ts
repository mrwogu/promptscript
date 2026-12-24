import { basename, dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RegistryCache } from '../registry-cache.js';

describe('the cache folder of a version', () => {
  const cache = new RegistryCache('/cache');
  const folder = (version: string): string =>
    cache.getCachePath('https://github.com/org/repo', version);

  it.each(['latest/sub', 'feature/a/b'])('should not put %s inside another one', (version) => {
    expect(dirname(folder(version))).toBe(dirname(folder('latest')));
  });

  it('should keep versions apart which differ in "/" only', () => {
    const names = ['a/b', 'a%2Fb', 'a-b'].map((version) => basename(folder(version)));

    expect(new Set(names).size).toBe(3);
  });
});
