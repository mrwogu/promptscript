import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLOCK_SHAPE_CONTRACTS } from './block-shapes.js';
import { EDITOR_CATALOGUE } from './editor-catalogue.js';
import { canLimitEntries, ONLY_FOR_FIELD } from './only-for.js';
import { PROMPT_ENTRY_KEYS } from './prompt-definitions.js';
import { CONTEXTUAL_DIRECTIVES, CONTEXTUAL_OPERATION_DIRECTIVES } from './section-registry.js';
import { getMinimumVersionForBlock, isKnownSyntaxVersion } from './syntax-versions.js';
import { BLOCK_TYPES } from './types/index.js';

const reference = readFileSync(
  new URL('../../../docs/reference/language.md', import.meta.url),
  'utf8'
);
const anchors = new Set(
  [...reference.matchAll(/^#{2,3} (.+)$/gm)].map(([, title]) =>
    title!
      .toLowerCase()
      .replace(/[^\w -]/g, '')
      .trim()
      .replace(/ +/g, '-')
  )
);

describe('editor catalogue', () => {
  it('covers each block and control exactly once', () => {
    const names = EDITOR_CATALOGUE.map((item) => item.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining([
        ...BLOCK_TYPES,
        ...Object.keys(BLOCK_SHAPE_CONTRACTS),
        'meta',
        'use',
        'inherit',
        'extend',
        ...[...CONTEXTUAL_DIRECTIVES, ...CONTEXTUAL_OPERATION_DIRECTIVES].map((name) =>
          name.slice(1)
        ),
      ])
    );
  });

  it.each(BLOCK_TYPES)('uses the first registered version of @%s', (name) => {
    expect(EDITOR_CATALOGUE.find((item) => item.name === name)?.minimumVersion).toBe(
      getMinimumVersionForBlock(name)
    );
  });

  it.each(EDITOR_CATALOGUE)('links @$name to the language reference', (item) => {
    const link = new URL(item.reference);
    expect(link.origin + link.pathname).toBe('https://getpromptscript.dev/reference/language/');
    expect(anchors.has(link.hash.slice(1))).toBe(true);
    expect(item.snippet.startsWith('@' + item.name + ' ')).toBe(true);
    expect(item.description).toBeTruthy();
    expect(isKnownSyntaxVersion(item.minimumVersion)).toBe(true);
    expect(isKnownSyntaxVersion(item.snippetVersion)).toBe(true);
  });

  it.each(BLOCK_TYPES)('offers onlyFor in the entries of @%s only where it works', (name) => {
    const { entryFields } = EDITOR_CATALOGUE.find((item) => item.name === name)!;
    expect(Object.hasOwn(entryFields ?? {}, ONLY_FOR_FIELD)).toBe(canLimitEntries(name));
  });

  it('keeps named entry keys separate from block fields', () => {
    const prompts = EDITOR_CATALOGUE.find((item) => item.name === 'prompts')!;
    expect(Object.keys(prompts.entryFields!)).toEqual(PROMPT_ENTRY_KEYS);
    expect(prompts.fields).toBeUndefined();
    expect(EDITOR_CATALOGUE.find((item) => item.name === 'workflows')?.fields).toBeUndefined();
  });
});
