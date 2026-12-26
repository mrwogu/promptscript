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

  /** The list and the content of the skill, with phases which `@inherit` composes again. */
  async function resolve(
    list: string,
    { phase = '"p.md"', inherited = '', extend = '' }
  ): Promise<[unknown, string]> {
    const meta = '@meta { id: "t" syntax: "1.6.0" }\n';
    const files: Record<string, string> = {
      'p.md': 'p\n',
      'g.md': 'g\n',
      'keep.md': 'k\n',
      'p.prs': `@skills { p: { description: "p" content: "PHASE" ${list}: [${phase}] } }\n`,
      'base.prs': `@skills { s: { description: "d" content: "parent" ${inherited} } }\n`,
      'project.prs':
        `@skills {\n  s: { description: "d" ${list}: ["keep.md"] }\n  @use ./p\n}\n` +
        `${extend}@inherit ./base\n`,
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
    return [skill[list], JSON.stringify(skill['content'])];
  }

  describe.each(['requires', 'references'])('%s', (list) => {
    it.each(['"p.md"', '"""./p.md"""'])(
      'should not add the entry %s again which a later @extend removed',
      async (phase) => {
        const [entries, content] = await resolve(list, {
          phase,
          extend: `@extend skills.s { ${list}: ["!p.md"] }\n`,
        });

        expect(entries).toEqual(['keep.md']);
        expect(content).toContain('PHASE');
      }
    );

    it('should keep a text block entry of the inherited skill', async () => {
      const [entries, content] = await resolve(list, {
        inherited: `${list}: ["""./g.md"""]`,
      });

      expect(entries).toEqual(expect.arrayContaining(['./g.md', 'keep.md', 'p.md']));
      expect(content).toContain('PHASE');
    });
  });
});
