import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertSearchIndex } from './check-search-index.mjs';

describe('assertSearchIndex', () => {
  let dir: string;

  const writeEntry = (pageCount: number): void =>
    writeFileSync(
      join(dir, 'pagefind-entry.json'),
      JSON.stringify({ languages: { en: { hash: 'en_1', wasm: 'en', page_count: pageCount } } })
    );

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'prs-search-index-'));
    writeEntry(1);
    mkdirSync(join(dir, 'fragment'));
    for (const file of [
      'pagefind.js',
      'wasm.unknown.pagefind',
      'wasm.en.pagefind',
      'fragment/en_1.pf_fragment',
    ]) {
      writeFileSync(join(dir, file), 'content');
    }
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('accepts a healthy index', () => {
    expect(() => assertSearchIndex(dir)).not.toThrow();
  });

  it.each([
    'pagefind.js',
    'wasm.unknown.pagefind',
    'wasm.en.pagefind',
    join('fragment', 'en_1.pf_fragment'),
  ])('refuses an empty %s', (file) => {
    writeFileSync(join(dir, file), '');

    expect(() => assertSearchIndex(dir)).toThrow(`${file} is empty`);
  });

  it.each(['pagefind.js', 'wasm.unknown.pagefind', 'wasm.en.pagefind'])(
    'refuses a missing %s',
    (file) => {
      rmSync(join(dir, file));

      expect(() => assertSearchIndex(dir)).toThrow(`${file} is missing`);
    }
  );

  it.each(['', '{"languages":'])('refuses an entry file with "%s"', (content) => {
    writeFileSync(join(dir, 'pagefind-entry.json'), content);

    expect(() => assertSearchIndex(dir)).toThrow('cannot read pagefind-entry.json');
  });

  it('refuses a missing entry file', () => {
    rmSync(join(dir, 'pagefind-entry.json'));

    expect(() => assertSearchIndex(dir)).toThrow('cannot read pagefind-entry.json');
  });

  it('refuses an index without pages', () => {
    writeEntry(0);

    expect(() => assertSearchIndex(dir)).toThrow('lists no pages');
  });
});
