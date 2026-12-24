import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ObjectContent, Value } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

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
  let dir: string;

  const add = async (file: string, content: string): Promise<string> => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content);
    return join(dir, file);
  };
  const resolveEntry = async (source: string, syntax = '1.0.0') => {
    const entry = await add('.promptscript/project.prs', meta('p', syntax) + source + '\n');
    const resolver = new Resolver({
      registryPath: join(dir, 'registry'),
      localPath: join(dir, '.promptscript'),
      projectRoot: dir,
      skills: { universalDir: '.agents' },
    });
    const result = await resolver.resolve(entry);
    const block = result.ast?.blocks.find((candidate) => candidate.name === 'skills'); // NOSONAR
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

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-extend-content-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  describe.each(LOCATIONS)('a %s skill', (kind, directory) => {
    beforeEach(async () => {
      await addSkill(directory);
    });

    describe.each(['1.0.0', '1.6.0'])('with syntax %s', (syntax) => {
      it.each(EXTENDS)('wins when written by %s', async (_name, extend) => {
        const { result, demo, text } = await resolveEntry(`${DECLARED}\n${extend}`, syntax);

        expect(result.errors).toEqual([]);
        expect(text).toBe('New');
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

        // One syntax path throws, the other reports the error
        const messages = await resolveEntry(source, syntax).then(
          ({ result }) => result.errors.map((error) => error.message),
          (error: Error) => [error.message]
        );
        expect(messages.join()).toContain('sealed');
      });
    });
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
});
