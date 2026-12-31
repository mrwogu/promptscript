import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import { stripMarkers, withLf } from './markers.js';

export interface InstalledSkillOptions {
  outputRoot: string;
  /** Skill files that were read as sources */
  read: readonly string[];
  /** SKILL.md files which an `@extend` appends a text to. Compile refuses to write them. */
  appended?: readonly string[];
  /** Lays a text of the user out as compile does it with the planned one */
  format: (output: FormatterOutput, planned: string) => Promise<string>;
}

export interface InstalledSkills {
  /** Absolute paths of the planned files which stay as they are on the disk */
  kept: ReadonlySet<string>;
  /** Paths of the kept files for which the project has another content */
  changed: string[];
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

/**
 * Keep the files of skills which a target writes to the place they were read from. They are files
 * of the user or of an installer, so the plan gets their content from the disk, byte for byte.
 *
 * @param outputs - Planned outputs by path, changed in place
 */
export async function keepInstalledSkills(
  outputs: Map<string, FormatterOutput>,
  { outputRoot, read, appended = [], format }: InstalledSkillOptions
): Promise<InstalledSkills> {
  const onDisk = (path: string): string => pathOnDisk(path) ?? path;
  const sources = new Set(read.map(onDisk));
  const refused = new Set(appended.map(onDisk));
  const kept = new Set<string>();
  const changed: string[] = [];
  const folders: string[] = [];
  const keep = (output: FormatterOutput, content: string): void => {
    kept.add(resolve(outputRoot, output.path));
    outputs.set(output.path, { ...output, content });
  };

  for (const output of sources.size > 0 ? [...outputs.values()] : []) {
    if (basename(output.path).toLowerCase() !== 'skill.md') continue;
    const path = resolve(outputRoot, output.path);
    const found = pathOnDisk(path);
    if (found === undefined || !sources.has(found)) continue;
    folders.push(`${dirname(output.path)}/`);
    const existing = await readFile(path, 'utf-8');
    const planned = plainText(output.content);
    const isSame =
      plainText(existing) === planned ||
      plainText(await format({ ...output, content: existing }, output.content)) === planned;
    if (!isSame && refused.has(found)) {
      outputs.set(output.path, withoutMarker(output));
      continue;
    }
    keep(output, existing);
    if (!isSame) changed.push(output.path);
  }

  for (const output of folders.length > 0 ? [...outputs.values()] : []) {
    const path = resolve(outputRoot, output.path);
    if (kept.has(path) || basename(output.path).toLowerCase() === 'skill.md') continue;
    if (!folders.some((folder) => output.path.startsWith(folder))) continue;
    const existing = await readFile(path, 'utf-8').catch(() => undefined);
    if (existing === undefined) continue;
    // Some formatters put a line with the source above a reference file
    const isSame = withLf(output.content).endsWith(withLf(existing));
    keep(output, existing);
    if (!isSame) changed.push(output.path);
  }
  return { kept, changed };
}

/** What to say about kept files for which the project has another content, once per skill. */
export function describeInstalledSkills(changed: readonly string[]): string[] {
  const bySkill = new Map<string, string[]>();
  for (const path of changed) {
    const folder = /^(.*?skills\/[^/]+)\//.exec(path)?.[1] ?? dirname(path);
    bySkill.set(folder, [...(bySkill.get(folder) ?? []), path]);
  }
  return [...bySkill].map(
    ([folder, paths]) =>
      `Kept ${paths.join(', ')}: compile does not change the files of an installed skill. The ` +
      `project has other text for the skill "${basename(folder)}", and it is not in ${folder}. ` +
      'Targets which write the skill to another folder have it. To have it here too, move the ' +
      `folder ${folder} to .promptscript/skills/${basename(folder)} and compile again. When ` +
      'an earlier compile has written the folder, delete it instead.'
  );
}
