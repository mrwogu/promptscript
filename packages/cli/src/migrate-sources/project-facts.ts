import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type {
  BlockContent,
  CanonicalProgram,
  PromptScriptConfig,
  ProvenanceTrace,
} from '@promptscript/core';
import { parse } from '@promptscript/parser';
import { CONFIG_FILES } from '../config/loader.js';
import type { CliServices } from '../services.js';
import { createProjectResolver } from '../utils/project-resolver.js';
import { variablesIn } from './mcp-secrets.js';

export const MIGRATED_DIR = '.promptscript/migrated';
/** The blocks which get a file of their own */
export const BLOCK_NAMES = ['mcpServers', 'hooks'] as const;

type Shape = BlockContent['type'];

/** What the project has before a migration, read from all files which it resolves. */
export interface ProjectFacts {
  /** Why the project does not resolve. Then nothing below is known. */
  problem?: string;
  /** Names of the environment variables in use, in upper case */
  variables: ReadonlySet<string>;
  /** The body of each block, one for each entry which has the block */
  shapes: ReadonlyMap<string, readonly Shape[]>;
  /** The names in a block which the project itself defines, not an earlier migration */
  names: (blockName: string) => string[];
}

/** A new project, which has nothing yet. */
export const NO_FACTS: ProjectFacts = {
  variables: new Set(),
  shapes: new Map(),
  names: () => [],
};

/** The names in a block of a program. */
function namesIn(program: ResolvedEntry['ast'], blockName: string): string[] {
  const content = program.blocks.find(({ name }) => name === blockName)?.content;
  const isMap = content?.type === 'ObjectContent' || content?.type === 'MixedContent';
  return isMap ? Object.keys(content.properties) : [];
}

function isAt(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}.`) || path.startsWith(`${prefix}[`);
}

/** Whether a file of the project itself, and not only the output of a migration, has the entry. */
function isOwnEntry(trace: ProvenanceTrace | undefined, path: string, migrated: string): boolean {
  const traced = (trace?.entries ?? []).filter((entry) => isAt(entry.path, path));
  const files = traced.flatMap(({ source, history }) => [
    source.file,
    // The other steps name the import, not the place of the value
    ...history
      .filter(({ operation }) => ['declaration', 'extend', 'override'].includes(operation))
      .map((step) => step.source.file),
  ]);
  return files.length === 0 || files.some((file) => file !== migrated);
}

/** Each block of a migration has an own file, so an import of rules alone does not touch it. */
export function blockPath(name: string): string {
  const file = name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  return `${MIGRATED_DIR}/${file}.prs`;
}

/** The files which the importer writes for the rules */
const RULE_FILES = ['project', 'context', 'standards', 'restrictions', 'commands', 'guards'];

/**
 * The variables which the files read. The output of a migration does not count, or the next run
 * would give other names to the same servers. An own file beside it does.
 */
async function variablesOf(files: Iterable<string>, services: CliServices): Promise<Set<string>> {
  const written = [
    ...RULE_FILES.map((name) => `${MIGRATED_DIR}/${name}.prs`),
    ...BLOCK_NAMES.map(blockPath),
  ];
  const migrated = new Set(written.map((path) => resolve(services.cwd, path)));
  const names = new Set<string>();
  for (const file of files) {
    if (migrated.has(file)) continue;
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    for (const name of variablesIn(await services.fs.readFile(file, 'utf-8'))) names.add(name);
  }
  return names;
}

interface ResolvedEntry {
  ast: Pick<CanonicalProgram, 'blocks'>;
  files: string[];
  provenance: ProvenanceTrace;
}

/** The entries as a compile reads them. Throws when one does not resolve. */
async function resolvedEntries(
  entryPaths: readonly string[],
  config: PromptScriptConfig,
  services: CliServices
): Promise<ResolvedEntry[]> {
  const existing = entryPaths.map((path) => resolve(services.cwd, path)).filter(existsSync);
  if (existing.length === 0) return [];
  const resolver = await createProjectResolver(config, services.cwd, undefined, true);
  const entries: ResolvedEntry[] = [];
  for (const path of existing) {
    const resolved = await resolver.resolve(path);
    const { canonicalAst: ast, errors, provenance, sources, dependencies = [] } = resolved;
    if (!ast || errors.length > 0) throw new Error(errors[0]?.message ?? `${path} does not parse`);
    entries.push({ ast, provenance, files: [path, ...sources, ...dependencies] });
  }
  return entries;
}

function shapesOf(entries: readonly ResolvedEntry[]): Map<string, Shape[]> {
  const shapes = new Map<string, Shape[]>();
  for (const { name, content } of entries.flatMap(({ ast }) => ast.blocks)) {
    shapes.set(name, [...(shapes.get(name) ?? []), content.type]);
  }
  return shapes;
}

/** Read what a migration has to know about the project, from every file which it resolves. */
export async function readProjectFacts(
  entryPaths: readonly string[],
  config: PromptScriptConfig,
  services: CliServices
): Promise<ProjectFacts> {
  let entries: ResolvedEntry[];
  try {
    entries = await resolvedEntries(entryPaths, config, services);
  } catch (error) {
    return { ...NO_FACTS, problem: error instanceof Error ? error.message : String(error) };
  }
  const files = new Set(entries.flatMap((entry) => entry.files));
  for (const path of CONFIG_FILES) files.add(resolve(services.cwd, path));
  return {
    variables: await variablesOf(files, services),
    shapes: shapesOf(entries),
    names: (blockName) => {
      const migrated = resolve(services.cwd, blockPath(blockName));
      return entries.flatMap(({ ast, provenance }) =>
        namesIn(ast, blockName).filter((name) =>
          isOwnEntry(provenance, `${blockName}.${name}`, migrated)
        )
      );
    },
  };
}

/** Whether a merge keeps both bodies. Else the one of the project replaces the imported one. */
function isJoined(own: Shape, imported: Shape): boolean {
  if (own === imported) return true;
  const isMixed = own === 'MixedContent' || imported === 'MixedContent';
  return isMixed && own !== 'ArrayContent' && imported !== 'ArrayContent';
}

/** Blocks for text, from the most to the least fitting one */
const TEXT_BLOCKS = ['context', 'knowledge', 'identity'];

/**
 * Other blocks for the text which the project would replace, because it has the block in another
 * shape, such as `@context` with fields.
 */
export function blocksForText(
  imported: readonly string[],
  { shapes }: ProjectFacts
): Record<string, string> {
  const hasPlace = (name: string, shape: Shape): boolean =>
    (shapes.get(name) ?? []).every((own) => isJoined(own, shape));
  const lost = imported
    .flatMap((content) => parse(content, { filename: 'migrated.prs' }).ast?.blocks ?? [])
    .filter(({ name, content }) => !hasPlace(name, content.type))
    .map(({ name }) => name);
  const free = TEXT_BLOCKS.find((name) => hasPlace(name, 'TextContent'));
  if (lost.includes('guards') || (lost.length > 0 && free === undefined)) {
    throw new Error(
      `Nothing was written. The project has @${lost[0]} in a shape which cannot take the imported ` +
        `text. Write it as ${lost.includes('guards') ? 'named entries' : 'a text'}, then run prs migrate again.`
    );
  }
  return Object.fromEntries(lost.map((name) => [name, free!]));
}

function textLines(value: unknown): string[] {
  if (typeof value === 'string') return value.split('\n').map((line) => line.trim());
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => (key === 'loc' ? [] : textLines(item)));
}

/** The numbers of the lines with these texts in a source. */
function lineNumbers(source: string, first: number, texts: readonly string[]): number[] {
  const lines = source.split('\n').map((line) => line.trim());
  return texts.map((text) => {
    const whole = lines.indexOf(text, first - 1);
    const place =
      whole < 0 ? lines.findIndex((line, i) => i >= first && line.includes(text)) : whole;
    return place < 0 ? first : place + 1;
  });
}

/**
 * Lines of the migrated rules which an entry does not have after the migration. A merge drops a
 * text which is a part of another one, also when the longer one says something else. Only their
 * numbers are named, because the text can be a secret.
 */
export async function lostLines(
  files: readonly { path: string; content: string }[],
  entryPaths: readonly string[],
  config: PromptScriptConfig,
  services: CliServices
): Promise<string[]> {
  const entries = await resolvedEntries(entryPaths, config, services);
  return entries.flatMap(({ ast }, index) => {
    const known = new Set(ast.blocks.flatMap(({ content }) => textLines(content)));
    return files.flatMap(({ path, content }) => {
      const blocks = parse(content, { filename: path }).ast?.blocks ?? [];
      const lost = blocks.flatMap((block) => {
        const texts = textLines(block.content).filter((line) => line !== '' && !known.has(line));
        return lineNumbers(content, block.loc.line, texts);
      });
      if (lost.length === 0) return [];
      return [
        `These lines of ${path} do not reach the output of ${entryPaths[index]}: ` +
          `${[...new Set(lost)].join(', ')}. Look for an @override of their block, or for a text which has ` +
          'the same words and more. Write them there yourself.',
      ];
    });
  });
}
