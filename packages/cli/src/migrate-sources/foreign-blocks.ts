import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Program, PromptScriptConfig, ProvenanceTrace } from '@promptscript/core';
import { parse } from '@promptscript/parser';
import type { CliServices } from '../services.js';
import { createProjectResolver } from '../utils/project-resolver.js';
import type { PlannedFile } from '../utils/write-plan.js';

export const MIGRATED_DIR = '.promptscript/migrated';

export interface ForeignEntry {
  /** The lines of the entry in its block */
  lines: string[];
  /** A file which the entry needs, such as the script of a hook */
  file?: PlannedFile;
}

/** A block with named entries, such as `@mcpServers`. */
export interface ForeignBlock {
  name: 'mcpServers';
  /** What one entry is, as shown to the user */
  label: string;
  entries: Record<string, ForeignEntry>;
}

/** Each block has an own file, so an import of rules alone does not touch it. */
export function blockPath(name: ForeignBlock['name']): string {
  const file = name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  return `${MIGRATED_DIR}/${file}.prs`;
}

/** The program with the blocks at its end. */
export function withBlocks(program: string, blocks: readonly ForeignBlock[]): string {
  const texts = blocks.map(({ name, entries }) =>
    [`@${name} {`, ...Object.values(entries).flatMap(({ lines }) => lines), '}'].join('\n')
  );
  return texts.length === 0 ? program : [program.trimEnd(), ...texts].join('\n\n') + '\n';
}

export function filesOfBlocks(blocks: readonly ForeignBlock[]): PlannedFile[] {
  return blocks.flatMap(({ entries }) =>
    Object.values(entries).flatMap(({ file }) => (file ? [file] : []))
  );
}

/** The names in a block of a program. */
function namesIn(program: Program, blockName: string): string[] {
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

/** The names which the entries define for themselves. Throws when an entry does not resolve. */
async function ownNames(
  blockName: ForeignBlock['name'],
  entryPaths: readonly string[],
  config: PromptScriptConfig,
  services: CliServices
): Promise<Set<string>> {
  const migrated = resolve(services.cwd, blockPath(blockName));
  const names = new Set<string>();
  const existing = entryPaths.map((path) => resolve(services.cwd, path)).filter(existsSync);
  if (existing.length === 0) return names;
  const resolver = await createProjectResolver(config, services.cwd, undefined, true);
  for (const path of existing) {
    const { ast, errors, provenance } = await resolver.resolve(path);
    if (!ast || errors.length > 0) throw new Error(errors[0]?.message ?? `${path} does not parse`);
    for (const name of namesIn(ast, blockName)) {
      if (isOwnEntry(provenance, `${blockName}.${name}`, migrated)) names.add(name);
    }
  }
  return names;
}

/**
 * The blocks without the entries which the project already has. Two entries with one name are
 * merged by a compile, and then the new address of a server gets the old credentials.
 */
export async function withoutOwnEntries(
  blocks: readonly ForeignBlock[],
  entryPaths: readonly string[],
  config: PromptScriptConfig,
  services: CliServices,
  warnings: string[]
): Promise<ForeignBlock[]> {
  const kept: ForeignBlock[] = [];
  for (const block of blocks) {
    const names = Object.keys(block.entries);
    let own: Set<string>;
    try {
      own = await ownNames(block.name, entryPaths, config, services);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      warnings.push(
        `These entries were left out: ${block.label} ${names.join(', ')}. The project does not ` +
          `resolve, so it is not known which names it has: ${reason}. Run prs validate, then run ` +
          'prs migrate again.'
      );
      continue;
    }
    const taken = names.filter((name) => own.has(name));
    if (taken.length > 0) {
      warnings.push(
        `These entries were left out, because the project already has one with the same name: ` +
          `${block.label} ${taken.join(', ')}. The existing one stays as it is.`
      );
    }
    const entries = Object.entries(block.entries).filter(([name]) => !own.has(name));
    if (entries.length > 0) kept.push({ ...block, entries: Object.fromEntries(entries) });
  }
  return kept;
}

/** Names the entries of an earlier migration which the new one replaces or leaves behind. */
export async function goneEntries(
  toolName: string,
  block: ForeignBlock,
  services: CliServices
): Promise<string[]> {
  const path = blockPath(block.name);
  if (!services.fs.existsSync(path)) return [];
  const { ast } = parse(await services.fs.readFile(path, 'utf-8'), { filename: path });
  const gone = ast ? namesIn(ast, block.name).filter((name) => !(name in block.entries)) : [];
  if (gone.length === 0) return [];
  return [
    `${block.label} ${gone.join(', ')} of an earlier migration is removed from ${path}, because ` +
      `the ${toolName} project no longer has it or it was left out.`,
  ];
}
