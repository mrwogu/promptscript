import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';
import { blockEntry } from './skill-project.js';

describe('phases which are composed again after @inherit', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-replay-'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it.each(['requires', 'references'])(
    'should not add %s again which a later @extend removed',
    async (list) => {
      const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
      const files: Record<string, string> = {
        'p.md': 'p\n',
        'keep.md': 'k\n',
        'p.prs': `@skills { p: { description: "p" content: "PHASE" ${list}: ["p.md"] } }\n`,
        'base.prs': '@skills { s: { description: "d" content: "parent" } }\n',
        'project.prs':
          `@skills {\n  s: { description: "d" ${list}: ["keep.md"] }\n  @use ./p\n}\n` +
          `@extend skills.s { ${list}: ["!p.md"] }\n@inherit ./base\n`,
      };
      for (const [name, text] of Object.entries(files)) {
        await writeFile(join(root, name), name.endsWith('.prs') ? meta + text : text);
      }
      const resolver = new Resolver({
        registryPath: join(root, 'registry'),
        projectRoot: root,
        localPath: root,
      });

      const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));

      expect(errors).toEqual([]);
      const skill = blockEntry(canonicalAst ?? undefined, 'skills', 's');
      expect(skill[list]).toEqual(['keep.md']);
      expect(JSON.stringify(skill['content'])).toContain('PHASE');
    }
  );
});
