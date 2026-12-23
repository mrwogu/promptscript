import { describe, expect, it } from 'vitest';
import { insertFamilyEntry } from './model-insert.mjs';

const NEW = "  claude('opus', '9', {}),";

function insert(entries: string[]): string[] {
  const source = ['const PROFILES = [', ...entries, '];'].join('\n');
  return insertFamilyEntry(source, 'anthropic', 'claude-opus', NEW).split('\n').slice(1, -1);
}

describe('insertFamilyEntry', () => {
  it.each([
    ['one line', ["  claude('opus', '4', { pricing: usd(5, 25) }),"]],
    [
      'several lines with calls inside',
      ["  claude('opus', '4', {", '    pricing: usd(5, 25),', '  }),'],
    ],
    [
      'a parenthesis in a string',
      ["  claude('opus', '4', {", "    displayName: 'Opus :)',", '  }),'],
    ],
    ['a parenthesis in a comment', ["  claude('opus', '4', {", '    // until 2027)', '  }),']],
  ])('inserts after an entry of %s', (_name, entry) => {
    const next = "  claude('sonnet', '4', {}),";

    expect(insert([...entry, next])).toEqual([...entry, NEW, next]);
  });

  it('throws for an unknown family', () => {
    expect(() => insert([])).toThrow('no entry for family "claude-opus"');
  });

  it('throws when the entry never ends', () => {
    expect(() =>
      insertFamilyEntry("claude('opus', '4', {", 'anthropic', 'claude-opus', NEW)
    ).toThrow('no end found');
  });
});
