import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PACKAGES = resolve(__dirname, '../../..');

/** The sources of a package, without its specs. */
function sourcesOf(name: string): string[] {
  const folder = join(PACKAGES, name, 'src');
  return readdirSync(folder, { recursive: true, encoding: 'utf-8' })
    .filter((path) => /\.tsx?$/.test(path) && !path.includes('__tests__'))
    .map((path) => join(folder, path));
}

/** Every package apart from the resolver. */
const NAMES = readdirSync(PACKAGES).filter(
  (name) => name !== 'resolver' && existsSync(join(PACKAGES, name, 'src'))
);

describe('the resolver option for an editor without Git', () => {
  // Its result is not verified, so nothing which writes files may use it
  it.each(NAMES)('should not be used by the package %s', (name) => {
    const sources = sourcesOf(name);

    const users = sources.filter((path) =>
      /without_?git|editor_?resolver/i.test(readFileSync(path, 'utf-8'))
    );

    expect(sources.length).toBeGreaterThan(0);
    expect(users).toEqual([]);
  });

  it('should look at the packages which write files', () => {
    expect(NAMES).toEqual(expect.arrayContaining(['cli', 'compiler', 'eval', 'server']));
  });
});
