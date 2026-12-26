import { describe, expect, it } from 'vitest';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

const META = '@meta { id: "s" syntax: "1.7.0" }\n';

async function resolveTwice(block: string, imports: string) {
  const fs = new VirtualFileSystem({
    'project.prs': `${META}${imports}\n`,
    'one.prs': `${META}${block}\n`,
    'two.prs': `${META}${block}\n`,
  });
  const { ast, canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');
  expect(errors).toEqual([]);
  return { ast: ast!, canonicalAst: canonicalAst! };
}

const count = (value: unknown, text: string): number =>
  JSON.stringify(value).split(`"${text}"`).length - 1;

describe('a """ item which two files write in the same list', () => {
  it.each([
    '@agents { a: { description: "d" content: "c" tools: ["Read", """Grep"""] } }',
    '@prompts { a: { description: "d" content: "c" tools: ["Read", """Grep"""] } }',
    '@standards { a: ["Read", """Grep"""] }',
    '@standards { a: [{ name: """Grep""" }] }',
    '@knowledge { a: ["Read", """Grep"""] }',
  ])('stays once in %s', async (block) => {
    const { ast, canonicalAst } = await resolveTwice(block, '@use ./one\n@use ./two');

    const contents = ast.blocks.map((item) => item.content);
    expect(count(contents, 'Grep')).toBe(1);
    const bodies = canonicalAst.blocks.map((item) => item.body);
    expect(count(bodies, 'Grep')).toBe(1);
  });
});
