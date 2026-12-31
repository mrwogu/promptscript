import { dirname } from 'node:path';
import { editGuard, isUneditedGeneratedFile } from '@promptscript/core';
import type { CliServices } from '../services.js';
import { MIGRATED_DIR, RULES_DIR } from './project-facts.js';

const RULES_PATH = `${MIGRATED_DIR}/project.prs`;
const MARKER = '# promptscript-generated: migration';
/** The guard without its hash, which says that the file has one */
const GUARD = editGuard('').slice(0, -8);
const SOURCES = '# sources: ';

/** The rules of a migration, with the files they came from, so that a later run can compare them. */
export function withSources(content: string, sources: readonly string[]): string {
  return `${SOURCES}${JSON.stringify(sources)}\n${content}`;
}

function sourcesIn(content: string): string[] | undefined {
  const line = content.split(/\r?\n/, 3).find((text) => text.startsWith(SOURCES));
  if (line === undefined) return undefined;
  try {
    const sources: unknown = JSON.parse(line.slice(SOURCES.length));
    return Array.isArray(sources) ? sources.map(String) : undefined;
  } catch {
    return undefined;
  }
}

/** The text of a migration with its marker, which also tells whether a user has edited it. */
export function markedMigration(content: string): string {
  return `${MARKER}\n${editGuard(content)}\n${content}`;
}

/** The files with rules, where the entry names the sources of all of them. */
export function markedRules(
  files: ReadonlyMap<string, string>,
  sources: readonly string[]
): Map<string, string> {
  return new Map(
    [...files].map(([name, content]) => [
      name,
      markedMigration(name === 'project.prs' ? withSources(content, sources) : content),
    ])
  );
}

function hasMarker(content: string): boolean {
  return content.split(/\r?\n/, 1)[0] === MARKER;
}

function isEdited(content: string): boolean {
  const [marker, guard] = content.split(/\r?\n/, 2);
  return (
    marker === MARKER && guard?.startsWith(GUARD) === true && !isUneditedGeneratedFile(content)
  );
}

/** Those of the files which a migration wrote and a user has edited since. */
export async function editedFiles(
  paths: readonly string[],
  services: CliServices
): Promise<string[]> {
  const edited: string[] = [];
  for (const path of paths) {
    if (!services.fs.existsSync(path)) continue;
    if (isEdited(await services.fs.readFile(path, 'utf-8'))) edited.push(path);
  }
  return edited;
}

/** The files with rules which the migration that made this project has written. */
export interface FirstMigration {
  files: string[];
  edited: string[];
  sources: string[];
}

/** What is left of the migration that made the project, when its entry still has the marker. */
export async function firstMigration(
  entryPaths: readonly string[],
  services: CliServices
): Promise<FirstMigration | undefined> {
  const [entry] = entryPaths;
  if (entryPaths.length !== 1 || entry !== `${RULES_DIR}/project.prs`) return undefined;
  if (!services.fs.existsSync(entry)) return undefined;
  const text = await services.fs.readFile(entry, 'utf-8');
  const sources = sourcesIn(text);
  if (!hasMarker(text) || sources === undefined) return undefined;
  const files: string[] = [];
  for (const file of await services.fs.readdir(dirname(entry), { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith('.prs')) continue;
    const path = `${RULES_DIR}/${file.name}`;
    if (hasMarker(await services.fs.readFile(path, 'utf-8'))) files.push(path);
  }
  return { files, sources, edited: await editedFiles(files, services) };
}

/** Say which files keep old rules, because a user has edited one of them. */
export function keptMigrationNotes(
  { files, edited, sources }: FirstMigration,
  now: readonly string[]
): string[] {
  const twice = sources.filter((source) => now.includes(source));
  if (twice.length === 0) return [];
  const reason =
    edited.length > 0
      ? `${edited.join(', ')} was edited since an earlier migration`
      : 'this run has only some of the rule files';
  return [
    `These files of an earlier migration stay as they are, because ${reason}: ${files.join(', ')}. ` +
      `The rules of ${twice.join(', ')} are now also in ${MIGRATED_DIR}, so an old version of a ` +
      'rule can still be active. Compare them and delete the old text.',
  ];
}

/** Say which files of an earlier migration nobody uses any more. */
export function unusedFileNotes({ files }: FirstMigration, written: readonly string[]): string[] {
  const unused = files.filter((file) => !written.includes(file));
  if (unused.length === 0) return [];
  return [
    `These files of an earlier migration are not used any more: ${unused.join(', ')}. ` +
      'Delete them if nothing else of your project has them.',
  ];
}

/** Name the rules of an earlier migration which are not in this one. */
export async function goneRules(
  sources: readonly string[],
  services: CliServices,
  rulesPath = RULES_PATH
): Promise<string[]> {
  if (!services.fs.existsSync(rulesPath)) return [];
  const folder = dirname(rulesPath);
  const earlier = sourcesIn(await services.fs.readFile(rulesPath, 'utf-8'));
  if (earlier === undefined) {
    if (sources.length === 0) return [];
    return [
      `${rulesPath} of an earlier migration does not say which rule files it has, and this run ` +
        'writes it again. Compare it with the old one, a rule can be missing.',
    ];
  }
  const gone = earlier.filter((source) => !sources.includes(source));
  if (gone.length === 0) return [];
  const names = gone.join(', ');
  return [
    sources.length === 0
      ? `The rules of ${names} from an earlier migration stay in ${folder}, although this ` +
        'run did not find these files. Delete them there if you do not want them.'
      : `The rules of ${names} are no longer in ${folder}: an earlier migration had them, ` +
        'and they are not in this run. Run prs migrate again with these files to keep them.',
  ];
}
