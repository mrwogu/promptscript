import { createLogger, type ObjectContent, type Value } from '@promptscript/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDiskProject } from './disk-project.js';

const SKILL = '---\nname: demo\ndescription: From SKILL.md\n---\n\nSkill body\n';
const OTHER = '@identity { """I""" }\n@skills { other: { description: "o" content: "c" } }\n';
const EXTENDS: [string, string][] = [
  ['@extend skills.demo', '@extend skills.demo { description: "Extended" }'],
  ['@extend skills', '@extend skills { demo: { description: "Extended" } }'],
  ['a path into it', '@extend skills.demo.metadata { team: "a" }'],
];

describe('@extend of a skill which is only found on disk', () => {
  const project = useDiskProject();
  const add = project.add;
  let warnings: string[];

  const resolveEntry = async (source: string, syntax = '1.0.0') => {
    const result = await project.resolve(
      source,
      syntax,
      createLogger({ warn: (message) => warnings.push(message) })
    );
    const block = result.canonicalAst.blocks.find((candidate) => candidate.name === 'skills');
    const skills = (block?.content as ObjectContent | undefined)?.properties ?? {};
    return { result, demo: skills['demo'] as Record<string, Value> | undefined };
  };

  beforeEach(() => {
    warnings = [];
  });

  describe.each(['.agents', '.promptscript'])('in %s/skills', (directory) => {
    beforeEach(async () => {
      await add(`${directory}/skills/demo/SKILL.md`, SKILL);
    });

    describe.each(['1.0.0', '1.6.0'])('with syntax %s', (syntax) => {
      it.each(EXTENDS)('is the same with and without @skills: %s', async (_name, extend) => {
        const alone = await resolveEntry(extend, syntax);
        const beside = await resolveEntry(`${OTHER}${extend}`, syntax);

        expect(warnings.join('\n')).not.toContain('not found');
        expect(alone.demo).toBeDefined();
        expect(
          JSON.stringify(alone.demo, [
            'type',
            'value',
            'description',
            'content',
            'team',
            'metadata',
          ])
        ).toBe(
          JSON.stringify(beside.demo, [
            'type',
            'value',
            'description',
            'content',
            'team',
            'metadata',
          ])
        );
        expect(alone.demo?.['content']).toMatchObject({ value: 'Skill body' });
      });
    });

    it('takes the description of the @extend and names it in the provenance', async () => {
      const { result, demo } = await resolveEntry(
        '@extend skills.demo { description: "Extended" }'
      );

      expect(demo?.['description']).toBe('Extended');
      expect(result.provenance.entries).toContainEqual(
        expect.objectContaining({
          path: 'skills.demo.description',
          source: expect.objectContaining({
            file: expect.stringContaining('project.prs'),
            line: 2,
          }),
        })
      );
    });
  });

  describe.each(['1.0.0', '1.6.0'])('beside a name which is nowhere, syntax %s', (syntax) => {
    const demo = '@extend skills.demo { description: "Extended" }';
    const typo = '@extend skills.demoo { description: "Typo" }';

    beforeEach(async () => {
      await add('.agents/skills/demo/SKILL.md', SKILL);
    });

    it.each([
      `${demo}\n${typo}`,
      `${typo}\n${demo}`,
      '@extend skills { demo: { description: "Extended" } demoo: { description: "Typo" } }',
      `${demo}\n@extend skills { demoo: { description: "Typo" } }`,
      `${demo}\n@extend skills.demoo.metadata { team: "a" }`,
    ])('ignores that name: %s', async (source) => {
      const { result, demo: found } = await resolveEntry(source, syntax);
      const skills = result.canonicalAst.blocks.find((block) => block.name === 'skills');

      expect(Object.keys((skills?.content as ObjectContent).properties)).toEqual(['demo']);
      expect(found?.['description']).toBe('Extended');
      expect(warnings.join('\n')).toMatch(/@extend target "skills\.demoo[^"]*" not found/);
    });

    it('creates it in a file with its own @skills block', async () => {
      const { result } = await resolveEntry(`${OTHER}${demo}\n${typo}`, syntax);
      const skills = result.canonicalAst.blocks.find((block) => block.name === 'skills');

      expect((skills?.content as ObjectContent).properties).toHaveProperty('demoo');
    });
  });

  describe.each(['1.0.0', '1.6.0'])('around a skills block which merges, syntax %s', (syntax) => {
    const demo = '@extend skills.demo { description: "Extended" }';
    const nw = '@extend skills.nw { description: "New" content: "N" }';
    const own = '@skills { o: { description: "o" content: "c" } }';
    const names = async (source: string): Promise<string[]> => {
      const { result } = await resolveEntry(source, syntax);
      const skills = result.canonicalAst.blocks.find((block) => block.name === 'skills');
      return Object.keys((skills?.content as ObjectContent).properties).sort();
    };

    beforeEach(async () => {
      await add('.agents/skills/demo/SKILL.md', SKILL);
      await add(
        '.promptscript/base.prs',
        `@meta { id: "b" syntax: "${syntax}" }\n@skills { b: { description: "b" content: "c" } }\n`
      );
    });

    it.each([`${demo}\n${nw}\n${own}`, `${nw}\n${demo}\n${own}`])(
      'ignores a name before the own block: %s',
      async (source) => {
        // Syntax 1.0.0 applies each @extend after all blocks, so there the own block is present
        const expected = syntax === '1.0.0' ? ['demo', 'nw', 'o'] : ['demo', 'o'];

        expect(await names(source)).toEqual(expected);
      }
    );

    it.each(['@use ./base', '@use ./base as q', '@inherit ./base'])(
      'creates a name after %s brought a block',
      async (statement) => {
        expect(await names(`${demo}\n${statement}\n${nw}`)).toEqual(['b', 'demo', 'nw']);
      }
    );

    it('ignores a name after a @use which brings no block', async () => {
      await add('.promptscript/plain.prs', `@meta { id: "q" syntax: "${syntax}" }\n`);

      expect(await names(`${demo}\n@use ./plain\n${nw}`)).toEqual(['demo']);
    });

    it('creates a name after an own block of found skills only', async () => {
      const block = '@skills { demo: { description: "d" } }';

      expect(await names(`${demo}\n${block}\n${nw}`)).toEqual(['demo', 'nw']);
    });
  });

  it('still warns for a skill which is nowhere', async () => {
    await resolveEntry('@extend skills.demo { description: "Extended" }');

    expect(warnings.join('\n')).toContain('@extend target "skills.demo" not found');
  });
});
