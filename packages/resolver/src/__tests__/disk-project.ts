import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Logger } from '@promptscript/core';
import { afterEach, beforeEach } from 'vitest';
import { Resolver } from '../resolver.js';
import type { ResolvedAST } from '../resolver.js';

/** A result without errors, so it has a program. */
type ResolvedProject = ResolvedAST & { canonicalAst: NonNullable<ResolvedAST['canonicalAst']> };

export interface DiskProject {
  /** Write a file of the project and return its absolute path. */
  add(file: string, content: string): Promise<string>;
  /** Write `.promptscript/project.prs` with the given body and resolve it. Errors reject. */
  resolve(source: string, syntax: string, logger?: Logger): Promise<ResolvedProject>;
}

/** A temporary project with a universal directory, for each test of the suite which calls this. */
export function useDiskProject(): DiskProject {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-disk-project-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const add = async (file: string, content: string): Promise<string> => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content);
    return join(dir, file);
  };

  return {
    add,
    async resolve(source, syntax, logger) {
      const entry = await add(
        '.promptscript/project.prs',
        `@meta { id: "p" syntax: "${syntax}" }\n${source}\n`
      );
      const resolver = new Resolver({
        registryPath: join(dir, 'registry'),
        localPath: join(dir, '.promptscript'),
        projectRoot: dir,
        skills: { universalDir: '.agents' },
        ...(logger ? { logger } : {}),
      });
      const result = await resolver.resolve(entry);
      if (result.errors.length > 0) {
        throw new Error(result.errors.map((error) => error.message).join('\n'));
      }
      return { ...result, canonicalAst: result.canonicalAst! };
    },
  };
}
