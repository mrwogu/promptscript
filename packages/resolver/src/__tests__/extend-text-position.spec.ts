import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resolver } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('a loc key written over a text value', () => {
  it.each([
    'standards.a { loc: { file: "other.prs", line: 1, column: 1 } }',
    'standards.a { loc!: { file: "other.prs", line: 1, column: 1 } }',
    'standards.a.loc { file: "other.prs" line: 1 column: 1 }',
  ])('should keep the position of the text with @extend %s', async (extension) => {
    const root = mkdtempSync(join(tmpdir(), 'promptscript-text-position-'));
    directories.push(root);
    const entry = join(root, 'project.prs');
    writeFileSync(
      entry,
      `@meta { id: "t" syntax: "1.4.0" }
@standards {
  a: """
plain
  """
}
@extend ${extension}
`
    );
    const resolver = new Resolver({ registryPath: root, projectRoot: root });

    const result = await resolver.resolve(entry);

    expect(result.errors).toEqual([]);
    expect(result.ast?.blocks[0]?.content).toMatchObject({
      properties: { a: { loc: { file: entry, line: 4 } } },
    });
  });
});
