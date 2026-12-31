import type { Block, ObjectContent, Program, UseDeclaration, Value } from './types/index.js';
import { ResolveError } from './errors/index.js';
import { IMPORT_MERGE_POLICY, mergeBlockCollections } from './block-merge.js';
import { getSyntaxFeatureUsages } from './syntax-versions.js';
import { withImportedLists } from './only-for.js';
import { deepClone, isPlainObject, isTextContent } from './utils/index.js';
import { skillDefinition } from './skill-definition.js';
import { entryFile, withoutEqualSkills } from './equal-skills.js';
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

/**
 * The `@skills` block of a program and its skills. A text beside the skills
 * changes the content type of the block, not the skills which it has.
 *
 * @internal Shared by the resolvers and the CLI.
 */
export function findSkills<
  T extends { readonly name: string; readonly content: { readonly type: string } },
>(program: {
  readonly blocks: readonly T[];
}):
  | {
      block: T;
      content: Extract<T['content'], { readonly type: 'ObjectContent' | 'MixedContent' }>;
    }
  | undefined {
  const block = program.blocks.find((candidate) => candidate.name === 'skills');
  const type = block?.content.type;
  if (!block || (type !== 'ObjectContent' && type !== 'MixedContent')) return undefined;
  return {
    block,
    content: block.content as Extract<
      T['content'],
      { readonly type: 'ObjectContent' | 'MixedContent' }
    >,
  };
}

/**
 * Apply the `includes` or `excludes` list of a `@use` to the imported skills.
 * The input is not changed, because it can be a cached program.
 *
 * @internal Shared by the resolvers.
 */
export function filterImportedSkills(
  program: Program,
  filter: { includes?: readonly string[]; excludes?: readonly string[] }
): Program {
  const { includes, excludes } = filter;
  const skills = findSkills(program);
  if ((!includes && !excludes) || !skills) return program;

  const entries = Object.entries(skills.content.properties);
  const listed = new Set(includes ?? excludes);
  const kept = entries.filter(([name]) => listed.has(name) === Boolean(includes));
  if (kept.length === entries.length) return program;

  const block: Block = {
    ...deepClone(skills.block),
    content: {
      ...deepClone(skills.content),
      properties: Object.fromEntries(deepClone(kept)),
    },
  };
  return {
    ...program,
    blocks: program.blocks.map((candidate) => (candidate === skills.block ? block : candidate)),
  };
}

function withSkillOutputDirectory(source: Program, outputDir: string): Program {
  const result = deepClone(source);
  const skills = findSkills(result);
  if (!skills) return result;

  const { properties } = skills.content;
  for (const [name, value] of Object.entries(properties)) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      (value as Record<string, Value>)['__outputDir'] = outputDir;
    } else {
      properties[name] = { __outputDir: outputDir };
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

/** Whether the skill has the frontmatter or the body of a SKILL.md. */
function isOfSkillFile(skill: Value | undefined): boolean {
  if (!isPlainObject(skill)) return false;
  const { content, __rawFrontmatter: frontmatter } = skill;
  if (typeof frontmatter === 'string') return true;
  return isTextContent(content) && /(?:^|[\\/])SKILL\.md$/.test(content.loc.file);
}

/**
 * The names of the skills which both programs have from a SKILL.md and define differently.
 *
 * @internal Used by the resolver for an @inherit after a @use.
 */
export function findReplacedSkillFiles(target: Program, source: Program): string[] {
  const skills = entryProperties(target, 'skills', true);
  return findConflictingEntries(target, source, 'skills', skillDefinition, true).filter(
    (name) =>
      isOfSkillFile(skills?.[name]) &&
      isOfSkillFile(entryProperties(source, 'skills', true)?.[name])
  );
}

function assertNoDuplicateEntries(
  target: Program,
  source: Program,
  declaration: UseDeclaration
): void {
  const skills = findConflictingEntries(target, source, 'skills', skillDefinition, true);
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

  const distinct = withoutEqualSkills(target, source, qualified.program);
  const blocks = mergeBlockCollections(
    withImportedLists(distinct.source.blocks, declaration.path.raw),
    distinct.target.blocks,
    {
      content: IMPORT_MERGE_POLICY,
      outputOrder: 'incoming',
      localFile: declaration.loc.file,
    }
  );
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
