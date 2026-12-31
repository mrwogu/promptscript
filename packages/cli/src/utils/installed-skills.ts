import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import { stripMarkers, withLf } from './markers.js';

export interface SkillSourceOptions {
  outputRoot: string;
  /** Skill files that were read as sources */
  read: readonly string[];
  /** SKILL.md files which an `@extend` appends a text to. Compile refuses to write them. */
  appended: readonly string[];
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

/** The text without what compile adds to a file. */
function plainText(content: string): string {
  return stripMarkers(withLf(content)).trim();
}

/** Without the marker, which would make a file of the user look generated. */
function withoutMarker(content: string): string {
  return content.replace(/^(---\r?\n)# promptscript-generated:[^\n]*\n/, '$1');
}

/** Whether a file has the text which is planned for it, maybe in another layout. */
async function hasPlannedText(
  output: FormatterOutput,
  existing: string,
  format: SkillSourceOptions['format']
): Promise<boolean> {
  const planned = plainText(output.content);
  if (plainText(existing) === planned) return true;
  return plainText(await format({ ...output, content: existing }, output.content)) === planned;
}

/**
 * Plan the text of the disk for each SKILL.md which is its own source, such as one that an
 * installer has put into `.agents/skills`. So compile finds nothing to change in it.
 *
 * @param outputs - Planned outputs by path, changed in place
 * @returns Paths of the files for which the project has another text
 */
export async function keepSkillSources(
  outputs: Map<string, FormatterOutput>,
  { outputRoot, read, appended, format }: SkillSourceOptions
): Promise<string[]> {
  if (read.length === 0) return [];
  const sources = new Set(read.map(pathOnDisk));
  const refused = new Set(appended.map(pathOnDisk));
  const changed: string[] = [];
  for (const [path, output] of outputs) {
    if (basename(path).toLowerCase() !== 'skill.md') continue;
    const file = pathOnDisk(resolve(outputRoot, path));
    if (!sources.has(file)) continue;
    const existing = await readFile(file, 'utf-8');
    const isSame = await hasPlannedText(output, existing, format);
    const content = !isSame && refused.has(file) ? output.content : existing;
    outputs.set(path, { ...output, content: withoutMarker(content) });
    if (!isSame && !refused.has(file)) changed.push(path);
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
      : `To have it here too, move the folder ${folder} to ${own} and compile again. When an ` +
        'earlier compile has written the folder, delete it instead.';
  return (
    `Kept ${path}: compile does not change a SKILL.md which it reads as the source of the skill. ` +
    `The project has other text for the skill "${name}", and it is not in this file. Targets ` +
    `which write the skill to another folder have it. ${advice}`
  );
}
