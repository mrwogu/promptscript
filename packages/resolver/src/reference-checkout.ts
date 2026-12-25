import { skillReferenceSources, type Program } from '@promptscript/core';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

/**
 * The folders, relative to each checkout, which hold a skill reference that is not on disk.
 * A sparse checkout holds only the folders of the imported files.
 */
export function missingReferenceFolders(
  ast: Program,
  roots: Iterable<string>
): Map<string, Set<string>> {
  const missing = new Map<string, Set<string>>();
  const checkouts = [...roots];
  for (const block of ast.blocks) {
    if (block.name !== 'skills' || block.content.type !== 'ObjectContent') continue;
    for (const skill of Object.values(block.content.properties)) {
      if (typeof skill !== 'object' || skill === null || !('references' in skill)) continue;
      const references: unknown = skill['references'];
      if (!Array.isArray(references)) continue;
      for (const reference of references) {
        // A reference with `..` is refused by the validation
        if (typeof reference !== 'string' || reference.split(/[/\\]/).includes('..')) continue;
        for (const source of skillReferenceSources(skill, block.loc.file, reference)) {
          const path = resolve(dirname(source), reference);
          if (existsSync(path)) continue;
          for (const root of checkouts) {
            const folder = dirname(relative(resolve(root), path));
            // Files at the root are always checked out
            if (folder === '.' || folder.startsWith('..') || isAbsolute(folder)) continue;
            const folders = missing.get(root) ?? new Set<string>();
            missing.set(root, folders.add(folder.split(sep).join('/')));
          }
        }
      }
    }
  }
  return missing;
}
