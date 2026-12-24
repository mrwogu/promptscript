import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

describe('guard requires in the browser resolver', () => {
  it('adds the required guards, also in a block which has a text', async () => {
    const fs = new VirtualFileSystem({
      'project.prs': `@meta { id: "guards" syntax: "1.6.0" }
@guards {
  """Text"""
  a: { requires: ["b"] content: """A""" }
  b: { content: """B""" }
}`,
    });

    const result = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(result.errors).toEqual([]);
    expect(
      result.canonicalAst?.blocks.find((block) => block.name === 'guards')?.content
    ).toMatchObject({
      properties: { a: { __resolvedRequires: [{ name: 'b', content: 'B' }] } },
    });
  });
});
