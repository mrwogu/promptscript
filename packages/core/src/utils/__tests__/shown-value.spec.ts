import { describe, expect, it } from 'vitest';
import { FLOATING_MODEL_ALIASES, getModelCatalog } from '../../model-catalog.js';
import { KNOWN_TARGETS } from '../../types/index.js';
import { plainName, plainWord, quoteShown, valueKind } from '../shown-value.js';

/** Built from two parts, so no file has a text of this form. */
const madeUp = (...parts: string[]): string => parts.join('');

describe('plainName', () => {
  it('gives every model of the catalog', () => {
    const names = [
      ...getModelCatalog().profiles.map(({ id }) => id),
      ...Object.keys(FLOATING_MODEL_ALIASES),
    ];

    expect(names.filter((name) => plainName(name) === undefined)).toEqual([]);
  });

  it.each([
    'claude-sonnet-4-5-20250929',
    'claude-opus-4-1@20250805',
    'us.anthropic.claude-opus-4-1-20250805-v1:0',
    'opus[1m]',
    'gpt-4o-mini',
    'openrouter/meta-llama/Llama-3.3-70B-Instruct',
    'llama3:8b',
    'custom:My-Model-0',
    'Acme Two',
    'mcp__github__create_issue',
    'mcp__github__get_*',
    '*_delete',
    '*',
    'getIssueComments',
    'WebFetch',
  ])('gives %s', (name) => {
    expect(plainName(name)).toBe(name);
  });

  it.each([
    ['an empty text', ''],
    ['a long word of letters and digits', 'q7w8e9r0t1y2u3i4'],
    ['the start of a key', madeUp('sk', '-made-up-value')],
    ['the start of a key with a digit', madeUp('ghp', '_madeup')],
    ['a word with many digits', 'winter20262027'],
    ['groups of letters and digits', 'a1b2-c3d4-e5f6'],
    ['single letters', 'a-b-c-d'],
    ['changing case', 'aBcDeFgH'],
    ['a long word', 'abcdefghijklmnopqrst'],
    ['an address', 'https://example.com/mcp'],
    ['a login in an address', 'user:word@example.com'],
    ['a line break', 'one\ntwo'],
    ['a control character', 'one\u001b[31m'],
    ['a digit at the start', '12345678'],
    ['a long text', 'word-'.repeat(20)],
    ['many short words', 'one two one two one two one two one two one two one'],
  ])('gives nothing for %s', (_name, text) => {
    expect(plainName(text)).toBeUndefined();
  });
});

describe('plainWord', () => {
  it.each(['websocket', 'streamable-http', 'dangerFullAccess', 'workspace_rw', 'HTTP'])(
    'gives %s',
    (word) => {
      expect(plainWord(word)).toBe(word);
    }
  );

  it('gives the targets without a digit', () => {
    const names = [...KNOWN_TARGETS].filter((name) => !/\d/.test(name));

    expect(names.filter((name) => plainWord(name) === undefined)).toEqual([]);
  });

  it.each(['level-9', 'one-word-behind-the-other', 'x: 1'])('gives nothing for %s', (text) => {
    expect(plainWord(text)).toBeUndefined();
  });
});

describe('quoteShown', () => {
  it('gives a text in quotes, or an empty text', () => {
    expect(quoteShown('fast')).toBe(' "fast"');
    expect(quoteShown(undefined)).toBe('');
  });
});

describe('valueKind', () => {
  it.each([
    [null, 'no value'],
    [undefined, 'no value'],
    [['a'], 'a list'],
    ['a', 'a text'],
    [false, 'a boolean'],
    [42, 'a number'],
    [42n, 'a number'],
    [{ a: 1 }, 'a mapping'],
  ])('names the kind of %s', (value, kind) => {
    expect(valueKind(value)).toBe(kind);
  });
});
