import { expect, it } from 'vitest';
import { blockBodyToContent, type ObjectContent, type Value } from '@promptscript/core';
import { BrowserResolver } from '../resolver.js';
import { VirtualFileSystem } from '../virtual-fs.js';

it.each(['requires', 'references'])(
  'phases composed again do not add %s which a later @extend removed',
  async (list) => {
    const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
    const fs = new VirtualFileSystem({
      'p.md': 'p\n',
      'keep.md': 'k\n',
      'p.prs': `${meta}@skills { p: { description: "p" content: "PHASE" ${list}: ["p.md"] } }\n`,
      'base.prs': `${meta}@skills { s: { description: "d" content: "parent" } }\n`,
      'project.prs':
        `${meta}@skills {\n  s: { description: "d" ${list}: ["keep.md"] }\n  @use ./p\n}\n` +
        `@extend skills.s { ${list}: ["!p.md"] }\n@inherit ./base\n`,
    });

    const { canonicalAst, errors } = await new BrowserResolver({ fs }).resolve('project.prs');

    expect(errors).toEqual([]);
    const skills = canonicalAst!.blocks.find(({ name }) => name === 'skills')!;
    const { properties } = blockBodyToContent(skills.body) as ObjectContent;
    const skill = properties['s'] as Record<string, Value>;
    expect(skill[list]).toEqual(['keep.md']);
    expect(JSON.stringify(skill['content'])).toContain('PHASE');
  }
);
