/**
 * The records of the layers of a skill, which the policies read. Both resolvers write them.
 */
import { SKILL_REPLACE_PROPERTY_NAMES } from './block-override.js';
import type {
  Block,
  BlockContent,
  ExtendBlock,
  MixedContent,
  ObjectContent,
  Program,
  Value,
} from './types/index.js';
import { isNodeOfType, isParserNode } from './utils/content-nodes.js';

/**
 * Properties where array elements are appended (deduplicated), and examples by name.
 *
 * @internal Used by the resolvers.
 */
export const SKILL_APPEND_PROPERTIES: ReadonlySet<string> = new Set([
  'references',
  'examples',
  'requires',
  'scripts',
]);

/**
 * Properties where objects are shallow-merged (extension wins per key).
 *
 * @internal Used by the resolvers.
 */
export const SKILL_MERGE_PROPERTIES: ReadonlySet<string> = new Set(['params', 'inputs', 'outputs']);

/**
 * One change of a property of a skill by an `@extend`.
 *
 * @internal Used by the resolvers.
 */
export interface SkillLayerEntry {
  property: string;
  source: string;
  strategy: string;
  action: string;
}

/**
 * How an `@extend` changes a property of a skill.
 *
 * @internal Used by the resolvers.
 */
export function skillStrategy(property: string): Pick<SkillLayerEntry, 'strategy' | 'action'> {
  if ((SKILL_REPLACE_PROPERTY_NAMES as readonly string[]).includes(property)) {
    return { strategy: 'replace', action: 'replaced' };
  }
  if (SKILL_APPEND_PROPERTIES.has(property)) return { strategy: 'append', action: 'appended' };
  if (SKILL_MERGE_PROPERTIES.has(property)) return { strategy: 'merge', action: 'merged' };
  return { strategy: 'unknown', action: 'merged' };
}

/**
 * The skill with the entries added to its trace of the `@extend` blocks.
 *
 * @internal Used by the resolvers.
 */
export function withLayerTrace(
  skill: Record<string, Value>,
  trace: readonly SkillLayerEntry[]
): Record<string, Value> {
  if (trace.length === 0) return skill;
  const existing = Array.isArray(skill['__layerTrace']) ? (skill['__layerTrace'] as unknown[]) : [];
  return { ...skill, __layerTrace: [...existing, ...trace] as unknown as Value };
}

function hasProperties(content: BlockContent): content is ObjectContent | MixedContent {
  return content.type === 'ObjectContent' || content.type === 'MixedContent';
}

/** A map of fields, or a node with properties. A text or a type name is no skill. */
function isSkill(value: Value | undefined): value is Record<string, Value> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  return !isParserNode(value) || isNodeOfType(value, 'ObjectContent');
}

/**
 * Record an `@extend` with a path into a property of a skill. A skill which the
 * `@extend` creates has no layer below, so it gets no trace.
 *
 * @param before - Content of the `@skills` block before the merge
 * @param merged - Content after the merge
 * @param path - Path below `@skills`: the skill, the property and what follows
 * @param ext - The `@extend`
 *
 * @internal Used by the resolvers.
 */
export function traceSkillProperty(
  before: BlockContent,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const [skillName, property] = path as [string, string];
  if (!hasProperties(before) || !hasProperties(merged)) return merged;
  const skill = merged.properties[skillName];
  if (!isSkill(skill) || !isSkill(before.properties[skillName])) return merged;
  // A text at the content path goes after the text of the skill
  const appends = property === 'content' && path.length === 2 && ext.content.type === 'TextContent';
  const how = appends ? { strategy: 'append', action: 'appended' } : skillStrategy(property);
  const traced = withLayerTrace(skill, [{ property, source: ext.loc.file, ...how }]);
  return { ...merged, properties: { ...merged.properties, [skillName]: traced } };
}

type SkillsBlock = Block & { content: ObjectContent | MixedContent };

function isSkillsBlock(block: Block): block is SkillsBlock {
  return block.name === 'skills' && hasProperties(block.content);
}

/**
 * Record the file that defines each skill, so the layer-boundary policy can
 * measure how far an @extend is from the base definition. Runs before imports
 * are merged, so it only sees this file's own skills, and it overwrites any
 * `__baseSource` written by hand so a file cannot claim another layer. A
 * hand-written `__referenceSources` is dropped, as only a resolver sets it. A
 * skill which is a text gets no such field: it has no fields, and a block merge
 * would take it for a map.
 *
 * @param ast - A parsed file
 * @param source - Its path
 * @param prepare - Changes the record of each skill
 *
 * @internal Used by the resolvers.
 */
export function stampSkillBaseSource(
  ast: Program,
  source: string,
  prepare: (skill: Record<string, Value>) => Record<string, Value> = (skill) => skill
): Program {
  let changed = false;
  const blocks = ast.blocks.map((block) => {
    if (!isSkillsBlock(block)) return block;

    changed = true;
    const properties: Record<string, Value> = {};
    for (const [name, skill] of Object.entries(block.content.properties)) {
      if (
        typeof skill !== 'object' ||
        skill === null ||
        Array.isArray(skill) ||
        isNodeOfType(skill, 'TextContent')
      ) {
        properties[name] = skill;
        continue;
      }
      const own = prepare({ ...(skill as Record<string, Value>), __baseSource: source });
      delete own['__referenceSources'];
      properties[name] = own;
    }
    return { ...block, content: { ...block.content, properties } };
  });

  return changed ? { ...ast, blocks } : ast;
}
