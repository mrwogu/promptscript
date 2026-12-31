import { dirname, relative } from 'node:path';
import { fixSyntaxVersion } from '../commands/validate.js';
import { neededSyntax, raisedSyntax } from '../utils/needed-syntax.js';
import { readImports, type UseImport } from '../utils/use-imports.js';
import type { PlannedWrite } from '../utils/write-plan.js';
import { withBlocks, type ForeignBlock } from './foreign-blocks.js';
import { markedMigration, withSources } from './earlier-migration.js';
import { BLOCK_NAMES, blockPath, MIGRATED_DIR } from './project-facts.js';

/** A program which starts with its `@meta`. */
function withMeta(body: string, id: string, syntax: string): string {
  return `@meta {\n  id: ${JSON.stringify(id)}\n  syntax: ${JSON.stringify(syntax)}\n}\n\n${body}`;
}

/** A file for each block of the other tool. */
export function blockFiles(
  blocks: readonly ForeignBlock[],
  id: string,
  syntax: string | undefined
): PlannedWrite[] {
  return blocks.map((block) => {
    const body = withBlocks('', [block]).trimStart();
    const needed = raisedSyntax(syntax, neededSyntax([body]));
    return { path: blockPath(block.name), content: withMeta(body, id, needed) };
  });
}

/** An entry with nothing but the imports of the migrated files. */
export function newEntry(id: string, syntax: string, usePaths: readonly string[]): string {
  return markedMigration(withMeta(usePaths.map((path) => `@use ${path}\n`).join(''), id, syntax));
}

/** The entry of a project which a migration makes, and the file with its imported rules */
const NEW_ENTRY = '.promptscript/project.prs';
const RULES_ENTRY = 'project.prs';

/**
 * The files of a project which a migration makes. The rules and blocks are in a folder of their
 * own, where a second migration finds them, and the entry imports them.
 *
 * @param program - The files of the program: the imported ones, or only an entry without sources
 * @param syntax - The version which that entry has. The new one is higher when a file needs it
 * @param atLeast - The version which the copied files need, for example for their lists of targets
 */
export function migratedProject(
  program: ReadonlyMap<string, string>,
  sources: readonly string[],
  blocks: readonly ForeignBlock[],
  { id, syntax, atLeast }: { id: string; syntax: string; atLeast: string }
): PlannedWrite[] {
  const rules = sources.length > 0 ? [...program] : [];
  const files = [
    ...rules.map(([name, content]) => ({
      path: `${MIGRATED_DIR}/${name}`,
      content: name === RULES_ENTRY ? withSources(content, sources) : content,
    })),
    ...blockFiles(blocks, id, syntax),
  ].map(({ path, content }) => ({ path, content: markedMigration(content) }));
  const uses = files
    .map(({ path }) => path)
    .filter(
      (path) =>
        path === `${MIGRATED_DIR}/${RULES_ENTRY}` ||
        BLOCK_NAMES.some((name) => blockPath(name) === path)
    )
    .map((path) => toUsePath(NEW_ENTRY, path));
  // The validator reads the version of the entry, also for the text in the other files
  const ofFiles = neededSyntax(files.map(({ content }) => content));
  const needed = raisedSyntax(raisedSyntax(syntax, atLeast), ofFiles);
  if (rules.length > 0) {
    return [...files, { path: NEW_ENTRY, content: newEntry(id, needed, uses) }];
  }
  const own = program.get(RULES_ENTRY)!;
  const raised = fixSyntaxVersion(own, syntax, needed) ?? own;
  const content = markedMigration(withImports(raised, NEW_ENTRY, uses));
  return [...files, { path: NEW_ENTRY, content }];
}

export function toUsePath(entryPath: string, targetPath: string): string {
  const withoutExtension = targetPath.replace(/\.prs$/, '');
  const path = relative(dirname(entryPath), withoutExtension).replace(/\\/g, '/');
  return path.startsWith('./') || path.startsWith('../') ? path : `./${path}`;
}

function topLevelUses(content: string, path: string): UseImport[] {
  return readImports(content, path).uses.filter(({ topLevel }) => topLevel);
}

/** The entry with the imports which it does not have yet. */
export function withImports(content: string, path: string, usePaths: readonly string[]): string {
  const known = new Set(topLevelUses(content, path).map((use) => use.path));
  const lines = usePaths.filter((use) => !known.has(use)).map((use) => `@use ${use}`);
  return lines.length > 0 ? `${content.trimEnd()}\n\n${lines.join('\n')}\n` : content;
}

/** The entry without the imports of files which are gone. */
export function withoutImports(content: string, path: string, usePaths: readonly string[]): string {
  return topLevelUses(content, path)
    .filter((use) => usePaths.includes(use.path))
    .reduceRight(
      (text, { start, end }) => text.slice(0, start) + text.slice(end).replace(/^[ \t]*\r?\n/, ''),
      content
    );
}
