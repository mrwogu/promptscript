import { afterEach, beforeEach } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { CanonicalProgram, Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';

export interface ResolvedSkillProject {
  ast?: CanonicalProgram;
  errors: string[];
  /** The file name and the line of each error, `undefined` for an error without a place. */
  places: (string | undefined)[];
}

export interface SkillProject {
  /** The absolute path of a file of the project. */
  path(name: string): string;
  /** Write the files and resolve `project.prs`. */
  resolve(files: Record<string, string>): Promise<ResolvedSkillProject>;
}

/** A temporary project for each test of the suite which calls this. */
export function useSkillProject(): SkillProject {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-skill-project-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  return {
    path: (name) => join(dir, name),
    async resolve(files) {
      for (const [name, text] of Object.entries(files)) {
        await mkdir(dirname(join(dir, name)), { recursive: true });
        await writeFile(join(dir, name), text);
      }
      const resolver = new Resolver({
        registryPath: dir,
        projectRoot: dir,
        localPath: join(dir, '.promptscript'),
        cache: false,
      });
      const { canonicalAst, errors } = await resolver.resolve(join(dir, 'project.prs'));
      return {
        ast: canonicalAst ?? undefined,
        errors: errors.map((error) => error.message),
        places: errors.map(
          ({ location }) => location && `${basename(location.file)}:${location.line}`
        ),
      };
    },
  };
}

/** The value of an entry in a block, such as a skill in `@skills`. */
export function blockEntry(
  ast: CanonicalProgram | undefined,
  block: string,
  name: string
): Record<string, Value> {
  const content = ast?.blocks.find((candidate) => candidate.name === block)?.content;
  if (content?.type !== 'ObjectContent') throw new Error(`No @${block} block`);
  return content.properties[name] as Record<string, Value>;
}
