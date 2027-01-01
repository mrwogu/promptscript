import { readdirSync, statSync, type Dirent } from 'node:fs';
import { basename, join } from 'node:path';

/** The most files which a folder import offers, and the most folders to look at. */
const MAX_FILES = 50;
const MAX_FOLDERS = 500;
/** How deep the resolver looks for skills. */
const MAX_DEPTH = 3;

/** The entries of a folder. None when it is gone, or when nobody may read it. */
function entriesOf(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** The skill file among the entries of a folder. A link is left out. */
function skillFileIn(entries: readonly Dirent[], ...names: string[]): string | undefined {
  return names.find((name) => entries.some((entry) => entry.name === name && entry.isFile()));
}

/**
 * The files to open for the target of an import: the file itself, or the skills which the resolver
 * finds in a folder.
 */
export function filesOf(target: string): string[] {
  if (statSync(target, { throwIfNoEntry: false })?.isFile()) return [target];
  const files: string[] = [];
  const queue = [{ folder: target, depth: 0 }];
  // The list grows while it is read
  for (const [index, { folder, depth }] of queue.entries()) {
    if (files.length >= MAX_FILES || index >= MAX_FOLDERS) break;
    const entries = entriesOf(folder);
    const isRoot = depth === 0;
    const found = skillFileIn(entries, 'SKILL.md', ...(isRoot ? [] : [`${basename(folder)}.md`]));
    if (found) files.push(join(folder, found));
    // A skill has no other skills below it, only the imported folder can have both
    if ((found && !isRoot) || depth > MAX_DEPTH) continue;
    const below = entries
      .filter((entry) => entry.isDirectory() && !/^\.(?:promptscript-)?git$/i.test(entry.name))
      .map(({ name }) => ({ folder: join(folder, name), depth: depth + 1 }))
      .sort((left, right) => left.folder.localeCompare(right.folder));
    queue.push(...below);
  }
  return files;
}
