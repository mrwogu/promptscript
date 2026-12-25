import type { ObjectContent, Value } from '@promptscript/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDiskProject } from './disk-project.js';

const SKILL =
  '---\nname: demo\ndescription: From SKILL.md\nlicense: MIT\nreferences:\n  - notes.md\n---\n\nSkill body\n';
const DECLARED = '@skills { demo: { description: "d" } }';
const meta = (id: string, syntax: string): string => `@meta { id: "${id}" syntax: "${syntax}" }\n`;

const EXTENDS: [string, string][] = [
  ['@extend skills.demo', '@extend skills.demo { content: "New" }'],
  ['@extend skills', '@extend skills { demo: { content: "New" } }'],
  ['the content path', '@extend skills.demo.content { """New""" }'],
];
const LOCATIONS: [string, string][] = [
  ['local', '.promptscript/skills/demo'],
  ['universal', '.agents/skills/demo'],
  ['registry', 'registry/@skills/demo'],
];

describe('the content of an @extend beside SKILL.md', () => {
  const project = useDiskProject();
  const add = project.add;

  const resolveEntry = async (source: string, syntax = '1.0.0') => {
    const result = await project.resolve(source, syntax);
    const block = result.canonicalAst.blocks.find((candidate) => candidate.name === 'skills');
    const skills = (block?.content as ObjectContent | undefined)?.properties ?? {};
    const demo = skills['demo'] as Record<string, Value> | undefined;
    const content = demo?.['content'];
    const text = typeof content === 'string' ? content : (content as { value?: string })?.value;
    return { result, demo, text: text?.trim() };
  };
  const addSkill = async (directory: string): Promise<void> => {
    await add(`${directory}/SKILL.md`, SKILL);
    await add(`${directory}/notes.md`, 'Notes\n');
  };

  describe.each(LOCATIONS)('a %s skill', (kind, directory) => {
    beforeEach(async () => {
      await addSkill(directory);
    });

    describe.each(['1.0.0', '1.6.0'])('with syntax %s', (syntax) => {
      it.each(EXTENDS)('wins when written by %s', async (name, extend) => {
        const { result, demo, text } = await resolveEntry(`${DECLARED}\n${extend}`, syntax);

        expect(result.errors).toEqual([]);
        // The content path appends to the text the skill has, the body of SKILL.md
        expect(text).toBe(name === 'the content path' ? 'Skill body\n\nNew' : 'New');
        expect(demo?.['license']).toBe('MIT');
        expect(demo?.['resources']).toContainEqual(
          expect.objectContaining({ relativePath: 'notes.md' })
        );
      });

      it('wins for a skill which is not declared', async () => {
        if (kind === 'registry') {
          const other = '@skills { other: { description: "o" content: "c" } }';
          const { text } = await resolveEntry(`${other}\n${EXTENDS[1]![1]}`, syntax);
          expect(text).toBe('New');
          return;
        }
        const { text, demo } = await resolveEntry(EXTENDS[0]![1], syntax);

        expect(text).toBe('New');
        expect(demo?.['description']).toBe('From SKILL.md');
      });

      it.each([
        ['declared without content', DECLARED],
        ['declared with a text', '@skills { demo: { description: "d" content: """Declared""" } }'],
        ['declared with a string', '@skills { demo: { description: "d" content: "Declared" } }'],
        ['not declared', '@skills { other: { description: "o" content: "c" } }'],
      ])('gets the text of the content path after its body, %s', async (_name, declared) => {
        const first = '@extend skills.demo.content { """One""" }';
        const second = '@extend skills.demo.content { """Two""" }';

        const source = `${declared}\n${first}\n${second}`;
        // A registry skill is found only for a declared name
        if (kind === 'registry' && declared.includes('other')) return;

        expect((await resolveEntry(source, syntax)).text).toBe('Skill body\n\nOne\n\nTwo');
      });

      it('leaves the content of a declaration as it is', async () => {
        const { text } = await resolveEntry(
          '@skills { demo: { description: "d" content: "Declared" } }',
          syntax
        );

        expect(text).toBe('Skill body');
      });

      it('leaves SKILL.md for an @extend without content', async () => {
        const { text } = await resolveEntry(
          `${DECLARED}\n@extend skills.demo { description: "e" }`,
          syntax
        );

        expect(text).toBe('Skill body');
      });

      it('is refused by a sealed content', async () => {
        const source = `@skills { demo: { description: "d" sealed: ["content"] } }\n${EXTENDS[0]![1]}`;

        await expect(resolveEntry(source, syntax)).rejects.toThrow('sealed');
      });
    });
  });

  it('creates a skill from a text at its content path', async () => {
    const source = '@skills { other: { description: "o" content: "c" } }';

    const { text } = await resolveEntry(`${source}\n@extend skills.demo.content { """New""" }`);

    expect(text).toBe('New');
  });

  describe.each(['1.0.0', '1.6.0'])('through other files with syntax %s', (syntax) => {
    beforeEach(async () => {
      await addSkill('.promptscript/skills/demo');
    });

    it.each(['@use ./layer', '@inherit ./layer'])('wins after %s', async (statement) => {
      await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n${EXTENDS[0]![1]}\n`);

      expect((await resolveEntry(statement, syntax)).text).toBe('New'); // alone
      expect(
        (await resolveEntry(`${statement}\n@extend skills.demo { description: "e" }`, syntax)).text
      ).toBe('New');
    });

    it('wins after a redeclaration below @inherit', async () => {
      await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n${EXTENDS[0]![1]}\n`);

      expect((await resolveEntry(`@inherit ./layer\n${DECLARED}`, syntax)).text).toBe('New');
    });

    const APPEND = (text: string): string => `@extend skills.demo.content { """${text}""" }`;
    const REPLACE = '@extend skills.demo { content: """New""" }';

    it.each(['@use ./layer', '@inherit ./layer'])(
      'appends after the body in two layers joined by %s',
      async (statement) => {
        await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n${APPEND('One')}\n`);

        const { text } = await resolveEntry(`${statement}\n${APPEND('Two')}`, syntax);

        expect(text).toBe('Skill body\n\nOne\n\nTwo');
      }
    );

    it.each([
      ['replaces then appends', REPLACE, APPEND('Two'), 'New\n\nTwo'],
      ['appends then replaces', APPEND('One'), REPLACE, 'New'],
    ])('keeps the order when a layer %s', async (_name, below, above, expected) => {
      await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n${below}\n`);

      expect((await resolveEntry(`@inherit ./layer\n${above}`, syntax)).text).toBe(expected);
      expect((await resolveEntry(`${DECLARED}\n${below}\n${above}`, syntax)).text).toBe(expected);
    });

    it('keeps what composition adds to it', async () => {
      await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n${EXTENDS[0]![1]}\n`);
      await add(
        '.promptscript/phase.prs',
        meta('h', syntax) + '@skills { phase: { description: "p" content: "Phase" } }\n'
      );

      const { text } = await resolveEntry(
        '@inherit ./layer\n@skills { demo: { description: "d" } @use ./phase }',
        syntax
      );

      expect(text).toContain('New');
      expect(text).toContain('Phase');
    });

    it('gives way to a later declaration of another content', async () => {
      await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n${EXTENDS[0]![1]}\n`);
      const source = '@inherit ./layer\n@skills { demo: { description: "d" content: "Child" } }';

      expect((await resolveEntry(source, syntax)).text).toBe('Skill body');
    });

    it.each(['@use ./layer', '@inherit ./layer'])(
      'wins over a declaration reached by %s',
      async (statement) => {
        await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n`);

        expect((await resolveEntry(`${statement}\n${EXTENDS[0]![1]}`, syntax)).text).toBe('New');
      }
    );
  });

  describe.each(LOCATIONS)('an @override of a %s skill', (_kind, directory) => {
    const DECLARED_TEXT =
      '@identity { """I""" }\n@skills { demo: { description: "d" content: """Declared""" } }';

    beforeEach(async () => {
      await addSkill(directory);
    });

    it.each([
      ['its content', '@override skills.demo.content { """Over""" }'],
      ['the skill', '@override skills.demo { description: "d" content: """Over""" }'],
      ['the block', '@override skills { demo: { description: "d" content: """Over""" } }'],
    ])('replaces the body when it writes %s', async (_name, override) => {
      const { text } = await resolveEntry(`${DECLARED_TEXT}\n${override}`, '1.6.0');

      expect(text).toBe('Over');
    });

    it('leaves the body when it writes another field', async () => {
      const source = `${DECLARED_TEXT}\n@override skills.demo.description { "e" }`;

      expect((await resolveEntry(source, '1.6.0')).text).toBe('Skill body');
    });
  });

  describe.each(['1.0.0', '1.6.0'])('a text with a template parameter, syntax %s', (syntax) => {
    const base = (statement: string, declared = DECLARED): string =>
      `@meta { id: "b" syntax: "${syntax}" params: { who: string } }\n${declared}\n${statement}\n`;
    const WITH_CONTENT = '@skills { demo: { description: "d" content: """Declared""" } }';

    beforeEach(async () => {
      await addSkill('.promptscript/skills/demo');
    });

    const STATEMENTS = [
      '@inherit ./base(who: "bob")',
      '@use ./base(who: "bob")',
      '@use ./base(who: "bob") as q',
    ];

    it.each(STATEMENTS)('stays with the block form through %s', async (statement) => {
      await add(
        '.promptscript/base.prs',
        base('@extend skills.demo { content: """New for {{who}}""" }')
      );

      expect((await resolveEntry(statement, syntax)).text).toBe('New for bob');
    });

    it.each(STATEMENTS)('stays with the content path through %s', async (statement) => {
      await add(
        '.promptscript/base.prs',
        base('@extend skills.demo.content { """New for {{who}}""" }')
      );

      expect((await resolveEntry(statement, syntax)).text).toBe('Skill body\n\nNew for bob');
    });

    it.each(STATEMENTS)('stays with an @override through %s', async (statement) => {
      // @override needs syntax 1.5.0
      if (syntax === '1.0.0') return;
      await add(
        '.promptscript/base.prs',
        base('@override skills.demo.content { """New for {{who}}""" }', WITH_CONTENT)
      );

      expect((await resolveEntry(statement, syntax)).text).toBe('New for bob');
    });
  });

  describe.each(['1.0.0', '1.6.0'])('the content path, syntax %s', (syntax) => {
    const APPEND = (text: string): string => `@extend skills.demo.content { """${text}""" }`;
    const TWICE = `${APPEND('ONE')}\n${APPEND('TWO')}`;

    it('appends to a quoted string of a block', async () => {
      const block = '@extend skills.demo { content: "B" }';

      const { text } = await resolveEntry(`${DECLARED}\n${block}\n${APPEND('P')}`, syntax);

      expect(text).toBe('B\n\nP');
    });

    it('appends to a declared quoted string without SKILL.md', async () => {
      const declared = '@skills { demo: { description: "d" content: "B" } }';

      expect((await resolveEntry(`${declared}\n${APPEND('P')}`, syntax)).text).toBe('B\n\nP');
    });

    it('appends twice without SKILL.md and without a declared content', async () => {
      expect((await resolveEntry(`${DECLARED}\n${TWICE}`, syntax)).text).toBe('ONE\n\nTWO');
    });

    it('appends twice beside a generated universal copy', async () => {
      await add(
        '.agents/skills/demo/SKILL.md',
        '---\nname: demo\ndescription: d\n---\n<!-- PromptScript 2026-01-01T00:00:00.000Z - do not edit -->\n\nCopy\n'
      );

      expect((await resolveEntry(`${DECLARED}\n${TWICE}`, syntax)).text).toBe('ONE\n\nTWO');
    });

    it('appends after the text of a layer without SKILL.md', async () => {
      await add('.promptscript/layer.prs', meta('l', syntax) + `${DECLARED}\n${APPEND('ONE')}\n`);

      const { text } = await resolveEntry(`@inherit ./layer\n${APPEND('TWO')}`, syntax);

      expect(text).toBe('ONE\n\nTWO');
    });
  });

  it.each(['@extend skills.demo { content: "New" }', '@extend skills.demo.content { """New""" }'])(
    'leaves no resolver keys behind: %s',
    async (extend) => {
      await addSkill('.promptscript/skills/demo');
      for (const source of [`${DECLARED}\n${extend}`, `@inherit ./layer`]) {
        await add('.promptscript/layer.prs', meta('l', '1.0.0') + `${DECLARED}\n${extend}\n`);

        const { result } = await resolveEntry(source);

        expect(JSON.stringify([result.canonicalAst, result.ast, result.provenance])).not.toMatch(
          /__(replaced|appended)Content/
        );
      }
    }
  );

  it('overrides a block of skills which is only a text', async () => {
    await add('.promptscript/layer.prs', meta('l', '1.6.0') + '@skills { """Old""" }\n');

    const { result } = await resolveEntry(
      '@inherit ./layer\n@override skills { """New""" }',
      '1.6.0'
    );

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result.canonicalAst.blocks)).toContain('New');
  });
});
