import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const PACKAGES = resolve(__dirname, '../../..');

/** The sources of a package, without its folders of specs. */
function sourcesOf(name: string): string[] {
  const folder = join(PACKAGES, name, 'src');
  return readdirSync(folder, { recursive: true, encoding: 'utf-8' })
    .filter((path) => /\.tsx?$/.test(path) && !path.includes('__tests__'))
    .map((path) => join(folder, path));
}

/** The files which have code that fits, without the specs next to them. */
function filesWith(code: RegExp, sources: readonly string[]): string[] {
  return sources.filter(
    (path) => !path.endsWith('.spec.ts') && code.test(readFileSync(path, 'utf-8'))
  );
}

/** Every package apart from the resolver. */
const NAMES = readdirSync(PACKAGES).filter(
  (name) => name !== 'resolver' && existsSync(join(PACKAGES, name, 'src'))
);

/** The language server shows the result in the editor. Only this file of it may use the option. */
const ALLOWED: Record<string, string[]> = { 'language-server': ['src/resolve-project.ts'] };

describe('the resolver option for an editor without Git', () => {
  // Its result is not verified, so nothing which writes files may use it
  it.each(NAMES)('should be used only where it is allowed in the package %s', (name) => {
    const sources = sourcesOf(name);

    const users = filesWith(/without_?git|editor_?resolver/i, sources).map((path) =>
      relative(join(PACKAGES, name), path).split(sep).join('/')
    );

    expect(sources.length).toBeGreaterThan(0);
    expect(users).toEqual(ALLOWED[name] ?? []);
  });

  it('should look at the packages which write files', () => {
    const writers = ['cli', 'compiler', 'eval', 'server'];

    expect(NAMES).toEqual(expect.arrayContaining(writers));
    expect(Object.keys(ALLOWED).filter((name) => writers.includes(name))).toEqual([]);
  });

  it('should not be next to code which writes files in the language server', () => {
    const writers = filesWith(
      /\b(?:writeFile|appendFile|createWriteStream|mkdir|unlink|copyFile|rm)(?:Sync)?\(/,
      sourcesOf('language-server')
    );

    expect(writers).toEqual([]);
  });
});
