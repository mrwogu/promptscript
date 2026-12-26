import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function readEntry(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf-8'));
  } catch (error) {
    throw new Error(`Search index is broken: cannot read pagefind-entry.json (${error.message})`, {
      cause: error,
    });
  }
}

/** Throws when the Pagefind output in `dir` cannot serve a search. */
export function assertSearchIndex(dir) {
  const languages = Object.values(readEntry(join(dir, 'pagefind-entry.json'))?.languages ?? {});
  if (!languages.some((language) => language.page_count > 0)) {
    throw new Error('Search index is broken: pagefind-entry.json lists no pages');
  }

  const files = readdirSync(dir, { recursive: true }).map(String);
  const required = [
    'pagefind.js',
    'wasm.unknown.pagefind',
    ...languages.filter(({ wasm }) => wasm).map(({ wasm }) => `wasm.${wasm}.pagefind`),
  ];
  const missing = required.filter((file) => !files.includes(file));
  const empty = files.filter((file) => {
    const stats = statSync(join(dir, file));
    return stats.isFile() && stats.size === 0;
  });
  if (missing.length > 0 || empty.length > 0) {
    throw new Error(
      `Search index is broken: ${[
        ...missing.map((file) => `${file} is missing`),
        ...empty.map((file) => `${file} is empty`),
      ].join(', ')}`
    );
  }
}

/** Must come after Starlight, which writes the index in the same hook. */
export function checkSearchIndex() {
  return {
    name: 'promptscript-check-search-index',
    hooks: {
      'astro:build:done': ({ dir }) => {
        assertSearchIndex(fileURLToPath(new URL('./pagefind/', dir)));
      },
    },
  };
}
