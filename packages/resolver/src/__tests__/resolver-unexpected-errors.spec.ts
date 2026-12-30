import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MissingParamError } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Resolver } from '../resolver.js';
import { resolveSkillComposition } from '../skill-composition.js';
import { parseSkillMd } from '../skills.js';

vi.mock('../skill-composition.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../skill-composition.js')>()),
  resolveSkillComposition: vi.fn(),
}));

vi.mock('../skills.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../skills.js')>()),
  parseSkillMd: vi.fn(),
}));

const FAILURES = [
  ['PS2000 for an error without a code', new TypeError('broken'), 'PS2000'],
  ['the code of the error', new MissingParamError('name', 'sub.prs'), 'PS2010'],
] as const;

describe('an unexpected error while a file is resolved', () => {
  let directory: string;

  const resolve = async (name: string, source: string) => {
    const file = join(directory, name);
    await writeFile(file, source);
    return new Resolver({
      registryPath: directory,
      localPath: directory,
      cache: false,
    }).resolve(file);
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-unexpected-error-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it.each(FAILURES)(
    'should be reported from the skill composition with %s',
    async (_name, failure, code) => {
      vi.mocked(resolveSkillComposition).mockRejectedValue(failure);

      const result = await resolve(
        'project.prs',
        '@meta { id: "p" syntax: "1.2.0" }\n@skills { deploy: { description: "Deploy" } }\n'
      );

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({
        message: `Skill composition failed: ${failure.message}`,
        code,
        cause: failure,
      });
    }
  );

  it.each(FAILURES)(
    'should be reported from the frontmatter of a skill with %s',
    async (_name, failure, code) => {
      vi.mocked(parseSkillMd).mockImplementation(() => {
        throw failure;
      });

      const result = await resolve('deploy.md', '---\nname: deploy\n---\nDeploy it.\n');

      expect(result.ast).toBeNull();
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({
        message: `Skill frontmatter parsing failed: ${failure.message}`,
        code,
        location: { file: join(directory, 'deploy.md'), line: 1, column: 1 },
        cause: failure,
      });
    }
  );
});
