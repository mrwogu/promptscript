import { dirname, relative } from 'node:path';
import { readDeclaredSyntax } from '../utils/declared-syntax.js';
import { neededSyntax, raisedSyntax } from '../utils/needed-syntax.js';
import { readImports, type UseImport } from '../utils/use-imports.js';
import type { CliServices } from '../services.js';
import type { PlannedWrite } from '../utils/write-plan.js';
import { withBlocks, type ForeignBlock } from './foreign-blocks.js';
import { markedMigration, withSources } from './earlier-migration.js';
import { blockPath, MIGRATED_DIR } from './project-facts.js';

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
  return withMeta(usePaths.map((path) => `@use ${path}\n`).join(''), id, syntax);
}

/** The entry of a project which a migration makes, and the file with its imported rules */
const NEW_ENTRY = '.promptscript/project.prs';
const RULES_ENTRY = 'project.prs';

/**
 * The files of a project which a migration makes. The rules and blocks are in a folder of their
 * own, where a second migration finds them, and the entry imports them.
 *
 * @param program - The files of the program: the imported ones, or only an entry without sources
 */
export async function migratedProject(
  program: ReadonlyMap<string, string>,
  sources: readonly string[],
  blocks: readonly ForeignBlock[],
  { id, syntax }: { id: string; syntax: string },
  services: CliServices
): Promise<PlannedWrite[]> {
  const rules = sources.length > 0 ? [...program] : [];
  const ownBlocks = blockFiles(blocks, id, syntax);
  const files = [
    ...rules.map(([name, content]) => ({
      path: `${MIGRATED_DIR}/${name}`,
      content: name === RULES_ENTRY ? withSources(content, sources) : content,
    })),
    ...ownBlocks,
  ];
  const uses = [
    ...(rules.length > 0 ? [`${MIGRATED_DIR}/${RULES_ENTRY}`] : []),
    ...ownBlocks.map(({ path }) => path),
  ].map((path) => toUsePath(NEW_ENTRY, path));
  // The validator reads the version of the entry, also for the text in the other files
  const needed = raisedSyntax(
    await earlierSyntax(syntax, services),
    neededSyntax(files.map(({ content }) => content))
  );
  const entry =
    rules.length > 0
      ? newEntry(id, needed, uses)
      : withImports(program.get(RULES_ENTRY)!, NEW_ENTRY, uses);
  return markedFiles([...files, { path: NEW_ENTRY, content: entry }], services);
}

/** The version for a new entry. The files which an old one imports can need its version. */
async function earlierSyntax(syntax: string, services: CliServices): Promise<string> {
  if (!services.fs.existsSync(NEW_ENTRY)) return syntax;
  const before = await services.fs.readFile(NEW_ENTRY, 'utf-8');
  return raisedSyntax(readDeclaredSyntax(before, NEW_ENTRY)?.syntax, syntax);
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

/** The new text of a file with the imports which only the old one has. An import is never lost. */
export function withEarlierUses(content: string, before: string, path: string): string {
  const usesOf = (text: string): string[] =>
    topLevelUses(text, path).map(({ start, end }) => text.slice(start, end).trim());
  const known = new Set(usesOf(content));
  const lines = usesOf(before).filter((line) => !known.has(line));
  return lines.length > 0 ? `${content.trimEnd()}\n\n${lines.join('\n')}\n` : content;
}

/** The files as a migration writes them, each with its marker and the imports which it had. */
export async function markedFiles(
  files: readonly PlannedWrite[],
  services: CliServices
): Promise<PlannedWrite[]> {
  return Promise.all(
    files.map(async ({ path, content }) => {
      if (!services.fs.existsSync(path)) return { path, content: markedMigration(content) };
      const before = await services.fs.readFile(path, 'utf-8');
      return { path, content: markedMigration(withEarlierUses(content, before, path)), before };
    })
  );
}
