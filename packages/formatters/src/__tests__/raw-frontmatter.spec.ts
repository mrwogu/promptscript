import { describe, expect, it } from 'vitest';
import { blockFrontmatter } from '../raw-frontmatter.js';

describe('blockFrontmatter', () => {
  it.each([
    ['a block mapping', 'name:  s # why\r\ntools:  [a,  b]\r\n'],
    ['text which is no mapping', '- a'],
    ['invalid YAML', '{ name: s, name: t }'],
    ['dots inside a block text', 'text: |\n  ...\n  more'],
  ])('should keep %s as written', (_name, raw) => {
    expect(blockFrontmatter(raw)).toBe(raw);
  });

  it.each([
    ['a { } mapping', '{ name: s, id: 9007199254740993 }', 'name: s\nid: 9007199254740993'],
    [
      'quotes and comments',
      "{\n  # first\n  name: 's', # why\n  x: 1\n}",
      "# first\nname: 's' # why\nx: 1",
    ],
    ['a start marker', '--- { name: s }', 'name: s'],
    ['an empty mapping', '# before\n{} # after\n... # end', '# before\n# after\n# end'],
    ['an end marker', 'name: s\r\ntools:  [a,  b]\r\n...', 'name: s\r\ntools:  [a,  b]'],
  ])('should write one field per line for %s', (_name, raw, expected) => {
    expect(blockFrontmatter(raw)).toBe(expected);
  });

  it('should ignore a value which is no text', () => {
    expect(blockFrontmatter(undefined)).toBeUndefined();
  });
});
