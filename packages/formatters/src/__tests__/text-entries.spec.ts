import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bulletList } from '../list-item.js';
import { textEntries } from '../text-entries.js';

/** The name of a case, its text and the list of its entries. */
const CASES = readFileSync(join(__dirname, 'fixtures/text-entries.txt'), 'utf8')
  .trimEnd()
  .split(/^=== /m)
  .slice(1)
  .map((entry) => {
    const [, name = '', text = '', expected = ''] =
      /^(.*)\n([^]*)\n--->\n([^]*?)\n?$/.exec(entry) ?? [];
    return [name, text, expected] as const;
  });

describe('textEntries', () => {
  it('has cases', () => {
    expect(CASES).toHaveLength(12);
  });

  it.each([
    ['prose', 'Never push.\nNever force.\n\nNever lie.'],
    ['list items', '- Never push.\n- Never force.\n\n- Never lie.'],
    ['uneven lines', 'Never push.\n  Never force.\n Never lie.'],
  ])('makes one entry of each line of %s', (_name, text) => {
    expect(textEntries(text)).toEqual(['Never push.', 'Never force.', 'Never lie.']);
  });

  it.each(CASES)('keeps %s in one entry', (_name, text, expected) => {
    expect(bulletList(textEntries(text))).toBe(expected);
  });

  it('has no entry for a line which is read as none', () => {
    const readLine = (line: string): string => (line === '---' ? '' : line);

    expect(textEntries('a\n---\nb\n---', readLine)).toEqual(['a', 'b']);
  });
});
