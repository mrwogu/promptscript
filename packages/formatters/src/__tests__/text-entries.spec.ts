import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bulletList } from '../list-item.js';
import { textEntries, textValues } from '../text-entries.js';

/** The name of each case in a file, its text and the list of its entries. */
function readCases(file: string): (readonly [string, string, string])[] {
  const cases = readFileSync(join(__dirname, 'fixtures', file), 'utf8').trimEnd();
  return cases
    .split(/^=== /m)
    .slice(1)
    .map((entry) => {
      const [, name = '', text = '', expected = ''] =
        /^(.*)\n([^]*)\n--->\n([^]*?)\n?$/.exec(entry) ?? [];
      return [name, text, expected] as const;
    });
}

const CASES = readCases('text-entries.txt');
const APART = readCases('text-entries-apart.txt');

describe('textEntries', () => {
  it('has cases', () => {
    expect(CASES).toHaveLength(12);
    expect(APART).toHaveLength(6);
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

  it.each(APART)('makes an entry of each line of %s', (_name, text, expected) => {
    expect(bulletList(textEntries(text))).toBe(expected);
  });

  it('takes very many blank lines into an entry', { timeout: 60_000 }, () => {
    const [entry] = textEntries(`- a${'\n'.repeat(150_000)}  b`);

    expect(entry).toHaveLength(150_002);
  });

  it('has no entry for a line which is read as none', () => {
    const readLine = (line: string): string => (line === '---' ? '' : line);

    expect(textEntries('a\n---\nb\n---', readLine)).toEqual(['a', 'b']);
  });

  it.each([
    ['- a\n---\n  b', ['a', 'b']],
    ['- a\n  ---\n  b', ['a', 'b']],
    ['- ```\n---\n  a', ['```', 'a']],
    ['- a\n---\n\n    b\n    c', ['a', 'b', 'c']],
    ['a\n---\n\n    ---\nc', ['a', 'c']],
  ])('ends the entry above at such a line in %j', (text, expected) => {
    expect(textEntries(text, (line) => (line === '---' ? '' : line.replace(/^- /, '')))).toEqual(
      expected
    );
  });
});

describe('textValues', () => {
  it.each([
    ['one value on each line', '- a\n  - b\n\nc', ['a', 'b', 'c']],
    [
      'a fence as a part of the value above',
      'a\n```sh\nb\n\nc\n```\nd',
      ['a\n```sh\nb\n\nc\n```', 'd'],
    ],
    ['code at the start as one value', '    a\n    b\n\nc', ['    a\n    b\n\nc']],
    ['each line of a fence without a closer', '```sh\na', ['```sh', 'a']],
    ['a numbered list as one value on each line', '1. a\n2. b', ['1. a', '2. b']],
    [
      'a numbered list with a fence as one value',
      '1. a\n2. b\n```\nc\n```',
      ['1. a\n2. b\n```\nc\n```'],
    ],
  ])('reads %s', (_name, text, expected) => {
    expect(textValues(text)).toEqual(expected);
  });
});
