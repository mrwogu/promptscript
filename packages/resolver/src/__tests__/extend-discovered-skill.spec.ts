import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createLogger, type ObjectContent, type Value } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

const SKILL = '---\nname: demo\ndescription: From SKILL.md\n---\n\nSkill body\n';
const OTHER = '@identity { \"\"\"I\"\"\" }\n@skills { other: { description: "o" content: "c" } }\n';
const EXTENDS: [string, string][] = [
  ['@extend skills.demo', '@extend skills.demo { description: "Extended" }'],
  ['@extend skills', '@extend skills { demo: { description: "Extended" } }'],
  ['a path into it', '@extend skills.demo.metadata { team: "a" }'],
];

describe('@extend of a skill which is only found on disk', () => {
  let dir: string;
  let warnings: string[];

  const add = async (file: string, content: string): Promise<string> => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content);
    return join(dir, file);
  };
  const resolveEntry = async (source: string, syntax = '1.0.0') => {
    const entry = await add(
      '.promptscript/project.prs',
      `@meta { id: "p" syntax: "${syntax}" }\n${source}\n`
    );
    const resolver = new Resolver({
      registryPath: join(dir, 'registry'),
      localPath: join(dir, '.promptscript'),
      projectRoot: dir,
      skills: { universalDir: '.agents' },
      logger: createLogger({ warn: (message) => warnings.push(message) }),
    });
    const result = await resolver.resolve(entry);
    expect(result.errors).toEqual([]);
    const block = result.ast?.blocks.find((candidate) => candidate.name === 'skills'); // NOSONAR: the projection formatters read
    const skills = (block?.content as ObjectContent | undefined)?.properties ?? {};
    return { result, demo: skills['demo'] as Record<string, Value> | undefined };
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-extend-found-'));
    warnings = [];
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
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

  it('still warns for a skill which is nowhere', async () => {
    await resolveEntry('@extend skills.demo { description: "Extended" }');

    expect(warnings.join('\n')).toContain('@extend target "skills.demo" not found');
  });
});
