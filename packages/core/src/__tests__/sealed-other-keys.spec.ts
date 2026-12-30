import { describe, expect, it } from 'vitest';
import { changedOtherKeys, otherFields } from '../block-override.js';

describe('changedOtherKeys', () => {
  it('names an added, a changed and a removed key', () => {
    const before = { owner: 'a', gone: 'x' };
    const after = { owner: 'b', hooks: 'y' };

    expect(changedOtherKeys(before, after).sort()).toEqual(['gone', 'hooks', 'owner']);
  });

  it('leaves out the open keys and the ones which a property names', () => {
    const after = { name: 'n', requires: ['a'], 'allowed-tools': ['Read'] };

    expect(changedOtherKeys({}, after)).toEqual([]);
  });

  it('takes a text of a .prs file and the same text of a file as equal', () => {
    const text = { type: 'TextContent', value: 'a', loc: { file: 'f', line: 1, column: 1 } };
    const before = { model: 'a', metadata: { b: 1, a: [2] } };
    const after = { model: text, metadata: { a: [2], b: 1 } };

    expect(changedOtherKeys(before, after)).toEqual([]);
  });

  it('gives the fields of a skill by their frontmatter key', () => {
    expect(otherFields({ argumentHint: 'a', model: 'm', content: 'c' })).toEqual({
      'argument-hint': 'a',
      model: 'm',
    });
  });
});
