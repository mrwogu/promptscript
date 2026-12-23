import { skillReferenceSources, type LockfileReference, type Program } from '@promptscript/core';
import {
  buildReferenceKey,
  hashContent,
  isInsideCachePath,
  isRealPathInside,
} from '@promptscript/resolver';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export interface RegistryReferenceRoot {
  repoUrl: string;
  version: string;
  cachePath: string;
}

/**
 * Collect and hash registry-sourced skill references from a resolved AST.
 */
export async function collectRegistryReferences(
  ast: Program,
  roots: RegistryReferenceRoot[],
  existing: Record<string, LockfileReference> = {},
  lockedAt: string = new Date().toISOString()
): Promise<Record<string, LockfileReference>> {
  const references: Record<string, LockfileReference> = {};
  const sortedRoots = [...roots].sort(
    (left, right) => resolve(right.cachePath).length - resolve(left.cachePath).length
  );

  for (const block of ast.blocks) {
    if (block.name !== 'skills' || block.content.type !== 'ObjectContent') {
      continue;
    }

    for (const [, skillValue] of Object.entries(block.content.properties)) {
      if (typeof skillValue !== 'object' || skillValue === null || !('references' in skillValue)) {
        continue;
      }

      const refs = (skillValue as Record<string, unknown>)['references'];
      if (!Array.isArray(refs)) continue;

      for (const ref of refs) {
        if (typeof ref !== 'string') continue;

        const sources = skillReferenceSources(skillValue, block.loc.file, ref);
        const candidates = sources.map((source) => resolve(dirname(source), ref));
        const referencePath = isAbsolute(ref)
          ? resolve(ref)
          : (candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!);
        const root = sortedRoots.find((candidate) =>
          isInsideCachePath(referencePath, candidate.cachePath)
        );
        // As `prs compile` does: a registry file cannot name a file outside its repository
        const source =
          sources[
            Math.max(
              0,
              candidates.findIndex((path) => existsSync(path))
            )
          ];
        const sourceRoot =
          source === undefined
            ? undefined
            : sortedRoots.find((candidate) => isInsideCachePath(source, candidate.cachePath));
        if (sourceRoot && !isInsideCachePath(referencePath, sourceRoot.cachePath)) {
          throw new Error(`Reference path escapes its repository: ${ref}`);
        }
        if (!root) continue;
        if (!(await isRealPathInside(referencePath, root.cachePath))) {
          throw new Error(`Registry reference is missing or escapes its repository: ${ref}`);
        }

        const relativePath = relative(resolve(root.cachePath), referencePath).split(sep).join('/');
        const key = buildReferenceKey(root.repoUrl, relativePath, root.version);
        const hash = hashContent(await readFile(referencePath));
        const previous = existing[key];
        references[key] = {
          hash,
          lockedAt: previous?.hash === hash ? previous.lockedAt : lockedAt,
        };
      }
    }
  }

  return references;
}
