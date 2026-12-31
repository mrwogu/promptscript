import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type { FormatterOutput } from '@promptscript/compiler';
import { parseSkillMd } from '@promptscript/resolver';
import { isBelowLink } from './linked-skills.js';
import { stripMarkers, withLf } from './markers.js';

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
