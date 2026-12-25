import type { Block, ObjectContent, Program, UseDeclaration, Value } from './types/index.js';
import { ResolveError } from './errors/index.js';
import { IMPORT_MERGE_POLICY, mergeBlockCollections } from './block-merge.js';
import { getSyntaxFeatureUsages } from './syntax-versions.js';
import { deepClone, isTextContent } from './utils/index.js';
import { skillDefinition } from './skill-definition.js';
import {
  findAgentConflicts,
  getAgentProperties,
  getAgentProvenanceEntries,
  qualifyAgentProperties,
} from './agent-names.js';
import type { AgentProvenance } from './types/ast.js';
import { AgentConflictError } from './errors/resolve.js';

/** @internal Used by the resolver for @use imports. */
export const IMPORT_MARKER_PREFIX = '__import__';

function withSkillOutputDirectory(source: Program, outputDir: string): Program {
  const result = deepClone(source);
  const skillsBlock = result.blocks.find((block) => block.name === 'skills');
  if (skillsBlock?.content.type !== 'ObjectContent') return result;

  for (const [name, value] of Object.entries(skillsBlock.content.properties)) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      (value as Record<string, Value>)['__outputDir'] = outputDir;
    } else {
      skillsBlock.content.properties[name] = {
        __outputDir: outputDir,
      } as unknown as Value;
    }
  }
  return result;
}

/** A text block compares by its text, not by where it was written. */
function serializeEntryContent(value: Value | undefined): string {
  return JSON.stringify(value, function (this: unknown, key: string, entry: unknown): unknown {
    return key === 'loc' && isTextContent(this) ? undefined : entry;
  });
}

function entryProperties(
  program: Program,
  blockName: string,
  allowMixed: boolean
): Record<string, Value> | undefined {
  const content = program.blocks.find((block) => block.name === blockName)?.content;
  if (content?.type === 'ObjectContent') return content.properties;
  return allowMixed && content?.type === 'MixedContent' ? content.properties : undefined;
}

/**
 * The file which writes an entry of a block. A block which is composed of several files has
 * the place of one of them.
 */
function entryFile(program: Program, blockName: string, name: string): string {
  const block = program.blocks.find((candidate) => candidate.name === blockName);
  const entry = [...(block?.canonicalBody?.entries ?? [])]
    .reverse()
    .find((candidate) => candidate.type === 'FieldEntry' && candidate.name === name);
  return (entry ?? block)?.loc.file ?? '';
}

function findConflictingEntries(
  target: Program,
  source: Program,
  blockName: string,
  serialize: (value: Value | undefined, file: string) => string,
  allowMixed = false
): string[] {
  const targetProperties = entryProperties(target, blockName, allowMixed);
  const sourceProperties = entryProperties(source, blockName, allowMixed);
  if (!targetProperties || !sourceProperties) return [];

  return Object.keys(sourceProperties).filter(
    (name) =>
      Object.hasOwn(targetProperties, name) &&
      serialize(sourceProperties[name], entryFile(source, blockName, name)) !==
        serialize(targetProperties[name], entryFile(target, blockName, name))
  );
}

function assertNoDuplicateEntries(
  target: Program,
  source: Program,
  declaration: UseDeclaration
): void {
  const skills = findConflictingEntries(target, source, 'skills', skillDefinition);
  if (skills.length > 0) {
    throw new ResolveError(
      `Duplicate skill name(s) detected when importing '${declaration.path.raw}': ${skills.join(', ')}`,
      declaration.loc
    );
  }
  const prompts = findConflictingEntries(target, source, 'prompts', serializeEntryContent, true);
  if (prompts.length > 0) {
    throw new ResolveError(
      `Duplicate prompt name(s) detected when importing '${declaration.path.raw}': ${prompts.join(', ')}. ` +
        'Rename one of the entries, or remove it from this file to use the imported one.',
      declaration.loc
    );
  }
}

function qualifyImportedAgents(
  source: Program,
  declaration: UseDeclaration
): { program: Program; provenance: AgentProvenance[] } {
  if (!declaration.alias) {
    const properties = getAgentProperties(source);
    const provenance = Object.keys(properties).flatMap((name) => {
      const existing = getAgentProvenanceEntries(source, name);
      return existing.length > 0
        ? existing.map((entry) => ({
            ...entry,
            ...(entry.action === 'qualified' ? {} : { importPath: declaration.path.raw }),
            action: entry.action === 'qualified' ? entry.action : ('imported' as const),
          }))
        : [
            {
              name,
              source: source.loc.file,
              importPath: declaration.path.raw,
              action: 'imported' as const,
              loc: declaration.loc,
            },
          ];
    });
    return {
      program: provenance.length > 0 ? { ...source, agentProvenance: provenance } : source,
      provenance,
    };
  }

  const agentsBlock = source.blocks.find((block) => block.name === 'agents');
  if (
    !agentsBlock ||
    (agentsBlock.content.type !== 'ObjectContent' && agentsBlock.content.type !== 'MixedContent')
  ) {
    return { program: source, provenance: source.agentProvenance ?? [] };
  }

  const qualified = qualifyAgentProperties(
    agentsBlock.content,
    declaration.alias,
    source,
    declaration.path.raw,
    declaration.loc
  );
  const blocks = source.blocks.map((block) =>
    block === agentsBlock
      ? {
          ...block,
          content: qualified.content,
          canonicalBody: block.canonicalBody && {
            ...block.canonicalBody,
            entries: block.canonicalBody.entries.map((entry) =>
              entry.type === 'FieldEntry'
                ? { ...entry, name: `${declaration.alias}.${entry.name}` }
                : entry
            ),
          },
        }
      : block
  );
  return {
    program: {
      ...source,
      blocks,
      agentProvenance: [
        ...(source.agentProvenance ?? []).filter(
          (entry) => !Object.hasOwn(getAgentProperties(source), entry.name)
        ),
        ...qualified.provenance,
      ],
    },
    provenance: qualified.provenance,
  };
}

function createAliasBlocks(declaration: UseDeclaration, source: Program): Block[] {
  if (!declaration.alias) return [];

  const alias = declaration.alias;
  const marker: Block = {
    type: 'Block',
    name: `${IMPORT_MARKER_PREFIX}${alias}`,
    content: {
      type: 'ObjectContent',
      properties: {
        __source: declaration.path.raw,
        __blocks: source.blocks.map((block) => block.name),
      },
      loc: declaration.loc,
    } satisfies ObjectContent,
    loc: declaration.loc,
  };
  return [
    marker,
    ...source.blocks.map((block) => ({
      ...block,
      name: `${IMPORT_MARKER_PREFIX}${alias}.${block.name}`,
    })),
  ];
}

/**
 * Merge one resolved top-level import into a program.
 *
 * @internal Used by the resolver for @use imports.
 */
export function resolveUseImport(
  target: Program,
  declaration: UseDeclaration,
  imported: Program
): Program {
  const source = declaration.outputDir
    ? withSkillOutputDirectory(imported, declaration.outputDir)
    : imported;
  const qualified = qualifyImportedAgents(source, declaration);
  const conflicts = findAgentConflicts(
    target,
    qualified.program,
    declaration.path.raw,
    declaration.loc
  );
  if (conflicts.length > 0) {
    throw new AgentConflictError(conflicts, declaration.loc);
  }
  assertNoDuplicateEntries(target, source, declaration);

  const blocks = mergeBlockCollections(qualified.program.blocks, target.blocks, {
    content: IMPORT_MERGE_POLICY,
    outputOrder: 'incoming',
    localFile: declaration.loc.file,
  });
  const targetAgents = target.agentProvenance ?? [];
  const importedAgents = qualified.program.agentProvenance ?? [];
  return {
    ...target,
    blocks: [...blocks, ...createAliasBlocks(declaration, source)],
    agentProvenance:
      targetAgents.length > 0 || importedAgents.length > 0
        ? [...targetAgents, ...importedAgents]
        : undefined,
    syntaxFeatures: [
      ...getSyntaxFeatureUsages(target),
      ...getSyntaxFeatureUsages(qualified.program),
    ],
  };
}
