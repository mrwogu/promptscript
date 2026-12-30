import { afterEach, describe, expect, it, vi } from 'vitest';
import { githubParser, readFrontmatter } from '../parsers/github.js';

const NOTE = /^a key that is a map or a list was not imported at line (\d+), column (\d+)$/;
const file = (lines: string): string => `---\napplyTo: "src/**"\n${lines}\n---\n\nBody\n`;

describe('a frontmatter key which is a map or a list', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['a map', '? { token: dummy-value }\n: x'],
    ['a list', '? [dummy-value]\n: x'],
    ['a block map', '? token: dummy-value\n: x'],
    ['an alias of a map', 'first: &a { token: dummy-value }\n? *a\n: x'],
  ])('gives a note with the place and no text of the file for %s', (_name, lines) => {
    const warned = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);

    const [section] = githubParser.parse(file(lines), 'a.instructions.md');

    const warnings = section?.metadata?.['warnings'] as string[];
    const line = 3 + lines.split('\n').findIndex((text) => text.startsWith('?'));
    expect(warnings).toContain(
      `frontmatter: a key that is a map or a list was not imported at line ${line}, column 3`
    );
    expect(warnings.join('\n')).not.toContain('dummy-value');
    expect(warned).not.toHaveBeenCalled();
  });

  it('keeps the other keys', () => {
    const { data, notes } = readFrontmatter(
      file('? { a: 1 }\n: x\n~: empty\n1: one\ndescription: Rules')
    );

    expect(Object.keys(data ?? {}).sort((first, second) => first.localeCompare(second))).toEqual([
      '',
      '1',
      'applyTo',
      'description',
    ]);
    expect(data?.['description']).toBe('Rules');
    expect(notes).toEqual([expect.stringMatching(NOTE)]);
  });

  it('does not stop the quoting of a glob', () => {
    const { data } = readFrontmatter('---\napplyTo: **/*.ts\n? [a]\n: x\n---\n\nBody\n');

    expect(data?.['applyTo']).toBe('**/*.ts');
  });
});

describe('the place in a frontmatter note', () => {
  it('counts the lines of the file', () => {
    const { notes } = readFrontmatter(file('owner: !local x'));

    expect(notes).toEqual(['Unresolved tag at line 3, column 8']);
  });
});
