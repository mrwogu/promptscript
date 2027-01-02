import { dirname, posix, relative } from 'node:path';
import { fixSyntaxVersion } from '../commands/validate.js';
import { readDeclaredSyntax } from '../utils/declared-syntax.js';
import { isBelowLink } from '../utils/linked-skills.js';
import { neededSyntax, raisedSyntax } from '../utils/needed-syntax.js';
import { readImports, type UseImport } from '../utils/use-imports.js';
import type { CliServices } from '../services.js';
import { ConsoleOutput } from '../output/console.js';
import {
  assertSafeWritePath,
  readCurrent,
  type PlannedFile,
  type PlannedWrite,
} from '../utils/write-plan.js';
import { withBlocks, type ForeignBlock } from './foreign-blocks.js';
import { isOwnFile, listFiles } from './foreign-project.js';
import { blockPath, MIGRATED_DIR } from './project-facts.js';

/** The text of a migration with the comment that tells where it is from. */
export function markedMigration(content: string): string {
  return `# promptscript-generated: migration\n${content}`;
}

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
    return { path: blockPath(block.name), content: markedMigration(withMeta(body, id, needed)) };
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
 * own, and the entry imports them.
 *
 * @param program - The files of the program: the imported ones, or only an entry without rules
 * @param syntax - The version which that entry has. The new one is higher when a file needs it
 * @param atLeast - The version which the copied files need, for example for their lists of targets
 */
export async function migratedProject(
  program: ReadonlyMap<string, string>,
  hasRules: boolean,
  blocks: readonly ForeignBlock[],
  { id, syntax, atLeast }: { id: string; syntax: string; atLeast: string },
  services: CliServices
): Promise<PlannedWrite[]> {
  const rules = hasRules ? [...program] : [];
  const ownBlocks = blockFiles(blocks, id, syntax);
  const files = [
    ...rules.map(([name, content]) => ({
      path: `${MIGRATED_DIR}/${name}`,
      content: markedMigration(content),
    })),
    ...ownBlocks,
  ];
  const uses = [
    ...(hasRules ? [`${MIGRATED_DIR}/${RULES_ENTRY}`] : []),
    ...ownBlocks.map(({ path }) => path),
  ].map((path) => toUsePath(NEW_ENTRY, path));
  // The validator reads the version of the entry, also for the text in the other files
  const needed = raisedSyntax(
    await earlierSyntax(atLeast, services),
    neededSyntax(files.map(({ content }) => content))
  );
  const own = program.get(RULES_ENTRY)!;
  const entry = hasRules
    ? newEntry(id, needed, uses)
    : withImports(fixSyntaxVersion(own, syntax, needed) ?? own, NEW_ENTRY, uses);
  return [...files, { path: NEW_ENTRY, content: entry }];
}

/** The version for a new entry. The files which an old one imports can need its version. */
async function earlierSyntax(syntax: string, services: CliServices): Promise<string> {
  if (!services.fs.existsSync(NEW_ENTRY)) return syntax;
  const before = await services.fs.readFile(NEW_ENTRY, 'utf-8');
  return raisedSyntax(readDeclaredSyntax(before, NEW_ENTRY)?.syntax, syntax);
}

export function toUsePath(entryPath: string, targetPath: string): string {
  const withoutExtension = targetPath.replace(/\.prs$/, '');
  const path = relative(dirname(entryPath), withoutExtension).replaceAll('\\', '/');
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

/** The new text of a program with the imports which only the old one has. */
function withEarlierUses(content: string, before: string, path: string): string {
  const usesOf = (text: string, topLevel: boolean): string[] =>
    readImports(text, path)
      .uses.filter((use) => use.topLevel === topLevel)
      .map(({ start, end }) => text.slice(start, end).trim());
  // A checkout on Windows can have other line ends
  const old = before.replaceAll('\r\n', '\n');
  const missing = (topLevel: boolean): string[] => {
    const known = new Set(usesOf(content, topLevel));
    return usesOf(old, topLevel).filter((line) => !known.has(line));
  };
  const inside = missing(false);
  if (inside.length > 0) {
    ConsoleOutput.warn(
      `The new text of ${path} does not have these imports, which are inside a block of the old ` +
        `one: ${inside.join(', ')}. Write them there again.`
    );
  }
  const lines = missing(true);
  return lines.length > 0 ? `${content.trimEnd()}\n\n${lines.join('\n')}\n` : content;
}

/**
 * The writes on top of what is there now: a program keeps the imports which it has, and the plan
 * notices when somebody changes a file before it is written.
 */
export async function onCurrentFiles(
  writes: readonly PlannedFile[],
  services: CliServices
): Promise<PlannedFile[]> {
  const planned: PlannedFile[] = [];
  for (const write of writes) {
    await assertSafeWritePath(write.path, services);
    const before = write.before ?? (await readCurrent(write, services)) ?? null;
    const { path, content } = write;
    const isProgram =
      path.endsWith('.prs') && typeof before === 'string' && typeof content === 'string';
    planned.push({
      ...write,
      before,
      content: isProgram ? withEarlierUses(content, before, path) : content,
    });
  }
  return planned;
}

async function migratedFiles(services: CliServices): Promise<string[]> {
  return services.fs.existsSync(MIGRATED_DIR)
    ? (await listFiles(MIGRATED_DIR, services)).files
    : [];
}

/** The programs which a file imports, and whether these are surely all. */
async function importsOf(
  from: string,
  services: CliServices
): Promise<{ files: string[]; isSure: boolean }> {
  const files: string[] = [];
  try {
    if (isBelowLink(services.cwd, from) || !(await isOwnFile(from, services))) {
      return { files, isSure: false };
    }
    const { valid, uses, inherit } = readImports(await services.fs.readFile(from, 'utf-8'), from);
    let isSure = valid;
    for (const { path } of inherit ? [...uses, inherit] : uses) {
      if (path.endsWith('.md')) continue;
      const file = posix.join(posix.dirname(from), `${path.replace(/\.prs$/, '')}.prs`);
      // A registry can have anything, and nothing outside of the project is read
      if (/^\.\.?\//.test(path) && !file.startsWith('../')) files.push(file);
      else isSure = false;
    }
    return { files, isSure };
  } catch {
    return { files, isSure: false };
  }
}

/** Say what an earlier migration wrote, when there is nothing new. Most of it is still in use. */
export async function earlierNotes(
  entryPaths: () => Promise<readonly string[]>,
  services: CliServices
): Promise<string[]> {
  const files = await migratedFiles(services);
  if (files.length === 0) return [];
  const reached = new Set((await entryPaths()).map((path) => posix.normalize(path)));
  let isSure = true;
  for (const from of reached) {
    const imports = await importsOf(from, services);
    isSure &&= imports.isSure;
    for (const file of imports.files) reached.add(file);
  }
  // Some file systems find a file also by a name with other capitals
  const names = new Set([...reached].map((path) => path.toLowerCase()));
  const used = files.filter((file) => names.has(file.toLowerCase()));
  const unused = files.filter((file) => !names.has(file.toLowerCase()));
  const advice = isSure
    ? `and no entry file uses them: ${unused.join(', ')}. Delete them when you do not need them.`
    : `and no import that could be followed uses them: ${unused.join(', ')}. Some imports could ` +
      'not be followed, for example one from a registry. Search your .prs files for these names ' +
      'before you delete a file.';
  return [
    ...(used.length > 0
      ? [`An earlier migration wrote these files, and your project uses them: ${used.join(', ')}.`]
      : []),
    ...(unused.length > 0 ? [`An earlier migration wrote these files, ${advice}`] : []),
  ];
}

/** Name the files in the folder of a migration which this run did not write. */
export async function staleNotes(
  writes: readonly { path: string }[],
  services: CliServices
): Promise<string[]> {
  const written = new Set(writes.map(({ path }) => path));
  const stale = (await migratedFiles(services)).filter((file) => !written.has(file));
  if (stale.length === 0) return [];
  return [
    `This run did not write these files, so they stay as they are: ${stale.join(', ')}. ` +
      'Delete them and their @use line when you do not need them.',
  ];
}
