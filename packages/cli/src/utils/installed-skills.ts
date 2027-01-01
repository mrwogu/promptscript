import { existsSync, realpathSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import {
  collectSkillResourcePaths,
  compareCodeUnits,
  ErrorCode,
  PSError,
  type MarkerMode,
} from '@promptscript/core';
import { parseSkillMd } from '@promptscript/resolver';
import { isBelowLink } from './linked-skills.js';
import { isSameOutput, stripMarkers, withLf } from './markers.js';

export interface SkillSourceOptions {
  outputRoot: string;
  /** Skill files that were read as sources */
  read: readonly string[];
  /** The file which each skill has in the end, by skill name */
  from: ReadonlyMap<string, string>;
  /** SKILL.md files which an `@extend` appends a text to. Compile refuses to write them. */
  appended: readonly string[];
  /** Unedited generated copies that supplied their skills. */
  recovered: readonly string[];
  /** Lays a text of the user out as compile does it with the planned one */
  format: (output: FormatterOutput, planned: string) => Promise<string>;
}

/** The path as the disk has it, so that links and another letter case find the same file. */
function pathOnDisk(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

/** Without the marker, which would make a file of the user look generated. */
function withoutMarker(content: string): string {
  return content.replace(/^(---\r?\n)# promptscript-generated:[^\n]*\n/, '$1');
}

/** The text without what compile adds to a file. */
function plainText(content: string): string {
  return stripMarkers(withLf(content)).trim();
}

/** The resolver has warned about the metadata of the file, so here it does not count. */
function parseSkill(content: string): ReturnType<typeof parseSkillMd> {
  return parseSkillMd(withLf(content), undefined, () => undefined);
}

/**
 * Whether a file has the description and the body which are planned for its skill. The rest does
 * not count: compile adds a name, leaves out keys and lays the text out in its own way.
 */
async function hasPlannedText(
  output: FormatterOutput,
  existing: string,
  format: SkillSourceOptions['format']
): Promise<boolean> {
  const planned = withLf(output.content);
  const own = parseSkill(existing);
  // A skill without a description gets its name as one
  const description = own.description ?? basename(dirname(output.path));
  if (parseSkill(planned).description?.trim() !== description.trim()) return false;
  const frontmatter = /^---\n[\s\S]*?\n---\n/.exec(planned)?.[0] ?? '';
  const content = `${withoutMarker(frontmatter)}\n${own.content}\n`;
  return plainText(await format({ ...output, content }, output.content)) === plainText(planned);
}

/** Compile fills the parameters of a skill in, so such a file never has the planned text. */
function hasFilledPlaces(content: string): boolean {
  const { params = [] } = parseSkill(content);
  return params.length > 0 && /\{\{ *\w+ *\}\}/.test(content);
}

/** A linked folder has its own rule, and the file has another path which can be planned too. */
function isPlainSkillFile(outputRoot: string, path: string): boolean {
  return basename(path).toLowerCase() === 'skill.md' && !isBelowLink(outputRoot, path);
}

/**
 * Plan the text of the disk for each SKILL.md which is its own source, such as one that an
 * installer has put into `.agents/skills`. An unedited generated copy can still be refreshed.
 *
 * @param outputs - Planned outputs by path, changed in place
 * @returns Paths of the files for which the project has another text
 */
export async function keepSkillSources(
  outputs: Map<string, FormatterOutput>,
  { outputRoot, read, from, appended, recovered, format }: SkillSourceOptions
): Promise<string[]> {
  if (read.length === 0) return [];
  const sources = new Set(read.map(pathOnDisk));
  const refused = new Set(appended.map(pathOnDisk));
  const generated = new Set(recovered.map(pathOnDisk));
  const changed: string[] = [];
  for (const [path, output] of outputs) {
    if (!isPlainSkillFile(outputRoot, path)) continue;
    const file = pathOnDisk(resolve(outputRoot, path));
    if (!sources.has(file)) continue;
    // An output can be refreshed if it is still generated or if another file now supplies it.
    if (generated.has(file) || pathOnDisk(from.get(basename(dirname(path))) ?? '') !== file) {
      outputs.set(path, { ...output, content: withoutMarker(output.content) });
      continue;
    }
    const existing = await readFile(file, 'utf-8');
    const isSame = await hasPlannedText(output, existing, format);
    const content = !isSame && refused.has(file) ? output.content : existing;
    outputs.set(path, { ...output, content: withoutMarker(content) });
    if (!isSame && !refused.has(file) && !hasFilledPlaces(existing)) changed.push(path);
  }
  return changed;
}

/** What to say about a SKILL.md which stays, although the project has another text for it. */
export function describeKeptSkill(path: string): string {
  const folder = dirname(path);
  const name = basename(folder);
  const own = `.promptscript/skills/${name}`;
  const advice =
    folder === own
      ? 'Set another skillBaseDir for the target which writes there to have it in a file too.'
      : `To have it here too, move the folder ${folder} to ${own}, delete links to it and compile again. When an ` +
        'earlier compile has written the folder, delete it instead.';
  return (
    `Kept ${path}: compile does not change a SKILL.md which it reads as the source of the skill. ` +
    `The project has other text for the skill "${name}", and it is not in this file. Targets ` +
    `which write the skill to another folder have it. ${advice}`
  );
}

/**
 * Refuse a text or phases added to a SKILL.md which would go into that file, or they are added
 * again in each run. --force does not change this. `compile` and `diff` share it, and both call
 * it before the outputs of installed skills are left out.
 */
export async function assertNoGrownSkills(
  outputs: Iterable<FormatterOutput>,
  outputRoot: string,
  appended: readonly string[],
  markers: MarkerMode | undefined
): Promise<void> {
  if (appended.length === 0) return;
  const sources = new Set(appended.map(pathOnDisk));
  const grown: string[] = [];
  for (const output of outputs) {
    const path = resolve(outputRoot, output.path);
    if (!existsSync(path) || !sources.has(pathOnDisk(path))) continue;
    // An empty append leaves the file as it is, so there is nothing to refuse
    const existing = await readFile(path, 'utf-8').catch(() => undefined);
    const isSame =
      existing !== undefined &&
      isSameOutput(output, existing, output.content, {
        markers,
        resource: false,
        isOwned: () => false,
      });
    if (!isSame) grown.push(path);
  }
  if (grown.length === 0) return;
  const list = grown.map((path) => `  - ${path}`).join('\n');
  throw new PSError(
    `Refusing to write an appended text or the phases of an inline @use into the SKILL.md they were added to:\n${list}\n\nNo file was written. Move the whole skill folder, with its files, to .promptscript/skills/<name>.`,
    ErrorCode.INVALID_PATH
  );
}

/**
 * The folders of installed skills, whose SKILL.md is their own source. Compile writes, changes,
 * deletes and records nothing there, also with --force.
 */
export interface InstalledSkills {
  /** Whether an output path, or an absolute one, lies in such a folder */
  includes: (path: string) => boolean;
  /** Each file which the folders have, as a path below the output directory */
  files: string[];
}

export async function findInstalledSkills(
  outputRoot: string,
  read: readonly string[],
  from: ReadonlyMap<string, string>,
  directories: readonly string[]
): Promise<InstalledSkills> {
  const root = resolve(outputRoot);
  const universal = directories.map((directory) => pathOnDisk(resolve(root, directory)) + sep);
  const sources = new Set(read.map(pathOnDisk));
  const folders = new Set(
    [...from.values()]
      .map(pathOnDisk)
      .filter((file) => sources.has(file) && universal.some((below) => file.startsWith(below)))
      .map((file) => dirname(file))
  );
  const includes = (path: string): boolean => {
    const file = resolve(root, path);
    // A linked folder has its own rule
    if (folders.size === 0 || isBelowLink(root, relative(root, file))) return false;
    for (let folder = dirname(file); folder !== dirname(folder); folder = dirname(folder)) {
      if (folders.has(pathOnDisk(folder))) return true;
    }
    return false;
  };
  const rootOnDisk = pathOnDisk(root);
  const files = await Promise.all(
    [...folders].map(async (folder) => {
      const below = join(root, relative(rootOnDisk, folder));
      if (!includes(join(below, 'SKILL.md'))) return [];
      const entries = await readdir(below, { recursive: true, withFileTypes: true });
      return entries
        .filter((entry) => !entry.isDirectory())
        .map((entry) => join(entry.parentPath, entry.name));
    })
  );
  return { includes, files: files.flat() };
}

/**
 * What to say about the installed skills which name a shared file, or list a file, that compile
 * has for them and cannot add.
 */
export function describeSkillsWithoutFiles(
  outputs: ReadonlyMap<string, FormatterOutput>,
  installed: InstalledSkills,
  outputRoot: string
): string[] {
  const skills = new Map<string, string[]>();
  for (const [path, skillFile] of collectSkillResourcePaths(outputs.keys())) {
    if (!installed.includes(resolve(outputRoot, skillFile))) continue;
    skills.set(skillFile, [...(skills.get(skillFile) ?? []), path]);
  }
  return [...skills].flatMap(([skillFile, resources]) => {
    const isThere = (path: string): boolean => existsSync(resolve(outputRoot, path));
    const own = [skillFile, ...resources.filter(isThere)];
    const namesShared = own.some((path) => outputs.get(path)?.content.includes('@shared/'));
    const folder = dirname(skillFile).replaceAll('\\', '/');
    const missing = resources
      .filter((path) => !isThere(path))
      .filter((path) => namesShared || !path.startsWith(`${folder}/@shared/`))
      .map((path) => path.slice(folder.length + 1));
    if (missing.length === 0) return [];
    const name = basename(folder);
    return [
      `The skill "${name}" in ${folder} is installed, so compile adds no files to it, and it ` +
        `does not have: ${[...missing].sort(compareCodeUnits).join(', ')}. To have them there, move the folder to ` +
        `.promptscript/skills/${name}, delete links to it and compile again. An update by the ` +
        'installer does not reach it there any more.',
    ];
  });
}

/** What to say about the files which an earlier version has written into installed skills. */
export function describeOldSkillFiles(
  recorded: readonly string[],
  installed: InstalledSkills,
  outputRoot: string
): string | undefined {
  const files = recorded.filter(
    (path) =>
      basename(path).toLowerCase() !== 'skill.md' &&
      installed.includes(path) &&
      existsSync(resolve(outputRoot, path))
  );
  if (files.length === 0) return undefined;
  return (
    'An earlier compile wrote these files into installed skills. Compile does not change them ' +
    `any more, and you can delete them: ${[...files].sort(compareCodeUnits).join(', ')}`
  );
}
