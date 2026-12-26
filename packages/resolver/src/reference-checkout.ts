import { listSkillReferences, skillReferenceSources } from '@promptscript/core';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

interface SkillBlock {
  readonly name: string;
  readonly content: object;
  readonly loc: { readonly file: string };
}

/** The paths of the skill references which are not on disk. */
function absentReferences(blocks: readonly SkillBlock[]): string[] {
  return (
    listSkillReferences(blocks)
      // A reference with `..` is refused by the validation
      .filter(({ reference }) => !reference.split(/[/\\]/).includes('..'))
      .flatMap(({ reference, skill, block }) =>
        skillReferenceSources(skill, block.loc.file, reference).map((source) =>
          resolve(dirname(source), reference)
        )
      )
      .filter((path) => !existsSync(path))
  );
}

/**
 * The folders, relative to each checkout, which hold a skill reference that is not on disk.
 * A sparse checkout holds only the folders of the imported files.
 */
export function missingReferenceFolders(
  blocks: readonly SkillBlock[],
  roots: Iterable<string>
): Map<string, Set<string>> {
  const missing = new Map<string, Set<string>>();
  const checkouts = [...roots];
  for (const path of absentReferences(blocks)) {
    for (const root of checkouts) {
      const folder = dirname(relative(resolve(root), path));
      // Files at the root are always checked out
      if (folder === '.' || folder.startsWith('..') || isAbsolute(folder)) continue;
      const folders = missing.get(root) ?? new Set<string>();
      missing.set(root, folders.add(folder.split(sep).join('/')));
    }
  }
  return missing;
}
