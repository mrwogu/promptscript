import { readdir, rename } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

const SKILL_FILE = 'SKILL.md';
const OLD_SKILL_FILE = 'skill.md';

/**
 * Give a written SKILL.md its name on a disk which ignores case.
 *
 * Up to 1.29.1 the Gemini target wrote `skill.md`. On such a disk a write to `SKILL.md` goes
 * into that file and keeps the old name, which a disk on Linux does not find.
 *
 * @param paths - Absolute paths of the files which this run wrote or left as they are
 */
export async function fixSkillFileCase(paths: readonly string[]): Promise<void> {
  for (const path of paths) {
    if (basename(path) !== SKILL_FILE) continue;
    const directory = dirname(path);
    // A folder which can not be listed keeps its names, the file in it is written
    const names = await readdir(directory).catch((): string[] => []);
    // With both names in it the disk tells them apart, and the old file is not this one
    if (names.includes(SKILL_FILE) || !names.includes(OLD_SKILL_FILE)) continue;
    await rename(join(directory, OLD_SKILL_FILE), path);
  }
}
