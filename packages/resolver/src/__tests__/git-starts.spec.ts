import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCES = resolve(__dirname, '..');

/** The source files with a text which matches. */
function filesWith(pattern: RegExp): string[] {
  return readdirSync(SOURCES, { recursive: true, encoding: 'utf-8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => path.endsWith('.ts') && !path.startsWith('__tests__/'))
    .filter((path) => pattern.test(readFileSync(join(SOURCES, path), 'utf-8')))
    .sort((left, right) => (left < right ? -1 : 1));
}

// A resolver for an editor has a guard before each way into these files
describe('the files of the resolver which reach out of it', () => {
  it('should be the known ones for programs', () => {
    expect(filesWith(/['"](?:node:)?child_process['"]/)).toEqual(['vendor-manifest.ts']);
  });

  it('should be the known ones for Git', () => {
    expect(filesWith(/['"]simple-git['"]/)).toEqual(['git-registry.ts']);
  });

  it('should be the known ones for the network', () => {
    expect(
      filesWith(/['"](?:node:)?(?:https?|http2|net|tls|dgram|dns(?:\/promises)?|undici)['"]/)
    ).toEqual([
      // Only `isIP`
      'git-url-utils.ts',
    ]);
    expect(filesWith(/(?<![.\w])(?:globalThis\.)?fetch\((?!path: string)/)).toEqual([
      'registry.ts',
    ]);
  });

  it('should be none for other threads, sockets and imports at run time', () => {
    expect(filesWith(/['"](?:node:)?(?:worker_threads|cluster|inspector)['"]/)).toEqual([]);
    expect(filesWith(/\b(?:WebSocket|EventSource|XMLHttpRequest)\b/)).toEqual([]);
    expect(filesWith(/(?<![.\w])(?:import|require|createRequire)\(/)).toEqual([]);
  });

  it('should be the known ones which import these files', () => {
    expect(filesWith(/from '\.\/(?:git-registry|registry)\.js'/)).toEqual([
      'git-registry.ts',
      'index.ts',
      'loader.ts',
      'resolver.ts',
      'vendor-registry.ts',
    ]);
  });
});
