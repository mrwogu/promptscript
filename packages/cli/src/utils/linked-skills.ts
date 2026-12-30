import type { FormatterOutput } from '@promptscript/compiler';
import { lstatSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { stripMarkers, withLf } from './markers.js';

/** Name of the folder in which a tool has its skills. */
const SKILLS_FOLDER = 'skills';

/** The skill folders an output path goes through, for example `.claude/skills/x`. */
function skillFoldersOf(outputPath: string): string[] {
  const segments = outputPath.split(/[\\/]/);
  // The last segment is a file, so it is no skill folder
  return segments.flatMap((segment, index) =>
    segment === SKILLS_FOLDER && index + 2 < segments.length
      ? [segments.slice(0, index + 2).join('/')]
      : []
  );
}

/**
 * Where a skill folder leads, when it is one link to the folder of the same skill in the same
 * root. Undefined for everything else: a real folder, a link out of the root, a link to
 * another link, or a target which is no skill.
 */
function linkedSkillTarget(root: string, folder: string): string | undefined {
  try {
    const link = resolve(root, folder);
    if (!lstatSync(link).isSymbolicLink()) return undefined;
    const target = resolve(dirname(link), readlinkSync(link));
    const path = relative(root, target);
    if (path === '' || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) {
      return undefined;
    }
    const isSameSkill =
      basename(target) === basename(link) && basename(dirname(target)) === SKILLS_FOLDER;
    if (!isSameSkill) return undefined;
    // No other link on the way to it or on the way to the link
    const realRoot = realpathSync(root);
    if (realpathSync(dirname(link)) !== join(realRoot, dirname(folder))) return undefined;
    if (realpathSync(link) !== join(realRoot, path)) return undefined;
    if (!lstatSync(join(target, 'SKILL.md')).isFile()) return undefined;
    return path.replaceAll('\\', '/');
  } catch {
    return undefined;
  }
}

/**
 * Skill folders of the outputs which are links to the same skill in another folder, as the
 * `skills` installer makes them. The tool reads the skill there, so nothing is written.
 *
 * @param outputPaths - Planned output paths, relative to the output directory
 * @param outputRoot - Output directory
 * @returns The folder each linked folder leads to, both relative to the output directory
 */
export function findLinkedSkills(
  outputPaths: Iterable<string>,
  outputRoot: string
): ReadonlyMap<string, string> {
  const root = resolve(outputRoot);
  const folders = new Set([...outputPaths].flatMap(skillFoldersOf));
  const linked = new Map<string, string>();
  for (const folder of folders) {
    const target = linkedSkillTarget(root, folder);
    if (target !== undefined) linked.set(folder, target);
  }
  return linked;
}

/** Whether an output lies in one of the linked skill folders. */
export function isInLinkedSkill(outputPath: string, linked: ReadonlyMap<string, string>): boolean {
  return skillFoldersOf(outputPath).some((folder) => linked.has(folder));
}

/** Say which skill folders stay as they are, one line for each pair of folders. */
export function describeLinkedSkills(linked: ReadonlyMap<string, string>): string[] {
  const groups = new Map<string, string[]>();
  for (const [folder, target] of linked) {
    const places = `Kept linked skills in ${dirname(folder)}, the tool reads them from ${dirname(target)}`;
    groups.set(places, [...(groups.get(places) ?? []), basename(folder)]);
  }
  return [...groups].map(([places, names]) => `${places}: ${names.join(', ')}`);
}

/** The words of a text. Prettier changes only what is between them, and the numbers of a list. */
function wordsOf(text: string): string {
  return stripMarkers(withLf(text))
    .replaceAll(/[^\p{L}]+/gu, ' ')
    .trim();
}

/**
 * The linked skills where the tool reads another text than the project has, for example
 * because a `.prs` file extends the skill.
 *
 * @param outputs - Planned outputs
 * @param linkedPaths - Absolute paths of the files which are left out
 */
export function findChangedLinkedSkills(
  outputs: Iterable<Pick<FormatterOutput, 'path' | 'content'>>,
  linkedPaths: readonly string[],
  outputRoot: string
): string[] {
  const linked = new Set(linkedPaths);
  return [...outputs]
    .filter(({ path, content }) => {
      const absolutePath = resolve(outputRoot, path);
      if (basename(path) !== 'SKILL.md' || !linked.has(absolutePath)) return false;
      return wordsOf(readFileSync(absolutePath, 'utf-8')) !== wordsOf(content);
    })
    .map(({ path }) => dirname(path));
}
