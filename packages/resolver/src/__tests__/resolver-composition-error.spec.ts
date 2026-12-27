import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MissingParamError } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Resolver } from '../resolver.js';
import { resolveSkillComposition } from '../skill-composition.js';

vi.mock('../skill-composition.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../skill-composition.js')>()),
  resolveSkillComposition: vi.fn(),
}));

describe('an unexpected error of the skill composition', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-composition-error-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it.each([
    ['PS2000 for an error without a code', new TypeError('broken'), 'PS2000'],
    ['the code of the error', new MissingParamError('name', 'sub.prs'), 'PS2010'],
  ])('should be reported with %s', async (_name, failure, code) => {
    vi.mocked(resolveSkillComposition).mockRejectedValue(failure);
    const file = join(directory, 'project.prs');
    await writeFile(
      file,
      '@meta { id: "p" syntax: "1.2.0" }\n@skills { deploy: { description: "Deploy" } }\n'
    );

    const result = await new Resolver({
      registryPath: directory,
      localPath: directory,
      cache: false,
    }).resolve(file);

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({
      message: `Skill composition failed: ${failure.message}`,
      code,
      cause: failure,
    });
  });
});
