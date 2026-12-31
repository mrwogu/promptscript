import { editGuard, isUneditedGeneratedFile } from '@promptscript/core';
import type { CliServices } from '../services.js';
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

/** Name the rules of an earlier migration whose text goes when its files are written again. */
export async function goneRules(
  sources: readonly string[],
  services: CliServices
): Promise<string[]> {
  if (!services.fs.existsSync(RULES_PATH)) return [];
  const earlier = sourcesIn(await services.fs.readFile(RULES_PATH, 'utf-8'));
  const gone = earlier.filter((source) => !sources.includes(source));
  if (gone.length === 0) return [];
  return [
    `An earlier migration also had the rules of ${gone.join(', ')}. They are not in this run, so ` +
      `their text is no longer in the files which it writes again.`,
  ];
}

/** Stops when the text of a rule would go whose own file is gone, so that no last copy is lost. */
export async function assertSourcesExist(
  writes: readonly { path: string }[],
  services: CliServices
): Promise<void> {
  if (!writes.some(({ path }) => path === RULES_PATH)) return;
  if (!services.fs.existsSync(RULES_PATH)) return;
  const earlier = sourcesIn(await services.fs.readFile(RULES_PATH, 'utf-8'));
  const missing = earlier.filter((source) => !services.fs.existsSync(source));
  if (missing.length === 0) return;
  throw new Error(
    `Nothing was written. These files of an earlier migration do not exist any more: ` +
      `${missing.join(', ')}. The text of their rules would go from ${MIGRATED_DIR}. ` +
      'Use --force or --backup when you do not need it.'
  );
}

/** Whether a migration has written the file. One which only a user has put there is not named. */
async function isMigrated(path: string, services: CliServices): Promise<boolean> {
  if (!services.fs.existsSync(path)) return false;
  return (await services.fs.readFile(path, 'utf-8')).includes(MARKER);
}

/** Name the files of an earlier migration for which the other tool has nothing any more. */
export async function staleNotes(
  toolName: string,
  written: readonly string[],
  entryPaths: readonly string[],
  services: CliServices
): Promise<string[]> {
  const stale: string[] = [];
  for (const path of [RULES_PATH, ...PARTS, ...BLOCK_NAMES.map(blockPath)]) {
    if (!written.includes(path) && (await isMigrated(path, services))) stale.push(path);
  }
  if (stale.length === 0) return [];
  const hasPart = written.includes(RULES_PATH) && stale.some((path) => PARTS.includes(path));
  const hasOther = stale.some((path) => !PARTS.includes(path));
  const places = [...(hasPart ? [RULES_PATH] : []), ...(hasOther ? entryPaths : [])];
  return [
    `These files of an earlier migration have no source in the ${toolName} project any more, and ` +
      `they stay as they are: ${stale.join(', ')}. When you do not need them, delete them and ` +
      `their @use line in ${places.join(', ')}.`,
  ];
}
