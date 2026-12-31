import { editGuard, isUneditedGeneratedFile } from '@promptscript/core';
import type { CliServices } from '../services.js';
import { readImports } from '../utils/use-imports.js';
import { BLOCK_NAMES, blockPath, MIGRATED_DIR } from './project-facts.js';

const RULES_PATH = `${MIGRATED_DIR}/project.prs`;
/** The files which the importer makes beside the entry of the rules */
const PARTS = ['context', 'standards', 'restrictions', 'commands', 'guards'].map(
  (name) => `${MIGRATED_DIR}/${name}.prs`
);
const MARKER = '# promptscript-generated: migration';
/** The marker with the line that tells an edit */
const HEADER = /^\uFEFF?# promptscript-generated: migration\r?\n[^\n]*\n/;
const SOURCES = '# sources: ';

/** The rules of a migration, with the files they came from, so that a later run can compare them. */
export function withSources(content: string, sources: readonly string[]): string {
  return `${SOURCES}${JSON.stringify(sources)}\n${content}`;
}

function sourcesIn(content: string): string[] {
  const line = content.split(/\r?\n/, 3).find((text) => text.startsWith(SOURCES));
  try {
    const sources: unknown = JSON.parse(line?.slice(SOURCES.length) ?? '[]');
    return Array.isArray(sources) ? sources.map(String) : [];
  } catch {
    return [];
  }
}

/** The text of a migration with its marker, which also tells whether a user has edited it. */
export function markedMigration(content: string): string {
  return `${MARKER}\n${editGuard(content)}\n${content}`;
}

/** Whether a file is what a migration has written, with nothing changed since. */
export function isUnedited(content: string): boolean {
  return HEADER.test(content) && isUneditedGeneratedFile(content);
}

/** The new text of a file, marked again when nobody but a migration has changed it. */
export function markedAgain(before: string, after: string): string {
  return isUnedited(before) ? markedMigration(after.replace(HEADER, '')) : after;
}

/** For the files which an import writes. A marker alone does not say that one is not edited. */
export function ownImports(
  files: readonly { path: string }[]
): (path: string, content: string) => boolean | undefined {
  const paths = new Set(files.map(({ path }) => path));
  return (path, content) => (paths.has(path) ? isUnedited(content) : undefined);
}

/** The files with rules and blocks which an earlier migration has left. */
export async function earlierFiles(services: CliServices): Promise<string[]> {
  if (!services.fs.existsSync(MIGRATED_DIR)) return [];
  const blocks = BLOCK_NAMES.map(blockPath);
  const marked: string[] = [];
  const imported = new Set<string>();
  const entries = await services.fs.readdir(MIGRATED_DIR, { withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.prs'))
    .map(({ name }) => `${MIGRATED_DIR}/${name}`);
  for (const path of paths) {
    const content = await services.fs.readFile(path, 'utf-8');
    if (content.includes(MARKER)) marked.push(path);
    if (path !== RULES_PATH) continue;
    for (const use of readImports(content, path).uses) {
      imported.add(`${MIGRATED_DIR}/${use.path.replace(/^\.\//, '')}.prs`);
    }
  }
  // Without its marker a file is known by its name. A file which the user has added is not ours.
  const named = new Set([
    ...marked,
    ...blocks,
    RULES_PATH,
    ...PARTS.filter((path) => imported.has(path)),
  ]);
  return paths.filter((path) => named.has(path));
}

/** Name the rules of an earlier migration which are not in this one. */
export async function goneRules(
  sources: readonly string[],
  services: CliServices
): Promise<string[]> {
  if (!services.fs.existsSync(RULES_PATH)) return [];
  const earlier = sourcesIn(await services.fs.readFile(RULES_PATH, 'utf-8'));
  const gone = earlier.filter((source) => !sources.includes(source));
  if (gone.length === 0) return [];
  return [
    `The rules of ${gone.join(', ')} are no longer in ${MIGRATED_DIR}: an earlier migration had ` +
      'them, and they are not in this run. Run prs migrate again with these files to keep them.',
  ];
}

/** Say what is left of an earlier migration when the project of the other tool is empty. */
export async function leftNotes(toolName: string, services: CliServices): Promise<string[]> {
  const files = await earlierFiles(services);
  if (files.length === 0) return [];
  return [
    `The ${toolName} project has nothing to import any more. These files of an earlier migration ` +
      `stay: ${files.join(', ')}. Delete them and their @use lines if you do not want them.`,
  ];
}
