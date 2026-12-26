import { describe, expect, it } from 'vitest';
import { blockBodyToContent, type ObjectContent, type Value } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

/** The list and the content of the skill, with phases which `@inherit` composes again. */
async function resolve(
  list: string,
  { phase = '"p.md"', inherited = '', extend = '' }
): Promise<[unknown, string]> {
  const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
  const fs = new VirtualFileSystem({
    'p.md': 'p\n',
    'g.md': 'g\n',
    'keep.md': 'k\n',
    'p.prs': `${meta}@skills { p: { description: "p" content: "PHASE" ${list}: [${phase}] } }\n`,
    'base.prs': `${meta}@skills { s: { description: "d" content: "parent" ${inherited} } }\n`,
    'project.prs':
      `${meta}@skills {\n  s: { description: "d" ${list}: ["keep.md"] }\n  @use ./p\n}\n` +
      `${extend}@inherit ./base\n`,
  });

  const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');

  expect(errors).toEqual([]);
  const skills = canonicalAst!.blocks.find(({ name }) => name === 'skills')!;
  const { properties } = blockBodyToContent(skills.body) as ObjectContent;
  const skill = properties['s'] as Record<string, Value>;
  return [skill[list], JSON.stringify(skill['content'])];
}

describe.each(['requires', 'references'])('phases composed again: %s', (list) => {
  it.each(['"p.md"', '"""./p.md"""'])(
    'do not add the entry %s again which a later @extend removed',
    async (phase) => {
      const [entries, content] = await resolve(list, {
        phase,
        extend: `@extend skills.s { ${list}: ["!p.md"] }\n`,
      });

      expect(entries).toEqual(['keep.md']);
      expect(content).toContain('PHASE');
    }
  );

  it('keep a text block entry of the inherited skill', async () => {
    const [entries, content] = await resolve(list, { inherited: `${list}: ["""./g.md"""]` });

    expect(entries).toEqual(expect.arrayContaining(['./g.md', 'keep.md', 'p.md']));
    expect(content).toContain('PHASE');
  });
});
