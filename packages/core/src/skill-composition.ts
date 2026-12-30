import { EQUAL_DEFINITIONS_KEY } from './equal-skills.js';
import { ResolveError } from './errors/index.js';
import {
  blockContentText,
  blockTextParts,
  buildSkillPhaseSection,
  composedLocation,
  phaseContract,
  skillContentParts,
  skillPhaseFields,
  type PlacedSkillPhase,
  type SkillPhaseFields,
} from './skill-phase.js';
import type {
  Block,
  ComposedPhase,
  MixedContent,
  ObjectContent,
  Program,
  ProvenanceTrace,
  SourceLocation,
  Value,
} from './types/index.js';
import type { SkillListPlaces } from './skill-list-places.js';
import { definitionBases, type SkillLayerEntry } from './skill-layers.js';
import { joinReferenceFiles, skillReferenceFiles } from './skill-references.js';
import type { SyntaxFeatureUsage } from './syntax-versions.js';
import { findNodeOfType } from './utils/content-nodes.js';
import { deepClone } from './utils/merge.js';

/** Maximum content size in bytes after composition. */
const MAX_CONTENT_SIZE = 256 * 1024;

/** Context block types that are composed into the parent skill. */
const COMPOSABLE_CONTEXT_BLOCKS = new Set(['knowledge', 'restrictions', 'standards']);

/**
 * A resolved inline `@use` of a `@skills` block.
 *
 * @internal Shared by the resolvers.
 */
export interface ResolvedPhase extends PlacedSkillPhase, Omit<SkillPhaseFields, 'content'> {
  /** Absolute source path. */
  source: string;
  /** Portable label for the `composed-from` marker. */
  label: string;
  /** Alias if specified. */
  alias?: string;
  /** Whether the phase or the composing file has a syntax version with `onlyFor`. */
  hasTargetLists?: boolean;
  /** The files which each path in `references` is relative to. */
  referenceFiles?: ReadonlyMap<string, string[]>;
  /** Where the items of its lists are written. */
  listPlaces?: SkillListPlaces;
  /** Source location of the composed skill definition. */
  definitionLoc?: SourceLocation;
  /** Versioned syntax used by the resolved sub-skill. */
  syntaxFeatures: SyntaxFeatureUsage[];
  /** Provenance collected while resolving the sub-skill. */
  provenance?: ProvenanceTrace;
  /** Changes made to the sub-skill before it was composed. */
  changes?: SkillLayerEntry[];
}

/**
 * Reject a `{{template}}` in values which go into the text of a phase. A composed file is not
 * read again after its `@use` arguments are bound, so the template would stay there.
 *
 * @throws ResolveError when the values hold one
 * @internal Shared by the resolvers.
 */
export function rejectUnfilledTemplates(values: unknown): void {
  const template = findNodeOfType(values, 'TemplateExpression');
  if (template) {
    throw new ResolveError(`Nothing fills {{${template.name}}} in a composed skill.`, template.loc);
  }
}

/**
 * The context blocks of a sub-skill file which its phase prints.
 *
 * @throws ResolveError when one holds a `{{template}}` which nothing filled
 * @internal Shared by the resolvers.
 */
export function phaseContextBlocks(ast: Program): PlacedSkillPhase['contextBlocks'] {
  return ast.blocks.flatMap((block) => {
    if (!COMPOSABLE_CONTEXT_BLOCKS.has(block.name)) return [];
    rejectUnfilledTemplates(block.content);
    const text = blockContentText(block.content);
    return text ? [{ blockType: block.name, text, parts: blockTextParts(block) }] : [];
  });
}

/** The entry of `__composedFrom` for a phase. */
function composedPhase(phase: ResolvedPhase): ComposedPhase {
  return {
    name: phase.name,
    source: phase.source,
    loc: phase.loc,
    ...(phase.definitionLoc && { definitionLoc: phase.definitionLoc }),
    composedBlocks: phase.contextBlocks.map((block) => block.blockType),
    ...(phase.alias && { alias: phase.alias }),
    ...(phase.onlyFor && { onlyFor: phase.onlyFor, hasTargetLists: phase.hasTargetLists }),
    ...(phase.phases?.length && { phases: phase.phases }),
    ...(phase.inputs && { inputs: phaseContract(phase.inputs) }),
    ...(phase.outputs && { outputs: phaseContract(phase.outputs) }),
    ...(phase.provenance && { provenance: phase.provenance }),
  };
}

/** The properties of a sub-skill which go into the skill composed with it. */
const COMPOSED_PROPERTIES = new Set(['content', 'allowedTools', 'references', 'requires']);

/**
 * The changes of a sub-skill as changes of the composed skill, each with the definition it
 * was made to. Its description goes into the content.
 *
 * @internal Shared by the resolvers.
 */
export function phaseChanges(skill: Record<string, Value>): SkillLayerEntry[] {
  const trace = skill['__layerTrace'];
  const entries = Array.isArray(trace) ? (trace as unknown as SkillLayerEntry[]) : [];
  const own = definitionBases(skill);
  return entries.flatMap((entry) => {
    const property = entry.property === 'description' ? 'content' : entry.property;
    if (!COMPOSED_PROPERTIES.has(property)) return [];
    const bases = entry.bases?.length ? entry.bases : own;
    return [{ ...entry, property, ...(bases.length > 0 && { bases }) }];
  });
}

/**
 * A skill of a `@skills` block.
 *
 * @internal Shared by the resolvers.
 */
export interface SkillPlace {
  readonly name: string;
  readonly block: Block;
}

/**
 * Check the size of the content of a skill with phases.
 *
 * @throws ResolveError when the content is too large
 * @internal Shared by the resolvers.
 */
export function checkComposedContentSize(
  content: string,
  skillName: string,
  currentFile: string
): void {
  const size = new TextEncoder().encode(content).length;
  if (size > MAX_CONTENT_SIZE) {
    throw new ResolveError(
      `Composed skill content exceeds size limit (${size} bytes > ${MAX_CONTENT_SIZE} bytes) for skill '${skillName}' in ${currentFile}`
    );
  }
}

/**
 * Phases change the skill, unless only the composing file defines it. A project which states a
 * skill of a registry again is one of its files too, so the policy decides whose text it is.
 */
function changesByPhases(
  skill: Record<string, Value>,
  properties: readonly string[],
  source: string
): SkillLayerEntry[] {
  const bases = definitionBases(skill);
  if (bases.every((base) => base === source)) return [];
  return properties.map((property) => ({
    property,
    source,
    strategy: 'append',
    action: 'appended',
    bases,
    ownText: true,
  }));
}

/**
 * Compose resolved phases into a skill of a `@skills` block.
 *
 * @throws ResolveError when the composed content is too large
 * @internal Shared by the resolvers.
 */
export function composeSkill(
  skill: Record<string, Value>,
  phases: readonly ResolvedPhase[],
  currentFile: string,
  { name, block }: SkillPlace
): Record<string, Value> {
  const own = skillPhaseFields(skill);
  const sections = phases.map((phase) => buildSkillPhaseSection(phase, phase.label));
  const value = [...(own.content ? [own.content] : []), ...sections].join('\n\n');
  checkComposedContentSize(value, name, currentFile);

  const loc = composedLocation(
    { file: currentFile, line: 1, column: 1, offset: 0 },
    skillContentParts(skill, name, block),
    phases
  );
  const result = deepClone(skill);
  result['content'] = { type: 'TextContent', value, loc };
  const changed = ['content'];
  for (const key of ['allowedTools', 'references', 'requires'] as const) {
    const added = phases.flatMap((phase) => phase[key]).filter((item) => !own[key].includes(item));
    if (added.length > 0) changed.push(key);
    const all = [...own[key], ...new Set(added)];
    if (all.length > 0) result[key] = all;
  }
  const phaseFiles = phases.flatMap((phase) => phase.referenceFiles ?? []);
  if (phaseFiles.some((files) => files.size > 0)) {
    const ownFiles = skillReferenceFiles(skill, block.loc.file);
    result['__referenceSources'] = Object.fromEntries(joinReferenceFiles(ownFiles, ...phaseFiles));
  }
  result['__composedFrom'] = phases.map(composedPhase) as unknown as Value;
  const changes = [
    ...phases.flatMap((phase) => phase.changes ?? []),
    ...changesByPhases(skill, changed, currentFile),
  ];
  if (changes.length > 0) {
    const before = Array.isArray(result['__layerTrace']) ? result['__layerTrace'] : [];
    result['__layerTrace'] = [...before, ...(changes as unknown as Value[])];
  }
  const copies = [own, ...phases].flatMap((fields) => fields.equalDefinitions ?? []);
  if (copies.length > 0) result[EQUAL_DEFINITIONS_KEY] = copies as unknown as Value;
  return result;
}

/**
 * The content of a `@skills` block after a composition, without its inline uses. They are at the
 * level of the block, so each of its skills can get their phases.
 *
 * @param skillNames - The skills which get the phases. Every skill of the block when it is not set.
 * @param compose - Adds the phases to one skill
 * @internal Shared by the resolvers.
 */
export function composeSkills<T extends ObjectContent | MixedContent>(
  block: Block,
  content: T,
  skillNames: ReadonlySet<string> | undefined,
  compose: (skill: Record<string, Value>, place: SkillPlace) => Record<string, Value>
): T {
  const properties = Object.fromEntries(
    Object.entries(content.properties).map(([name, value]): [string, Value] => {
      const getsPhases = isSkill(value) && (skillNames?.has(name) ?? true);
      return [name, getsPhases ? compose(value, { name, block }) : value];
    })
  );
  return { ...content, properties, inlineUses: undefined };
}

function isSkill(value: Value | undefined): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
