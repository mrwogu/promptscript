import { parse } from '@promptscript/parser';
import type { CliServices } from '../services.js';
import type { PlannedFile } from '../utils/write-plan.js';
import type { ForeignProject } from './foreign-project.js';
import { blockPath, namesIn, type ProjectFacts } from './project-facts.js';

export interface ForeignEntry {
  /** The lines of the entry in its block */
  lines: string[];
  /** A file which the entry needs, such as the script of a hook */
  file?: PlannedFile;
}

/** A block with named entries, such as `@mcpServers`. */
export interface ForeignBlock {
  name: 'mcpServers' | 'hooks';
  /** What one entry is, as shown to the user */
  label: string;
  entries: Record<string, ForeignEntry>;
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

/**
 * The blocks without the entries which the project already has. Two entries with one name are
 * merged by a compile, and then the new address of a server gets the old credentials.
 */
export function withoutOwnEntries(
  blocks: readonly ForeignBlock[],
  facts: ProjectFacts,
  warnings: string[]
): ForeignBlock[] {
  return blocks.flatMap((block) => {
    const names = Object.keys(block.entries);
    if (facts.problem !== undefined) {
      warnings.push(
        `These entries were left out: ${block.label} ${names.join(', ')}. The project does not ` +
          `resolve, so it is not known which names it has: ${facts.problem}. Run prs validate, ` +
          'then run prs migrate again.'
      );
      return [];
    }
    const own = new Set(facts.names(block.name));
    const taken = names.filter((name) => own.has(name));
    if (taken.length > 0) {
      warnings.push(
        `These entries were left out, because the project already has one with the same name: ` +
          `${block.label} ${taken.join(', ')}. The existing one stays as it is.`
      );
    }
    const entries = Object.entries(block.entries).filter(([name]) => !own.has(name));
    return entries.length > 0 ? [{ ...block, entries: Object.fromEntries(entries) }] : [];
  });
}

/** Names the entries of an earlier migration which the new one replaces or leaves behind. */
export async function goneEntries(
  toolName: string,
  block: Pick<ForeignBlock, 'name' | 'label' | 'entries'>,
  services: CliServices,
  path = blockPath(block.name)
): Promise<string[]> {
  if (!services.fs.existsSync(path)) return [];
  const { ast } = parse(await services.fs.readFile(path, 'utf-8'), { filename: path });
  const gone = ast ? namesIn(ast, block.name).filter((name) => !(name in block.entries)) : [];
  if (gone.length === 0) return [];
  return [
    `${block.label} ${gone.join(', ')} of an earlier migration is removed from ${path}, because ` +
      `the ${toolName} project no longer has it or it was left out.`,
  ];
}

const LABELS: Record<ForeignBlock['name'], string> = {
  mcpServers: 'MCP server',
  hooks: 'Hook',
};

/** Names the entries in the entry file of an earlier migration, which this one writes again. */
export async function replacedEntries(
  { toolName, blocks }: ForeignProject,
  path: string,
  services: CliServices
): Promise<string[]> {
  const notes: string[] = [];
  for (const name of Object.keys(LABELS) as ForeignBlock['name'][]) {
    const entries = blocks.find((block) => block.name === name)?.entries ?? {};
    notes.push(
      ...(await goneEntries(toolName, { name, label: LABELS[name], entries }, services, path))
    );
  }
  return notes;
}

/**
 * Names the entries of an earlier migration which stay in the project, because this one writes no
 * such block. They are not deleted, because a user can have changed them.
 */
export async function leftEntries(
  { toolName, blocks }: ForeignProject,
  written: readonly ForeignBlock[],
  services: CliServices
): Promise<string[]> {
  const notes: string[] = [];
  for (const name of Object.keys(LABELS) as ForeignBlock['name'][]) {
    const path = blockPath(name);
    if (written.some((block) => block.name === name) || !services.fs.existsSync(path)) continue;
    const known = blocks.find((block) => block.name === name)?.entries ?? {};
    const { ast } = parse(await services.fs.readFile(path, 'utf-8'), { filename: path });
    const left = ast ? namesIn(ast, name).filter((entry) => !(entry in known)) : [];
    if (left.length === 0) continue;
    notes.push(
      `${LABELS[name]} ${left.join(', ')} of an earlier migration stays in ${path}, although the ` +
        `${toolName} project no longer has it or has it off. Delete it there if you do not want it.`
    );
  }
  return notes;
}
