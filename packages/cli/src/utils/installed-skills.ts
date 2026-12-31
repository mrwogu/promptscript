import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import { collectSkillResourcePaths, ErrorCode, PSError, type OutputPlan } from '@promptscript/core';
import { stripMarkers, withLf } from './markers.js';
import type { TrackedSkillSources } from './skill-sources.js';

export interface InstalledSkillOptions {
  outputRoot: string;
  /** Tells which outputs are main files of a target */
  plan?: OutputPlan;
  /** What this run read as sources of skills */
  sources: Pick<TrackedSkillSources, 'files' | 'appended'>;
  /** Lays a text of the user out as compile does it with the planned one */
  format: (output: FormatterOutput, planned: string) => Promise<string>;
}

/** A kept file for which the project has another content. */
export interface ChangedSkillFile {
  path: string;
  /** Output path of the skill folder */
  folder: string;
}

export interface InstalledSkills {
  /** Absolute paths of the planned files which stay as they are on the disk */
  kept: ReadonlySet<string>;
  changed: ChangedSkillFile[];
}

/** The path as the disk has it, so that links and another letter case find the same file. */
function pathOnDisk(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
}

/** The text without what compile adds to a file. */
function plainText(content: string): string {
  return stripMarkers(withLf(content)).trim();
}

/** Take out the marker, which would make a file of the user look generated. */
function withoutMarker(output: FormatterOutput): FormatterOutput {
  const content = output.content.replace(/^---\n# promptscript-generated:[^\n]*\n/, '---\n');
  return { ...output, content };
}

function isSkillFile(path: string): boolean {
  return basename(path).toLowerCase() === 'skill.md';
}

/** The files of all sources as the disk has them, with their places in the skills. */
function sourcesOnDisk(files: ReadonlyMap<string, ReadonlySet<string>>): Map<string, Set<string>> {
  const sources = new Map<string, Set<string>>();
  for (const [path, places] of files) {
    const file = pathOnDisk(path) ?? path;
    sources.set(file, new Set([...(sources.get(file) ?? []), ...places]));
  }
  return sources;
}

/** Whether the plan has the same text for the SKILL.md as the disk, maybe in another layout. */
async function isSameSkill(
  output: FormatterOutput,
  existing: string,
  format: InstalledSkillOptions['format']
): Promise<boolean> {
  const planned = plainText(output.content);
  if (plainText(existing) === planned) return true;
  return plainText(await format({ ...output, content: existing }, output.content)) === planned;
}

/** Whether a planned file has the text of the disk. Some targets put a line above a reference. */
function isSameResource({ path, content }: FormatterOutput, existing: string): boolean {
  const planned = withLf(content);
  const text = withLf(existing);
  return planned === text || planned === `<!-- from: ${path} -->\n\n${text}`;
}

/** An output which goes to the place of a source. */
interface OutputOnSource {
  output: FormatterOutput;
  /** The source as the disk has it */
  file: string;
  /** Output path of the skill folder, when the output is the same file of the same skill */
  folder?: string;
}

/** The outputs which go to a file that this run read as a source of a skill. */
function outputsOnSources(
  outputs: ReadonlyMap<string, FormatterOutput>,
  { outputRoot, plan, sources }: InstalledSkillOptions
): OutputOnSource[] {
  const files = sourcesOnDisk(sources.files());
  if (files.size === 0) return [];
  const main = new Set(plan?.files.flatMap(({ role, path }) => (role === 'primary' ? path : [])));
  const skillFiles = collectSkillResourcePaths(outputs.keys());
  return [...outputs.values()].flatMap((output) => {
    const { path } = output;
    const file = pathOnDisk(resolve(outputRoot, path));
    const places = file === undefined ? undefined : files.get(file);
    if (file === undefined || places === undefined) return [];
    const skillFile = isSkillFile(path) ? path : skillFiles.get(path);
    if (skillFile === undefined || main.has(path)) return [{ output, file }];
    const folder = dirname(skillFile);
    const name = isSkillFile(path) ? 'SKILL.md' : path.slice(folder.length + 1);
    return [{ output, file, ...(places.has(`${basename(folder)}/${name}`) ? { folder } : {}) }];
  });
}

function assertNoLostSource(found: readonly OutputOnSource[]): void {
  const lost = found.filter(({ folder }) => folder === undefined);
  if (lost.length === 0) return;
  const list = lost.map(
    ({ output, file }) =>
      `  - ${output.path}${output.target ? ` of the target ${output.target}` : ''}: ${file}`
  );
  throw new PSError(
    `These outputs would replace a file which this run reads as a source of a skill:\n` +
      `${list.join('\n')}\n\nNothing was written, and --force does not change this. Set another ` +
      'output path for the target.',
    ErrorCode.INVALID_PATH
  );
}

/**
 * Keep the files of skills which a target writes to the place they were read from. They are files
 * of the user or of an installer, so the plan gets their content from the disk, byte for byte.
 * Throws when another output goes there.
 *
 * @param outputs - Planned outputs by path, changed in place
 */
export async function keepInstalledSkills(
  outputs: Map<string, FormatterOutput>,
  options: InstalledSkillOptions
): Promise<InstalledSkills> {
  const found = outputsOnSources(outputs, options);
  assertNoLostSource(found);
  // Compile refuses to write a SKILL.md which an `@extend` appends a text to
  const appended = new Set(options.sources.appended().map((path) => pathOnDisk(path) ?? path));
  const kept = new Set<string>();
  const changed: ChangedSkillFile[] = [];
  for (const { output, file, folder = '' } of found) {
    const { path } = output;
    const existing = await readFile(file, 'utf-8');
    const isSame = isSkillFile(path)
      ? await isSameSkill(output, existing, options.format)
      : isSameResource(output, existing);
    if (!isSame && appended.has(file)) {
      outputs.set(path, withoutMarker(output));
      continue;
    }
    kept.add(resolve(options.outputRoot, path));
    outputs.set(path, { ...output, content: existing });
    if (!isSame) changed.push({ path, folder });
  }
  return { kept, changed };
}

const LOCAL_SKILLS = '.promptscript/skills';

function wayOut(folder: string): string {
  const own = `${LOCAL_SKILLS}/${basename(folder)}`;
  if (folder === own) {
    return 'To have it in a file too, set another skillBaseDir for the target which writes there.';
  }
  return (
    `To have it here too, move the folder ${folder} to ${own} and compile again. When an earlier ` +
    'compile has written the folder, delete it instead.'
  );
}

/** What to say about kept files for which the project has another content, by skill folder. */
export function describeInstalledSkills(changed: readonly ChangedSkillFile[]): Map<string, string> {
  const bySkill = new Map<string, string[]>();
  for (const { path, folder } of changed) {
    bySkill.set(folder, [...(bySkill.get(folder) ?? []), path]);
  }
  return new Map(
    [...bySkill].map(([folder, paths]) => [
      folder,
      `Kept ${paths.join(', ')}: compile does not change the files of an installed skill. The ` +
        `project has other text for the skill "${basename(folder)}", and it is not in ${folder}. ` +
        `Targets which write the skill to another folder have it. ${wayOut(folder)}`,
    ])
  );
}
