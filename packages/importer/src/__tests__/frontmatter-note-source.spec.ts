import { describe, expect, it } from 'vitest';
import { readFrontmatter } from '../parsers/github.js';

describe('note of a YAML warning', () => {
  it('does not quote the line of the file', () => {
    const content = '---\napplyTo: "src/**"\nowner: !dummy-value x\n---\n\nBody\n';

    const { notes } = readFrontmatter(content);

    expect(notes).toEqual([expect.stringMatching(/^Unresolved tag at line 3, column \d+$/)]);
  });
});
